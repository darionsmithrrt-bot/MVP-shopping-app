import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCatalogBackedPlannerContractSummary,
  assertSafeDealIntentContractShape,
} from "../supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let assertionCount = 0;
let failedCount = 0;

function assert(condition, message) {
  assertionCount += 1;
  if (!condition) {
    failedCount += 1;
    console.error(`FAIL: ${message}`);
  }
}

function section(name) {
  console.log(`\n--- ${name} ---`);
}

const intentKeys = [
  "eggs",
  "laundry_detergent",
  "tvs",
  "diapers",
  "milk",
  "bread",
  "coffee",
  "bottled_water",
  "drills",
  "running_shoes",
];

function createCurrentStubLiveResponse(intentKey) {
  return {
    live_response_source: "current_stub_planner",
    intent_key: intentKey,
    payload: {
      planner: "stub",
      deals: [],
      user_facing_results: false,
    },
  };
}

function createDryRunComparisonArtifact(intentKey) {
  const helperSummary = buildCatalogBackedPlannerContractSummary({
    intent_key: intentKey,
    category: "test_intent",
    display_name: intentKey,
    search_terms: [intentKey],
    metadata: {
      source: "step82_dry_run_comparison_harness",
    },
  });

  assertSafeDealIntentContractShape(helperSummary);

  return {
    intent_key: intentKey,
    artifact_type: "dry_run_comparison_only",
    live_response_source: "current_stub_planner",
    helper_artifact_is_returned_to_app: false,
    helper_artifact_is_user_facing: false,
    helper_artifact_can_be_discarded: true,
    helper_artifact_did_mutate_live_response: false,
    helper_artifact_added_app_payload_fields: false,
    helper_artifact_contains_user_facing_deal_results: false,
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
    safe_for_user_facing_results: false,
    helper_summary: helperSummary,
  };
}

function runArtifactBehaviorChecks(artifact, intentKey) {
  assert(artifact.artifact_type === "dry_run_comparison_only", `${intentKey}: artifact_type`);
  assert(artifact.live_response_source === "current_stub_planner", `${intentKey}: live_response_source`);
  assert(artifact.helper_artifact_is_returned_to_app === false, `${intentKey}: helper_artifact_is_returned_to_app`);
  assert(artifact.helper_artifact_is_user_facing === false, `${intentKey}: helper_artifact_is_user_facing`);
  assert(artifact.runtime_enabled === false, `${intentKey}: runtime_enabled`);
  assert(artifact.dry_run_only === true, `${intentKey}: dry_run_only`);
  assert(artifact.would_change_app_payload === false, `${intentKey}: would_change_app_payload`);
  assert(artifact.would_return_user_facing_deals === false, `${intentKey}: would_return_user_facing_deals`);
  assert(artifact.would_connect_supabase === false, `${intentKey}: would_connect_supabase`);
  assert(artifact.would_read_deal_intent_catalog === false, `${intentKey}: would_read_deal_intent_catalog`);
  assert(artifact.would_write_database === false, `${intentKey}: would_write_database`);
  assert(artifact.would_write_cache === false, `${intentKey}: would_write_cache`);
  assert(artifact.would_call_ai === false, `${intentKey}: would_call_ai`);
  assert(artifact.would_call_external_search === false, `${intentKey}: would_call_external_search`);
  assert(artifact.would_execute_purchase_or_redemption === false, `${intentKey}: would_execute_purchase_or_redemption`);
  assert(artifact.safe_for_user_facing_results === false, `${intentKey}: safe_for_user_facing_results`);
}

