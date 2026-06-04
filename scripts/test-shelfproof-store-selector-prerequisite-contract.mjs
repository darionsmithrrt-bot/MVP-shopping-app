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

function readCatalogLookupLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP\s*=\s*new\s+Map\([\s\S]*?\);/);
  return match ? match[0] : "";
}

function readFunctionText(indexText, functionName) {
  const marker = `function ${functionName}(`;
  const start = indexText.indexOf(marker);
  if (start < 0) return "";
  const rest = indexText.slice(start);
  const nextMarkerIndex = rest.indexOf("\nfunction ", marker.length);
  if (nextMarkerIndex < 0) return rest;
  return rest.slice(0, nextMarkerIndex);
}

function loadContractExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  const lookupLine = readCatalogLookupLine(indexText);
  if (!plannerBlock || !schemaVersionLine || !catalogBlock || !lookupLine) {
    return { error: "planner_contract_block_not_found" };
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { info() {}, warn() {}, error() {}, log() {} },
    URL,
    Date,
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
${lookupLine}
${plannerBlock}
module.exports = {
  classifyShelfProofSourceReadabilityForContract,
  classifyShelfProofSourceRegistryStrategyForContract,
  buildShelfProofJsStoreSelectorStrategyForContract,
  buildShelfProofStoreSelectorPrerequisiteModelForContract,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);
const prerequisiteFnText = readFunctionText(indexText, "buildShelfProofStoreSelectorPrerequisiteModelForContract");

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);
assert(
  "ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE remains false",
  /const\s+ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE changed",
);

if (exportsObj.error) {
  fail("store-selector prerequisite block loadable", exportsObj.error);
} else {
  pass("store-selector prerequisite block loadable");
}

const readabilityClassifier = exportsObj.classifyShelfProofSourceReadabilityForContract;
const registryClassifier = exportsObj.classifyShelfProofSourceRegistryStrategyForContract;
const strategyBuilder = exportsObj.buildShelfProofJsStoreSelectorStrategyForContract;
const prerequisiteBuilder = exportsObj.buildShelfProofStoreSelectorPrerequisiteModelForContract;

assert("classifyShelfProofSourceReadabilityForContract exists", typeof readabilityClassifier === "function", "missing readability function");
assert("classifyShelfProofSourceRegistryStrategyForContract exists", typeof registryClassifier === "function", "missing registry function");
assert("buildShelfProofJsStoreSelectorStrategyForContract exists", typeof strategyBuilder === "function", "missing strategy function");
assert("buildShelfProofStoreSelectorPrerequisiteModelForContract exists", typeof prerequisiteBuilder === "function", "missing prerequisite model function");

