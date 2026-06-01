-- Core baseline repair for local migration replay.
-- This migration exists because later checked-in migrations assume these tables already exist.
-- It is intentionally idempotent and avoids later indexes/triggers that are already handled downstream.
-- Review carefully before any remote application.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Baseline table: products.
-- Remote schema is the source of truth for local replay compatibility.
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  aisle text,
  section text,
  store text,
  confidence bigint,
  created_at timestamptz default now(),
  confirmations bigint default 0,
  verification_status text default 'unverified',
  last_verified_at timestamptz,
  notes text,
  barcode text
);

alter table public.products enable row level security;

-- Baseline table: stores.
-- Keep the structure minimal and stable; later migrations can add more if needed.
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  address text,
  city text,
  state text,
  zip text,
  chain text,
  latitude numeric,
  longitude numeric,
  google_place_id text unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_stores_lat_lng on public.stores(latitude, longitude);
alter table public.stores enable row level security;

-- Baseline table: catalog_products.
-- Later migrations add identity-rescue columns and indexes; do not duplicate them here.
create table if not exists public.catalog_products (
  id uuid primary key default gen_random_uuid(),
  barcode text not null unique,
  product_name text not null,
  image_url text,
  brand text,
  source text default 'manual',
  corrected_by_user boolean default false,
  created_at timestamptz default now(),
  size_value text,
  size_unit text,
  quantity text,
  category text,
  verified_image_url text,
  verified_image boolean not null default false,
  image_source text,
  image_verified_at timestamptz
);

alter table public.catalog_products enable row level security;

-- Baseline table: product_locations.
-- This is the first table referenced by later checked-in migrations, so it must exist before they run.
create table if not exists public.product_locations (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  store_id uuid references public.stores(id) on delete cascade,
  aisle text,
  section text,
  shelf text,
  notes text,
  confidence_score numeric,
  last_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  barcode text,
  source text,
  price numeric(10,2),
  avg_price numeric,
  price_count integer default 0,
  price_confidence integer default 0,
  price_type text default 'each',
  product_name text,
  brand text,
  category text,
  size_value text,
  size_unit text,
  display_size text,
  canonical_product_key text,
  store_name text,
  linked_catalog_product_id uuid,
  legacy_link_status text,
  legacy_link_notes text,
  constraint product_locations_product_id_store_id_key unique (product_id, store_id)
);

create unique index if not exists product_locations_unique_store_barcode
  on public.product_locations (store_id, barcode);

alter table public.product_locations enable row level security;

-- Baseline table: location_confirmations.
-- Omit the profiles foreign key here because profiles is created by an existing later migration.
create table if not exists public.location_confirmations (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete cascade,
  store_id uuid references public.stores(id) on delete cascade,
  user_id uuid,
  action_type text not null,
  aisle text,
  section text,
  shelf text,
  notes text,
  created_at timestamptz not null default now(),
  barcode text,
  source text
);

create index if not exists idx_location_confirmations_barcode
  on public.location_confirmations (barcode);

create index if not exists idx_location_confirmations_barcode_store
  on public.location_confirmations (barcode, store_id, action_type);

create index if not exists idx_location_confirmations_store_id
  on public.location_confirmations (store_id);

alter table public.location_confirmations enable row level security;

-- Deliberately omit broad policies, the product_locations price trigger,
-- and later rescue indexes here so downstream migrations remain authoritative.