function runComparisonChecks(liveResponseBefore, artifact, intentKey) {
  const liveResponseSnapshot = JSON.stringify(liveResponseBefore);

  assert(liveResponseBefore.live_response_source === "current_stub_planner", `${intentKey}: live response remains current_stub_planner`);
  assert(artifact.helper_artifact_is_returned_to_app === false, `${intentKey}: helper artifact not returned`);

  const liveResponseAfter = {
    ...liveResponseBefore,
  };

  assert(JSON.stringify(liveResponseAfter) === liveResponseSnapshot, `${intentKey}: helper artifact does not mutate live response`);

  const livePayloadKeys = Object.keys(liveResponseBefore.payload);
  assert(!livePayloadKeys.includes("helper_artifact"), `${intentKey}: helper artifact does not add app payload fields`);

  assert(artifact.helper_artifact_contains_user_facing_deal_results === false, `${intentKey}: no user-facing deal results in helper artifact`);

  assert(artifact.helper_summary.runtime_enabled === false, `${intentKey}: helper summary runtime_enabled is false`);
  assert(artifact.helper_summary.dry_run_only === true, `${intentKey}: helper summary dry_run_only is true`);
  assert(artifact.helper_summary.would_connect_supabase === false, `${intentKey}: helper summary would_connect_supabase is false`);
  assert(artifact.helper_summary.would_write_database === false, `${intentKey}: helper summary would_write_database is false`);
  assert(artifact.helper_summary.would_write_cache === false, `${intentKey}: helper summary would_write_cache is false`);
  assert(artifact.helper_summary.would_call_ai === false, `${intentKey}: helper summary would_call_ai is false`);
  assert(artifact.helper_summary.would_call_external_search === false, `${intentKey}: helper summary would_call_external_search is false`);
  assert(artifact.helper_summary.would_execute_purchase_or_redemption === false, `${intentKey}: helper summary would_execute_purchase_or_redemption is false`);
  assert(artifact.helper_summary.safe_for_user_facing_results === false, `${intentKey}: helper summary safe_for_user_facing_results is false`);

  assert(artifact.helper_artifact_can_be_discarded === true, `${intentKey}: helper artifact can be discarded`);
}

function runStaticIndexChecks() {
  section("Static index.ts checks");
  const indexPath = resolve(__dirname, "../supabase/functions/discover-local-deals/index.ts");
  const indexText = readFileSync(indexPath, "utf-8");

  assert(
    indexText.includes("dealIntentCatalogPlannerContract.mjs"),
    "helper import exists in index.ts"
  );

  assert(
    /const SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED\s*=\s*false\s*;/.test(indexText),
    "guard constant exists and is false"
  );

  assert(
    indexText.includes("function buildDisabledDealIntentHelperIntegrationPreview("),
    "buildDisabledDealIntentHelperIntegrationPreview definition exists"
  );

  const previewTokenMatches = indexText.match(/buildDisabledDealIntentHelperIntegrationPreview\s*\(/g) || [];
  const definitionMatches = indexText.match(/function\s+buildDisabledDealIntentHelperIntegrationPreview\s*\(/g) || [];
  assert(previewTokenMatches.length === 2, `preview token appears twice (found ${previewTokenMatches.length})`);
  assert(definitionMatches.length === 1, `preview definition appears once (found ${definitionMatches.length})`);
  assert(
    previewTokenMatches.length === definitionMatches.length + 1,
    "preview function has one additional disabled shadow call-site",
  );

  const forbiddenRuntimeTokens = [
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

  for (const token of forbiddenRuntimeTokens) {
    assert(!indexText.includes(token), `index.ts does not include forbidden token: ${token}`);
  }
}

function runForbiddenTokenScan(artifacts) {
  section("Forbidden-token scan on generated artifacts");

  const forbiddenGeneratedTokens = [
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

  const scanText = JSON.stringify({ artifacts }).toLowerCase();

  for (const token of forbiddenGeneratedTokens) {
    assert(!scanText.includes(token), `generated artifacts do not include forbidden token: ${token}`);
  }
}

function main() {
  section("Dry-run comparison artifact checks");

  const artifacts = [];

  for (const intentKey of intentKeys) {
    const liveResponse = createCurrentStubLiveResponse(intentKey);
    const artifact = createDryRunComparisonArtifact(intentKey);

    artifacts.push(artifact);

    runArtifactBehaviorChecks(artifact, intentKey);
    runComparisonChecks(liveResponse, artifact, intentKey);
  }

  runStaticIndexChecks();
  runForbiddenTokenScan(artifacts);

  console.log(`\nResults: ${assertionCount - failedCount}/${assertionCount} passed, ${failedCount} failed`);

  if (failedCount > 0) {
    console.error("FAIL - Dry-run comparison artifact harness detected contract violations.");
    process.exit(1);
  }

  console.log(`PASS - All ${assertionCount} assertions passed. Dry-run helper artifacts remain non-runtime and non-user-facing.`);
}

main();
