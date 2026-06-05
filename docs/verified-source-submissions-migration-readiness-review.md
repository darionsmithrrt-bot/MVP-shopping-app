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
Decision status: ready_for_docs_only_sql_sketch

Interpretation:
- Planning artifacts are now sufficiently aligned to prepare a docs-only SQL sketch.
- SQL authoring, migration-file creation, and schema changes remain prohibited in this step.
- The remaining blocker decisions are frozen in the migration design draft for later authoring review.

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
All remaining SQL-authoring blockers are resolved or explicitly deferred in:
- docs/verified-source-submissions-migration-design-draft.md under SQL Authoring Blocker Resolution

Residual authoring constraints:
- no SQL text is frozen in this review
- no migration file is created in this step
- exact policy expressions remain a later authoring task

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
Recommendation: proceed to a docs-only Phase 1 SQL sketch, with no migration file and no executable SQL.

Operational guidance:
- do not author executable SQL yet in this step
- keep migration-file creation and schema changes blocked until the docs-only sketch is reviewed
- treat the design-draft blocker-resolution section as the frozen planning input for the sketch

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
Next step: author a docs-only Phase 1 SQL sketch, with no migration file and no executable SQL, focused on the frozen blocker-resolution decisions in:
- docs/verified-source-submissions-migration-design-draft.md

The sketch should remain planning-only and should not become a migration file, a schema change, or an executable SQL artifact.

This sequence preserves safety while maximizing readiness for a later, explicitly approved migration authoring step.
