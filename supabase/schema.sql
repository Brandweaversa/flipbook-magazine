-- =====================================================================
--  FLIPBOOK MAGAZINE - ONE-CLICK DATABASE SETUP
--  How to use: open Supabase > SQL Editor > New query > paste ALL of
--  this file > click RUN. That's it. Do not change anything below.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) TABLES
-- ---------------------------------------------------------------------

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  page_number int not null,
  image_path text not null,
  created_at timestamptz not null default now(),
  unique (book_id, page_number)
);

-- Clickable link boxes (hotspots) on a page.
-- x, y, w, h are percentages of the page image (0-100),
-- so they keep working on every screen size.
create table if not exists public.links (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  page_number int not null,
  label text,
  url text not null,
  x numeric not null default 0,
  y numeric not null default 0,
  w numeric not null default 20,
  h numeric not null default 10,
  created_at timestamptz not null default now()
);

-- Comments belong to a logged-in user and to a spot on a page.
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  page_number int not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  body text not null,
  x numeric,
  y numeric,
  created_at timestamptz not null default now()
);

-- Reading state: remembers the page each reader stopped on.
-- Built ready for the future collab feature (per-user state, JSON data).
create table if not exists public.states (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  page_number int not null default 1,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (book_id, user_id)
);

create index if not exists comments_book_page_idx on public.comments (book_id, page_number);
create index if not exists links_book_page_idx on public.links (book_id, page_number);

-- ---------------------------------------------------------------------
-- 2) SECURITY RULES (RLS)
--    Anyone can READ the magazines.
--    Only logged-in users (you create those accounts) can write.
-- ---------------------------------------------------------------------

alter table public.books enable row level security;
alter table public.pages enable row level security;
alter table public.links enable row level security;
alter table public.comments enable row level security;
alter table public.states enable row level security;

-- Books
create policy "anyone can read books" on public.books
  for select using (true);
create policy "logged in can create books" on public.books
  for insert with check (auth.role() = 'authenticated');
create policy "logged in can update books" on public.books
  for update using (auth.role() = 'authenticated');
create policy "logged in can delete books" on public.books
  for delete using (auth.role() = 'authenticated');

-- Pages
create policy "anyone can read pages" on public.pages
  for select using (true);
create policy "logged in can create pages" on public.pages
  for insert with check (auth.role() = 'authenticated');
create policy "logged in can update pages" on public.pages
  for update using (auth.role() = 'authenticated');
create policy "logged in can delete pages" on public.pages
  for delete using (auth.role() = 'authenticated');

-- Links
create policy "anyone can read links" on public.links
  for select using (true);
create policy "logged in can create links" on public.links
  for insert with check (auth.role() = 'authenticated');
create policy "logged in can update links" on public.links
  for update using (auth.role() = 'authenticated');
create policy "logged in can delete links" on public.links
  for delete using (auth.role() = 'authenticated');

-- Comments
create policy "anyone can read comments" on public.comments
  for select using (true);
create policy "logged in can comment as themselves" on public.comments
  for insert with check (auth.role() = 'authenticated' and auth.uid() = user_id);
create policy "users can edit own comments" on public.comments
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users can delete own comments" on public.comments
  for delete using (auth.uid() = user_id);

-- States (private per user)
create policy "users can read own state" on public.states
  for select using (auth.uid() = user_id);
create policy "users can save own state" on public.states
  for insert with check (auth.uid() = user_id);
create policy "users can update own state" on public.states
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users can delete own state" on public.states
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- 3) IMAGE STORAGE
--    Creates a public bucket called "magazine-pages"
--    (this replaces you having to click through the Storage menus).
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('magazine-pages', 'magazine-pages', true)
on conflict (id) do nothing;

create policy "anyone can read magazine images" on storage.objects
  for select using (bucket_id = 'magazine-pages');
create policy "logged in can upload magazine images" on storage.objects
  for insert with check (bucket_id = 'magazine-pages' and auth.role() = 'authenticated');
create policy "logged in can update magazine images" on storage.objects
  for update using (bucket_id = 'magazine-pages' and auth.role() = 'authenticated');
create policy "logged in can delete magazine images" on storage.objects
  for delete using (bucket_id = 'magazine-pages' and auth.role() = 'authenticated');

-- Done! If it says "Success. No rows returned" everything worked.
