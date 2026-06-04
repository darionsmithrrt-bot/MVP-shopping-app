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
    return { error: "contract_block_not_found" };
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { info() {}, warn() {}, error() {}, log() {} },
    URL,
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
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function hasReject(normalized, reason) {
  return Array.isArray(normalized?.reject_reasons) && normalized.reject_reasons.includes(reason);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);

if (exportsObj.error) {
  fail("normalization contract block loadable", exportsObj.error);
} else {
  pass("normalization contract block loadable");
}

const normalizeCandidate = exportsObj.normalizeShelfProofFirstRunDealCandidateForContract;

if (typeof normalizeCandidate !== "function") {
  fail("normalizeShelfProofFirstRunDealCandidateForContract exists", "missing function");
} else {
  pass("normalizeShelfProofFirstRunDealCandidateForContract exists");

  const validCandidate = {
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

  const validResult = normalizeCandidate(validCandidate, { radius_miles: 10 });

  assert("valid candidate eligible_for_public_output true", validResult.eligible_for_public_output === true, JSON.stringify(validResult));
  assert("valid candidate reject_reasons empty", Array.isArray(validResult.reject_reasons) && validResult.reject_reasons.length === 0, JSON.stringify(validResult.reject_reasons));
  assert("valid candidate keeps source_url", validResult.source_url === validCandidate.source_url, `actual: ${validResult.source_url}`);
  assert("valid candidate keeps merchant_name", validResult.merchant_name === "Market Basket", `actual: ${validResult.merchant_name}`);
  assert("valid candidate confidence_score numeric", Number.isFinite(validResult.confidence_score) && validResult.confidence_score > 0.7, `actual: ${validResult.confidence_score}`);

  const repeatResult = normalizeCandidate(validCandidate, { radius_miles: 10 });
  assert("deterministic result for same input", JSON.stringify(validResult) === JSON.stringify(repeatResult), "normalization output changed across identical runs");

  const invalidScheme = normalizeCandidate({ ...validCandidate, source_url: "ftp://example.com/deal" }, { radius_miles: 10 });
  assert("reject invalid URL scheme", hasReject(invalidScheme, "source_url_http_https_required"), JSON.stringify(invalidScheme.reject_reasons));

  const privateUrl = normalizeCandidate({ ...validCandidate, source_url: "https://merchant.example.com/account/login" }, { radius_miles: 10 });
  assert("reject private/account URL", hasReject(privateUrl, "source_url_private_or_account_scoped"), JSON.stringify(privateUrl.reject_reasons));

  const missingAnchor = normalizeCandidate({ ...validCandidate, merchant_name: "", store_name: "", business_name: "", source_name: "" }, { radius_miles: 10 });
  assert("reject missing merchant/store/business anchor", hasReject(missingAnchor, "merchant_store_business_anchor_required"), JSON.stringify(missingAnchor.reject_reasons));

  const unknownIntent = normalizeCandidate({ ...validCandidate, item_intent_key: "unknown_key" }, { radius_miles: 10 });
  assert("reject unknown intent key", hasReject(unknownIntent, "item_intent_key_not_in_first_run_catalog"), JSON.stringify(unknownIntent.reject_reasons));

  const noIntentTextMatch = normalizeCandidate({ ...validCandidate, product_name: "Laptop", raw_text: "Gaming laptop", evidence_reason: "electronics mention" }, { radius_miles: 10 });
  assert("reject non-matching intent text", hasReject(noIntentTextMatch, "item_intent_match_required"), JSON.stringify(noIntentTextMatch.reject_reasons));

  const missingLocationAnchor = normalizeCandidate({ ...validCandidate, verified_place_name: "", verified_address: "" }, { radius_miles: 10 });
  assert("reject missing verified place/address", hasReject(missingLocationAnchor, "verified_redeemable_location_required"), JSON.stringify(missingLocationAnchor.reject_reasons));

  const missingCoordinates = normalizeCandidate({ ...validCandidate, verified_latitude: null, verified_longitude: null }, { radius_miles: 10 });
  assert("reject missing finite coordinates", hasReject(missingCoordinates, "verified_coordinates_required"), JSON.stringify(missingCoordinates.reject_reasons));

  const invalidDistance = normalizeCandidate({ ...validCandidate, distance_miles: -1 }, { radius_miles: 10 });
  assert("reject invalid distance_miles", hasReject(invalidDistance, "distance_miles_required"), JSON.stringify(invalidDistance.reject_reasons));

  const radiusNotVerified = normalizeCandidate({ ...validCandidate, radius_verified: false }, { radius_miles: 10 });
  assert("reject radius_verified false", hasReject(radiusNotVerified, "radius_verified_required"), JSON.stringify(radiusNotVerified.reject_reasons));

  const outsideRadius = normalizeCandidate({ ...validCandidate, distance_miles: 12.1 }, { radius_miles: 10 });
  assert("reject distance outside selected radius", hasReject(outsideRadius, "distance_miles_within_radius_required"), JSON.stringify(outsideRadius.reject_reasons));

  const missingRadiusContext = normalizeCandidate(validCandidate, {});
  assert("reject when selected radius missing", hasReject(missingRadiusContext, "distance_miles_within_radius_required"), JSON.stringify(missingRadiusContext.reject_reasons));
  assert("warning when selected radius missing", Array.isArray(missingRadiusContext.warnings) && missingRadiusContext.warnings.includes("selected_radius_miles_missing_in_context"), JSON.stringify(missingRadiusContext.warnings));

  const contractKeys = [
    "schema_version",
    "eligible_for_public_output",
    "reject_reasons",
    "warnings",
    "item_intent_key",
    "display_title",
    "product_name",
    "merchant_name",
    "source_url",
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
    "confidence_score",
    "evidence_reason",
  ];

  const missingKeys = contractKeys.filter((key) => !Object.prototype.hasOwnProperty.call(validResult, key));
  assert("normalized output includes required contract keys", missingKeys.length === 0, JSON.stringify(missingKeys));
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof first-run candidate normalization contract checks passed.\n");
