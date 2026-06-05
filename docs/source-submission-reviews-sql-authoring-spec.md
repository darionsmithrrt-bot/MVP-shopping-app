# ShelfProof Future `source_submission_reviews` SQL Authoring Specification

## Purpose And Scope
This is a docs-only SQL authoring specification for the future `source_submission_reviews` table.

This document defines intended schema shape, constraints, ownership boundaries, and policy intent for a future migration step.

This document does not authorize:
- migration creation
- SQL execution
- Supabase schema changes
- runtime writes
- source fetching
- AI parsing
- public deal output
- Deal Intent behavior changes

## Authoring Rule
When the future migration step is opened, authoring should treat this document as the source of truth for the `source_submission_reviews` table contract.

Any future deviation from this contract must be explicitly documented and approved in a later docs step.

## Future Table Purpose
The future `source_submission_reviews` table exists to:
- capture append-only reviewer and admin decision events for one source submission
- separate governance decisions from intake records in `source_submissions`
- preserve role-attributed decision lineage for escalation and override flows
- support policy traceability for future diagnostics readiness without enabling public output

The table is governance metadata only, not a public output table.

## Submission Status Preconditions
A review row is valid only when the linked submission is already in one of these statuses:
- `queued_for_review`
- `reviewer_resolved`
- `closed`

Precondition intent:
- the review table must never be used as an intake bypass
- reviews should not be recorded for pre-review submission statuses
- preconditions are enforced by validation checks and later SQL authoring

## Resolved Future Table Shape
### `source_submission_reviews`

```text
source_submission_reviews
- id uuid primary key not null default gen_random_uuid()
- source_submission_id uuid not null
- reviewer_user_id uuid not null
- reviewer_role text not null
- reviewer_workflow_status text not null default 'unknown_review_state'
- reviewer_decision text not null default 'unknown_review_decision'
- reviewer_confidence numeric(3,2) null
- reviewer_reason_code text null
- reviewer_reason_text text null
- reviewer_notes text null
- escalation_target_role text null
- is_override boolean not null default false
- supersedes_review_id uuid null
- decision_context_snapshot jsonb not null default '{}'::jsonb
- created_at timestamptz not null default now()
```

### Column Notes
- `id` is the stable event identifier.
- `source_submission_id` links each event to one source submission.
- `reviewer_user_id` records the actor identity for role attribution.
- `reviewer_role` captures actor role at decision time.
- `reviewer_workflow_status` stores canonical workflow outcome state.
- `reviewer_decision` stores canonical decision action.
- `reviewer_confidence` stores decision confidence in the 0.00 to 1.00 range.
- `reviewer_reason_code` stores compact policy reason taxonomy when available.
- `reviewer_reason_text` stores required narrative for decision families that require explanation.
- `reviewer_notes` stores optional supporting context.
- `escalation_target_role` stores escalation destination when decision is escalation.
- `is_override` marks admin override events as additive events.
- `supersedes_review_id` links override event to a prior decision event.
- `decision_context_snapshot` stores decision-time context for auditability.
- `created_at` is append-only event time.

## Canonical Status Constraint
The future `reviewer_workflow_status` check list must use only these values:
- `review_approved_for_future_diagnostics`
- `review_rejected`
- `review_returned_for_more_context`
- `reviewer_escalation_pending`
- `review_not_required`
- `unknown_review_state`

Draft check intent:

```text
reviewer_workflow_status in (
  'review_approved_for_future_diagnostics',
  'review_rejected',
  'review_returned_for_more_context',
  'reviewer_escalation_pending',
  'review_not_required',
  'unknown_review_state'
)
```

## Canonical Decision Constraint
The future `reviewer_decision` check list must use only these values:
- `approve_for_future_diagnostics`
- `reject_source_submission`
- `hold_for_more_context`
- `escalate_to_reviewer`
- `resolve_duplicate`
- `trust_review_required`
- `manual_review_required`
- `no_review_action_required`
- `unknown_review_decision`

