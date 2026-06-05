-- Verified source submissions review table.
-- This migration implements source_submission_reviews only; audit events, duplicates,
-- source-family registry, runtime writes, and public output remain deferred.

create table if not exists public.source_submission_reviews (
  id uuid primary key default gen_random_uuid(),
  source_submission_id uuid not null references public.source_submissions(id),
  reviewer_user_id uuid not null references auth.users(id),
  reviewer_role text not null,
  reviewer_workflow_status text not null default 'unknown_review_state',
  reviewer_decision text not null default 'unknown_review_decision',
  reviewer_confidence numeric(3,2),
  reviewer_reason_code text,
  reviewer_reason_text text,
  reviewer_notes text,
  escalation_target_role text,
  is_override boolean not null default false,
  supersedes_review_id uuid references public.source_submission_reviews(id),
  decision_context_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint source_submission_reviews_reviewer_role_check check (
    reviewer_role in ('source_reviewer', 'senior_reviewer', 'admin', 'system_service_role')
  ),
  constraint source_submission_reviews_workflow_status_check check (
    reviewer_workflow_status in (
      'review_approved_for_future_diagnostics',
      'review_rejected',
      'review_returned_for_more_context',
      'reviewer_escalation_pending',
      'review_not_required',
      'unknown_review_state'
    )
  ),
  constraint source_submission_reviews_decision_check check (
    reviewer_decision in (
      'approve_for_future_diagnostics',
      'reject_source_submission',
      'hold_for_more_context',
      'escalate_to_reviewer',
      'resolve_duplicate',
      'trust_review_required',
      'manual_review_required',
      'no_review_action_required',
      'unknown_review_decision'
    )
  ),
  constraint source_submission_reviews_confidence_range_check check (
    reviewer_confidence is null
    or (reviewer_confidence >= 0.00 and reviewer_confidence <= 1.00)
  ),
  constraint source_submission_reviews_required_confidence_check check (
    reviewer_decision not in (
      'approve_for_future_diagnostics',
      'reject_source_submission',
      'trust_review_required',
      'manual_review_required'
    )
    or reviewer_confidence is not null
  ),
  constraint source_submission_reviews_required_reason_text_check check (
    (
      reviewer_decision not in (
        'reject_source_submission',
        'hold_for_more_context',
        'escalate_to_reviewer'
      )
      and is_override = false
    )
    or nullif(btrim(coalesce(reviewer_reason_text, '')), '') is not null
  ),
  constraint source_submission_reviews_escalation_target_role_check check (
    (
      reviewer_decision = 'escalate_to_reviewer'
      and escalation_target_role in ('senior_reviewer', 'admin')
    )
    or (
      reviewer_decision <> 'escalate_to_reviewer'
      and escalation_target_role is null
    )
  ),
  constraint source_submission_reviews_override_lineage_check check (
    (is_override = false and supersedes_review_id is null)
    or (is_override = true and supersedes_review_id is not null)
  ),
  constraint source_submission_reviews_supersedes_not_self_check check (
    supersedes_review_id is null or supersedes_review_id <> id
  ),
  constraint source_submission_reviews_decision_context_snapshot_object_check check (
    jsonb_typeof(decision_context_snapshot) = 'object'
  )
);

create index if not exists source_submission_reviews_source_submission_id_idx
  on public.source_submission_reviews (source_submission_id);

create index if not exists source_submission_reviews_reviewer_user_id_idx
  on public.source_submission_reviews (reviewer_user_id);

create index if not exists source_submission_reviews_reviewer_role_idx
  on public.source_submission_reviews (reviewer_role);

create index if not exists source_submission_reviews_workflow_status_idx
  on public.source_submission_reviews (reviewer_workflow_status);

create index if not exists source_submission_reviews_decision_idx
  on public.source_submission_reviews (reviewer_decision);

create index if not exists source_submission_reviews_created_at_idx
  on public.source_submission_reviews (created_at desc);

create index if not exists source_submission_reviews_source_submission_created_at_idx
  on public.source_submission_reviews (source_submission_id, created_at desc);

create index if not exists source_submission_reviews_override_idx
  on public.source_submission_reviews (is_override)
  where is_override = true;

