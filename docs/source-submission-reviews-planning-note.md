# ShelfProof Source Submission Reviews Planning Note

## Purpose And Scope
This is a docs-only planning note for the future `source_submission_reviews` table.

It defines the intended review ownership model, review-state semantics, relationship boundaries to other planning artifacts, and deferred implementation decisions.

This document does not authorize migration creation, SQL execution, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or live network calls.

## Planned Purpose Of `source_submission_reviews`
Planned purpose for the future reviews table:
- record reviewer and admin review actions for individual source submissions
- capture decision context and reviewer confidence in an auditable form
- separate intake state (`source_submissions`) from governance state (`source_submission_reviews`)
- support moderation, escalation, and override planning without enabling public output

The reviews table is governance metadata, not a public-output table.

## Relationship To `source_submissions`
Planned linkage model:
- each review row is tied to exactly one source submission identifier
- one submission may have multiple review rows over time
- review history should preserve decision lineage across escalation and override actions
- current submission state should be derived by policy from the latest valid review sequence, not from destructive overwrites

Planning-level relationship rule:
- `source_submissions` remains intake identity and routing context
- `source_submission_reviews` remains reviewer/admin decision history and resolution context

## Reviewer And Admin Ownership Boundaries
Planned ownership boundaries:
- submitters and trusted_submitters may not create or mutate reviewer/admin review rows
- source_reviewer may create review actions within allowed policy scope
- senior_reviewer may resolve escalated and contested review paths within allowed policy scope
- admin may perform policy-level override actions only with additive decision records and required reason metadata
- system_service_role may assist with narrowly scoped workflow transitions only if later policy explicitly authorizes that behavior and audit coverage exists

Planned non-ownership boundaries:
- no public role may write review decisions
- no role may bypass the public-output gate by writing review records alone

## Draft Review Statuses And Decisions
Planning-only draft status family for review workflow:
- `review_pending`
- `review_in_progress`
- `review_escalated`
- `review_resolved`
- `review_overridden`
- `review_unknown`

Planning-only draft review decision family:
- `approve_for_future_diagnostics`
- `reject_source_submission`
- `return_for_more_context`
- `escalate_to_senior_reviewer`
- `escalate_to_admin`
- `resolve_duplicate`
- `require_trust_review`
- `require_manual_review`
- `no_review_action_required`
- `unknown_review_decision`

Planning-only draft decision quality requirements:
- rejection requires reason
- escalation requires reason
- override requires explicit reason and role attribution
- confidence metadata is required for approval, rejection, and override families

## Append-Only vs Mutable Posture
Planned posture: mixed with append-only decision history.

Planning intent:
- review decision events should be append-only in principle
- correction and override should add new rows rather than mutate prior decision rows
- narrowly scoped mutable fields (if any) should be limited to non-decision operational metadata and remain policy-gated

Default planning assumption:
- decision semantics are append-only
- derived "current review state" should come from ordered review history

## Review Requirement Before Any Public-Facing Output
Planned gating rule:
- no submission may support public-facing deal output unless review requirements are satisfied and the downstream public-output gate separately passes.

Minimum planned review preconditions before a submission can ever support later public output:
- at least one valid review decision exists from an allowed reviewer/admin role
- no unresolved escalation remains open
- no active rejection or hold state blocks the submission
- duplicate, trust, and manual-review dependencies are resolved at policy level or explicitly deferred by approved reviewer/admin decision
- submission freshness/staleness posture remains compatible with output gating policy
- canonical URL identity and family mapping are stable enough for downstream eligibility logic

A review approval alone does not authorize public output.

## Relationship Boundaries To Other Domains
### Freshness And Staleness
Planned relationship:
- review rows may reference freshness context used at decision time
- stale or unknown freshness may force hold/escalation decisions
- freshness remains a separate contract and should not be replaced by review status

### Canonical URL Identity
Planned relationship:
- reviews should evaluate normalized and canonical URL identity when available
- canonical drift may trigger re-review or escalation
- review rows should preserve identity context used for the decision

### Duplicate Handling
Planned relationship:
- duplicate resolution decisions may be recorded in reviews
- unresolved duplicate conflicts should block final resolution states
- strict duplicate enforcement remains deferred until duplicate policy and table design are frozen

### Source-Family Registry
Planned relationship:
- reviews may depend on source-family classification confidence
- unresolved family mapping may force hold/escalation decisions
- source-family registry migration remains deferred

### Audit Events
Planned relationship:
- review actions should map to future audit event generation
- audit table design remains deferred
- append-only review decisions should align with append-only audit principles

## Proposed Future Fields (Non-Executable Sketch)
Planning-only field sketch for future `source_submission_reviews`:
- id
- source_submission_id
- reviewer_user_id
- reviewer_role
- review_status
- review_decision
- review_reason_code
- review_reason_text
- reviewer_notes
- reviewer_confidence
- escalation_target_role
- previous_review_status
- next_review_status
- decision_context_snapshot
- freshness_context_snapshot
- canonical_identity_snapshot
- duplicate_context_snapshot
- source_family_context_snapshot
- created_at
- updated_at

Planning-only sketch:

```text
source_submission_reviews (planning sketch only)
- one review row per reviewer/admin decision event
- linked to source_submission_id
- records reviewer role, decision, reason, and confidence
- supports escalation and override through additive rows
- stores decision-time context snapshots for policy traceability
```

## Explicit Deferrals
The following items are explicitly deferred:
- migration creation for `source_submission_reviews`
- executable SQL and constraint authoring
- reviewer UI and workflow interface implementation
- `source_submission_audit_events` table migration
- `source_submission_duplicates` table migration
- `source_family_registry` migration
- runtime writes and runtime review mutation paths
- public output enablement or output gating changes

## Deferred Decisions
Still deferred:
- exact executable status/decision check-value lists
- exact RLS policy expressions for reviewer/admin access
- exact confidence scale and validation rules
- exact escalation transition matrix and lock rules
- exact mixed-mutable metadata fields (if any)
- exact retention policy for superseded review rows
- exact linkage contract to future audit event payload structure
- exact schema split between decision fields and context snapshots

## Relationship To Existing Planning Artifacts
This note is intended to remain aligned with:
- [docs/verified-source-submissions-schema-plan.md](docs/verified-source-submissions-schema-plan.md)
- [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md)
- [docs/verified-source-submissions-migration-phases-plan.md](docs/verified-source-submissions-migration-phases-plan.md)
- [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md)
- [docs/verified-source-submissions-freshness-staleness-contract.md](docs/verified-source-submissions-freshness-staleness-contract.md)
- [docs/source-family-registry-planning-note.md](docs/source-family-registry-planning-note.md)
- source moderation and abuse-control contract
- verified source queue contract
- public output gate contract

## Explicit Non-Authorization
This document does not authorize migration creation, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or deployment actions. It is planning-only documentation.
