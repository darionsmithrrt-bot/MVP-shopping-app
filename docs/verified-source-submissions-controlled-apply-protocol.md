# Verified Source Submissions Controlled Apply Protocol

## Purpose And Scope
This document defines a docs-only controlled apply protocol for two queued verified-source migrations:
- supabase/migrations/20260605120000_create_source_submissions.sql
- supabase/migrations/20260605123000_create_source_submission_reviews.sql

This protocol is preparation guidance only for a future controlled apply window.

## Explicit Non-Authorization
This document does not authorize or perform:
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

## Future Apply Window Preconditions
All of the following must be true before opening a future apply window.

### A. Change-Control Preconditions
- Change request is opened and approved for a controlled migration window.
- Window has named owner, named operator, and named rollback approver.
- Exact migration versions are frozen to:
  - 20260605120000_create_source_submissions.sql
  - 20260605123000_create_source_submission_reviews.sql
- No extra migration files are included in the apply set.
- Runtime scope freeze is confirmed for:
  - src/App.jsx
  - supabase/functions/discover-local-deals/index.ts

### B. Codebase Cleanliness Preconditions
- Working tree is clean before apply activity starts.
- Both migration files are committed and unchanged relative to approved commits.
- Runtime flags remain hard false in discover-local-deals index.ts.

### C. Required Validation Commands (Must Pass Before Any Future Apply)
Run all commands below and require pass results:

1. npm.cmd run build
2. npm.cmd run test:shelfproof-reviewer-audit-trail-contract
3. npm.cmd run test:shelfproof-reviewer-workflow-status-contract
4. npm.cmd run test:shelfproof-live-network-preflight-safety
5. npm.cmd run test:deal-intent-locked-enablement-guard
6. npm.cmd run test:deal-intent-live-path-simulation
7. npm.cmd run test:deal-intent-contract-suite

If any command fails, stop and do not proceed to apply.

## Backup And Snapshot Expectations (Before Future Apply)
Before executing any migration in the future window, operators must capture and record:
- database snapshot or point-in-time recovery checkpoint identifier
- backup completion timestamp in UTC
- environment identifier and project reference
- operator identity who verified backup success
- restore drill confirmation reference (existing or same-day validated path)

Minimum backup evidence to record in the future change ticket:
- backup job ID or snapshot ID
- retention period covering rollback decision horizon
- explicit confirmation that restore permissions are available to on-call operators

If backup evidence is missing or stale, stop and do not proceed.

## Exact Future Migration Order
Apply order is fixed and must not be changed:

1. source_submissions first
   - supabase/migrations/20260605120000_create_source_submissions.sql
2. source_submission_reviews second
   - supabase/migrations/20260605123000_create_source_submission_reviews.sql

No interleaving with unrelated migrations.

## Immediate Post-Apply Checks (Future Window)
After each migration apply in the future window, run immediate checks.

### After source_submissions apply
- Table public.source_submissions exists.
- Expected check constraints exist for submission, triage, moderation, queue, manual confirmation, and source URL classification status families.
- RLS is enabled on source_submissions.
- Existing read/insert ownership intent remains intact.

### After source_submission_reviews apply
- Table public.source_submission_reviews exists.
- Canonical reviewer_workflow_status values are constrained.
- Canonical reviewer_decision values are constrained.
- Insert validation function exists and enforces linked source_submissions submission_status in:
  - queued_for_review
  - reviewer_resolved
  - closed
- Append-only mutation block function exists.
- Insert, update-block, and delete-block triggers exist.
- RLS is enabled with conservative default-deny posture (no permissive reviewer policies introduced in this step).

### Cross-Migration Safety Checks
- No deferred tables were created unintentionally:
  - source_submission_audit_events
  - source_submission_duplicates
  - source_family_registry
- Runtime flags remain false in discover-local-deals index.ts.
- App.jsx remains unchanged.
- No source fetching, AI parsing, or public output behavior was enabled.

## Rollback And Emergency Stop Rules
Stop immediately and enter emergency hold if any of the following occurs:
- migration order deviation
- unexpected table/object creation
- missing expected constraints, functions, or triggers
- permission drift that weakens default-deny posture
- runtime flag drift away from false
- failed validation command in pre-apply or post-apply checks
- incomplete backup/snapshot evidence

Rollback authority and actions in a future window:
- rollback decision must be made by the named rollback approver and change owner
- execute only pre-approved rollback path for the environment
- preserve logs, command transcript, and object-diff evidence
- keep runtime features disabled during rollback and after rollback completion

If rollback path is uncertain, do not continue forward.

## Mandatory Disabled State After Future Apply
Even after successful migration apply, all of the following remain disabled until a separate approved step:
- runtime writes for this feature path
- source fetching enablement
- AI parsing enablement
- public output enablement
- Deal Intent behavior changes

Successful schema apply is not authorization to enable runtime behavior.

## Required Future Apply Authorization
A future apply step requires explicit approval records from:
- change owner for verified-source migration sequence
- database operator responsible for apply execution
- security/reliability reviewer for rollback and backup sufficiency
- product/contract owner confirming runtime remains disabled post-apply

Authorization must be explicit, written, and attached to the change ticket before execution.

## Completion Record Template For Future Window
At future window close, record:
- apply start and end timestamps (UTC)
- exact migration files applied, in order
- pre-apply validation command results
- backup/snapshot identifiers
- post-apply object checks and outcomes
- runtime-disabled confirmation
- rollback decision: not needed or invoked

Without a complete completion record, the apply is not considered closed.