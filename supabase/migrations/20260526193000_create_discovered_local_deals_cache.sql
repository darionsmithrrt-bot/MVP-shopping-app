create table if not exists public.discovered_local_deals_cache (
  cache_key text primary key,
  latitude double precision not null,
  longitude double precision not null,
  radius_miles numeric(6,2) not null,
  location_name text,
  search_term text,
  deal_categories jsonb not null default '[]'::jsonb,
  provider text not null default 'serpapi',
  request_query text not null,
  deals jsonb not null default '[]'::jsonb,
  result_count integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists discovered_local_deals_cache_expires_at_idx
  on public.discovered_local_deals_cache (expires_at);

create or replace function public.touch_discovered_local_deals_cache_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_discovered_local_deals_cache_updated_at on public.discovered_local_deals_cache;

create trigger trg_discovered_local_deals_cache_updated_at
before update on public.discovered_local_deals_cache
for each row
execute function public.touch_discovered_local_deals_cache_updated_at();
