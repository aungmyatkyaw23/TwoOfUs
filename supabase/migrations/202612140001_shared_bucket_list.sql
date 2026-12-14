-- Shared Bucket List: only the two authenticated pair members can read or change items.
create table if not exists public.shared_bucket_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  category text not null default 'Dates' check (category in ('Dates', 'Travel', 'Food', 'Cozy nights')),
  target_date date,
  note text check (note is null or char_length(note) <= 500),
  is_done boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shared_bucket_items_created_idx
  on public.shared_bucket_items (created_at desc);

alter table public.shared_bucket_items enable row level security;
drop policy if exists "Pair members read bucket list" on public.shared_bucket_items;
create policy "Pair members read bucket list" on public.shared_bucket_items
  for select to authenticated using ((select public.is_pair_member()));
drop policy if exists "Pair members add bucket items" on public.shared_bucket_items;
create policy "Pair members add bucket items" on public.shared_bucket_items
  for insert to authenticated with check ((select public.is_pair_member()) and created_by = (select auth.uid()));
drop policy if exists "Pair members update bucket items" on public.shared_bucket_items;
create policy "Pair members update bucket items" on public.shared_bucket_items
  for update to authenticated using ((select public.is_pair_member()))
  with check ((select public.is_pair_member()));
drop policy if exists "Pair members delete bucket items" on public.shared_bucket_items;
create policy "Pair members delete bucket items" on public.shared_bucket_items
  for delete to authenticated using ((select public.is_pair_member()));

revoke all on public.shared_bucket_items from anon, authenticated;
grant select, insert, update, delete on public.shared_bucket_items to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.shared_bucket_items;
exception when duplicate_object then null;
end $$;
