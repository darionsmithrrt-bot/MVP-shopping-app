-- Add location-bridge support for URL-first online deals.
-- Keeps deal_posts isolated for in-store/photo-proof community posts.

CREATE TABLE IF NOT EXISTS public.online_deal_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  source_url text NOT NULL,
  source_name text,
  business_name text NOT NULL,
  submitted_store_name_raw text,
  display_title text NOT NULL,
  display_subtitle text,
  sale_terms text,
  sale_price numeric,
  regular_price numeric,
  discount_amount numeric,
  discount_percent numeric,
  expires_at timestamptz,
  deal_type text,
  local_relevance_type text NOT NULL DEFAULT 'online_but_locally_usable',
  deal_visibility_type text NOT NULL DEFAULT 'needs_location_review',
  detected_city text,
  detected_state_abbr text,
  detected_state_name text,
  detected_location_text text,
  source_thumbnail_url text,
  source_image_url text,
  proof_photo_url text,
  status text NOT NULL DEFAULT 'needs_confirmation',
  availability_status text NOT NULL DEFAULT 'needs_confirmation',
  needs_review boolean NOT NULL DEFAULT true,
  still_active_count integer NOT NULL DEFAULT 0,
  expired_count integer NOT NULL DEFAULT 0,
  source_unavailable_count integer NOT NULL DEFAULT 0,
  no_longer_exists_count integer NOT NULL DEFAULT 0,
  wrong_location_count integer NOT NULL DEFAULT 0,
  wrong_business_count integer NOT NULL DEFAULT 0,
  flag_count integer NOT NULL DEFAULT 0,
  last_checked_at timestamptz,
  last_verified_at timestamptz,
  ended_at timestamptz,
  deal_feed_source text NOT NULL DEFAULT 'user_submitted_online',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.online_deal_posts
  ALTER COLUMN source_url SET NOT NULL,
  ALTER COLUMN business_name SET NOT NULL,
  ALTER COLUMN display_title SET NOT NULL,
  ALTER COLUMN local_relevance_type SET DEFAULT 'online_but_locally_usable',
  ALTER COLUMN deal_visibility_type SET DEFAULT 'needs_location_review',
  ALTER COLUMN status SET DEFAULT 'needs_confirmation',
  ALTER COLUMN availability_status SET DEFAULT 'needs_confirmation',
  ALTER COLUMN needs_review SET DEFAULT true,
  ALTER COLUMN deal_feed_source SET DEFAULT 'user_submitted_online';

ALTER TABLE public.online_deal_posts
  ADD COLUMN IF NOT EXISTS wrong_business_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.online_deal_posts
  ADD COLUMN IF NOT EXISTS confirmation_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.online_deal_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  online_deal_post_id uuid NOT NULL REFERENCES public.online_deal_posts(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  place_name text NOT NULL,
  business_name text,
  address text,
  city text,
  state text,
  state_abbr text,
  postal_code text,
  country text DEFAULT 'US',
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  location_source text NOT NULL DEFAULT 'user_selected',
  radius_verified boolean NOT NULL DEFAULT true,
  confidence numeric DEFAULT 0.75,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT online_deal_locations_location_source_check CHECK (
    location_source IN ('user_selected', 'url_extracted', 'google_places', 'nearby_store_match', 'manual_review')
  )
);

CREATE INDEX IF NOT EXISTS online_deal_locations_deal_idx
  ON public.online_deal_locations(online_deal_post_id);
CREATE INDEX IF NOT EXISTS online_deal_locations_store_idx
  ON public.online_deal_locations(store_id);
CREATE INDEX IF NOT EXISTS online_deal_locations_state_city_idx
  ON public.online_deal_locations(state_abbr, city);
CREATE INDEX IF NOT EXISTS online_deal_locations_lat_lng_idx
  ON public.online_deal_locations(latitude, longitude);

