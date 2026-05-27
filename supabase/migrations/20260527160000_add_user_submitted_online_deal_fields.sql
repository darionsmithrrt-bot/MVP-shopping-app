-- Add fields needed for user-submitted online/local deals in deal_posts.
-- This is additive and backwards-compatible with existing posting flows.

ALTER TABLE public.deal_posts
ADD COLUMN IF NOT EXISTS source_url text,
ADD COLUMN IF NOT EXISTS business_name text,
ADD COLUMN IF NOT EXISTS local_relevance_type text,
ADD COLUMN IF NOT EXISTS deal_feed_source text NOT NULL DEFAULT 'user_posted';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'deal_posts_local_relevance_type_check'
  ) THEN
    ALTER TABLE public.deal_posts
    ADD CONSTRAINT deal_posts_local_relevance_type_check
    CHECK (
      local_relevance_type IS NULL
      OR local_relevance_type IN (
        'local_physical_deal',
        'local_store_deal',
        'local_restaurant_deal',
        'local_service_deal',
        'local_event_deal',
        'online_but_locally_usable',
        'nonlocal_reject'
      )
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'deal_posts_deal_feed_source_check'
  ) THEN
    ALTER TABLE public.deal_posts
    ADD CONSTRAINT deal_posts_deal_feed_source_check
    CHECK (deal_feed_source IN ('user_posted', 'app_identified', 'user_submitted_online'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS deal_posts_feed_source_created_idx
  ON public.deal_posts(deal_feed_source, created_at DESC);
