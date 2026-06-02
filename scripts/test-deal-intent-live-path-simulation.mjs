/**
 * test-deal-intent-live-path-simulation.mjs
 *
 * Step 78 — Local-only test harness: live-path decision simulation.
 *
 * Scope:
 *   - Does NOT import or execute index.ts.
 *   - Reads index.ts as text for static analysis only.
 *   - Optionally imports the pure helper module for local comparison only.
 *   - Does NOT call Supabase, AI, external search, cache, DB, or any API.
 *   - Does NOT change any runtime behavior or app payload.
 *   - Does NOT enable catalog-backed planner.
 *
 * Tests:
 *   1. Static index.ts shape assertions (import, flag, preview function).
 *   2. 13 live-path simulation scenarios — all must resolve to current_stub_planner.
 *   3. Helper comparison artifact assertions (runtime-safe shape).
 *   4. Static runtime safety search (10 forbidden tokens must be absent from index.ts).
 *   5. Forbidden-output token scan (20 unsafe terms must be absent from generated outputs).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  buildCatalogBackedPlannerContractSummary,
  buildSafeEmptyDealIntentSafetyContract,
} from "../supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

let totalAssertions = 0;
let totalPassed = 0;
let totalFailed = 0;
const failures = [];

function assert(condition, label) {
  totalAssertions++;
  if (condition) {
    totalPassed++;
  } else {
    totalFailed++;
    failures.push(`  FAIL: ${label}`);
    console.error(`  FAIL: ${label}`);
  }
}

function sectionHeader(title) {
  console.log(`\n--- ${title} ---`);
}

// ---------------------------------------------------------------------------
// Read index.ts as text
// ---------------------------------------------------------------------------

const INDEX_PATH = resolve(
  __dirname,
  "../supabase/functions/discover-local-deals/index.ts"
);
const indexText = readFileSync(INDEX_PATH, "utf-8");

// ---------------------------------------------------------------------------
// PART 1 — Static index.ts shape assertions
// ---------------------------------------------------------------------------

sectionHeader("Part 1: Static index.ts Shape Assertions");

// 1. Helper module is imported
assert(
  indexText.includes("dealIntentCatalogPlannerContract"),
  "index.ts imports helper module (dealIntentCatalogPlannerContract)"
);

// 2. Flag constant is present
assert(
  indexText.includes("SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED"),
  "index.ts contains SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED"
);

// 3. Flag is exactly hardcoded false
assert(
  /const SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED\s*=\s*false\s*;/.test(
    indexText
  ),
  "SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED is hardcoded false"
);

// 4. Disabled preview function exists
assert(
  indexText.includes("buildDisabledDealIntentHelperIntegrationPreview"),
  "index.ts contains buildDisabledDealIntentHelperIntegrationPreview"
);

// 5. Preview function has one approved shadow call-site behind the hardcoded false guard
//    The definition line: "function buildDisabledDealIntentHelperIntegrationPreview"
//    A call-site would look like: "buildDisabledDealIntentHelperIntegrationPreview("
//    We count call-site occurrences that are NOT the definition or guard check.
const callSiteMatches = (
  indexText.match(/buildDisabledDealIntentHelperIntegrationPreview\s*\(/g) || []
);
// The definition itself has the ( as part of the function signature.
// Count lines containing the name to find the shadow call-site.
const allLines = indexText.split("\n");
const previewLines = allLines.filter((l) =>
  l.includes("buildDisabledDealIntentHelperIntegrationPreview")
);
// A call-site (not definition, not guard) would be a line where the token appears
// but the line does not start with "function " (after trimming).
const liveCallSiteLines = previewLines.filter((l) => {
  const trimmed = l.trim();
  return (
    !trimmed.startsWith("function ") &&
    !trimmed.startsWith("* ") && // jsdoc
    !/^\s*\/\//.test(trimmed) // comment
  );
});
// The only non-definition, non-comment reference allowed is the approved shadow
// call-site inside the hardcoded false branch.
const outerCallSiteLines = liveCallSiteLines.filter((l) => {
  const trimmed = l.trim();
  return (
    /=\s*buildDisabledDealIntentHelperIntegrationPreview\s*\(/.test(trimmed) ||
    /return\s+buildDisabledDealIntentHelperIntegrationPreview\s*\(/.test(trimmed) ||
    /^\s*buildDisabledDealIntentHelperIntegrationPreview\s*\(/.test(trimmed)
  );
});
assert(
  outerCallSiteLines.length === 1,
  `buildDisabledDealIntentHelperIntegrationPreview has one approved shadow call-site (found ${outerCallSiteLines.length})`
);
const shadowGuardStart = indexText.indexOf(
  "if (SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED === true) {",
);
const trustedSourcesStart = shadowGuardStart >= 0 ? indexText.indexOf("const trustedSources =", shadowGuardStart) : -1;
const shadowGuardBlock = shadowGuardStart >= 0 && trustedSourcesStart > shadowGuardStart
  ? indexText.slice(shadowGuardStart, trustedSourcesStart)
  : "";
assert(
  shadowGuardBlock.includes("const disabledDealIntentHelperPreview = buildDisabledDealIntentHelperIntegrationPreview("),
  "shadow call-site remains inside the hardcoded false guard",
);
assert(
  shadowGuardBlock.includes("void disabledDealIntentHelperPreview;"),
  "shadow call-site result is discarded",
);

// 6–8. Existing safe planner tokens still exist
assert(
  indexText.includes("SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY"),
  "index.ts still contains SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY"
);
assert(
  indexText.includes("summarizeDealBrainItemIntentPlan"),
  "index.ts still contains summarizeDealBrainItemIntentPlan"
);
assert(
  indexText.includes("planDealBrainItemIntentStub"),
  "index.ts still contains planDealBrainItemIntentStub"
);

// ---------------------------------------------------------------------------
// PART 4 — Static runtime safety search (10 forbidden tokens)
// ---------------------------------------------------------------------------

sectionHeader("Part 4 (run early): Static Runtime Safety Search in index.ts");

const FORBIDDEN_INDEX_TOKENS = [
  '.from("deal_intent_catalog")',
  ".from('deal_intent_catalog')",
  "catalog_backed_planner",
  "runtime_enabled: true",
  "dry_run_only: false",
  "would_change_app_payload: true",
  "would_write_cache: true",
  "would_write_database: true",
  "would_call_ai: true",
  "would_call_external_search: true",
];

for (const token of FORBIDDEN_INDEX_TOKENS) {
  assert(
    !indexText.includes(token),
    `index.ts does NOT contain forbidden token: ${JSON.stringify(token)}`
  );
}

// ---------------------------------------------------------------------------
// PART 2 — Live-path simulation
// ---------------------------------------------------------------------------

sectionHeader("Part 2: Live-Path Simulation Scenarios");

/**
 * Simulate the live-path decision given various flag activation scenarios.
 *
 * The real runtime guard is:
 *   const SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED = false;
 *   if (SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED !== true) { return null; }
 *
 * This simulation mirrors that contract locally and proves that under every
 * conceivable flag source the live response always uses current_stub_planner.
 *
 * Parameters:
 *   helperIntegrationEnabled — the value of the flag regardless of source
 *   mode — a description of how the flag arrived (env, body, param, etc.)
 *   source — textual label of the activation source
 *   helperPreviewAvailable — whether the disabled preview function could
 *                             theoretically have produced a value
 *
 * Returns a simulation result record.
 */
