# ShelfProof Verified Source Submissions `source_submissions` SQL Authoring Specification

## Purpose And Scope
This is a docs-only executable SQL authoring specification for the future `source_submissions` migration.

It resolves the intended future SQL authoring requirements for the first migration target only. It is not a migration file, not executable in this step, and does not authorize schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or external API calls.

Deferred tables remain deferred:
- `source_submission_reviews`
- `source_submission_audit_events`
- `source_submission_duplicates`
- `source_family_registry`

## Authoring Rule
The future migration authoring step should treat this document as the intended source of truth for the first `source_submissions` table only.

If a later step changes any of the constraints or defaults below, that later step must do so explicitly and separately.

## Resolved Future Table Shape
### `source_submissions`
The future table should use the following intended column definitions.

```text
source_submissions
- id uuid primary key not null default gen_random_uuid()
- submitted_source_url text not null
- normalized_source_url text not null
- source_domain text not null
- source_family text not null
- source_type text not null
- submitted_by_user_id uuid not null
- submitted_at timestamptz not null default now()
- submission_status text not null default 'submitted'
- triage_decision text not null default 'queue_for_future_readability_probe'
- moderation_status text not null default 'moderation_pending'
- moderation_decision text not null default 'hold_for_manual_review'
- queue_status text not null default 'queued_for_future_diagnostics'
- queue_decision text not null default 'enqueue_future_diagnostics'
- manual_confirmation_status text not null default 'manual_confirmation_pending'
- source_url_classification text not null default 'unknown_source_url_classification'
- is_official_domain boolean not null default false
- is_supported_family boolean not null default false
- is_policy_allowed_url boolean not null default false
- has_required_locality_context boolean not null default false
- has_required_store_context boolean not null default false
- city text null
- state text null
- store_name text null
- store_id text null
- merchant_name text null
- item_intent_key text null
- radius_miles integer null
- risk_level text not null default 'unknown'
- trust_level_snapshot jsonb not null default '{}'::jsonb
- duplicate_key text null
- created_at timestamptz not null default now()
- updated_at timestamptz not null default now()
```

### Column Intent Notes
- `id` is the stable row identifier and should be database-generated.
- `submitted_source_url` captures the original user input verbatim.
- `normalized_source_url` is the canonicalized identity form used for duplicate and family logic.
- `source_domain` should be the normalized hostname or registrable host used by the intake contract.
- `source_family` should be the family label used by registry and policy logic.
- `source_type` should describe the source surface category, such as store page, weekly ad, or other approved intake type.
- `submitted_by_user_id` is the actor who created the submission record.
- `submitted_at` captures intake time and may default to `now()`.
- `submission_status`, `triage_decision`, `moderation_status`, `moderation_decision`, `queue_status`, `queue_decision`, `manual_confirmation_status`, and `source_url_classification` are contract-controlled text states.
- `is_official_domain`, `is_supported_family`, `is_policy_allowed_url`, `has_required_locality_context`, and `has_required_store_context` are boolean intake gates and default to false.
- `city`, `state`, `store_name`, `store_id`, `merchant_name`, `item_intent_key`, and `radius_miles` remain nullable because they may be unresolved at intake.
- `risk_level` should default to `unknown` until triage assigns a stronger signal.
- `trust_level_snapshot` should default to an empty JSON object.
- `duplicate_key` remains nullable until the duplicate policy is fully frozen.
- `created_at` and `updated_at` should default to `now()`.

## Exact Check-Constraint Value Groups
The future migration should use text columns with check constraints rather than native enums for the first pass.

### `submission_status`
Allowed values:
- `submitted`
- `triage_completed`
- `moderation_completed`
- `queued_for_review`
- `reviewer_resolved`
- `closed`

Draft check intent:
```text
submission_status in ('submitted', 'triage_completed', 'moderation_completed', 'queued_for_review', 'reviewer_resolved', 'closed')
```

### `triage_decision`
Allowed values:
- `queue_for_future_readability_probe`
- `reject_submission`
- `hold_for_manual_confirmation`
- `hold_for_store_context`
- `hold_for_location_context`
- `hold_for_source_family_mapping`
- `hold_for_trust_review`
- `unknown_triage_decision`

