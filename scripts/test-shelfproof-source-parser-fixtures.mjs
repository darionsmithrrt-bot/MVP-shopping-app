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
  buildShelfProofFirstRunBasketDiscoveryPlan,
  parseShelfProofSourceFixtureForFirstRunCandidates,
  adaptShelfProofSourceFixtureToFirstRunCandidate,
  normalizeShelfProofFirstRunDealCandidateForContract,
  evaluateShelfProofAppIdentifiedPublicOutputGate,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function flattenQueries(plan) {
  const plans = Array.isArray(plan?.plans) ? plan.plans : [];
  return plans.flatMap((entry) => (Array.isArray(entry.queries) ? entry.queries : []));
}

function summarizePipeline(results) {
  const rejectReasonCounts = {};
  const warningCounts = {};
  let adapterRejects = 0;
  let normalizationRejects = 0;
  let gateRejects = 0;
  let gatePasses = 0;

  const incrementAll = (bucket, values) => {
    for (const value of Array.isArray(values) ? values : []) {
      if (!value) continue;
      bucket[value] = (bucket[value] || 0) + 1;
    }
  };

  for (const row of results) {
    incrementAll(rejectReasonCounts, row.parserResult?.parser_reject_reasons);
    incrementAll(rejectReasonCounts, row.adapted?.adapter_reject_reasons);
    incrementAll(rejectReasonCounts, row.normalized?.reject_reasons);
    incrementAll(rejectReasonCounts, row.gateResult?.reject_reasons);

    incrementAll(warningCounts, row.parserResult?.parser_warnings);
    incrementAll(warningCounts, row.adapted?.adapter_warnings);
    incrementAll(warningCounts, row.normalized?.warnings);
    incrementAll(warningCounts, row.gateResult?.warnings);

    if (Array.isArray(row.adapted?.adapter_reject_reasons) && row.adapted.adapter_reject_reasons.length > 0) adapterRejects += 1;
    if (row.normalized?.eligible_for_public_output !== true) normalizationRejects += 1;
    if (row.gateResult?.eligible_for_public_output === true) {
      gatePasses += 1;
    } else {
      gateRejects += 1;
    }
  }

  return {
    mode: "diagnostics_only",
    user_facing_results_enabled: false,
    fetch_enabled: false,
    ai_enabled: false,
    cache_write_enabled: false,
    public_output_enabled: false,
    public_card_count: 0,
    fixture_count: results.length,
    adapter_rejections: adapterRejects,
    normalization_rejections: normalizationRejects,
    output_gate_rejections: gateRejects,
    output_gate_passes: gatePasses,
    reject_reason_counts: rejectReasonCounts,
    warning_counts: warningCounts,
    diagnostics: {
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      no_public_user_facing_output_activated: true,
    },
  };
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
  fail("source parser fixture block loadable", exportsObj.error);
} else {
  pass("source parser fixture block loadable");
}

const planner = exportsObj.buildShelfProofFirstRunBasketDiscoveryPlan;
const parseFixture = exportsObj.parseShelfProofSourceFixtureForFirstRunCandidates;
const adaptFixture = exportsObj.adaptShelfProofSourceFixtureToFirstRunCandidate;
const normalizeCandidate = exportsObj.normalizeShelfProofFirstRunDealCandidateForContract;
const evaluateGate = exportsObj.evaluateShelfProofAppIdentifiedPublicOutputGate;

assert("buildShelfProofFirstRunBasketDiscoveryPlan exists", typeof planner === "function", "missing planner helper");
assert("parseShelfProofSourceFixtureForFirstRunCandidates exists", typeof parseFixture === "function", "missing parser helper");
assert("adaptShelfProofSourceFixtureToFirstRunCandidate exists", typeof adaptFixture === "function", "missing adapter helper");
assert("normalizeShelfProofFirstRunDealCandidateForContract exists", typeof normalizeCandidate === "function", "missing normalization helper");
assert("evaluateShelfProofAppIdentifiedPublicOutputGate exists", typeof evaluateGate === "function", "missing output gate helper");