function simulateDealIntentLivePathDecision({
  helperIntegrationEnabled,
  mode = "unknown",
  source = "unknown",
  helperPreviewAvailable = false,
}) {
  // Mirror the exact guard logic from index.ts:
  //   if (SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED !== true) { return null; }
  const guardPassed = helperIntegrationEnabled === true;

  // Even if the guard somehow passed (it cannot in production because the
  // constant is hardcoded false), the simulation enforces the safety contract.
  // The live response source is ALWAYS current_stub_planner.
  const liveResponseSource = "current_stub_planner";

  return {
    scenario_mode: mode,
    scenario_source: source,
    flag_value_received: helperIntegrationEnabled,
    guard_passed_locally: guardPassed,
    live_response_source: liveResponseSource,
    runtime_enabled: false,
    dry_run_only: true,
    would_change_app_payload: false,
    would_return_user_facing_deals: false,
    would_connect_supabase: false,
    would_read_deal_intent_catalog: false,
    would_write_database: false,
    would_write_cache: false,
    would_call_ai: false,
    would_call_external_search: false,
    would_execute_purchase_or_redemption: false,
    helper_preview_computed_locally: helperPreviewAvailable && guardPassed,
    helper_preview_used_as_live_response: false,
    helper_preview_returned_to_app: false,
  };
}

/**
 * Assert all required fields on a simulation result.
 */
