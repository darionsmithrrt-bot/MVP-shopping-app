# Deal Intent Locked Enablement Protocol

## Purpose
This protocol defines the conditions required before Deal Intent helper runtime enablement can ever be considered.

This document does not approve enablement.
Runtime remains disabled.

## Current Locked State
- Guard name: SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED
- Current value: false
- Helper preview call-site: exists only behind guard condition === true
- Helper output: discarded/voided
- Live runtime response: current_stub_planner
- App payload: unchanged

## Non-Negotiable Locked Rules
1. Guard must remain false.
2. No env-based enablement.
3. No request-body enablement.
4. No query-param enablement.
5. No app-payload enablement.
6. No database/cache/remote-config enablement.
7. No Supabase deal_intent_catalog read.
8. No app payload mutation.
9. No cache write.
10. No DB write.
11. No AI call.
12. No external search call.
13. No user-facing catalog-backed result.

## Required Approval Before Any Future Enablement Proposal
Human approval must explicitly say:
"I approve beginning a Deal Intent runtime enablement proposal."

Approval for testing is not approval for runtime activation.
Documentation approval is not runtime activation approval.

## Required Technical Gate Before Any Future Enablement Proposal
Must pass:
1. npm.cmd run test:deal-intent-locked-enablement-guard
2. npm.cmd run test:deal-intent-live-path-simulation
3. npm.cmd run test:deal-intent-dry-run-comparison-artifact
4. npm.cmd run test:deal-intent-future-flag-guard
5. npm.cmd run test:deal-intent-disabled-integration-plan
6. npm.cmd run test:deal-intent-helper-contract
7. npm.cmd run test:deal-intent-contract-suite
8. npm.cmd run build
9. npm.cmd run lint

## Stop/Revert Conditions
Stop and revert if:
1. Guard value changes from false.
2. Any unsafe runtime token appears.
3. App.jsx changes.
4. App payload changes.
5. index.ts returns helper output to the app.
6. Supabase deal_intent_catalog read appears.
7. DB/cache/AI/external-search behavior appears.
8. Build fails.
9. Contract suite fails.
10. Lint baseline unexpectedly changes.
