-- Verified source submissions intake table.
-- This migration implements source_submissions only; deferred tables remain out of scope.

create table if not exists public.source_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_source_url text not null,
  normalized_source_url text not null,
  source_domain text not null,
  source_family text not null,
  source_type text not null,
  submitted_by_user_id uuid not null references auth.users(id),
  submitted_at timestamptz not null default now(),
  submission_status text not null default 'submitted',
  triage_decision text not null default 'queue_for_future_readability_probe',
  moderation_status text not null default 'moderation_pending',
  moderation_decision text not null default 'hold_for_manual_review',
  queue_status text not null default 'queued_for_future_diagnostics',
  queue_decision text not null default 'enqueue_future_diagnostics',
  manual_confirmation_status text not null default 'manual_confirmation_pending',
  source_url_classification text not null default 'unknown_source_url_classification',
  is_official_domain boolean not null default false,
  is_supported_family boolean not null default false,
  is_policy_allowed_url boolean not null default false,
  has_required_locality_context boolean not null default false,
  has_required_store_context boolean not null default false,
  city text,
  state text,
  store_name text,
  store_id uuid,
  merchant_name text,
  item_intent_key text,
  radius_miles integer,
  risk_level text not null default 'unknown',
  trust_level_snapshot jsonb not null default '{}'::jsonb,
  duplicate_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_submissions_submission_status_check check (
    submission_status in (
      'submitted',
      'triage_completed',
      'moderation_completed',
      'queued_for_review',
      'reviewer_resolved',
      'closed'
    )
  ),
  constraint source_submissions_triage_decision_check check (
    triage_decision in (
      'queue_for_future_readability_probe',
      'reject_submission',
      'hold_for_manual_confirmation',
      'hold_for_store_context',
      'hold_for_location_context',
      'hold_for_source_family_mapping',
      'hold_for_trust_review',
      'unknown_triage_decision'
    )
  ),
  constraint source_submissions_moderation_status_check check (
    moderation_status in (
      'moderation_pending',
      'moderation_allowed',
      'moderation_held',
      'moderation_rejected',
      'moderation_escalated',
      'moderation_unknown'
    )
  ),
  constraint source_submissions_moderation_decision_check check (
    moderation_decision in (
      'allow_queue_admission',
      'hold_for_manual_review',
      'reject_submission',
      'escalate_reviewer_attention',
      'hold_duplicate_review',
      'unknown_moderation_decision'
    )
  ),
  constraint source_submissions_queue_status_check check (
    queue_status in (
      'queued_for_future_diagnostics',
      'held_for_manual_review',
      'held_for_duplicate_review',
      'escalated_for_reviewer_attention',
      'removed_from_queue',
      'unknown_queue_state'
    )
  ),
  constraint source_submissions_queue_decision_check check (
    queue_decision in (
      'enqueue_future_diagnostics',
      'hold_manual_review',
      'hold_duplicate_review',
      'escalate_reviewer_attention',
      'reject_queue_entry',
      'no_queue_action'
    )
  ),
  constraint source_submissions_manual_confirmation_status_check check (
    manual_confirmation_status in (
      'manual_confirmation_pending',
      'manual_confirmation_required',
      'manual_confirmation_verified',
      'manual_confirmation_failed',
      'manual_confirmation_skipped',
      'manual_confirmation_unknown'
    )
  ),
  constraint source_submissions_source_url_classification_check check (
    source_url_classification in (
      'official_source',
      'official_store_page',
      'official_weekly_ad',
      'official_local_store_page',
      'official_source_family_url',
      'unsupported_domain',
      'private_or_account_url',
      'synthetic_fixture_url',
      'malformed_or_missing_url',
      'spam_or_abuse_risk',
      'unknown_source_url_classification'
    )
  ),
  constraint source_submissions_risk_level_check check (
    risk_level in ('unknown', 'low', 'medium', 'high', 'blocked')
  )
);

create index if not exists source_submissions_normalized_source_url_idx
  on public.source_submissions (normalized_source_url);

create index if not exists source_submissions_source_domain_idx
  on public.source_submissions (source_domain);

create index if not exists source_submissions_source_family_idx
  on public.source_submissions (source_family);

create index if not exists source_submissions_submitted_by_user_id_idx
  on public.source_submissions (submitted_by_user_id);

create index if not exists source_submissions_submission_status_idx
  on public.source_submissions (submission_status);

create index if not exists source_submissions_moderation_status_idx
  on public.source_submissions (moderation_status);

create index if not exists source_submissions_queue_status_idx
  on public.source_submissions (queue_status);

create index if not exists source_submissions_duplicate_key_idx
  on public.source_submissions (duplicate_key);

create index if not exists source_submissions_city_state_store_id_idx
  on public.source_submissions (city, state, store_id);

create index if not exists source_submissions_item_intent_key_idx
  on public.source_submissions (item_intent_key);

create index if not exists source_submissions_submitted_at_idx
  on public.source_submissions (submitted_at desc);

create index if not exists source_submissions_created_at_idx
  on public.source_submissions (created_at desc);

create or replace function public.touch_source_submissions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_source_submissions_updated_at on public.source_submissions;

create trigger trg_source_submissions_updated_at
before update on public.source_submissions
for each row
execute function public.touch_source_submissions_updated_at();

alter table public.source_submissions enable row level security;

drop policy if exists "Users can read own source submissions" on public.source_submissions;
create policy "Users can read own source submissions"
on public.source_submissions
for select
to authenticated
using (auth.uid() = submitted_by_user_id);

drop policy if exists "Users can insert own source submissions" on public.source_submissions;
create policy "Users can insert own source submissions"
on public.source_submissions
for insert
to authenticated
with check (auth.uid() = submitted_by_user_id);
