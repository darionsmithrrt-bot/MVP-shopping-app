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
  confirmShelfProofManualSourceUrlForContract,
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
const helperFnText = readFunctionText(indexText, "confirmShelfProofManualSourceUrlForContract");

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
  fail("manual source url confirmation block loadable", exportsObj.error);
} else {
  pass("manual source url confirmation block loadable");
}

const confirmManualUrl = exportsObj.confirmShelfProofManualSourceUrlForContract;

assert("manual source url helper exists", typeof confirmManualUrl === "function", "missing helper function");
assert("manual source url helper text is present", Boolean(helperFnText), "helper text missing");
assert("manual source url helper has no fetch() calls", !/\bfetch\s*\(/.test(helperFnText), "fetch() usage detected");
assert("manual source url helper has no Supabase usage", !/\bsupabase\b/i.test(helperFnText), "supabase usage detected");
assert("manual source url helper has no Deno.env usage", !/Deno\.env/i.test(helperFnText), "Deno.env usage detected");
assert("manual source url helper has no AI invocation", !/openai|anthropic|gemini|llm/i.test(helperFnText), "AI call-like token detected");

if (typeof confirmManualUrl === "function") {
  const marketBasketRoot = confirmManualUrl({
    source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
    expected_source_purpose: "weekly_ad_root",
  });

  assert("Market Basket root is official domain", marketBasketRoot.is_official_domain === true, JSON.stringify(marketBasketRoot));
  assert("Market Basket root is weekly ad url", marketBasketRoot.is_likely_weekly_ad_url === true, JSON.stringify(marketBasketRoot));
  assert(
    "Market Basket root confirmation accepted or review",
    ["confirmed_for_future_diagnostics", "requires_manual_review"].includes(marketBasketRoot.confirmation_status),
    JSON.stringify(marketBasketRoot),
  );
  assert("Market Basket root not synthetic", marketBasketRoot.is_likely_synthetic_fixture_url === false, JSON.stringify(marketBasketRoot));

  const marketBasketSynthetic = confirmManualUrl({
    source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("Market Basket synthetic url flagged synthetic", marketBasketSynthetic.is_likely_synthetic_fixture_url === true, JSON.stringify(marketBasketSynthetic));
  assert(
    "Market Basket synthetic confirmation status rejected or review",
    ["rejected_synthetic_fixture_url", "requires_manual_review"].includes(marketBasketSynthetic.confirmation_status),
    JSON.stringify(marketBasketSynthetic),
  );
  assert("Market Basket synthetic future readability blocked", marketBasketSynthetic.allowed_for_future_readability_probe === false, JSON.stringify(marketBasketSynthetic));

  const hebKatyMissingContext = confirmManualUrl({
    source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_family: "heb",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("H-E-B weekly ad is official domain", hebKatyMissingContext.is_official_domain === true, JSON.stringify(hebKatyMissingContext));
  assert("H-E-B weekly ad requires store context", hebKatyMissingContext.requires_store_context === true, JSON.stringify(hebKatyMissingContext));
  assert("H-E-B weekly ad requires location context", hebKatyMissingContext.requires_location_context === true, JSON.stringify(hebKatyMissingContext));
  assert("H-E-B weekly ad missing context not allowed for readability", hebKatyMissingContext.allowed_for_future_readability_probe === false, JSON.stringify(hebKatyMissingContext));

  const hebSyntheticDeals = confirmManualUrl({
    source_url: "https://www.heb.com/deals/katy-ground-beef",
    source_domain: "heb.com",
    source_family: "heb",
    source_type: "weekly_ad",
    merchant_name: "H-E-B",
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("H-E-B synthetic deals flagged synthetic/item specific", hebSyntheticDeals.is_likely_synthetic_fixture_url === true || hebSyntheticDeals.is_likely_item_specific_fake_url === true, JSON.stringify(hebSyntheticDeals));
  assert(
    "H-E-B synthetic deals rejected or manual review",
    ["rejected_synthetic_fixture_url", "requires_manual_review"].includes(hebSyntheticDeals.confirmation_status),
    JSON.stringify(hebSyntheticDeals),
  );

  const safewayRoot = confirmManualUrl({
    source_url: "https://www.safeway.com/weeklyad",
    source_domain: "safeway.com",
    source_family: "safeway",
    source_type: "weekly_ad",
    merchant_name: "Safeway",
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("Safeway weeklyad root official domain", safewayRoot.is_official_domain === true, JSON.stringify(safewayRoot));
  assert("Safeway weeklyad root requires context", safewayRoot.requires_store_context === true && safewayRoot.requires_location_context === true, JSON.stringify(safewayRoot));

  const safewayLocalStore = confirmManualUrl({
    source_url: "https://local.safeway.com/va/alexandria/weeklyad/laundry-detergent",
    source_domain: "local.safeway.com",
    source_family: "safeway",
    source_type: "weekly_ad",
    merchant_name: "Safeway",
    store_name: "Safeway Alexandria",
    store_id: "sfw-001",
    store_address: "888 King St, Alexandria, VA 22314",
    city: "Alexandria",
    state: "VA",
    latitude: 38.8048,
    longitude: -77.0469,
    radiusMiles: 5,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("Local Safeway store page uses official domain", safewayLocalStore.is_official_domain === true, JSON.stringify(safewayLocalStore));
  assert("Local Safeway classification is local or official store page", ["local_store_page", "official_store_page"].includes(safewayLocalStore.source_url_classification), JSON.stringify(safewayLocalStore));
  assert("Local Safeway item specific suffix requires review or warning", safewayLocalStore.requires_manual_review === true || safewayLocalStore.warnings.includes("item_specific_url_requires_manual_review"), JSON.stringify(safewayLocalStore));

  const ktaRootWithPriorFailure = confirmManualUrl({
    source_url: "https://www.ktasuperstores.com/weekly-savings",
    source_domain: "ktasuperstores.com",
    source_family: "kta",
    source_type: "weekly_ad",
    merchant_name: "KTA",
    city: "Kailua-Kona",
    state: "HI",
    latitude: 19.6399,
    longitude: -155.9969,
    radiusMiles: 10,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  }, {
    prior_live_probe_failed: true,
  });

  assert("KTA weekly-savings root official domain", ktaRootWithPriorFailure.is_official_domain === true, JSON.stringify(ktaRootWithPriorFailure));
  assert("KTA prior failure warning present", ktaRootWithPriorFailure.warnings.includes("kta_prior_probe_failure_signal_present"), JSON.stringify(ktaRootWithPriorFailure));
  assert("KTA prior failure requires manual review", ktaRootWithPriorFailure.confirmation_status === "requires_manual_review", JSON.stringify(ktaRootWithPriorFailure));

  const privateLogin = confirmManualUrl({
    source_url: "https://www.marketbasket.com/account/login",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("Private/account URL rejected", privateLogin.confirmation_status === "rejected_private_or_account_url", JSON.stringify(privateLogin));

  const unsupportedCoupon = confirmManualUrl({
    source_url: "https://www.coupons-example.com/weekly-ad",
    source_domain: "coupons-example.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
  });

  assert("Unsupported coupon domain rejected", unsupportedCoupon.confirmation_status === "rejected_unsupported_domain", JSON.stringify(unsupportedCoupon));

  const missingUrl = confirmManualUrl({
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
  });
  assert("Missing URL rejected", missingUrl.confirmation_status === "rejected_missing_source_url", JSON.stringify(missingUrl));

  const malformedUrl = confirmManualUrl({
    source_url: "ht!tp://bad-url",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
  });
  assert("Malformed URL rejected", malformedUrl.confirmation_status === "rejected_malformed_url", JSON.stringify(malformedUrl));

  const deterministicA = confirmManualUrl({
    source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
  });
  const deterministicB = confirmManualUrl({
    source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    source_type: "weekly_ad",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    submitted_by_user_id: "user_123",
    submitted_at: "2026-06-04T12:00:00Z",
    confirmation_method: "manual_reviewed",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
  });
  assert("manual source url helper deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "helper output changed between runs");

  const allResults = [
    marketBasketRoot,
    marketBasketSynthetic,
    hebKatyMissingContext,
    hebSyntheticDeals,
    safewayRoot,
    safewayLocalStore,
    ktaRootWithPriorFailure,
    privateLogin,
    unsupportedCoupon,
    missingUrl,
    malformedUrl,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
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
process.stdout.write("PASS - ShelfProof manual source URL confirmation contract checks passed.\n");
