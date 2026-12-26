-- Invoice App schema for Supabase (Postgres).
-- Safe to re-run: uses IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS.
-- Every row belongs to one auth user; Row Level Security limits each user to
-- their own data, so the browser can talk to the database directly with the
-- publishable key.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Better Auth (worker/auth.ts) users and sessions. Every user_id below references ba_user.
-- Existing projects that used Supabase Auth: run supabase/migrations/better-auth.sql once.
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

create table if not exists public.business_profiles (
  user_id             uuid primary key default auth.uid() references public.ba_user (id) on delete cascade,
  business_name       text check (char_length(business_name) <= 200),
  email               text check (char_length(email) <= 200),
  phone               text check (char_length(phone) <= 60),
  website             text check (char_length(website) <= 200),
  address             text check (char_length(address) <= 1000),
  tax_id              text check (char_length(tax_id) <= 100),
  -- Logo is stored as a small, client-side-resized data URL (keeps free-tier
  -- storage simple; capped at ~200 KB).
  logo_data           text check (octet_length(logo_data) <= 200000),
  payment_details     text check (char_length(payment_details) <= 2000),
  -- Keys of payment logos to show (see PAYMENT_LOGOS in src/lib/branding.ts).
  payment_logos       text[] not null default '{}' check (cardinality(payment_logos) <= 12),
  default_currency    text not null default 'USD' check (char_length(default_currency) = 3),
  default_tax_label   text not null default 'Tax' check (char_length(default_tax_label) <= 40),
  default_tax_rate    numeric(5, 2) not null default 0 check (default_tax_rate between 0 and 100),
  default_due_days    integer not null default 14 check (default_due_days between 0 and 365),
  default_notes       text check (char_length(default_notes) <= 2000),
  default_terms       text check (char_length(default_terms) <= 2000),
  invoice_prefix      text not null default 'INV-' check (char_length(invoice_prefix) <= 20),
  next_invoice_number integer not null default 1 check (next_invoice_number >= 1),
  -- Planning (Insights / Dashboard)
  monthly_goal        numeric(12, 2) check (monthly_goal is null or monthly_goal >= 0),
  tax_reserve_pct     numeric(5, 2) not null default 0 check (tax_reserve_pct between 0 and 100),
  billable_hours      numeric(6, 1) check (billable_hours is null or billable_hours between 0 and 744),
  timezone            text not null default 'Asia/Kuala_Lumpur' check (char_length(timezone) <= 64),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 200),
  company     text check (char_length(company) <= 200),
  email       text check (char_length(email) <= 200),
  phone       text check (char_length(phone) <= 60),
  address     text check (char_length(address) <= 1000),
  notes       text check (char_length(notes) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists clients_user_id_idx on public.clients (user_id, name);

create table if not exists public.invoices (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  client_id         uuid references public.clients (id) on delete set null,
  -- Snapshot of the client at the time of invoicing, so editing or deleting a
  -- client never rewrites old invoices.
  client_name       text check (char_length(client_name) <= 200),
  client_company    text check (char_length(client_company) <= 200),
  client_email      text check (char_length(client_email) <= 200),
  client_phone      text check (char_length(client_phone) <= 60),
  client_address    text check (char_length(client_address) <= 1000),
  number            text not null check (char_length(number) between 1 and 40),
  status            text not null default 'draft' check (status in ('draft', 'unpaid', 'paid')),
  issue_date        date not null default current_date,
  due_date          date,
  currency          text not null default 'USD' check (char_length(currency) = 3),
  tax_label         text not null default 'Tax' check (char_length(tax_label) <= 40),
  tax_rate          numeric(5, 2) not null default 0 check (tax_rate between 0 and 100),
  discount_type     text not null default 'percent' check (discount_type in ('percent', 'amount')),
  discount_value    numeric(12, 2) not null default 0 check (discount_value >= 0),
  notes             text check (char_length(notes) <= 2000),
  terms             text check (char_length(terms) <= 2000),
  paid_at           date,
  payment_method    text check (char_length(payment_method) <= 60),
  payment_reference text check (char_length(payment_reference) <= 120),
  subtotal          numeric(12, 2) not null default 0,
  total             numeric(12, 2) not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, number)
);
-- Columns added after the first release (no-ops on fresh installs).
alter table public.invoices add column if not exists client_phone text check (char_length(client_phone) <= 60);
alter table public.business_profiles add column if not exists payment_logos text[] not null default '{}'
  check (cardinality(payment_logos) <= 12);
alter table public.business_profiles
  add column if not exists monthly_goal numeric(12, 2) check (monthly_goal is null or monthly_goal >= 0),
  add column if not exists tax_reserve_pct numeric(5, 2) not null default 0 check (tax_reserve_pct between 0 and 100),
  add column if not exists billable_hours numeric(6, 1) check (billable_hours is null or billable_hours between 0 and 744),
  add column if not exists timezone text not null default 'Asia/Kuala_Lumpur' check (char_length(timezone) <= 64);
