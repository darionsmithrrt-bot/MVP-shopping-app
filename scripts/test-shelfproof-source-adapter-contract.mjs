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
  normalizeShelfProofFirstRunDealCandidateForContract,
  evaluateShelfProofAppIdentifiedPublicOutputGate,
  adaptShelfProofSourceFixtureToFirstRunCandidate,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function hasRejectReason(result, reason) {
  return Array.isArray(result?.adapter_reject_reasons)
    ? result.adapter_reject_reasons.includes(reason)
    : Array.isArray(result?.reject_reasons) && result.reject_reasons.includes(reason);
}

function runChain(adapt, normalize, gate, fixture, context) {
  const adapted = adapt(fixture, context);
  const normalized = normalize(adapted, context);
  const gateResult = gate(normalized, context);
  return { adapted, normalized, gateResult };
}

function assertChainPass(label, adapt, normalize, gate, fixture, context) {
  const { adapted, normalized, gateResult } = runChain(adapt, normalize, gate, fixture, context);
  assert(`${label}: adapter reject list empty`, Array.isArray(adapted.adapter_reject_reasons) && adapted.adapter_reject_reasons.length === 0, JSON.stringify(adapted.adapter_reject_reasons));
  assert(`${label}: normalization eligible`, normalized.eligible_for_public_output === true, JSON.stringify(normalized.reject_reasons));
  assert(`${label}: gate eligible`, gateResult.eligible_for_public_output === true, JSON.stringify(gateResult.reject_reasons));
  assert(`${label}: public_output_enabled false`, gateResult.public_output_enabled === false, `actual: ${gateResult.public_output_enabled}`);
  assert(`${label}: safe_public_candidate exists`, gateResult.safe_public_candidate && typeof gateResult.safe_public_candidate === "object", JSON.stringify(gateResult.safe_public_candidate));
  return { adapted, normalized, gateResult };
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY changed",
);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE changed",
);

if (exportsObj.error) {
  fail("source adapter contract block loadable", exportsObj.error);
} else {
  pass("source adapter contract block loadable");
}

const adaptSource = exportsObj.adaptShelfProofSourceFixtureToFirstRunCandidate;
const normalizeCandidate = exportsObj.normalizeShelfProofFirstRunDealCandidateForContract;
const evaluateGate = exportsObj.evaluateShelfProofAppIdentifiedPublicOutputGate;

assert("adaptShelfProofSourceFixtureToFirstRunCandidate exists", typeof adaptSource === "function", "missing function");
assert("normalizeShelfProofFirstRunDealCandidateForContract exists", typeof normalizeCandidate === "function", "missing function");
assert("evaluateShelfProofAppIdentifiedPublicOutputGate exists", typeof evaluateGate === "function", "missing function");

