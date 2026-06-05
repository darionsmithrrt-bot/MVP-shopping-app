# Verified Source Submissions Final Pre-Apply Evidence Log Template

## Purpose And Scope
This is a reusable docs-only evidence log template for a future controlled apply window for:
- supabase/migrations/20260605120000_create_source_submissions.sql
- supabase/migrations/20260605123000_create_source_submission_reviews.sql

Use this template to record required pre-apply, apply, post-apply, and rollback evidence.

## Explicit Non-Authorization
This template does not authorize, schedule, or execute:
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

This template is evidence capture only. It does not grant apply authorization.

## Controlled Window Metadata
- Change ticket ID:
- Change owner:
- Migration operator:
- Rollback approver:
- Post-apply validator:
- Apply date/time window (UTC):
- Environment/project target:
- Evidence recorder:
- Evidence log start timestamp (UTC):

## Exact Queued Migration Order (Fixed)
Record only this order:

1. source_submissions first
   - supabase/migrations/20260605120000_create_source_submissions.sql
2. source_submission_reviews second
   - supabase/migrations/20260605123000_create_source_submission_reviews.sql

No unrelated migration files are allowed in this controlled window.

## Pre-Apply Evidence Record

### A. Backup And Restore Readiness
- Backup/snapshot identifier:
- Backup completion timestamp (UTC):
- Retention coverage confirmation:
- Restore-readiness confirmation:
- Restore drill reference:
- Verified by (name/role/time):

### B. Codebase And Protected-File State
- Git status clean confirmation:
- Protected-file diff check: src/App.jsx clean (yes/no):
- Protected-file diff check: supabase/functions/discover-local-deals/index.ts clean (yes/no):
- Runtime flags false confirmation in discover-local-deals index.ts (yes/no):
- No additional migration files confirmation (yes/no):

### C. Validation Command Outputs
Record command, pass/fail, timestamp, and output reference for each item.

1. npm.cmd run build
   - status:
   - timestamp (UTC):
   - output reference:
2. npm.cmd run test:shelfproof-reviewer-audit-trail-contract
   - status:
   - timestamp (UTC):
   - output reference:
3. npm.cmd run test:shelfproof-reviewer-workflow-status-contract
   - status:
   - timestamp (UTC):
   - output reference:
4. npm.cmd run test:shelfproof-live-network-preflight-safety
   - status:
   - timestamp (UTC):
   - output reference:
5. npm.cmd run test:deal-intent-locked-enablement-guard
   - status:
   - timestamp (UTC):
   - output reference:
6. npm.cmd run test:deal-intent-live-path-simulation
   - status:
   - timestamp (UTC):
   - output reference:
7. npm.cmd run test:deal-intent-contract-suite
   - status:
   - timestamp (UTC):
   - output reference:

### D. Final Pre-Apply Go/No-Go Decision
- Go/no-go decision:
- Decision timestamp (UTC):
- Decision approvers:
- Conditions checked complete (yes/no):
- Notes:

### E. Stop-Condition Review (Pre-Apply)
Confirm no active stop condition before apply.

- Migration set mismatch:
- Dirty git status:
- Validation failure or staleness:
- Missing backup/snapshot evidence:
- Missing restore-readiness evidence:
- Protected-file drift detected:
- Runtime flag drift detected:
- Unauthorized runtime enablement bundled:
- Rollback authority unclear:
- Review outcome (clear/blocked):
- Reviewer and timestamp (UTC):

## Apply Execution Evidence Record
Use this section only in a separately authorized future apply window.

- Apply started timestamp (UTC):
- Operator:
- Command transcript reference:
- Migration 1 executed (source_submissions) timestamp/result:
- Migration 2 executed (source_submission_reviews) timestamp/result:
- Apply ended timestamp (UTC):
- Deviations from planned order (none/details):

## Post-Apply Evidence Record

### A. Object And Constraint Checks
- public.source_submissions exists:
- public.source_submission_reviews exists:
- source_submissions expected status constraints verified:
- source_submission_reviews workflow status constraint verified:
- source_submission_reviews decision constraint verified:
- insert-validation function verified:
- append-only mutation block function verified:
- trigger set verified (insert validate, update block, delete block):
- RLS enabled and conservative posture verified:

### B. Cross-Migration Safety Checks
- Deferred tables not created unintentionally:
  - source_submission_audit_events:
  - source_submission_duplicates:
  - source_family_registry:
- Runtime flags remain false:
- src/App.jsx unchanged:
- supabase/functions/discover-local-deals/index.ts unchanged:
- Runtime writes still disabled:
- Source fetching still disabled:
- AI parsing still disabled:
- Public output still disabled:
- Deal Intent behavior unchanged and disabled:

### C. Post-Apply Validator Sign-Off
- Post-apply validator:
- Validation timestamp (UTC):
- Post-apply status (pass/fail):
- Notes:

## Rollback Evidence Record (If Needed)
Complete only if rollback was invoked.

- Rollback invoked (yes/no):
- Rollback decision timestamp (UTC):
- Rollback approver:
- Rollback operator:
- Rollback reason:
- Rollback procedure reference:
- Rollback command transcript reference:
- Post-rollback validation results:
- Runtime-disabled reconfirmation after rollback:
- Rollback close timestamp (UTC):

## Closure Record
- Evidence log completion timestamp (UTC):
- Final status (closed/blocked/escalated):
- Final evidence bundle location:
- Change owner final acknowledgment:
- Post-apply validator final acknowledgment:

Without complete evidence, the controlled apply record is not considered closed.