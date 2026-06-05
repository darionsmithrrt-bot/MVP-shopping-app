# ShelfProof Verified Source Submissions Migration Authoring Readiness Gate

## Purpose And Scope
This is a docs-only planning note for the future migration authoring gate for verified source submissions.

It defines the minimum checklist that must be satisfied before any actual migration authoring may begin. It also records the frozen planning inputs, first-table eligibility, deferred decisions, validation commands, rollback constraints, and explicit non-authorization boundaries.

This document does not authorize migration creation, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, live network calls, or external API calls.

## Future Authoring Decision Rule
Future migration authoring may begin only if every required item in the checklist below is satisfied.

If any required item is unmet, the result is no-go for migration authoring.

## Required Checklist Before Migration Authoring
### Planning Inputs That Must Be Frozen
- [ ] [docs/verified-source-submissions-schema-plan.md](docs/verified-source-submissions-schema-plan.md) exists and remains frozen for scope
- [ ] [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md) exists and remains frozen for role boundaries
- [ ] [docs/verified-source-submissions-migration-phases-plan.md](docs/verified-source-submissions-migration-phases-plan.md) exists and remains frozen for phase ordering
- [ ] [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md) exists and remains frozen for SQL-authoring boundaries
- [ ] [docs/verified-source-submissions-migration-readiness-review.md](docs/verified-source-submissions-migration-readiness-review.md) exists and remains frozen for go/no-go posture
- [ ] [docs/verified-source-submissions-phase-1-sql-sketch.md](docs/verified-source-submissions-phase-1-sql-sketch.md) exists and remains frozen as a non-executable sketch
- [ ] [docs/source-submission-acceptance-criteria.md](docs/source-submission-acceptance-criteria.md) exists and remains frozen for intake criteria
- [ ] [docs/source-family-registry-planning-note.md](docs/source-family-registry-planning-note.md) exists and remains frozen for registry ownership posture
- [ ] [docs/verified-source-submissions-freshness-staleness-contract.md](docs/verified-source-submissions-freshness-staleness-contract.md) exists and remains frozen for freshness semantics

### Contract And Boundary Conditions
- [ ] table names are frozen for first migration planning
- [ ] allowed status and decision values are frozen for first migration planning
- [ ] RLS policy boundaries are documented
- [ ] audit append-only boundaries are documented
- [ ] duplicate and canonical URL boundaries are documented
- [ ] freshness and staleness boundaries are documented
- [ ] public-output safety gate remains non-bypassable
- [ ] Deal Intent remains closed and untouched
- [ ] runtime write paths remain disabled
- [ ] service-role exceptions remain explicitly scoped and auditable

### Safety And Validation Conditions
- [ ] no migration files exist yet for the target step
- [ ] no Supabase schema changes have been made
- [ ] no runtime code has been touched
- [ ] no protected runtime file has changed
- [ ] runtime flags remain false
- [ ] build passes
- [ ] contract and guard test suite passes
- [ ] protected file diff checks are clean

## Frozen Planning Documents
The following documents are frozen inputs for future authoring and should be treated as read-only planning references unless a later step explicitly updates them:
- [docs/verified-source-submissions-schema-plan.md](docs/verified-source-submissions-schema-plan.md)
- [docs/reviewer-admin-role-model-plan.md](docs/reviewer-admin-role-model-plan.md)
- [docs/verified-source-submissions-migration-phases-plan.md](docs/verified-source-submissions-migration-phases-plan.md)
- [docs/verified-source-submissions-migration-design-draft.md](docs/verified-source-submissions-migration-design-draft.md)
- [docs/verified-source-submissions-migration-readiness-review.md](docs/verified-source-submissions-migration-readiness-review.md)
- [docs/verified-source-submissions-phase-1-sql-sketch.md](docs/verified-source-submissions-phase-1-sql-sketch.md)
- [docs/source-submission-acceptance-criteria.md](docs/source-submission-acceptance-criteria.md)
- [docs/source-family-registry-planning-note.md](docs/source-family-registry-planning-note.md)
- [docs/verified-source-submissions-freshness-staleness-contract.md](docs/verified-source-submissions-freshness-staleness-contract.md)

