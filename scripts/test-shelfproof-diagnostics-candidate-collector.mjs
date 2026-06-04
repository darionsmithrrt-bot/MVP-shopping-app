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

function loadExports(indexText) {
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
  buildShelfProofFirstRunBasketDiscoveryPlan,
  normalizeShelfProofFirstRunDealCandidateForContract,
  evaluateShelfProofAppIdentifiedPublicOutputGate,
  adaptShelfProofSourceFixtureToFirstRunCandidate,
  collectShelfProofFirstRunCandidatesDiagnosticsOnly,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function flattenQueries(summary) {
  const plans = Array.isArray(summary?.orchestration_summary?.plans)
    ? summary.orchestration_summary.plans
    : [];
  return plans.flatMap((plan) => (Array.isArray(plan.queries) ? plan.queries : []));
}

function runDiagnostics(collect, input) {
  const output = collect(input);
  assert("mode diagnostics_only", output.mode === "diagnostics_only", `actual: ${output.mode}`);
  assert("user_facing_results_enabled false", output.user_facing_results_enabled === false, `actual: ${output.user_facing_results_enabled}`);
  assert("fetch_enabled false", output.fetch_enabled === false, `actual: ${output.fetch_enabled}`);
  assert("ai_enabled false", output.ai_enabled === false, `actual: ${output.ai_enabled}`);
  assert("cache_write_enabled false", output.cache_write_enabled === false, `actual: ${output.cache_write_enabled}`);
  assert("public_output_enabled false", output.public_output_enabled === false, `actual: ${output.public_output_enabled}`);
  assert("public_card_count zero", output.public_card_count === 0, `actual: ${output.public_card_count}`);
  assert("orchestration summary present", Boolean(output.orchestration_summary && typeof output.orchestration_summary === "object"), JSON.stringify(output.orchestration_summary));
  assert("safe_public_candidates_preview array", Array.isArray(output.safe_public_candidates_preview), "preview missing");
  return output;
}

function hasRejectCount(result, key) {
  return Number(result?.reject_reason_counts?.[key] || 0) > 0 || Number(result?.diagnostics?.[key] || 0) > 0;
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
  fail("diagnostics collector block loadable", exportsObj.error);
} else {
  pass("diagnostics collector block loadable");
}

const collect = exportsObj.collectShelfProofFirstRunCandidatesDiagnosticsOnly;
assert("collectShelfProofFirstRunCandidatesDiagnosticsOnly exists", typeof collect === "function", "missing function");

if (typeof collect === "function") {
  const brocktonResult = runDiagnostics(collect, {
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    nearbyStores: ["Market Basket"],
    intentKeys: ["eggs"],
    maxIntentCount: 8,
    maxQueriesPerIntent: 3,
    maxTotalQueries: 20,
    sourceFixtures: [
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
        distance_miles: 52,
        radius_verified: true,
        extraction_confidence: 0.86,
      },
    ],
  });

  assert("collector planned queries include item-first search", flattenQueries(brocktonResult).some((query) => query.includes("Brockton") || query.includes("eggs")), JSON.stringify(flattenQueries(brocktonResult).slice(0, 10)));
  assert("collector planned queries exclude banned broad fragments", !flattenQueries(brocktonResult).some((query) => /deals near me|promo codes|coupon codes|free shipping|nationwide deals|groupon deals|retailmenot deals/i.test(query)), JSON.stringify(flattenQueries(brocktonResult).slice(0, 20)));
  assert("collector source fixture count matches", brocktonResult.source_fixture_count === 10, `actual: ${brocktonResult.source_fixture_count}`);
  assert("collector adapted candidate count matches", brocktonResult.adapted_candidate_count === 10, `actual: ${brocktonResult.adapted_candidate_count}`);
  assert("collector normalization eligible count includes allowed fixture", brocktonResult.normalization_eligible_count >= 1, `actual: ${brocktonResult.normalization_eligible_count}`);
  assert("collector output gate pass count includes allowed fixture", brocktonResult.output_gate_pass_count >= 1, `actual: ${brocktonResult.output_gate_pass_count}`);
  assert("collector safe public preview is contract-only", Array.isArray(brocktonResult.safe_public_candidates_preview) && brocktonResult.safe_public_candidates_preview.every((entry) => entry.contract_only_preview === true), JSON.stringify(brocktonResult.safe_public_candidates_preview));
  assert("allowed pass is not returned as public card", brocktonResult.public_card_count === 0, `actual: ${brocktonResult.public_card_count}`);
  assert("allowed pass keeps public output disabled", brocktonResult.public_output_enabled === false, `actual: ${brocktonResult.public_output_enabled}`);
  assert("adapter rejection count includes explicit blocked fixtures", brocktonResult.diagnostics.adapter_rejections >= 8, `actual: ${brocktonResult.diagnostics.adapter_rejections}`);
  assert("source URL rejection counted", hasRejectCount(brocktonResult, "missing_source_url_blocked") || hasRejectCount(brocktonResult, "private_or_account_url_blocked"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("generic coupon rejection counted", hasRejectCount(brocktonResult, "generic_coupon_source_blocked"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("groupon rejection counted", hasRejectCount(brocktonResult, "groupon_style_source_blocked"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("promo roundup rejection counted", hasRejectCount(brocktonResult, "promo_code_roundup_blocked"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("low confidence rejection counted", hasRejectCount(brocktonResult, "low_extraction_confidence"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("missing location rejection counted", hasRejectCount(brocktonResult, "missing_verified_location_blocked") || hasRejectCount(brocktonResult, "verified_redeemable_location_required"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("missing source rejection counted", hasRejectCount(brocktonResult, "missing_source_url_blocked"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("unknown intent rejection counted", hasRejectCount(brocktonResult, "unknown_item_intent_key") || hasRejectCount(brocktonResult, "item_intent_key_not_in_first_run_catalog"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("out-of-radius rejection counted", hasRejectCount(brocktonResult, "out_of_radius_blocked") || hasRejectCount(brocktonResult, "distance_miles_within_radius_required"), JSON.stringify(brocktonResult.reject_reason_counts));
  assert("item intent coverage includes eggs", Number(brocktonResult.item_intent_coverage?.coverage_by_item_intent?.eggs?.output_gate_pass_count || 0) >= 1, JSON.stringify(brocktonResult.item_intent_coverage));
  assert("merchant/source coverage includes Market Basket", Object.keys(brocktonResult.store_anchor_coverage?.coverage_by_merchant_source || {}).some((key) => key.includes("market basket") || key.includes("marketbasket")), JSON.stringify(brocktonResult.store_anchor_coverage));
  assert("failure reason summary is present", Array.isArray(brocktonResult.diagnostics.failure_reason_summary) && brocktonResult.diagnostics.failure_reason_summary.length > 0, JSON.stringify(brocktonResult.diagnostics.failure_reason_summary));
  assert("brain runtime flags remain false", /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText), "ENABLE_SHELFPROOF_DEAL_BRAIN changed");

  const houstonResult = runDiagnostics(collect, {
    latitude: 19.6405,
    longitude: -155.9969,
    radiusMiles: 25,
    locationName: "Kailua-Kona",
    city: "Kailua-Kona",
    state: "HI",
    nearbyStores: ["KTA Super Stores"],
    sourceFixtures: [
      {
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
      },
    ],
  });
  assert("Houston-for-Hawaii rejected as nonlocal in collector", hasRejectCount(houstonResult, "nonlocal_source_blocked"), JSON.stringify(houstonResult.reject_reason_counts));
  assert("Houston-for-Hawaii collector returns zero public cards", houstonResult.public_card_count === 0, `actual: ${houstonResult.public_card_count}`);
  assert("Houston-for-Hawaii collector keeps public output disabled", houstonResult.public_output_enabled === false, `actual: ${houstonResult.public_output_enabled}`);

  const emptyResult = runDiagnostics(collect, {
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    nearbyStores: ["Market Basket"],
    sourceFixtures: [],
  });
  assert("empty collector explains no fixtures", Array.isArray(emptyResult.diagnostics.failure_reason_summary) && emptyResult.diagnostics.failure_reason_summary.includes("no_fixtures"), JSON.stringify(emptyResult.diagnostics.failure_reason_summary));
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof diagnostics-only candidate collector checks passed.\n");
