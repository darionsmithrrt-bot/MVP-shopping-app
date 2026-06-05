# ShelfProof Verified Source Submissions Schema Plan

## Purpose And Scope
This document defines a planning-only schema direction for future verified source submission storage.

This document does not authorize any of the following:
- Database migrations
- Supabase schema changes
- Deployments
- Runtime database writes
- Source fetching or live probes
- Public deal-card output
- Supabase production changes

Deal Intent remains out of scope and closed after Step 102A.

## Proposed Future Tables
Primary candidate tables:
- source_submissions
- source_submission_reviews
- source_submission_audit_events

Optional candidate tables:
- source_submission_duplicates
- source_family_registry

## source_submissions Candidate Fields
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
- risk_score or risk_level
- trust_level_snapshot
- duplicate_key
- created_at
- updated_at

## source_submission_reviews Candidate Fields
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

## source_submission_audit_events Candidate Fields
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

## Optional source_submission_duplicates Table
Suggested tracking fields:
- id
- normalized_source_url
- source_family
- locality_tuple
- item_intent_key
- duplicate_count
- first_submitted_at
- latest_submitted_at

## Optional source_family_registry Table
Suggested tracking fields:
- id
- source_family
- official_domains
- source_strategy
- expected_readability_class
- requires_store_selector
- requires_api_discovery
- blocked_patterns
- accepted_patterns
- created_at
- updated_at

## Status Enums And Allowed Values
Contract-derived planning values (initial candidates):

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

### reviewer_workflow_status
- review_approved_for_future_diagnostics
- review_rejected
- review_returned_for_more_context
- reviewer_escalation_pending
- review_not_required
- unknown_review_state

### reviewer_decision
- approve_for_future_diagnostics
- reject_source_submission
- hold_for_more_context
- escalate_to_reviewer
- resolve_duplicate
- trust_review_required
- manual_review_required
- no_review_action_required
- unknown_review_decision

### audit_event_type
- source_review_approved
- source_review_rejected
- source_review_escalated
- source_review_returned_for_context
- source_duplicate_resolved
- source_trust_review_resolved
- source_manual_review_resolved
- source_review_no_action
- source_review_unknown_event

### audit_event_status
- audit_ready_later_but_not_persisted
- audit_missing_required_fields
- audit_blocked_invalid_reviewer_action
- audit_blocked_transition_not_allowed
- audit_no_action_required
- audit_unknown_state

## Lifecycle Planning
Intended future lifecycle:
1. submission
2. triage
3. moderation
4. queue planning
5. reviewer workflow
6. audit event
7. future diagnostics eligibility

Diagnostics eligibility is not public output and must not imply user-facing deal publication.

## RLS And Security Planning
Future RLS planning goals:
- submitting users can insert submissions and view their own submissions
- reviewers/admins can view and review pending submissions
- source_submission_audit_events should be append-only
- public users must not write review or audit statuses
- sensitive reviewer notes should never be publicly readable
- reviewer and admin role checks should be explicit and auditable

## Index And Uniqueness Planning
Potential indexes and constraints:
- normalized_source_url index
- source_domain index
- source_family index
- submission_status index
- moderation_status index
- queue_status index
- reviewer_workflow_status index
- submitted_by_user_id index
- submitted_at and created_at indexes
- duplicate_key index
- locality tuple composite index (city, state, store_id)
- item_intent_key index
- optional uniqueness candidate on normalized_source_url + source_family + locality tuple + item_intent_key

## Migration Safety
Explicit safety constraints for this step:
- No migration is created in this step
- No production schema change is authorized
- Future migration must be reviewed in a separate step
- No RLS policy is created yet

## Relationship To Existing Contracts
This schema plan is intended to align with:
- user-submitted verified source contract
- manual source URL confirmation contract
- source moderation and abuse-control contract
- verified source queue contract
- reviewer workflow/status contract
- reviewer audit trail contract
- source readability/registry/API discovery contracts
- app-identified public output gate contract

## Open Questions
- What is the exact reviewer role model and role hierarchy?
- Where does trust_level_snapshot originate and how often is it refreshed?
- What is the canonical duplicate_key format?
- Should source_family_registry be table-backed first or code-backed first?
- Should source_submission_audit_events.event_payload be JSONB?
- What retention policy applies to submissions, reviews, and audit events?
- What admin/reviewer UI actions are required in v1 vs later?
- Which fields require immutable write-once behavior after moderation/review?
