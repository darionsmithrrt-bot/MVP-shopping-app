# ShelfProof Verified Source Submissions Migration Phases Plan

## Purpose And Scope
This document defines a planning-only migration sequencing blueprint for future verified source submissions storage.

This document does not authorize:
- migration file creation
- Supabase schema changes
- database writes
- deployments
- public output enablement
- live fetching
- external API calls
- AI calls
- Supabase production operations

Deal Intent remains closed after Step 102A and is out of scope.

## Migration Safety Statement
Explicit safety constraints for this step:
- no migration file is created in this step
- no database change is authorized
- no RLS policy is created yet
- no production data is touched
- every future migration must be reviewed separately

## Migration Phase Overview
Planned future phases:
- Phase 0: final planning and acceptance criteria lock
- Phase 1: source submissions core table
- Phase 2: review and queue tables
- Phase 3: audit events table
- Phase 4: duplicate tracking
- Phase 5: source family registry
- Phase 6: RLS policy activation
- Phase 7: read-only admin and reviewer verification
- Phase 8: limited UI and runtime integration later

## Core Table Rollout Order
Recommended creation order:
1. source_submissions
2. source_submission_reviews
3. source_submission_audit_events
4. optional source_submission_duplicates
5. optional source_family_registry

## Enum And Status Storage Strategy
Future status storage options:
- native Postgres enums
- text columns with check constraints
- text columns validated by application contracts first

Recommended cautious first approach:
- start with text columns using contract-aligned allowed values and check constraints where stable
- avoid hard-to-change native enums until status values stabilize across queue, reviewer, and audit workflows
- reserve enum promotion to a later migration phase once acceptance criteria are locked

## RLS Policy Planning
Future RLS policy groups:
- submitter policies
- trusted submitter policies
- source reviewer policies
- senior reviewer policies
- admin policies
- system service-role policies

Planned policy behavior:
- submitters can view their own submissions
- submitters cannot edit review and audit fields
- reviewers can view pending and reviewable submissions in policy scope
- senior reviewers and admins can view escalated submissions
- audit events should not be publicly writable
- service-role access must be narrowly defined and auditable

## Audit Append-Only Plan
Future immutability principles:
- audit events are append-only
- update and delete operations blocked for normal users
- admin overrides create new audit events rather than editing existing events
- service-role exceptions minimized and strictly auditable
- audit payload preserves actor, role, previous state, next state, reasons, and timestamp

## Duplicate Key And Normalized URL Plan
Future planning targets:
- normalized_source_url
- normalized_source_domain
- source_family
- locality_tuple
- item_intent_key

Candidate duplicate key formula:
- duplicate_key = hash(normalized_source_url + source_family + locality_tuple + item_intent_key)

Normalization policy candidates:
- strip irrelevant query strings
- canonicalize scheme and host casing
- normalize path and percent-encoding
- normalize trailing slash behavior
- preserve identifying path segments needed for unique source identity

## Locality And Store Context Planning
Future context handling should account for:
- city
- state
- store_name
- store_id
- merchant_name
- latitude
- longitude
- radius_miles

Planning behavior:
- partial locality context allowed at submission intake with explicit hold states
- complete store context required before reviewer-approved downstream use where policy demands
- locality tuple should remain consistent with duplicate detection and queue eligibility rules

## Trust And Role Snapshot Planning
Future record snapshots may include:
- submitter trust level snapshot
- reviewer role snapshot
- reviewer confidence
- trust review outcome
- moderation status
- source family confidence

Snapshot planning principles:
- preserve decision-time context for auditability
- avoid mutable lookups changing historical decision interpretation

## Migration Rollout Order
Future safe rollout pattern:
- create tables with runtime writes disabled
- add RLS as disabled or highly restrictive first, per reviewed policy decision
- add reviewed policy set in a dedicated phase
- add read-only verification scripts before writes
- add UI integrations only after policy verification
- enable runtime writes only after separate approval

## Rollback Considerations
Future rollback guidance:
- newly created unused tables can be dropped in early non-production phases
- audit data rollback is sensitive and should avoid destructive history loss
- once production data exists, prefer forward-fix migrations over destructive rollback
- keep runtime write paths disabled behind explicit approval gates until rollout is verified

## Backfill Planning
Initial expectation:
- likely no backfill needed at first rollout

Potential future backfill sources:
- existing user-submitted deals
- verified source links maintained in docs
- manually reviewed source inventories

Safety note:
- no backfill is authorized in this step

## Relationship To Existing Documents And Contracts
This migration planning document is intended to align with:
- docs/verified-source-submissions-schema-plan.md
- docs/reviewer-admin-role-model-plan.md
- docs/source-submission-acceptance-criteria.md
- user-submitted verified source contract
- source moderation and abuse-control contract
- verified source queue contract
- reviewer workflow and status contract
- reviewer audit trail contract
- manual source URL confirmation contract
- app-identified public output gate contract
- live-network preflight safety contract

## Open Questions Before Migration
- What are the final table names and naming conventions?
- Should statuses use enums or check constraints in initial migration phases?
- What is the final reviewer role source of truth?
- Should source family registry be table-backed first or code-backed first?
- What is the exact duplicate key format and hashing/canonicalization method?
- What is the final audit event retention policy?
- Should RLS be enabled immediately or staged after verification?
- Should append-only enforcement use triggers, RLS, or both?
- Should migrations be split per table or grouped by functional phase?