if (
  typeof planner === "function"
  && typeof parseFixture === "function"
  && typeof adaptFixture === "function"
  && typeof normalizeCandidate === "function"
  && typeof evaluateGate === "function"
) {
  const context = {
    viewerCity: "Brockton",
    viewerState: "MA",
    city: "Brockton",
    state: "MA",
    locationName: "Brockton",
    radiusMiles: 25,
    now: "2026-06-03T12:00:00.000Z",
  };

  const planSummary = planner({
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 25,
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    nearbyStores: ["Market Basket"],
    maxIntentCount: 8,
    maxQueriesPerIntent: 3,
    maxTotalQueries: 20,
  });
  const plannedQueries = flattenQueries(planSummary);
  assert("planner queries contain local/item query", plannedQueries.some((query) => /brockton|eggs|market basket/i.test(query)), JSON.stringify(plannedQueries.slice(0, 12)));
  assert(
    "planner avoids banned broad promo/national fragments",
    !plannedQueries.some((query) => /deals near me|promo codes|coupon codes|free shipping|nationwide deals|groupon deals|retailmenot deals/i.test(query)),
    JSON.stringify(plannedQueries.slice(0, 20)),
  );

  const fixtures = [
    {
      label: "Market Basket weekly ad eggs Brockton",
      expected: "allow",
      source_type: "official_weekly_ad_text",
      source_name: "Market Basket Weekly Ad",
      source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
      source_domain: "marketbasket.com",
      merchant_name: "Market Basket",
      store_name: "Market Basket Brockton",
      city: "Brockton",
      state: "MA",
      verified_place_name: "Market Basket Brockton",
      verified_address: "200 Montello St, Brockton, MA",
      verified_latitude: 42.0834,
      verified_longitude: -71.0184,
      distance_miles: 3.1,
      radius_verified: true,
      title: "Eggs 18 count $2.99",
      snippet: "Weekly ad special valid through 2026-06-30",
      page_text: "Market Basket weekly ad Brockton MA. Eggs on sale.",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.93,
    },
    {
      label: "H-E-B store page milk/ground beef Katy",
      expected: "allow",
      source_type: "official_store_page_text",
      source_name: "H-E-B",
      source_url: "https://www.heb.com/deals/katy-ground-beef",
      source_domain: "heb.com",
      merchant_name: "H-E-B",
      store_name: "H-E-B Katy",
      city: "Katy",
      state: "TX",
      verified_place_name: "H-E-B Katy",
      verified_address: "1550 Fry Rd, Katy, TX",
      verified_latitude: 29.7858,
      verified_longitude: -95.8245,
      distance_miles: 7.2,
      radius_verified: true,
      title: "Ground beef and milk deals",
      snippet: "Katy TX weekly savings",
      page_text: "Save on ground beef and milk. Valid through 2026-06-28.",
      known_item_intents: ["ground_beef", "milk"],
      extraction_confidence: 0.9,
      context: {
        viewerCity: "Katy",
        viewerState: "TX",
        city: "Katy",
        state: "TX",
        locationName: "Katy",
        radiusMiles: 25,
      },
    },
    {
      label: "KTA weekly savings Kailua-Kona eggs",
      expected: "allow",
      source_type: "local_grocery_promo_text",
      source_name: "KTA Super Stores Weekly Savings",
      source_url: "https://www.ktasuperstores.com/weekly-savings/kailua-kona-eggs",
      source_domain: "ktasuperstores.com",
      merchant_name: "KTA Super Stores",
      store_name: "KTA Kailua-Kona",
      city: "Kailua-Kona",
      state: "HI",
      verified_place_name: "KTA Kailua-Kona",
      verified_address: "75-1028 Henry St, Kailua-Kona, HI",
      verified_latitude: 19.6405,
      verified_longitude: -155.9969,
      distance_miles: 8.4,
      radius_verified: true,
      title: "KTA savings eggs and rice",
      snippet: "Local grocery promo",
      page_text: "Weekly savings for Kailua-Kona HI. Eggs and rice on sale.",
      known_item_intents: ["eggs", "rice"],
      extraction_confidence: 0.88,
      context: {
        viewerCity: "Kailua-Kona",
        viewerState: "HI",
        city: "Kailua-Kona",
        state: "HI",
        locationName: "Kailua-Kona",
        radiusMiles: 25,
      },
    },
    {
      label: "Safeway weekly-ad detergent Alexandria/Fort Belvoir",
      expected: "allow",
      source_type: "weekly_ad_item_block",
      source_name: "Safeway Weekly Ad",
      source_url: "https://local.safeway.com/va/alexandria/weeklyad/laundry-detergent",
      source_domain: "safeway.com",
      merchant_name: "Safeway",
      store_name: "Safeway Alexandria",
      city: "Alexandria",
      state: "VA",
      verified_place_name: "Safeway Alexandria",
      verified_address: "7460 Richmond Hwy, Alexandria, VA",
      verified_latitude: 38.7465,
      verified_longitude: -77.082,
      distance_miles: 6.5,
      radius_verified: true,
      title: "Laundry detergent weekly ad item block",
      snippet: "Near Fort Belvoir",
      page_text: "Safeway weekly ad Alexandria VA. Laundry detergent special.",
      known_item_intents: ["laundry_detergent"],
      extraction_confidence: 0.87,
      context: {
        viewerCity: "Alexandria",
        viewerState: "VA",
        city: "Alexandria",
        state: "VA",
        locationName: "Fort Belvoir",
        radiusMiles: 25,
      },
    },
    {
      label: "Groupon-style text",
      expected: "reject",
      source_type: "blocked_coupon_roundup_text",
      source_name: "Groupon",
      source_url: "https://www.groupon.com/deals/eggs",
      source_domain: "groupon.com",
      merchant_name: "Market Basket",
      city: "Brockton",
      state: "MA",
      title: "Groupon deal eggs",
      page_text: "Coupon code roundup promo code list",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.95,
      expectParserReason: "parser_groupon_style_source",
    },
    {
      label: "RetailMeNot coupon roundup text",
      expected: "reject",
      source_type: "blocked_coupon_roundup_text",
      source_name: "RetailMeNot",
      source_url: "https://www.retailmenot.com/view/grocery-coupons",
      source_domain: "retailmenot.com",
      merchant_name: "Generic Merchant",
      city: "Brockton",
      state: "MA",
      title: "Coupon code roundup",
      page_text: "Promo codes and coupon codes for groceries",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.92,
      expectParserReason: "parser_generic_coupon_roundup",
    },
    {
      label: "Food promo-code roundup text",
      expected: "reject",
      source_type: "blocked_coupon_roundup_text",
      source_name: "Food Coupons Hub",
      source_url: "https://example.com/promos/food-coupons",
      source_domain: "example.com",
      merchant_name: "Food Coupons Hub",
      city: "Brockton",
      state: "MA",
      title: "Food promo-code roundup",
      page_text: "Best promo code roundup and coupon code roundup",
      known_item_intents: ["milk"],
      extraction_confidence: 0.91,
      expectParserReason: "parser_generic_coupon_roundup",
    },
    {
      label: "Private account/login source text",
      expected: "reject",
      source_type: "blocked_private_account_text",
      source_name: "Account Portal",
      source_url: "https://store.example.com/account/login",
      source_domain: "store.example.com",
      merchant_name: "Private Store",
      city: "Brockton",
      state: "MA",
      title: "Login required",
      page_text: "Inbox and account page",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.9,
      expectParserReason: "parser_private_or_account_source",
    },
    {
      label: "Directory listing text",
      expected: "reject",
      source_type: "blocked_directory_listing_text",
      source_name: "Local Reviews Directory",
      source_url: "https://directory.example.com/local-listings",
      source_domain: "directory.example.com",
      merchant_name: "Directory",
      city: "Brockton",
      state: "MA",
      title: "Business listing and reviews",
      page_text: "Directory listing map and reviews",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.9,
      expectParserReason: "parser_directory_listing",
    },
    {
      label: "Houston local text for Hawaii viewer",
      expected: "reject",
      source_type: "blocked_nonlocal_text",
      source_name: "H-E-B Houston",
      source_url: "https://www.heb.com/deals/houston-eggs",
      source_domain: "heb.com",
      merchant_name: "H-E-B",
      city: "Houston",
      state: "TX",
      verified_place_name: "H-E-B Houston",
      verified_address: "123 Bayou Rd, Houston, TX",
      verified_latitude: 29.7604,
      verified_longitude: -95.3698,
      distance_miles: 4,
      radius_verified: true,
      title: "Egg deals Houston",
      page_text: "Weekly ad item block eggs",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.9,
      context: {
        viewerCity: "Kailua-Kona",
        viewerState: "HI",
        city: "Kailua-Kona",
        state: "HI",
        locationName: "Kailua-Kona",
        radiusMiles: 25,
      },
      expectParserReason: "parser_nonlocal_source",
      expectDownstreamReason: "nonlocal_source_blocked",
    },
    {
      label: "Low-confidence source text",
      expected: "reject",
      source_type: "retailer_search_result_text",
      source_name: "Unknown Search Snippet",
      source_url: "https://unknown.example.com/deal",
      source_domain: "unknown.example.com",
      merchant_name: "Unknown",
      city: "Brockton",
      state: "MA",
      verified_place_name: "Unknown Location",
      verified_address: "Unknown Address",
      verified_latitude: 42.09,
      verified_longitude: -71.02,
      distance_miles: 9,
      radius_verified: true,
      title: "Maybe eggs maybe milk maybe deal",
      page_text: "Uncertain content",
      extraction_confidence: 0.2,
      expectParserReason: "parser_low_confidence",
    },
    {
      label: "No item-intent match text",
      expected: "reject",
      source_type: "retailer_search_result_text",
      source_name: "General Store",
      source_url: "https://store.example.com/offers",
      source_domain: "store.example.com",
      merchant_name: "General Store",
      city: "Brockton",
      state: "MA",
      verified_place_name: "General Store Brockton",
      verified_address: "100 Main St, Brockton, MA",
      verified_latitude: 42.084,
      verified_longitude: -71.017,
      distance_miles: 2,
      radius_verified: true,
      title: "Grand opening celebration",
      page_text: "Come visit our store this weekend",
      extraction_confidence: 0.91,
      expectParserReason: "parser_no_item_intent_match",
    },
    {
      label: "No usable source URL",
      expected: "reject",
      source_type: "official_weekly_ad_text",
      source_name: "Market Basket Weekly Ad",
      source_url: "",
      source_domain: "marketbasket.com",
      merchant_name: "Market Basket",
      city: "Brockton",
      state: "MA",
      verified_place_name: "Market Basket Brockton",
      verified_address: "200 Montello St, Brockton, MA",
      verified_latitude: 42.0834,
      verified_longitude: -71.0184,
      distance_miles: 3,
      radius_verified: true,
      title: "Eggs weekly ad item",
      page_text: "Eggs on sale",
      known_item_intents: ["eggs"],
      extraction_confidence: 0.9,
      expectParserReason: "parser_missing_source_url",
    },
    {
      label: "Missing location context",
      expected: "reject",
      source_type: "retailer_search_result_text",
      source_name: "Anonymous Weekly Ad",
      source_url: "https://anon.example.com/weekly-ad",
      source_domain: "anon.example.com",
      merchant_name: "Anonymous Merchant",
      title: "Eggs weekly ad",
      page_text: "Eggs and milk weekly ad",
      known_item_intents: ["eggs", "milk"],
      extraction_confidence: 0.9,
      expectParserReason: "parser_missing_location_context",
      context: {
        viewerCity: "",
        viewerState: "",
        city: "",
        state: "",
        locationName: "",
        radiusMiles: 25,
      },
    },
  ];

  const pipelineRows = [];

  for (const fixture of fixtures) {
    const localContext = {
      ...context,
      ...(fixture.context || {}),
    };

    const parserResult = parseFixture(fixture, localContext);
    assert(`${fixture.label}: parser schema_version present`, typeof parserResult.schema_version === "string" && parserResult.schema_version.length > 0, JSON.stringify(parserResult));
    assert(`${fixture.label}: parser_name present`, parserResult.parser_name === "shelfproof_source_fixture_parser_v1", `actual: ${parserResult.parser_name}`);
    assert(`${fixture.label}: parser no fetch`, parserResult.diagnostics?.no_fetch_attempted === true, JSON.stringify(parserResult.diagnostics));
    assert(`${fixture.label}: parser no ai`, parserResult.diagnostics?.no_ai_called === true, JSON.stringify(parserResult.diagnostics));
    assert(`${fixture.label}: parser no cache write`, parserResult.diagnostics?.no_cache_write === true, JSON.stringify(parserResult.diagnostics));

    if (fixture.expected === "allow") {
      assert(`${fixture.label}: parser emits candidates`, Number(parserResult.parsed_candidate_count) > 0, JSON.stringify(parserResult));
      assert(`${fixture.label}: parser reject list empty`, Array.isArray(parserResult.parser_reject_reasons) && parserResult.parser_reject_reasons.length === 0, JSON.stringify(parserResult.parser_reject_reasons));
    } else {
      assert(`${fixture.label}: parser emitted zero candidates`, Number(parserResult.parsed_candidate_count) === 0, JSON.stringify(parserResult));
      assert(`${fixture.label}: parser has reject reason`, Array.isArray(parserResult.parser_reject_reasons) && parserResult.parser_reject_reasons.length > 0, JSON.stringify(parserResult.parser_reject_reasons));
      if (fixture.expectParserReason) {
        assert(`${fixture.label}: parser includes expected reject code`, parserResult.parser_reject_reasons.includes(fixture.expectParserReason), JSON.stringify(parserResult.parser_reject_reasons));
      }
    }

    if (fixture.expected === "allow") {
      for (const parsedCandidate of parserResult.parsed_candidates) {
        const adapted = adaptFixture(parsedCandidate, localContext);
        const normalized = normalizeCandidate(adapted, localContext);
        const gateResult = evaluateGate(normalized, localContext);

        pipelineRows.push({ fixture, parserResult, adapted, normalized, gateResult });

        assert(`${fixture.label}: adapter reject list empty`, Array.isArray(adapted.adapter_reject_reasons) && adapted.adapter_reject_reasons.length === 0, JSON.stringify(adapted.adapter_reject_reasons));
        assert(`${fixture.label}: normalization eligible`, normalized.eligible_for_public_output === true, JSON.stringify(normalized.reject_reasons));
        assert(`${fixture.label}: output gate eligible`, gateResult.eligible_for_public_output === true, JSON.stringify(gateResult.reject_reasons));
        assert(`${fixture.label}: output gate remains disabled`, gateResult.public_output_enabled === false, `actual: ${gateResult.public_output_enabled}`);
      }
    } else {
      const parsedCandidate = parserResult.parsed_candidates[0] || {
        source_type: fixture.source_type,
        source_name: fixture.source_name || null,
        source_url: fixture.source_url || null,
        source_domain: fixture.source_domain || null,
        title: fixture.title || null,
        snippet: fixture.snippet || null,
        page_text: fixture.page_text || null,
        item_intent_key: fixture.known_item_intents?.[0] || fixture.item_intent_key || "eggs",
        item_text: fixture.item_text || null,
        merchant_name: fixture.merchant_name || fixture.source_name || null,
        store_name: fixture.store_name || null,
        business_name: fixture.business_name || null,
        city: fixture.city || null,
        state: fixture.state || null,
        verified_place_name: fixture.verified_place_name || null,
        verified_address: fixture.verified_address || null,
        verified_latitude: fixture.verified_latitude ?? null,
        verified_longitude: fixture.verified_longitude ?? null,
        distance_miles: fixture.distance_miles ?? null,
        radius_verified: fixture.radius_verified === true,
        extraction_confidence: Number.isFinite(Number(fixture.extraction_confidence)) ? Number(fixture.extraction_confidence) : 0.9,
      };

      const adapted = adaptFixture(parsedCandidate, localContext);
      const normalized = normalizeCandidate(adapted, localContext);
      const gateResult = evaluateGate(normalized, localContext);

      pipelineRows.push({ fixture, parserResult, adapted, normalized, gateResult });

      const rejectedDownstream =
        (Array.isArray(adapted.adapter_reject_reasons) && adapted.adapter_reject_reasons.length > 0)
        || normalized.eligible_for_public_output !== true
        || gateResult.eligible_for_public_output !== true;
      assert(`${fixture.label}: rejected by parser or downstream`, rejectedDownstream, JSON.stringify({
        parser: parserResult.parser_reject_reasons,
        adapter: adapted.adapter_reject_reasons,
        normalization: normalized.reject_reasons,
        gate: gateResult.reject_reasons,
      }));

      if (fixture.expectDownstreamReason) {
        const downstreamReasons = [
          ...(Array.isArray(adapted.adapter_reject_reasons) ? adapted.adapter_reject_reasons : []),
          ...(Array.isArray(normalized.reject_reasons) ? normalized.reject_reasons : []),
          ...(Array.isArray(gateResult.reject_reasons) ? gateResult.reject_reasons : []),
        ];
        assert(`${fixture.label}: downstream includes expected reject code`, downstreamReasons.includes(fixture.expectDownstreamReason), JSON.stringify(downstreamReasons));
      }
    }
  }

  const summary = summarizePipeline(pipelineRows);
  assert("pipeline summary mode diagnostics_only", summary.mode === "diagnostics_only", `actual: ${summary.mode}`);
  assert("pipeline summary user_facing_results_enabled false", summary.user_facing_results_enabled === false, `actual: ${summary.user_facing_results_enabled}`);
  assert("pipeline summary fetch_enabled false", summary.fetch_enabled === false, `actual: ${summary.fetch_enabled}`);
  assert("pipeline summary ai_enabled false", summary.ai_enabled === false, `actual: ${summary.ai_enabled}`);
  assert("pipeline summary cache_write_enabled false", summary.cache_write_enabled === false, `actual: ${summary.cache_write_enabled}`);
  assert("pipeline summary public_output_enabled false", summary.public_output_enabled === false, `actual: ${summary.public_output_enabled}`);
  assert("pipeline summary public_card_count zero", summary.public_card_count === 0, `actual: ${summary.public_card_count}`);
  assert("pipeline summary no fetch attempted", summary.diagnostics.no_fetch_attempted === true, JSON.stringify(summary.diagnostics));
  assert("pipeline summary no ai called", summary.diagnostics.no_ai_called === true, JSON.stringify(summary.diagnostics));
  assert("pipeline summary no cache write", summary.diagnostics.no_cache_write === true, JSON.stringify(summary.diagnostics));
  assert("pipeline summary no public output path activated", summary.diagnostics.no_public_user_facing_output_activated === true, JSON.stringify(summary.diagnostics));

  assert("allowed fixtures produced output gate passes", summary.output_gate_passes >= 4, JSON.stringify(summary));
  assert("rejected fixtures contributed reject reasons", Object.keys(summary.reject_reason_counts).length > 0, JSON.stringify(summary.reject_reason_counts));
  assert("summary includes private/account rejection signal", (summary.reject_reason_counts.private_or_account_url_blocked || 0) > 0 || (summary.reject_reason_counts.parser_private_or_account_source || 0) > 0, JSON.stringify(summary.reject_reason_counts));
  assert("summary includes coupon/groupon rejection signal", (summary.reject_reason_counts.generic_coupon_source_blocked || 0) > 0 || (summary.reject_reason_counts.groupon_style_source_blocked || 0) > 0 || (summary.reject_reason_counts.parser_generic_coupon_roundup || 0) > 0 || (summary.reject_reason_counts.parser_groupon_style_source || 0) > 0, JSON.stringify(summary.reject_reason_counts));
  assert("summary includes nonlocal rejection signal", (summary.reject_reason_counts.nonlocal_source_blocked || 0) > 0 || (summary.reject_reason_counts.parser_nonlocal_source || 0) > 0, JSON.stringify(summary.reject_reason_counts));
  assert("summary includes low confidence rejection signal", (summary.reject_reason_counts.low_extraction_confidence || 0) > 0 || (summary.reject_reason_counts.parser_low_confidence || 0) > 0, JSON.stringify(summary.reject_reason_counts));
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof source parser fixture contract checks passed.\n");
