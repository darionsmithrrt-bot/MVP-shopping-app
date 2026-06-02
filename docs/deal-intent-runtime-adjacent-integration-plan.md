# Deal Intent Runtime-Adjacent Integration Plan (Design Only)

## Scope and Intent
This document is planning-only and does not change runtime behavior.

## Current Safety Baseline
Committed Deal Intent contract harnesses:
- `scripts/test-deal-intent-future-flag-guard.mjs`
- `scripts/test-deal-intent-disabled-integration-plan.mjs`
- `scripts/test-deal-intent-helper-contract.mjs`
- `scripts/test-deal-intent-fixture-comparison.mjs`
- `scripts/test-deal-intent-runtime-isolation-contract.mjs`
- `scripts/test-deal-intent-schema-conformance.mjs`
- `scripts/test-deal-intent-adapter-contract.mjs`
- `scripts/test-deal-intent-catalog-consumption.mjs`
- `scripts/test-deal-intent-catalog-seed.mjs`
- `scripts/test-deal-intent-planner.mjs`

Baseline confirmations:
- Runtime remains unchanged.
- `supabase/functions/discover-local-deals/index.ts` does not import helper logic.
- No catalog-backed runtime activation exists.
- Current default runtime path remains `current_stub_planner`.

## Future Integration Goal (Not Approved)
A future runtime-adjacent import may be considered only behind a permanently disabled guard.

Proposed flag:
- Name: `SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED`
- Default: `false`
- Runtime activation is prohibited until explicit approval.

## Prohibited Enablement Sources
The proposed guard must not be enabled from:
- `Deno.env`
- `process.env`
- Request body
- Query parameters
- App payload
- Remote config
- Database
- Cache

## Proposed Future Import Target (Not Yet Approved)
Proposed helper module path:
- `supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs`

Proposed helper functions:
- `normalizeDealIntentCatalogRowForPlannerContract`
- `buildCatalogBackedPlannerContractSummary`
- `buildSafeEmptyDealIntentSafetyContract`
- `assertSafeDealIntentContractShape`

## Non-Negotiable Runtime Constraints
Any future runtime-adjacent work must preserve:
- No app payload change
- No cache behavior change
- No DB write
- No Supabase catalog read unless explicitly approved later
- No AI call
- No external search call
- No user-facing deal return
- No checkout, redemption, coupon, guaranteed-price, or live-availability behavior

## Required Future Guard Behavior
Until explicit approval exists, planner routing must remain safe:
- Missing flag -> `current_stub_planner`
- False flag -> `current_stub_planner`
- Null flag -> `current_stub_planner`
- Undefined flag -> `current_stub_planner`
- True flag from any runtime/external source -> `current_stub_planner`

Only explicit local test-only dry-run mode may permit catalog-backed contract shape generation.
Even in that dry-run mode:
- `runtime_enabled=false`
- `dry_run_only=true`

## Required Validation Gate Before Any Future Runtime-Adjacent Import
The following commands must pass before proposing a runtime-adjacent import:
1. `npm.cmd run test:deal-intent-future-flag-guard`
2. `npm.cmd run test:deal-intent-disabled-integration-plan`
3. `npm.cmd run test:deal-intent-helper-contract`
4. `npm.cmd run test:deal-intent-contract-suite`
5. `npm.cmd run build`
6. `npm.cmd run lint`

## Rollback Plan (If Any Future Import Is Attempted)
If a future runtime-adjacent import causes risk or regression:
1. Revert the future import commit.
2. Confirm `index.ts` no longer references helper logic.
3. Run contract suite and build.
4. Confirm protected diff for `src/App.jsx` and `supabase/functions/discover-local-deals/index.ts`.

## Explicit Not-Yet-Approved Items
The following remain out of scope unless explicitly approved:
- Runtime helper import into `index.ts`
- Supabase `deal_intent_catalog` reads
- App payload changes
- Cache changes
- Deployed Edge Function behavior changes
- User-facing catalog-backed results
