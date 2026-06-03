# Deal Intent Implementation Patch Plan (Step 97A)

## 1. Purpose
This document is an implementation patch plan only.

This document does not authorize implementation.

Deal Intent remains disabled.

No runtime behavior, app payload behavior, cache behavior, Supabase state, deployment state, DB schema, external API usage, or AI call behavior changes occur in this step.

## 2. Authorization boundary
- Step 97 is authorized only for patch planning.
- This step does not authorize runtime edits.
- Actual runtime edits require a later exact approval phrase:

APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan.

## 3. Current baseline
- Current HEAD commit: bcf9ab63cb3fb6ac4bb387a1e42869e5d5c3242a (short: bcf9ab6).
- Step 96 runtime diff plan exists at docs/deal-intent-runtime-diff-plan.md.
- Step 95 review approved runtime diff planning only.
- Deal Intent remains disabled.
- src/App.jsx remains protected.
- supabase/functions/discover-local-deals/index.ts remains protected.
- Locked enablement guard remains active via scripts/test-deal-intent-locked-enablement-guard.mjs.

## 4. Smallest future patch candidate
Candidate name:
- index.ts disabled/no-op helper boundary verification and comment/guard alignment only

Candidate files:
- supabase/functions/discover-local-deals/index.ts

Future purpose:
- Preserve and clarify the existing disabled/no-op Deal Intent boundary so future review can verify guard semantics without changing runtime behavior.

Why this is the smallest safe next patch:
- It is constrained to one protected runtime file.
- It preserves the hardcoded disabled guard and existing no-op call-site behavior.
- It avoids App.jsx, avoids scripts, and avoids package script changes.

What it must not do:
- Must not enable Deal Intent.
- Must not add or activate API/AI calls.
- Must not add Supabase writes.
- Must not change cache behavior.
- Must not change app payload behavior.
- Must not change user-facing behavior.

Required approval before implementation:
- A later explicit runtime-edit approval phrase naming the exact file and purpose.

Current-state caveat:
- If current index.ts already fully satisfies disabled/no-op boundary verification and guard/comment alignment, this future patch may be unnecessary and should be replaced by a verification-only step.

## 5. Proposed future index.ts patch plan
Planning only. Do not edit index.ts in Step 97.

Approximate section or marker to inspect:
- The hardcoded guard declaration for SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED.
- The disabled preview/helper call-site guarded by strict true comparison.
- The preview-result void/discard boundary.

Existing guard or disabled call-site to preserve:
- Guard remains hardcoded false.
- Call-site remains behind strict guard check.
- Helper preview output remains non-returned and non-payload-affecting.

Exact behavior that must remain unchanged:
- Runtime planner path and response behavior remain unchanged.
- No app payload mutation is introduced.
- No cache behavior changes are introduced.
- No Supabase write behavior is introduced.
- No external API or AI behavior changes are introduced.

Required pre-patch diff proof:
- git diff --exit-code -- src/App.jsx
- git diff --exit-code -- supabase/functions/discover-local-deals/index.ts
- git diff --exit-code -- package.json
- git diff --name-only -- scripts

Required post-patch diff proof (future approved step only):
- App.jsx remains unchanged unless separately approved.
- index.ts diff is limited to the reviewed narrow boundary.
- package.json remains unchanged.
- scripts remain unchanged.

Required assertions to rerun:
- npm.cmd run test:deal-intent-locked-enablement-guard
- npm.cmd run test:deal-intent-live-path-simulation
- npm.cmd run test:deal-intent-contract-suite
- npm.cmd run build

Rollback boundary:
- Isolate the future index.ts patch in its own commit so it can be reverted independently.

Hard guard statement:
- The hardcoded disabled guard must remain false unless a later separate enablement approval is issued.

## 6. Proposed future App.jsx patch plan
Planning only. Do not edit App.jsx in Step 97.

Default position:
- Do not touch App.jsx in the first runtime-adjacent patch unless index.ts planning proves an app-side stub is unavoidable.

If a future App.jsx touch is later approved, it must:
- Be separately authorized.
- Be no-op or disabled.
- Avoid visible UX changes.
- Avoid route changes.
- Avoid app payload changes.
- Avoid cache changes.
- Avoid network/API/AI behavior changes.
- Include pre/post protected diff proof.

## 7. Proposed future harness patch plan
Planning only. Do not edit scripts in Step 97.

Future harness posture:
- Locked enablement guard should continue to fail on enabled runtime flags.
- Live-path simulation should confirm no live behavior drift.
- Contract suite should confirm output/schema/locality behavior remains unchanged.
- Any harness changes must be separately approved and isolated from runtime commits.

## 8. Patch-level validation checklist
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
git status --porcelain=v1 -uall
```

## 9. Patch-level rollback plan
Rollback boundaries:
- Docs-only patch plan commit: revert only docs/deal-intent-implementation-patch-plan.md commit.
- Future index.ts runtime-adjacent commit: revert only that scoped index.ts commit.
- Future App.jsx commit (if ever separately approved): revert only that scoped App.jsx commit.
- Future harness commit (if ever separately approved): revert only that scoped harness commit.
- Future deployment/Supabase step (if ever separately approved): revert only that operational commit and halt rollout.

Isolation rule:
- Runtime edits must be isolated in their own commit so they can be reverted without rolling back docs or harness history.

## 10. Forbidden changes for the next implementation step
The next implementation step, if later approved, must not:
- Enable Deal Intent.
- Change user-facing UX.
- Change app payload behavior.
- Change cache behavior.
- Call external APIs or AI.
- Perform Supabase writes.
- Deploy anything.
- Run migrations.
- Modify package scripts.
- Touch App.jsx unless separately authorized.
- Touch index.ts beyond the approved narrow patch.

## 11. Required future approval wording
Required before any future index.ts runtime-adjacent edit:

APPROVED RUNTIME EDIT: You may modify supabase/functions/discover-local-deals/index.ts for disabled/no-op Deal Intent boundary alignment under the reviewed rollback plan.

Stronger wording required before any future App.jsx edit:

APPROVED RUNTIME EDIT: You may modify src/App.jsx for disabled/no-op Deal Intent boundary alignment under the reviewed rollback plan.

Step 97 plan status:
- Neither phrase is granted by this Step 97 plan.

## 12. Exit criteria for Step 97
- docs/deal-intent-implementation-patch-plan.md exists.
- Only that docs file changed.
- App.jsx has no diff.
- index.ts has no diff.
- package.json has no diff.
- scripts have no diff.
- validations pass.
- build passes.
- nothing is staged.
- no commit is made until reviewed.
