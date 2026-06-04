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
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function runCase(strategyBuilder, sourceInput, registryResult, readabilityResult) {
  return strategyBuilder(sourceInput, registryResult, readabilityResult);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);
const strategyFnText = readFunctionText(indexText, "buildShelfProofJsStoreSelectorStrategyForContract");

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
  fail("js/store-selector strategy block loadable", exportsObj.error);
} else {
  pass("js/store-selector strategy block loadable");
}

const readabilityClassifier = exportsObj.classifyShelfProofSourceReadabilityForContract;
const registryClassifier = exportsObj.classifyShelfProofSourceRegistryStrategyForContract;
const strategyBuilder = exportsObj.buildShelfProofJsStoreSelectorStrategyForContract;

assert("classifyShelfProofSourceReadabilityForContract exists", typeof readabilityClassifier === "function", "missing readability function");
assert("classifyShelfProofSourceRegistryStrategyForContract exists", typeof registryClassifier === "function", "missing registry function");
assert("buildShelfProofJsStoreSelectorStrategyForContract exists", typeof strategyBuilder === "function", "missing js/store strategy function");

assert("strategy function text is present", Boolean(strategyFnText), "strategy function text missing");
assert("strategy function has no fetch() calls", !/\bfetch\s*\(/.test(strategyFnText), "fetch() usage detected");
assert("strategy function has no Supabase usage", !/\bsupabase\b/i.test(strategyFnText), "supabase usage detected");
assert("strategy function has no Deno.env usage", !/Deno\.env/i.test(strategyFnText), "Deno.env usage detected");
assert("strategy function has no AI invocation", !/openai|anthropic|gemini|llm/i.test(strategyFnText), "AI call-like token detected");

if (
  typeof readabilityClassifier === "function"
  && typeof registryClassifier === "function"
  && typeof strategyBuilder === "function"
) {
  const hebSource = {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    item_intent_key: "ground_beef",
    city: "Katy",
    state: "TX",
    locationName: "Katy",
    radiusMiles: 10,
  };
  const hebReadability = {
    readability_class: "thin_html_shell",
    likely_js_shell: true,
    recommended_next_action: "needs_js_render_strategy",
  };
  const hebRegistry = registryClassifier(hebSource, hebReadability);
  const hebPlan = runCase(strategyBuilder, hebSource, hebRegistry, hebReadability);

  assert("H-E-B thin shell maps to JS strategy mode", ["js_render_strategy_design_required", "js_and_store_selector_strategy_required"].includes(hebPlan.strategy_mode), `actual: ${hebPlan.strategy_mode}`);
  assert("H-E-B thin shell js_strategy_required true", hebPlan.js_strategy_required === true, JSON.stringify(hebPlan));
  assert("H-E-B thin shell disallows simple GET retry", hebPlan.allowed_for_simple_get_retry === false, JSON.stringify(hebPlan));
  assert("H-E-B thin shell static parser disallowed", hebPlan.allowed_for_static_parser === false, JSON.stringify(hebPlan));

  const safewaySource = {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "Safeway",
    store_name: "",
    item_intent_key: "laundry_detergent",
    city: "Alexandria",
    state: "VA",
    locationName: "Alexandria",
    radiusMiles: 25,
  };
  const safewayReadability = {
    readability_class: "store_selector_required",
    likely_store_selector_required: true,
    recommended_next_action: "needs_store_selector_strategy",
  };
  const safewayRegistry = registryClassifier(safewaySource, safewayReadability);
  const safewayPlan = runCase(strategyBuilder, safewaySource, safewayRegistry, safewayReadability);

  assert("Safeway store-selector maps to store-selector strategy mode", safewayPlan.strategy_mode === "store_selector_strategy_design_required", `actual: ${safewayPlan.strategy_mode}`);
  assert("Safeway store-selector strategy required true", safewayPlan.store_selector_strategy_required === true, JSON.stringify(safewayPlan));
  assert("Safeway required_store_context populated", Array.isArray(safewayPlan.required_store_context) && safewayPlan.required_store_context.length > 0, JSON.stringify(safewayPlan));
  assert("Safeway required_location_context populated", Array.isArray(safewayPlan.required_location_context) && safewayPlan.required_location_context.length > 0, JSON.stringify(safewayPlan));
  assert("Safeway simple GET retry disallowed", safewayPlan.allowed_for_simple_get_retry === false, JSON.stringify(safewayPlan));

  const staticSource = {
    source_family: "market_basket",
    source_url: "https://www.marketbasket.com/weekly-ad/brockton",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    item_intent_key: "eggs",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  };
  const staticReadability = {
    readability_class: "static_readable_html",
    likely_static_html: true,
    recommended_next_action: "attempt_parser_fixture",
  };
  const staticRegistry = registryClassifier(staticSource, staticReadability);
  const staticPlan = runCase(strategyBuilder, staticSource, staticRegistry, staticReadability);

  assert("Static readable maps to static parser already preferred", staticPlan.strategy_mode === "static_parser_already_preferred", `actual: ${staticPlan.strategy_mode}`);
  assert("Static readable static parser allowed", staticPlan.allowed_for_static_parser === true, JSON.stringify(staticPlan));
  assert("Static readable JS strategy not required", staticPlan.js_strategy_required === false, JSON.stringify(staticPlan));
  assert("Static readable store-selector strategy not required", staticPlan.store_selector_strategy_required === false, JSON.stringify(staticPlan));

  const blockedSource = {
    source_family: "kta",
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_name: "KTA Weekly Savings",
    source_type: "weekly_ad",
    merchant_name: "KTA",
    item_intent_key: "eggs",
    city: "Kailua-Kona",
    state: "HI",
    locationName: "Kailua-Kona",
    radiusMiles: 25,
  };
  const blockedReadability = {
    readability_class: "blocked_or_private",
    likely_private_or_blocked: true,
    recommended_next_action: "do_not_probe_again_simple_get",
  };
  const blockedRegistry = registryClassifier(blockedSource, blockedReadability);
  const blockedPlan = runCase(strategyBuilder, blockedSource, blockedRegistry, blockedReadability);

  assert("Blocked/private source maps to exclusion strategy mode", blockedPlan.strategy_mode === "exclude_private_or_blocked_source", `actual: ${blockedPlan.strategy_mode}`);
  assert("Blocked/private source excluded", blockedPlan.source_should_be_excluded === true, JSON.stringify(blockedPlan));
  assert("Blocked/private source disallows future JS probe", blockedPlan.allowed_for_future_js_render_probe === false, JSON.stringify(blockedPlan));
  assert("Blocked/private source disallows future store-selector probe", blockedPlan.allowed_for_future_store_selector_probe === false, JSON.stringify(blockedPlan));
  assert("Blocked/private source disallows future API discovery", blockedPlan.allowed_for_future_api_discovery === false, JSON.stringify(blockedPlan));

  const apiSource = {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    item_intent_key: "ground_beef",
    city: "Katy",
    state: "TX",
    locationName: "Katy",
    radiusMiles: 10,
  };
  const apiReadability = {
    readability_class: "api_backed_candidate",
    likely_api_backed: true,
    recommended_next_action: "needs_api_endpoint_research",
  };
  const apiRegistry = registryClassifier(apiSource, apiReadability);
  const apiPlan = runCase(strategyBuilder, apiSource, apiRegistry, apiReadability);

  assert("API-backed source maps to API endpoint research mode", apiPlan.strategy_mode === "api_endpoint_research_required", `actual: ${apiPlan.strategy_mode}`);
  assert("API-backed source api_endpoint_research_required true", apiPlan.api_endpoint_research_required === true, JSON.stringify(apiPlan));
  assert("API-backed source does not allow simple GET retry", apiPlan.allowed_for_simple_get_retry === false, JSON.stringify(apiPlan));

  const unknownSource = {
    source_family: "unknown",
    source_url: "",
    source_domain: "",
    source_name: "Unverified Source",
    source_type: "weekly_ad",
    merchant_name: "",
    store_name: "",
    item_intent_key: "eggs",
    city: "",
    state: "",
    locationName: "",
    radiusMiles: null,
  };
  const unknownReadability = {
    readability_class: "unknown_unusable",
    recommended_next_action: "manual_source_url_confirmation_required",
  };
  const unknownRegistry = registryClassifier(unknownSource, unknownReadability);
  const unknownPlan = runCase(strategyBuilder, unknownSource, unknownRegistry, unknownReadability);

  assert(
    "Unknown source maps to manual confirmation or unknown-not-ready mode",
    unknownPlan.strategy_mode === "manual_source_confirmation_required" || unknownPlan.strategy_mode === "unknown_strategy_not_ready",
    `actual: ${unknownPlan.strategy_mode}`,
  );
  assert("Unknown source manual confirmation required", unknownPlan.manual_source_confirmation_required === true, JSON.stringify(unknownPlan));

  const deterministicRegistryA = registryClassifier(safewaySource, safewayReadability);
  const deterministicRegistryB = registryClassifier(safewaySource, safewayReadability);
  assert("Source registry decision deterministic", JSON.stringify(deterministicRegistryA) === JSON.stringify(deterministicRegistryB), "registry decision changed between runs");

  const deterministicA = runCase(strategyBuilder, safewaySource, deterministicRegistryA, safewayReadability);
  const deterministicB = runCase(strategyBuilder, safewaySource, deterministicRegistryB, safewayReadability);
  assert("JS/store-selector strategy output deterministic", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "strategy output changed between runs");

  const allPlans = [
    hebPlan,
    safewayPlan,
    staticPlan,
    blockedPlan,
    apiPlan,
    unknownPlan,
  ];

  for (const [index, plan] of allPlans.entries()) {
    const id = index + 1;
    assert(`case ${id} safe_for_public_output false`, plan.safe_for_public_output === false, `actual: ${plan.safe_for_public_output}`);
    assert(`case ${id} would_fetch false`, plan.would_fetch === false, `actual: ${plan.would_fetch}`);
    assert(`case ${id} would_render_js false`, plan.would_render_js === false, `actual: ${plan.would_render_js}`);
    assert(`case ${id} would_call_ai false`, plan.would_call_ai === false, `actual: ${plan.would_call_ai}`);
    assert(`case ${id} would_write_cache false`, plan.would_write_cache === false, `actual: ${plan.would_write_cache}`);
    assert(`case ${id} would_write_database false`, plan.would_write_database === false, `actual: ${plan.would_write_database}`);
    assert(`case ${id} would_return_public_cards false`, plan.would_return_public_cards === false, `actual: ${plan.would_return_public_cards}`);
    assert(`case ${id} diagnostics no_fetch_attempted true`, plan?.diagnostics?.no_fetch_attempted === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} diagnostics no_network_called true`, plan?.diagnostics?.no_network_called === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} diagnostics no_ai_called true`, plan?.diagnostics?.no_ai_called === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} diagnostics no_cache_write true`, plan?.diagnostics?.no_cache_write === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} diagnostics no_database_write true`, plan?.diagnostics?.no_database_write === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} diagnostics no_public_cards_returned true`, plan?.diagnostics?.no_public_cards_returned === true, JSON.stringify(plan?.diagnostics));
    assert(`case ${id} planning_only true`, plan?.diagnostics?.planning_only === true, JSON.stringify(plan?.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof JS/store-selector strategy contract checks passed.\n");
