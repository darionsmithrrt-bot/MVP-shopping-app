# Deal Intent Next-Phase Planning Note (Step 101A)

## 1. Purpose
This is a docs-only next-phase planning note.

This note does not authorize implementation.

Deal Intent remains disabled.

Step 100B closed the prior track cleanly.

## 2. Current closure baseline
- Current HEAD commit: d1d804b (docs: add deal intent verification closure note).
- Step 98A was verification-only.
- Step 99A decision was STOP.
- Step 100B committed the verification closure note.
- No runtime edit was needed.
- No runtime behavior changed.
- No deploy, DB migration, Supabase change, external API/AI call, cache change, or app payload change occurred.

## 3. Current Deal Intent posture
- supabase/functions/discover-local-deals/index.ts already contains the disabled/no-op boundary.
- The guard remains hardcoded false.
- Existing `!== true` and `=== true` comparisons are allowed guard comparisons, not activation assignments.
- Deal Intent is not enabled.
- src/App.jsx remains untouched.
- No new user-facing behavior exists.

## 4. Safe future path options
- HOLD: keep Deal Intent closed and do nothing.
- DOCS ONLY: create future planning or decision notes.
- NEW RUNTIME EDIT REQUEST: only with a new exact approval phrase and specific file/purpose.
- ENABLEMENT REQUEST: not recommended and requires a separate enablement protocol.

## 5. Recommended next product work outside Deal Intent
Shift attention away from Deal Intent and back to higher-value ShelfProof priorities, such as:
- mobile PWA/iOS/Android validation
- local deal feed quality
- online deal locality filtering
- source-link opening
- user-submitted deal verification
- home screen savings-first UI
- TestFlight / Play testing readiness
- scanner/photo workflow reliability

## 6. Required future approval wording
APPROVED DOCS ONLY: Create [specific docs file] for [specific planning purpose]. No runtime edits.

For any future runtime edit:

APPROVED RUNTIME EDIT: You may modify [specific file path] for [specific purpose] under the reviewed rollback plan.

For any future deployment:

APPROVED DEPLOYMENT STEP: You may deploy [specific target] for [specific purpose] after passing the reviewed validation gate.

## 7. Explicit non-actions
- This note does not authorize implementation.
- Deal Intent remains disabled.
- This note does not change runtime behavior.
- This note does not deploy.
- This note does not modify database schema.
- This note does not call external APIs or AI.
- This note does not change cache behavior.
- This note does not change app payload behavior.
- This note does not authorize edits to App.jsx.
- This note does not authorize edits to index.ts.
- This note does not authorize Supabase deploy.
- This note does not authorize Vercel deploy.

## 8. Exit criteria for Step 101
- docs/deal-intent-next-phase-planning-note.md exists.
- Only that docs file changed.
- App.jsx has no diff.
- index.ts has no diff.
- package.json has no diff.
- scripts have no diff.
- validations pass.
- build passes.
- nothing is staged.
- no commit is made until reviewed.