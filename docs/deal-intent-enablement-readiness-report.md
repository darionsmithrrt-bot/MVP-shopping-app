# Deal Intent Enablement Readiness Report

## 1. Purpose
This report is planning-only.

Deal Intent runtime remains disabled.

This report does not authorize Deal Intent enablement.

This report does not authorize enablement. Deal Intent remains disabled. This report does not change runtime behavior, does not deploy, does not modify database schema, does not call external APIs or AI, does not change cache behavior, and does not change app payload behavior.

## 2. Current locked baseline
Current safety posture:
- Deal Intent runtime remains disabled.
- Locked enablement guard exists in scripts/test-deal-intent-locked-enablement-guard.mjs.
- Package script test:deal-intent-locked-enablement-guard must point to node scripts/test-deal-intent-locked-enablement-guard.mjs.
- Root guard/doc copies must not exist.
- src/App.jsx and supabase/functions/discover-local-deals/index.ts remain protected until explicit human authorization.

## 3. Non-negotiable prerequisites before enablement
The following prerequisites are mandatory before enablement can even be considered:
- Clean git working tree.
- Explicit human approval to touch runtime files.
- Explicit human approval to touch Supabase function code.
- Passing locked-enablement guard.
- Passing live-path simulation.
- Passing contract suite.
- Passing build.
- Protected runtime diff proof before and after each step.
- No deploy until separately approved.
- No DB migration until separately approved.
- No external API or AI calls during guard/planning steps.
- No cache/app-payload behavior changes during planning steps.

## 4. Runtime authorization gate
Any future change to either protected runtime file below requires a separate named step, explicit human approval, a scoped diff plan, and a rollback plan:
- src/App.jsx
- supabase/functions/discover-local-deals/index.ts

No runtime-touching edits are authorized by this report.

## 5. Supabase/deployment gate
Any future Supabase deploy, Vercel deploy, migration, Edge Function deploy, or cache behavior change requires a separate named step and explicit human approval.

No deployment or migration action is authorized by this report.

## 6. Validation gate checklist
All commands below must pass before enablement is considered:

```powershell
git status --porcelain=v1 -uall
npm.cmd run test:deal-intent-locked-enablement-guard
npm.cmd run test:deal-intent-live-path-simulation
npm.cmd run test:deal-intent-contract-suite
npm.cmd run build
git diff --exit-code -- src/App.jsx
git diff --exit-code -- supabase/functions/discover-local-deals/index.ts
```

## 7. Enablement sequence outline
High-level future sequence only:
- Step 92: readiness report
- Step 93: read-only dry-run readiness audit
- Step 94: draft runtime change plan
- Step 95: review/approval gate
- Step 96+: only after approval, consider runtime-adjacent implementation

These future steps are not authorized by this report.

## 8. Explicit non-actions
This report does not:
- Enable Deal Intent.
- Change runtime behavior.
- Change App.jsx.
- Change index.ts.
- Deploy anything.
- Modify database schema.
- Call external APIs or AI.
- Change cache behavior.
- Change app payload behavior.

## 9. Exit criteria for this report
Exit criteria:
- Report exists at docs/deal-intent-enablement-readiness-report.md.
- Only this docs file changes.
- Protected runtime files have no diffs.
- Existing Deal Intent validations still pass.
- Build still passes.
- Working tree contains only the unstaged report file before review.
