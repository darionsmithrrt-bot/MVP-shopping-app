# ShelfProof Verified Source Submissions Migration Design Draft

## Purpose And Scope
This is a docs-only migration design draft for future verified source submissions migration authoring.

This document does not authorize:
- SQL migration file creation
- Supabase schema changes
- deployments
- runtime writes
- API calls
- AI calls
- public output enablement
- live source fetching

Deal Intent remains closed after Step 102A and out of scope.

## Migration Safety Statement
Safety constraints for this step:
- no migration file is created in this step
- no database change is authorized
- no production data is touched
- no RLS policy is created yet
- future SQL must be reviewed separately

## Proposed Migration Sequence
Planned future sequence:
1. create source_submissions
2. create source_submission_reviews
3. create source_submission_audit_events
4. create optional source_submission_duplicates
5. create optional source_family_registry
6. add indexes
7. add RLS policies
8. add read-only verification
9. only later consider runtime writes

## Table Design Draft: source_submissions
Candidate DDL intent fields:
- id
- submitted_source_url
- normalized_source_url
- source_domain
- source_family
- source_type
- submitted_by_user_id
- submitted_at
- submission_status
- triage_decision
- moderation_status
- moderation_decision
- queue_status
- queue_decision
- manual_confirmation_status
- source_url_classification
- is_official_domain
- is_supported_family
- is_policy_allowed_url
- has_required_locality_context
- has_required_store_context
- city
- state
- store_name
- store_id
- merchant_name
- item_intent_key
- radius_miles
- risk_level
- trust_level_snapshot
- duplicate_key
- created_at
- updated_at

Candidate constraints and notes:
- primary key on id
- not-null on submitted_source_url, normalized_source_url, submitted_by_user_id, submitted_at
- check constraints for status fields aligned to contract-allowed values
- duplicate_key nullable initially, then enforced per staged policy

## Table Design Draft: source_submission_reviews
Candidate DDL intent fields:
- id
- source_submission_id
- reviewer_id
- reviewer_role
- reviewer_action
- reviewer_notes
- reviewer_confidence
- reviewer_workflow_status
- reviewer_decision
- current_queue_status
- next_queue_status
- status_transition_allowed
- created_at

Candidate constraints and notes:
- primary key on id
- foreign key source_submission_id references source_submissions.id
- not-null on source_submission_id, reviewer_id, reviewer_role, reviewer_action, created_at
- check constraints for reviewer_workflow_status and reviewer_decision

## Table Design Draft: source_submission_audit_events
Candidate DDL intent fields:
- id
- source_submission_id
- audit_event_type
- audit_event_status
- actor_user_id
- actor_role
- previous_status
- next_status
- event_payload
- audit_reasons
- created_at

Candidate constraints and notes:
- primary key on id
- foreign key source_submission_id references source_submissions.id
- not-null on source_submission_id, audit_event_type, audit_event_status, created_at
- event_payload stored as JSONB candidate
- audit_reasons as text array or JSONB candidate

## Optional Table Design Draft: source_submission_duplicates
Candidate DDL intent fields:
- id
- normalized_source_url
- source_family
- locality_tuple
- item_intent_key
- duplicate_count
- first_submitted_at
- latest_submitted_at

Candidate constraints and notes:
- optional unique composite based on normalized_source_url, source_family, locality_tuple, item_intent_key
- duplicate_count defaults to 1 with safe increment strategy

## Optional Table Design Draft: source_family_registry
Candidate DDL intent fields:
- id
- source_family
- official_domains
- source_strategy
- expected_readability_class
- requires_store_selector
- requires_api_discovery
- blocked_patterns
- accepted_patterns

Candidate constraints and notes:
- source_family unique candidate
- official_domains as text array or JSONB candidate

## Status And Check-Constraint Strategy
Recommended cautious first approach:
- use text columns with check constraints or contract-aligned allowed values
- avoid hard-to-change native enums until statuses stabilize

Key allowed value groups should align with contract families:
- submission_status
- triage_decision
- moderation_status
- moderation_decision
- queue_status
- queue_decision
- reviewer_workflow_status
- reviewer_decision
- audit_event_type
- audit_event_status

