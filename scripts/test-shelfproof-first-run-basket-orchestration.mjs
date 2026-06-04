import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");

let passed = 0;
let failed = 0;

function pass(label) {
  passed += 1;
  process.stdout.write(`[PASS] ${label}\n`);
}

function fail(label, details) {
  failed += 1;
  process.stderr.write(`[FAIL] ${label}\n`);
  if (details) process.stderr.write(`       ${details}\n`);
}

function assert(label, condition, detailsIfFail) {
  if (condition) {
    pass(label);
  } else {
    fail(label, detailsIfFail);
  }
}

function readPlannerBlock(indexText) {
  const startMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_START";
  const endMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_END";
  const start = indexText.indexOf(startMarker);
  const end = indexText.indexOf(endMarker);
  if (start < 0 || end < 0 || end <= start) return "";
  return indexText.slice(start + startMarker.length, end);
}

function readSchemaVersionLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION\s*=\s*"[^"]+"\s*;/);
  return match ? match[0] : "";
}

function readCatalogBlock(indexText) {
  const startMarker = "const SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG = [";
  const start = indexText.indexOf(startMarker);
  if (start < 0) return "";

  const afterStart = indexText.slice(start + startMarker.length);
  const endMarker = "\n];";
  const endOffset = afterStart.indexOf(endMarker);
  if (endOffset < 0) return "";

  return `${startMarker}${afterStart.slice(0, endOffset)}${endMarker}`;
}

function loadPlannerExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  if (!plannerBlock || !schemaVersionLine || !catalogBlock) {
    return { error: "planner_block_not_found" };
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { info() {}, warn() {}, error() {}, log() {} },
  };

  const wrapper = `
const STATE_NAME_TO_ABBREVIATION = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
  illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA",
  maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK",
  oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN",
  texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC"
};
const STATE_ABBREVIATION_TO_NAME = Object.fromEntries(
  Object.entries(STATE_NAME_TO_ABBREVIATION).map(([name, abbr]) => [abbr, name.replace(/\\b\\w/g, (c) => c.toUpperCase())])
);
function normalizeText(value) {
  return String(value || "").trim();
}
${schemaVersionLine}
${catalogBlock}
${plannerBlock}
module.exports = {
  buildShelfProofFirstRunBasketDiscoveryPlan,
  planShelfProofFirstRunBasketQueries,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function flattenQueries(planResult) {
  const plans = Array.isArray(planResult?.plans) ? planResult.plans : [];
  return plans.flatMap((plan) => (Array.isArray(plan.queries) ? plan.queries : []));
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadPlannerExports(indexText);

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);

if (exportsObj.error) {
  fail("orchestration/planner block loadable", exportsObj.error);
} else {
  pass("orchestration/planner block loadable");
}

const buildPlan = exportsObj.buildShelfProofFirstRunBasketDiscoveryPlan;
const planQueries = exportsObj.planShelfProofFirstRunBasketQueries;

assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);

if (typeof buildPlan !== "function") {
  fail("buildShelfProofFirstRunBasketDiscoveryPlan exists", "missing function");
} else {
  pass("buildShelfProofFirstRunBasketDiscoveryPlan exists");

  const brockton = buildPlan({
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    locationName: "Brockton",
    city: "Brockton",
    state: "Massachusetts",
    nearbyStores: ["Market Basket"],
  });

  assert("mode diagnostics_only", brockton.mode === "diagnostics_only", `actual: ${brockton.mode}`);
  assert("user_facing_results_enabled false", brockton.user_facing_results_enabled === false, `actual: ${brockton.user_facing_results_enabled}`);
  assert("fetch_enabled false", brockton.fetch_enabled === false, `actual: ${brockton.fetch_enabled}`);
  assert("ai_enabled false", brockton.ai_enabled === false, `actual: ${brockton.ai_enabled}`);
  assert("cache_write_enabled false", brockton.cache_write_enabled === false, `actual: ${brockton.cache_write_enabled}`);
  assert("selected_intent_count uses capped defaults", Number.isFinite(brockton.selected_intent_count) && brockton.selected_intent_count <= 15, `actual: ${brockton.selected_intent_count}`);
  assert("query_count numeric", Number.isFinite(brockton.query_count) && brockton.query_count > 0, `actual: ${brockton.query_count}`);
  assert("store_anchor_count numeric", brockton.store_anchor_count === 1, `actual: ${brockton.store_anchor_count}`);

  const brocktonQueries = flattenQueries(brockton);
  assert(
    "brockton includes store-aware query",
    brocktonQueries.includes("Market Basket eggs weekly ad Brockton MA"),
    JSON.stringify(brocktonQueries.slice(0, 20)),
  );

  const noStorePlan = buildPlan({
    latitude: 29.7858,
    longitude: -95.8245,
    radiusMiles: 12,
    locationName: "Katy",
    city: "Katy",
    state: "TX",
    maxIntentCount: 5,
    maxQueriesPerIntent: 3,
    maxTotalQueries: 25,
  });

  const noStoreQueries = flattenQueries(noStorePlan);
  assert("no-store plan still has item/location queries", noStoreQueries.some((q) => q.includes("Katy TX") || q.includes("Katy Texas")), JSON.stringify(noStoreQueries));

  const gateKeys = new Set((Array.isArray(brockton.safety_gates) ? brockton.safety_gates : []).map((g) => g.gate_key));
  assert("gate source_url_http_https_required", gateKeys.has("source_url_http_https_required"), JSON.stringify([...gateKeys]));
  assert("gate merchant_store_business_anchor_required", gateKeys.has("merchant_store_business_anchor_required"), JSON.stringify([...gateKeys]));
  assert("gate item_intent_match_required", gateKeys.has("item_intent_match_required"), JSON.stringify([...gateKeys]));
  assert("gate verified_redeemable_location_required", gateKeys.has("verified_redeemable_location_required"), JSON.stringify([...gateKeys]));
  assert("gate radius_verified_required", gateKeys.has("radius_verified_required"), JSON.stringify([...gateKeys]));
  assert("gate distance_miles_within_radius_required", gateKeys.has("distance_miles_within_radius_required"), JSON.stringify([...gateKeys]));

  const diagnostics = brockton.diagnostics || {};
  assert("diagnostics no_fetch_attempted true", diagnostics.no_fetch_attempted === true, `actual: ${diagnostics.no_fetch_attempted}`);
  assert("diagnostics no_ai_called true", diagnostics.no_ai_called === true, `actual: ${diagnostics.no_ai_called}`);
  assert("diagnostics no_cache_write true", diagnostics.no_cache_write === true, `actual: ${diagnostics.no_cache_write}`);
  assert("diagnostics no_public_cards_returned true", diagnostics.no_public_cards_returned === true, `actual: ${diagnostics.no_public_cards_returned}`);
  assert("diagnostics planning_only true", diagnostics.planning_only === true, `actual: ${diagnostics.planning_only}`);
}

if (typeof planQueries === "function") {
  pass("planShelfProofFirstRunBasketQueries still exists");
} else {
  fail("planShelfProofFirstRunBasketQueries still exists", "missing planner helper");
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof first-run basket orchestration diagnostics-only checks passed.\n");
