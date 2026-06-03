# Deal Intent Runtime Diff Plan

## 1. Purpose
This document is a runtime diff plan only.

This document does not authorize implementation.

Deal Intent remains disabled.

No runtime behavior, app payload behavior, cache behavior, Supabase state, deployment state, DB schema, external API usage, or AI call behavior changes occur in this step.

## 2. Authorization boundary
Authorized approval phrase received:

APPROVED STEP 96: Draft runtime diff plan only. No implementation yet.

This approval authorizes drafting this plan only, and does not authorize editing runtime files.

## 3. Current baseline
- Current HEAD commit: 53859ad (docs: add deal intent runtime change plan).
- Step 94 runtime change plan exists at docs/deal-intent-runtime-change-plan.md.
- Step 95 review recommended runtime diff plan only.
- Locked enablement guard remains active via scripts/test-deal-intent-locked-enablement-guard.mjs.
- src/App.jsx and supabase/functions/discover-local-deals/index.ts remain protected.
- Deal Intent remains disabled.

## 4. Proposed future runtime diff inventory
| Proposed future step | File or artifact | Proposed change type | Future purpose | Runtime risk | Required approval phrase before edit | Validation gate | Rollback boundary |
|---|---|---|---|---|---|---|---|
| Step 97 (planning only) | src/App.jsx | Draft patch plan only (no edit) | Define smallest disabled/no-op consumer boundary proposal | High | APPROVED RUNTIME EDIT: You may modify src/App.jsx for [specific purpose] under the reviewed rollback plan. | Full validation checklist in Section 7 | Revert scoped App.jsx commit only |
| Step 97 (planning only) | supabase/functions/discover-local-deals/index.ts | Draft patch plan only (no edit) | Define smallest disabled/no-op planner/helper boundary proposal | High | APPROVED RUNTIME EDIT: You may modify supabase/functions/discover-local-deals/index.ts for [specific purpose] under the reviewed rollback plan. | Full validation checklist in Section 7 | Revert scoped index.ts commit only |
| Step 97+ | supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs and related catalog/read artifacts | Scoped contract/read-model proposal | Keep any catalog shaping dry-run and non-user-facing | Medium-High | APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan. | Guard + live-path + contract suite + build | Revert scoped catalog/read-model commit only |
| Step 97+ | scripts/test-deal-intent-dry-run-comparison-artifact.mjs and dry-run outputs | Validation artifact scope | Prove parity and no live-path activation drift | Medium | APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan. | Contract suite + live-path + build | Revert scoped dry-run artifact commit only |
| Step 97+ | Validation harnesses | Harness update scope | Add targeted checks for future scoped runtime diff | Medium | APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan. | Guard + live-path + contract suite + build | Revert scoped harness commit only |
| Separate named deploy step | Supabase/Vercel/deploy gates | Approval-gated operational boundary | Prevent accidental deploy/migration while planning | High | Explicit separate approval naming Supabase/Vercel action | Full validation checklist + deploy gate checklist | Revert deploy config/ops commit and halt rollout |
| Every future step | Cache/app-payload behavior boundary | Behavioral guardrail | Keep cache and app payload unchanged unless separately approved | High | Explicit approval that names behavior change scope | Live-path + contract suite + protected diffs | Revert only behavior-changing commit(s) |

## 5. Proposed future App.jsx diff plan
Planning only. Do not edit App.jsx.

Smallest possible future touchpoint to review:
- One disabled/no-op integration boundary near the existing consumer flow that would remain inert by default.
- Any proposed boundary must be explicitly guard-locked and non-user-facing by default.

Constraints for that future proposal:
- Must avoid visible UX changes.
- Must avoid app payload changes.
- Must avoid cache changes.
- Must avoid network/API/AI call behavior changes.
- Must avoid route flow changes.
- Any behavioral change requires separate explicit approval.

Required proof before and after any future App.jsx edit:
- Clean tree and scoped diff review.
- Guard/live-path/contract/build pass.
- Protected diff proof pre/post for src/App.jsx and supabase/functions/discover-local-deals/index.ts.
- Rollback command path documented before applying edits.

## 6. Proposed future index.ts diff plan
Planning only. Do not edit index.ts.

Smallest possible future touchpoint to review:
- One disabled/no-op helper/planner boundary near existing planner logic.
- Guard must remain hardcoded false unless later separately approved.

Constraints for that future proposal:
- Must avoid external API/AI calls.
- Must avoid Supabase writes.
- Must avoid cache behavior changes.
- Must avoid app payload changes.
- Must avoid deploy actions.
- Must preserve live-path behavior.
- Any exception requires separate explicit approval.

Required proof before and after any future index.ts edit:
- Guard remains false and locked.
- Tightened true-flag scan remains clean.
- Guard/live-path/contract/build pass.
- Protected diff proof pre/post for src/App.jsx and supabase/functions/discover-local-deals/index.ts.
- Rollback boundary references scoped index.ts commit only.

## 7. Validation plan
Required commands:

```powershell
git status --porcelain=v1 -uall
npm.cmd run test:deal-intent-locked-enablement-guard
npm.cmd run test:deal-intent-live-path-simulation
npm.cmd run test:deal-intent-contract-suite
npm.cmd run build
git diff --exit-code -- src/App.jsx
git diff --exit-code -- supabase/functions/discover-local-deals/index.ts
git diff --exit-code -- package.json
git diff --name-only -- scripts
git diff --cached --name-only
```

## 8. Rollback plan
Rollback boundaries must stay isolated by commit purpose.

- Docs-only plan commit: revert docs/deal-intent-runtime-diff-plan.md commit only.
- Future App.jsx commit: revert only scoped App.jsx runtime-adjacent commit.
- Future index.ts commit: revert only scoped index.ts runtime-adjacent commit.
- Future harness commit: revert only scoped harness/validation commit.
- Future Supabase/deploy step: revert only deploy/migration/config commit and halt rollout.

Runtime edits must be isolated so rollback can revert only the scoped commit.

## 9. Explicit non-actions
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
- This plan does not authorize Supabase deploy.
- This plan does not authorize Vercel deploy.

## 10. Required future approval wording
Required before next planning gate:

APPROVED STEP 97: Prepare implementation patch plan only. No runtime edits yet.

Stronger wording required later before actual runtime edits:

APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan.

## 11. Exit criteria for Step 96
- docs/deal-intent-runtime-diff-plan.md exists.
- Only that docs file changed.
- App.jsx has no diff.
- index.ts has no diff.
- package.json has no diff.
- scripts have no diff.
- validations pass.
- build passes.
- nothing is staged.
- no commit is made until reviewed.
