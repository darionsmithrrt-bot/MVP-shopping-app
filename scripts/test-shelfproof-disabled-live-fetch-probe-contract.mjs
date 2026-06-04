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

function readDisabledProbeSchemaVersionLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_DISABLED_LIVE_FETCH_PROBE_SCHEMA_VERSION\s*=\s*"[^"]+"\s*;/);
  return match ? match[0] : "";
}

function readDisabledProbeFlagLine(indexText) {
  const match = indexText.match(/const\s+ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false\s*;/);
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

function loadExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const disabledProbeSchemaVersionLine = readDisabledProbeSchemaVersionLine(indexText);
  const disabledProbeFlagLine = readDisabledProbeFlagLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  const lookupLine = readCatalogLookupLine(indexText);

  if (!plannerBlock || !schemaVersionLine || !disabledProbeSchemaVersionLine || !disabledProbeFlagLine || !catalogBlock || !lookupLine) {
    return { error: "disabled_live_fetch_probe_contract_block_not_found" };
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
${disabledProbeSchemaVersionLine}
${disabledProbeFlagLine}
${catalogBlock}
${lookupLine}
${plannerBlock}
module.exports = {
  SHELFPROOF_DISABLED_LIVE_FETCH_PROBE_SCHEMA_VERSION,
  ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE,
  evaluateShelfProofLiveFetchProbeEligibilityForContract,
  buildShelfProofDisabledLiveFetchProbePlanForContract,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function hasBlockReason(result, reason) {
  return Array.isArray(result?.block_reasons) && result.block_reasons.includes(reason);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadExports(indexText);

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
assert(
  "active runtime brain gate remains hard-disabled check",
  /if\s*\(ENABLE_SHELFPROOF_DEAL_BRAIN\)\s*\{/.test(indexText),
  "active runtime deal brain gate not found",
);

if (exportsObj.error) {
  fail("disabled live-fetch probe contract block loadable", exportsObj.error);
} else {
  pass("disabled live-fetch probe contract block loadable");
}

const evaluateEligibility = exportsObj.evaluateShelfProofLiveFetchProbeEligibilityForContract;
const buildDisabledPlan = exportsObj.buildShelfProofDisabledLiveFetchProbePlanForContract;

assert("evaluateShelfProofLiveFetchProbeEligibilityForContract exists", typeof evaluateEligibility === "function", "missing function");
assert("buildShelfProofDisabledLiveFetchProbePlanForContract exists", typeof buildDisabledPlan === "function", "missing function");

if (typeof evaluateEligibility === "function" && typeof buildDisabledPlan === "function") {
  const commonBase = {
    source_type: "official_weekly_ad",
    expected_parser_type: "source_fixture_contract",
    requires_js: false,
    requires_ocr: false,
    requires_login: false,
    requires_account: false,
    is_official_source: true,
    source_confidence: 0.95,
    radiusMiles: 10,
  };

  const officialEligibleCases = [
    {
      label: "Market Basket Brockton eggs future-eligible planning",
      input: {
        ...commonBase,
        source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
        source_domain: "marketbasket.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Market Basket",
        store_name: "Market Basket Brockton",
      },
    },
    {
      label: "H-E-B Katy milk/ground beef future-eligible planning",
      input: {
        ...commonBase,
        source_url: "https://www.heb.com/weekly-ad/katy",
        source_domain: "heb.com",
        intent_key: "ground_beef",
        locationName: "Katy",
        city: "Katy",
        state: "TX",
        latitude: 29.7858,
        longitude: -95.8245,
        merchant_name: "H-E-B",
        store_name: "H-E-B Katy",
      },
    },
    {
      label: "KTA Kailua-Kona eggs future-eligible planning",
      input: {
        ...commonBase,
        source_url: "https://www.ktasuperstores.com/weekly-savings",
        source_domain: "ktasuperstores.com",
        intent_key: "eggs",
        locationName: "Kailua-Kona",
        city: "Kailua-Kona",
        state: "HI",
        latitude: 19.6399,
        longitude: -155.9969,
        merchant_name: "KTA",
        store_name: "KTA Kailua-Kona",
      },
    },
    {
      label: "Safeway Alexandria/Fort Belvoir detergent future-eligible planning",
      input: {
        ...commonBase,
        source_url: "https://www.safeway.com/weeklyad",
        source_domain: "safeway.com",
        intent_key: "laundry_detergent",
        locationName: "Fort Belvoir",
        city: "Alexandria",
        state: "VA",
        latitude: 38.7189,
        longitude: -77.1494,
        merchant_name: "Safeway",
        store_name: "Safeway Alexandria",
      },
    },
  ];

  for (const scenario of officialEligibleCases) {
    const eligibility = evaluateEligibility(scenario.input);
    const plan = buildDisabledPlan(scenario.input);

    assert(`${scenario.label}: eligible_for_future_probe true`, eligibility.eligible_for_future_probe === true, JSON.stringify(eligibility));
    assert(`${scenario.label}: probe_enabled false`, eligibility.probe_enabled === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: fetch_allowed false`, eligibility.fetch_allowed === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_fetch false`, eligibility.would_fetch === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_call_ai false`, eligibility.would_call_ai === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_write_cache false`, eligibility.would_write_cache === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_return_public_cards false`, eligibility.would_return_public_cards === false, JSON.stringify(eligibility));

    assert(`${scenario.label}: plan mode`, plan.mode === "disabled_live_fetch_probe_plan", JSON.stringify(plan));
    assert(`${scenario.label}: plan probe flag false`, plan.probe_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: fetch_attempted false`, plan.fetch_attempted === false, JSON.stringify(plan));
    assert(`${scenario.label}: network_called false`, plan.network_called === false, JSON.stringify(plan));
    assert(`${scenario.label}: ai_called false`, plan.ai_called === false, JSON.stringify(plan));
    assert(`${scenario.label}: cache_read_enabled false`, plan.cache_read_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: cache_write_enabled false`, plan.cache_write_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: public_output_enabled false`, plan.public_output_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: no public cards returned`, plan.diagnostics?.no_public_cards_returned === true, JSON.stringify(plan.diagnostics));
  }

  const rejectedCases = [
    {
      label: "groupon URL blocked",
      input: {
        ...commonBase,
        source_url: "https://www.groupon.com/deals/eggs",
        source_domain: "groupon.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Groupon",
      },
      reason: "groupon_style_source_blocked",
    },
    {
      label: "RetailMeNot coupon URL blocked",
      input: {
        ...commonBase,
        source_url: "https://www.retailmenot.com/view/example",
        source_domain: "retailmenot.com",
        intent_key: "milk",
        locationName: "Katy",
        city: "Katy",
        state: "TX",
        latitude: 29.7858,
        longitude: -95.8245,
        merchant_name: "RetailMeNot",
      },
      reason: "generic_coupon_source_blocked",
    },
    {
      label: "promo-code roundup blocked",
      input: {
        ...commonBase,
        source_url: "https://deals.example.com/promo-codes-roundup",
        source_domain: "deals.example.com",
        source_type: "promo_code_roundup",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Deals Example",
      },
      reason: "promo_code_roundup_blocked",
    },
    {
      label: "private/account/login/inbox URL blocked",
      input: {
        ...commonBase,
        source_url: "https://merchant.example.com/account/login/inbox",
        source_domain: "merchant.example.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Merchant Example",
      },
      reason: "source_url_private_or_account_scoped",
    },
    {
      label: "national-only/free-shipping URL blocked",
      input: {
        ...commonBase,
        source_url: "https://shop.example.com/free-shipping-nationwide",
        source_domain: "shop.example.com",
        source_type: "national_online",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Shop Example",
      },
      reason: "national_or_free_shipping_only_source_blocked",
    },
    {
      label: "unknown item intent blocked",
      input: {
        ...commonBase,
        source_url: "https://www.marketbasket.com/weekly-ad/brockton",
        source_domain: "marketbasket.com",
        intent_key: "unknown_intent",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Market Basket",
      },
      reason: "unknown_item_intent_key",
    },
    {
      label: "missing location context blocked",
      input: {
        ...commonBase,
        source_url: "https://www.marketbasket.com/weekly-ad",
        source_domain: "marketbasket.com",
        intent_key: "eggs",
        radiusMiles: 10,
        merchant_name: "Market Basket",
      },
      reason: "location_context_required",
    },
    {
      label: "missing merchant/store anchor blocked",
      input: {
        ...commonBase,
        source_url: "https://www.marketbasket.com/weekly-ad",
        source_domain: "marketbasket.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
      },
      reason: "merchant_store_business_anchor_required",
    },
    {
      label: "source requiring login/account blocked",
      input: {
        ...commonBase,
        source_url: "https://merchant.example.com/deals",
        source_domain: "merchant.example.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Merchant Example",
        requires_login: true,
      },
      reason: "source_requires_login_or_account",
    },
    {
      label: "unsupported JS-required source blocked",
      input: {
        ...commonBase,
        source_url: "https://merchant.example.com/weekly-ad",
        source_domain: "merchant.example.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Merchant Example",
        requires_js: true,
      },
      reason: "source_requires_js_not_supported",
    },
    {
      label: "unsupported OCR-only source blocked",
      input: {
        ...commonBase,
        source_url: "https://merchant.example.com/flyer-image",
        source_domain: "merchant.example.com",
        intent_key: "eggs",
        locationName: "Brockton",
        city: "Brockton",
        state: "MA",
        latitude: 42.0834,
        longitude: -71.0184,
        merchant_name: "Merchant Example",
        requires_ocr: true,
      },
      reason: "source_requires_ocr_not_supported",
    },
  ];

  for (const scenario of rejectedCases) {
    const eligibility = evaluateEligibility(scenario.input);
    const plan = buildDisabledPlan(scenario.input);

    assert(`${scenario.label}: not future-eligible`, eligibility.eligible_for_future_probe === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: contains required block reason`, hasBlockReason(eligibility, scenario.reason), JSON.stringify(eligibility.block_reasons));
    assert(`${scenario.label}: probe_enabled false`, eligibility.probe_enabled === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: fetch_allowed false`, eligibility.fetch_allowed === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_fetch false`, eligibility.would_fetch === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_call_ai false`, eligibility.would_call_ai === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_write_cache false`, eligibility.would_write_cache === false, JSON.stringify(eligibility));
    assert(`${scenario.label}: would_return_public_cards false`, eligibility.would_return_public_cards === false, JSON.stringify(eligibility));

    assert(`${scenario.label}: fetch_attempted false`, plan.fetch_attempted === false, JSON.stringify(plan));
    assert(`${scenario.label}: network_called false`, plan.network_called === false, JSON.stringify(plan));
    assert(`${scenario.label}: ai_called false`, plan.ai_called === false, JSON.stringify(plan));
    assert(`${scenario.label}: cache_read_enabled false`, plan.cache_read_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: cache_write_enabled false`, plan.cache_write_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: public_output_enabled false`, plan.public_output_enabled === false, JSON.stringify(plan));
    assert(`${scenario.label}: no public cards returned`, plan.diagnostics?.no_public_cards_returned === true, JSON.stringify(plan.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof disabled live fetch probe contract checks passed.\n");
