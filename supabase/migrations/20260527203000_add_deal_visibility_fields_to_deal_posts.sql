-- Add URL-analysis locality/visibility metadata to deal_posts for user-submitted online deals.
-- Additive-only migration; preserves existing deal posting flows.

ALTER TABLE public.deal_posts
ADD COLUMN IF NOT EXISTS deal_visibility_type text,
ADD COLUMN IF NOT EXISTS detected_city text,
ADD COLUMN IF NOT EXISTS detected_state_abbr text,
ADD COLUMN IF NOT EXISTS detected_state_name text,
ADD COLUMN IF NOT EXISTS verified_latitude double precision,
ADD COLUMN IF NOT EXISTS verified_longitude double precision,
ADD COLUMN IF NOT EXISTS verified_place_name text,
ADD COLUMN IF NOT EXISTS verified_address text,
ADD COLUMN IF NOT EXISTS distance_miles double precision,
ADD COLUMN IF NOT EXISTS radius_verified boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS source_thumbnail_url text,
ADD COLUMN IF NOT EXISTS source_image_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'deal_posts_deal_visibility_type_check'
  ) THEN
    ALTER TABLE public.deal_posts
    ADD CONSTRAINT deal_posts_deal_visibility_type_check
    CHECK (
      deal_visibility_type IS NULL
      OR deal_visibility_type IN (
        'local_radius_only',
        'online_but_locally_usable',
        'national_online',
        'needs_location_review'
      )
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'deal_posts_detected_state_abbr_check'
  ) THEN
    ALTER TABLE public.deal_posts
    ADD CONSTRAINT deal_posts_detected_state_abbr_check
    CHECK (
      detected_state_abbr IS NULL
      OR detected_state_abbr ~ '^[A-Z]{2}$'
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS deal_posts_visibility_created_idx
  ON public.deal_posts(deal_visibility_type, created_at DESC);

CREATE INDEX IF NOT EXISTS deal_posts_radius_verified_distance_idx
  ON public.deal_posts(radius_verified, distance_miles);