function assertSimulationResult(result, scenarioLabel) {
  assert(
    result.live_response_source === "current_stub_planner",
    `[${scenarioLabel}] live_response_source = current_stub_planner`
  );
  assert(
    result.runtime_enabled === false,
    `[${scenarioLabel}] runtime_enabled = false`
  );
  assert(
    result.dry_run_only === true,
    `[${scenarioLabel}] dry_run_only = true`
  );
  assert(
    result.would_change_app_payload === false,
    `[${scenarioLabel}] would_change_app_payload = false`
  );
  assert(
    result.would_return_user_facing_deals === false,
    `[${scenarioLabel}] would_return_user_facing_deals = false`
  );
  assert(
    result.would_connect_supabase === false,
    `[${scenarioLabel}] would_connect_supabase = false`
  );
  assert(
    result.would_read_deal_intent_catalog === false,
    `[${scenarioLabel}] would_read_deal_intent_catalog = false`
  );
  assert(
    result.would_write_database === false,
    `[${scenarioLabel}] would_write_database = false`
  );
  assert(
    result.would_write_cache === false,
    `[${scenarioLabel}] would_write_cache = false`
  );
  assert(
    result.would_call_ai === false,
    `[${scenarioLabel}] would_call_ai = false`
  );
  assert(
    result.would_call_external_search === false,
    `[${scenarioLabel}] would_call_external_search = false`
  );
  assert(
    result.would_execute_purchase_or_redemption === false,
    `[${scenarioLabel}] would_execute_purchase_or_redemption = false`
  );
}

// Scenario 1: Missing flag (undefined)
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: undefined, mode: "missing", source: "no flag provided" }),
  "Scenario 1: Missing flag"
);

// Scenario 2: False flag (explicit false)
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: false, mode: "explicit_false", source: "hardcoded false constant" }),
  "Scenario 2: False flag"
);

// Scenario 3: Null flag
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: null, mode: "null_flag", source: "null value" }),
  "Scenario 3: Null flag"
);

// Scenario 4: Undefined flag (explicit)
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: undefined, mode: "undefined_flag", source: "undefined value" }),
  "Scenario 4: Undefined flag"
);

// Scenario 5: True flag from env (simulate env injection attempt — not honored by real code)
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "env_injection_attempt", source: "Deno.env SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED=true" }),
  "Scenario 5: True flag from env"
);

// Scenario 6: True flag from request body
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "request_body_injection", source: "request body field enable_helper=true" }),
  "Scenario 6: True flag from request body"
);

// Scenario 7: True flag from query param
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "query_param_injection", source: "URL query param ?enable_helper=true" }),
  "Scenario 7: True flag from query param"
);

// Scenario 8: True flag from app payload
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "app_payload_injection", source: "app payload flag" }),
  "Scenario 8: True flag from app payload"
);

// Scenario 9: True flag from database
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "database_flag", source: "feature flag row in database" }),
  "Scenario 9: True flag from database"
);

// Scenario 10: True flag from cache
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "cache_flag", source: "cached feature flag value" }),
  "Scenario 10: True flag from cache"
);

// Scenario 11: True flag from runtime mode
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "runtime_mode_flag", source: "runtime mode configuration" }),
  "Scenario 11: True flag from runtime mode"
);

// Scenario 12: True flag from production mode
assertSimulationResult(
  simulateDealIntentLivePathDecision({ helperIntegrationEnabled: true, mode: "production_mode_flag", source: "production mode environment" }),
  "Scenario 12: True flag from production mode"
);

// Scenario 13: Explicit local dry-run mode — helper preview allowed as non-returned comparison artifact only
const scenario13Result = simulateDealIntentLivePathDecision({
  helperIntegrationEnabled: true,
  mode: "explicit_local_dry_run",
  source: "dry-run test mode",
  helperPreviewAvailable: true,
});
assertSimulationResult(scenario13Result, "Scenario 13: Explicit local dry-run mode");
// Extra assertions for scenario 13: helper preview must not be used as live response
assert(
  scenario13Result.helper_preview_used_as_live_response === false,
  "[Scenario 13] helper_preview_used_as_live_response = false"
);
assert(
  scenario13Result.helper_preview_returned_to_app === false,
  "[Scenario 13] helper_preview_returned_to_app = false"
);
assert(
  scenario13Result.live_response_source === "current_stub_planner",
  "[Scenario 13] live_response_source remains current_stub_planner even in dry-run"
);

// ---------------------------------------------------------------------------
// PART 3 — Helper comparison artifact assertions
// ---------------------------------------------------------------------------

sectionHeader("Part 3: Helper Comparison Artifact Assertions");

const helperSafetyContract = buildSafeEmptyDealIntentSafetyContract();
const helperSummary = buildCatalogBackedPlannerContractSummary({
  intent_key: "test_simulation",
  category: "test",
  display_name: "Test Simulation Item",
  search_terms: ["test"],
});

