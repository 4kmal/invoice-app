-- Ideas page (src/pages/Ideas.tsx): the owner's personal idea bank.
--
-- Not part of schema.sql on purpose. `ideas` and `tabcard` came from the older Idea Bank app and exist only in
-- the owner's own Supabase project; without them the page never shows. Safe to run twice.
--
-- ideas:   one row per card. `ideas` (json) holds its notes:
--          [{ "id", "content", "urgency": Important|Medium|Maybe, "completed", "images": [storage paths],
--             "due": "YYYY-MM-DD", "format": "text" }]   (no format = HTML from the old app)
-- tabcard: one row per tab. `type` is both its key and its name.

begin;

-- 1. A copy of both tables as they were. Nobody reaches it through the app; look at it in the Supabase dashboard.
create table if not exists public.ideas_backup as table public.ideas;
create table if not exists public.tabcard_backup as table public.tabcard;
alter table public.ideas_backup enable row level security;
alter table public.tabcard_backup enable row level security;
revoke all on public.ideas_backup, public.tabcard_backup from public, anon, authenticated;

-- 2. Only the owner can read or change them. Every invoice app user has the "authenticated" role, so the
--    policies name the owner instead.
do $lock$
declare owner_id uuid;
begin
  select id into strict owner_id from auth.users; -- stops here unless there is exactly one account

  alter table public.ideas enable row level security;
  alter table public.tabcard enable row level security;
  drop policy if exists "Allow all operations for authenticated users" on public.ideas;
  drop policy if exists "owner only" on public.ideas;
  drop policy if exists "owner only" on public.tabcard;
  execute format('create policy "owner only" on public.ideas for all to authenticated using ((select auth.uid()) = %1$L) with check ((select auth.uid()) = %1$L)', owner_id);
  execute format('create policy "owner only" on public.tabcard for all to authenticated using ((select auth.uid()) = %1$L) with check ((select auth.uid()) = %1$L)', owner_id);
end
$lock$;

revoke all on public.ideas, public.tabcard from anon;
revoke truncate, references, trigger on public.ideas, public.tabcard from authenticated; -- row security doesn't cover truncate
alter function public.rename_tab_type(text, text, text) security invoker; -- it ran with full rights for anyone
revoke execute on function public.rename_tab_type(text, text, text), public.add_tab_type(text),
  public.relocate_idea(uuid, text), public.refresh_tab_counts(), public.get_tab_counts() from public, anon;
grant execute on function public.rename_tab_type(text, text, text), public.add_tab_type(text),
  public.relocate_idea(uuid, text), public.refresh_tab_counts(), public.get_tab_counts() to authenticated;

-- 3. When a card last changed, so an old browser tab can't overwrite newer notes (changeNotes in src/lib/ideas.ts).
alter table public.ideas add column if not exists updated_at timestamptz not null default now();
drop trigger if exists ideas_touch on public.ideas;
create trigger ideas_touch before update on public.ideas
  for each row execute function public.touch_updated_at();

-- 4. Your own tabs. The old rule allowed only four fixed ones. Now a card's tab must exist: renaming a tab takes
--    its cards along, and a tab with cards in it can't be deleted.
alter table public.ideas drop constraint if exists ideas_type_check;
alter table public.ideas drop constraint if exists ideas_type_fkey;
alter table public.ideas add constraint ideas_type_fkey
  foreign key (type) references public.tabcard (type) on update cascade;
create index if not exists ideas_type_idx on public.ideas (type);

do $order$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'tabcard' and column_name = 'position') then
    alter table public.tabcard add column position integer not null default 0;
    update public.tabcard t set position = o.n
      from (select type, row_number() over (order by array_position(array['ideas', 'projects', 'todo', 'resources'], type) nulls last, type) as n
              from public.tabcard) o
     where o.type = t.type;
  end if;
end
$order$;

notify pgrst, 'reload schema';

commit;
