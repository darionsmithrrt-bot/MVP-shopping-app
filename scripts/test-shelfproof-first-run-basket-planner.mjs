import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");

const REQUIRED_INTENT_KEYS = [
  "eggs",
  "milk",
  "bread",
  "chicken",
  "ground_beef",
  "steak",
  "rice",
  "pasta",
  "cereal",
  "oatmeal",
  "fresh_vegetables",
  "fresh_fruit",
  "coffee",
  "diapers",
  "baby_wipes",
  "laundry_detergent",
  "toilet_paper",
  "paper_towels",
  "dish_cleaning",
  "toothpaste",
  "body_wash",
  "shampoo_conditioner",
  "pet_food",
];

const BANNED_PRIMARY_QUERY_FRAGMENTS = [
  "deals near me",
  "promo codes",
  "coupon codes",
  "free shipping",
  "nationwide deals",
  "groupon deals",
  "retailmenot deals",
];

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

function loadPlannerExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  if (!plannerBlock || !schemaVersionLine || !catalogBlock) {
    return { error: "planner_block_not_found" };
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { info() {}, warn() {}, error() {}, log() {} },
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
${plannerBlock}
module.exports = {
  SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG,
  planShelfProofFirstRunBasketQueries,
  SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function flattenQueries(planResult) {
  const plans = Array.isArray(planResult?.plans) ? planResult.plans : [];
  return plans.flatMap((plan) => (Array.isArray(plan.queries) ? plan.queries : []));
}

const indexText = fs.readFileSync(indexPath, "utf8");
const plannerExports = loadPlannerExports(indexText);

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN is not hardcoded false",
);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY\s*=\s*false\s*;/.test(indexText),
  "test fetch eligibility flag changed",
);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE\s*=\s*false\s*;/.test(indexText),
  "single source fetch probe flag changed",
);

if (plannerExports.error) {
  fail("planner block loadable in no-network test", plannerExports.error);
} else {
  pass("planner block loadable in no-network test");
}

const catalog = Array.isArray(plannerExports.SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG)
  ? plannerExports.SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG
  : [];
const planShelfProofFirstRunBasketQueries = plannerExports.planShelfProofFirstRunBasketQueries;

assert("catalog is present", catalog.length > 0, "catalog is missing or empty");

const keySet = new Set(catalog.map((entry) => entry.intent_key));
for (const key of REQUIRED_INTENT_KEYS) {
  assert(`required intent key exists: ${key}`, keySet.has(key), `missing intent key: ${key}`);
}

for (const entry of catalog) {
  assert(`intent has aliases: ${entry.intent_key}`, Array.isArray(entry.aliases) && entry.aliases.length > 0, "aliases missing");
  assert(`intent has query_templates: ${entry.intent_key}`, Array.isArray(entry.query_templates) && entry.query_templates.length > 0, "query_templates missing");
  assert(`intent has negative_terms: ${entry.intent_key}`, Array.isArray(entry.negative_terms) && entry.negative_terms.length > 0, "negative_terms missing");
  assert(`intent priority numeric: ${entry.intent_key}`, Number.isFinite(Number(entry.priority)), `priority invalid: ${entry.priority}`);
}