## RLS Policy Map
Future RLS policy groups:
- submitter insert own submission
- submitter read own submission
- reviewer read pending and reviewable submissions
- senior reviewer and admin read escalated submissions
- reviewer insert review record
- admin and system insert audit event
- block public review and audit writes
- block submitter edits to review, audit, and status fields

## Audit Append-Only Enforcement Model
Future model options:
- RLS-only restrictions for write controls
- trigger-based update and delete block for audit table hardening
- narrow service-role exceptions only
- admin override writes a new audit event only
- no mutation of existing audit events after creation

## Duplicate Key And Normalized URL Design
Candidate duplicate key formula:
- normalized_source_url + source_family + city/state/store_id + item_intent_key

Normalization design notes:
- lowercase host
- strip tracking query params
- normalize trailing slashes
- preserve meaningful path
- avoid over-normalizing retailer state and store selector paths

## Index Plan
Candidate indexes:
- normalized_source_url
- source_domain
- source_family
- queue_status
- moderation_status
- submitted_by_user_id
- created_at
- submitted_at
- duplicate_key
- city/state/store_id composite
- item_intent_key

## Rollout Gates
Required gates before any future migration:
- docs reviewed
- role model accepted
- RLS policy reviewed
- audit append-only decision accepted
- duplicate key formula accepted
- rollback plan accepted
- no runtime write path enabled

## Rollback Plan
Rollback planning:
- safe rollback is feasible before production use
- audit tables become sensitive after real data exists
- destructive rollback should be avoided after public or production use
- feature flags and runtime paths remain disabled before writes

## Verification Plan
Future verification steps:
- local migration dry run
- table existence checks
- RLS policy checks
- insert and select permission checks
- blocked update and delete checks for audit events
- no public output behavior changes
- app build and contract test suite validation

## Relationship To Existing Documents And Contracts
This migration design draft aligns with:
- docs/source-submission-acceptance-criteria.md
- docs/verified-source-submissions-schema-plan.md
- docs/reviewer-admin-role-model-plan.md
- docs/verified-source-submissions-migration-phases-plan.md
- user-submitted source contract
- source moderation contract
- verified source queue contract
- reviewer workflow and status contract
- reviewer audit trail contract
- public output gate contract
- live-network preflight safety contract

## Migration Readiness Acceptance Criteria
This section freezes migration-readiness acceptance criteria for verified source submissions planning.

### Table Name Criteria
Frozen table names unless explicitly marked unresolved in this document:
- source_submissions
- source_submission_reviews
- source_submission_audit_events
- optional source_submission_duplicates
- optional source_family_registry

### Required And Optional Table Criteria
Required by migration phase:
- Phase 1 required table: source_submissions
- Phase 2 required review table: source_submission_reviews
- Phase 3 required audit table: source_submission_audit_events

Optional until explicitly frozen:
- source_submission_duplicates remains optional until duplicate algorithm is frozen
- source_family_registry remains optional until ownership model is frozen

### Status And Check-Value Criteria
Migration readiness requires:
- contract-derived allowed values are listed for each status/decision field
- status storage strategy is frozen as check constraints or text plus contract validation
- no native enum is used unless explicitly accepted in a later step
- no new status field is introduced without contract coverage

### RLS Acceptance Criteria
Future migration authoring requires policy decisions for:
- submitter can insert own submission
- submitter can read own submission
- submitter cannot edit review, audit, or status fields
- reviewer can read pending and reviewable submissions
- senior reviewer and admin can read escalated submissions
- service-role boundaries are documented and auditable
- public cannot write review, audit, or status fields

### Duplicate Key Acceptance Criteria
Candidate formula frozen for readiness planning:
- normalized_source_url + source_family + city + state + store_id + item_intent_key

Unresolved items that must be answered before migration authoring:
- null handling rules across all duplicate key components
- store_id absence fallback behavior
- item_intent_key absence fallback behavior
- case normalization behavior before key construction
- query stripping policy and parameter allow-list

### URL Canonicalization Acceptance Criteria
Required canonicalization rules:
- lowercase host
- preserve meaningful path
- remove known tracking parameters
- normalize trailing slash behavior
- preserve retailer-required query parameters when meaningful
- do not over-normalize store selector URLs

