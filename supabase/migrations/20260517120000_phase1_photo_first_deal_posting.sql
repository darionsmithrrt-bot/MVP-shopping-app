create table if not exists public.store_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  notify_deals boolean not null default true,
  notify_item_sales boolean not null default true,
  notify_promotions boolean not null default true,
  notify_clearance boolean not null default true,
  notify_expiring_deals boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_subscriptions_user_store_idx unique (user_id, store_id)
);

create index if not exists store_subscriptions_user_id_idx
  on public.store_subscriptions(user_id);

create index if not exists store_subscriptions_store_id_idx
  on public.store_subscriptions(store_id);

alter table public.store_subscriptions enable row level security;

drop policy if exists "Users can read own store subscriptions" on public.store_subscriptions;
create policy "Users can read own store subscriptions"
on public.store_subscriptions
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can insert own store subscriptions" on public.store_subscriptions;
create policy "Users can insert own store subscriptions"
on public.store_subscriptions
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own store subscriptions" on public.store_subscriptions;
create policy "Users can update own store subscriptions"
on public.store_subscriptions
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can delete own store subscriptions" on public.store_subscriptions;
create policy "Users can delete own store subscriptions"
on public.store_subscriptions
for delete
to authenticated
using (auth.uid() = user_id);

create table if not exists public.deal_posts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  posted_by uuid not null references public.profiles(id) on delete cascade,
  product_id uuid null references public.catalog_products(id) on delete set null,
  barcode text null,

  deal_kind text not null default 'unknown',
  deal_scope text not null default 'unknown',
  promotion_type text not null default 'unknown',

  product_name text null,
  brand text null,
  category text null,
  display_title text null,
  display_subtitle text null,

  sale_price numeric(10,2) null,
  regular_price numeric(10,2) null,
  unit_price numeric(10,2) null,
  price_type text not null default 'each',
  discount_percent numeric(5,2) null,
  discount_amount numeric(10,2) null,
  buy_quantity integer null,
  get_quantity integer null,
  bundle_quantity integer null,
  bundle_price numeric(10,2) null,
  minimum_spend numeric(10,2) null,
  limit_quantity integer null,

  sale_terms text null,
  requires_loyalty_card boolean not null default false,
  coupon_required boolean not null default false,
  digital_coupon_required boolean not null default false,

  starts_at timestamptz null,
  ends_at timestamptz null,
  expires_at timestamptz null,

  status text not null default 'active',
  needs_review boolean not null default false,
  ai_confidence numeric(5,2) null default 0,
  confirmation_count integer not null default 0,
  still_active_count integer not null default 0,
  ended_count integer not null default 0,
  flag_count integer not null default 0,

  proof_photo_url text not null,
  thumbnail_url text null,
  ai_raw_text text null,
  source text not null default 'photo_deal_post',

  aisle text null,
  section text null,
  shelf text null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint deal_posts_deal_kind_check check (
    deal_kind in ('item_sale', 'promotion', 'price_drop', 'clearance', 'unknown')
  ),
  constraint deal_posts_deal_scope_check check (
    deal_scope in ('item_specific', 'brand', 'category', 'storewide', 'unknown')
  ),
  constraint deal_posts_promotion_type_check check (
    promotion_type in (
      'bogo',
      'multibuy',
      'percent_off',
      'dollars_off',
      'coupon',
      'loyalty_price',
      'spend_threshold',
      'category_sale',
      'brand_promotion',
      'storewide',
      'clearance',
      'unknown'
    )
  ),
  constraint deal_posts_status_check check (
    status in ('active', 'needs_confirmation', 'expired', 'ended', 'flagged', 'removed')
  )
);

create index if not exists deal_posts_store_status_created_idx
  on public.deal_posts(store_id, status, created_at desc);

create index if not exists deal_posts_store_kind_created_idx
  on public.deal_posts(store_id, deal_kind, created_at desc);

create index if not exists deal_posts_posted_by_idx
  on public.deal_posts(posted_by);

create index if not exists deal_posts_barcode_idx
  on public.deal_posts(barcode);

create index if not exists deal_posts_expires_at_idx
  on public.deal_posts(expires_at);

create index if not exists deal_posts_created_at_idx
  on public.deal_posts(created_at desc);

create index if not exists deal_posts_deal_kind_idx
  on public.deal_posts(deal_kind);

create index if not exists deal_posts_promotion_type_idx
  on public.deal_posts(promotion_type);

alter table public.deal_posts enable row level security;

drop policy if exists "Authenticated users can read non-removed deal posts" on public.deal_posts;
create policy "Authenticated users can read non-removed deal posts"
on public.deal_posts
for select
to authenticated
using (status <> 'removed');

drop policy if exists "Users can insert own deal posts" on public.deal_posts;
create policy "Users can insert own deal posts"
on public.deal_posts
for insert
to authenticated
with check (auth.uid() = posted_by);

drop policy if exists "Users can update own deal posts" on public.deal_posts;
create policy "Users can update own deal posts"
on public.deal_posts
for update
to authenticated
using (auth.uid() = posted_by)
with check (auth.uid() = posted_by);

drop policy if exists "Users can delete own deal posts" on public.deal_posts;
create policy "Users can delete own deal posts"
on public.deal_posts
for delete
to authenticated
using (auth.uid() = posted_by);

create table if not exists public.deal_post_confirmations (
  id uuid primary key default gen_random_uuid(),
  deal_post_id uuid not null references public.deal_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  action_type text not null,
  note text null,
  created_at timestamptz not null default now(),
  constraint deal_post_confirmations_unique_action unique (deal_post_id, user_id, action_type),
  constraint deal_post_confirmations_action_type_check check (
    action_type in ('still_active', 'price_changed', 'deal_ended', 'wrong_item', 'wrong_store', 'flag_photo')
  )
);

create index if not exists deal_post_confirmations_deal_post_id_idx
  on public.deal_post_confirmations(deal_post_id);

create index if not exists deal_post_confirmations_user_id_idx
  on public.deal_post_confirmations(user_id);

create index if not exists deal_post_confirmations_action_type_idx
  on public.deal_post_confirmations(action_type);

alter table public.deal_post_confirmations enable row level security;

drop policy if exists "Authenticated users can read deal post confirmations" on public.deal_post_confirmations;
create policy "Authenticated users can read deal post confirmations"
on public.deal_post_confirmations
for select
to authenticated
using (true);

drop policy if exists "Users can insert own deal post confirmations" on public.deal_post_confirmations;
create policy "Users can insert own deal post confirmations"
on public.deal_post_confirmations
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own deal post confirmations" on public.deal_post_confirmations;
create policy "Users can update own deal post confirmations"
on public.deal_post_confirmations
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can delete own deal post confirmations" on public.deal_post_confirmations;
create policy "Users can delete own deal post confirmations"
on public.deal_post_confirmations
for delete
to authenticated
using (auth.uid() = user_id);