## First Migration Authoring Eligibility
Eligible for first migration authoring:
- `source_submissions`

Not eligible for first migration authoring unless a later planning step explicitly re-authorizes them:
- `source_submission_reviews`
- `source_submission_audit_events`
- `source_submission_duplicates`
- `source_family_registry`

Eligibility rule:
- the first migration should author only the minimum intake table needed for the frozen first-phase plan
- review, audit, duplicate, and registry tables remain deferred until their own readiness criteria are separately satisfied

## Deferred Decisions
Still deferred:
- exact executable SQL text
- final migration file naming
- final migration ordering beyond the frozen phase plan
- exact column defaults and constraint syntax
- exact RLS expression text
- exact trigger or policy implementation details
- whether any later phase becomes co-authored with the first migration
- whether any future review/audit/duplicate/registry table should be combined into a later migration batch

## Validation Commands
### Before Future Migration Authoring
The following read-only validation should pass before any future authoring begins:
- `npm.cmd run build`
- `npm.cmd run test:shelfproof-reviewer-audit-trail-contract`
- `npm.cmd run test:shelfproof-reviewer-workflow-status-contract`
- `npm.cmd run test:shelfproof-live-network-preflight-safety`
- `npm.cmd run test:deal-intent-locked-enablement-guard`
- `npm.cmd run test:deal-intent-live-path-simulation`
- `npm.cmd run test:deal-intent-contract-suite`
- protected file diff checks for [src/App.jsx](src/App.jsx) and [supabase/functions/discover-local-deals/index.ts](supabase/functions/discover-local-deals/index.ts)
- migration directory diff check to confirm no unintended migration files already exist
- runtime flag checks confirming the relevant feature flags remain false

### After Future Migration Authoring
The future post-authoring validation sequence should include:
- local migration dry run
- table existence checks
- column existence checks
- constraint existence checks
- RLS enabled or disabled checks as planned
- policy existence checks
- blocked write, update, and delete checks where applicable
- app build and contract test suite validation
- protected file diff checks
- runtime flag checks remain false unless a later approval explicitly changes them
- no public-output behavior change checks

## Protected-File And Runtime-Flag Sentinels
The following sentinels must remain clean during authoring readiness checks:
- [src/App.jsx](src/App.jsx) diff must be empty
- [supabase/functions/discover-local-deals/index.ts](supabase/functions/discover-local-deals/index.ts) diff must be empty
- migration files outside the intended target must remain unchanged
- runtime flags in the deal-discovery function must remain false
- Deal Intent artifacts must remain unchanged

If any sentinel fails, migration authoring is a no-go until the failure is understood and resolved in a separate read-only step.

## Rollback And Destructive-Change Constraints
Rollback posture for future migration authoring:
- safe rollback is allowed only before production use
- destructive rollback is not the default after real data exists
- audit data requires extra protection once it exists
- feature flags and runtime paths must remain disabled during early authoring and verification
- any rollback plan must be reviewed before executable SQL is accepted

Destructive-change constraints:
- no destructive change should be included in a first-authoring pass unless a later docs step explicitly approves it
- audit and review histories should be treated as higher-sensitivity data than intake rows
- public-output safety remains the final blocker even if the migration itself is syntactically valid

## Yes / No Criteria For Future Migration Authoring
### Yes
Future migration authoring is allowed only when all of the following are true:
- all frozen planning documents listed above are present and unchanged in intent
- the checklist above is fully satisfied
- the target scope is limited to the eligible first table
- runtime flags remain false
- protected-file and migration-directory sentinels are clean
- validation commands pass
- no unresolved blocker is being silently absorbed into SQL

### No
Future migration authoring is not allowed when any of the following are true:
- any required planning document is missing or no longer frozen
- the request includes migrations, schema changes, or runtime writes in this docs-only step
- the target scope includes deferred tables without a later planning authorization
- runtime flags are enabled
- protected files changed unexpectedly
- build or contract validation fails
- rollback/destructive-change constraints are unresolved

## Explicit Non-Authorization
This document does not authorize migration creation, SQL authoring, Supabase schema changes, runtime writes, source fetching, AI parsing, public deal output, Deal Intent changes, or any live network or external API call.