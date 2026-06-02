# Deal Intent Disabled Import Implementation Proposal (Step 71, Proposal Only)

## 1. Purpose
This is a proposal for a future disabled helper import.

This document does not implement the import.

This document does not approve runtime activation.

## 2. Current Baseline
- HEAD: `13eb3c4 docs: add deal intent disabled import sketch outline`
- Contract suite passes.
- Build passes.
- Lint baseline unchanged.
- `src/App.jsx` unchanged.
- `supabase/functions/discover-local-deals/index.ts` unchanged.
- Helper not imported into `supabase/functions/discover-local-deals/index.ts`.
- No catalog-backed runtime activation.

## 3. Proposed Future Implementation Scope
If explicitly approved in a later step, the future implementation may only:
- Add a helper import into `supabase/functions/discover-local-deals/index.ts`.
- Add a disabled guard path that defaults `false`.
- Keep `current_stub_planner` as the default runtime path.
- Keep catalog-backed helper output dry-run only.
- Keep `runtime_enabled = false`.
- Keep `dry_run_only = true`.
- Add tests before any runtime-adjacent code is accepted.

## 4. Proposed Future Import
**Proposed helper module:**

```text
supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs
```

**Proposed helper functions:**
- `normalizeDealIntentCatalogRowForPlannerContract`
- `buildCatalogBackedPlannerContractSummary`
- `buildSafeEmptyDealIntentSafetyContract`
- `assertSafeDealIntentContractShape`

These imports are NOT added in Step 71.

Any future import must remain unused by default runtime behavior.

## 5. Proposed Guard
**Flag:** `SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED`

**Required behavior:**
- Default `false`.
- Missing / false / null / undefined -> `current_stub_planner`.
- `true` from env / request / query / app payload / database / cache -> `current_stub_planner`.
- Only explicit local dry-run test mode may produce catalog-backed contract shape.

Even in local dry-run mode:
- `runtime_enabled = false`
- `dry_run_only = true`
- no user-facing deals
- no app payload change
- no cache write
- no DB write
- no AI call
- no external search call

## 6. Proposed Code-Location Sketch (Pseudocode Only)
Potential future guard placement is near existing item intent planner summary logic in `supabase/functions/discover-local-deals/index.ts`, adjacent to safe planner tokens:
- `SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY`
- `summarizeDealBrainItemIntentPlan`
- `planDealBrainItemIntentStub`

Do not treat this section as a copy-paste-ready patch.

### Proposed pseudocode

```text
currentSummary = planDealBrainItemIntentStub(input)
if disabledHelperGuard is not explicitly local dry-run approved:
  return currentSummary
helperSummary = buildCatalogBackedPlannerContractSummary(...)
assertSafeDealIntentContractShape(helperSummary)
return currentSummary for runtime behavior
// helperSummary may be logged or compared only in approved local tests
```

Runtime return value remains `currentSummary`.

No app payload changes.

No user-facing catalog-backed result.

## 7. Tests Required Before Implementation
Before any future implementation proposal or patch, run:

```powershell
git status --porcelain=v1 -uall
npm.cmd run test:deal-intent-future-flag-guard
npm.cmd run test:deal-intent-disabled-integration-plan
npm.cmd run test:deal-intent-helper-contract
npm.cmd run test:deal-intent-contract-suite
npm.cmd run build
npm.cmd run lint
git diff -- src/App.jsx supabase/functions/discover-local-deals/index.ts
```

Also run static search in `supabase/functions/discover-local-deals/index.ts` for helper/runtime activation tokens.

## 8. Tests Required After Implementation (Future, Explicitly Approved Only)
If a future step is explicitly approved:
- All tests above must pass.
- Build must pass.
- Lint baseline must not drift unexpectedly.
- Static search must confirm no runtime activation.
- Contract suite must remain green.
- `src/App.jsx` must remain unchanged.
- `supabase/functions/discover-local-deals/index.ts` diff must show import/guard only, no runtime behavior activation.
- No deploy.

## 9. No-Go Conditions
Stop immediately if the future implementation proposes any of the following:
- `src/App.jsx` changes.
- App payload changes.
- Supabase `deal_intent_catalog` read.
- Cache changes.
- DB writes.
- AI calls.
- External search calls.
- User-facing catalog-backed results.
- Deployment.
- Runtime flag activation.
- Checkout, coupon, redemption, guaranteed price, or live availability behavior.

## 10. Rollback Plan
If a future implementation violates constraints:
- Revert the import/guard commit.
- Confirm `supabase/functions/discover-local-deals/index.ts` has no helper import/reference.
- Run contract suite and build.
- Confirm protected diff for `src/App.jsx` and `supabase/functions/discover-local-deals/index.ts`.
- Confirm runtime activation token search has no matches.

## 11. Approval Checkpoint
- "Step 71 does not approve implementation."
- "A future Step 72 implementation may not begin until the user explicitly approves it."
- "No runtime activation is approved by this document."
