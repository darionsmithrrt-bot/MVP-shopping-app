# Deal Intent Disabled Import Sketch Review Rubric (Planning Only)

## 1. Purpose
This rubric decides whether a future disabled import sketch can be proposed.

This rubric does not approve runtime wiring or deployment.

## 2. Current Approved Baseline
- Current HEAD reference: 38663e5 docs: add deal intent runtime acceptance criteria.
- Contract suite passes.
- Build passes.
- Lint baseline remains known.
- src/App.jsx remains unchanged.
- supabase/functions/discover-local-deals/index.ts remains unchanged.
- Helper is not imported into supabase/functions/discover-local-deals/index.ts.

## 3. Go Criteria Before a Future Disabled Import Sketch
All conditions below must be true before a future disabled import sketch can be proposed:
- Working tree is clean.
- Contract suite passes.
- Build passes.
- Lint baseline is unchanged.
- Runtime activation search in supabase/functions/discover-local-deals/index.ts has no matches.
- docs/deal-intent-runtime-adjacent-acceptance-criteria.md exists.
- docs/deal-intent-runtime-adjacent-integration-plan.md exists.
- Rollback procedure is documented.
- Human approval is explicitly given.

## 4. No-Go Criteria
If any condition below is true, stop and do not proceed:
- Dirty working tree.
- Failed contract suite.
- Failed build.
- Unexpected lint baseline drift.
- Existing helper import/reference in supabase/functions/discover-local-deals/index.ts.
- Any catalog-backed runtime activation token in supabase/functions/discover-local-deals/index.ts.
- Any proposed app payload change.
- Any proposed cache behavior change.
- Any proposed DB read/write.
- Any proposed AI/external search call.
- Any proposed deploy or supabase db push.

## 5. Required Scope for the Future Disabled Import Sketch
If approved, a future sketch may only:
- Add a disabled import proposal.
- Keep helper unused by runtime unless behind a false guard.
- Keep current_stub_planner as the default path.
- Keep runtime_enabled=false.
- Keep dry_run_only=true.
- Add or update tests before runtime code.

## 6. Required Validation Before Sketch
Run all checks below:

```powershell
git status --porcelain=v1 -uall
npm.cmd run test:deal-intent-contract-suite
npm.cmd run build
npm.cmd run lint
git diff -- src/App.jsx supabase/functions/discover-local-deals/index.ts
```

Also run static search for helper/runtime activation tokens in supabase/functions/discover-local-deals/index.ts.

## 7. Required Validation After Sketch
Run the same commands as the pre-sketch validation, plus confirm all of the following:
- No app payload change.
- No cache write.
- No DB write.
- No Supabase deal_intent_catalog read.
- No AI/external-search call.
- Helper path is referenced only in approved disabled context.

## 8. Approval Language
A disabled import sketch may not begin until the user explicitly approves Step 66.

No runtime activation is approved by this document.

## 9. Rollback and Stop Rule
Stop and revert if any of the following occurs:
- src/App.jsx changes.
- supabase/functions/discover-local-deals/index.ts runtime behavior changes unexpectedly.
- Build or contract suite fails.
- Catalog-backed behavior becomes user-facing.
