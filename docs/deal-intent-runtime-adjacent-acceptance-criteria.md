# Deal Intent Runtime-Adjacent Acceptance Criteria (Preflight Only)

## 1. Purpose
This document defines required gates before any future helper import into `supabase/functions/discover-local-deals/index.ts` can be considered.

This document does not approve runtime activation.

## 2. Current Baseline
- HEAD commit: `2b888a2 docs: add runtime-adjacent deal intent integration plan`
- Contract suite passes.
- Build passes.
- Lint baseline unchanged.
- `src/App.jsx` unchanged.
- `supabase/functions/discover-local-deals/index.ts` unchanged.
- Helper not imported into `supabase/functions/discover-local-deals/index.ts`.
- No catalog-backed runtime activation.

## 3. Non-Negotiable Preconditions
Before any future runtime-adjacent import proposal, all must be true:
- Clean working tree.
- Contract suite passes.
- Build passes.
- Lint is unchanged from known baseline.
- Protected file diff reviewed.
- Runtime activation token scan is clean before change.
- Rollback plan written.
- Explicit human approval given before touching `supabase/functions/discover-local-deals/index.ts`.

## 4. Explicitly Prohibited Without Later Approval
- Importing helper into `supabase/functions/discover-local-deals/index.ts`.
- Reading `deal_intent_catalog` from Supabase.
- Changing app payload.
- Changing cache behavior.
- Calling AI or external search.
- Returning user-facing catalog-backed results.
- Enabling any runtime flag.
- Deploying updated Edge Function.

## 5. Required Future Guard If Runtime-Adjacent Import Is Later Approved
- Flag name: `SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED`
- Default false.
- Missing/false/null/undefined => `current_stub_planner`.
- True from env/request/query/app/database/cache => `current_stub_planner`.
- Only explicit local dry-run test mode may produce catalog-backed contract shape.
- Even then `runtime_enabled=false` and `dry_run_only=true`.

## 6. Required Validation Commands Before Future Runtime-Adjacent Import
Run all commands below and confirm expected baselines before any import proposal:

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

## 7. Required Validation Commands After Any Future Runtime-Adjacent Import Proposal
Run the same commands as Section 6, plus static verification checks confirming:
- No runtime activation.
- No `deal_intent_catalog` Supabase read.
- No app payload mutation.
- No cache write.
- No AI/external-search call.

## 8. Rollback Criteria
Roll back immediately if any of the following occur:
- App payload changes.
- Build fails.
- Contract suite fails.
- Lint baseline changes unexpectedly.
- `supabase/functions/discover-local-deals/index.ts` activates catalog-backed behavior.
- Helper reads Supabase or external services.
- App-facing behavior changes.

## 9. Decision Checkpoint
After this document, the next step should either:
- Pause the track, or
- Propose a disabled import sketch for review only.
