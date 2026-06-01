-- ShelfProof Deal Brain item-intent catalog foundation.
-- This migration creates metadata only for future intent planning.
-- It intentionally does not store deals, prices, or user-facing outputs.

create table if not exists public.deal_intent_catalog (
  id uuid primary key default gen_random_uuid(),
  intent_key text not null,
  display_name text not null,
  category text not null,
  subcategory text,
  aliases text[] not null default '{}',
  search_terms text[] not null default '{}',
  negative_terms text[] not null default '{}',
  likely_store_types text[] not null default '{}',
  likely_store_chains text[] not null default '{}',
  priority_score numeric not null default 0.50,
  seasonal_tags text[] not null default '{}',
  military_relevant boolean not null default false,
  household_relevant boolean not null default true,
  is_active boolean not null default true,
  is_seeded boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint deal_intent_catalog_priority_score_check check (
    priority_score >= 0 and priority_score <= 1
  ),
  constraint deal_intent_catalog_category_check check (
    category in (
      'grocery_staple',
      'meat_protein',
      'produce',
      'household_essential',
      'baby_family',
      'personal_care',
      'pharmacy_wellness',
      'pet_supply',
      'clothing_shoes',
      'electronics',
      'home_kitchen',
      'tools_home_improvement',
      'auto_travel',
      'seasonal',
      'other'
    )
  )
);

comment on table public.deal_intent_catalog is
  'Powers item-intent Deal Brain planning by storing purchase intent metadata only. This table does not store deals, prices, or user-facing results. Locality verification still controls whether anything can become a local deal.';

comment on column public.deal_intent_catalog.intent_key is
  'Stable system key for an intent (for example eggs, laundry_detergent, tv).';

comment on column public.deal_intent_catalog.metadata is
  'System-managed JSON metadata for future intent tuning and planner diagnostics.';

create unique index if not exists deal_intent_catalog_intent_key_uidx
  on public.deal_intent_catalog (intent_key);

create index if not exists deal_intent_catalog_category_idx
  on public.deal_intent_catalog (category);

create index if not exists deal_intent_catalog_subcategory_idx
  on public.deal_intent_catalog (subcategory);

create index if not exists deal_intent_catalog_is_active_idx
  on public.deal_intent_catalog (is_active);

create index if not exists deal_intent_catalog_priority_score_idx
  on public.deal_intent_catalog (priority_score);

create index if not exists deal_intent_catalog_aliases_gin_idx
  on public.deal_intent_catalog using gin (aliases);

create index if not exists deal_intent_catalog_search_terms_gin_idx
  on public.deal_intent_catalog using gin (search_terms);

create index if not exists deal_intent_catalog_likely_store_types_gin_idx
  on public.deal_intent_catalog using gin (likely_store_types);

create index if not exists deal_intent_catalog_likely_store_chains_gin_idx
  on public.deal_intent_catalog using gin (likely_store_chains);

create index if not exists deal_intent_catalog_seasonal_tags_gin_idx
  on public.deal_intent_catalog using gin (seasonal_tags);

create index if not exists deal_intent_catalog_metadata_gin_idx
  on public.deal_intent_catalog using gin (metadata);

create or replace function public.touch_deal_intent_catalog_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_deal_intent_catalog_updated_at on public.deal_intent_catalog;

create trigger trg_deal_intent_catalog_updated_at
before update on public.deal_intent_catalog
for each row
execute function public.touch_deal_intent_catalog_updated_at();

alter table public.deal_intent_catalog enable row level security;

comment on function public.touch_deal_intent_catalog_updated_at() is
  'System-managed updated_at trigger for deal_intent_catalog.';
