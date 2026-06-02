# Deal Intent Disabled Import Sketch Outline (Review Only)

## 1. Purpose
This is a disabled-import sketch outline only.

This document does not approve implementation.

This document does not approve runtime activation.

## 2. Current Baseline
- HEAD: `0a09284 docs: add deal intent disabled import review rubric`
- Contract suite passes.
- Build passes.
- Lint baseline unchanged.
- `src/App.jsx` unchanged.
- `supabase/functions/discover-local-deals/index.ts` unchanged.
- No helper import/reference in `supabase/functions/discover-local-deals/index.ts`.
- No catalog-backed runtime activation.

## 3. Proposed Future Import Concept
**Helper path:**
```
supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs
```

**Helper functions:**
- `normalizeDealIntentCatalogRowForPlannerContract`
- `buildCatalogBackedPlannerContractSummary`
- `buildSafeEmptyDealIntentSafetyContract`
- `assertSafeDealIntentContractShape`

This import is **not added in this step**.

## 4. Proposed Future Guard Concept
- Flag name: `SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED`
- Default: `false`
- Missing / false / null / undefined → `current_stub_planner`
- `true` from env / request / query / app payload / database / cache → `current_stub_planner`
- Only explicit local dry-run test mode may produce a catalog-backed contract shape.
- Even in local dry-run mode:
  - `runtime_enabled = false`
  - `dry_run_only = true`

## 5. Proposed Disabled Pseudo-Flow
The following is pseudocode only. It is not real code and must not be applied.

```
// DEFAULT PATH — always active unless explicitly overridden in local dry-run
let summary = planDealBrainItemIntentStub(userQuery, location)

// GUARD — evaluate local dry-run flag; defaults false
const localDryRunApproved = isExplicitLocalDryRunTestMode()  // never true in runtime

if (!localDryRunApproved) {
  // Return current stub summary unchanged
  return summary
}

// LOCAL DRY-RUN ONLY — catalog-backed contract shape, never user-facing
const catalogSummary = buildCatalogBackedPlannerContractSummary(...)
assertSafeDealIntentContractShape(catalogSummary)
// catalogSummary.runtime_enabled === false
// catalogSummary.dry_run_only === true
// catalogSummary is never returned to app payload

// Never return catalog-backed user-facing deals
// Never change app payload
```

## 6. Explicit Non-Goals
The following are explicitly out of scope for any future implementation based on this outline:
- No runtime import in this step.
- No Supabase `deal_intent_catalog` read.
- No DB write.
- No cache write.
- No AI call.
- No external search call.
- No app payload change.
- No deployment.
- No user-facing catalog-backed result.
- No checkout, coupon, redemption, guaranteed-price, or live-availability behavior.

## 7. Required Tests Before Any Future Implementation
Run all commands below before proposing any implementation:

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

Also run: static search in `supabase/functions/discover-local-deals/index.ts` for helper/runtime activation tokens.

## 8. Required Review Checklist Before Any Implementation
All items below must be confirmed before any future implementation step:
- Confirm Step 65 rubric go criteria are all met.
- Confirm no-go criteria are all false.
- Confirm rollback plan is still current.
- Confirm explicit user approval for Step 69 or later.
- Confirm implementation will be disabled by default.
- Confirm no deployment is included.

## 9. Stop Conditions
Stop immediately if any of the following would occur:
- `src/App.jsx` would change.
- `supabase/functions/discover-local-deals/index.ts` runtime behavior would change without approval.
- App payload would change.
- Cache behavior would change.
- DB reads/writes would be added.
- AI/external search calls would be added.
- Build or contract suite fails.
- Lint baseline changes unexpectedly.
- Any catalog-backed result becomes user-facing.

## 10. Decision Checkpoint
This outline does not authorize implementation.

Step 69 may only proceed if the user explicitly approves a disabled import sketch implementation.