Draft check intent:
```text
triage_decision in ('queue_for_future_readability_probe', 'reject_submission', 'hold_for_manual_confirmation', 'hold_for_store_context', 'hold_for_location_context', 'hold_for_source_family_mapping', 'hold_for_trust_review', 'unknown_triage_decision')
```

### `moderation_status`
Allowed values:
- `moderation_pending`
- `moderation_allowed`
- `moderation_held`
- `moderation_rejected`
- `moderation_escalated`
- `moderation_unknown`

### `moderation_decision`
Allowed values:
- `allow_queue_admission`
- `hold_for_manual_review`
- `reject_submission`
- `escalate_reviewer_attention`
- `hold_duplicate_review`
- `unknown_moderation_decision`

### `queue_status`
Allowed values:
- `queued_for_future_diagnostics`
- `held_for_manual_review`
- `held_for_duplicate_review`
- `escalated_for_reviewer_attention`
- `removed_from_queue`
- `unknown_queue_state`

### `queue_decision`
Allowed values:
- `enqueue_future_diagnostics`
- `hold_manual_review`
- `hold_duplicate_review`
- `escalate_reviewer_attention`
- `reject_queue_entry`
- `no_queue_action`

### `manual_confirmation_status`
Allowed values:
- `manual_confirmation_pending`
- `manual_confirmation_required`
- `manual_confirmation_verified`
- `manual_confirmation_failed`
- `manual_confirmation_skipped`
- `manual_confirmation_unknown`

### `source_url_classification`
Allowed values:
- `official_source`
- `official_store_page`
- `official_weekly_ad`
- `official_local_store_page`
- `official_source_family_url`
- `unsupported_domain`
- `private_or_account_url`
- `synthetic_fixture_url`
- `malformed_or_missing_url`
- `spam_or_abuse_risk`
- `unknown_source_url_classification`

### `risk_level`
Allowed values:
- `unknown`
- `low`
- `medium`
- `high`
- `blocked`

Draft check intent for each state column should follow the same pattern: a text check using an explicit allowed-value list.

## Exact RLS Intent And Draft Expressions
The future migration should define RLS as policy intent first and executable SQL later.

### RLS Goals
- a submitter can insert their own submission
- a submitter can read their own submission
- a submitter cannot update review, audit, queue, or status fields through the public path
- reviewers and admins can read reviewable rows according to role scope
- service-role exceptions must be explicit and auditable
- public users must not write review or audit data
- no RLS rule may bypass the public-output gate

### Draft Policy Expressions
These are draft expressions only and are not executable in this step.

```text
policy insert_own_submission:
  for insert
  using: auth.uid() = submitted_by_user_id
  with check: auth.uid() = submitted_by_user_id

policy read_own_submission:
  for select
  using: auth.uid() = submitted_by_user_id

policy reviewer_read_reviewable_rows:
  for select
  using: current_user_has_role_in('reviewer', 'senior_reviewer', 'admin')
        and submission_status in ('submitted', 'triage_completed', 'moderation_completed', 'queued_for_review', 'reviewer_resolved')

policy service_role_scoped_admin_access:
  for select/update only when explicitly allowed by a later policy
  using: current_user_is_service_role() and immutable_audit_required()
```

Draft policy notes:
- exact helper functions remain abstract until the real migration step
- the later migration must translate the role model into the repository's actual auth helpers
- no policy may permit public writes to review, audit, or status fields

## Exact Index Strategy
The future migration should include the following indexes for `source_submissions`:
- `normalized_source_url`
- `source_domain`
- `source_family`
- `submitted_by_user_id`
- `submission_status`
- `moderation_status`
- `queue_status`
- `duplicate_key`
- composite index on `(city, state, store_id)`
- `item_intent_key`
- `submitted_at`
- `created_at`

Index intent notes:
- the duplicate and canonical URL strategy should read from the normalized URL and family fields first
- the locality composite index should support triage and duplicate grouping by city/state/store identity
- status indexes should support queue and moderation filtering