Draft check intent:

```text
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
```

## Reviewer And Admin Ownership Boundaries
Ownership intent for future RLS and authoring:
- submitter and trusted_submitter cannot insert, update, or delete review events
- source_reviewer may insert allowed review decisions in assigned scope
- senior_reviewer may insert review decisions, including escalated-path decisions, in allowed scope
- admin may insert override and final-policy review decisions in allowed scope
- system_service_role may not perform human review decisions unless explicitly authorized in a later contract

Non-ownership intent:
- no public role may write review decisions
- no role may use review writes to bypass output gating

## Decision Quality Requirements
### Confidence Requirements
`reviewer_confidence` is required for:
- `approve_for_future_diagnostics`
- `reject_source_submission`
- `trust_review_required`
- `manual_review_required`

Validation intent:

```text
reviewer_confidence between 0.00 and 1.00
and reviewer_confidence is not null for the required decision types
```

### Reason Text Requirements
`reviewer_reason_text` is required for:
- `reject_source_submission`
- `hold_for_more_context`
- `escalate_to_reviewer`
- all `is_override = true` events

### Role Attribution Requirements
Required for all rows:
- `reviewer_user_id` not null
- `reviewer_role` not null
- `reviewer_role` constrained to allowed governance roles in later SQL authoring

## Append-Only Decision Posture And Override Lineage
Append-only posture:
- review decisions are additive event rows
- decision rows are not edited in place
- correction and override are represented by new rows

Override and lineage intent:
- override rows must set `is_override = true`
- override rows should set `supersedes_review_id` to the prior decision when known
- prior events remain preserved for traceability
- audit event table relationship remains deferred; this table still preserves internal decision lineage

## Draft RLS Intent (Docs-Only)
Future RLS goals:
- reviewers and admins can insert review rows only in allowed scope
- reviewers and admins can read review rows needed for workflow decisions
- submitters can be restricted from reviewer notes and confidence fields if policy requires
- public role cannot insert, update, or delete review rows
- update/delete should be blocked by default to preserve append-only posture

Draft policy intent examples (non-executable):

```text
policy reviewer_admin_insert_review_event:
  for insert
  with check:
    current_user_has_role_in('source_reviewer', 'senior_reviewer', 'admin')
    and linked_submission_status_in('queued_for_review', 'reviewer_resolved', 'closed')

policy block_public_review_writes:
  for all write
  using: false for non-privileged roles

policy append_only_block_update_delete:
  for update/delete
  using: false except narrowly scoped future admin/system policy if approved
```

## Index Plan (Docs-Only)
Future indexes should include:
- btree index on `source_submission_id`
- btree index on `reviewer_user_id`
- btree index on `reviewer_role`
- btree index on `reviewer_workflow_status`
- btree index on `reviewer_decision`
- btree index on `created_at`
- optional partial index on `is_override` where true
- optional composite index on `(source_submission_id, created_at desc)` for latest-event lookups

## Validation Checks (Docs-Only Intent)
Future SQL authoring should include validation checks for:
- canonical workflow status membership only
- canonical decision membership only
- confidence range and conditional confidence-required rules
- reason text required for reject/hold/escalate/override rows
- escalation target role required when decision is `escalate_to_reviewer`
- override linkage consistency when `is_override = true`
- precondition guard that linked submission status is one of `queued_for_review`, `reviewer_resolved`, `closed`

## Explicit Deferrals
The following remain deferred and are not part of this specification's executable scope:
- migration file authoring and execution
- `source_submission_audit_events` table design and migration
- `source_submission_duplicates` table design and migration
- `source_family_registry` table design and migration
- UI workflow implementation
- runtime write paths
- public output behavior and eligibility changes

## Explicit Non-Authorization
This document is documentation only.

It does not grant permission to create migrations, run Supabase migration commands, modify runtime code, enable runtime flags, fetch external sources, add AI parsing, modify Deal Intent behavior, or expose public output.
