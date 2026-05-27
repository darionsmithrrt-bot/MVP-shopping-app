-- Allow online URL deals without canonical store linkage.
-- Additive/safe schema alignment for online-deal metadata.

ALTER TABLE public.deal_posts
  ALTER COLUMN store_id DROP NOT NULL;

ALTER TABLE public.deal_posts
ADD COLUMN IF NOT EXISTS business_name text,
ADD COLUMN IF NOT EXISTS submitted_store_name_raw text,
ADD COLUMN IF NOT EXISTS source_url text,
ADD COLUMN IF NOT EXISTS local_relevance_type text,
ADD COLUMN IF NOT EXISTS deal_visibility_type text,
ADD COLUMN IF NOT EXISTS detected_city text,
ADD COLUMN IF NOT EXISTS detected_state_abbr text,
ADD COLUMN IF NOT EXISTS detected_state_name text,
ADD COLUMN IF NOT EXISTS verified_latitude double precision,
ADD COLUMN IF NOT EXISTS verified_longitude double precision,
ADD COLUMN IF NOT EXISTS verified_place_name text,
ADD COLUMN IF NOT EXISTS verified_address text,
ADD COLUMN IF NOT EXISTS distance_miles numeric,
ADD COLUMN IF NOT EXISTS radius_verified boolean DEFAULT false,
ADD COLUMN IF NOT EXISTS source_thumbnail_url text,
ADD COLUMN IF NOT EXISTS source_image_url text,
ADD COLUMN IF NOT EXISTS deal_feed_source text DEFAULT 'user_posted';

NOTIFY pgrst, 'reload schema';
