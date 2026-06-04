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

function loadGateExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  const lookupLine = readCatalogLookupLine(indexText);
  if (!plannerBlock || !schemaVersionLine || !catalogBlock || !lookupLine) {
    return { error: "contract_block_not_found" };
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
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function hasReject(result, gateKey) {
  return Array.isArray(result?.reject_reasons) && result.reject_reasons.includes(gateKey);
}

function gatePassed(result, gateKey) {
  const gate = (Array.isArray(result?.gate_results) ? result.gate_results : []).find((entry) => entry.gate_key === gateKey);
  return gate?.passed === true;
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadGateExports(indexText);

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);

if (exportsObj.error) {
  fail("public output gate block loadable", exportsObj.error);
} else {
  pass("public output gate block loadable");
}

const normalizeCandidate = exportsObj.normalizeShelfProofFirstRunDealCandidateForContract;
const evaluateGate = exportsObj.evaluateShelfProofAppIdentifiedPublicOutputGate;

if (typeof normalizeCandidate !== "function") {
  fail("normalize helper exists for gate input", "missing normalization helper");
} else {
  pass("normalize helper exists for gate input");
}

if (typeof evaluateGate !== "function") {
  fail("evaluateShelfProofAppIdentifiedPublicOutputGate exists", "missing public output gate helper");
} else {
  pass("evaluateShelfProofAppIdentifiedPublicOutputGate exists");

  const rawCandidate = {
    item_intent_key: "eggs",
    product_name: "Large Eggs 18 Count",
    merchant_name: "Market Basket",
    source_name: "Market Basket Weekly Ad",
    source_url: "https://www.shopmarketbasket.com/weekly-ad/eggs",
    sale_price: "$2.99",
    regular_price: "$3.99",
    savings_text: "Save $1.00",
    sale_terms: "Valid while supplies last",
    expiration_at: "2026-06-30",
    verified_place_name: "Market Basket Brockton",
    verified_address: "123 Main St, Brockton, MA",
    verified_latitude: 42.0834,
    verified_longitude: -71.0184,
    distance_miles: 3.2,
    radius_verified: true,
    local_relevance_type: "in_radius_verified",
    raw_text: "Large eggs 18 count on weekly ad",
    evidence_reason: "item_alias_match",
  };

  const normalized = normalizeCandidate(rawCandidate, { radius_miles: 10 });
  const gateContext = {
    viewerLatitude: 42.0834,
    viewerLongitude: -71.0184,
    radiusMiles: 10,
    locationName: "Brockton",
    feedContext: "public_home",
    now: "2026-06-03T12:00:00.000Z",
  };

  const validResult = evaluateGate(normalized, gateContext);

  assert("public_output_enabled is false", validResult.public_output_enabled === false, `actual: ${validResult.public_output_enabled}`);
  assert("eligible normalized candidate passes gate", validResult.eligible_for_public_output === true, JSON.stringify(validResult.reject_reasons));
  assert("safe_public_candidate present when eligible", validResult.safe_public_candidate && typeof validResult.safe_public_candidate === "object", JSON.stringify(validResult.safe_public_candidate));
  assert("gate source_url_http_https_required passed", gatePassed(validResult, "source_url_http_https_required"), JSON.stringify(validResult.gate_results));
  assert("gate source_url_not_private_required passed", gatePassed(validResult, "source_url_not_private_required"), JSON.stringify(validResult.gate_results));
  assert("gate local_usefulness_required passed", gatePassed(validResult, "local_usefulness_required"), JSON.stringify(validResult.gate_results));

  const deterministicAgain = evaluateGate(normalized, gateContext);
  assert("gate output deterministic for same input", JSON.stringify(validResult) === JSON.stringify(deterministicAgain), "gate output changed across identical runs");

  const ineligibleNormalized = { ...normalized, eligible_for_public_output: false };
  const failNormalized = evaluateGate(ineligibleNormalized, gateContext);
  assert("reject when normalized candidate is not eligible", hasReject(failNormalized, "normalized_candidate_eligible_required"), JSON.stringify(failNormalized.reject_reasons));

  const privateUrl = evaluateGate({ ...normalized, source_url: "https://merchant.example.com/account/login" }, gateContext);
  assert("reject private source URL", hasReject(privateUrl, "source_url_not_private_required"), JSON.stringify(privateUrl.reject_reasons));

  const missingMerchant = evaluateGate({ ...normalized, merchant_name: "" }, gateContext);
  assert("reject missing merchant anchor", hasReject(missingMerchant, "merchant_store_business_anchor_required"), JSON.stringify(missingMerchant.reject_reasons));

  const unknownIntent = evaluateGate({ ...normalized, item_intent_key: "unknown_key" }, gateContext);
  assert("reject unknown item intent", hasReject(unknownIntent, "known_item_intent_required"), JSON.stringify(unknownIntent.reject_reasons));

  const intentMismatch = evaluateGate(
    {
      ...normalized,
      product_name: "Laptop deal",
      display_title: "Laptop markdown",
      evidence_reason: "electronics_only",
    },
    gateContext,
  );
  assert("reject intent text mismatch", hasReject(intentMismatch, "item_intent_match_required"), JSON.stringify(intentMismatch.reject_reasons));

  const missingPlace = evaluateGate({ ...normalized, verified_place_name: "", verified_address: "" }, gateContext);
  assert("reject missing verified place/address", hasReject(missingPlace, "verified_redeemable_location_required"), JSON.stringify(missingPlace.reject_reasons));

  const missingCoords = evaluateGate({ ...normalized, verified_latitude: null, verified_longitude: null }, gateContext);
  assert("reject missing coordinates", hasReject(missingCoords, "verified_coordinates_required"), JSON.stringify(missingCoords.reject_reasons));

  const invalidDistance = evaluateGate({ ...normalized, distance_miles: -1 }, gateContext);
  assert("reject invalid distance", hasReject(invalidDistance, "distance_miles_required"), JSON.stringify(invalidDistance.reject_reasons));

  const radiusFalse = evaluateGate({ ...normalized, radius_verified: false }, gateContext);
  assert("reject radius not verified", hasReject(radiusFalse, "radius_verified_required"), JSON.stringify(radiusFalse.reject_reasons));

  const outsideRadius = evaluateGate({ ...normalized, distance_miles: 22.5 }, gateContext);
  assert("reject outside selected radius", hasReject(outsideRadius, "distance_miles_within_radius_required"), JSON.stringify(outsideRadius.reject_reasons));

  const lowUsefulness = evaluateGate({ ...normalized, local_relevance_type: "nonlocal_reject" }, gateContext);
  assert("reject non-local usefulness", hasReject(lowUsefulness, "local_usefulness_required"), JSON.stringify(lowUsefulness.reject_reasons));

  const missingRadiusInContext = evaluateGate(normalized, { ...gateContext, radiusMiles: null });
  assert("reject when selected radius missing", hasReject(missingRadiusInContext, "distance_miles_within_radius_required"), JSON.stringify(missingRadiusInContext.reject_reasons));

  const requiredTopLevelKeys = [
    "schema_version",
    "eligible_for_public_output",
    "public_output_enabled",
    "reject_reasons",
    "warnings",
    "gate_results",
    "safe_public_candidate",
    "diagnostics",
  ];
  const missingTopLevel = requiredTopLevelKeys.filter((key) => !Object.prototype.hasOwnProperty.call(validResult, key));
  assert("output shape includes required top-level keys", missingTopLevel.length === 0, JSON.stringify(missingTopLevel));

  const diagnostics = validResult.diagnostics || {};
  assert("diagnostics no_fetch_attempted true", diagnostics.no_fetch_attempted === true, `actual: ${diagnostics.no_fetch_attempted}`);
  assert("diagnostics no_ai_called true", diagnostics.no_ai_called === true, `actual: ${diagnostics.no_ai_called}`);
  assert("diagnostics no_cache_write true", diagnostics.no_cache_write === true, `actual: ${diagnostics.no_cache_write}`);
  assert("diagnostics no_public_cards_returned true", diagnostics.no_public_cards_returned === true, `actual: ${diagnostics.no_public_cards_returned}`);
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof app-identified public output gate contract checks passed.\n");
