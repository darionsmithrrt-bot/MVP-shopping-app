# Verified Source Submissions Controlled Apply Authorization Packet

## Purpose And Scope
This document is a docs-only authorization packet for the two queued verified-source migrations:
- supabase/migrations/20260605120000_create_source_submissions.sql
- supabase/migrations/20260605123000_create_source_submission_reviews.sql

It defines the future authorization evidence, roles, and stop conditions for a controlled apply window.

## Explicit Non-Authorization
This packet does not authorize, schedule, or perform any of the following:
- migration execution
- Supabase migration commands
- live schema changes
- deployment
- runtime code changes
- runtime flag changes
- source fetching enablement
- AI parsing enablement
- public output enablement
- Deal Intent behavior changes
- external API calls

This packet is preparation guidance only. It is not an approval to apply either migration.

## Exact Queued Migration Set
The only migrations covered by this packet are:
1. supabase/migrations/20260605120000_create_source_submissions.sql
2. supabase/migrations/20260605123000_create_source_submission_reviews.sql

No extra migration files are authorized by this packet.

## Required Future Apply Roles
A future controlled apply window must have the following named roles:

- Change owner: owns the change ticket, scope freeze, and final approval record.
- Migration operator: executes the approved apply steps and captures command evidence.
- Rollback approver: authorizes any rollback decision if a failure or stop condition occurs.
- Post-apply validator: confirms the post-apply checks, object state, and disabled-runtime posture.

The same person may not silently assume multiple roles unless the change ticket explicitly records that assignment.

## Evidence Required Before Any Future Apply
Before any future apply begins, the change ticket must contain all of the following:

- clean git status
- validation results showing the required checks passed
- backup or snapshot identifier
- restore-readiness confirmation
- protected-file diff confirmation for src/App.jsx and supabase/functions/discover-local-deals/index.ts
- runtime flags false confirmation

The future apply window does not open until every item above is recorded and verified.

## Required Validation Results
The future authorization record must cite the latest passing results for:

1. npm.cmd run build
2. npm.cmd run test:shelfproof-reviewer-audit-trail-contract
3. npm.cmd run test:shelfproof-reviewer-workflow-status-contract
4. npm.cmd run test:shelfproof-live-network-preflight-safety
5. npm.cmd run test:deal-intent-locked-enablement-guard
6. npm.cmd run test:deal-intent-live-path-simulation
7. npm.cmd run test:deal-intent-contract-suite

If any required validation is stale or failed, the future apply must not proceed.

## Final Go/No-Go Checklist
A future apply may proceed only when all of the following are true:

- the exact queued migration set is frozen
- the change owner, migration operator, rollback approver, and post-apply validator are named
- git status is clean
- required validation results are current and passing
- backup or snapshot ID is recorded
- restore readiness is confirmed
- protected-file diffs are confirmed clean for src/App.jsx and supabase/functions/discover-local-deals/index.ts
- runtime flags are confirmed false
- no unrelated migration files are in the apply set
- no runtime enablement request is bundled with the schema apply
- no stop condition is active

If any checkbox is not satisfied, the answer is no-go.

## Stop Conditions
Stop immediately and do not apply migrations if any of the following occurs:

- the migration set differs from the exact two queued files listed above
- git status is not clean
- any required validation fails or becomes stale
- backup or snapshot evidence is missing
- restore-readiness confirmation is missing or uncertain
- protected-file diff confirmation is missing
- runtime flags are not all false
- App.jsx or supabase/functions/discover-local-deals/index.ts shows unexpected drift
- a Supabase migration command is attempted without final approval
- any runtime enablement, source fetching, AI parsing, or public output change is bundled into the same request
- rollback authority is unclear

If a stop condition is hit, pause and obtain fresh human review before any further action.

## Confirmed Disabled After Future Apply
Even after a successful future schema apply, the following remain disabled until a separate approved step:

- runtime writes
- source fetching
- AI parsing
- public output
- Deal Intent behavior

Successful schema apply is not authorization to enable runtime behavior.

## Future Authorization Statement
Any future apply authorization must be explicit, written, and attached to the change ticket before execution.

This packet itself does not grant that authorization.

## Completion Record For Future Use
If a future apply is authorized, the completion record should capture:

- apply start and end timestamps in UTC
- exact migration files applied, in order
- backup or snapshot identifier
- restore-readiness confirmation reference
- post-apply validation results
- protected-file diff confirmation
- runtime-disabled confirmation
- rollback decision and outcome

Without a complete completion record, the future apply is not considered closed.