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

function readClassifierFunctionText(indexText) {
  const marker = "function classifyShelfProofSourceReadabilityForContract(";
  const start = indexText.indexOf(marker);
  if (start < 0) return "";

  const rest = indexText.slice(start);
  const nextMarkerIndex = rest.indexOf("\nfunction ", marker.length);
  if (nextMarkerIndex < 0) {
    return rest;
  }
  return rest.slice(0, nextMarkerIndex);
}

function loadClassifier(indexText) {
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
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function runCase(classifier, fixture, context) {
  return classifier(fixture, context);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadClassifier(indexText);
const classifierText = readClassifierFunctionText(indexText);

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
  fail("classifier block loadable", exportsObj.error);
} else {
  pass("classifier block loadable");
}

const classifier = exportsObj.classifyShelfProofSourceReadabilityForContract;
assert("classifyShelfProofSourceReadabilityForContract exists", typeof classifier === "function", "missing function");

assert("classifier function text is present", Boolean(classifierText), "function text not found");
assert("classifier has no fetch() calls", !/\bfetch\s*\(/.test(classifierText), "fetch() usage detected");
assert("classifier has no Supabase usage", !/\bsupabase\b/i.test(classifierText), "supabase usage detected");
assert("classifier has no Deno.env usage", !/Deno\.env/i.test(classifierText), "Deno.env usage detected");

if (typeof classifier === "function") {
  const baseContext = {
    locationName: "Katy",
    city: "Katy",
    state: "TX",
    radiusMiles: 10,
    item_intent_key: "ground_beef",
  };

  const hebThinShell = {
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_name: "H-E-B Weekly Ad",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "text/html",
    content_length: 212,
    final_url: "https://www.heb.com/weekly-ad/katy",
    redirected: false,
    redirect_count: 0,
    preview_text: "",
    raw_html_preview: '<html><head><script src="/app.js"></script></head><body><div id="root"></div><noscript>Please enable JavaScript</noscript></body></html>',
    item_intent_key: "ground_beef",
  };

  const hebResult = runCase(classifier, hebThinShell, baseContext);
  assert(
    "H-E-B thin shell class is thin_html_shell or js_app_shell",
    hebResult.readability_class === "thin_html_shell" || hebResult.readability_class === "js_app_shell",
    `actual: ${hebResult.readability_class}`,
  );
  assert("H-E-B thin shell parser attempt blocked", hebResult.safe_for_parser_attempt === false, JSON.stringify(hebResult));
  assert("H-E-B thin shell simple GET retry blocked", hebResult.safe_for_simple_get_probe_again === false, JSON.stringify(hebResult));
  assert(
    "H-E-B thin shell next action is JS or store selector strategy",
    hebResult.recommended_next_action === "needs_js_render_strategy" || hebResult.recommended_next_action === "needs_store_selector_strategy",
    `actual: ${hebResult.recommended_next_action}`,
  );

  const ktaBlockedFixture = {
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_name: "KTA Weekly Savings",
    source_type: "weekly_savings",
    http_status: 404,
    content_type: "text/html",
    content_length: 280,
    final_url: "https://www.ktasuperstores.com/private-login",
    redirected: true,
    redirect_count: 1,
    preview_text: "404 private login required sign in account required",
    raw_html_preview: "<html><body>404 private login required</body></html>",
    item_intent_key: "eggs",
  };

  const ktaResult = runCase(classifier, ktaBlockedFixture, {
    locationName: "Kailua-Kona",
    city: "Kailua-Kona",
    state: "HI",
    radiusMiles: 25,
    item_intent_key: "eggs",
  });
  assert(
    "KTA blocked class is blocked_or_private or redirect_or_interstitial",
    ktaResult.readability_class === "blocked_or_private" || ktaResult.readability_class === "redirect_or_interstitial",
    `actual: ${ktaResult.readability_class}`,
  );
  assert("KTA parser attempt blocked", ktaResult.safe_for_parser_attempt === false, JSON.stringify(ktaResult));
  assert("KTA simple GET retry blocked", ktaResult.safe_for_simple_get_probe_again === false, JSON.stringify(ktaResult));

  const marketBasketBlockedFixture = {
    source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    source_type: "weekly_ad",
    http_status: 404,
    content_type: "text/html",
    content_length: 320,
    final_url: "https://www.marketbasket.com/weekly-ad",
    redirected: false,
    redirect_count: 0,
    preview_text: "404 access denied private account required",
    raw_html_preview: "<html><body>404 access denied private account required</body></html>",
    item_intent_key: "eggs",
  };

  const marketBasketBlockedResult = runCase(classifier, marketBasketBlockedFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("Market Basket blocked class", marketBasketBlockedResult.readability_class === "blocked_or_private", `actual: ${marketBasketBlockedResult.readability_class}`);
  assert("Market Basket parser attempt blocked", marketBasketBlockedResult.safe_for_parser_attempt === false, JSON.stringify(marketBasketBlockedResult));

  const staticReadableFixture = {
    source_url: "https://www.marketbasket.com/weekly-ad/brockton",
    source_domain: "marketbasket.com",
    source_name: "Market Basket Weekly Ad",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "text/html",
    content_length: 1840,
    final_url: "https://www.marketbasket.com/weekly-ad/brockton",
    redirected: false,
    redirect_count: 0,
    item_intent_key: "eggs",
    preview_text: "Market Basket Brockton weekly ad. Large eggs sale save $1.00 valid through 06/30. Weekly specials in Brockton MA.",
    raw_html_preview: "<html><body><h1>Market Basket Weekly Ad</h1><p>Brockton MA eggs sale save valid through 06/30.</p></body></html>",
  };

  const staticResult = runCase(classifier, staticReadableFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("static fixture class is static_readable_html", staticResult.readability_class === "static_readable_html", `actual: ${staticResult.readability_class}`);
  assert("static fixture has item terms", staticResult.has_item_terms === true, JSON.stringify(staticResult.matched_item_terms));
  assert("static fixture has weekly terms", staticResult.has_weekly_ad_terms === true, JSON.stringify(staticResult.matched_weekly_terms));
  assert("static fixture parser attempt allowed", staticResult.safe_for_parser_attempt === true, JSON.stringify(staticResult));
  assert("static fixture next action attempt_parser_fixture", staticResult.recommended_next_action === "attempt_parser_fixture", `actual: ${staticResult.recommended_next_action}`);

  const storeSelectorFixture = {
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_name: "Safeway Weekly Ad",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "text/html",
    content_length: 650,
    final_url: "https://www.safeway.com/weeklyad",
    redirected: false,
    redirect_count: 0,
    item_intent_key: "laundry_detergent",
    preview_text: "Select your store to view weekly ad. Enter ZIP code and choose pickup location.",
    raw_html_preview: "<html><body><p>Select your store to view weekly ad. Enter ZIP code.</p></body></html>",
  };

  const storeSelectorResult = runCase(classifier, storeSelectorFixture, {
    locationName: "Alexandria",
    city: "Alexandria",
    state: "VA",
    radiusMiles: 25,
    item_intent_key: "laundry_detergent",
  });
  assert("store selector class", storeSelectorResult.readability_class === "store_selector_required", `actual: ${storeSelectorResult.readability_class}`);

  const loginFixture = {
    source_url: "https://www.example.com/weekly-ad",
    source_domain: "example.com",
    source_name: "Example Weekly Ad",
    source_type: "weekly_ad",
    http_status: 403,
    content_type: "text/html",
    content_length: 410,
    final_url: "https://www.example.com/login",
    redirected: true,
    redirect_count: 1,
    item_intent_key: "eggs",
    preview_text: "Sign in required. Account required to continue.",
    raw_html_preview: "<html><body>Sign in required. Account required.</body></html>",
  };

  const loginResult = runCase(classifier, loginFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("login fixture class", loginResult.readability_class === "blocked_or_private" || loginResult.readability_class === "login_or_account_required", `actual: ${loginResult.readability_class}`);

  const pdfFixture = {
    source_url: "https://www.example.com/weekly-ad.pdf",
    source_domain: "example.com",
    source_name: "PDF Flyer",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "application/pdf",
    content_length: 42420,
    final_url: "https://www.example.com/weekly-ad.pdf",
    redirected: false,
    redirect_count: 0,
    item_intent_key: "eggs",
    preview_text: "Weekly ad image flyer in PDF",
    raw_html_preview: "",
  };

  const pdfResult = runCase(classifier, pdfFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("pdf fixture class", pdfResult.readability_class === "pdf_or_image_ad", `actual: ${pdfResult.readability_class}`);

  const iframeFixture = {
    source_url: "https://www.example.com/weekly-ad",
    source_domain: "example.com",
    source_name: "Iframe Weekly Ad",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "text/html",
    content_length: 1450,
    final_url: "https://www.example.com/weekly-ad",
    redirected: false,
    redirect_count: 0,
    item_intent_key: "eggs",
    preview_text: "Weekly ad viewer loaded in iframe",
    raw_html_preview: "<html><body><iframe src=\"/flyer-viewer\"></iframe></body></html>",
  };

  const iframeResult = runCase(classifier, iframeFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("iframe fixture class", iframeResult.readability_class === "iframe_embedded_ad", `actual: ${iframeResult.readability_class}`);

  const apiBackedFixture = {
    source_url: "https://www.example.com/weekly-ad",
    source_domain: "example.com",
    source_name: "API Backed Weekly Ad",
    source_type: "weekly_ad",
    http_status: 200,
    content_type: "text/html",
    content_length: 2400,
    final_url: "https://www.example.com/weekly-ad",
    redirected: false,
    redirect_count: 0,
    item_intent_key: "eggs",
    preview_text: "Weekly ad app shell",
    raw_html_preview: "<html><head><script>window.__NEXT_DATA__={}; const endpoint='/api/weekly-ad';</script></head><body><div id=\"__next\"></div></body></html>",
  };

  const apiResult = runCase(classifier, apiBackedFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("api fixture class", apiResult.readability_class === "api_backed_candidate", `actual: ${apiResult.readability_class}`);
  assert(
    "api fixture recommended action is endpoint/js strategy",
    apiResult.recommended_next_action === "needs_api_endpoint_research"
      || apiResult.recommended_next_action === "needs_js_render_strategy"
      || apiResult.recommended_next_action === "needs_store_selector_strategy",
    `actual: ${apiResult.recommended_next_action}`,
  );

  const deterministicA = runCase(classifier, staticReadableFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  const deterministicB = runCase(classifier, staticReadableFixture, {
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  });
  assert("classifier deterministic output for same input", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "output changed between runs");

  const allResults = [
    hebResult,
    ktaResult,
    marketBasketBlockedResult,
    staticResult,
    storeSelectorResult,
    loginResult,
    pdfResult,
    iframeResult,
    apiResult,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} safe_for_public_output false`, result.safe_for_public_output === false, `actual: ${result.safe_for_public_output}`);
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
process.stdout.write("PASS - ShelfProof source readability classifier contract checks passed.\n");