create or replace function public.validate_source_submission_review_insert()
returns trigger
language plpgsql
as $$
declare
  linked_submission_status text;
  superseded_submission_id uuid;
begin
  select submission_status
  into linked_submission_status
  from public.source_submissions
  where id = new.source_submission_id;

  if linked_submission_status is null then
    raise exception 'source_submission_reviews requires an existing source_submissions row';
  end if;

  if linked_submission_status not in ('queued_for_review', 'reviewer_resolved', 'closed') then
    raise exception 'source_submission_reviews insert requires source_submissions.submission_status in (queued_for_review, reviewer_resolved, closed). Found: %', linked_submission_status;
  end if;

  if new.is_override = true then
    select source_submission_id
    into superseded_submission_id
    from public.source_submission_reviews
    where id = new.supersedes_review_id;

    if superseded_submission_id is null then
      raise exception 'source_submission_reviews override requires supersedes_review_id to reference an existing review row';
    end if;

    if superseded_submission_id <> new.source_submission_id then
      raise exception 'source_submission_reviews override lineage must stay within the same source_submission_id';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.prevent_source_submission_review_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'source_submission_reviews is append-only; update and delete are not allowed';
end;
$$;

drop trigger if exists trg_source_submission_reviews_validate_insert on public.source_submission_reviews;

create trigger trg_source_submission_reviews_validate_insert
before insert on public.source_submission_reviews
for each row
execute function public.validate_source_submission_review_insert();

drop trigger if exists trg_source_submission_reviews_block_update on public.source_submission_reviews;

create trigger trg_source_submission_reviews_block_update
before update on public.source_submission_reviews
for each row
execute function public.prevent_source_submission_review_mutation();

drop trigger if exists trg_source_submission_reviews_block_delete on public.source_submission_reviews;

create trigger trg_source_submission_reviews_block_delete
before delete on public.source_submission_reviews
for each row
execute function public.prevent_source_submission_review_mutation();

alter table public.source_submission_reviews enable row level security;

-- Conservative RLS: no table policies are granted in this migration.
-- Role-aware select/insert policies remain deferred until reviewer/admin role claims
-- and auth helper infrastructure are introduced in a later migration.-- Verified source submission review events table.
-- This migration implements source_submission_reviews only.
-- Audit events, duplicate handling, source-family registry, runtime write paths,
-- and public output behavior remain deferred.

create table if not exists public.source_submission_reviews (
  id uuid primary key default gen_random_uuid(),
  source_submission_id uuid not null references public.source_submissions(id),
  reviewer_user_id uuid not null references auth.users(id),
  reviewer_role text not null,
  reviewer_workflow_status text not null default 'unknown_review_state',
  reviewer_decision text not null default 'unknown_review_decision',
  reviewer_confidence numeric(3,2),
  reviewer_reason_code text,
  reviewer_reason_text text,
  reviewer_notes text,
  escalation_target_role text,
  is_override boolean not null default false,
  supersedes_review_id uuid references public.source_submission_reviews(id),
  decision_context_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint source_submission_reviews_reviewer_role_check check (
    reviewer_role in (
      'source_reviewer',
      'senior_reviewer',
      'admin',
      'system_service_role'
    )
  ),
  constraint source_submission_reviews_workflow_status_check check (
    reviewer_workflow_status in (
      'review_approved_for_future_diagnostics',
      'review_rejected',
      'review_returned_for_more_context',
      'reviewer_escalation_pending',
      'review_not_required',
      'unknown_review_state'
    )
  ),
  constraint source_submission_reviews_decision_check check (
    reviewer_decision in (
      'approve_for_future_diagnostics',
      'reject_source_submission',
      'hold_for_more_context',
      'escalate_to_reviewer',
      'resolve_duplicate',
      'trust_review_required',
      'manual_review_required',
      'no_review_action_required',
      'unknown_review_decision'
    )
  ),
  constraint source_submission_reviews_confidence_range_check check (
    reviewer_confidence is null
    or (reviewer_confidence >= 0.00 and reviewer_confidence <= 1.00)
  ),
  constraint source_submission_reviews_confidence_required_check check (
    reviewer_decision not in (
      'approve_for_future_diagnostics',
      'reject_source_submission',
      'trust_review_required',
      'manual_review_required'
    )
    or reviewer_confidence is not null
  ),
  constraint source_submission_reviews_reason_text_required_check check (
    (
      reviewer_decision not in (
        'reject_source_submission',
        'hold_for_more_context',
        'escalate_to_reviewer'
      )
      and is_override = false
    )
    or nullif(btrim(coalesce(reviewer_reason_text, '')), '') is not null
  ),
  constraint source_submission_reviews_escalation_target_role_check check (
    (
      reviewer_decision = 'escalate_to_reviewer'
      and escalation_target_role in ('senior_reviewer', 'admin')
    )
    or (
      reviewer_decision <> 'escalate_to_reviewer'
      and escalation_target_role is null
    )
  ),
  constraint source_submission_reviews_override_lineage_check check (
    (
      is_override = false
      and supersedes_review_id is null
    )
    or (
      is_override = true
      and reviewer_role = 'admin'
      and supersedes_review_id is not null
      and supersedes_review_id is distinct from id
    )
  )
);

