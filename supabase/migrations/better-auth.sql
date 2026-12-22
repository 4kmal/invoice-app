-- Move the invoice app from Supabase Auth to Better Auth (worker/auth.ts).
--
-- * Better Auth keeps its users/sessions in public.ba_* (RLS on, no policies, no grants: PostgREST can't reach them).
-- * Users who own invoice-app data are copied from auth.users with the SAME id, so every row stays theirs
--   and auth.uid() (= the "sub" of the token worker/index.ts signs) keeps matching in RLS.
--   Their bcrypt password hash and Google link come along (worker/auth.ts verifies $2… hashes with bcrypt).
-- * The invoice-app tables' user_id foreign keys move from auth.users to public.ba_user.
--   auth.users itself is not touched: the idea bank app in this project still uses Supabase Auth.
--
-- Safe to re-run. Run in Supabase → SQL Editor.

begin;

create table if not exists public.ba_user (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  email            text not null unique,
  "emailVerified"  boolean not null default false,
  image            text,
  "createdAt"      timestamptz not null default now(),
  "updatedAt"      timestamptz not null default now()
);

create table if not exists public.ba_session (
  id           uuid primary key default gen_random_uuid(),
  "expiresAt"  timestamptz not null,
  token        text not null unique,
  "createdAt"  timestamptz not null default now(),
  "updatedAt"  timestamptz not null default now(),
  "ipAddress"  text,
  "userAgent"  text,
  "userId"     uuid not null references public.ba_user (id) on delete cascade
);
create index if not exists ba_session_user_idx on public.ba_session ("userId");

create table if not exists public.ba_account (
  id                       uuid primary key default gen_random_uuid(),
  "accountId"              text not null,
  "providerId"             text not null,
  "userId"                 uuid not null references public.ba_user (id) on delete cascade,
  "accessToken"            text,
  "refreshToken"           text,
  "idToken"                text,
  "accessTokenExpiresAt"   timestamptz,
  "refreshTokenExpiresAt"  timestamptz,
  scope                    text,
  password                 text,
  "createdAt"              timestamptz not null default now(),
  "updatedAt"              timestamptz not null default now()
);
create index if not exists ba_account_user_idx on public.ba_account ("userId");
create unique index if not exists ba_account_provider_idx on public.ba_account ("providerId", "accountId");

create table if not exists public.ba_verification (
  id           uuid primary key default gen_random_uuid(),
  identifier   text not null,
  value        text not null,
  "expiresAt"  timestamptz not null,
  "createdAt"  timestamptz not null default now(),
  "updatedAt"  timestamptz not null default now()
);
create index if not exists ba_verification_identifier_idx on public.ba_verification (identifier);

-- Only the Worker (through Hyperdrive, as the database owner) reads these.
alter table public.ba_user         enable row level security;
alter table public.ba_session      enable row level security;
alter table public.ba_account      enable row level security;
alter table public.ba_verification enable row level security;
revoke all on public.ba_user, public.ba_session, public.ba_account, public.ba_verification from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Copy invoice-app users (same ids) with their password and Google link
-- ---------------------------------------------------------------------------

create temporary table ba_migrating on commit drop as
  select user_id as id from public.business_profiles
  union select user_id from public.clients
  union select user_id from public.invoices
  union select user_id from public.invoice_items
  union select user_id from public.payments
  union select user_id from public.recurring_invoices
  union select user_id from public.notification_settings
  union select user_id from public.notification_outbox;

insert into public.ba_user (id, name, email, "emailVerified", image, "createdAt", "updatedAt")
select u.id,
       coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''),
                nullif(bp.business_name, ''), split_part(u.email, '@', 1)),
       lower(u.email),
       u.email_confirmed_at is not null,
       nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
       u.created_at, now()
  from ba_migrating m
  join auth.users u on u.id = m.id
  left join public.business_profiles bp on bp.user_id = u.id
on conflict (id) do nothing;

-- Email + password (Better Auth uses the user id as the credential account id).
insert into public.ba_account ("accountId", "providerId", "userId", password, "createdAt", "updatedAt")
select u.id::text, 'credential', u.id, u.encrypted_password, u.created_at, now()
  from ba_migrating m
  join auth.users u on u.id = m.id
 where coalesce(u.encrypted_password, '') <> ''
on conflict ("providerId", "accountId") do nothing;

-- Google (account id = Google's subject id, which Supabase stored as provider_id).
insert into public.ba_account ("accountId", "providerId", "userId", scope, "createdAt", "updatedAt")
select i.provider_id, 'google', i.user_id, 'email,profile', i.created_at, now()
  from ba_migrating m
  join auth.identities i on i.user_id = m.id and i.provider = 'google'
on conflict ("providerId", "accountId") do nothing;

-- ---------------------------------------------------------------------------
-- Point the invoice-app tables' user_id at ba_user instead of auth.users
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  c record;
begin
  foreach t in array array['business_profiles', 'clients', 'invoices', 'invoice_items', 'payments',
                           'recurring_invoices', 'notification_settings', 'notification_outbox'] loop
    for c in
      select con.conname
        from pg_constraint con
       where con.conrelid = format('public.%I', t)::regclass
         and con.contype = 'f'
         and con.confrelid = 'auth.users'::regclass
    loop
      execute format('alter table public.%I drop constraint %I', t, c.conname);
    end loop;
    if not exists (
      select 1 from pg_constraint con
       where con.conrelid = format('public.%I', t)::regclass
         and con.contype = 'f'
         and con.confrelid = 'public.ba_user'::regclass
    ) then
      execute format('alter table public.%I add constraint %I foreign key (user_id) references public.ba_user (id) on delete cascade',
                     t, t || '_user_id_ba_fkey');
    end if;
  end loop;
end $$;

commit;
