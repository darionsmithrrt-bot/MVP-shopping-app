# Barcode -> Product Confirmation -> Second-Gate Manual QA Execution Log Template

Use this template to record one on-device QA session for the barcode -> product confirmation -> second-gate flow.

This file is docs-only. It does not change runtime code, flags, migrations, or behavior.

## Session Metadata

- Date:
- Tester:
- Device/OS:
- App build identifier:
- Build/commit tested:
- Store selected:
- Hit test barcode/product:
- Miss test barcode/product:
- Notes on environment:

## Guardrail Confirmation

Confirm these were not triggered during the session:

- Verified-source behavior not triggered
- Deal Intent not triggered
- Public-output behavior not triggered

Evidence / notes:

- Verified-source evidence:
- Deal Intent evidence:
- Public-output evidence:

## Case 1: Barcode Scan Opens Product Confirmation Gate

### Test Details

- Barcode scanned:
- Product resolved:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

### Evidence Notes

- Confirm the flow stopped at product confirmation before any location-entry prompt.

## Case 2: Accepted Product Attempts Second-Gate Lookup

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

### Expected Log Markers

- SECOND_GATE_VALUES
- SECOND_GATE_PRE_LOCATION_CHECK_START
- SECOND_GATE_DIRECT_RPC
- SECOND_GATE_CANDIDATE_RPC

## Case 3: Found-Match Shows Second-Gate Modal

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

### Expected Log Markers

- SECOND_GATE_RPC_SUMMARY
- SECOND_GATE_PRE_LOCATION_SHOWN
- SECOND_GATE_MODAL_RENDERED

## Case 4: Miss Path Falls Through to Location Entry

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

### Expected Log Markers

- SECOND_GATE_PRE_LOCATION_NOT_FOUND
- SECOND_GATE_RPC_SUMMARY

## Case 5: Yes, Still Correct

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

## Case 6: Update Location/Price

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

## Case 7: Scan Again

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

## Case 8: Photo Fallback

### Test Details

- Barcode/product:
- Expected result:
- Actual result:
- Logs captured:
- Screenshots captured:
- Pass/Fail:
- Notes:

## Log Capture Checklist

Record any relevant lines that appear during the session:

- SECOND_GATE_RPC_SUMMARY
- SECOND_GATE_PRE_LOCATION_SHOWN
- SECOND_GATE_MODAL_RENDERED
- SECOND_GATE_PRE_LOCATION_NOT_FOUND
- SECOND_GATE_RPC_FOUND_ANOMALY
- SECOND_GATE_VALUES
- SECOND_GATE_PRE_LOCATION_CHECK_START
- SECOND_GATE_DIRECT_RPC
- SECOND_GATE_CANDIDATE_RPC

## Final Session Summary

- Overall result:
- Main hit barcode/product:
- Main miss barcode/product:
- Any anomalies:
- Any blockers:
- Follow-up needed:

## Sign-Off

- Final QA decision (PASS/FAIL):
- Reviewer / tester initials:
- Date/time completed: