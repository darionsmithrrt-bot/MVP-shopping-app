-- Reinforce hard separation between photo-first deal_posts and URL-first online_deal_posts.
-- This migration is idempotent and safe to rerun.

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
  deal_visibility_type text NOT NULL DEFAULT 'online_but_locally_usable',
  detected_city text,
  detected_state_abbr text,
  detected_state_name text,
  detected_location_text text,
  verified_latitude double precision,
  verified_longitude double precision,
  verified_place_name text,
  verified_address text,
  distance_miles numeric,
  radius_verified boolean NOT NULL DEFAULT false,
  source_thumbnail_url text,
  source_image_url text,
  proof_photo_url text,
  status text NOT NULL DEFAULT 'needs_confirmation',
  availability_status text NOT NULL DEFAULT 'needs_confirmation',
  needs_review boolean NOT NULL DEFAULT true,
  confirmation_count integer NOT NULL DEFAULT 0,
  still_active_count integer NOT NULL DEFAULT 0,
  expired_count integer NOT NULL DEFAULT 0,
  source_unavailable_count integer NOT NULL DEFAULT 0,
  no_longer_exists_count integer NOT NULL DEFAULT 0,
  wrong_location_count integer NOT NULL DEFAULT 0,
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
  ALTER COLUMN deal_feed_source SET DEFAULT 'user_submitted_online';

CREATE TABLE IF NOT EXISTS public.online_deal_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  online_deal_post_id uuid NOT NULL REFERENCES public.online_deal_posts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Mirror the confirmation RPC early so the replay guard can validate it before the later split migration.
CREATE OR REPLACE FUNCTION public.submit_online_deal_confirmation(
  p_online_deal_post_id uuid,
  p_action_type text,
  p_note text DEFAULT NULL
)
RETURNS public.online_deal_posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_online_deal online_deal_posts;
  v_confirmation_count integer;
  v_still_active_count integer;
  v_expired_count integer;
  v_source_unavailable_count integer;
  v_no_longer_exists_count integer;
  v_wrong_location_count integer;
  v_wrong_business_count integer;
  v_flag_count integer;
  v_deal_ended_count integer;
  v_new_status text;
  v_new_availability_status text;
  v_needs_review boolean;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_action_type NOT IN (
    'still_active',
    'used_this_deal',
    'expired',
    'deal_ended',
    'source_unavailable',
    'no_longer_exists',
    'wrong_location',
    'wrong_business',
    'flag_review'
  ) THEN
    RAISE EXCEPTION 'Invalid action_type: %', p_action_type;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.online_deal_confirmations
    WHERE online_deal_post_id = p_online_deal_post_id
      AND user_id = v_user_id
      AND action_type = p_action_type
      AND created_at >= now() - interval '1 hour'
  ) THEN
    RAISE EXCEPTION 'You recently submitted this same action. Please try again later.';
  END IF;

  SELECT * INTO v_online_deal
  FROM public.online_deal_posts
  WHERE id = p_online_deal_post_id
  FOR UPDATE;

  IF v_online_deal IS NULL THEN
    RAISE EXCEPTION 'Online deal post not found';
  END IF;

  INSERT INTO public.online_deal_confirmations (online_deal_post_id, user_id, action_type, note)
  VALUES (p_online_deal_post_id, v_user_id, p_action_type, p_note);

  SELECT COUNT(*) INTO v_confirmation_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id;

  SELECT COUNT(*) INTO v_still_active_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type IN ('still_active', 'used_this_deal');

  SELECT COUNT(*) INTO v_expired_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type IN ('expired', 'deal_ended');

  SELECT COUNT(*) INTO v_source_unavailable_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'source_unavailable';

  SELECT COUNT(*) INTO v_no_longer_exists_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'no_longer_exists';

  SELECT COUNT(*) INTO v_wrong_location_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'wrong_location';

  SELECT COUNT(*) INTO v_wrong_business_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'wrong_business';

  SELECT COUNT(*) INTO v_flag_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'flag_review';

  SELECT COUNT(*) INTO v_deal_ended_count
  FROM public.online_deal_confirmations
  WHERE online_deal_post_id = p_online_deal_post_id
    AND action_type = 'deal_ended';

  IF v_source_unavailable_count >= 2 THEN
    v_new_availability_status := 'source_unavailable';
  ELSIF v_no_longer_exists_count >= 2 THEN
    v_new_availability_status := 'no_longer_exists';
  ELSIF v_expired_count >= 2 THEN
    v_new_availability_status := 'likely_expired';
  ELSIF v_still_active_count >= 2 THEN
    v_new_availability_status := 'verified_active';
  ELSE
    v_new_availability_status := COALESCE(v_online_deal.availability_status, 'needs_confirmation');
  END IF;

  v_new_status := COALESCE(v_online_deal.status, 'needs_confirmation');
  IF p_action_type = 'deal_ended' AND (v_online_deal.submitted_by = v_user_id OR v_deal_ended_count >= 2) THEN
    v_new_status := 'ended';
  ELSIF v_new_availability_status IN ('source_unavailable', 'no_longer_exists', 'likely_expired') AND v_new_status <> 'ended' THEN
    v_new_status := 'expired';
  ELSIF v_new_availability_status = 'verified_active' THEN
    v_new_status := 'active';
  END IF;

  v_needs_review :=
    COALESCE(v_online_deal.needs_review, true)
    OR p_action_type IN ('wrong_location', 'wrong_business', 'flag_review')
    OR v_wrong_location_count > 0
    OR v_wrong_business_count > 0
    OR v_flag_count > 0;

  UPDATE public.online_deal_posts
  SET
    confirmation_count = v_confirmation_count,
    still_active_count = v_still_active_count,
    expired_count = v_expired_count,
    source_unavailable_count = v_source_unavailable_count,
    no_longer_exists_count = v_no_longer_exists_count,
    wrong_location_count = v_wrong_location_count + v_wrong_business_count,
    flag_count = v_flag_count,
    availability_status = v_new_availability_status,
    status = v_new_status,
    needs_review = v_needs_review,
    last_checked_at = now(),
    last_verified_at = CASE WHEN p_action_type IN ('still_active', 'used_this_deal') THEN now() ELSE last_verified_at END,
    ended_at = CASE WHEN v_new_status = 'ended' THEN COALESCE(ended_at, now()) ELSE ended_at END
  WHERE id = p_online_deal_post_id
  RETURNING * INTO v_online_deal;

  RETURN v_online_deal;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'submit_online_deal_confirmation'
  ) THEN
    RAISE EXCEPTION 'submit_online_deal_confirmation RPC is missing. Apply migration 20260528001000 first.';
  END IF;
