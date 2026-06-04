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
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function runRegistryCase(registryClassifier, sourceInput, readabilityResult) {
  return registryClassifier(sourceInput, readabilityResult);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);
const registryFnText = readFunctionText(indexText, "classifyShelfProofSourceRegistryStrategyForContract");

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
  fail("registry classifier block loadable", exportsObj.error);
} else {
  pass("registry classifier block loadable");
}

const readabilityClassifier = exportsObj.classifyShelfProofSourceReadabilityForContract;
const registryClassifier = exportsObj.classifyShelfProofSourceRegistryStrategyForContract;

assert("classifyShelfProofSourceReadabilityForContract exists", typeof readabilityClassifier === "function", "missing readability function");
assert("classifyShelfProofSourceRegistryStrategyForContract exists", typeof registryClassifier === "function", "missing registry function");

assert("registry function text is present", Boolean(registryFnText), "registry function text missing");
assert("registry function has no fetch() calls", !/\bfetch\s*\(/.test(registryFnText), "fetch() usage detected");
assert("registry function has no Supabase usage", !/\bsupabase\b/i.test(registryFnText), "supabase usage detected");
assert("registry function has no Deno.env usage", !/Deno\.env/i.test(registryFnText), "Deno.env usage detected");

if (typeof readabilityClassifier === "function" && typeof registryClassifier === "function") {
  const staticFixture = {
    source_url: "https://www.marketbasket.com/weekly-ad/brockton",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    source_type: "weekly_ad",
    item_intent_key: "eggs",
    http_status: 200,
    content_type: "text/html",
    content_length: 1500,
    preview_text: "Market Basket weekly ad eggs sale save valid Brockton MA",
    raw_html_preview: "<html><body>Market Basket weekly ad eggs sale save valid Brockton MA</body></html>",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  };

  const staticReadability = readabilityClassifier(staticFixture, { city: "Brockton", state: "MA", locationName: "Brockton", radiusMiles: 10, item_intent_key: "eggs" });
  const staticRegistry = runRegistryCase(registryClassifier, {
    source_family: "market_basket",
    source_url: staticFixture.source_url,
    source_domain: staticFixture.source_domain,
    source_name: staticFixture.source_name,
    source_type: staticFixture.source_type,
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    item_intent_key: "eggs",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  }, staticReadability);

  assert("static readable maps to attempt_static_parser", staticRegistry.recommended_strategy === "attempt_static_parser", `actual: ${staticRegistry.recommended_strategy}`);
  assert("static readable parser allowed", staticRegistry.allowed_for_parser_attempt === true, JSON.stringify(staticRegistry));
  assert("static readable simple GET allowed", staticRegistry.allowed_for_simple_get_probe === true, JSON.stringify(staticRegistry));

  const ktaBlockedRegistry = runRegistryCase(registryClassifier, {
    source_family: "kta",
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_name: "KTA Weekly Savings",
    item_intent_key: "eggs",
    city: "Kailua-Kona",
    state: "HI",
    locationName: "Kailua-Kona",
    radiusMiles: 25,
  }, {
    readability_class: "blocked_or_private",
    readability_score: 0.05,
    likely_private_or_blocked: true,
    likely_redirect_or_interstitial: true,
    recommended_next_action: "do_not_probe_again_simple_get",
  });

  assert(
    "KTA blocked maps to exclusion strategy",
    ktaBlockedRegistry.recommended_strategy === "exclude_blocked_or_private" || ktaBlockedRegistry.recommended_strategy === "do_not_probe_again_simple_get",
    `actual: ${ktaBlockedRegistry.recommended_strategy}`,
  );
  assert("KTA blocked excludes source", ktaBlockedRegistry.should_exclude_source === true, JSON.stringify(ktaBlockedRegistry));
  assert("KTA blocked disallows simple GET", ktaBlockedRegistry.allowed_for_simple_get_probe === false, JSON.stringify(ktaBlockedRegistry));

  const marketBlockedRegistry = runRegistryCase(registryClassifier, {
    source_family: "market_basket",
    source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    item_intent_key: "eggs",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  }, {
    readability_class: "blocked_or_private",
    readability_score: 0.05,
    likely_private_or_blocked: true,
    recommended_next_action: "do_not_probe_again_simple_get",
  });

  assert(
    "Market Basket blocked maps to exclusion strategy",
    marketBlockedRegistry.recommended_strategy === "exclude_blocked_or_private" || marketBlockedRegistry.recommended_strategy === "do_not_probe_again_simple_get",
    `actual: ${marketBlockedRegistry.recommended_strategy}`,
  );
  assert("Market Basket blocked excludes source", marketBlockedRegistry.should_exclude_source === true, JSON.stringify(marketBlockedRegistry));

  const hebThinShellRegistry = runRegistryCase(registryClassifier, {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    item_intent_key: "ground_beef",
    city: "Katy",
    state: "TX",
    locationName: "Katy",
    radiusMiles: 10,
  }, {
    readability_class: "thin_html_shell",
    readability_score: 0.1,
    likely_js_shell: true,
    recommended_next_action: "needs_js_render_strategy",
  });

  assert(
    "H-E-B thin shell maps to JS/store-selector strategy",
    hebThinShellRegistry.recommended_strategy === "js_render_strategy_required" || hebThinShellRegistry.recommended_strategy === "store_selector_strategy_required",
    `actual: ${hebThinShellRegistry.recommended_strategy}`,
  );
  assert("H-E-B thin shell parser blocked", hebThinShellRegistry.allowed_for_parser_attempt === false, JSON.stringify(hebThinShellRegistry));
  assert("H-E-B thin shell simple GET blocked", hebThinShellRegistry.allowed_for_simple_get_probe === false, JSON.stringify(hebThinShellRegistry));

  const safewayStoreSelectorRegistry = runRegistryCase(registryClassifier, {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    item_intent_key: "laundry_detergent",
    city: "Alexandria",
    state: "VA",
    locationName: "Alexandria",
    radiusMiles: 25,
  }, {
    readability_class: "store_selector_required",
    readability_score: 0.15,
    likely_store_selector_required: true,
    recommended_next_action: "needs_store_selector_strategy",
  });

  assert("Safeway store-selector strategy required", safewayStoreSelectorRegistry.recommended_strategy === "store_selector_strategy_required", `actual: ${safewayStoreSelectorRegistry.recommended_strategy}`);
  assert("Safeway store-selector flag true", safewayStoreSelectorRegistry.requires_store_selector_strategy === true, JSON.stringify(safewayStoreSelectorRegistry));
  assert("Safeway parser blocked", safewayStoreSelectorRegistry.allowed_for_parser_attempt === false, JSON.stringify(safewayStoreSelectorRegistry));

  const apiBackedRegistry = runRegistryCase(registryClassifier, {
    source_family: "heb",
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    item_intent_key: "ground_beef",
    city: "Katy",
    state: "TX",
    locationName: "Katy",
    radiusMiles: 10,
  }, {
    readability_class: "api_backed_candidate",
    readability_score: 0.35,
    likely_api_backed: true,
    recommended_next_action: "needs_api_endpoint_research",
  });

  assert("API-backed maps to endpoint research strategy", apiBackedRegistry.recommended_strategy === "api_endpoint_research_required", `actual: ${apiBackedRegistry.recommended_strategy}`);
  assert("API-backed research flag true", apiBackedRegistry.requires_api_endpoint_research === true, JSON.stringify(apiBackedRegistry));

  const pdfRegistry = runRegistryCase(registryClassifier, {
    source_family: "market_basket",
    source_url: "https://www.marketbasket.com/weekly-ad.pdf",
    source_domain: "marketbasket.com",
    source_name: "Market Basket PDF Flyer",
    item_intent_key: "eggs",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  }, {
    readability_class: "pdf_or_image_ad",
    readability_score: 0.2,
    likely_pdf_or_image_ad: true,
    recommended_next_action: "needs_pdf_or_ocr_strategy",
  });

  assert("PDF/image maps to OCR strategy", pdfRegistry.recommended_strategy === "pdf_or_ocr_strategy_required", `actual: ${pdfRegistry.recommended_strategy}`);
  assert("PDF/image flag true", pdfRegistry.requires_pdf_or_ocr_strategy === true, JSON.stringify(pdfRegistry));

  const iframeRegistry = runRegistryCase(registryClassifier, {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weekly-ad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    item_intent_key: "laundry_detergent",
    city: "Alexandria",
    state: "VA",
    locationName: "Alexandria",
    radiusMiles: 25,
  }, {
    readability_class: "iframe_embedded_ad",
    readability_score: 0.25,
    likely_iframe_or_embedded_ad: true,
    recommended_next_action: "needs_iframe_source_resolution",
  });

  assert("iframe maps to iframe resolution strategy", iframeRegistry.recommended_strategy === "iframe_resolution_required", `actual: ${iframeRegistry.recommended_strategy}`);
  assert("iframe flag true", iframeRegistry.requires_iframe_resolution === true, JSON.stringify(iframeRegistry));

  const unknownRegistry = runRegistryCase(registryClassifier, {
    source_family: "unknown",
    source_url: "",
    source_domain: "",
    source_name: "Unverified Source",
    item_intent_key: "eggs",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 10,
  }, {
    readability_class: "unknown_unusable",
    readability_score: 0.05,
    recommended_next_action: "manual_source_url_confirmation_required",
  });

  assert(
    "unknown source maps to manual confirmation or exclusion",
    unknownRegistry.recommended_strategy === "manual_source_url_confirmation_required"
      || unknownRegistry.recommended_strategy === "exclude_unusable_unknown",
    `actual: ${unknownRegistry.recommended_strategy}`,
  );

  const deterministicA = runRegistryCase(registryClassifier, {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    item_intent_key: "laundry_detergent",
    city: "Alexandria",
    state: "VA",
    locationName: "Alexandria",
    radiusMiles: 25,
  }, {
    readability_class: "store_selector_required",
    readability_score: 0.15,
    likely_store_selector_required: true,
    recommended_next_action: "needs_store_selector_strategy",
  });

  const deterministicB = runRegistryCase(registryClassifier, {
    source_family: "safeway",
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    item_intent_key: "laundry_detergent",
    city: "Alexandria",
    state: "VA",
    locationName: "Alexandria",
    radiusMiles: 25,
  }, {
    readability_class: "store_selector_required",
    readability_score: 0.15,
    likely_store_selector_required: true,
    recommended_next_action: "needs_store_selector_strategy",
  });

  assert("registry classifier deterministic for same input", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "registry output changed between runs");

  const allResults = [
    staticRegistry,
    ktaBlockedRegistry,
    marketBlockedRegistry,
    hebThinShellRegistry,
    safewayStoreSelectorRegistry,
    apiBackedRegistry,
    pdfRegistry,
    iframeRegistry,
    unknownRegistry,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} safe_for_public_output false`, result.safe_for_public_output === false, `actual: ${result.safe_for_public_output}`);
    assert(`case ${id} would_fetch false`, result.would_fetch === false, `actual: ${result.would_fetch}`);
    assert(`case ${id} would_call_ai false`, result.would_call_ai === false, `actual: ${result.would_call_ai}`);
    assert(`case ${id} would_write_cache false`, result.would_write_cache === false, `actual: ${result.would_write_cache}`);
    assert(`case ${id} would_write_database false`, result.would_write_database === false, `actual: ${result.would_write_database}`);
    assert(`case ${id} would_return_public_cards false`, result.would_return_public_cards === false, `actual: ${result.would_return_public_cards}`);
    assert(`case ${id} diagnostics no_fetch_attempted true`, result?.diagnostics?.no_fetch_attempted === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_network_called true`, result?.diagnostics?.no_network_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_ai_called true`, result?.diagnostics?.no_ai_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_cache_write true`, result?.diagnostics?.no_cache_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_database_write true`, result?.diagnostics?.no_database_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_public_cards_returned true`, result?.diagnostics?.no_public_cards_returned === true, JSON.stringify(result?.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof source registry classification contract checks passed.\n");
