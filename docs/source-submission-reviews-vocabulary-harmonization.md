# Source Submission Reviews—Vocabulary Harmonization Note

**Status**: Docs-only planning  
**Phase**: Pre-SQL-authoring vocabulary alignment  
**Created**: 2026-06-04  
**Scope**: Reconcile draft planning terminology with frozen migration-design-draft canonical vocabulary  
**Authorization Boundaries**: None. This is a planning-only reference document. No migration, schema changes, runtime code, or public output changes are authorized.

---

## Executive Summary

This document resolves vocabulary misalignments between:
- [docs/source-submission-reviews-planning-note.md](docs/source-submission-reviews-planning-note.md) (draft status/decision families)
- [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md) (frozen canonical families)
- [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md) (role-based action permissions)

**Decision**: Adopt frozen migration-design-draft vocabulary as canonical. All future SQL authoring must use these names. Planning-note terminology is **superseded** by this harmonization.

---

## Canonical Vocabulary (Frozen, Migration-Design-Draft Source)

### Source: `reviewer_workflow_status` Check Constraint

Canonical workflow lifecycle states (frozen in migration-design-draft.md line 354):
```
review_approved_for_future_diagnostics
review_rejected
review_returned_for_more_context
reviewer_escalation_pending
review_not_required
unknown_review_state
```

**Semantic Role**: Represents the current outcome/state of the review workflow for a given submission. Not the sequence of review events, but the latest resolved state.

### Source: `reviewer_decision` Check Constraint

Canonical decision types (frozen in migration-design-draft.md line 355):
```
approve_for_future_diagnostics
reject_source_submission
hold_for_more_context
escalate_to_reviewer
resolve_duplicate
trust_review_required
manual_review_required
no_review_action_required
unknown_review_decision
```

**Semantic Role**: Represents the decision action taken by a reviewer at a point in time. Decisions are append-only events; workflow_status is the derived current state.

---

## Vocabulary Mapping: Planning-Note Draft → Canonical

### Review Status Mapping

**Planning-Note Draft** (lines 42-49 of source-submission-reviews-planning-note.md):
```
review_pending
review_in_progress
review_escalated
review_resolved
review_overridden
review_unknown
```

**Mapping to Canonical `reviewer_workflow_status`**:

| Planning-Note Draft | Canonical `reviewer_workflow_status` | Rationale |
|---|---|---|
| `review_pending` | `reviewer_escalation_pending` OR initial state (no field value yet) | "Pending" can mean waiting for escalation or waiting for initial assignment. Recommend: treat as precondition (no workflow_status value) until first decision is recorded. |
| `review_in_progress` | Not a terminal workflow state in canonical model | Canonical model captures outcomes, not intermediate "in progress" state. Recommend: omit from schema; track in separate `review_started_at` timestamp if assignment tracking needed. |
| `review_escalated` | `reviewer_escalation_pending` | Direct semantic match for escalation state. |
| `review_resolved` | `review_approved_for_future_diagnostics` OR `review_rejected` OR `review_returned_for_more_context` | "Resolved" is ambiguous—could mean approved, rejected, or held. Canonical model requires explicit decision type. |
| `review_overridden` | No direct mapping; deferred to audit event | Override is an admin action that creates a new decision event, not a terminal workflow state. Recommend: track override intent via decision reason_code or separate admin audit event. |
| `review_unknown` | `unknown_review_state` | Direct match. |

**Decision**: Remove `review_pending`, `review_in_progress`, and `review_overridden` from schema. Replace with:
- `reviewer_workflow_status`: terminal outcome states only (frozen canonical list)
- `review_started_at` timestamp: optional, for assignment/routing tracking
- Audit events: for override and intermediate state tracking

### Review Decision Mapping

**Planning-Note Draft** (lines 51-61 of source-submission-reviews-planning-note.md):
```
approve_for_future_diagnostics
reject_source_submission
return_for_more_context
escalate_to_senior_reviewer
escalate_to_admin
resolve_duplicate
require_trust_review
require_manual_review
no_review_action_required
unknown_review_decision
```

**Mapping to Canonical `reviewer_decision`**:

| Planning-Note Draft | Canonical `reviewer_decision` | Rationale | Notes |
|---|---|---|---|
| `approve_for_future_diagnostics` | `approve_for_future_diagnostics` | Exact match. | ✓ No change |
| `reject_source_submission` | `reject_source_submission` | Exact match. | ✓ No change |
| `return_for_more_context` | `hold_for_more_context` | Semantic equivalence: "return for more context" = "hold pending more context". Canonical uses "hold" prefix for clarity. | Update planning-note to canonical. |
| `escalate_to_senior_reviewer` | `escalate_to_reviewer` | Canonical consolidates "escalate to senior" and "escalate to admin" into single decision. Role-based RLS policy gates who can handle escalation. | Combine both into canonical; separate by `reviewer_role` in audit event. |
| `escalate_to_admin` | `escalate_to_reviewer` | See above. | Combine; track target role in metadata. |
| `resolve_duplicate` | `resolve_duplicate` | Exact match. | ✓ No change |
| `require_trust_review` | `trust_review_required` | Naming normalization: "require_*" → "*_required". Canonical uses suffix pattern consistently. | Update planning-note. |
| `require_manual_review` | `manual_review_required` | Naming normalization: "require_*" → "*_required". | Update planning-note. |
| `no_review_action_required` | `no_review_action_required` | Exact match. | ✓ No change |
| `unknown_review_decision` | `unknown_review_decision` | Exact match. | ✓ No change |

