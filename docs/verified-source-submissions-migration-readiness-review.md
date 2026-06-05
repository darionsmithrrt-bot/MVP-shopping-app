# ShelfProof Verified Source Submissions Migration Readiness Review

## Purpose And Scope
This is a no-SQL readiness review for future migration authoring.

This review does not authorize:
- SQL creation
- migration file creation
- Supabase schema changes
- deployments
- runtime writes
- public output enablement
- live source fetching
- API calls
- AI calls

Deal Intent remains closed after Step 102A and out of scope.

## Readiness Decision
Decision status: conditionally_ready_for_sql_authoring

Interpretation:
- Planning artifacts are sufficiently aligned to prepare a first migration authoring plan.
- SQL authoring should not start until listed blockers are resolved or explicitly deferred with signed acceptance.

## Go / No-Go Checklist
- [x] schema plan exists
- [x] reviewer/admin role model exists
- [x] migration phases plan exists
- [x] migration design draft exists
- [x] acceptance criteria frozen
- [x] table names frozen
- [x] required/optional table boundary defined
- [x] status/check strategy defined
- [x] RLS acceptance criteria documented
- [x] audit append-only criteria documented
- [x] duplicate key candidate defined
- [x] URL canonicalization criteria documented
- [x] no public-output authorization
- [x] no runtime writes enabled
- [x] no migration file created yet

## Blockers Before SQL Authoring
- Exact check-constraint value list per field and table is not finalized.
- Exact RLS SQL policy text is not finalized.
- Duplicate key null-handling is not finalized.
- Source-family registry ownership and first-migration inclusion decision is unresolved.
- URL canonicalization edge cases and query allow-list are not finalized.
- Audit append-only enforcement mechanism choice is unresolved (RLS-only, triggers, or both).
- Service-role exception policy and scope are unresolved.
- Retention policy is unresolved.
- Migration verification command plan is not yet frozen as a final runbook artifact.
- Rollback and destructive-change policy boundaries are not fully frozen.

## Deferrable Items
Deferrable beyond first migration if explicitly documented and accepted:
- source freshness and staleness lifecycle policy
- UI-facing source submission flow planning
- controlled future live-probe checklist updates
- advanced source-family registry automation

## First Migration Candidate Scope (No SQL)
Likely first migration scope later:
- create source_submissions
- defer source_submission_reviews, source_submission_audit_events, source_submission_duplicates, and source_family_registry unless blockers are resolved
- include minimum status and decision fields needed for submission intake and guarded triage metadata
- include created_at and updated_at timestamps
- include normalized_source_url, source_domain, and source_family fields
- include locality and store context fields (city, state, store_name, store_id, merchant_name, radius_miles)
- use an RLS disabled-first or restrictive-first strategy based on final RLS decision record

## Out Of Scope For First Migration
- public deal output
- runtime writes and runtime enablement changes
- live fetches and probes
- API discovery execution
- AI parsing
- queue and reviewer UI
- source freshness automation
- live source verification

## RLS Readiness
Current state: partially ready for first migration planning, not ready for SQL authoring.

Missing RLS decisions:
- precise policy statements per table and action
- final role binding source of truth for reviewer/admin/service-role checks
- service-role exception constraints and audit obligations
- final decision on disabled-first versus restrictive-first activation strategy

## Audit Readiness
Current state: partially ready for first migration planning, not ready for SQL authoring.

Open audit decisions:
- final append-only enforcement mechanism
- whether audit table lands in first migration or is deferred to a later phase
- final actor and event payload minimum schema and immutable constraints

## Duplicate / Canonical URL Readiness
Current state: partially ready for planning, not ready for SQL authoring.

Open duplicate and canonicalization decisions:
- null handling for duplicate key components
- store_id and item_intent_key absence fallback rules
- canonical query parameter strip and preserve allow-list
- edge-case path normalization rules for retailer/store selector URLs

Recommended handling:
- defer duplicate tracking table and strict uniqueness constraints until rules are frozen

## Migration Verification Checklist (Future, No SQL In This Step)
- local migration dry run
- table existence check
- column existence check
- constraint existence check
- RLS enabled/disabled check
- policy existence check
- blocked write/update/delete checks where applicable
- app build and contract test suite
- protected file diff checks
- no public-output behavior change checks

## Go / No-Go Recommendation
Recommendation: author Phase 1 only later after blockers are resolved.

Operational guidance:
- do not author SQL yet in this step
- perform one additional docs-focused blocker resolution pass or docs-only SQL sketch pass before first migration authoring

## Relationship To Current Documents And Contracts
This readiness review is based on and aligned with:
- docs/source-submission-acceptance-criteria.md
- docs/verified-source-submissions-schema-plan.md
- docs/reviewer-admin-role-model-plan.md
- docs/verified-source-submissions-migration-phases-plan.md
- docs/verified-source-submissions-migration-design-draft.md
- user-submitted source contract
- source moderation contract
- verified source queue contract
- reviewer workflow/status contract
- reviewer audit trail contract
- public output gate
- live-network preflight safety

## Final Recommendation
Next step: author a docs-only SQL sketch, with no migration file and no executable SQL, focused on:
- final check-constraint value sets
- final RLS policy text structure
- audit append-only enforcement choice
- duplicate/canonical URL edge-case resolution record

This sequence preserves safety while maximizing readiness for a later, explicitly approved migration authoring step.