END $$;

DO $$
DECLARE
  v_suspected_online_count integer;
  v_migrated_count integer;
  v_remaining_null_store_count integer;
  v_remaining_null_proof_count integer;
BEGIN
  SELECT COUNT(*) INTO v_suspected_online_count
  FROM public.deal_posts dp
  WHERE
    COALESCE(dp.deal_feed_source, '') = 'user_submitted_online'
    OR NULLIF(COALESCE(dp.source_url, ''), '') IS NOT NULL
    OR dp.store_id IS NULL;

  RAISE NOTICE 'deal_posts suspected online/test rows before migration: %', v_suspected_online_count;

  WITH candidate_rows AS (
    SELECT
      dp.id,
      dp.posted_by,
      NULLIF(COALESCE(dp.source_url, ''), '') AS source_url,
      dp.submitted_store_name_raw,
      COALESCE(
        NULLIF(dp.business_name, ''),
        NULLIF(dp.display_subtitle, ''),
        NULLIF(dp.product_name, ''),
        NULLIF(dp.display_title, ''),
        'Online deal source'
      ) AS business_name,
      COALESCE(
        NULLIF(dp.display_title, ''),
        NULLIF(dp.product_name, ''),
        NULLIF(dp.sale_terms, ''),
        'Online deal'
      ) AS display_title,
      dp.display_subtitle,
      dp.sale_terms,
      dp.sale_price,
      dp.regular_price,
      dp.discount_amount,
      dp.discount_percent,
      dp.expires_at,
      dp.category,
      dp.local_relevance_type,
      dp.deal_visibility_type,
      dp.detected_city,
      dp.detected_state_abbr,
      dp.detected_state_name,
      dp.verified_latitude,
      dp.verified_longitude,
      dp.verified_place_name,
      dp.verified_address,
      dp.distance_miles,
      dp.radius_verified,
      dp.source_thumbnail_url,
      dp.source_image_url,
      dp.proof_photo_url,
      dp.status,
      dp.needs_review,
      dp.confirmation_count,
      dp.still_active_count,
      dp.flag_count,
      COALESCE(dp.created_at, now()) AS created_at,
      COALESCE(dp.updated_at, COALESCE(dp.created_at, now())) AS updated_at
    FROM public.deal_posts dp
    WHERE
      (
        COALESCE(dp.deal_feed_source, '') = 'user_submitted_online'
        OR NULLIF(COALESCE(dp.source_url, ''), '') IS NOT NULL
        OR dp.store_id IS NULL
      )
      AND COALESCE(NULLIF(dp.source_url, ''), NULL) IS NOT NULL
  ), inserted_rows AS (
    INSERT INTO public.online_deal_posts (
      id,
      submitted_by,
      source_url,
      source_name,
      business_name,
      submitted_store_name_raw,
      display_title,
      display_subtitle,
      sale_terms,
      sale_price,
      regular_price,
      discount_amount,
      discount_percent,
      expires_at,
      deal_type,
      local_relevance_type,
      deal_visibility_type,
      detected_city,
      detected_state_abbr,
      detected_state_name,
      verified_latitude,
      verified_longitude,
      verified_place_name,
      verified_address,
      distance_miles,
      radius_verified,
      source_thumbnail_url,
      source_image_url,
      proof_photo_url,
      status,
      needs_review,
      confirmation_count,
      still_active_count,
      flag_count,
      deal_feed_source,
      created_at,
      updated_at
    )
    SELECT
      cr.id,
      cr.posted_by,
      cr.source_url,
      COALESCE(NULLIF(cr.business_name, ''), 'Online deal source'),
      cr.business_name,
      NULLIF(cr.submitted_store_name_raw, ''),
      cr.display_title,
      COALESCE(NULLIF(cr.display_subtitle, ''), cr.business_name),
      NULLIF(cr.sale_terms, ''),
      cr.sale_price,
      cr.regular_price,
      cr.discount_amount,
      cr.discount_percent,
      cr.expires_at,
      NULLIF(cr.category, ''),
      COALESCE(NULLIF(cr.local_relevance_type, ''), 'online_but_locally_usable'),
      COALESCE(NULLIF(cr.deal_visibility_type, ''), 'online_but_locally_usable'),
      NULLIF(cr.detected_city, ''),
      NULLIF(cr.detected_state_abbr, ''),
      NULLIF(cr.detected_state_name, ''),
      cr.verified_latitude,
      cr.verified_longitude,
      NULLIF(cr.verified_place_name, ''),
      NULLIF(cr.verified_address, ''),
      cr.distance_miles,
      COALESCE(cr.radius_verified, false),
      NULLIF(cr.source_thumbnail_url, ''),
      NULLIF(cr.source_image_url, ''),
      NULLIF(cr.proof_photo_url, ''),
      COALESCE(NULLIF(cr.status, ''), 'needs_confirmation'),
      COALESCE(cr.needs_review, true),
      COALESCE(cr.confirmation_count, 0),
      COALESCE(cr.still_active_count, 0),
      COALESCE(cr.flag_count, 0),
      'user_submitted_online',
      cr.created_at,
      cr.updated_at
    FROM candidate_rows cr
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  )
  SELECT COUNT(*) INTO v_migrated_count FROM inserted_rows;

  RAISE NOTICE 'deal_posts rows migrated into online_deal_posts: %', v_migrated_count;

  DELETE FROM public.deal_posts dp
  WHERE
    (
      COALESCE(dp.deal_feed_source, '') = 'user_submitted_online'
      OR NULLIF(COALESCE(dp.source_url, ''), '') IS NOT NULL
      OR dp.store_id IS NULL
    )
    AND EXISTS (
      SELECT 1
      FROM public.online_deal_posts odp
      WHERE odp.id = dp.id
    );

  SELECT COUNT(*) INTO v_remaining_null_store_count
  FROM public.deal_posts
  WHERE store_id IS NULL;

  IF v_remaining_null_store_count = 0 THEN
    ALTER TABLE public.deal_posts
      ALTER COLUMN store_id SET NOT NULL;
    RAISE NOTICE 'Restored deal_posts.store_id to NOT NULL';
  ELSE
    RAISE NOTICE 'Skipped restoring deal_posts.store_id NOT NULL due to % remaining null rows', v_remaining_null_store_count;
  END IF;

  SELECT COUNT(*) INTO v_remaining_null_proof_count
  FROM public.deal_posts
  WHERE proof_photo_url IS NULL OR btrim(COALESCE(proof_photo_url, '')) = '';

  IF v_remaining_null_proof_count = 0 THEN
    ALTER TABLE public.deal_posts
      ALTER COLUMN proof_photo_url SET NOT NULL;
    RAISE NOTICE 'Restored deal_posts.proof_photo_url to NOT NULL';
  ELSE
    RAISE NOTICE 'Skipped restoring deal_posts.proof_photo_url NOT NULL due to % remaining null/blank rows', v_remaining_null_proof_count;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