create index if not exists source_submission_reviews_source_submission_id_idx
  on public.source_submission_reviews (source_submission_id);

create index if not exists source_submission_reviews_reviewer_user_id_idx
  on public.source_submission_reviews (reviewer_user_id);

create index if not exists source_submission_reviews_reviewer_role_idx
  on public.source_submission_reviews (reviewer_role);

create index if not exists source_submission_reviews_workflow_status_idx
  on public.source_submission_reviews (reviewer_workflow_status);

create index if not exists source_submission_reviews_decision_idx
  on public.source_submission_reviews (reviewer_decision);

create index if not exists source_submission_reviews_created_at_idx
  on public.source_submission_reviews (created_at desc);

create index if not exists source_submission_reviews_source_submission_created_at_idx
  on public.source_submission_reviews (source_submission_id, created_at desc);

create index if not exists source_submission_reviews_override_idx
  on public.source_submission_reviews (is_override)
  where is_override = true;

create or replace function public.validate_source_submission_review_insert()
returns trigger
language plpgsql
as $$
declare
  linked_submission_status text;
begin
  select submission_status
  into linked_submission_status
  from public.source_submissions
  where id = new.source_submission_id;

  if linked_submission_status is null then
    raise exception using
      errcode = '23503',
      message = 'source_submission_reviews.source_submission_id must reference an existing source_submissions row';
  end if;

  if linked_submission_status not in ('queued_for_review', 'reviewer_resolved', 'closed') then
    raise exception using
      errcode = '23514',
      message = format(
        'source_submission_reviews requires linked source_submissions.submission_status in (queued_for_review, reviewer_resolved, closed); got %s',
        linked_submission_status
      );
  end if;

  return new;
end;
$$;

create or replace function public.prevent_source_submission_reviews_mutation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception using
      errcode = '55000',
      message = 'source_submission_reviews is append-only; update is not allowed';
  end if;

  if tg_op = 'DELETE' then
    raise exception using
      errcode = '55000',
      message = 'source_submission_reviews is append-only; delete is not allowed';
  end if;

  return null;
end;
$$;

drop trigger if exists trg_source_submission_reviews_validate_insert on public.source_submission_reviews;

create trigger trg_source_submission_reviews_validate_insert
before insert on public.source_submission_reviews
for each row
execute function public.validate_source_submission_review_insert();

drop trigger if exists trg_source_submission_reviews_block_update on public.source_submission_reviews;

create trigger trg_source_submission_reviews_block_update
before update on public.source_submission_reviews
for each row
execute function public.prevent_source_submission_reviews_mutation();

drop trigger if exists trg_source_submission_reviews_block_delete on public.source_submission_reviews;

create trigger trg_source_submission_reviews_block_delete
before delete on public.source_submission_reviews
for each row
execute function public.prevent_source_submission_reviews_mutation();

alter table public.source_submission_reviews enable row level security;

-- Conservative RLS posture: no policies are created in this migration.
-- Reviewer/admin claim-aware policies remain deferred until role-claim plumbing is
-- explicitly implemented and reviewed. With RLS enabled and no policies present,
-- client-facing access is default-deny.