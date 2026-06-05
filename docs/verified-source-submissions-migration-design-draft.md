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

## Open Questions
- Final check-constraint value list by table and field.
- Duplicate key null handling, including missing store_id and missing item_intent_key behavior.
- source_family_registry ownership model and first-migration inclusion decision.
- Exact RLS SQL policy text and role binding source of truth.
- Audit append-only enforcement mechanism choice: RLS-only, trigger-based, or both.
- Service-role exception policy, scope, and audit evidence requirements.
- Retention policy for submissions, reviews, and audit events.
