-- Separate URL-first online deals from original in-store/photo deal_posts.
-- Preserve deal_posts constraints for store-tied photo-based community posts.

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
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT online_deal_posts_status_check CHECK (status IN ('active', 'needs_confirmation', 'expired', 'ended', 'flagged', 'removed')),
  CONSTRAINT online_deal_posts_availability_status_check CHECK (availability_status IN ('needs_confirmation', 'verified_active', 'likely_expired', 'source_unavailable', 'no_longer_exists'))
);

CREATE INDEX IF NOT EXISTS online_deal_posts_created_at_idx
  ON public.online_deal_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS online_deal_posts_status_created_idx
  ON public.online_deal_posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS online_deal_posts_visibility_idx
  ON public.online_deal_posts(deal_visibility_type, local_relevance_type, created_at DESC);
CREATE INDEX IF NOT EXISTS online_deal_posts_source_url_idx
  ON public.online_deal_posts(source_url);

CREATE OR REPLACE FUNCTION public.touch_online_deal_posts_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_online_deal_posts_updated_at ON public.online_deal_posts;
CREATE TRIGGER trg_online_deal_posts_updated_at
BEFORE UPDATE ON public.online_deal_posts
FOR EACH ROW
EXECUTE FUNCTION public.touch_online_deal_posts_updated_at();

ALTER TABLE public.online_deal_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read active online deal posts" ON public.online_deal_posts;
CREATE POLICY "Authenticated users can read active online deal posts"
ON public.online_deal_posts
FOR SELECT
TO authenticated
USING (status IN ('active', 'needs_confirmation', 'ended', 'expired', 'flagged'));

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

CREATE TABLE IF NOT EXISTS public.online_deal_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  online_deal_post_id uuid NOT NULL REFERENCES public.online_deal_posts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT online_deal_confirmations_action_type_check CHECK (
    action_type IN (
      'still_active',
      'used_this_deal',
      'expired',
      'deal_ended',
      'source_unavailable',
      'no_longer_exists',
      'wrong_location',
      'wrong_business',
      'flag_review'
    )
  )
);

CREATE INDEX IF NOT EXISTS online_deal_confirmations_post_id_idx
  ON public.online_deal_confirmations(online_deal_post_id);
CREATE INDEX IF NOT EXISTS online_deal_confirmations_user_id_idx
  ON public.online_deal_confirmations(user_id);
CREATE INDEX IF NOT EXISTS online_deal_confirmations_action_type_idx
  ON public.online_deal_confirmations(action_type);

ALTER TABLE public.online_deal_confirmations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read online deal confirmations" ON public.online_deal_confirmations;
CREATE POLICY "Authenticated users can read online deal confirmations"
ON public.online_deal_confirmations
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Users can insert own online deal confirmations" ON public.online_deal_confirmations;
CREATE POLICY "Users can insert own online deal confirmations"
ON public.online_deal_confirmations
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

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

GRANT EXECUTE ON FUNCTION public.submit_online_deal_confirmation(uuid, text, text) TO authenticated;

-- Move previously misrouted online deals out of deal_posts and into online_deal_posts.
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
  dp.id,
  dp.posted_by,
  COALESCE(dp.source_url, ''),
  COALESCE(NULLIF(dp.business_name, ''), NULLIF(dp.display_subtitle, ''), NULLIF(dp.display_title, ''), 'Online deal source'),
  COALESCE(NULLIF(dp.business_name, ''), NULLIF(dp.display_subtitle, ''), NULLIF(dp.display_title, ''), 'Online deal source'),
  dp.submitted_store_name_raw,
  COALESCE(NULLIF(dp.display_title, ''), NULLIF(dp.product_name, ''), 'Online deal'),
  COALESCE(NULLIF(dp.display_subtitle, ''), NULLIF(dp.business_name, ''), 'Online deal source'),
  dp.sale_terms,
  dp.sale_price,
  dp.regular_price,
  dp.discount_amount,
  dp.discount_percent,
  dp.expires_at,
  dp.category,
  COALESCE(NULLIF(dp.local_relevance_type, ''), 'online_but_locally_usable'),
  COALESCE(NULLIF(dp.deal_visibility_type, ''), 'online_but_locally_usable'),
  dp.detected_city,
  dp.detected_state_abbr,
  dp.detected_state_name,
  dp.verified_latitude,
  dp.verified_longitude,
  dp.verified_place_name,
  dp.verified_address,
  dp.distance_miles,
  COALESCE(dp.radius_verified, false),
  dp.source_thumbnail_url,
  dp.source_image_url,
  NULLIF(dp.proof_photo_url, ''),
  COALESCE(dp.status, 'needs_confirmation'),
  COALESCE(dp.needs_review, true),
  COALESCE(dp.confirmation_count, 0),
  COALESCE(dp.still_active_count, 0),
  COALESCE(dp.flag_count, 0),
  'user_submitted_online',
  dp.created_at,
  dp.updated_at
FROM public.deal_posts dp
WHERE (
  COALESCE(dp.deal_feed_source, '') = 'user_submitted_online'
  OR COALESCE(dp.source, '') = 'user_submitted_online'
)
ON CONFLICT (id) DO NOTHING;

DELETE FROM public.deal_posts
WHERE (
  COALESCE(deal_feed_source, '') = 'user_submitted_online'
  OR COALESCE(source, '') = 'user_submitted_online'
);

DO $$
DECLARE
  v_null_store_id_count integer;
BEGIN
  SELECT COUNT(*) INTO v_null_store_id_count FROM public.deal_posts WHERE store_id IS NULL;
  IF v_null_store_id_count > 0 THEN
    RAISE EXCEPTION 'Cannot restore deal_posts.store_id NOT NULL: % rows still have null store_id', v_null_store_id_count;
  END IF;
END $$;

ALTER TABLE public.deal_posts
  ALTER COLUMN store_id SET NOT NULL,
  ALTER COLUMN proof_photo_url SET NOT NULL;

NOTIFY pgrst, 'reload schema';