assert("prerequisite function text is present", Boolean(prerequisiteFnText), "prerequisite function text missing");
assert("prerequisite function has no fetch() calls", !/\bfetch\s*\(/.test(prerequisiteFnText), "fetch() usage detected");
assert("prerequisite function has no Supabase usage", !/\bsupabase\b/i.test(prerequisiteFnText), "supabase usage detected");
assert("prerequisite function has no Deno.env usage", !/Deno\.env/i.test(prerequisiteFnText), "Deno.env usage detected");
assert("prerequisite function has no AI invocation", !/openai|anthropic|gemini|llm/i.test(prerequisiteFnText), "AI call-like token detected");

if (
  typeof readabilityClassifier === "function"
  && typeof registryClassifier === "function"
  && typeof strategyBuilder === "function"
  && typeof prerequisiteBuilder === "function"
) {
  const hebMissingStoreSource = {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    store_id: "",
    store_address: "",
    city: "Katy",
    state: "TX",
    latitude: 29.7858,
    longitude: -95.8245,
    radiusMiles: 10,
    item_intent_key: "ground_beef",
    session_strategy_declared: false,
    selected_store_confirmed: false,
  };
  const hebMissingReadability = {
    readability_class: "thin_html_shell",
    likely_js_shell: true,
    recommended_next_action: "needs_js_render_strategy",
  };
  const hebMissingRegistry = registryClassifier(hebMissingStoreSource, hebMissingReadability);
  const hebMissingStrategy = strategyBuilder(hebMissingStoreSource, hebMissingRegistry, hebMissingReadability);
  const hebMissingPlan = prerequisiteBuilder(hebMissingStoreSource, hebMissingStrategy, hebMissingReadability);

  assert("H-E-B missing store id model type js or store prerequisite", ["js_shell_prerequisites_required", "store_selector_prerequisites_required"].includes(hebMissingPlan.prerequisite_model_type), `actual: ${hebMissingPlan.prerequisite_model_type}`);
  assert("H-E-B missing store prerequisites incomplete", hebMissingPlan.prerequisites_complete === false, JSON.stringify(hebMissingPlan));
  assert("H-E-B missing store_id flagged", hebMissingPlan.missing_prerequisites.includes("store_id_present") || hebMissingPlan.missing_prerequisites.includes("selected_store_confirmed"), JSON.stringify(hebMissingPlan));
  assert("H-E-B missing store blocks future probes", hebMissingPlan.allowed_for_future_store_selector_probe === false && hebMissingPlan.allowed_for_future_js_render_probe === false, JSON.stringify(hebMissingPlan));

  const hebCompleteSource = {
    ...hebMissingStoreSource,
    store_id: "heb-katy-1234",
    store_address: "5701 4th St, Katy, TX 77493",
    session_strategy_declared: true,
    selected_store_confirmed: true,
  };
  const hebCompleteRegistry = registryClassifier(hebCompleteSource, hebMissingReadability);
  const hebCompleteStrategy = strategyBuilder(hebCompleteSource, hebCompleteRegistry, hebMissingReadability);
  const hebCompletePlan = prerequisiteBuilder(hebCompleteSource, hebCompleteStrategy, hebMissingReadability);

  assert("H-E-B complete store context can complete prerequisites", hebCompletePlan.prerequisites_complete === true, JSON.stringify(hebCompletePlan));
  assert("H-E-B complete store remains planning-only no execution", hebCompletePlan.would_fetch === false && hebCompletePlan.would_set_cookies === false && hebCompletePlan.would_render_js === false, JSON.stringify(hebCompletePlan));

  const safewayMissingSource = {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "Safeway",
    store_name: "",
    store_id: "",
    store_address: "",
    city: "",
    state: "",
    latitude: null,
    longitude: null,
    radiusMiles: null,
    item_intent_key: "laundry_detergent",
    session_strategy_declared: false,
    selected_store_confirmed: false,
  };
  const safewayReadability = {
    readability_class: "store_selector_required",
    likely_store_selector_required: true,
    recommended_next_action: "needs_store_selector_strategy",
  };
  const safewayMissingRegistry = registryClassifier(safewayMissingSource, safewayReadability);
  const safewayMissingStrategy = strategyBuilder(safewayMissingSource, safewayMissingRegistry, safewayReadability);
  const safewayMissingPlan = prerequisiteBuilder(safewayMissingSource, safewayMissingStrategy, safewayReadability);

  assert("Safeway missing context requires store selector prerequisites", ["store_selector_prerequisites_required", "manual_confirmation_required"].includes(safewayMissingPlan.prerequisite_model_type), `actual: ${safewayMissingPlan.prerequisite_model_type}`);
  assert("Safeway missing context blocks future store selector probe", safewayMissingPlan.allowed_for_future_store_selector_probe === false, JSON.stringify(safewayMissingPlan));
  assert("Safeway missing context has missing prerequisites", safewayMissingPlan.missing_prerequisites.length > 0, JSON.stringify(safewayMissingPlan));

  const safewayCompleteSource = {
    ...safewayMissingSource,
    store_name: "Safeway Alexandria",
    store_id: "safeway-alx-001",
    store_address: "3526 King St, Alexandria, VA 22302",
    city: "Alexandria",
    state: "VA",
    latitude: 38.8215,
    longitude: -77.1004,
    radiusMiles: 25,
    session_strategy_declared: true,
    selected_store_confirmed: true,
  };
  const safewayCompleteRegistry = registryClassifier(safewayCompleteSource, safewayReadability);
  const safewayCompleteStrategy = strategyBuilder(safewayCompleteSource, safewayCompleteRegistry, safewayReadability);
  const safewayCompletePlan = prerequisiteBuilder(safewayCompleteSource, safewayCompleteStrategy, safewayReadability);

  assert("Safeway complete context prerequisites complete", safewayCompletePlan.prerequisites_complete === true, JSON.stringify(safewayCompletePlan));
  assert("Safeway complete context may allow future store selector probe", safewayCompletePlan.allowed_for_future_store_selector_probe === true, JSON.stringify(safewayCompletePlan));
  assert("Safeway complete context no execution flags", safewayCompletePlan.would_fetch === false && safewayCompletePlan.would_set_cookies === false, JSON.stringify(safewayCompletePlan));

  const staticSource = {
    source_family: "market_basket",
    source_url: "https://www.marketbasket.com/weekly-ad/brockton",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    city: "Brockton",
    state: "MA",
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    item_intent_key: "eggs",
  };
  const staticReadability = {
    readability_class: "static_readable_html",
    likely_static_html: true,
    recommended_next_action: "attempt_parser_fixture",
  };
  const staticRegistry = registryClassifier(staticSource, staticReadability);
  const staticStrategy = strategyBuilder(staticSource, staticRegistry, staticReadability);
  const staticPlan = prerequisiteBuilder(staticSource, staticStrategy, staticReadability);

  assert("Static readable source does not require store selector prerequisites", staticPlan.prerequisite_model_type === "static_parser_no_store_selector_required", `actual: ${staticPlan.prerequisite_model_type}`);
  assert("Static readable source allows static parser", staticPlan.allowed_for_static_parser === true, JSON.stringify(staticPlan));

  const blockedSource = {
    source_family: "kta",
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_name: "KTA Weekly Savings",
    source_type: "weekly_ad",
    merchant_name: "KTA",
    item_intent_key: "eggs",
  };
  const blockedReadability = {
    readability_class: "blocked_or_private",
    likely_private_or_blocked: true,
    recommended_next_action: "do_not_probe_again_simple_get",
  };
  const blockedRegistry = registryClassifier(blockedSource, blockedReadability);
  const blockedStrategy = strategyBuilder(blockedSource, blockedRegistry, blockedReadability);
  const blockedPlan = prerequisiteBuilder(blockedSource, blockedStrategy, blockedReadability);

  assert("Blocked/private source excluded", blockedPlan.prerequisite_model_type === "excluded_blocked_private_source", `actual: ${blockedPlan.prerequisite_model_type}`);
  assert("Blocked/private source has no future probes allowed", blockedPlan.allowed_for_future_store_selector_probe === false && blockedPlan.allowed_for_future_js_render_probe === false && blockedPlan.allowed_for_future_api_discovery === false, JSON.stringify(blockedPlan));

  const apiSource = {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    city: "Katy",
    state: "TX",
    latitude: 29.7858,
    longitude: -95.8245,
    radiusMiles: 10,
    item_intent_key: "ground_beef",
    session_strategy_declared: false,
  };
  const apiReadability = {
    readability_class: "api_backed_candidate",
    likely_api_backed: true,
    recommended_next_action: "needs_api_endpoint_research",
  };
  const apiRegistry = registryClassifier(apiSource, apiReadability);
  const apiStrategy = strategyBuilder(apiSource, apiRegistry, apiReadability);
  const apiPlan = prerequisiteBuilder(apiSource, apiStrategy, apiReadability);

  assert("API-backed source requires API discovery prerequisites", apiPlan.prerequisite_model_type === "api_discovery_prerequisites_required", `actual: ${apiPlan.prerequisite_model_type}`);
  assert("API-backed source API discovery blocked until prerequisites complete", apiPlan.allowed_for_future_api_discovery === false, JSON.stringify(apiPlan));

  const unknownSource = {
    source_family: "unknown",
    source_url: "",
    source_domain: "",
    source_name: "Unknown Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "",
    item_intent_key: "eggs",
  };
  const unknownReadability = {
    readability_class: "unknown_unusable",
    recommended_next_action: "manual_source_url_confirmation_required",
  };
  const unknownRegistry = registryClassifier(unknownSource, unknownReadability);
  const unknownStrategy = strategyBuilder(unknownSource, unknownRegistry, unknownReadability);
  const unknownPlan = prerequisiteBuilder(unknownSource, unknownStrategy, unknownReadability);

  assert(
    "Unknown source requires manual confirmation or unknown prerequisite state",
    unknownPlan.prerequisite_model_type === "manual_confirmation_required" || unknownPlan.prerequisite_model_type === "unknown_prerequisite_state",
    `actual: ${unknownPlan.prerequisite_model_type}`,
  );

  const deterministicA = prerequisiteBuilder(safewayCompleteSource, safewayCompleteStrategy, safewayReadability);
  const deterministicB = prerequisiteBuilder(safewayCompleteSource, safewayCompleteStrategy, safewayReadability);
  assert("Prerequisite model deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "prerequisite output changed between runs");

  const allResults = [
    hebMissingPlan,
    hebCompletePlan,
    safewayMissingPlan,
    safewayCompletePlan,
    staticPlan,
    blockedPlan,
    apiPlan,
    unknownPlan,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} safe_for_public_output false`, result.safe_for_public_output === false, `actual: ${result.safe_for_public_output}`);
    assert(`case ${id} would_fetch false`, result.would_fetch === false, `actual: ${result.would_fetch}`);
    assert(`case ${id} would_render_js false`, result.would_render_js === false, `actual: ${result.would_render_js}`);
    assert(`case ${id} would_set_cookies false`, result.would_set_cookies === false, `actual: ${result.would_set_cookies}`);
    assert(`case ${id} would_call_ai false`, result.would_call_ai === false, `actual: ${result.would_call_ai}`);
    assert(`case ${id} would_write_cache false`, result.would_write_cache === false, `actual: ${result.would_write_cache}`);
    assert(`case ${id} would_write_database false`, result.would_write_database === false, `actual: ${result.would_write_database}`);
    assert(`case ${id} would_return_public_cards false`, result.would_return_public_cards === false, `actual: ${result.would_return_public_cards}`);
    assert(`case ${id} diagnostics no_fetch_attempted true`, result?.diagnostics?.no_fetch_attempted === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_network_called true`, result?.diagnostics?.no_network_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_ai_called true`, result?.diagnostics?.no_ai_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_cookie_set true`, result?.diagnostics?.no_cookie_set === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_cache_write true`, result?.diagnostics?.no_cache_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_database_write true`, result?.diagnostics?.no_database_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_public_cards_returned true`, result?.diagnostics?.no_public_cards_returned === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} planning_only true`, result?.diagnostics?.planning_only === true, JSON.stringify(result?.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof store selector prerequisite contract checks passed.\n");
