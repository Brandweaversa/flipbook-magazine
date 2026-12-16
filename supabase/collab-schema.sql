-- =====================================================================
--  FLIPBOOK MAGAZINE - COLLABORATION UPGRADE (run in Supabase SQL Editor)
--  How to use: Supabase > SQL Editor > New query > paste ALL of this
--  file > click RUN. Safe to run more than once (nothing duplicates).
--  It adds: team profiles, magazine membership, threaded/mention/
--  resolve/attach upgrades for comments, notifications, an activity
--  feed, an attachments bucket, and realtime live updates.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) PROFILES  (a small "name card" for every account)
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  color text,
  status text not null default 'available',   -- available | busy | away
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles readable by team" on public.profiles;
create policy "profiles readable by team" on public.profiles
  for select using (auth.role() = 'authenticated');

drop policy if exists "users can create own profile" on public.profiles;
create policy "users can create own profile" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "users can update own profile" on public.profiles;
create policy "users can update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
grant insert, update on public.profiles to authenticated;

-- Backfill profiles for accounts that already exist
insert into public.profiles (id, email, display_name)
select u.id, u.email, split_part(coalesce(u.email, 'friend'), '@', 1)
from auth.users u
on conflict (id) do nothing;

-- Auto-create a profile whenever a new account is created
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    split_part(coalesce(new.email, 'friend'), '@', 1)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 2) MAGAZINE MEMBERS  (assign people to a magazine with a role)
-- ---------------------------------------------------------------------

create table if not exists public.magazine_members (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'editor',        -- owner | editor | reviewer | viewer
  created_at timestamptz not null default now(),
  unique (book_id, user_id)
);

alter table public.magazine_members enable row level security;

drop policy if exists "team lists readable" on public.magazine_members;
create policy "team lists readable" on public.magazine_members
  for select using (auth.role() = 'authenticated');

drop policy if exists "logged in can manage members" on public.magazine_members;
create policy "logged in can manage members" on public.magazine_members
  for insert with check (auth.role() = 'authenticated');
drop policy if exists "logged in can update members" on public.magazine_members;
create policy "logged in can update members" on public.magazine_members
  for update using (auth.role() = 'authenticated');
drop policy if exists "logged in can remove members" on public.magazine_members;
create policy "logged in can remove members" on public.magazine_members
  for delete using (auth.role() = 'authenticated');

grant select, insert, update, delete on public.magazine_members to authenticated;

-- ---------------------------------------------------------------------
-- 3) COMMENTS UPGRADE
--    parent_id     -> replies (threads)
--    resolved      -> resolve / reopen a thread
--    mentions      -> @mention teammates (they get notified)
--    attachment    -> reference images
--    page_number   -> becomes optional: NULL = internal team discussion
-- ---------------------------------------------------------------------

alter table public.comments alter column page_number drop not null;

alter table public.comments
  add column if not exists parent_id uuid references public.comments(id) on delete cascade;
alter table public.comments
  add column if not exists resolved boolean not null default false;
alter table public.comments
  add column if not exists resolved_at timestamptz;
alter table public.comments
  add column if not exists resolved_by uuid;
alter table public.comments
  add column if not exists mentions uuid[] not null default '{}';
alter table public.comments
  add column if not exists attachment_path text;
alter table public.comments
  add column if not exists updated_at timestamptz not null default now();

create index if not exists comments_parent_idx on public.comments (parent_id);

-- Reading rules:
--   * everyone can read page comments (the magazine is public)
--   * only logged-in team members can read the internal discussion
drop policy if exists "anyone can read comments" on public.comments;
create policy "anyone can read page comments" on public.comments
  for select using (page_number is not null);
drop policy if exists "team can read internal comments" on public.comments;
create policy "team can read internal comments" on public.comments
  for select using (auth.role() = 'authenticated');

-- Update rule: any logged-in team member may resolve/reopen a thread.
-- (Previously only the author could edit. The team is small and trusted
--  - accounts are created by the magazine owner.)
drop policy if exists "users can edit own comments" on public.comments;
drop policy if exists "team can update comments" on public.comments;
create policy "team can update comments" on public.comments
  for update using (auth.role() = 'authenticated');

grant select on public.comments to anon;
grant select, insert, update, delete on public.comments to authenticated;

-- ---------------------------------------------------------------------
-- 4) NOTIFICATIONS  (mentions, replies, resolutions, page changes)
-- ---------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid,
  actor_name text,
  type text not null,               -- mention | reply | resolved | assigned | page_changed
  book_id uuid,
  book_title text,
  slug text,
  page_number int,
  body text,
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "users read own notifications" on public.notifications;
create policy "users read own notifications" on public.notifications
  for select using (auth.uid() = user_id);
drop policy if exists "users update own notifications" on public.notifications;
create policy "users update own notifications" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "logged in can send notifications" on public.notifications;
create policy "logged in can send notifications" on public.notifications
  for insert with check (auth.role() = 'authenticated');

grant select, insert, update on public.notifications to authenticated;

-- ---------------------------------------------------------------------
-- 5) ACTIVITY FEED  (who did what, shown live in the team panel)
-- ---------------------------------------------------------------------

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  actor_id uuid,
  actor_name text,
  action text not null,            -- uploaded | replaced | removed_page | commented | ...
  object_type text not null default '',
  page_number int,
  details text,
  created_at timestamptz not null default now()
);

create index if not exists activity_book_idx on public.activity_log (book_id, created_at desc);

alter table public.activity_log enable row level security;

drop policy if exists "team can read activity" on public.activity_log;
create policy "team can read activity" on public.activity_log
  for select using (auth.role() = 'authenticated');
drop policy if exists "logged in can log activity" on public.activity_log;
create policy "logged in can log activity" on public.activity_log
  for insert with check (auth.role() = 'authenticated');

grant select, insert on public.activity_log to authenticated;

-- ---------------------------------------------------------------------
-- 6) LIVE UPDATES (realtime) for comments, notifications, activity
-- ---------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.comments;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.activity_log;
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------
-- 7) REFERENCE IMAGE STORAGE for comments ("comment-attachments")
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('comment-attachments', 'comment-attachments', true)
on conflict (id) do nothing;

drop policy if exists "anyone can read comment attachments" on storage.objects;
create policy "anyone can read comment attachments" on storage.objects
  for select using (bucket_id = 'comment-attachments');

drop policy if exists "logged in can upload comment attachments" on storage.objects;
create policy "logged in can upload comment attachments" on storage.objects
  for insert with check (bucket_id = 'comment-attachments' and auth.role() = 'authenticated');

drop policy if exists "logged in can update comment attachments" on storage.objects;
create policy "logged in can update comment attachments" on storage.objects
  for update using (bucket_id = 'comment-attachments' and auth.role() = 'authenticated');

drop policy if exists "logged in can delete comment attachments" on storage.objects;
create policy "logged in can delete comment attachments" on storage.objects
  for delete using (bucket_id = 'comment-attachments' and auth.role() = 'authenticated');

-- Done! "Success. No rows returned" means everything worked.