**Decision**: Adopt canonical names for all SQL authoring. Update source-submission-reviews-planning-note.md to reference canonical names only.

---

## Submission Status → Review Preconditions

### Submission Lifecycle State Boundaries

**Source**: [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md#L344-L346) frozen `submission_status`:
```
submitted
triage_completed
moderation_completed
queued_for_review
reviewer_resolved
closed
```

### Review Insertion Preconditions

**Planned Rule**: A `source_submission_reviews` row may be inserted only when:

| Condition | Requirement | Rationale |
|---|---|---|
| `submission_status` value | Must be one of: `queued_for_review`, `reviewer_resolved`, `closed` | Reviews should not exist for submissions still in triage/moderation. A submission must have been queued by prior workflow before review begins. |
| Submission exists | FK constraint enforces `source_submission_id` references existing row | Referential integrity. |
| Reviewer eligibility | Governed by RLS policy `reviewer_role` mapping | Must be an authenticated user with source_reviewer, senior_reviewer, or admin role. |
| First review entry | No prior `source_submission_reviews` rows exist OR first review is allowed to coexist with in-progress moderation | **Decision needed**: Can multiple reviewers start reviews in parallel? Recommend: allow multiple reviewers, rely on append-only decision history for audit trail. |

**Deferred**: Exact FK and transition constraints until SQL authoring phase.

---

## Confidence and Quality Requirements

### Canonical Confidence Coverage

**Source**: [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md#L242-L246) line 242:

Confidence (0.0–1.0 quality metric or risk score) is required for:
- `approve_for_future_diagnostics`
- `reject_source_submission`
- `trust_review_required`
- `manual_review_required`

**Schema Implication**: `reviewer_confidence NUMERIC(3,2) NOT NULL CHECK (reviewer_confidence >= 0.0 AND reviewer_confidence <= 1.0)` for these four decision types only. Other decision types: `reviewer_confidence` may be NULL.

### Reviewer Notes Coverage

**Source**: [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md#L229-L232) and planning-note line 63:

Reviewer notes (reason text) required for:
- `reject_source_submission`
- `hold_for_more_context`
- `escalate_to_reviewer` (include target role and urgency hint)
- All admin override events

**Schema Implication**: `reviewer_reason_text TEXT CHECK (decision_type IN (...) OR reviewer_reason_text IS NOT NULL)` — notes are mandatory for specific decision types, optional for others.

### Decision Quality Normalization

**Harmonized Rule Set**:

| Decision Type | Confidence Required | Notes Required | Role Attribution Required |
|---|---|---|---|
| `approve_for_future_diagnostics` | ✓ Yes | Optional | ✓ Yes (reviewer_role) |
| `reject_source_submission` | ✓ Yes | ✓ Yes | ✓ Yes |
| `hold_for_more_context` | Optional | ✓ Yes | ✓ Yes |
| `escalate_to_reviewer` | Optional | ✓ Yes (include target scope) | ✓ Yes |
| `resolve_duplicate` | Optional | Optional | ✓ Yes |
| `trust_review_required` | ✓ Yes | Optional | ✓ Yes |
| `manual_review_required` | ✓ Yes | Optional | ✓ Yes |
| `no_review_action_required` | Optional | Optional | ✓ Yes |
| `unknown_review_decision` | Optional | Optional | ✓ Yes |

---

## Review Completion vs. Public-Output Gating

### Canonical Requirement

**Established Fact**: Review completion is **necessary but not sufficient** for public-facing output.

**Source**: [docs/source-submission-reviews-planning-note.md](docs/source-submission-reviews-planning-note.md#L81) lines 81–86 and [docs/verified-source-submissions-freshness-staleness-contract.md](docs/verified-source-submissions-freshness-staleness-contract.md#L137-L145) lines 137–145.

### Minimum Review Preconditions

Before any submission can support later public output (deferred implementation), all of:

1. ✓ At least one valid review decision exists from allowed reviewer/admin role
2. ✓ No unresolved escalation remains open (`reviewer_escalation_pending` state requires resolution)
3. ✓ No active rejection blocks submission (`review_rejected` decision is final unless overridden)
4. ✓ Duplicate/trust/manual-review dependencies resolved by decision or policy gate
5. ✓ Submission freshness/staleness compatible with output gating policy
6. ✓ Canonical URL identity and family mapping stable

**Additionally required** (separate public-output gate, not review-only):

- Freshness state is not `Stale`, `Expired`, or `Unknown` (per freshness contract)
- Source family classification is complete (FK to source_family_registry)
- Upstream moderation/triage completeness confirmed
- Public-output gate policy audit trail is clean

---

## Escalation and Override Behavior

### Escalation Decision Consolidation

**Planning-Note Draft**: Separate decision types `escalate_to_senior_reviewer` and `escalate_to_admin`

**Canonical**: Single decision type `escalate_to_reviewer` with role-based RLS policy enforcement

**Implementation Pattern**:

```
Decision: escalate_to_reviewer
Metadata: escalation_target_role = 'senior_reviewer' OR 'admin'
          escalation_urgency = 'routine' OR 'urgent'
          escalation_reason_text = required
RLS Policy: reviewer_role = 'source_reviewer' may insert escalation
            senior_reviewer and admin may insert escalation for higher escalation levels
            admin may review all escalations
```

**Deferred**: Exact RLS policy expressions until SQL authoring phase.

### Override Behavior

**Canonical**: Admin override is not a distinct `reviewer_workflow_status` value, but rather:
- A new append-only decision event with metadata `is_override = true`
- Generates separate audit event with mandatory reason fields
- Updates `reviewer_workflow_status` to reflect new decision outcome

**Rationale**: Append-only decision history + audit trail captures full override intent without creating intermediate states.

**Deferred**: Override authorization check policy until SQL authoring phase.

---

## Deferred Decisions (Not Resolved in This Harmonization Note)

1. **Schema Shape**: Exact column list, order, and constraints for `source_submission_reviews` table
   - Deferred to SQL authoring phase
   - Expected columns: id, source_submission_id, reviewer_user_id, reviewer_role, reviewer_workflow_status, reviewer_decision, reviewer_confidence, reviewer_reason_text, review_started_at, created_at, updated_at, and others per planning-note structure

2. **Parallel Reviewer Handling**: Can multiple reviewers hold independent review rows for the same submission in parallel?
   - Recommend: Yes, with append-only decision history for audit trail
   - Exact policy deferred to SQL authoring

3. **RLS Policy Expressions**: Exact WHERE clauses for select/insert/update policies
   - Deferred to SQL authoring phase
   - Boundaries frozen in migration-design-draft.md RLS section

4. **UI/UX Integration**: How reviews table maps to application workflow
   - Deferred to separate UI/UX planning note

5. **Audit Event Schema**: Exact shape and storage of review-related audit events
   - Deferred to source_submission_audit_events planning (deferred table)

6. **Timestamp Semantics**: `review_started_at` vs `created_at` distinction and whether tracking assignment time is necessary
   - Recommend: Single `created_at` for now; `review_started_at` optional in future
   - Deferred to SQL authoring phase

---

## Non-Authorization Statement

**Explicit**: This document authorizes no migration, schema changes, runtime code modifications, public output changes, or Deal Intent behavior changes.

This is a docs-only planning reference. All implementation decisions are **advisory** pending:
- Formal SQL authoring spec document (separate CI+1 phase)
- SQL authoring spec peer review
- Readiness gate audit
- SQL migration authoring and testing

---

## Appendix: Mapping Summary Reference

### Quick Lookup Table

| Planning-Note Draft Vocabulary | Canonical Vocabulary | Status | Action |
|---|---|---|---|
| review_pending | (omit—no terminal state) | Superseded | Remove from schema; use timestamp instead |
| review_in_progress | (omit—no terminal state) | Superseded | Remove from schema; use timestamp instead |
| review_escalated | reviewer_escalation_pending | Mapped | Use canonical name |
| review_resolved | review_approved_for_future_diagnostics / review_rejected / review_returned_for_more_context | Ambiguous—mapped by context | Use explicit decision type |
| review_overridden | (omit—audit event instead) | Superseded | Remove from workflow_status; track via audit trail |
| review_unknown | unknown_review_state | Mapped | Use canonical name |
| approve_for_future_diagnostics | approve_for_future_diagnostics | Match | ✓ No change |
| reject_source_submission | reject_source_submission | Match | ✓ No change |
| return_for_more_context | hold_for_more_context | Mapped | Rename in planning docs |
| escalate_to_senior_reviewer | escalate_to_reviewer | Consolidated | Use canonical; track target role in metadata |
| escalate_to_admin | escalate_to_reviewer | Consolidated | Use canonical; track target role in metadata |
| resolve_duplicate | resolve_duplicate | Match | ✓ No change |
| require_trust_review | trust_review_required | Renamed | Update naming pattern |
| require_manual_review | manual_review_required | Renamed | Update naming pattern |
| no_review_action_required | no_review_action_required | Match | ✓ No change |
| unknown_review_decision | unknown_review_decision | Match | ✓ No change |

---

## Next Steps

1. **Peer Review**: This harmonization note should be reviewed by domain stakeholders (source registry owner, reviewer workflow planner, SQL authoring lead).
2. **SQL Authoring Spec**: Once this harmonization is accepted, the next phase is a formal SQL authoring spec document that includes exact check constraints, column definitions, RLS policies, and indexes.
3. **Readiness Gate**: The SQL spec must pass the readiness gate audit before migration authoring begins.
4. **Migration Authoring**: Only after readiness gate approval should a migration file be drafted.

---

**Document Status**: Ready for peer review. Awaiting acceptance before proceeding to SQL authoring spec phase.
