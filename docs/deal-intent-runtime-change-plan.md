# Deal Intent Runtime Change Plan

## 1. Purpose
This document is planning-only.

This plan does not authorize implementation.

Deal Intent remains disabled.

This plan does not change runtime behavior, deployment state, Supabase, APIs, cache behavior, or app payload behavior.

## 2. Current locked baseline
Current safety posture:
- Deal Intent remains disabled.
- Locked enablement guard is active via scripts/test-deal-intent-locked-enablement-guard.mjs.
- Readiness report exists at docs/deal-intent-enablement-readiness-report.md.
- Runtime files remain protected:
  - src/App.jsx
  - supabase/functions/discover-local-deals/index.ts
- No deployment, DB migration, external API/AI call, cache change, or app payload change is authorized by this plan.

## 3. Future runtime touchpoint inventory
This section inventories potential future touchpoints without authorizing edits.

### 3.1 App consumer flow touchpoint
- File or artifact name: src/App.jsx
- Current status: Protected and unchanged.
- Future purpose: Scoped consumer-facing integration boundary only if runtime-adjacent behavior is approved.
- Required approval before modification: Explicit human approval to edit src/App.jsx in a named step.
- Expected rollback boundary: Revert only the scoped App.jsx runtime-adjacent commit(s).

### 3.2 Edge function planner touchpoint
- File or artifact name: supabase/functions/discover-local-deals/index.ts
- Current status: Protected and unchanged; guard remains disabled.
- Future purpose: Optional disabled/no-op runtime-adjacent helper import or planner wiring only if approved.
- Required approval before modification: Explicit human approval to edit supabase/functions/discover-local-deals/index.ts in a named step.
- Expected rollback boundary: Revert only the scoped index.ts runtime-adjacent commit(s).

### 3.3 Deal Intent catalog/read model touchpoint
- File or artifact name: supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs and related catalog artifacts.
- Current status: Contract-side planning artifacts only; no runtime enablement.
- Future purpose: Dry-run contract shaping and planner compatibility checks, still disabled by default.
- Required approval before modification: Explicit human approval before any runtime-adjacent catalog wiring.
- Expected rollback boundary: Revert catalog/planner contract touchpoint commits as a separate boundary.

### 3.4 Dry-run comparison artifact touchpoint
- File or artifact name: scripts/test-deal-intent-dry-run-comparison-artifact.mjs and fixture-comparison outputs.
- Current status: Validation-only, read-only harness behavior.
- Future purpose: Verify schema/safety parity and no user-facing runtime activation during proposed changes.
- Required approval before modification: Explicit approval in a named validation step.
- Expected rollback boundary: Revert dry-run artifact/harness changes independently from runtime files.

### 3.5 Validation and rollback touchpoints
- File or artifact name: guard, live-path simulation, contract suite, and rollback notes.
- Current status: Baseline validations pass; rollback expectations documented.
- Future purpose: Enforce pre/post gates and provide immediate recovery path for any unsafe drift.
- Required approval before modification: Explicit human approval for any gate or rollback policy changes.
- Expected rollback boundary: Revert validation/rollback documentation or harness changes separately from runtime code.

## 4. Proposed future implementation sequence
Future approval-gated sequence only:
- Step 95: human review/approval gate.
- Step 96: prepare runtime diff plan.
- Step 97: implement smallest disabled/no-op runtime-adjacent change only if approved.
- Step 98: run full validation suite.
- Step 99: review diff and rollback plan.
- Step 100+: consider enablement only after separate explicit authorization.

This document does not authorize any of those steps.

## 5. Required pre-change gates
All gates below are required before any runtime change:
- Clean git working tree.
- Explicit approval to touch src/App.jsx.
- Explicit approval to touch supabase/functions/discover-local-deals/index.ts.
- Explicit approval before any Supabase deploy or DB migration.
- Explicit approval before any Vercel deploy.
- Passing locked enablement guard.
- Passing live-path simulation.
- Passing contract suite.
- Passing build.
- Protected runtime diff proof before and after each step.
- Rollback plan documented before runtime edits.

## 6. Validation command checklist
```powershell
git status --porcelain=v1 -uall
npm.cmd run test:deal-intent-locked-enablement-guard
npm.cmd run test:deal-intent-live-path-simulation
npm.cmd run test:deal-intent-contract-suite
npm.cmd run build
git diff --exit-code -- src/App.jsx
git diff --exit-code -- supabase/functions/discover-local-deals/index.ts
git diff --cached --name-only
```

## 7. Risk controls
- Accidental runtime enablement: Keep guard locked false and require explicit approval before runtime edits.
- False-positive true-flag scans: Use tightened assignment/object-literal patterns and allow comparison expressions.
- Package script path regression: Require scripts-based path for test:deal-intent-locked-enablement-guard.
- Root-vs-docs path confusion: Enforce docs path existence and root path absence for readiness/plan artifacts.
- Accidental Supabase deploy: Treat all Supabase deploy/migration actions as blocked unless separately approved.
- Accidental Vercel deploy: Treat any Vercel deployment action as blocked unless separately approved.
- Accidental DB migration: Block DB push/apply until explicit named approval step.
- External API/AI calls: Prohibit external API/AI calls during planning and guard steps.
- Cache/app-payload behavior drift: Require live-path/contract checks and protected diff proof before and after each step.

## 8. Explicit non-actions
- This plan does not authorize implementation.
- Deal Intent remains disabled.
- This plan does not change runtime behavior.
- This plan does not deploy.
- This plan does not modify database schema.
- This plan does not call external APIs or AI.
- This plan does not change cache behavior.
- This plan does not change app payload behavior.
- This plan does not authorize edits to App.jsx.
- This plan does not authorize edits to index.ts.

## 9. Exit criteria for Step 94
- docs/deal-intent-runtime-change-plan.md exists.
- Only that docs file changed.
- App.jsx has no diff.
- index.ts has no diff.
- package.json has no diff.
- scripts have no diff.
- validations pass.
- build passes.
- nothing is staged.
- no commit is made until reviewed.
