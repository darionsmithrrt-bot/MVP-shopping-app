# Manual QA Checklist: Barcode -> Product Confirmation -> Second-Gate Location/Price

## Scope

This checklist validates the on-device flow after commit `1502a4c`:

- barcode scan opens product confirmation gate
- accepted product attempts second-gate lookup
- found path shows second-gate modal
- miss path falls through to location entry with clearer feedback
- second-gate actions behave correctly
- scan-again and photo fallback still function

This is a manual QA checklist only. It does not authorize code, RPC, migration, or runtime-flag changes.

## Preconditions

- Device build installed from current `main`.
- User signed in and has a selected store.
- Device has camera permission enabled.
- Test in an environment where console logs are visible (Android logcat or equivalent).
- Keep runtime flags unchanged (all disabled as currently enforced).

## Recommended Test Products and Stores

Use at least two product/store pairs:

1. One pair expected to produce a second-gate hit (known existing location/price).
2. One pair expected to produce a second-gate miss (no existing location/price row).

Suggested candidates based on existing probe artifacts:

- KTA + eggs item/barcode candidate.
- HEB Katy + ground beef item/barcode candidate.

If these are unavailable in your environment, substitute with one confirmed-hit local barcode/store pair and one known-miss pair.

## Device Test Matrix

### Case 1: Barcode Scan Opens Product Confirmation Gate

Steps:

1. Open identify flow and start scanner.
2. Scan a valid barcode that resolves to product metadata.

Expected pass signals:

- Product confirmation gate/card appears.
- Product name/brand is visible.
- No direct jump to location-entry before confirmation.

Fail signals:

- Scanner resolves but confirmation gate never appears.
- Flow skips directly to location entry without showing confirmation.

### Case 2: Accept Product Triggers Second-Gate Lookup Attempt

Steps:

1. On the product confirmation gate, tap accept/confirm.
2. Observe log stream immediately after accept.

Expected pass signals:

- Lookup attempt logs are emitted:
  - `SECOND_GATE_VALUES`
  - `SECOND_GATE_PRE_LOCATION_CHECK_START`
  - `SECOND_GATE_DIRECT_RPC`
  - optionally `SECOND_GATE_CANDIDATE_RPC` if candidate fallback runs

Fail signals:

- Accept action returns to idle flow with no second-gate lookup logs.
- Any crash or stuck spinner after accept.

### Case 3: Found-Match Path Shows Second-Gate Modal

Use a barcode/store pair expected to hit.

Steps:

1. Scan barcode.
2. Accept product confirmation.
3. Wait for second-gate result.

Expected pass signals:

- Found path logs indicate success:
  - `SECOND_GATE_RPC_SUMMARY` with `found=true` or `usable=true`
  - `SECOND_GATE_PRE_LOCATION_SHOWN`
  - `SECOND_GATE_MODAL_RENDERED`
- Consumer-visible second-gate modal is shown with location/price fields populated.

Fail signals:

- Success logs appear but modal does not render.
- Found/usable success unexpectedly falls through to location-entry miss experience.

### Case 4: Miss Path Falls Through to Location Entry with Clearer Feedback

Use a barcode/store pair expected to miss.

Steps:

1. Scan barcode.
2. Accept product confirmation.

Expected pass signals:

- Miss log emitted:
  - `SECOND_GATE_PRE_LOCATION_NOT_FOUND`
- Flow falls through to location entry path.
- User sees clearer status feedback (no silent failure).

Fail signals:

- No miss log and no modal and no location entry transition.
- User is blocked without clear next action.

### Case 5: "Yes, still correct" Keeps Existing Location/Price

Precondition:

- Start from a found-match modal.

Steps:

1. Tap `Yes, still correct`.
2. Continue flow to completion state.

Expected pass signals:

- Existing location/price is retained.
- No forced quick-location edit prompt appears.
- Flow completes normally without write-path regressions.

Fail signals:

- Existing values are unexpectedly cleared or overwritten.
- User is forced into update flow despite choosing keep-as-is.

### Case 6: "Update location/price" Opens Quick Location Flow

Precondition:

- Start from a found-match modal.

Steps:

1. Tap `Update location/price`.

Expected pass signals:

- Quick location flow opens.
- Aisle/section/shelf/price fields are editable.
- User can continue update path normally.

Fail signals:

- Button does nothing or closes modal without opening edit flow.
- Flow opens wrong panel/screen.

### Case 7: Scan-Again and Photo Fallback Still Work

Steps:

1. From product confirmation gate, choose scan-again path.
2. Confirm scanner restarts and can resolve another product.
3. Trigger photo fallback path and verify photo capture/analysis entry still works.

Expected pass signals:

- Scan-again reliably returns to scanner.
- Photo fallback entry remains available and functional.
- No second-gate regressions in these alternate branches.

Fail signals:

- Scan-again no longer reopens scanner.
- Photo fallback is missing, broken, or dead-ends.

## Expected Logs to Capture

Capture at least one complete run for each:

1. Second-gate hit evidence:
   - `SECOND_GATE_DIRECT_RPC` and/or `SECOND_GATE_CANDIDATE_RPC`
   - `SECOND_GATE_RPC_SUMMARY` where success is visible
   - `SECOND_GATE_PRE_LOCATION_SHOWN`
   - `SECOND_GATE_MODAL_RENDERED`
2. Second-gate miss evidence:
   - `SECOND_GATE_PRE_LOCATION_NOT_FOUND`
3. Response-shape anomaly evidence (if present):
   - `SECOND_GATE_RPC_FOUND_ANOMALY`

Note: anomaly logging is dev-only and may not appear in production builds.

## Guardrail Verification During QA

During and after QA runs, confirm no unrelated behavior is triggered:

1. No verified-source submission workflows are activated.
2. No Deal Intent runtime behavior is activated.
3. No public-output/deal-brain runtime behavior is activated.

Practical checks:

- No UI surfaces unexpectedly entering verified-source or Deal Intent flows.
- No logs indicating enabled Deal Intent/public-output runtime paths.

## QA Sign-Off Template

- Device/OS:
- App build identifier:
- Selected store(s):
- Hit test barcode/store pair:
- Miss test barcode/store pair:
- Case 1 result (PASS/FAIL):
- Case 2 result (PASS/FAIL):
- Case 3 result (PASS/FAIL):
- Case 4 result (PASS/FAIL):
- Case 5 result (PASS/FAIL):
- Case 6 result (PASS/FAIL):
- Case 7 result (PASS/FAIL):
- Hit log snippet captured (Y/N):
- Miss log snippet captured (Y/N):
- Anomaly log observed (Y/N):
- Any blockers:
- Final QA decision (PASS/FAIL):