CREATE OR REPLACE FUNCTION public.touch_online_deal_locations_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_online_deal_locations_updated_at ON public.online_deal_locations;
CREATE TRIGGER trg_online_deal_locations_updated_at
BEFORE UPDATE ON public.online_deal_locations
FOR EACH ROW
EXECUTE FUNCTION public.touch_online_deal_locations_updated_at();

ALTER TABLE public.online_deal_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.online_deal_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read visible online deal posts" ON public.online_deal_posts;
CREATE POLICY "Public can read visible online deal posts"
ON public.online_deal_posts
FOR SELECT
TO anon, authenticated
USING (
  status IN ('active', 'needs_confirmation')
  AND COALESCE(availability_status, 'needs_confirmation') NOT IN ('no_longer_exists', 'source_unavailable', 'ended')
  AND COALESCE(deal_visibility_type, 'needs_location_review') <> 'needs_location_review'
);

DROP POLICY IF EXISTS "Submitters can read own online deal posts" ON public.online_deal_posts;
CREATE POLICY "Submitters can read own online deal posts"
ON public.online_deal_posts
FOR SELECT
TO authenticated
USING (auth.uid() = submitted_by);

DROP POLICY IF EXISTS "Users can insert own online deal posts" ON public.online_deal_posts;
CREATE POLICY "Users can insert own online deal posts"
ON public.online_deal_posts
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = submitted_by);

DROP POLICY IF EXISTS "Users can update own online deal posts" ON public.online_deal_posts;
CREATE POLICY "Users can update own online deal posts"
ON public.online_deal_posts
FOR UPDATE
TO authenticated
USING (auth.uid() = submitted_by)
WITH CHECK (auth.uid() = submitted_by);

DROP POLICY IF EXISTS "Public can read locations for visible online deals" ON public.online_deal_locations;
CREATE POLICY "Public can read locations for visible online deals"
ON public.online_deal_locations
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.online_deal_posts odp
    WHERE odp.id = online_deal_post_id
      AND (
        (
          odp.status IN ('active', 'needs_confirmation')
          AND COALESCE(odp.availability_status, 'needs_confirmation') NOT IN ('no_longer_exists', 'source_unavailable', 'ended')
          AND COALESCE(odp.deal_visibility_type, 'needs_location_review') <> 'needs_location_review'
        )
        OR (auth.uid() IS NOT NULL AND odp.submitted_by = auth.uid())
      )
  )
);

DROP POLICY IF EXISTS "Users can insert locations for own online deals" ON public.online_deal_locations;
CREATE POLICY "Users can insert locations for own online deals"
ON public.online_deal_locations
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.online_deal_posts odp
    WHERE odp.id = online_deal_post_id
      AND odp.submitted_by = auth.uid()
  )
);

DROP POLICY IF EXISTS "Users can update locations for own online deals" ON public.online_deal_locations;
CREATE POLICY "Users can update locations for own online deals"
ON public.online_deal_locations
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.online_deal_posts odp
    WHERE odp.id = online_deal_post_id
      AND odp.submitted_by = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.online_deal_posts odp
    WHERE odp.id = online_deal_post_id
      AND odp.submitted_by = auth.uid()
  )
);