if (typeof adaptSource === "function" && typeof normalizeCandidate === "function" && typeof evaluateGate === "function") {
  const brocktonContext = {
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    viewerLatitude: 42.0834,
    viewerLongitude: -71.0184,
    locationName: "Brockton",
    feedContext: "public_home",
    now: "2026-06-03T12:00:00.000Z",
  };
  const katyContext = {
    city: "Katy",
    state: "TX",
    radiusMiles: 15,
    viewerLatitude: 29.7858,
    viewerLongitude: -95.8245,
    locationName: "Katy",
    feedContext: "public_home",
    now: "2026-06-03T12:00:00.000Z",
  };
  const kailuaKonaContext = {
    city: "Kailua-Kona",
    state: "HI",
    radiusMiles: 25,
    viewerLatitude: 19.6405,
    viewerLongitude: -155.9969,
    locationName: "Kailua-Kona",
    feedContext: "public_home",
    now: "2026-06-03T12:00:00.000Z",
  };
  const fortBelvoirContext = {
    city: "Alexandria",
    state: "VA",
    radiusMiles: 25,
    viewerLatitude: 38.7186,
    viewerLongitude: -77.1553,
    locationName: "Fort Belvoir",
    feedContext: "public_home",
    now: "2026-06-03T12:00:00.000Z",
  };

  const marketBasketFixture = {
    source_type: "official_weekly_ad",
    source_name: "Market Basket Weekly Ad",
    source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
    source_domain: "marketbasket.com",
    title: "Eggs 18 count",
    snippet: "Weekly ad special for Brockton MA",
    page_text: "Eggs weekly ad in Brockton Massachusetts",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    business_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    verified_place_name: "Market Basket Brockton",
    verified_address: "200 Montello St, Brockton, MA",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.1,
    radius_verified: true,
    sale_price: "$2.99",
    regular_price: "$3.99",
    savings_text: "Save $1.00",
    sale_terms: "Valid while supplies last",
    expiration_at: "2026-06-30",
    extraction_confidence: 0.91,
    evidence_reason: "official_weekly_ad_local_match",
  };

  const hebFixture = {
    source_type: "official_store_page",
    source_name: "H-E-B",
    source_url: "https://www.heb.com/product-detail/ground-beef-katy",
    source_domain: "heb.com",
    title: "Ground Beef",
    snippet: "Katy TX store page special",
    page_text: "Ground beef sale in Katy TX",
    item_intent_key: "ground_beef",
    item_text: "ground beef",
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    business_name: "H-E-B",
    city: "Katy",
    state: "TX",
    verified_place_name: "H-E-B Katy",
    verified_address: "123 Market Ln, Katy, TX",
    verified_latitude: 29.7858,
    verified_longitude: -95.8245,
    distance_miles: 4.2,
    radius_verified: true,
    sale_price: "$4.49",
    regular_price: "$5.99",
    savings_text: "Save $1.50",
    sale_terms: "In-store and online",
    expiration_at: "2026-06-30",
    extraction_confidence: 0.89,
    evidence_reason: "official_store_page_local_match",
  };

  const ktaFixture = {
    source_type: "official_weekly_ad",
    source_name: "KTA Super Stores Weekly Ad",
    source_url: "https://www.ktasuperstores.com/weekly-ad/kailua-kona-eggs",
    source_domain: "ktasuperstores.com",
    title: "Eggs weekly ad",
    snippet: "Kailua-Kona HI weekly ad",
    page_text: "Eggs and laundry detergent available locally",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "KTA Super Stores",
    store_name: "KTA Kailua-Kona",
    business_name: "KTA Super Stores",
    city: "Kailua-Kona",
    state: "HI",
    verified_place_name: "KTA Kailua-Kona",
    verified_address: "75-1028 Henry St, Kailua-Kona, HI",
    verified_latitude: 19.6405,
    verified_longitude: -155.9969,
    distance_miles: 2.8,
    radius_verified: true,
    sale_price: "$4.99",
    regular_price: "$5.99",
    savings_text: "Save $1.00",
    sale_terms: "Weekly ad",
    expiration_at: "2026-06-30",
    extraction_confidence: 0.86,
    evidence_reason: "official_weekly_ad_local_match",
  };

  const fortBelvoirFixture = {
    source_type: "local_grocery_promo",
    source_name: "Safeway Weekly Ad",
    source_url: "https://www.safeway.com/weekly-ad/alexandria-detergent",
    source_domain: "safeway.com",
    title: "Laundry detergent sale",
    snippet: "Alexandria VA local promo",
    page_text: "Laundry detergent deals near Fort Belvoir Alexandria VA",
    item_intent_key: "laundry_detergent",
    item_text: "laundry detergent",
    merchant_name: "Safeway",
    store_name: "Safeway Alexandria",
    business_name: "Safeway",
    city: "Alexandria",
    state: "VA",
    verified_place_name: "Safeway Alexandria",
    verified_address: "900 Duke St, Alexandria, VA",
    verified_latitude: 38.8048,
    verified_longitude: -77.0469,
    distance_miles: 9.4,
    radius_verified: true,
    sale_price: "$8.99",
    regular_price: "$11.99",
    savings_text: "Save $3.00",
    sale_terms: "Local promo",
    expiration_at: "2026-06-30",
    extraction_confidence: 0.88,
    evidence_reason: "local_grocery_promo_verified",
  };

  const allowedCases = [
    ["Market Basket eggs Brockton", marketBasketFixture, brocktonContext],
    ["H-E-B ground beef Katy", hebFixture, katyContext],
    ["KTA eggs Kailua-Kona", ktaFixture, kailuaKonaContext],
    ["Safeway detergent Alexandria/Fort Belvoir", fortBelvoirFixture, fortBelvoirContext],
  ];

  for (const [label, fixture, context] of allowedCases) {
    const { adapted, normalized, gateResult } = assertChainPass(label, adaptSource, normalizeCandidate, evaluateGate, fixture, context);
    assert(`${label}: adapter confidence numeric`, Number.isFinite(adapted.adapter_confidence_score), `actual: ${adapted.adapter_confidence_score}`);
    const requiredKeys = [
      "item_intent_key",
      "product_name",
      "merchant_name",
      "source_name",
      "source_url",
      "deal_url",
      "sale_price",
      "regular_price",
      "savings_text",
      "sale_terms",
      "expiration_at",
      "verified_place_name",
      "verified_address",
      "verified_latitude",
      "verified_longitude",
      "distance_miles",
      "radius_verified",
      "local_relevance_type",
      "raw_text",
      "evidence_reason",
      "adapter_reject_reasons",
      "adapter_warnings",
      "adapter_confidence_score",
    ];
    const missing = requiredKeys.filter((key) => !Object.prototype.hasOwnProperty.call(adapted, key));
    assert(`${label}: adapter output includes required keys`, missing.length === 0, JSON.stringify(missing));
    assert(`${label}: adapter reject reasons empty`, adapted.adapter_reject_reasons.length === 0, JSON.stringify(adapted.adapter_reject_reasons));
    assert(`${label}: normalized eligible`, normalized.eligible_for_public_output === true, JSON.stringify(normalized.reject_reasons));
    assert(`${label}: gate eligible`, gateResult.eligible_for_public_output === true, JSON.stringify(gateResult.reject_reasons));
  }

  const grouponFixture = {
    source_type: "blocked_generic_coupon_page",
    source_name: "Groupon",
    source_url: "https://www.groupon.com/deals/eggs-boston",
    source_domain: "groupon.com",
    title: "Groupon deal: Eggs",
    snippet: "coupon code roundup",
    page_text: "promo code roundup for groceries",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    extraction_confidence: 0.95,
  };
  const grouponAdapted = adaptSource(grouponFixture, brocktonContext);
  assert("Groupon-style source rejected explicitly", hasRejectReason(grouponAdapted, "groupon_style_source_blocked"), JSON.stringify(grouponAdapted.adapter_reject_reasons));

  const retailMeNotFixture = {
    source_type: "blocked_generic_coupon_page",
    source_name: "RetailMeNot",
    source_url: "https://www.retailmenot.com/view/eggs-coupon",
    source_domain: "retailmenot.com",
    title: "Coupon code roundup for eggs",
    snippet: "RetailMeNot groceries",
    page_text: "promo code roundup and coupon code roundup",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    extraction_confidence: 0.96,
  };
  const retailMeNotAdapted = adaptSource(retailMeNotFixture, brocktonContext);
  assert("RetailMeNot/coupon source rejected explicitly", hasRejectReason(retailMeNotAdapted, "generic_coupon_source_blocked") || hasRejectReason(retailMeNotAdapted, "promo_code_roundup_blocked"), JSON.stringify(retailMeNotAdapted.adapter_reject_reasons));

  const promoRoundupFixture = {
    source_type: "official_store_page",
    source_name: "Example Store",
    source_url: "https://www.example.com/promos/grocery-promo-code-roundup",
    source_domain: "example.com",
    title: "Food promo code roundup",
    snippet: "promo code roundup",
    page_text: "promo code roundup for groceries and coupon code roundup",
    item_intent_key: "milk",
    item_text: "milk",
    merchant_name: "Example Store",
    city: "Brockton",
    state: "MA",
    extraction_confidence: 0.93,
  };
  const promoRoundupAdapted = adaptSource(promoRoundupFixture, brocktonContext);
  assert("Promo code roundup rejected explicitly", hasRejectReason(promoRoundupAdapted, "promo_code_roundup_blocked"), JSON.stringify(promoRoundupAdapted.adapter_reject_reasons));

  const privateUrlFixture = {
    source_type: "blocked_private_or_account_page",
    source_name: "Account Login",
    source_url: "https://www.example.com/account/login?next=weekly-ad",
    source_domain: "example.com",
    title: "Weekly ad",
    snippet: "Account-only page",
    page_text: "Login required",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Example Store",
    city: "Brockton",
    state: "MA",
    extraction_confidence: 0.9,
  };
  const privateAdapted = adaptSource(privateUrlFixture, brocktonContext);
  assert("Private/account URL rejected explicitly", hasRejectReason(privateAdapted, "private_or_account_url_blocked"), JSON.stringify(privateAdapted.adapter_reject_reasons));

  const nationalOnlyFixture = {
    source_type: "official_store_page",
    source_name: "National Online Deals",
    source_url: "https://www.example.com/nationwide-eggs",
    source_domain: "example.com",
    title: "Free shipping nationwide",
    snippet: "available online only",
    page_text: "nationwide free shipping online only",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Example Store",
    city: "Brockton",
    state: "MA",
    extraction_confidence: 0.92,
  };
  const nationalOnlyAdapted = adaptSource(nationalOnlyFixture, brocktonContext);
  assert("National-only source rejected explicitly", hasRejectReason(nationalOnlyAdapted, "national_only_source_blocked"), JSON.stringify(nationalOnlyAdapted.adapter_reject_reasons));

  const nonlocalHoustonFixture = {
    source_type: "blocked_nonlocal_result",
    source_name: "H-E-B",
    source_url: "https://www.heb.com/deals/houston-eggs",
    source_domain: "heb.com",
    title: "Eggs sale in Houston",
    snippet: "Houston TX store page",
    page_text: "Houston Texas deal",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "H-E-B",
    city: "Houston",
    state: "TX",
    verified_place_name: "H-E-B Houston",
    verified_address: "123 Bayou Rd, Houston, TX",
    verified_latitude: 29.7604,
    verified_longitude: -95.3698,
    distance_miles: 4.2,
    radius_verified: true,
    extraction_confidence: 0.92,
  };
  const nonlocalAdapted = adaptSource(nonlocalHoustonFixture, kailuaKonaContext);
  assert("Houston-for-Hawaii source rejected as nonlocal", hasRejectReason(nonlocalAdapted, "nonlocal_source_blocked"), JSON.stringify(nonlocalAdapted.adapter_reject_reasons));

  const lowConfidenceFixture = {
    source_type: "official_weekly_ad",
    source_name: "Market Basket Weekly Ad",
    source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs-low-confidence",
    source_domain: "marketbasket.com",
    title: "Eggs 18 count",
    snippet: "Brockton MA weekly ad",
    page_text: "Eggs weekly ad in Brockton Massachusetts",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    verified_place_name: "Market Basket Brockton",
    verified_address: "200 Montello St, Brockton, MA",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.1,
    radius_verified: true,
    extraction_confidence: 0.2,
  };
  const lowConfidenceAdapted = adaptSource(lowConfidenceFixture, brocktonContext);
  assert("Low extraction confidence rejected explicitly", hasRejectReason(lowConfidenceAdapted, "low_extraction_confidence"), JSON.stringify(lowConfidenceAdapted.adapter_reject_reasons));

  const missingLocationFixture = {
    source_type: "official_weekly_ad",
    source_name: "Market Basket Weekly Ad",
    source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs-no-location",
    source_domain: "marketbasket.com",
    title: "Eggs 18 count",
    snippet: "Brockton MA weekly ad",
    page_text: "Eggs weekly ad in Brockton Massachusetts",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    verified_place_name: "",
    verified_address: "",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.1,
    radius_verified: true,
    extraction_confidence: 0.9,
  };
  const missingLocationAdapted = adaptSource(missingLocationFixture, brocktonContext);
  assert("Missing verified location rejected explicitly", hasRejectReason(missingLocationAdapted, "missing_verified_location_blocked"), JSON.stringify(missingLocationAdapted.adapter_reject_reasons));

  const missingSourceUrlFixture = {
    source_type: "official_weekly_ad",
    source_name: "Market Basket Weekly Ad",
    source_url: "",
    deal_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
    source_domain: "marketbasket.com",
    title: "Eggs 18 count",
    snippet: "Brockton MA weekly ad",
    page_text: "Eggs weekly ad in Brockton Massachusetts",
    item_intent_key: "eggs",
    item_text: "eggs",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    verified_place_name: "Market Basket Brockton",
    verified_address: "200 Montello St, Brockton, MA",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.1,
    radius_verified: true,
    extraction_confidence: 0.9,
  };
  const missingSourceUrlAdapted = adaptSource(missingSourceUrlFixture, brocktonContext);
  assert("Missing source URL rejected explicitly", hasRejectReason(missingSourceUrlAdapted, "missing_source_url_blocked"), JSON.stringify(missingSourceUrlAdapted.adapter_reject_reasons));

  const unknownIntentFixture = {
    source_type: "official_weekly_ad",
    source_name: "Market Basket Weekly Ad",
    source_url: "https://www.marketbasket.com/weekly-ad/mystery-item",
    source_domain: "marketbasket.com",
    title: "Mystery item",
    snippet: "Brockton MA weekly ad",
    page_text: "Mystery item weekly ad in Brockton Massachusetts",
    item_intent_key: "mystery_item",
    item_text: "mystery item",
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    verified_place_name: "Market Basket Brockton",
    verified_address: "200 Montello St, Brockton, MA",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.1,
    radius_verified: true,
    extraction_confidence: 0.9,
  };
  const unknownIntentAdapted = adaptSource(unknownIntentFixture, brocktonContext);
  const unknownIntentNormalized = normalizeCandidate(unknownIntentAdapted, brocktonContext);
  const unknownIntentGate = evaluateGate(unknownIntentNormalized, brocktonContext);
  assert("Unknown item intent rejected by normalization", unknownIntentNormalized.eligible_for_public_output === false, JSON.stringify(unknownIntentNormalized.reject_reasons));
  assert("Unknown item intent blocked by output gate", unknownIntentGate.eligible_for_public_output === false, JSON.stringify(unknownIntentGate.reject_reasons));
  assert("Unknown item intent keeps adapter path deterministic", Number.isFinite(unknownIntentAdapted.adapter_confidence_score), `actual: ${unknownIntentAdapted.adapter_confidence_score}`);

  const deterministicA = adaptSource(marketBasketFixture, brocktonContext);
  const deterministicB = adaptSource(marketBasketFixture, brocktonContext);
  assert("Adapter deterministic for same input", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "adapter output changed across identical runs");
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof source adapter contract checks passed.\n");
