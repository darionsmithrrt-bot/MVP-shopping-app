# ShelfProof Verified Source Submissions Phase 1 SQL Sketch

## Purpose And Scope
This is a docs-only SQL sketch for future review. It is not a migration, not executable in this step, and does not authorize schema changes or runtime writes.

Phase 1 is limited to the future `source_submissions` table only.

Deferred to later phases:
- source_submission_reviews
- source_submission_audit_events
- source_submission_duplicates
- source_family_registry
- runtime writes
- reviewer UI
- public output
- live probing

## Safety Statement
- no migration file is created
- no SQL is placed in `supabase/migrations`
- no database change is authorized
- no production data is touched
- future SQL must be reviewed separately
- this sketch must not be executed as-is without a separate migration step

## Phase 1 Table Sketch
Sketch only, not executable SQL:

```sql
-- Sketch only. This is not executable in this step.
create table source_submissions (
  id uuid primary key,
  submitted_source_url text not null,
  normalized_source_url text not null,
  source_domain text not null,
  source_family text not null,
  source_type text not null,
  submitted_by_user_id uuid not null,
  submitted_at timestamptz not null,
  submission_status text not null,
  triage_decision text not null,
  moderation_status text not null,
  moderation_decision text not null,
  queue_status text not null,
  queue_decision text not null,
  manual_confirmation_status text not null,
  source_url_classification text not null,
  is_official_domain boolean not null,
  is_supported_family boolean not null,
  is_policy_allowed_url boolean not null,
  has_required_locality_context boolean not null,
  has_required_store_context boolean not null,
  city text,
  state text,
  store_name text,
  store_id text,
  merchant_name text,
  item_intent_key text,
  radius_miles integer,
  risk_level text,
  trust_level_snapshot jsonb,
  duplicate_key text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
```

## Status And Check-Constraint Sketch
Docs-only candidate allowed-value lists for Phase 1:

### submission_status
- submitted
- triage_completed
- moderation_completed
- queued_for_review
- reviewer_resolved
- closed

### triage_decision
- queue_for_future_readability_probe
- reject_submission
- hold_for_manual_confirmation
- hold_for_store_context
- hold_for_location_context
- hold_for_source_family_mapping
- hold_for_trust_review
- unknown_triage_decision

### moderation_status
- moderation_pending
- moderation_allowed
- moderation_held
- moderation_rejected
- moderation_escalated
- moderation_unknown

### moderation_decision
- allow_queue_admission
- hold_for_manual_review
- reject_submission
- escalate_reviewer_attention
- hold_duplicate_review
- unknown_moderation_decision

### queue_status
- queued_for_future_diagnostics
- held_for_manual_review
- held_for_duplicate_review
- escalated_for_reviewer_attention
- removed_from_queue
- unknown_queue_state

### queue_decision
- enqueue_future_diagnostics
- hold_manual_review
- hold_duplicate_review
- escalate_reviewer_attention
- reject_queue_entry
- no_queue_action

### manual_confirmation_status
- manual_confirmation_pending
- manual_confirmation_required
- manual_confirmation_verified
- manual_confirmation_failed
- manual_confirmation_skipped
- manual_confirmation_unknown

### source_url_classification
- official_source
- official_store_page
- official_weekly_ad
- official_local_store_page
- official_source_family_url
- unsupported_domain
- private_or_account_url
- synthetic_fixture_url
- malformed_or_missing_url
- spam_or_abuse_risk
- unknown_source_url_classification

Deferred references only for later phases:
- reviewer_workflow_status
- reviewer_decision
- audit_event_type
- audit_event_status

## RLS Sketch
Prose-only planning sketch:
- submitter can insert own submission
- submitter can read own submission
- submitter cannot edit review, audit, or status fields
- reviewers and admins are deferred to later phases
- public users cannot write review, audit, or status fields
- service role exceptions are deferred

If later sketching helper text, keep it pseudocode only and do not treat it as executable policy SQL in this step.

## Index Sketch
Candidate future indexes:
- normalized_source_url
- source_domain
- source_family
- submitted_by_user_id
- submission_status
- moderation_status
- queue_status
- duplicate_key
- city, state, store_id
- item_intent_key
- created_at
- submitted_at

## Duplicate Key Sketch
Candidate formula:
`normalized_source_url + source_family + city + state + store_id + item_intent_key`

Frozen null-handling posture from the blocker-resolution docs:
- missing store_id: defer strict duplicate enforcement until store identity is available or a documented sentinel is approved
- missing item_intent_key: defer strict duplicate enforcement unless the record is explicitly marked as non-item-scoped
- missing city/state: treat as unresolved locality context and keep duplicate tracking optional rather than coercing a false locality value
- source_family unknown: treat as unresolved family mapping and hold duplicate tracking until family mapping is defined
- normalized URL missing or malformed: reject from canonical duplicate tracking and route to triage or manual review
- sentinel values such as unknown_store or unknown_intent remain deferred until a later planning pass proves they do not weaken uniqueness guarantees

## URL Canonicalization Sketch
Canonicalization rules to carry into a future migration sketch:
- lowercase host
- normalized scheme
- tracking parameter removal
- fragment removal
- trailing slash normalization
- preserve meaningful retailer or store-selector query params
- do not over-normalize store-selector URLs

## Migration Verification Sketch
Future migration validation checks should include:
- local migration dry run
- table exists
- columns exist
- constraints exist
- RLS state verified
- policy state verified
- insert/select checks
- blocked update/delete checks where applicable
- app build/tests
- public output remains disabled
- runtime flags remain false

## Rollback Sketch
Rollback posture for future review:
- safe rollback only before production data exists
- destructive rollback after real data requires separate approval
- audit/review tables are not in Phase 1
- runtime writes must remain disabled during early migration validation

## Relationship To Docs And Contracts
This sketch references and stays aligned with:
- docs/source-submission-acceptance-criteria.md
- docs/verified-source-submissions-schema-plan.md
- docs/reviewer-admin-role-model-plan.md
- docs/verified-source-submissions-migration-phases-plan.md
- docs/verified-source-submissions-migration-design-draft.md
- docs/verified-source-submissions-migration-readiness-review.md
- user-submitted verified source contract
- source moderation / abuse-control contract
- verified source queue contract
- public output gate
- live-network preflight safety

## Explicit Non-Authorization
This document does not authorize migration creation, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, or Deal Intent changes.