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
  buildShelfProofApiEndpointDiscoveryPlanForContract,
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
const discoveryFnText = readFunctionText(indexText, "buildShelfProofApiEndpointDiscoveryPlanForContract");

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
  fail("api discovery block loadable", exportsObj.error);
} else {
  pass("api discovery block loadable");
}

const readabilityClassifier = exportsObj.classifyShelfProofSourceReadabilityForContract;
const registryClassifier = exportsObj.classifyShelfProofSourceRegistryStrategyForContract;
const strategyBuilder = exportsObj.buildShelfProofJsStoreSelectorStrategyForContract;
const prerequisiteBuilder = exportsObj.buildShelfProofStoreSelectorPrerequisiteModelForContract;
const discoveryBuilder = exportsObj.buildShelfProofApiEndpointDiscoveryPlanForContract;

assert("readability classifier exists", typeof readabilityClassifier === "function", "missing readability function");
assert("registry classifier exists", typeof registryClassifier === "function", "missing registry function");
assert("strategy helper exists", typeof strategyBuilder === "function", "missing strategy function");
assert("prerequisite helper exists", typeof prerequisiteBuilder === "function", "missing prerequisite function");
assert("api discovery helper exists", typeof discoveryBuilder === "function", "missing api discovery function");

assert("api discovery function text is present", Boolean(discoveryFnText), "api discovery function text missing");
assert("api discovery function has no fetch() calls", !/\bfetch\s*\(/.test(discoveryFnText), "fetch() usage detected");
assert("api discovery function has no Supabase usage", !/\bsupabase\b/i.test(discoveryFnText), "supabase usage detected");
assert("api discovery function has no Deno.env usage", !/Deno\.env/i.test(discoveryFnText), "Deno.env usage detected");
assert("api discovery function has no AI invocation", !/openai|anthropic|gemini|llm/i.test(discoveryFnText), "AI call-like token detected");

if (
  typeof readabilityClassifier === "function"
  && typeof registryClassifier === "function"
  && typeof strategyBuilder === "function"
  && typeof prerequisiteBuilder === "function"
  && typeof discoveryBuilder === "function"
) {
  const hebApiCompleteSource = {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    store_id: "heb-katy-1234",
    store_address: "5701 4th St, Katy, TX 77493",
    city: "Katy",
    state: "TX",
    latitude: 29.7858,
    longitude: -95.8245,
    radiusMiles: 10,
    item_intent_key: "ground_beef",
    session_strategy_declared: true,
    selected_store_confirmed: true,
    preview_text: "weeklyAd endpoint /api/weekly-ad offers storeId postalCode",
    raw_html_preview: "<script>window.__APOLLO_STATE__={};</script><script>__NEXT_DATA__</script>",
  };
  const hebApiCompleteReadability = {
    readability_class: "api_backed_candidate",
    likely_api_backed: true,
    likely_js_shell: true,
  };
  const hebApiCompleteRegistry = registryClassifier(hebApiCompleteSource, hebApiCompleteReadability);
  const hebApiCompleteStrategy = strategyBuilder(hebApiCompleteSource, hebApiCompleteRegistry, hebApiCompleteReadability);
  const hebApiCompletePrereq = prerequisiteBuilder(hebApiCompleteSource, hebApiCompleteStrategy, hebApiCompleteReadability);
  const hebApiCompleteDiscovery = discoveryBuilder(hebApiCompleteSource, hebApiCompleteReadability, hebApiCompleteRegistry, hebApiCompletePrereq);

  assert("H-E-B API-backed complete context mode is hints or ready-later", ["api_endpoint_hints_detected", "api_discovery_ready_later_but_disabled"].includes(hebApiCompleteDiscovery.api_discovery_mode), `actual: ${hebApiCompleteDiscovery.api_discovery_mode}`);
  assert("H-E-B API-backed complete context allowed later true", hebApiCompleteDiscovery.endpoint_discovery_allowed_later === true, JSON.stringify(hebApiCompleteDiscovery));
  assert("H-E-B API-backed discovery now disabled", hebApiCompleteDiscovery.endpoint_discovery_allowed_now === false, JSON.stringify(hebApiCompleteDiscovery));
  assert("H-E-B API-backed has endpoint hints", Array.isArray(hebApiCompleteDiscovery.candidate_endpoint_hints) && hebApiCompleteDiscovery.candidate_endpoint_hints.length > 0, JSON.stringify(hebApiCompleteDiscovery));

  const hebApiMissingStoreSource = {
    ...hebApiCompleteSource,
    store_id: "",
    store_address: "",
    city: "",
    state: "",
    latitude: null,
    longitude: null,
    radiusMiles: null,
    session_strategy_declared: false,
    selected_store_confirmed: false,
  };
  const hebApiMissingStoreRegistry = registryClassifier(hebApiMissingStoreSource, hebApiCompleteReadability);
  const hebApiMissingStoreStrategy = strategyBuilder(hebApiMissingStoreSource, hebApiMissingStoreRegistry, hebApiCompleteReadability);
  const hebApiMissingStorePrereq = prerequisiteBuilder(hebApiMissingStoreSource, hebApiMissingStoreStrategy, hebApiCompleteReadability);
  const hebApiMissingStoreDiscovery = discoveryBuilder(hebApiMissingStoreSource, hebApiCompleteReadability, hebApiMissingStoreRegistry, hebApiMissingStorePrereq);

  assert("H-E-B API-backed missing store context blocks later discovery", hebApiMissingStoreDiscovery.endpoint_discovery_allowed_later === false, JSON.stringify(hebApiMissingStoreDiscovery));
  assert("H-E-B API-backed missing store context mode requires store context or prerequisites", ["store_context_required_before_api_discovery", "api_discovery_prerequisites_required"].includes(hebApiMissingStoreDiscovery.api_discovery_mode), `actual: ${hebApiMissingStoreDiscovery.api_discovery_mode}`);
  assert("H-E-B API-backed missing store has missing prerequisites", hebApiMissingStoreDiscovery.missing_prerequisites.length > 0, JSON.stringify(hebApiMissingStoreDiscovery));

  const hebThinShellWithHintsSource = {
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
    latitude: null,
    longitude: null,
    radiusMiles: 10,
    item_intent_key: "ground_beef",
    preview_text: "__NEXT_DATA__ endpoint /api/offers storeId",
    raw_html_preview: "<html><body><script>__NEXT_DATA__</script><div data-endpoint='/api/offers'></div></body></html>",
  };
  const hebThinShellWithHintsReadability = {
    readability_class: "thin_html_shell",
    likely_js_shell: true,
    likely_api_backed: true,
  };
  const hebThinRegistry = registryClassifier(hebThinShellWithHintsSource, hebThinShellWithHintsReadability);
  const hebThinStrategy = strategyBuilder(hebThinShellWithHintsSource, hebThinRegistry, hebThinShellWithHintsReadability);
  const hebThinPrereq = prerequisiteBuilder(hebThinShellWithHintsSource, hebThinStrategy, hebThinShellWithHintsReadability);
  const hebThinDiscovery = discoveryBuilder(hebThinShellWithHintsSource, hebThinShellWithHintsReadability, hebThinRegistry, hebThinPrereq);

  assert("H-E-B thin shell with hints discovery disabled now", hebThinDiscovery.endpoint_discovery_allowed_now === false, JSON.stringify(hebThinDiscovery));
  assert("H-E-B thin shell with hints requires store context", hebThinDiscovery.requires_store_context === true, JSON.stringify(hebThinDiscovery));
  assert("H-E-B thin shell with hints has endpoint hints", hebThinDiscovery.candidate_endpoint_hints.length > 0, JSON.stringify(hebThinDiscovery));

  const safewayHintsSource = {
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
    preview_text: "weeklyAd api endpoint offers storeId postalCode",
    raw_html_preview: "<html><body>data-endpoint='/api/weekly-ad'</body></html>",
  };
  const safewayHintsReadability = {
    readability_class: "store_selector_required",
    likely_store_selector_required: true,
    likely_api_backed: true,
  };
  const safewayHintsRegistry = registryClassifier(safewayHintsSource, safewayHintsReadability);
  const safewayHintsStrategy = strategyBuilder(safewayHintsSource, safewayHintsRegistry, safewayHintsReadability);
  const safewayHintsPrereq = prerequisiteBuilder(safewayHintsSource, safewayHintsStrategy, safewayHintsReadability);
  const safewayHintsDiscovery = discoveryBuilder(safewayHintsSource, safewayHintsReadability, safewayHintsRegistry, safewayHintsPrereq);

  assert("Safeway with API hints requires store context before discovery", safewayHintsDiscovery.api_discovery_mode === "store_context_required_before_api_discovery" || safewayHintsDiscovery.api_discovery_mode === "api_discovery_prerequisites_required", `actual: ${safewayHintsDiscovery.api_discovery_mode}`);
  assert("Safeway with API hints allowed later false", safewayHintsDiscovery.endpoint_discovery_allowed_later === false, JSON.stringify(safewayHintsDiscovery));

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
    preview_text: "Market Basket weekly ad eggs save valid",
    raw_html_preview: "<html><body>Market Basket weekly ad eggs save valid</body></html>",
  };
  const staticReadability = {
    readability_class: "static_readable_html",
    likely_static_html: true,
  };
  const staticRegistry = registryClassifier(staticSource, staticReadability);
  const staticStrategy = strategyBuilder(staticSource, staticRegistry, staticReadability);
  const staticPrereq = prerequisiteBuilder(staticSource, staticStrategy, staticReadability);
  const staticDiscovery = discoveryBuilder(staticSource, staticReadability, staticRegistry, staticPrereq);

  assert("Static readable source does not need API discovery", staticDiscovery.api_discovery_mode === "not_api_backed_static_parser_preferred", `actual: ${staticDiscovery.api_discovery_mode}`);

  const blockedSource = {
    source_family: "kta",
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_name: "KTA Weekly Savings",
    source_type: "weekly_ad",
    merchant_name: "KTA",
    item_intent_key: "eggs",
    preview_text: "access denied forbidden",
    raw_html_preview: "<html><body>403 forbidden</body></html>",
  };
  const blockedReadability = {
    readability_class: "blocked_or_private",
    likely_private_or_blocked: true,
  };
  const blockedRegistry = registryClassifier(blockedSource, blockedReadability);
  const blockedStrategy = strategyBuilder(blockedSource, blockedRegistry, blockedReadability);
  const blockedPrereq = prerequisiteBuilder(blockedSource, blockedStrategy, blockedReadability);
  const blockedDiscovery = discoveryBuilder(blockedSource, blockedReadability, blockedRegistry, blockedPrereq);

  assert("Blocked/private source excluded from API discovery", blockedDiscovery.api_discovery_mode === "exclude_private_or_blocked_source", `actual: ${blockedDiscovery.api_discovery_mode}`);
  assert("Blocked/private source flagged excluded", blockedDiscovery.source_should_be_excluded === true, JSON.stringify(blockedDiscovery));

  const pdfSource = {
    source_family: "market_basket",
    source_url: "https://www.marketbasket.com/weekly-ad.pdf",
    source_domain: "marketbasket.com",
    source_name: "Market Basket PDF Flyer",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    item_intent_key: "eggs",
    preview_text: "weekly ad pdf flyer",
    raw_html_preview: "",
  };
  const pdfReadability = {
    readability_class: "pdf_or_image_ad",
    likely_pdf_or_image_ad: true,
  };
  const pdfRegistry = registryClassifier(pdfSource, pdfReadability);
  const pdfStrategy = strategyBuilder(pdfSource, pdfRegistry, pdfReadability);
  const pdfPrereq = prerequisiteBuilder(pdfSource, pdfStrategy, pdfReadability);
  const pdfDiscovery = discoveryBuilder(pdfSource, pdfReadability, pdfRegistry, pdfPrereq);

  assert("PDF source not auto API discovery candidate", pdfDiscovery.api_discovery_mode === "not_api_discovery_candidate", `actual: ${pdfDiscovery.api_discovery_mode}`);

  const iframeSource = {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weekly-ad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "Safeway",
    item_intent_key: "laundry_detergent",
    preview_text: "embedded weekly ad iframe",
    raw_html_preview: "<iframe src='https://example.com/ad'></iframe>",
  };
  const iframeReadability = {
    readability_class: "iframe_embedded_ad",
    likely_iframe_or_embedded_ad: true,
  };
  const iframeRegistry = registryClassifier(iframeSource, iframeReadability);
  const iframeStrategy = strategyBuilder(iframeSource, iframeRegistry, iframeReadability);
  const iframePrereq = prerequisiteBuilder(iframeSource, iframeStrategy, iframeReadability);
  const iframeDiscovery = discoveryBuilder(iframeSource, iframeReadability, iframeRegistry, iframePrereq);

  assert("iframe source not auto API discovery candidate without hints", iframeDiscovery.api_discovery_mode === "not_api_discovery_candidate", `actual: ${iframeDiscovery.api_discovery_mode}`);

  const unknownSource = {
    source_family: "unknown",
    source_url: "",
    source_domain: "",
    source_name: "Unknown Weekly Ad",
    source_type: "weekly_ad",
    merchant_name: "",
    item_intent_key: "eggs",
    preview_text: "unknown source",
    raw_html_preview: "",
  };
  const unknownReadability = {
    readability_class: "unknown_unusable",
  };
  const unknownRegistry = registryClassifier(unknownSource, unknownReadability);
  const unknownStrategy = strategyBuilder(unknownSource, unknownRegistry, unknownReadability);
  const unknownPrereq = prerequisiteBuilder(unknownSource, unknownStrategy, unknownReadability);
  const unknownDiscovery = discoveryBuilder(unknownSource, unknownReadability, unknownRegistry, unknownPrereq);

  assert(
    "Unknown source requires manual confirmation or unknown state",
    unknownDiscovery.api_discovery_mode === "manual_confirmation_required_before_api_discovery"
      || unknownDiscovery.api_discovery_mode === "unknown_api_discovery_state"
      || unknownDiscovery.api_discovery_mode === "not_api_discovery_candidate",
    `actual: ${unknownDiscovery.api_discovery_mode}`,
  );

  const deterministicA = discoveryBuilder(hebApiCompleteSource, hebApiCompleteReadability, hebApiCompleteRegistry, hebApiCompletePrereq);
  const deterministicB = discoveryBuilder(hebApiCompleteSource, hebApiCompleteReadability, hebApiCompleteRegistry, hebApiCompletePrereq);
  assert("API discovery helper deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "api discovery output changed between runs");

  const allResults = [
    hebApiCompleteDiscovery,
    hebApiMissingStoreDiscovery,
    hebThinDiscovery,
    safewayHintsDiscovery,
    staticDiscovery,
    blockedDiscovery,
    pdfDiscovery,
    iframeDiscovery,
    unknownDiscovery,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} endpoint discovery allowed now false`, result.endpoint_discovery_allowed_now === false, `actual: ${result.endpoint_discovery_allowed_now}`);
    assert(`case ${id} safe_for_public_output false`, result.safe_for_public_output === false, `actual: ${result.safe_for_public_output}`);
    assert(`case ${id} would_fetch false`, result.would_fetch === false, `actual: ${result.would_fetch}`);
    assert(`case ${id} would_call_api false`, result.would_call_api === false, `actual: ${result.would_call_api}`);
    assert(`case ${id} would_call_ai false`, result.would_call_ai === false, `actual: ${result.would_call_ai}`);
    assert(`case ${id} would_set_cookies false`, result.would_set_cookies === false, `actual: ${result.would_set_cookies}`);
    assert(`case ${id} would_write_cache false`, result.would_write_cache === false, `actual: ${result.would_write_cache}`);
    assert(`case ${id} would_write_database false`, result.would_write_database === false, `actual: ${result.would_write_database}`);
    assert(`case ${id} would_return_public_cards false`, result.would_return_public_cards === false, `actual: ${result.would_return_public_cards}`);
    assert(`case ${id} diagnostics no_fetch_attempted true`, result?.diagnostics?.no_fetch_attempted === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_network_called true`, result?.diagnostics?.no_network_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_api_called true`, result?.diagnostics?.no_api_called === true, JSON.stringify(result?.diagnostics));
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
process.stdout.write("PASS - ShelfProof API endpoint discovery contract checks passed.\n");