-- Invoice design: accent colour and layout used by the invoice page, PDF and share link.
alter table public.business_profiles
  add column if not exists invoice_accent text not null default '#4f46e5' check (invoice_accent ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists invoice_layout text not null default 'classic' check (invoice_layout in ('classic', 'bold', 'minimal'));
-- Payment QR (e.g. DuitNow): a small image like the logo, shown beside the payment details.
alter table public.business_profiles add column if not exists payment_qr text check (octet_length(payment_qr) <= 200000);
-- Sum of recorded payments (kept by recompute_invoice_payment; see the payments table).
alter table public.invoices
  add column if not exists amount_paid numeric(12, 2) not null default 0 check (amount_paid >= 0);
-- "I've paid" on the share link (claim_payment). Only a hint for the owner: it never changes the status.
alter table public.invoices
  add column if not exists payment_claimed_at timestamptz,
  add column if not exists payment_claim_note text check (char_length(payment_claim_note) <= 120);
-- Per-client invoice defaults (null = use the business default).
alter table public.clients
  add column if not exists default_currency text check (default_currency is null or char_length(default_currency) = 3),
  add column if not exists default_tax_label text check (char_length(default_tax_label) <= 40),
  add column if not exists default_tax_rate numeric(5, 2) check (default_tax_rate is null or default_tax_rate between 0 and 100),
  add column if not exists default_due_days integer check (default_due_days is null or default_due_days between 0 and 365);

create index if not exists invoices_user_issue_idx on public.invoices (user_id, issue_date desc);
create index if not exists invoices_client_idx on public.invoices (client_id);

create table if not exists public.invoice_items (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.invoices (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  position    integer not null default 0,
  description text not null check (char_length(description) between 1 and 1000),
  quantity    numeric(12, 2) not null default 1,
  unit_price  numeric(12, 2) not null default 0
);
create index if not exists invoice_items_invoice_idx on public.invoice_items (invoice_id, position);

-- Payments against an invoice (deposits, instalments, or one full payment).
-- invoices.amount_paid / status / paid_at follow from these (recompute_invoice_payment).
create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  invoice_id  uuid not null references public.invoices (id) on delete cascade,
  amount      numeric(12, 2) not null check (amount > 0),
  paid_on     date not null default current_date,
  method      text check (char_length(method) <= 60),
  reference   text check (char_length(reference) <= 120),
  created_at  timestamptz not null default now()
);
create index if not exists payments_invoice_idx on public.payments (invoice_id, paid_on);

-- Recurring invoice templates: an invoice is generated from each active template
-- on its schedule (see run_recurring_invoices + the pg_cron job at the end).
create table if not exists public.recurring_invoices (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  name            text check (char_length(name) <= 120),
  client_id       uuid references public.clients (id) on delete set null,
  client_name     text not null check (char_length(client_name) between 1 and 200),
  client_company  text check (char_length(client_company) <= 200),
  client_email    text check (char_length(client_email) <= 200),
  client_phone    text check (char_length(client_phone) <= 60),
  client_address  text check (char_length(client_address) <= 1000),
  currency        text not null default 'USD' check (char_length(currency) = 3),
  tax_label       text not null default 'Tax' check (char_length(tax_label) <= 40),
  tax_rate        numeric(5, 2) not null default 0 check (tax_rate between 0 and 100),
  discount_type   text not null default 'percent' check (discount_type in ('percent', 'amount')),
  discount_value  numeric(12, 2) not null default 0 check (discount_value >= 0),
  notes           text check (char_length(notes) <= 2000),
  terms           text check (char_length(terms) <= 2000),
  -- [{ "description": "...", "quantity": 1, "unit_price": 100 }, ...]
  items           jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  -- 1–28 = that day of the month; 0 = last day of the month
  day_of_month    integer not null default 1 check (day_of_month between 0 and 28),
  due_mode        text not null default 'end_of_month' check (due_mode in ('end_of_month', 'days', 'on_receipt')),
  due_days        integer not null default 14 check (due_days between 0 and 365),
  -- true: generated invoices are marked as sent (unpaid); false: saved as drafts to review
  auto_send       boolean not null default true,
  next_run_date   date not null,
  active          boolean not null default true,
  last_run_at     timestamptz,
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists recurring_invoices_due_idx on public.recurring_invoices (active, next_run_date);
create index if not exists recurring_invoices_user_idx on public.recurring_invoices (user_id);

alter table public.invoices
  add column if not exists recurring_id uuid references public.recurring_invoices (id) on delete set null,
  add column if not exists recurring_period date;
-- A template can never produce two invoices for the same month.
create unique index if not exists invoices_recurring_period_uq
  on public.invoices (recurring_id, recurring_period) where recurring_id is not null;

-- Public share link (/i/<share_token>): unguessable, can be reset by the owner.
alter table public.invoices add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists invoices_share_token_uq on public.invoices (share_token);

-- Quotes: their own numbers (own prefix and counter), never part of any income or overdue figure.
alter table public.business_profiles
  add column if not exists quote_prefix text not null default 'QUO-' check (char_length(quote_prefix) <= 20),
  add column if not exists next_quote_number integer not null default 1 check (next_quote_number >= 1);

create table if not exists public.quotes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  client_id       uuid references public.clients (id) on delete set null,
  client_name     text not null check (char_length(client_name) between 1 and 200),
  client_company  text check (char_length(client_company) <= 200),
  client_email    text check (char_length(client_email) <= 200),
  client_phone    text check (char_length(client_phone) <= 60),
  client_address  text check (char_length(client_address) <= 1000),
  number          text not null default '' check (char_length(number) between 1 and 40), -- blank = next one (prepare_quote)
  status          text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')),
  issue_date      date not null default current_date,
  valid_until     date, -- null = no end date; "expired" is worked out from this
  currency        text not null default 'USD' check (char_length(currency) = 3),
  tax_label       text not null default 'Tax' check (char_length(tax_label) <= 40),
  tax_rate        numeric(5, 2) not null default 0 check (tax_rate between 0 and 100),
  discount_type   text not null default 'percent' check (discount_type in ('percent', 'amount')),
  discount_value  numeric(12, 2) not null default 0 check (discount_value >= 0),
  notes           text check (char_length(notes) <= 2000),
  terms           text check (char_length(terms) <= 2000),
  -- [{ "description": "...", "quantity": 1, "unit_price": 100 }, ...]
  items           jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  subtotal        numeric(12, 2) not null default 0,
  total           numeric(12, 2) not null default 0,
  -- Public link: /q/<share_token> (never works for drafts)
  share_token     uuid not null default gen_random_uuid() unique,
  -- The answer. A name means the client answered on the link; without one, the owner marked it by hand.
  responded_at    timestamptz,
  responded_name  text check (char_length(responded_name) <= 120),
  response_note   text check (char_length(response_note) <= 500),
  invoice_id      uuid references public.invoices (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, number)
);
create index if not exists quotes_user_issue_idx on public.quotes (user_id, issue_date desc);
create index if not exists quotes_client_idx on public.quotes (client_id);
create index if not exists quotes_invoice_idx on public.quotes (invoice_id);

-- ---------------------------------------------------------------------------
-- Expenses: what the business spent. The receipt photo or PDF lives in the private
-- 'invoice-receipts' Storage bucket (see the end of this file), not in the database.
-- ---------------------------------------------------------------------------

create table if not exists public.expenses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.ba_user (id) on delete cascade,
  spent_on      date not null default current_date,
  amount        numeric(12, 2) not null check (amount > 0),
  currency      text not null default 'USD' check (char_length(currency) = 3),
  category      text not null default 'Other' check (char_length(category) between 1 and 60),
  vendor        text check (char_length(vendor) <= 200),
  note          text check (char_length(note) <= 1000),
  client_id     uuid references public.clients (id) on delete set null,
  -- <user id>/<random>.<ext> in the bucket: only ever a file in the owner's own folder
  receipt_path  text check (char_length(receipt_path) <= 200),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint expenses_receipt_in_own_folder check (receipt_path like user_id::text || '/%')
);
create index if not exists expenses_user_spent_idx on public.expenses (user_id, spent_on desc);
create index if not exists expenses_client_idx on public.expenses (client_id);

-- ---------------------------------------------------------------------------
-- Notifications: per-user settings + an outbox the notify-dispatch Edge Function drains
-- ---------------------------------------------------------------------------