if (typeof planShelfProofFirstRunBasketQueries !== "function") {
  fail("planner helper function exists", "planShelfProofFirstRunBasketQueries is not a function");
} else {
  pass("planner helper function exists");

  const brocktonPlan = planShelfProofFirstRunBasketQueries({
    latitude: 42.0834,
    longitude: -71.0184,
    radiusMiles: 10,
    locationName: "Brockton",
    city: "Brockton",
    state: "Massachusetts",
    nearbyStores: ["Market Basket"],
    intentKeys: ["eggs"],
    maxQueriesPerIntent: 8,
    maxTotalQueries: 50,
  });

  const brocktonQueries = flattenQueries(brocktonPlan);
  assert("brockton includes radius metadata", brocktonPlan.radius_miles === 10, `actual radius: ${brocktonPlan.radius_miles}`);
  assert("brockton includes location context city", brocktonPlan.location_context?.city === "Brockton", `actual city: ${brocktonPlan.location_context?.city}`);
  assert(
    "brockton includes discount eggs in Brockton Massachusetts",
    brocktonQueries.includes("discount eggs in Brockton Massachusetts"),
    JSON.stringify(brocktonQueries),
  );
  assert(
    "brockton includes eggs weekly ad Brockton MA",
    brocktonQueries.includes("eggs weekly ad Brockton MA"),
    JSON.stringify(brocktonQueries),
  );
  assert(
    "brockton includes Market Basket eggs weekly ad Brockton MA",
    brocktonQueries.includes("Market Basket eggs weekly ad Brockton MA"),
    JSON.stringify(brocktonQueries),
  );

  const katyPlan = planShelfProofFirstRunBasketQueries({
    latitude: 29.7858,
    longitude: -95.8245,
    radiusMiles: 12,
    locationName: "Katy",
    city: "Katy",
    state: "TX",
    nearbyStores: ["H-E-B"],
    intentKeys: ["milk", "ground_beef"],
  });

  const katyQueries = flattenQueries(katyPlan);
  assert(
    "katy includes milk sale Katy TX or ground beef sale Katy TX",
    katyQueries.includes("milk sale Katy TX") || katyQueries.includes("ground beef sale Katy TX"),
    JSON.stringify(katyQueries),
  );
  assert(
    "katy includes H-E-B milk sale Katy TX",
    katyQueries.includes("H-E-B milk sale Katy TX"),
    JSON.stringify(katyQueries),
  );

  const fortBelvoirPlan = planShelfProofFirstRunBasketQueries({
    latitude: 38.7079,
    longitude: -77.1481,
    radiusMiles: 15,
    locationName: "Fort Belvoir",
    city: "Alexandria",
    state: "VA",
    intentKeys: ["ground_beef", "eggs", "laundry_detergent"],
  });

  const fortBelvoirQueries = flattenQueries(fortBelvoirPlan);
  assert(
    "fort belvoir includes ground beef weekly ad near Fort Belvoir VA",
    fortBelvoirQueries.includes("ground beef weekly ad near Fort Belvoir VA"),
    JSON.stringify(fortBelvoirQueries),
  );
  assert(
    "fort belvoir includes detergent or eggs planning",
    fortBelvoirQueries.some((query) => query.toLowerCase().includes("laundry detergent") || query.toLowerCase().includes("eggs")),
    JSON.stringify(fortBelvoirQueries),
  );

  const kailuaKonaPlan = planShelfProofFirstRunBasketQueries({
    latitude: 19.6399,
    longitude: -155.9969,
    radiusMiles: 20,
    locationName: "Kailua-Kona",
    city: "Kailua-Kona",
    state: "HI",
    nearbyStores: ["Safeway"],
    intentKeys: ["laundry_detergent", "eggs"],
  });

  const kailuaKonaQueries = flattenQueries(kailuaKonaPlan);
  assert(
    "kailua-kona includes laundry detergent deals Kailua-Kona HI",
    kailuaKonaQueries.includes("laundry detergent deals Kailua-Kona HI"),
    JSON.stringify(kailuaKonaQueries),
  );
  assert(
    "kailua-kona includes Safeway laundry detergent deals Kailua-Kona HI or Safeway weekly ad variant",
    kailuaKonaQueries.includes("Safeway laundry detergent deals Kailua-Kona HI") ||
      kailuaKonaQueries.includes("Safeway laundry detergent weekly ad Kailua-Kona HI"),
    JSON.stringify(kailuaKonaQueries),
  );

  const combinedQueries = [
    ...brocktonQueries,
    ...katyQueries,
    ...fortBelvoirQueries,
    ...kailuaKonaQueries,
  ].map((query) => String(query || "").toLowerCase());

  for (const bannedFragment of BANNED_PRIMARY_QUERY_FRAGMENTS) {
    assert(
      `planner avoids banned primary fragment: ${bannedFragment}`,
      !combinedQueries.some((query) => query.includes(bannedFragment)),
      `found banned fragment in queries: ${bannedFragment}`,
    );
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
process.stdout.write("PASS - ShelfProof first-run basket planner no-network checks passed.\n");
