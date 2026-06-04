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

function readCacheContractVersionLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION\s*=\s*"[^"]+"\s*;/);
  return match ? match[0] : "";
}

function readCacheRevalidationSchemaLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_CACHE_REVALIDATION_SCHEMA_VERSION\s*=\s*"[^"]+"\s*;/);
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
  const cacheContractVersionLine = readCacheContractVersionLine(indexText);
  const cacheRevalidationSchemaLine = readCacheRevalidationSchemaLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  const lookupLine = readCatalogLookupLine(indexText);
  if (!plannerBlock || !schemaVersionLine || !cacheContractVersionLine || !cacheRevalidationSchemaLine || !catalogBlock || !lookupLine) {
    return { error: "cache_contract_block_not_found" };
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
${cacheContractVersionLine}
${cacheRevalidationSchemaLine}
${catalogBlock}
${lookupLine}
${plannerBlock}
module.exports = {
  SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
  SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION,
  SHELFPROOF_FIRST_RUN_CACHE_REVALIDATION_SCHEMA_VERSION,
  buildShelfProofFirstRunCacheKeyForContract,
  revalidateShelfProofCachedCandidatesForContract,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function hasRejectCount(result, key) {
  return Number(result?.reject_reason_counts?.[key] || 0) > 0;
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
  fail("cache contract block loadable", exportsObj.error);
} else {
  pass("cache contract block loadable");
}

const buildCacheKey = exportsObj.buildShelfProofFirstRunCacheKeyForContract;
const revalidateCached = exportsObj.revalidateShelfProofCachedCandidatesForContract;

assert("buildShelfProofFirstRunCacheKeyForContract exists", typeof buildCacheKey === "function", "missing function");
assert("revalidateShelfProofCachedCandidatesForContract exists", typeof revalidateCached === "function", "missing function");

if (typeof buildCacheKey === "function" && typeof revalidateCached === "function") {
  const baseKeyInput = {
    parser_schema_version: exportsObj.SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    latitude: 42.08341,
    longitude: -71.01842,
    radius_miles: 10,
    location_name: "Brockton",
    city: "Brockton",
    state: "MA",
    item_intent_keys: ["eggs", "milk"],
    source_parser_mode: "source_fixture_contract",
    deal_brain_mode: "diagnostics_only",
    diagnostics_mode_marker: "no_network_no_public_output",
  };

  const cacheKeyA = buildCacheKey(baseKeyInput);
  const cacheKeyB = buildCacheKey({ ...baseKeyInput });
  const cacheKeyDifferentIntent = buildCacheKey({ ...baseKeyInput, item_intent_keys: ["eggs"] });
  const cacheKeyDifferentMode = buildCacheKey({ ...baseKeyInput, source_parser_mode: "source_fixture_contract_v2" });

  assert("cache key deterministic for identical input", cacheKeyA === cacheKeyB, `${cacheKeyA} != ${cacheKeyB}`);
  assert("cache key changes when intent key set changes", cacheKeyA !== cacheKeyDifferentIntent, "intent keys collapsed unexpectedly");
  assert("cache key changes when source parser mode changes", cacheKeyA !== cacheKeyDifferentMode, "source parser mode not represented");

  const validPayload = {
    cache_version: exportsObj.SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION,
    schema_version: exportsObj.SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    generated_at: "2026-06-03T12:00:00.000Z",
    location_context: {
      latitude: 42.0834,
      longitude: -71.0184,
      location_name: "Brockton",
      city: "Brockton",
      state_abbr: "MA",
    },
    radius_miles: 25,
    item_intent_keys: ["eggs", "milk"],
    cached_diagnostics: {
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
    },
    cached_candidates: [
      {
        item_intent_key: "eggs",
        item_text: "eggs",
        product_name: "Large eggs 18 count",
        display_title: "Eggs weekly ad",
        raw_text: "Weekly ad eggs sale at Market Basket",
        evidence_reason: "official_weekly_ad_local_match",
        merchant_name: "Market Basket",
        store_name: "Market Basket Brockton",
        source_name: "Market Basket Weekly Ad",
        source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
        sale_price: "$2.99",
        regular_price: "$3.99",
        verified_place_name: "Market Basket Brockton",
        verified_address: "200 Montello St, Brockton, MA",
        verified_latitude: 42.0834,
        verified_longitude: -71.0184,
        distance_miles: 3.1,
        radius_verified: true,
        local_relevance_type: "online_but_locally_usable",
      },
    ],
  };

  const validContext = {
    viewerLatitude: 42.0834,
    viewerLongitude: -71.0184,
    locationName: "Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_keys: ["eggs"],
    now: "2026-06-03T12:05:00.000Z",
  };

  const validResult = revalidateCached(validPayload, validContext);
  assert(
    "revalidation schema version returned",
    validResult.schema_version === exportsObj.SHELFPROOF_FIRST_RUN_CACHE_REVALIDATION_SCHEMA_VERSION,
    `actual: ${validResult.schema_version}`,
  );
  assert("cache read remains disabled", validResult.cache_read_enabled === false, `actual: ${validResult.cache_read_enabled}`);
  assert("cache write remains disabled", validResult.cache_write_enabled === false, `actual: ${validResult.cache_write_enabled}`);
  assert("public output remains disabled", validResult.public_output_enabled === false, `actual: ${validResult.public_output_enabled}`);
  assert("valid payload becomes cache-eligible", validResult.cache_eligible_for_reuse === true, JSON.stringify(validResult));
  assert("valid payload revalidates one candidate", validResult.revalidated_candidate_count === 1, JSON.stringify(validResult));
  assert("valid payload rejects zero candidates", validResult.rejected_cached_candidate_count === 0, JSON.stringify(validResult));
  assert(
    "contract-only preview emitted for revalidated candidate",
    Array.isArray(validResult.safe_public_candidates_preview)
      && validResult.safe_public_candidates_preview.length === 1
      && validResult.safe_public_candidates_preview[0].contract_only_preview === true,
    JSON.stringify(validResult.safe_public_candidates_preview),
  );
  assert("no fetch attempted diagnostic true", validResult.diagnostics?.no_fetch_attempted === true, JSON.stringify(validResult.diagnostics));
  assert("no ai called diagnostic true", validResult.diagnostics?.no_ai_called === true, JSON.stringify(validResult.diagnostics));
  assert("no cache write diagnostic true", validResult.diagnostics?.no_cache_write === true, JSON.stringify(validResult.diagnostics));

  const schemaMismatch = revalidateCached({ ...validPayload, schema_version: "wrong_schema" }, validContext);
  assert("schema mismatch not cache-eligible", schemaMismatch.cache_eligible_for_reuse === false, JSON.stringify(schemaMismatch));
  assert("schema mismatch counted", hasRejectCount(schemaMismatch, "parser_schema_version_mismatch"), JSON.stringify(schemaMismatch.reject_reason_counts));

  const versionMismatch = revalidateCached({ ...validPayload, cache_version: "wrong_cache_version" }, validContext);
  assert("cache version mismatch not eligible", versionMismatch.cache_eligible_for_reuse === false, JSON.stringify(versionMismatch));
  assert("cache version mismatch counted", hasRejectCount(versionMismatch, "cache_contract_version_mismatch"), JSON.stringify(versionMismatch.reject_reason_counts));

  const widerRadiusContext = { ...validContext, radiusMiles: 35 };
  const widerRadius = revalidateCached(validPayload, widerRadiusContext);
  assert("wider-than-cached radius blocks reuse", widerRadius.cache_eligible_for_reuse === false, JSON.stringify(widerRadius));
  assert("wider radius mismatch counted", hasRejectCount(widerRadius, "radius_not_equal_or_narrower_than_cached"), JSON.stringify(widerRadius.reject_reason_counts));

  const privateUrlPayload = {
    ...validPayload,
    cached_candidates: [{ ...validPayload.cached_candidates[0], source_url: "https://merchant.example.com/account/login" }],
  };
  const privateUrl = revalidateCached(privateUrlPayload, validContext);
  assert("private URL candidate rejected", hasRejectCount(privateUrl, "source_url_private_or_account_scoped"), JSON.stringify(privateUrl.reject_reason_counts));

  const unknownIntentPayload = {
    ...validPayload,
    cached_candidates: [{ ...validPayload.cached_candidates[0], item_intent_key: "unknown_intent" }],
  };
  const unknownIntent = revalidateCached(unknownIntentPayload, validContext);
  assert("unknown intent candidate rejected", hasRejectCount(unknownIntent, "unknown_item_intent_key"), JSON.stringify(unknownIntent.reject_reason_counts));

  const outOfRadiusPayload = {
    ...validPayload,
    cached_candidates: [{ ...validPayload.cached_candidates[0], distance_miles: 19.5 }],
  };
  const outOfRadius = revalidateCached(outOfRadiusPayload, { ...validContext, radiusMiles: 10 });
  assert("out-of-radius candidate rejected", hasRejectCount(outOfRadius, "distance_miles_within_radius_required"), JSON.stringify(outOfRadius.reject_reason_counts));
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof cache revalidation contract checks passed.\n");