create table if not exists public.notification_settings (
  user_id               uuid primary key default auth.uid() references public.ba_user (id) on delete cascade,
  -- Set only by the telegram-webhook function after /start <code>; users can't write it.
  telegram_chat_id      bigint,
  telegram_link_code    text unique,
  telegram_link_expires timestamptz,
  notify_created        boolean not null default true,   -- invoice created by a recurring schedule
  notify_overdue        boolean not null default true,   -- an unpaid invoice passed its due date
  notify_paid           boolean not null default false,  -- an invoice was marked paid
  client_reminders      boolean not null default false,  -- email the client before/after the due date
  remind_days_before    integer not null default 3 check (remind_days_before between 0 and 30),
  remind_days_after     integer not null default 3 check (remind_days_after between 1 and 60),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.notification_outbox (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.ba_user (id) on delete cascade,
  invoice_id  uuid references public.invoices (id) on delete cascade,
  kind        text not null, -- allowed values: notification_outbox_kind_check below
  channel     text not null check (channel in ('telegram', 'email')),
  dedupe_key  text not null unique,
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts    integer not null default 0,
  last_error  text,
  claimed_at  timestamptz,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index if not exists notification_outbox_pending_idx on public.notification_outbox (status, id)
  where status in ('pending', 'sending');
create index if not exists notification_outbox_invoice_idx on public.notification_outbox (invoice_id);

-- Who does what: rows with channel 'telegram' are sent by the notify-dispatch Edge Function, rows with
-- channel 'email' by the Worker (worker/clientEmail.ts). Emails sent by hand are recorded here too, so
-- this table is also the "Emailed to … on …" log (invoice_emails below).
alter table public.notification_outbox add column if not exists recipient text check (char_length(recipient) <= 200);
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check check (kind in (
  'test', 'invoice_created', 'invoice_overdue', 'invoice_paid',
  'client_reminder_before', 'client_reminder_after',
  'invoice_email', 'receipt_email', 'reminder_email',
  'payment_claimed',
  'quote_email', 'quote_accepted', 'quote_declined'
));
alter table public.notification_outbox add column if not exists quote_id uuid references public.quotes (id) on delete cascade;
create index if not exists notification_outbox_quote_idx on public.notification_outbox (quote_id);

-- Tell the owner when a client responds through a share link (Telegram if connected, otherwise email).
alter table public.notification_settings add column if not exists notify_client_actions boolean not null default true;

-- true (with auto_send): the client is emailed each invoice the schedule creates.
alter table public.recurring_invoices add column if not exists email_client boolean not null default false;

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists business_profiles_touch on public.business_profiles;
create trigger business_profiles_touch before update on public.business_profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists clients_touch on public.clients;
create trigger clients_touch before update on public.clients
  for each row execute function public.touch_updated_at();

drop trigger if exists invoices_touch on public.invoices;
create trigger invoices_touch before update on public.invoices
  for each row execute function public.touch_updated_at();

drop trigger if exists recurring_invoices_touch on public.recurring_invoices;
create trigger recurring_invoices_touch before update on public.recurring_invoices
  for each row execute function public.touch_updated_at();

-- Any payment, or leaving 'unpaid', answers the client's "I've paid".
create or replace function public.clear_payment_claim()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'unpaid' or new.amount_paid > old.amount_paid then
    new.payment_claimed_at := null;
    new.payment_claim_note := null;
  end if;
  return new;
end $$;

drop trigger if exists invoices_clear_claim on public.invoices;
create trigger invoices_clear_claim before update on public.invoices
  for each row when (old.payment_claimed_at is not null) execute function public.clear_payment_claim();

-- ---------------------------------------------------------------------------
-- Automatic invoice numbers: leave `number` blank and the next one from the
-- user's business profile (prefix + zero-padded counter) is assigned.
-- ---------------------------------------------------------------------------

create or replace function public.assign_invoice_number()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_prefix text;
  v_next   integer;
begin
  if new.number is null or btrim(new.number) = '' then
    insert into public.business_profiles (user_id) values (new.user_id)
      on conflict (user_id) do nothing;
    loop
      update public.business_profiles
         set next_invoice_number = next_invoice_number + 1
       where user_id = new.user_id
      returning invoice_prefix, next_invoice_number - 1 into v_prefix, v_next;
      if v_next is null then
        raise exception 'Business profile not found';
      end if;
      new.number := v_prefix || lpad(v_next::text, 4, '0');
      exit when not exists (
        select 1 from public.invoices i
         where i.user_id = new.user_id and i.number = new.number
      );
    end loop;
  else
    new.number := btrim(new.number);
  end if;
  return new;
end $$;

drop trigger if exists invoices_assign_number on public.invoices;
create trigger invoices_assign_number before insert on public.invoices
  for each row execute function public.assign_invoice_number();

-- ---------------------------------------------------------------------------
-- save_invoice: insert or update an invoice and replace its line items in one
-- transaction, then recompute stored totals. Runs as the calling user, so RLS
-- still applies to every statement.
-- ---------------------------------------------------------------------------

create or replace function public.save_invoice(p_invoice jsonb, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id       uuid := nullif(p_invoice ->> 'id', '')::uuid;
  v_sub      numeric(12, 2);
  v_disc     numeric(12, 2);
  v_tax      numeric(12, 2);
  v_inv      public.invoices;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An invoice needs at least one line item';
  end if;

  if v_id is null then
    insert into public.invoices (
      client_id, client_name, client_company, client_email, client_phone, client_address,
      number, status, issue_date, due_date, currency, tax_label, tax_rate,
      discount_type, discount_value, notes, terms,
      paid_at, payment_method, payment_reference
    ) values (
      nullif(p_invoice ->> 'client_id', '')::uuid,
      p_invoice ->> 'client_name', p_invoice ->> 'client_company',
      p_invoice ->> 'client_email', p_invoice ->> 'client_phone', p_invoice ->> 'client_address',
      coalesce(p_invoice ->> 'number', ''),
      coalesce(p_invoice ->> 'status', 'draft'),
      coalesce(nullif(p_invoice ->> 'issue_date', '')::date, current_date),
      nullif(p_invoice ->> 'due_date', '')::date,
      coalesce(p_invoice ->> 'currency', 'USD'),
      coalesce(p_invoice ->> 'tax_label', 'Tax'),
      coalesce(nullif(p_invoice ->> 'tax_rate', '')::numeric, 0),
      coalesce(p_invoice ->> 'discount_type', 'percent'),
      coalesce(nullif(p_invoice ->> 'discount_value', '')::numeric, 0),
      p_invoice ->> 'notes', p_invoice ->> 'terms',
      nullif(p_invoice ->> 'paid_at', '')::date,
      p_invoice ->> 'payment_method', p_invoice ->> 'payment_reference'
    ) returning id into v_id;
  else
    update public.invoices set
      client_id         = nullif(p_invoice ->> 'client_id', '')::uuid,
      client_name       = p_invoice ->> 'client_name',
      client_company    = p_invoice ->> 'client_company',
      client_email      = p_invoice ->> 'client_email',
      client_phone      = p_invoice ->> 'client_phone',
      client_address    = p_invoice ->> 'client_address',
      number            = coalesce(nullif(btrim(p_invoice ->> 'number'), ''), number),
      status            = coalesce(p_invoice ->> 'status', status),
      issue_date        = coalesce(nullif(p_invoice ->> 'issue_date', '')::date, issue_date),
      due_date          = nullif(p_invoice ->> 'due_date', '')::date,
      currency          = coalesce(p_invoice ->> 'currency', currency),
      tax_label         = coalesce(p_invoice ->> 'tax_label', tax_label),
      tax_rate          = coalesce(nullif(p_invoice ->> 'tax_rate', '')::numeric, 0),
      discount_type     = coalesce(p_invoice ->> 'discount_type', discount_type),
      discount_value    = coalesce(nullif(p_invoice ->> 'discount_value', '')::numeric, 0),
      notes             = p_invoice ->> 'notes',
      terms             = p_invoice ->> 'terms',
      paid_at           = nullif(p_invoice ->> 'paid_at', '')::date,
      payment_method    = p_invoice ->> 'payment_method',
      payment_reference = p_invoice ->> 'payment_reference'
    where id = v_id
    returning id into v_id;

    if v_id is null then
      raise exception 'Invoice not found';
    end if;

    delete from public.invoice_items where invoice_id = v_id;
  end if;

  insert into public.invoice_items (invoice_id, position, description, quantity, unit_price)
  select v_id,
         (t.ord - 1)::integer,
         btrim(t.x ->> 'description'),
         coalesce(nullif(t.x ->> 'quantity', '')::numeric, 1),
         coalesce(nullif(t.x ->> 'unit_price', '')::numeric, 0)
    from jsonb_array_elements(p_items) with ordinality as t(x, ord);

  -- Totals: same formula as src/lib/totals.ts
  select coalesce(sum(round(quantity * unit_price, 2)), 0) into v_sub
    from public.invoice_items where invoice_id = v_id;
  select * into v_inv from public.invoices where id = v_id;

  if v_inv.discount_type = 'percent' then
    v_disc := round(v_sub * least(v_inv.discount_value, 100) / 100, 2);
  else
    v_disc := v_inv.discount_value;
  end if;
  v_disc := least(greatest(v_disc, 0), greatest(v_sub, 0));
  v_tax  := round((v_sub - v_disc) * v_inv.tax_rate / 100, 2);

  update public.invoices
     set subtotal = v_sub, total = v_sub - v_disc + v_tax
   where id = v_id;

  -- A new total can settle or reopen an invoice that has payments.
  perform public.recompute_invoice_payment(v_id, false);

  return v_id;
end $$;

revoke all on function public.save_invoice(jsonb, jsonb) from public, anon;
grant execute on function public.save_invoice(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Quotes: number, line items, totals and the answer, on every insert and update. Runs as the caller,
-- so `current_user` tells the owner's own edits (authenticated) from respond_to_quote.
-- ---------------------------------------------------------------------------

create or replace function public.prepare_quote()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_prefix text;
  v_next   integer;
  v_disc   numeric(12, 2);
begin
  -- What the client agreed to stays as it was.
  if tg_op = 'UPDATE' and old.status = 'accepted' then
    if (new.client_name, new.client_company, new.client_email, new.client_phone, new.client_address, new.number,
        new.issue_date, new.valid_until, new.currency, new.tax_label, new.tax_rate, new.discount_type,
        new.discount_value, new.notes, new.terms, new.items)
       is distinct from
       (old.client_name, old.client_company, old.client_email, old.client_phone, old.client_address, old.number,
        old.issue_date, old.valid_until, old.currency, old.tax_label, old.tax_rate, old.discount_type,
        old.discount_value, old.notes, old.terms, old.items)
    then
      raise exception 'An accepted quote can''t be changed. Duplicate it to make a new version.';
    end if;
    if new.status <> 'accepted' and (old.responded_name is not null or old.invoice_id is not null) then
      raise exception 'This quote was accepted, so it stays accepted. Duplicate it to make a new version.';
    end if;
  end if;

  if new.status in ('draft', 'sent') then
    new.responded_at := null;
    new.responded_name := null;
    new.response_note := null;
  elsif tg_op = 'INSERT' then
    new.responded_at := coalesce(new.responded_at, now()); -- restored from a backup
  elsif current_user = 'authenticated' then
    if new.status is distinct from old.status then
      new.responded_at := now(); -- marked by hand
      new.responded_name := null;
      new.response_note := null;
    else
      new.responded_at := old.responded_at;
      new.responded_name := old.responded_name;
      new.response_note := old.response_note;
    end if;
  end if;

  if coalesce(btrim(new.number), '') <> '' then
    new.number := btrim(new.number);
  elsif tg_op = 'UPDATE' then
    new.number := old.number;
  else
    insert into public.business_profiles (user_id) values (new.user_id) on conflict (user_id) do nothing;
    loop
      update public.business_profiles
         set next_quote_number = next_quote_number + 1
       where user_id = new.user_id
      returning quote_prefix, next_quote_number - 1 into v_prefix, v_next;
      if v_next is null then
        raise exception 'Business profile not found';
      end if;
      new.number := v_prefix || lpad(v_next::text, 4, '0');
      exit when not exists (select 1 from public.quotes q where q.user_id = new.user_id and q.number = new.number);
    end loop;
  end if;

  if jsonb_typeof(new.items) is distinct from 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'A quote needs at least one line item';
  end if;
  -- Same rounding and formula as save_invoice, so the invoice made from it comes to the same total.
  select jsonb_agg(jsonb_build_object('description', i.description, 'quantity', i.quantity, 'unit_price', i.unit_price) order by i.ord),
         coalesce(sum(round(i.quantity * i.unit_price, 2)), 0)
    into new.items, new.subtotal
    from (
      select t.ord, btrim(t.x ->> 'description') as description,
             coalesce(nullif(t.x ->> 'quantity', '')::numeric, 1)::numeric(12, 2) as quantity,
             coalesce(nullif(t.x ->> 'unit_price', '')::numeric, 0)::numeric(12, 2) as unit_price
        from jsonb_array_elements(new.items) with ordinality as t(x, ord)
    ) i;
  if exists (select 1 from jsonb_array_elements(new.items) x
              where char_length(coalesce(x ->> 'description', '')) not between 1 and 1000) then
    raise exception 'Every line item needs a description';
  end if;

  if new.discount_type = 'percent' then
    v_disc := round(new.subtotal * least(new.discount_value, 100) / 100, 2);
  else
    v_disc := new.discount_value;
  end if;
  v_disc := least(greatest(v_disc, 0), greatest(new.subtotal, 0));
  new.total := new.subtotal - v_disc + round((new.subtotal - v_disc) * new.tax_rate / 100, 2);
  return new;
end $$;

drop trigger if exists quotes_prepare on public.quotes;
create trigger quotes_prepare before insert or update on public.quotes
  for each row execute function public.prepare_quote();

drop trigger if exists quotes_touch on public.quotes;
create trigger quotes_touch before update on public.quotes
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Payments: keep invoices.amount_paid, status and paid_at in step.
--   paid in full   -> status 'paid', paid_at / method / reference from the latest payment
--   no longer full -> back to 'unpaid'
-- p_from_payments: called because payments changed. From save_invoice (false), a paid
-- invoice with no payment rows at all is left alone.
-- ---------------------------------------------------------------------------

create or replace function public.recompute_invoice_payment(p_invoice_id uuid, p_from_payments boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_inv  public.invoices;
  v_paid numeric(12, 2);
  v_last public.payments;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then
    return; -- the invoice is being deleted
  end if;

  select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = p_invoice_id;
  select * into v_last from public.payments where invoice_id = p_invoice_id
   order by paid_on desc, created_at desc limit 1;

  if v_inv.total > 0 and v_paid >= v_inv.total then
    update public.invoices
       set amount_paid = v_paid, status = 'paid',
           paid_at = v_last.paid_on, payment_method = v_last.method, payment_reference = v_last.reference
     where id = p_invoice_id;
  elsif v_inv.status = 'paid' and (p_from_payments or v_paid > 0) then
    update public.invoices
       set amount_paid = v_paid, status = 'unpaid', paid_at = null, payment_method = null, payment_reference = null
     where id = p_invoice_id;
  elsif v_inv.amount_paid is distinct from v_paid then
    update public.invoices set amount_paid = v_paid where id = p_invoice_id;
  end if;
end $$;

-- Runs as the caller (RLS applies), so callers need EXECUTE: save_invoice and the trigger call it.
revoke all on function public.recompute_invoice_payment(uuid, boolean) from public, anon;
grant execute on function public.recompute_invoice_payment(uuid, boolean) to authenticated;

create or replace function public.payments_changed()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recompute_invoice_payment(new.invoice_id, true);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.invoice_id is distinct from new.invoice_id) then
    perform public.recompute_invoice_payment(old.invoice_id, true);
  end if;
  return null;
end $$;

revoke all on function public.payments_changed() from public, anon, authenticated;

drop trigger if exists payments_changed on public.payments;
create trigger payments_changed after insert or update or delete on public.payments
  for each row execute function public.payments_changed();

-- Backfill: an invoice marked paid before payments existed gets one payment for its total.
insert into public.payments (user_id, invoice_id, amount, paid_on, method, reference)
select i.user_id, i.id, i.total, coalesce(i.paid_at, i.issue_date), i.payment_method, i.payment_reference
  from public.invoices i
 where i.status = 'paid' and i.total > 0
   and not exists (select 1 from public.payments p where p.invoice_id = i.id);

-- ---------------------------------------------------------------------------
-- Recurring invoices
-- ---------------------------------------------------------------------------

-- The run date in p_month's month: day p_day (1–28), or the last day when p_day = 0.
create or replace function public.recurring_run_date(p_month date, p_day integer)
returns date language sql immutable set search_path = '' as $$
  select case when p_day <= 0
              then (date_trunc('month', p_month::timestamp) + interval '1 month - 1 day')::date
              else date_trunc('month', p_month::timestamp)::date + (least(p_day, 28) - 1) end
$$;

-- The run date in the month after p_after.
create or replace function public.recurring_next_date(p_after date, p_day integer)
returns date language sql immutable set search_path = '' as $$
  select public.recurring_run_date((date_trunc('month', p_after::timestamp) + interval '1 month')::date, p_day)
$$;

create or replace function public.recurring_due_date(p_issue date, p_mode text, p_days integer)
returns date language sql immutable set search_path = '' as $$
  select case p_mode
           when 'end_of_month' then (date_trunc('month', p_issue::timestamp) + interval '1 month - 1 day')::date
           when 'days' then p_issue + greatest(coalesce(p_days, 0), 0)
           else null end
$$;

-- {month} → "December", {year} → "2026" (in descriptions, notes and terms).
create or replace function public.recurring_fill(p_text text, p_period date)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(p_text, '{month}', to_char(p_period, 'FMMonth')), '{year}', to_char(p_period, 'YYYY'))
$$;

-- Creates the invoice for a template's next run date and advances the schedule.
-- Internal: called by the cron runner and by run_recurring_now (which checks ownership).
create or replace function public.generate_recurring_invoice(p_template_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t       public.recurring_invoices;
  v_issue date;
  v_items jsonb;
  v_id    uuid;
begin
  select * into t from public.recurring_invoices where id = p_template_id for update;
  if not found then
    raise exception 'Recurring invoice not found';
  end if;
  v_issue := t.next_run_date;

  -- Act as the template's owner so save_invoice, numbering and defaults (auth.uid()) are theirs.
  perform set_config('request.jwt.claims', json_build_object('sub', t.user_id, 'role', 'authenticated')::text, true);

  select coalesce(jsonb_agg(jsonb_set(e.x, '{description}', to_jsonb(public.recurring_fill(e.x ->> 'description', v_issue))) order by e.o), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(t.items) with ordinality as e(x, o);

  v_id := public.save_invoice(
    jsonb_build_object(
      'client_id', t.client_id, 'client_name', t.client_name, 'client_company', t.client_company,
      'client_email', t.client_email, 'client_phone', t.client_phone, 'client_address', t.client_address,
      'number', '', 'status', case when t.auto_send then 'unpaid' else 'draft' end,
      'issue_date', v_issue, 'due_date', public.recurring_due_date(v_issue, t.due_mode, t.due_days),
      'currency', t.currency, 'tax_label', t.tax_label, 'tax_rate', t.tax_rate,
      'discount_type', t.discount_type, 'discount_value', t.discount_value,
      'notes', public.recurring_fill(t.notes, v_issue), 'terms', public.recurring_fill(t.terms, v_issue)
    ),
    v_items
  );

  update public.invoices
     set recurring_id = t.id, recurring_period = date_trunc('month', v_issue::timestamp)::date
   where id = v_id;

  -- Emailed by the Worker within a few minutes.
  if t.auto_send and t.email_client and coalesce(btrim(t.client_email), '') <> '' then
    insert into public.notification_outbox (user_id, invoice_id, kind, channel, recipient, dedupe_key)
    values (t.user_id, v_id, 'invoice_email', 'email', btrim(t.client_email), 'invoice_email:' || v_id)
    on conflict (dedupe_key) do nothing;
  end if;

  update public.recurring_invoices
     set next_run_date = public.recurring_next_date(v_issue, t.day_of_month), last_run_at = now(), last_error = null
   where id = t.id;

  return v_id;
end $$;

-- "Create next invoice now" button: same as the schedule, for your own template only.
create or replace function public.run_recurring_now(p_template_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.recurring_invoices
                  where id = p_template_id and user_id = (select auth.uid())) then
    raise exception 'Recurring invoice not found';
  end if;
  return public.generate_recurring_invoice(p_template_id);
end $$;

-- Hourly job: generates every due invoice (in each owner's time zone), at most 3 catch-up
-- periods per template per run. Errors are stored on the template instead of failing the run.
create or replace function public.run_recurring_invoices()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r       record;
  v_today date;
  v_made  integer := 0;
  v_guard integer;
begin
  for r in
    select t.id, coalesce(p.timezone, 'UTC') as tz
      from public.recurring_invoices t
      left join public.business_profiles p on p.user_id = t.user_id
     where t.active
  loop
    begin
      v_today := (now() at time zone r.tz)::date;
    exception when others then
      v_today := (now() at time zone 'UTC')::date;
    end;

    v_guard := 0;
    while v_guard < 3 and exists (
      select 1 from public.recurring_invoices where id = r.id and active and next_run_date <= v_today
    ) loop
      v_guard := v_guard + 1;
      begin
        perform public.generate_recurring_invoice(r.id);
        v_made := v_made + 1;
      exception
        when unique_violation then
          -- That month was already invoiced: skip ahead to the next one.
          update public.recurring_invoices
             set next_run_date = public.recurring_next_date(next_run_date, day_of_month), last_run_at = now()
           where id = r.id;
        when others then
          update public.recurring_invoices
             set last_error = left(sqlerrm, 500), last_run_at = now()
           where id = r.id;
          exit;
      end;
    end loop;
  end loop;
  return v_made;
end $$;

revoke all on function public.generate_recurring_invoice(uuid) from public, anon, authenticated;
revoke all on function public.run_recurring_invoices() from public, anon, authenticated;
revoke all on function public.run_recurring_now(uuid) from public, anon;
grant execute on function public.run_recurring_now(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Share links (public): read the invoice, and say "I've paid"
-- ---------------------------------------------------------------------------

-- One invoice (never a draft) by its share token, with just what's printed on it.
create or replace function public.get_shared_invoice(p_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'invoice', jsonb_build_object(
      'number', i.number, 'status', i.status, 'issue_date', i.issue_date, 'due_date', i.due_date,
      'currency', i.currency, 'client_name', i.client_name, 'client_company', i.client_company,
      'client_email', i.client_email, 'client_phone', i.client_phone, 'client_address', i.client_address,
      'tax_label', i.tax_label, 'tax_rate', i.tax_rate, 'discount_type', i.discount_type,
      'discount_value', i.discount_value, 'notes', i.notes, 'terms', i.terms, 'paid_at', i.paid_at,
      'payment_method', i.payment_method, 'payment_reference', i.payment_reference,
      'amount_paid', i.amount_paid),
    'payment_claimed', i.payment_claimed_at is not null,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('description', it.description, 'quantity', it.quantity, 'unit_price', it.unit_price)
                       order by it.position)
        from public.invoice_items it where it.invoice_id = i.id), '[]'::jsonb),
    'profile', jsonb_build_object(
      'business_name', p.business_name, 'email', p.email, 'phone', p.phone, 'website', p.website,
      'address', p.address, 'tax_id', p.tax_id, 'logo_data', p.logo_data,
      'payment_details', p.payment_details, 'payment_logos', p.payment_logos,
      -- The bank's QR only takes the business's own currency, and only while money is owed.
      'payment_qr', case when i.status = 'unpaid' and i.currency = p.default_currency then p.payment_qr end,
      'default_currency', p.default_currency,
      'invoice_accent', p.invoice_accent, 'invoice_layout', p.invoice_layout))
  from public.invoices i
  left join public.business_profiles p on p.user_id = i.user_id
  where i.share_token = p_token and i.status <> 'draft'
$$;

revoke all on function public.get_shared_invoice(uuid) from public;
grant execute on function public.get_shared_invoice(uuid) to anon, authenticated;

-- Queues an alert to the owner about something a client did on a share link. Internal.
create or replace function public.notify_owner(
  p_user_id uuid, p_kind text, p_key text, p_invoice_id uuid default null, p_quote_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.notification_settings;
begin
  select * into s from public.notification_settings where user_id = p_user_id;
  if found and not s.notify_client_actions then
    return;
  end if;
  insert into public.notification_outbox (user_id, invoice_id, quote_id, kind, channel, dedupe_key)
  values (p_user_id, p_invoice_id, p_quote_id, p_kind, case when s.telegram_chat_id is null then 'email' else 'telegram' end, p_key)
  on conflict (dedupe_key) do nothing;
end $$;

revoke all on function public.notify_owner(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- The client says they've paid. Recorded once until the owner answers it; at most one alert a day per
-- invoice. True when the claim is on record, false when the link doesn't lead to an unpaid invoice.
create or replace function public.claim_payment(p_token uuid, p_reference text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_id   uuid;
  v_user uuid;
begin
  update public.invoices
     set payment_claimed_at = now(),
         payment_claim_note = nullif(left(btrim(regexp_replace(coalesce(p_reference, ''), '\s+', ' ', 'g')), 120), '')
   where share_token = p_token and status = 'unpaid' and payment_claimed_at is null
  returning id, user_id into v_id, v_user;

  if v_id is null then
    return exists (select 1 from public.invoices where share_token = p_token and status = 'unpaid');
  end if;
  perform public.notify_owner(v_user, 'payment_claimed',
    'claimed:' || v_id || ':' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'), p_invoice_id => v_id);
  return true;
end $$;

revoke all on function public.claim_payment(uuid, text) from public;
grant execute on function public.claim_payment(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

-- "Today" in a time zone (falls back to UTC for an unknown zone).
create or replace function public.local_today(p_tz text)
returns date language plpgsql stable set search_path = '' as $$
begin
  return (now() at time zone coalesce(p_tz, 'UTC'))::date;
exception when others then
  return (now() at time zone 'UTC')::date;
end $$;

-- One-time code for t.me/<bot>?start=<code> (valid 30 minutes).
create or replace function public.create_telegram_link()
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  insert into public.notification_settings (user_id, telegram_link_code, telegram_link_expires)
  values (auth.uid(), v_code, now() + interval '30 minutes')
  on conflict (user_id) do update
    set telegram_link_code = excluded.telegram_link_code, telegram_link_expires = excluded.telegram_link_expires;
  return v_code;
end $$;

create or replace function public.disconnect_telegram()
returns void language sql security definer set search_path = '' as $$
  update public.notification_settings
     set telegram_chat_id = null, telegram_link_code = null, telegram_link_expires = null
   where user_id = auth.uid()
$$;

-- Queues a Telegram test message; false when Telegram isn't connected.
create or replace function public.send_test_notification()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.notification_settings
                  where user_id = auth.uid() and telegram_chat_id is not null) then
    return false;
  end if;
  insert into public.notification_outbox (user_id, kind, channel, dedupe_key)
  values (auth.uid(), 'test', 'telegram', 'test:' || auth.uid() || ':' || floor(extract(epoch from now()))::bigint)
  on conflict (dedupe_key) do nothing;
  return true;
end $$;

-- Queues Telegram alerts when a recurring invoice is created or an invoice is marked paid.
create or replace function public.notify_invoice_events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.notification_settings;
begin
  select * into s from public.notification_settings where user_id = new.user_id;
  if not found or s.telegram_chat_id is null then
    return new;
  end if;
  if old.recurring_id is null and new.recurring_id is not null and s.notify_created then
    insert into public.notification_outbox (user_id, invoice_id, kind, channel, dedupe_key)
    values (new.user_id, new.id, 'invoice_created', 'telegram', 'created:' || new.id)
    on conflict (dedupe_key) do nothing;
  end if;
  if old.status <> 'paid' and new.status = 'paid' and s.notify_paid then
    insert into public.notification_outbox (user_id, invoice_id, kind, channel, dedupe_key)
    values (new.user_id, new.id, 'invoice_paid', 'telegram', 'paid:' || new.id || ':' || coalesce(new.paid_at::text, ''))
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists invoices_notify on public.invoices;
create trigger invoices_notify after update on public.invoices
  for each row execute function public.notify_invoice_events();

-- Hourly: queue overdue alerts (Telegram) and client reminders (email). Each fires once per
-- invoice + due date thanks to dedupe_key; overdue alerts only look back 30 days.
create or replace function public.enqueue_due_notifications()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_total integer := 0;
  v_n     integer;
begin
  insert into public.notification_outbox (user_id, invoice_id, kind, channel, dedupe_key)
  select i.user_id, i.id, 'invoice_overdue', 'telegram', 'overdue:' || i.id || ':' || i.due_date
    from public.invoices i
    join public.notification_settings s on s.user_id = i.user_id
    left join public.business_profiles p on p.user_id = i.user_id
   where i.status = 'unpaid' and i.due_date is not null
     and s.telegram_chat_id is not null and s.notify_overdue
     and i.due_date < public.local_today(p.timezone)
     and i.due_date >= public.local_today(p.timezone) - 30
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  insert into public.notification_outbox (user_id, invoice_id, kind, channel, dedupe_key)
  select i.user_id, i.id, 'client_reminder_before', 'email', 'remind_before:' || i.id || ':' || i.due_date
    from public.invoices i
    join public.notification_settings s on s.user_id = i.user_id
    left join public.business_profiles p on p.user_id = i.user_id
   where i.status = 'unpaid' and i.due_date is not null and coalesce(i.client_email, '') <> ''
     and s.client_reminders and i.payment_claimed_at is null
     and i.due_date - s.remind_days_before = public.local_today(p.timezone)
     and i.issue_date < public.local_today(p.timezone) -- not on the day the invoice itself goes out
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  insert into public.notification_outbox (user_id, invoice_id, kind, channel, dedupe_key)
  select i.user_id, i.id, 'client_reminder_after', 'email', 'remind_after:' || i.id || ':' || i.due_date
    from public.invoices i
    join public.notification_settings s on s.user_id = i.user_id
    left join public.business_profiles p on p.user_id = i.user_id
   where i.status = 'unpaid' and i.due_date is not null and coalesce(i.client_email, '') <> ''
     and s.client_reminders and i.payment_claimed_at is null
     and i.due_date + s.remind_days_after = public.local_today(p.timezone)
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  return v_total + v_n;
end $$;

-- Emails sent to the client about one of your invoices, newest first.
create or replace function public.invoice_emails(p_invoice_id uuid)
returns table (kind text, status text, recipient text, created_at timestamptz, sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.kind, o.status, coalesce(o.recipient, i.client_email), o.created_at, o.sent_at
    from public.notification_outbox o
    join public.invoices i on i.id = o.invoice_id
   where o.invoice_id = p_invoice_id and o.channel = 'email' and i.user_id = auth.uid()
     and o.kind in ('client_reminder_before', 'client_reminder_after', 'invoice_email', 'receipt_email', 'reminder_email')
     and o.status <> 'skipped'
   order by o.id desc
   limit 20
$$;

revoke all on function public.invoice_emails(uuid) from public, anon;
grant execute on function public.invoice_emails(uuid) to authenticated;

revoke all on function public.create_telegram_link() from public, anon;
revoke all on function public.disconnect_telegram() from public, anon;
revoke all on function public.send_test_notification() from public, anon;
grant execute on function public.create_telegram_link() to authenticated;
grant execute on function public.disconnect_telegram() to authenticated;
grant execute on function public.send_test_notification() to authenticated;
revoke all on function public.enqueue_due_notifications() from public, anon, authenticated;
revoke all on function public.notify_invoice_events() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quotes: share link, the client's answer, and turning one into an invoice
-- ---------------------------------------------------------------------------

-- One quote (never a draft) by its share token, with just what's printed on it. `version` goes back
-- with the answer, so nobody accepts a quote that changed after they opened it.
create or replace function public.get_shared_quote(p_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'quote', jsonb_build_object(
      'number', q.number, 'status', q.status, 'issue_date', q.issue_date, 'valid_until', q.valid_until,
      'currency', q.currency, 'client_name', q.client_name, 'client_company', q.client_company,
      'client_email', q.client_email, 'client_phone', q.client_phone, 'client_address', q.client_address,
      'tax_label', q.tax_label, 'tax_rate', q.tax_rate, 'discount_type', q.discount_type,
      'discount_value', q.discount_value, 'notes', q.notes, 'terms', q.terms, 'items', q.items,
      'total', q.total, 'responded_at', q.responded_at, 'responded_name', q.responded_name),
    'version', q.updated_at,
    'expired', q.status = 'sent' and coalesce(q.valid_until < public.local_today(p.timezone), false),
    'profile', jsonb_build_object(
      'business_name', p.business_name, 'email', p.email, 'phone', p.phone, 'website', p.website,
      'address', p.address, 'tax_id', p.tax_id, 'logo_data', p.logo_data,
      'invoice_accent', p.invoice_accent, 'invoice_layout', p.invoice_layout))
  from public.quotes q
  left join public.business_profiles p on p.user_id = q.user_id
  where q.share_token = p_token and q.status <> 'draft'
$$;

revoke all on function public.get_shared_quote(uuid) from public;
grant execute on function public.get_shared_quote(uuid) to anon, authenticated;

-- The client accepts (with their name) or declines. Returns 'ok', or why not:
-- 'not_found', 'closed' (already answered), 'expired', or 'changed' (edited since they opened it).
create or replace function public.respond_to_quote(
  p_token uuid, p_accept boolean, p_version timestamptz, p_name text default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  q      public.quotes;
  v_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 120), '');
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  select * into q from public.quotes where share_token = p_token and status <> 'draft' for update;
  if not found or p_accept is null then
    return 'not_found';
  elsif q.status <> 'sent' then
    return 'closed';
  elsif q.valid_until < public.local_today((select p.timezone from public.business_profiles p where p.user_id = q.user_id)) then
    return 'expired';
  elsif q.updated_at is distinct from p_version then
    return 'changed';
  elsif p_accept and v_name is null then
    raise exception 'Type your name to accept the quote.';
  end if;

  update public.quotes
     set status = case when p_accept then 'accepted' else 'declined' end,
         responded_at = now(), responded_name = v_name, response_note = v_note
   where id = q.id;
  perform public.notify_owner(q.user_id, case when p_accept then 'quote_accepted' else 'quote_declined' end,
    'quote:' || q.id || ':' || extract(epoch from now()), p_quote_id => q.id);
  return 'ok';
end $$;

revoke all on function public.respond_to_quote(uuid, boolean, timestamptz, text, text) from public;
grant execute on function public.respond_to_quote(uuid, boolean, timestamptz, text, text) to anon, authenticated;

-- Creates a draft invoice from an accepted quote, dated today with the client's (or your) usual payment
-- terms. Running it again returns the same invoice. Runs as the caller, so RLS applies.
create or replace function public.convert_quote(p_quote_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  q       public.quotes;
  p       public.business_profiles;
  v_days  integer;
  v_today date;
  v_id    uuid;
begin
  select * into q from public.quotes where id = p_quote_id for update;
  if not found then
    raise exception 'Quote not found';
  elsif q.invoice_id is not null then
    return q.invoice_id;
  elsif q.status <> 'accepted' then
    raise exception 'Only an accepted quote can become an invoice';
  end if;

  select * into p from public.business_profiles where user_id = q.user_id;
  v_today := public.local_today(p.timezone);
  select c.default_due_days into v_days from public.clients c where c.id = q.client_id;
  v_days := coalesce(v_days, p.default_due_days, 14);

  v_id := public.save_invoice(
    jsonb_build_object(
      'client_id', q.client_id, 'client_name', q.client_name, 'client_company', q.client_company,
      'client_email', q.client_email, 'client_phone', q.client_phone, 'client_address', q.client_address,
      'number', '', 'status', 'draft', 'issue_date', v_today,
      'due_date', case when v_days > 0 then v_today + v_days end,
      'currency', q.currency, 'tax_label', q.tax_label, 'tax_rate', q.tax_rate,
      'discount_type', q.discount_type, 'discount_value', q.discount_value,
      'notes', coalesce(q.notes, p.default_notes), 'terms', q.terms),
    q.items);
  update public.quotes set invoice_id = v_id where id = q.id;
  return v_id;
end $$;

revoke all on function public.convert_quote(uuid) from public, anon;
grant execute on function public.convert_quote(uuid) to authenticated;

-- Emails sent to the client about one of your quotes, newest first.
create or replace function public.quote_emails(p_quote_id uuid)
returns table (kind text, status text, recipient text, created_at timestamptz, sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.kind, o.status, coalesce(o.recipient, q.client_email), o.created_at, o.sent_at
    from public.notification_outbox o
    join public.quotes q on q.id = o.quote_id
   where o.quote_id = p_quote_id and o.kind = 'quote_email' and q.user_id = auth.uid()
   order by o.id desc
   limit 20
$$;

revoke all on function public.quote_emails(uuid) from public, anon;
grant execute on function public.quote_emails(uuid) to authenticated;

alter table public.quotes enable row level security;
revoke all on public.quotes from anon;
grant select, insert, update, delete on public.quotes to authenticated;

drop policy if exists "own quotes" on public.quotes;
create policy "own quotes" on public.quotes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (client_id is null or exists (select 1 from public.clients c
                                       where c.id = client_id and c.user_id = (select auth.uid())))
    and (invoice_id is null or exists (select 1 from public.invoices i
                                        where i.id = invoice_id and i.user_id = (select auth.uid())))
  );

drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();

alter table public.expenses enable row level security;
revoke all on public.expenses from anon;
grant select, insert, update, delete on public.expenses to authenticated;

drop policy if exists "own expenses" on public.expenses;
create policy "own expenses" on public.expenses
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (client_id is null or exists (select 1 from public.clients c
                                       where c.id = client_id and c.user_id = (select auth.uid())))
  );

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.business_profiles enable row level security;
alter table public.clients           enable row level security;
alter table public.invoices          enable row level security;
alter table public.invoice_items     enable row level security;
alter table public.recurring_invoices enable row level security;

revoke all on public.business_profiles, public.clients, public.invoices, public.invoice_items, public.recurring_invoices from anon;
grant select, insert, update, delete
  on public.business_profiles, public.clients, public.invoices, public.invoice_items, public.recurring_invoices
  to authenticated;

-- Notification settings: users read/write their toggles; telegram_chat_id / link code are
-- only written by security-definer functions and the telegram-webhook Edge Function.
alter table public.notification_settings enable row level security;
alter table public.notification_outbox enable row level security;
revoke all on public.notification_settings, public.notification_outbox from anon, authenticated;
grant select on public.notification_settings to authenticated;
grant insert (user_id, notify_created, notify_overdue, notify_paid, notify_client_actions, client_reminders, remind_days_before, remind_days_after)
  on public.notification_settings to authenticated;
grant update (notify_created, notify_overdue, notify_paid, notify_client_actions, client_reminders, remind_days_before, remind_days_after)
  on public.notification_settings to authenticated;

drop policy if exists "own notification settings" on public.notification_settings;
create policy "own notification settings" on public.notification_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists notification_settings_touch on public.notification_settings;
create trigger notification_settings_touch before update on public.notification_settings
  for each row execute function public.touch_updated_at();

drop policy if exists "own recurring" on public.recurring_invoices;
create policy "own recurring" on public.recurring_invoices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (
      client_id is null
      or exists (select 1 from public.clients c
                  where c.id = client_id and c.user_id = (select auth.uid()))
    )
  );

drop policy if exists "own profile" on public.business_profiles;
create policy "own profile" on public.business_profiles
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "own clients" on public.clients;
create policy "own clients" on public.clients
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "own invoices" on public.invoices;
create policy "own invoices" on public.invoices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (
      client_id is null
      or exists (select 1 from public.clients c
                  where c.id = client_id and c.user_id = (select auth.uid()))
    )
    and (
      recurring_id is null
      or exists (select 1 from public.recurring_invoices r
                  where r.id = recurring_id and r.user_id = (select auth.uid()))
    )
  );

alter table public.payments enable row level security;
revoke all on public.payments from anon;
grant select, insert, update, delete on public.payments to authenticated;

drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.invoices i
                 where i.id = invoice_id and i.user_id = (select auth.uid()))
  );

drop policy if exists "own invoice items" on public.invoice_items;
create policy "own invoice items" on public.invoice_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.invoices i
                 where i.id = invoice_id and i.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Scheduled jobs (pg_cron)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Receipt files (Supabase Storage): private, one folder per user, 2 MB each
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoice-receipts', 'invoice-receipts', false, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "invoice receipts: read own" on storage.objects;
create policy "invoice receipts: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'invoice-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- How many receipts the user has. A policy can't count its own table, so this does it as the owner.
create or replace function public.receipt_count()
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects
   where bucket_id = 'invoice-receipts' and name like (select auth.uid())::text || '/%';
$$;
revoke all on function public.receipt_count() from public, anon;
grant execute on function public.receipt_count() to authenticated;

-- Up to 500 files each, so one account can't fill the project's storage.
drop policy if exists "invoice receipts: add own" on storage.objects;
create policy "invoice receipts: add own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'invoice-receipts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.receipt_count()) < 500
  );

drop policy if exists "invoice receipts: delete own" on storage.objects;
create policy "invoice receipts: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'invoice-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

create extension if not exists pg_cron with schema pg_catalog;

-- Recurring invoices: every hour at :05 (each template uses its owner's time zone).
select cron.schedule('invoice-app-recurring', '5 * * * *', 'select public.run_recurring_invoices()');

-- Overdue alerts + client reminders: queued every hour at :10.
select cron.schedule('invoice-app-due-alerts', '10 * * * *', 'select public.enqueue_due_notifications()');

-- Telegram delivery: every 5 minutes, call the notify-dispatch Edge Function — only when something is queued.
-- (Emails are sent by the Worker's own cron trigger, see wrangler.jsonc.)
-- Uses the project's public (anon) key; the function is idempotent and only sends queued messages.
create extension if not exists pg_net with schema extensions;
select cron.schedule(
  'invoice-app-notify',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := 'https://pojgvkyzeyqpmsbimgcv.supabase.co/functions/v1/notify-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBvamd2a3l6ZXlxcG1zYmltZ2N2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzk2MzUyOTEsImV4cCI6MjA1NTIxMTI5MX0.BRCIb8HXcG4GXcrfpiSrgyR6WF9yzD8ONJjw7xuVdjY'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
  where exists (select 1 from public.notification_outbox where channel = 'telegram' and status in ('pending', 'sending'))
  $cron$
);