## Exact Duplicate-Key Strategy
### Candidate Formula
The future duplicate key should use the planning formula:

```text
normalized_source_url + source_family + city + state + store_id + item_intent_key
```

### Duplicate-Key Rules
- if `normalized_source_url` is missing or malformed, the row should not participate in strict canonical duplicate matching
- if `source_family` is unknown, duplicate enforcement should be deferred rather than guessed
- if `city`, `state`, `store_id`, or `item_intent_key` is missing, the row should remain in deferred duplicate mode rather than coerced into a sentinel that weakens uniqueness guarantees
- `duplicate_key` may remain null until the row reaches a duplicate-safe state
- any later strict uniqueness constraint must be introduced only after the null-handling rules are frozen

### Canonicalization Rules
- lowercase the host
- normalize the scheme to canonical HTTPS identity form when building the normalized URL
- strip known tracking parameters
- preserve meaningful retailer or store-selector parameters
- normalize trailing slashes consistently within a source family
- preserve path meaning and avoid over-normalizing location or store pages

## Exact Rollback And Destructive-Change Boundaries
The future migration should obey the following rollback posture:

- safe rollback is acceptable before production use
- destructive rollback is not the default once real data exists
- audit-related tables are more sensitive than intake rows and remain deferred
- feature flags and runtime paths must remain disabled during early migration authoring
- any rollback plan must be reviewed before executable SQL is accepted

Destructive-change boundaries:
- the first migration should not introduce destructive semantics unless a later docs step explicitly approves them
- public-output safety remains a higher-level blocker than migration syntactic validity
- if later work introduces hard uniqueness or stricter RLS, those changes must be separately documented and reviewed

## Pre-Authoring Validation Commands
Before the later real migration step begins, the read-only validation suite should pass:
- `npm.cmd run build`
- `npm.cmd run test:shelfproof-reviewer-audit-trail-contract`
- `npm.cmd run test:shelfproof-reviewer-workflow-status-contract`
- `npm.cmd run test:shelfproof-live-network-preflight-safety`
- `npm.cmd run test:deal-intent-locked-enablement-guard`
- `npm.cmd run test:deal-intent-live-path-simulation`
- `npm.cmd run test:deal-intent-contract-suite`
- protected-file diff checks for [src/App.jsx](src/App.jsx) and [supabase/functions/discover-local-deals/index.ts](supabase/functions/discover-local-deals/index.ts)
- migration directory diff check to confirm no unintended migration files already exist
- runtime flag checks confirming the relevant feature flags remain false

## Post-Authoring Validation Commands
After the later real migration step, the future validation sequence should include:
- local migration dry run
- table existence checks
- column existence checks
- constraint existence checks
- RLS enabled or disabled checks as planned
- policy existence checks
- blocked write, update, and delete checks where applicable
- app build and contract test suite validation
- protected-file diff checks
- runtime flag checks remain false unless explicitly approved later
- no public-output behavior change checks

## Deferred Tables
The following tables remain deferred and are not part of this specification's executable SQL target:
- `source_submission_reviews`
- `source_submission_audit_events`
- `source_submission_duplicates`
- `source_family_registry`

If any of those tables are needed later, they require their own readiness and authoring step.

## Resolved Items
This specification resolves the following future authoring requirements:
- the first migration target is `source_submissions` only
- the intended column list, types, defaults, and nullability are now stated
- the exact check-constraint value groups for the intake states are now stated
- the RLS intent and draft expressions are now stated at planning level
- the duplicate-key strategy and canonicalization rules are now stated
- the rollback and destructive-change boundaries are now stated
- the pre-authoring and post-authoring validation commands are now stated

## Remaining Deferred Items
Still deferred:
- exact executable SQL syntax and final migration file contents
- exact helper function names for RLS in the repository's actual auth layer
- exact trigger implementation details, if any, for updated_at or audit-hardening logic
- any migration beyond the first `source_submissions` table
- review, audit, duplicate, and registry table creation
- any runtime enablement or live source behavior

## Explicit Non-Authorization
This document does not authorize migration creation, SQL execution, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or any live network or external API call. It is a planning specification only.