### Audit Append-Only Acceptance Criteria
Required audit criteria:
- audit events cannot be updated or deleted by normal users
- override actions create new audit events
- service-role exceptions require explicit documentation
- append-only enforcement mechanism must be chosen before migration
- event payload includes actor, role, previous status, next status, reasons, and timestamp

### Public-Output Safety Criteria
Safety assertions frozen for migration readiness:
- accepted source submission is not a public deal
- queued source is not a public deal
- reviewed or approved source is not a public deal
- only the downstream public output gate can approve app-visible output later
- GPS, radius, and locality verification rules remain required

### Migration Readiness Gates
Migration-readiness requires:
- schema plan exists
- reviewer and admin role model exists
- migration phases plan exists
- migration design draft exists
- acceptance criteria are frozen in this section
- open questions are resolved or explicitly deferred
- validation command suite passes
- runtime writes remain disabled

## SQL Authoring Blocker Resolution
This section resolves or explicitly defers the remaining SQL-authoring blockers for future verified source submissions planning. It is documentation only and does not authorize SQL, migration files, or schema changes.

### Check-Constraint Value Lists
Frozen for first-migration planning scope:
- submission_status: submitted, triage_completed, moderation_completed, queued_for_review, reviewer_resolved, closed
- triage_decision: queue_for_future_readability_probe, reject_submission, hold_for_manual_confirmation, hold_for_store_context, hold_for_location_context, hold_for_source_family_mapping, hold_for_trust_review, unknown_triage_decision
- moderation_status: moderation_pending, moderation_allowed, moderation_held, moderation_rejected, moderation_escalated, moderation_unknown
- moderation_decision: allow_queue_admission, hold_for_manual_review, reject_submission, escalate_reviewer_attention, hold_duplicate_review, unknown_moderation_decision
- queue_status: queued_for_future_diagnostics, held_for_manual_review, held_for_duplicate_review, escalated_for_reviewer_attention, removed_from_queue, unknown_queue_state
- queue_decision: enqueue_future_diagnostics, hold_manual_review, hold_duplicate_review, escalate_reviewer_attention, reject_queue_entry, no_queue_action
- manual_confirmation_status: manual_confirmation_pending, manual_confirmation_required, manual_confirmation_verified, manual_confirmation_failed, manual_confirmation_skipped, manual_confirmation_unknown
- source_url_classification: official_source, official_store_page, official_weekly_ad, official_local_store_page, official_source_family_url, unsupported_domain, private_or_account_url, synthetic_fixture_url, malformed_or_missing_url, spam_or_abuse_risk, unknown_source_url_classification
- reviewer_workflow_status: review_approved_for_future_diagnostics, review_rejected, review_returned_for_more_context, reviewer_escalation_pending, review_not_required, unknown_review_state
- reviewer_decision: approve_for_future_diagnostics, reject_source_submission, hold_for_more_context, escalate_to_reviewer, resolve_duplicate, trust_review_required, manual_review_required, no_review_action_required, unknown_review_decision
- audit_event_type: source_submission_created, source_submission_triaged, source_submission_moderated, source_submission_queued, source_review_approved, source_review_rejected, source_review_escalated, source_review_returned_for_context, source_duplicate_resolved, source_trust_review_resolved, source_manual_review_resolved, source_review_no_action, source_review_unknown_event
- audit_event_status: audit_ready_later_but_not_persisted, audit_missing_required_fields, audit_blocked_invalid_reviewer_action, audit_blocked_transition_not_allowed, audit_no_action_required, audit_unknown_state

Deferred until a later planning pass because they depend on the final SQL shape or post-migration runtime behavior:
- no additional status families are introduced without contract coverage
- no native enum adoption is planned for first migration
- audit payload shape may still be narrowed once the first migration candidate is fixed

### RLS Policy Decision Boundaries
Frozen policy boundaries for first-migration planning:
- submitter insert own submission
- submitter read own submission
- submitter cannot update review, audit, or status fields
- reviewer read pending and reviewable submissions
- senior reviewer and admin read escalated submissions
- reviewer and admin review actions are role-scoped
- public users cannot write review, audit, or status fields
- service role access is limited, explicit, and auditable