CREATE OR REPLACE FUNCTION public.get_nearby_online_deals(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_miles numeric,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  submitted_by uuid,
  source_url text,
  source_name text,
  business_name text,
  submitted_store_name_raw text,
  display_title text,
  display_subtitle text,
  sale_terms text,
  sale_price numeric,
  regular_price numeric,
  discount_amount numeric,
  discount_percent numeric,
  expires_at timestamptz,
  deal_type text,
  local_relevance_type text,
  deal_visibility_type text,
  detected_city text,
  detected_state_abbr text,
  detected_state_name text,
  detected_location_text text,
  source_thumbnail_url text,
  source_image_url text,
  proof_photo_url text,
  status text,
  availability_status text,
  needs_review boolean,
  still_active_count integer,
  expired_count integer,
  source_unavailable_count integer,
  no_longer_exists_count integer,
  wrong_location_count integer,
  wrong_business_count integer,
  flag_count integer,
  last_checked_at timestamptz,
  last_verified_at timestamptz,
  ended_at timestamptz,
  deal_feed_source text,
  created_at timestamptz,
  updated_at timestamptz,
  nearest_location_id uuid,
  nearest_place_name text,
  nearest_address text,
  nearest_city text,
  nearest_state_abbr text,
  nearest_distance_miles double precision,
  radius_verified boolean,
  proximity_label text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
WITH visible_posts AS (
  SELECT odp.*
  FROM public.online_deal_posts odp
  WHERE odp.status IN ('active', 'needs_confirmation')
    AND COALESCE(odp.availability_status, 'needs_confirmation') NOT IN ('no_longer_exists', 'source_unavailable', 'ended')
),
local_candidates AS (
  SELECT
    vp.*,
    odl.id AS nearest_location_id,
    odl.place_name AS nearest_place_name,
    odl.address AS nearest_address,
    odl.city AS nearest_city,
    odl.state_abbr AS nearest_state_abbr,
    odl.radius_verified AS nearest_radius_verified,
    (
      3958.8 * 2 * asin(
        sqrt(
          pow(sin(radians((odl.latitude - p_latitude) / 2)), 2) +
          cos(radians(p_latitude)) * cos(radians(odl.latitude)) *
          pow(sin(radians((odl.longitude - p_longitude) / 2)), 2)
        )
      )
    ) AS nearest_distance_miles,
    row_number() OVER (
      PARTITION BY vp.id
      ORDER BY
        (
          3958.8 * 2 * asin(
            sqrt(
              pow(sin(radians((odl.latitude - p_latitude) / 2)), 2) +
              cos(radians(p_latitude)) * cos(radians(odl.latitude)) *
              pow(sin(radians((odl.longitude - p_longitude) / 2)), 2)
            )
          )
        ) ASC
    ) AS distance_rank
  FROM visible_posts vp
  JOIN public.online_deal_locations odl
    ON odl.online_deal_post_id = vp.id
  WHERE COALESCE(vp.deal_visibility_type, 'needs_location_review') = 'local_radius_only'
)
SELECT
  q.id,
  q.submitted_by,
  q.source_url,
  q.source_name,
  q.business_name,
  q.submitted_store_name_raw,
  q.display_title,
  q.display_subtitle,
  q.sale_terms,
  q.sale_price,
  q.regular_price,
  q.discount_amount,
  q.discount_percent,
  q.expires_at,
  q.deal_type,
  q.local_relevance_type,
  q.deal_visibility_type,
  q.detected_city,
  q.detected_state_abbr,
  q.detected_state_name,
  q.detected_location_text,
  q.source_thumbnail_url,
  q.source_image_url,
  q.proof_photo_url,
  q.status,
  q.availability_status,
  q.needs_review,
  q.still_active_count,
  q.expired_count,
  q.source_unavailable_count,
  q.no_longer_exists_count,
  q.wrong_location_count,
  q.wrong_business_count,
  q.flag_count,
  q.last_checked_at,
  q.last_verified_at,
  q.ended_at,
  q.deal_feed_source,
  q.created_at,
  q.updated_at,
  q.nearest_location_id,
  q.nearest_place_name,
  q.nearest_address,
  q.nearest_city,
  q.nearest_state_abbr,
  q.nearest_distance_miles,
  q.radius_verified,
  q.proximity_label
FROM (
  SELECT
    lc.id,
    lc.submitted_by,
    lc.source_url,
    lc.source_name,
    lc.business_name,
    lc.submitted_store_name_raw,
    lc.display_title,
    lc.display_subtitle,
    lc.sale_terms,
    lc.sale_price,
    lc.regular_price,
    lc.discount_amount,
    lc.discount_percent,
    lc.expires_at,
    lc.deal_type,
    lc.local_relevance_type,
    lc.deal_visibility_type,
    lc.detected_city,
    lc.detected_state_abbr,
    lc.detected_state_name,
    lc.detected_location_text,
    lc.source_thumbnail_url,
    lc.source_image_url,
    lc.proof_photo_url,
    lc.status,
    lc.availability_status,
    lc.needs_review,
    COALESCE(lc.still_active_count, 0)::integer AS still_active_count,
    COALESCE(lc.expired_count, 0)::integer AS expired_count,
    COALESCE(lc.source_unavailable_count, 0)::integer AS source_unavailable_count,
    COALESCE(lc.no_longer_exists_count, 0)::integer AS no_longer_exists_count,
    COALESCE(lc.wrong_location_count, 0)::integer AS wrong_location_count,
    COALESCE(lc.wrong_business_count, 0)::integer AS wrong_business_count,
    COALESCE(lc.flag_count, 0)::integer AS flag_count,
    lc.last_checked_at,
    lc.last_verified_at,
    lc.ended_at,
    COALESCE(lc.deal_feed_source, 'user_submitted_online')::text AS deal_feed_source,
    lc.created_at,
    lc.updated_at,
    lc.nearest_location_id,
    lc.nearest_place_name,
    lc.nearest_address,
    lc.nearest_city,
    lc.nearest_state_abbr,
    lc.nearest_distance_miles,
    lc.nearest_radius_verified AS radius_verified,
    CONCAT('Within ', to_char(lc.nearest_distance_miles, 'FM999990.0'), ' mi')::text AS proximity_label
  FROM local_candidates lc
  WHERE lc.distance_rank = 1
    AND lc.nearest_distance_miles <= COALESCE(p_radius_miles, 20)

  UNION ALL
  SELECT
    vp.id,
    vp.submitted_by,
    vp.source_url,
    vp.source_name,
    vp.business_name,
    vp.submitted_store_name_raw,
    vp.display_title,
    vp.display_subtitle,
    vp.sale_terms,
    vp.sale_price,
    vp.regular_price,
    vp.discount_amount,
    vp.discount_percent,
    vp.expires_at,
    vp.deal_type,
    vp.local_relevance_type,
    vp.deal_visibility_type,
    vp.detected_city,
    vp.detected_state_abbr,
    vp.detected_state_name,
    vp.detected_location_text,
    vp.source_thumbnail_url,
    vp.source_image_url,
    vp.proof_photo_url,
    vp.status,
    vp.availability_status,
    vp.needs_review,
    COALESCE(vp.still_active_count, 0)::integer AS still_active_count,
    COALESCE(vp.expired_count, 0)::integer AS expired_count,
    COALESCE(vp.source_unavailable_count, 0)::integer AS source_unavailable_count,
    COALESCE(vp.no_longer_exists_count, 0)::integer AS no_longer_exists_count,
    COALESCE(vp.wrong_location_count, 0)::integer AS wrong_location_count,
    COALESCE(vp.wrong_business_count, 0)::integer AS wrong_business_count,
    COALESCE(vp.flag_count, 0)::integer AS flag_count,
    vp.last_checked_at,
    vp.last_verified_at,
    vp.ended_at,
    COALESCE(vp.deal_feed_source, 'user_submitted_online')::text AS deal_feed_source,
    vp.created_at,
    vp.updated_at,
    NULL::uuid AS nearest_location_id,
    NULL::text AS nearest_place_name,
    NULL::text AS nearest_address,
    NULL::text AS nearest_city,
    NULL::text AS nearest_state_abbr,
    NULL::double precision AS nearest_distance_miles,
    NULL::boolean AS radius_verified,
    CASE
      WHEN COALESCE(vp.deal_visibility_type, 'needs_location_review') = 'national_online'
        THEN 'National online'
      ELSE 'Online / usable locally'
    END::text AS proximity_label
  FROM visible_posts vp
  WHERE COALESCE(vp.deal_visibility_type, 'needs_location_review') IN ('online_but_locally_usable', 'national_online')
) q
ORDER BY q.created_at DESC
LIMIT GREATEST(1, COALESCE(p_limit, 50));
$$;

GRANT EXECUTE ON FUNCTION public.get_nearby_online_deals(double precision, double precision, numeric, integer)
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