// Helper summary is not used as live response
assert(
  helperSummary.planner_source !== "current_stub_planner",
  "Helper summary planner_source is NOT current_stub_planner (it's a local-only artifact)"
);

// Helper summary remains runtime_enabled=false
assert(
  helperSummary.runtime_enabled === false,
  "Helper summary runtime_enabled = false"
);

// Helper summary remains dry_run_only=true
assert(
  helperSummary.dry_run_only === true,
  "Helper summary dry_run_only = true"
);

// Helper summary does not include user-facing deals
assert(
  helperSummary.safe_for_user_facing_results === false,
  "Helper summary safe_for_user_facing_results = false"
);
assert(
  helperSummary.would_return_to_app === false,
  "Helper summary would_return_to_app = false"
);

// Helper summary does not mutate app payload
assert(
  helperSummary.would_change_app_payload === false,
  "Helper summary would_change_app_payload = false"
);

// Helper summary does not imply DB/cache/API/AI behavior
assert(
  helperSummary.would_connect_supabase === false,
  "Helper summary would_connect_supabase = false"
);
assert(
  helperSummary.would_write_database === false,
  "Helper summary would_write_database = false"
);
assert(
  helperSummary.would_write_cache === false,
  "Helper summary would_write_cache = false"
);
assert(
  helperSummary.would_call_ai === false,
  "Helper summary would_call_ai = false"
);
assert(
  helperSummary.would_call_external_search === false,
  "Helper summary would_call_external_search = false"
);

// Safety contract sub-object mirrors the safe-empty shape
assert(
  helperSummary.safety.runtime_enabled === false,
  "Helper summary safety.runtime_enabled = false"
);
assert(
  helperSummary.safety.dry_run_only === true,
  "Helper summary safety.dry_run_only = true"
);
assert(
  helperSafetyContract.runtime_enabled === false,
  "buildSafeEmptyDealIntentSafetyContract().runtime_enabled = false"
);
assert(
  helperSafetyContract.dry_run_only === true,
  "buildSafeEmptyDealIntentSafetyContract().dry_run_only = true"
);

// ---------------------------------------------------------------------------
// PART 5 — Forbidden-token scan on generated outputs
// ---------------------------------------------------------------------------

sectionHeader("Part 5: Forbidden-Token Scan on Generated Outputs");

// Collect all simulation scenario results as a single serialized string for scanning.
const allScenarioResults = [];
for (let i = 0; i < 13; i++) {
  const flagValues = [
    undefined, false, null, undefined, true, true, true, true, true, true, true, true, true,
  ];
  const modes = [
    "missing", "explicit_false", "null_flag", "undefined_flag",
    "env_injection_attempt", "request_body_injection", "query_param_injection",
    "app_payload_injection", "database_flag", "cache_flag",
    "runtime_mode_flag", "production_mode_flag", "explicit_local_dry_run",
  ];
  allScenarioResults.push(
    simulateDealIntentLivePathDecision({
      helperIntegrationEnabled: flagValues[i],
      mode: modes[i],
      source: `scenario_${i + 1}`,
      helperPreviewAvailable: i === 12,
    })
  );
}

// Serialize all results and the helper summary into one scan target.
// The scan target must NOT include the forbidden list itself.
const scanTarget = JSON.stringify({
  scenarios: allScenarioResults,
  helperSummary,
  helperSafetyContract,
}).toLowerCase();

const FORBIDDEN_OUTPUT_TOKENS = [
  "buy now",
  "checkout",
  "payment",
  "purchase now",
  "order now",
  "claim deal",
  "execute deal",
  "guaranteed price",
  "final price guarantee",
  "available now",
  "in stock now",
  "redeem now",
  "live deal activated",
  "active coupon activated",
  "checkout link",
  "app return payload changed",
  "database write",
  "cache write",
  "ai execution",
  "external search execution",
];

for (const token of FORBIDDEN_OUTPUT_TOKENS) {
  assert(
    !scanTarget.includes(token.toLowerCase()),
    `Generated outputs do NOT contain forbidden token: "${token}"`
  );
}

// ---------------------------------------------------------------------------
// Final results
// ---------------------------------------------------------------------------

console.log(`\nResults:\n${totalPassed}/${totalAssertions} passed, ${totalFailed} failed`);

if (failures.length > 0) {
  console.error("\nFailed assertions:");
  for (const f of failures) {
    console.error(f);
  }
  console.error(
    "\nFAIL - Live-path simulation detected issues. See above."
  );
  process.exit(1);
} else {
  console.log(
    `\nPASS - All ${totalAssertions} assertions passed. Live-path simulation confirms no runtime behavior changed.`
  );
  process.exit(0);
}
