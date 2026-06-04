-- Harden local nearby online-deal RPC so it returns only deals with verified redeemable
-- locations inside the viewer's selected radius.
--
-- Design notes:
-- 1) national_online is intentionally excluded from this local nearby RPC.
-- 2) online_but_locally_usable no longer bypasses radius; it now requires
--    a verified redeemable location inside p_radius_miles.
-- 3) Local public feed visibility is based on redeemable location proximity,
--    not submitter location.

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
  nearest_latitude double precision,
  nearest_longitude double precision,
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
    AND COALESCE(odp.deal_visibility_type, 'needs_location_review') IN ('local_radius_only', 'online_but_locally_usable')
    AND COALESCE(odp.deal_visibility_type, 'needs_location_review') <> 'needs_location_review'
    AND COALESCE(odp.deal_visibility_type, 'needs_location_review') <> 'national_online'
),
location_candidates AS (
  SELECT
    vp.*,
    odl.id AS nearest_location_id,
    odl.place_name AS nearest_place_name,
    odl.address AS nearest_address,
    odl.city AS nearest_city,
    odl.state_abbr AS nearest_state_abbr,
    odl.latitude AS nearest_latitude,
    odl.longitude AS nearest_longitude,
    odl.radius_verified AS nearest_radius_verified,
    (
      3958.8 * 2 * asin(
        sqrt(
          pow(sin(radians((odl.latitude - p_latitude) / 2)), 2) +
          cos(radians(p_latitude)) * cos(radians(odl.latitude)) *
          pow(sin(radians((odl.longitude - p_longitude) / 2)), 2)
        )
      )
    ) AS nearest_distance_miles
  FROM visible_posts vp
  JOIN public.online_deal_locations odl
    ON odl.online_deal_post_id = vp.id
  WHERE odl.radius_verified = true
    AND odl.latitude IS NOT NULL
    AND odl.longitude IS NOT NULL
),
in_radius_ranked AS (
  SELECT
    lc.*,
    row_number() OVER (
      PARTITION BY lc.id
      ORDER BY
        lc.nearest_distance_miles ASC,
        lc.created_at DESC,
        COALESCE(lc.last_verified_at, lc.created_at) DESC,
        COALESCE(lc.still_active_count, 0) DESC
    ) AS nearest_rank
  FROM location_candidates lc
  WHERE lc.nearest_distance_miles IS NOT NULL
    AND lc.nearest_distance_miles >= 0
    AND lc.nearest_distance_miles <= COALESCE(p_radius_miles, 20)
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
  COALESCE(q.still_active_count, 0)::integer AS still_active_count,
  COALESCE(q.expired_count, 0)::integer AS expired_count,
  COALESCE(q.source_unavailable_count, 0)::integer AS source_unavailable_count,
  COALESCE(q.no_longer_exists_count, 0)::integer AS no_longer_exists_count,
  COALESCE(q.wrong_location_count, 0)::integer AS wrong_location_count,
  COALESCE(q.wrong_business_count, 0)::integer AS wrong_business_count,
  COALESCE(q.flag_count, 0)::integer AS flag_count,
  q.last_checked_at,
  q.last_verified_at,
  q.ended_at,
  COALESCE(q.deal_feed_source, 'user_submitted_online')::text AS deal_feed_source,
  q.created_at,
  q.updated_at,
  q.nearest_location_id,
  q.nearest_place_name,
  q.nearest_address,
  q.nearest_city,
  q.nearest_state_abbr,
  q.nearest_latitude,
  q.nearest_longitude,
  q.nearest_distance_miles,
  true AS radius_verified,
  CONCAT('Within ', to_char(q.nearest_distance_miles, 'FM999990.0'), ' mi')::text AS proximity_label
FROM in_radius_ranked q
WHERE q.nearest_rank = 1
ORDER BY
  q.nearest_distance_miles ASC,
  q.created_at DESC,
  COALESCE(q.last_verified_at, q.created_at) DESC,
  COALESCE(q.still_active_count, 0) DESC
LIMIT GREATEST(1, COALESCE(p_limit, 50));
$$;

GRANT EXECUTE ON FUNCTION public.get_nearby_online_deals(double precision, double precision, numeric, integer)
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