No SQL text is frozen in this document. Exact policy expressions remain a later authoring task after the decision boundaries above are accepted.

### Duplicate Key Null-Handling
Frozen duplicate-key behavior for planning:
- missing store_id: defer strict duplicate enforcement until store identity is available or a documented sentinel is approved
- missing item_intent_key: defer strict duplicate enforcement unless the record is explicitly marked as non-item-scoped
- missing city/state: treat as unresolved locality context and keep duplicate tracking optional rather than coercing a false locality value
- source_family unknown: treat as unresolved family mapping and hold duplicate tracking until family mapping is defined
- normalized URL missing or malformed: reject from canonical duplicate tracking and route to triage or manual review
- sentinel values such as unknown_store or unknown_intent are deferred until a later planning pass proves they do not weaken uniqueness guarantees

### URL Canonicalization Edge Cases
Frozen canonicalization rules:
- lowercase host
- normalized scheme to the canonical HTTPS form when a source is URL-normalized for identity
- trailing slash normalization must be consistent within a source family
- strip known tracking parameters
- preserve meaningful retailer or store-selector query parameters when they are required to reach the canonical source surface
- fragments are removed for identity purposes
- percent encoding is normalized conservatively without changing meaning
- item or location slugs remain intact unless the source-family contract says they are purely decorative
- avoid over-normalizing retailer, store-selector, weekly-ad, or location pages

### Source-Family Registry Ownership
Frozen planning posture:
- source_family_registry is deferred from Phase 1 unless a later planning pass proves it is required for intake safety
- registry ownership is code-owned first for the initial migration planning scope
- table-owned registry is deferred until source-family governance, edit permissions, and review workflow are frozen
- hybrid strategy is not selected for Phase 1
- later edits, if the table is ever introduced, must be limited to reviewer/admin or documented system-role paths with audit coverage

### Audit Append-Only Enforcement
Frozen planning posture:
- append-only enforcement is required
- RLS-only enforcement is insufficient by itself for final audit hardening
- trigger-based update/delete blocking is preferred for audit-table hardening
- RLS remains part of the control model for who may insert audit events
- admin override must create a new audit event only
- no existing audit event may be mutated after creation

### Service-Role Exception Policy
Frozen system-role boundaries:
- allowed system transitions are narrowly limited to scripted queue, triage, or audit transitions that are already contract-authored
- prohibited system transitions include public output bypass, source-fetch bypass, and unaudited status mutation
- every system transition requires an audit event or equivalent immutable record
- service role cannot bypass the public-output gate
- service role cannot bypass fetch guards or live-probe restrictions

### Retention Policy
Initial retention posture:
- submissions are retained unless a later policy defines explicit archival or anonymization behavior
- review records are retained with their linked submission history
- audit events are retained with higher protection than regular submission records
- reviewer notes remain role-gated and are not publicly readable
- deletion or anonymization may only be considered after audit obligations, legal constraints, and rollback policy are frozen
- after audit data exists, destructive deletion is not the default behavior

### Migration Verification Runbook
Future no-SQL runbook expectations:
- local migration dry run
- table existence checks
- column existence checks
- check-constraint checks
- RLS enabled/disabled checks
- policy existence checks
- insert/select permission checks
- blocked update/delete checks
- audit append-only checks
- app build/tests
- protected file diffs
- runtime flags remain false

### Rollback And Destructive-Change Policy
Frozen rollback posture:
- safe rollback is acceptable before production use
- destructive rollback is prohibited after real data exists unless separately approved
- audit events require extra protection before any later rollback discussion
- feature flags and runtime writes must remain disabled during early migrations
- a rollback plan must be reviewed before SQL authoring

### Readiness Decision Update
Updated decision status: ready_for_docs_only_sql_sketch

Interpretation:
- the blocker list is now explicit enough to support a docs-only SQL sketch
- actual SQL authoring, migration-file creation, and schema changes are still prohibited in this step
- unresolved items remain deferred rather than silently absorbed into migration code

## Open Questions
- Exact RLS SQL policy text and role binding source of truth.
- Exact final audit event payload field-level schema for the first migration.
