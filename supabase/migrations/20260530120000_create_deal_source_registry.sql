-- Trusted deal source registry for future ShelfProof Deal Brain source-first/store-first discovery.
-- This is system-managed foundation only. App clients should not write directly to this table.

create table if not exists public.deal_source_registry (
  id uuid primary key default gen_random_uuid(),
  source_name text not null,
  source_url text not null,
  source_domain text,
  brand_name text,
  store_name text,
  store_chain text,
  source_type text not null,
  source_scope text not null default 'brand_or_chain',
  country text not null default 'US',
  state text,
  city text,
  postal_code text,
  place_id text,
  store_id uuid,
  is_official_source boolean not null default false,
  is_active boolean not null default true,
  crawl_allowed boolean not null default true,
  robots_checked_at timestamptz,
  extraction_mode text not null default 'html',
  requires_ocr boolean not null default false,
  requires_js boolean not null default false,
  trust_score numeric not null default 0.50,
  success_count integer not null default 0,
  failure_count integer not null default 0,
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_failure_reason text,
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint deal_source_registry_source_type_check check (
    source_type in (
      'weekly_ad',
      'coupon_page',
      'sale_page',
      'clearance_page',
      'local_ad',
      'warehouse_savings',
      'restaurant_specials',
      'promotion_page',
      'retailer_homepage',
      'other'
    )
  ),
  constraint deal_source_registry_source_scope_check check (
    source_scope in (
      'brand_or_chain',
      'specific_store',
      'city',
      'state',
      'national',
      'online'
    )
  ),
  constraint deal_source_registry_extraction_mode_check check (
    extraction_mode in (
      'html',
      'text',
      'pdf',
      'image',
      'ocr',
      'manual',
      'unknown'
    )
  ),
  constraint deal_source_registry_trust_score_check check (
    trust_score >= 0 and trust_score <= 1
  )
);

comment on table public.deal_source_registry is
  'System-managed registry of trusted retailer and brand deal sources for future ShelfProof Deal Brain discovery. App clients should not write directly to this table.';

comment on column public.deal_source_registry.store_id is
  'Optional store identifier for future linkage. Intentionally not a foreign key in this migration to avoid dependency risk.';

comment on column public.deal_source_registry.metadata is
  'JSONB metadata for source-specific extraction hints, crawl notes, and future system-managed diagnostics.';

create unique index if not exists deal_source_registry_source_url_uidx
  on public.deal_source_registry (source_url);

create index if not exists deal_source_registry_source_domain_lower_idx
  on public.deal_source_registry (lower(source_domain));

create index if not exists deal_source_registry_brand_name_lower_idx
  on public.deal_source_registry (lower(brand_name));

create index if not exists deal_source_registry_store_name_lower_idx
  on public.deal_source_registry (lower(store_name));

create index if not exists deal_source_registry_store_chain_lower_idx
  on public.deal_source_registry (lower(store_chain));

create index if not exists deal_source_registry_source_type_idx
  on public.deal_source_registry (source_type);

create index if not exists deal_source_registry_source_scope_idx
  on public.deal_source_registry (source_scope);

create index if not exists deal_source_registry_country_state_city_idx
  on public.deal_source_registry (country, state, city);

create index if not exists deal_source_registry_place_id_idx
  on public.deal_source_registry (place_id);

create index if not exists deal_source_registry_store_id_idx
  on public.deal_source_registry (store_id);

create index if not exists deal_source_registry_is_active_idx
  on public.deal_source_registry (is_active);

create index if not exists deal_source_registry_metadata_gin_idx
  on public.deal_source_registry using gin (metadata);

create or replace function public.touch_deal_source_registry_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_deal_source_registry_updated_at on public.deal_source_registry;

create trigger trg_deal_source_registry_updated_at
before update on public.deal_source_registry
for each row
execute function public.touch_deal_source_registry_updated_at();

alter table public.deal_source_registry enable row level security;

comment on function public.touch_deal_source_registry_updated_at() is
  'System-managed updated_at trigger for deal_source_registry.';