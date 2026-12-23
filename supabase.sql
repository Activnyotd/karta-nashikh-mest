-- Выполнить целиком в Supabase → SQL Editor → New query.
create extension if not exists pgcrypto;

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 90),
  town text not null check (char_length(town) between 2 and 100),
  region text default '',
  description text not null check (char_length(description) between 10 and 600),
  category text not null default 'other' check (category in ('nature','architecture','views','water','leisure','other')),
  lat double precision not null check (lat between 41 and 82),
  lng double precision not null check (lng between 19 and 180),
  photo_url text,
  created_at timestamptz not null default now()
);

alter table public.places enable row level security;
drop policy if exists "Anyone can read places" on public.places;
create policy "Anyone can read places" on public.places for select using (true);
drop policy if exists "Anyone can add places" on public.places;
create policy "Anyone can add places" on public.places for insert with check (
  char_length(title) between 2 and 90 and
  char_length(town) between 2 and 100 and
  char_length(description) between 10 and 600 and
  lat between 41 and 82 and lng between 19 and 180
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-photos', 'place-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=5242880, allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can view place photos" on storage.objects;
create policy "Public can view place photos" on storage.objects for select using (bucket_id = 'place-photos');
drop policy if exists "Anyone can upload place photos" on storage.objects;
create policy "Anyone can upload place photos" on storage.objects for insert with check (bucket_id = 'place-photos' and lower(storage.extension(name)) in ('jpg','jpeg','png','webp'));
