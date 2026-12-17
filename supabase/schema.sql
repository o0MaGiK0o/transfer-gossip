-- Shared reader ratings for Transfer Gossip.
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run.
-- Safe to run again: it only creates what is missing and replaces the summary function.

-- One row per reader per source. Each browser gets an invisible anonymous Supabase
-- sign-in, so a reader can change their own stars but can't vote twice.
create table if not exists public.ratings (
  source_id  text        not null check (char_length(source_id) between 1 and 80),
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  stars      smallint    not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (source_id, user_id)
);

alter table public.ratings enable row level security;

-- Readers can only see and change their own rows. Everyone sees totals through
-- rating_summary() below, never who voted what.
drop policy if exists "read own ratings"   on public.ratings;
drop policy if exists "add own ratings"    on public.ratings;
drop policy if exists "change own ratings" on public.ratings;
create policy "read own ratings"   on public.ratings for select to authenticated using (user_id = auth.uid());
create policy "add own ratings"    on public.ratings for insert to authenticated with check (user_id = auth.uid());
create policy "change own ratings" on public.ratings for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.ratings from anon;
grant select, insert, update on public.ratings to authenticated;

-- Keep updated_at honest on changes.
create or replace function public.ratings_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists ratings_touch on public.ratings;
create trigger ratings_touch before update on public.ratings for each row execute function public.ratings_touch();

-- Average stars and number of readers for every rated source. Public, read-only.
create or replace function public.rating_summary()
returns table (source_id text, avg numeric, n bigint)
language sql stable security definer set search_path = public as $$
  select source_id, round(avg(stars)::numeric, 1), count(*) from public.ratings group by source_id
$$;
revoke all on function public.rating_summary() from public;
grant execute on function public.rating_summary() to anon, authenticated;
