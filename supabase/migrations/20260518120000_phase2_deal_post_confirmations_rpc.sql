-- Phase 2: Add deal post confirmation RPC and tracking columns

-- Add new columns to deal_posts for tracking community feedback and timestamps
ALTER TABLE public.deal_posts
ADD COLUMN IF NOT EXISTS confirmation_count integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS still_active_count integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS ended_count integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS flag_count integer NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS last_community_action_at timestamptz,
ADD COLUMN IF NOT EXISTS last_confirmed_active_at timestamptz,
ADD COLUMN IF NOT EXISTS last_marked_ended_at timestamptz;

-- Create RPC function for submitting deal post confirmations
CREATE OR REPLACE FUNCTION public.submit_deal_post_confirmation(
  p_deal_post_id uuid,
  p_action_type text,
  p_note text DEFAULT NULL
)
RETURNS public.deal_posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_deal_post deal_posts;
  v_confirmation_count integer;
  v_still_active_count integer;
  v_ended_count integer;
  v_flag_count integer;
  v_new_status text;
  v_new_needs_review boolean;
BEGIN
  -- Get authenticated user ID
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Validate action_type
  IF p_action_type NOT IN ('still_active', 'price_changed', 'deal_ended', 'wrong_item', 'wrong_store', 'flag_photo') THEN
    RAISE EXCEPTION 'Invalid action_type: %', p_action_type;
  END IF;

  -- Get the deal post
  SELECT * INTO v_deal_post FROM public.deal_posts WHERE id = p_deal_post_id;
  
  IF v_deal_post IS NULL THEN
    RAISE EXCEPTION 'Deal post not found';
  END IF;

  IF v_deal_post.status = 'removed' THEN
    RAISE EXCEPTION 'Cannot confirm a removed deal post';
  END IF;

  -- Prevent original poster from confirming their own deal as still_active
  -- They may still mark their own deal as deal_ended
  IF v_deal_post.posted_by = v_user_id AND p_action_type = 'still_active' THEN
    RAISE EXCEPTION 'Original poster cannot confirm their own deal as still_active';
  END IF;

  -- Delete any existing confirmation for this user and deal (one action per user per deal)
  DELETE FROM public.deal_post_confirmations
  WHERE deal_post_id = p_deal_post_id AND user_id = v_user_id;

  -- Insert new confirmation
  INSERT INTO public.deal_post_confirmations (deal_post_id, user_id, action_type, note)
  VALUES (p_deal_post_id, v_user_id, p_action_type, p_note);

  -- Recalculate counts from all confirmations for this deal post
  SELECT COUNT(*) INTO v_confirmation_count FROM public.deal_post_confirmations WHERE deal_post_id = p_deal_post_id;
  SELECT COUNT(*) INTO v_still_active_count FROM public.deal_post_confirmations WHERE deal_post_id = p_deal_post_id AND action_type = 'still_active';
  SELECT COUNT(*) INTO v_ended_count FROM public.deal_post_confirmations WHERE deal_post_id = p_deal_post_id AND action_type = 'deal_ended';
  SELECT COUNT(*) INTO v_flag_count FROM public.deal_post_confirmations WHERE deal_post_id = p_deal_post_id AND action_type IN ('wrong_item', 'wrong_store', 'flag_photo');

  -- Determine new status using conservative rules
  IF v_flag_count >= 3 THEN
    v_new_status := 'flagged';
    v_new_needs_review := true;
  ELSIF v_ended_count >= 2 AND v_ended_count >= v_still_active_count THEN
    v_new_status := 'ended';
    v_new_needs_review := true;
  ELSIF v_still_active_count >= 2 THEN
    v_new_status := 'active';
    v_new_needs_review := false;
  ELSIF v_deal_post.status = 'active' THEN
    v_new_status := 'active';
    v_new_needs_review := v_deal_post.needs_review;
  ELSE
    v_new_status := 'needs_confirmation';
    v_new_needs_review := v_deal_post.needs_review;
  END IF;

  -- Update deal post with new counts, status, and timestamps
  UPDATE public.deal_posts
  SET
    confirmation_count = v_confirmation_count,
    still_active_count = v_still_active_count,
    ended_count = v_ended_count,
    flag_count = v_flag_count,
    status = v_new_status,
    needs_review = v_new_needs_review,
    last_community_action_at = now(),
    last_confirmed_active_at = CASE WHEN p_action_type = 'still_active' THEN now() ELSE last_confirmed_active_at END,
    last_marked_ended_at = CASE WHEN p_action_type = 'deal_ended' THEN now() ELSE last_marked_ended_at END
  WHERE id = p_deal_post_id
  RETURNING * INTO v_deal_post;

  RETURN v_deal_post;
END;
$$;

-- Grant execute on the function to authenticated users
GRANT EXECUTE ON FUNCTION public.submit_deal_post_confirmation(uuid, text, text) TO authenticated;
