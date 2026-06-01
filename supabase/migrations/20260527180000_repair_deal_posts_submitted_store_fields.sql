-- Repair: 20260527193000_clean_split_deal_posts_online_separation.sql reads
-- several deal_posts columns inside a DO block that don't exist yet at replay
-- time because the migrations that add them sort AFTER 20260527193000:
--
--   submitted_store_name_raw   → first added by 20260527221500 (and 20260527224500)
--   deal_visibility_type       → first added by 20260527203000
--   detected_city/state fields → first added by 20260527203000
--   verified_lat/lng/place/    → first added by 20260527203000
--   distance_miles             → first added by 20260527203000
--   radius_verified            → first added by 20260527203000
--   source_thumbnail_url       → first added by 20260527203000
--   source_image_url           → first added by 20260527203000
--
-- This migration adds all of them idempotently (IF NOT EXISTS) before
-- 20260527193000 runs. The later migrations repeat with IF NOT EXISTS and
-- will no-op safely. Remote public.deal_posts already has all these columns.

ALTER TABLE public.deal_posts
  ADD COLUMN IF NOT EXISTS submitted_store_name_raw text,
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
