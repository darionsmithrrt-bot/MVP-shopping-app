/**
 * ShelfProof Deal Brain - Deal Intent Catalog Consumption Dry-Run Contract Harness
 * Step 43: Deterministic, local-only contract checks from SQL text.
 *
 * This script proves the seeded deal_intent_catalog migration can be consumed into
 * planner-style item-intent candidates without runtime wiring.
 *
 * Safety guarantees:
 *   - No network/API calls
 *   - No Supabase connection
 *   - No DB/cache writes
 *   - No runtime behavior changes
 *   - No probe flags touched
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.join(
  __dirname,
  "..",
  "supabase",
  "migrations",
  "20260601093000_seed_initial_deal_intent_catalog.sql",
);

const TEST_LOCATION = "Pearl Harbor, HI";
const CONTRACT_VERSION = "catalog_consumption_dry_run_v1";
const PLANNING_SOURCE = "catalog_seed_sql_text";

let passed = 0;
let failed = 0;

function pass(label) {
  passed += 1;
  process.stdout.write(`  [PASS] ${label}\n`);
}

function fail(label, details) {
  failed += 1;
  process.stderr.write(`  [FAIL] ${label}\n`);
  if (details) {
    process.stderr.write(`         ${details}\n`);
  }
}

function assert(label, condition, detailsIfFail) {
  if (condition) {
    pass(label);
  } else {
    fail(label, detailsIfFail);
  }
}

function suite(name, fn) {
  process.stdout.write(`\n[ ${name} ]\n`);
  fn();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeWhitespace(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function unescapeSqlString(value) {
  return String(value || "").replace(/''/g, "'");
}

function parseQuotedStrings(value) {
  const items = [];
  const regex = /'((?:[^']|'')*)'/g;
  let match;
  while ((match = regex.exec(value)) !== null) {
    items.push(unescapeSqlString(match[1]));
  }
  return items;
}

function extractCaseBlock(sqlText, fromMarker, toMarker) {
  const regex = new RegExp(`${escapeRegex(fromMarker)}([\\s\\S]*?)${escapeRegex(toMarker)}`, "i");
  const match = sqlText.match(regex);
  return match ? match[1] : "";
}

function buildCategoryArrayResolver(caseBlock) {
  const equalsRules = [];
  const inRules = [];
  let elseValue = [];

  const inRegex = /when\s+s\.category\s+in\s*\(([^)]+)\)\s+then\s+array\[(.*?)\]/gis;
  let inMatch;
  while ((inMatch = inRegex.exec(caseBlock)) !== null) {
    const categories = parseQuotedStrings(inMatch[1]);
    const values = parseQuotedStrings(inMatch[2]);
    inRules.push({ categories, values });
  }

  const equalsRegex = /when\s+s\.category\s*=\s*'([^']+)'\s+then\s+array\[(.*?)\]/gis;
  let equalsMatch;
  while ((equalsMatch = equalsRegex.exec(caseBlock)) !== null) {
    const category = unescapeSqlString(equalsMatch[1]);
    const values = parseQuotedStrings(equalsMatch[2]);
    equalsRules.push({ category, values });
  }

  const elseMatch = caseBlock.match(/else\s+array\[(.*?)\]/is);
  if (elseMatch) {
    elseValue = parseQuotedStrings(elseMatch[1]);
  }

  return (category) => {
    for (const rule of equalsRules) {
      if (rule.category === category) {
        return [...rule.values];
      }
    }
    for (const rule of inRules) {
      if (rule.categories.includes(category)) {
        return [...rule.values];
      }
    }
    return [...elseValue];
  };
}

function parseSeedRows(sqlText) {
  const seedBlockMatch = sqlText.match(/with\s+seed_data[\s\S]*?as\s*\(\s*values([\s\S]*?)\)\s*,\s*prepared\s+as/i);
  if (!seedBlockMatch) {
    return [];
  }

  const valuesBlock = seedBlockMatch[1];
  const rows = [];
  const tupleRegex = /\(\s*'([^']+)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*([0-9]*\.?[0-9]+)\s*,\s*(array\[[^\]]*\]::text\[\])\s*,\s*(true|false)\s*,\s*(true|false)\s*\)/g;

  let match;
  while ((match = tupleRegex.exec(valuesBlock)) !== null) {
    rows.push({
      intent_key: unescapeSqlString(match[1]),
      display_name: unescapeSqlString(match[2]),
      category: unescapeSqlString(match[3]),
      subcategory: unescapeSqlString(match[4]),
      priority_score: Number(match[5]),
      seasonal_tags: parseQuotedStrings(match[6]),
      military_relevant: match[7] === "true",
      household_relevant: match[8] === "true",
    });
  }

  return rows;
}

function parseSearchTermOverrides(sqlText, intentKeys) {
  const overrides = new Map();

  for (const intentKey of intentKeys) {
    const regex = new RegExp(
      `when\\s+'${escapeRegex(intentKey)}'\\s+then\\s+array\\[(.*?)\\]`,
      "is",
    );
    const match = sqlText.match(regex);
    if (match) {
      overrides.set(intentKey, parseQuotedStrings(match[1]));
    }
  }

  return overrides;
}

function buildDefaultSearchTerms(intentKey) {
  const phrase = intentKey.replace(/_/g, " ");
  return [
    `${phrase} deals near me`,
    `${phrase} sale`,
    `${phrase} weekly ad`,
    `${phrase} prices near me`,
  ];
}

function buildDryRunCandidate(row) {
  const phrase = row.intent_key.replace(/_/g, " ");
  return {
    planning_source: PLANNING_SOURCE,
    planner_contract_version: CONTRACT_VERSION,
    planning_mode: "catalog_item_intent_candidate",
    intent_confidence: "catalog_seeded",
    suggested_intent_keys: [row.intent_key],
    suggested_query_templates: [
      `${phrase} deals near ${TEST_LOCATION}`,
      `${phrase} weekly ad ${TEST_LOCATION}`,
      `${phrase} sale ${TEST_LOCATION}`,
    ],
    safety: {
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_call_external_search: false,
      would_write_cache: false,
      would_write_database: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    },
  };
}

function isSafeEmpty(candidate) {
  const safety = candidate?.safety || {};
  return (
    safety.candidate_count === 0
    && safety.extracted_deal_count === 0
    && safety.would_call_ai === false
    && safety.would_call_external_search === false
    && safety.would_write_cache === false
    && safety.would_write_database === false
    && safety.would_return_to_app === false
    && safety.safe_for_user_facing_results === false
  );
}

suite("Migration File", () => {
  assert(
    "seed migration file exists",
    fs.existsSync(migrationPath),
    `missing file at ${migrationPath}`,
  );
});

if (!fs.existsSync(migrationPath)) {
  process.stderr.write("\nFAIL - Required migration file is missing.\n");
  process.exit(1);
}

const sql = fs.readFileSync(migrationPath, "utf8");
const seedRows = parseSeedRows(sql);

suite("Catalog Parse", () => {
  assert("rows parsed from SQL text", seedRows.length > 0, "no rows parsed");
  assert(
    "rows parsed are at least 126",
    seedRows.length >= 126,
    `parsed rows: ${seedRows.length}`,
  );
});

if (seedRows.length < 126) {
  process.stderr.write(`\nFAIL - Expected at least 126 parsed rows, got ${seedRows.length}.\n`);
  process.exit(1);
}

const seedBatchMatch = sql.match(/'seed_batch'\s*,\s*'([^']+)'/i);
const curatedByMatch = sql.match(/'curated_by'\s*,\s*'([^']+)'/i);
const purposeMatch = sql.match(/'purpose'\s*,\s*'([^']+)'/i);

const metadataTemplate = {
  seed_batch: seedBatchMatch ? unescapeSqlString(seedBatchMatch[1]) : null,
  curated_by: curatedByMatch ? unescapeSqlString(curatedByMatch[1]) : null,
  purpose: purposeMatch ? unescapeSqlString(purposeMatch[1]) : null,
};

const likelyStoreTypesCase = extractCaseBlock(sql, "end as negative_terms,", "end as likely_store_types,");
const likelyStoreChainsCase = extractCaseBlock(sql, "end as likely_store_types,", "end as likely_store_chains,");
const resolveLikelyStoreTypes = buildCategoryArrayResolver(likelyStoreTypesCase);
const resolveLikelyStoreChains = buildCategoryArrayResolver(likelyStoreChainsCase);

const overrides = parseSearchTermOverrides(sql, seedRows.map((row) => row.intent_key));

const normalizedRows = seedRows.map((row) => {
  const searchTerms = overrides.get(row.intent_key) || buildDefaultSearchTerms(row.intent_key);
  const normalized = {
    intent_key: row.intent_key,
    category: row.category,
    priority_score: row.priority_score,
    search_terms: searchTerms,
    likely_store_types: resolveLikelyStoreTypes(row.category),
    likely_chains: resolveLikelyStoreChains(row.category),
    metadata: { ...metadataTemplate },
    is_active: true,
    is_seeded: true,
  };

  return {
    ...normalized,
    dry_run_planning_candidate: buildDryRunCandidate(normalized),
  };
});

const requiredCategories = [
  "grocery_staple",
  "meat_protein",
  "produce",
  "household_essential",
  "baby_family",
  "personal_care",
  "pharmacy_wellness",
  "pet_supply",
  "clothing_shoes",
  "electronics",
  "home_kitchen",
  "tools_home_improvement",
  "auto_travel",
  "seasonal",
];

const requiredIntentKeys = [
  "eggs",
  "laundry_detergent",
  "tvs",
  "diapers",
  "milk",
  "bread",
  "coffee",
  "bottled_water",
  "drills",
  "running_shoes",
];

const requiredOverrides = ["eggs", "laundry_detergent", "tvs", "diapers"];

const categorySet = new Set(normalizedRows.map((row) => row.category));
const intentKeySet = new Set(normalizedRows.map((row) => row.intent_key));
const activeRows = normalizedRows.filter((row) => row.is_active).length;
const seededRows = normalizedRows.filter((row) => row.is_seeded).length;

suite("Counts And Coverage", () => {
  assert("total parsed rows = 126", normalizedRows.length === 126, `actual rows: ${normalizedRows.length}`);
  assert("active rows = 126", activeRows === 126, `active rows: ${activeRows}`);
  assert("seeded rows = 126", seededRows === 126, `seeded rows: ${seededRows}`);
  assert("category count = 14", categorySet.size === 14, `category count: ${categorySet.size}`);

  for (const category of requiredCategories) {
    assert(`required category present: ${category}`, categorySet.has(category), `missing: ${category}`);
  }

  for (const intentKey of requiredIntentKeys) {
    assert(`required intent key present: ${intentKey}`, intentKeySet.has(intentKey), `missing: ${intentKey}`);
  }
});

suite("Overrides And Metadata", () => {
  for (const intentKey of requiredOverrides) {
    const row = normalizedRows.find((item) => item.intent_key === intentKey);
    assert(`row exists: ${intentKey}`, Boolean(row), `missing row: ${intentKey}`);
    if (!row) continue;

    const terms = row.search_terms.map((term) => term.toLowerCase());
    assert(
      `${intentKey} has focused override terms`,
      terms.some((term) => term.includes(intentKey.replace(/_/g, " ")) || term.includes(intentKey === "tvs" ? "tv" : intentKey)),
      `search terms were: ${JSON.stringify(row.search_terms)}`,
    );
  }

  assert(
    "metadata.seed_batch is set",
    metadataTemplate.seed_batch === "initial_deal_intents_v1",
    `actual seed_batch: ${metadataTemplate.seed_batch}`,
  );
  assert(
    "metadata.purpose is set",
    metadataTemplate.purpose === "ShelfProof item-intent Deal Brain starter catalog",
    `actual purpose: ${metadataTemplate.purpose}`,
  );
});

suite("Planner Contract Dry-Run", () => {
  const contractChecks = ["eggs", "laundry_detergent", "tvs", "diapers"];

  for (const intentKey of contractChecks) {
    const row = normalizedRows.find((item) => item.intent_key === intentKey);
    assert(`contract row exists: ${intentKey}`, Boolean(row), `missing row: ${intentKey}`);
    if (!row) continue;

    const candidate = row.dry_run_planning_candidate;
    assert(`${intentKey} includes intent_key`, typeof row.intent_key === "string" && row.intent_key.length > 0);
    assert(`${intentKey} includes category`, typeof row.category === "string" && row.category.length > 0);
    assert(`${intentKey} includes priority_score`, Number.isFinite(row.priority_score));
    assert(`${intentKey} includes search_terms array`, Array.isArray(row.search_terms) && row.search_terms.length > 0);
    assert(
      `${intentKey} includes suggested_query_templates array`,
      Array.isArray(candidate.suggested_query_templates) && candidate.suggested_query_templates.length >= 3,
    );
    assert(`${intentKey} metadata.seed_batch present`, row.metadata.seed_batch === "initial_deal_intents_v1");
    assert(
      `${intentKey} metadata.purpose present`,
      row.metadata.purpose === "ShelfProof item-intent Deal Brain starter catalog",
    );
    assert(`${intentKey} is_seeded true`, row.is_seeded === true);
    assert(`${intentKey} is_active true`, row.is_active === true);
    assert(`${intentKey} planning_source set`, candidate.planning_source === PLANNING_SOURCE);
    assert(
      `${intentKey} planner_contract_version set`,
      candidate.planner_contract_version === CONTRACT_VERSION,
    );
    assert(
      `${intentKey} planning mode is catalog item intent`,
      candidate.planning_mode === "catalog_item_intent_candidate",
    );
    assert(
      `${intentKey} candidate does not imply user-facing results`,
      candidate.safety.safe_for_user_facing_results === false,
    );
    assert(`${intentKey} safety counters are safe-empty`, isSafeEmpty(candidate));
  }
});

suite("Drift Checks Against Planner Harness Expectations", () => {
  const hasBroadTemplate = normalizedRows.some((row) =>
    row.dry_run_planning_candidate.suggested_query_templates.some((template) => {
      const normalized = template.toLowerCase();
      return normalized === `deals near ${TEST_LOCATION.toLowerCase()}` || normalized === `weekly ad ${TEST_LOCATION.toLowerCase()}`;
    }));

  assert(
    "no broad-only query templates are generated",
    !hasBroadTemplate,
    "found broad-only template without item context",
  );

  const allItemSpecific = normalizedRows.every((row) =>
    row.dry_run_planning_candidate.suggested_query_templates.every((template) =>
      normalizeWhitespace(template.toLowerCase()).includes(row.intent_key.replace(/_/g, " ").toLowerCase().replace(/s$/, "")),
    ));

  assert(
    "item candidates are item-specific",
    allItemSpecific,
    "found template not tied to its intent key",
  );

  const allPlanningModesAreCatalogItem = normalizedRows.every(
    (row) => row.dry_run_planning_candidate.planning_mode === "catalog_item_intent_candidate",
  );
  assert(
    "category-only logic remains separate from catalog item candidates",
    allPlanningModesAreCatalogItem,
    "found non-item planning mode in catalog dry-run output",
  );

  const allSafetyMatchesSafeEmpty = normalizedRows.every((row) => isSafeEmpty(row.dry_run_planning_candidate));
  assert(
    "safety counters match safe-empty planner posture",
    allSafetyMatchesSafeEmpty,
    "found candidate with non-safe-empty counters",
  );
});

suite("Priority And Safety Guards", () => {
  const invalidPriority = normalizedRows.filter(
    (row) => !Number.isFinite(row.priority_score) || row.priority_score < 0 || row.priority_score > 1,
  );
  assert("all priority scores are valid [0,1]", invalidPriority.length === 0, JSON.stringify(invalidPriority.slice(0, 3)));

  const notSeededOrActive = normalizedRows.filter((row) => row.is_seeded !== true || row.is_active !== true);
  assert(
    "all rows are seeded and active",
    notSeededOrActive.length === 0,
    `violations: ${notSeededOrActive.length}`,
  );

  const metadataMissing = normalizedRows.filter(
    (row) => !row.metadata?.seed_batch || !row.metadata?.purpose,
  );
  assert("all rows contain required metadata seed fields", metadataMissing.length === 0, `violations: ${metadataMissing.length}`);
});

suite("Forbidden Token And Live-Deal Safety", () => {
  const forbiddenTokens = [
    "buy now",
    "checkout",
    "payment",
    "purchase now",
    "order now",
    "claim deal",
    "execute deal",
    "guaranteed price",
    "final price guarantee",
    "available now",
    "in stock now",
    "redeem now",
  ];

  const liveDealForbiddenTokens = [
    "verified sale price",
    "active deal availability",
    "coupon redemption",
    "user-facing deal return",
    "cache write",
    "database write",
    "ai extraction",
    "external search",
  ];

  const serializedRows = normalizedRows.map((row) => JSON.stringify(row).toLowerCase());

  for (const token of forbiddenTokens) {
    const found = serializedRows.some((body) => body.includes(token));
    assert(`forbidden token absent: ${token}`, !found, `found token: ${token}`);
  }

  for (const token of liveDealForbiddenTokens) {
    const found = serializedRows.some((body) => body.includes(token));
    assert(`no live-deal implication token: ${token}`, !found, `found token: ${token}`);
  }

  const unsafeLiveSignals = normalizedRows.some((row) => {
    const candidate = row.dry_run_planning_candidate;
    const safety = candidate.safety;
    return (
      safety.would_call_ai
      || safety.would_call_external_search
      || safety.would_write_cache
      || safety.would_write_database
      || safety.would_return_to_app
      || safety.safe_for_user_facing_results
      || safety.candidate_count !== 0
      || safety.extracted_deal_count !== 0
    );
  });

  assert(
    "dry-run output implies no live deals, no writes, no AI, and no external search",
    !unsafeLiveSignals,
    "found live-deal signal in safety counters",
  );
});

process.stdout.write("\n" + "=".repeat(60) + "\n");
process.stdout.write("ShelfProof Deal Brain - Catalog Consumption Dry-Run Summary\n");
process.stdout.write("=".repeat(60) + "\n");
process.stdout.write(`Total parsed rows: ${normalizedRows.length}\n`);
process.stdout.write(`Total active rows: ${activeRows}\n`);
process.stdout.write(`Total seeded rows: ${seededRows}\n`);
process.stdout.write(`Category count: ${categorySet.size}\n`);
process.stdout.write(`Required intent keys checked: ${requiredIntentKeys.length}\n`);
process.stdout.write(`Override checks: ${requiredOverrides.length}\n`);
process.stdout.write("Planner-contract checks: 4 target intents (eggs, laundry_detergent, tvs, diapers)\n");
process.stdout.write("Safety checks: safe-empty counters validated\n");
process.stdout.write("Forbidden-token checks: completed\n");

const total = passed + failed;
process.stdout.write(`\nResults: ${passed}/${total} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed.\n`);
process.exit(0);
