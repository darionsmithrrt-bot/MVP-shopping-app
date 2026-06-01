/**
 * ShelfProof Deal Brain - Deal Intent Catalog Seed Verification Harness
 * Step 42: Deterministic, read-only checks for seed migration quality.
 *
 * Preferred approach: migration-file-only verification.
 * This script parses the SQL seed migration text and does not require Supabase.
 *
 * Safety guarantees:
 *   - No external API calls (no SerpAPI, no OpenAI, no Google)
 *   - No database reads or writes
 *   - No cache writes
 *   - No probe flags touched
 *   - No runtime behavior changes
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

const tupleRegex = /\(\s*'([^']+)'\s*,\s*'[^']*'\s*,\s*'([^']+)'\s*,\s*'[^']*'\s*,\s*([0-9]*\.?[0-9]+)\s*,/g;
const tuples = [];
let match;
while ((match = tupleRegex.exec(sql)) !== null) {
  tuples.push({
    intentKey: match[1],
    category: match[2],
    priorityScore: Number(match[3]),
  });
}

const intentKeys = tuples.map((t) => t.intentKey);
const categories = new Set(tuples.map((t) => t.category));

suite("Seed Batch And Count", () => {
  assert(
    "seed batch initial_deal_intents_v1 exists",
    sql.includes("'seed_batch', 'initial_deal_intents_v1'"),
    "expected seed_batch metadata not found",
  );
  assert(
    "intent count is at least 120",
    tuples.length >= 120,
    `parsed count was ${tuples.length}`,
  );
  assert(
    "intent count is at most 140",
    tuples.length <= 140,
    `parsed count was ${tuples.length}`,
  );
  assert(
    "intent count equals 126",
    tuples.length === 126,
    `parsed count was ${tuples.length}`,
  );
});

suite("Category Coverage", () => {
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

  for (const category of requiredCategories) {
    assert(
      `category present: ${category}`,
      categories.has(category),
      `missing category ${category}`,
    );
  }
});

suite("Required Example Intents", () => {
  const requiredIntents = [
    "eggs",
    "milk",
    "chicken_breast",
    "diapers",
    "laundry_detergent",
    "toilet_paper",
    "toothpaste",
    "dog_food",
    "running_shoes",
    "tvs",
    "air_fryers",
    "drills",
    "motor_oil",
    "school_supplies",
  ];

  for (const intent of requiredIntents) {
    assert(
      `required intent exists: ${intent}`,
      intentKeys.includes(intent),
      `missing intent ${intent}`,
    );
  }
});

suite("Forbidden Deal Data", () => {
  const forbiddenTokens = [
    "sale_price",
    "regular_price",
    "discount_amount",
    "insert into public.deal_posts",
    "insert into public.online_deal_posts",
    "insert into public.discovered_local_deals",
    "insert into public.product_locations",
  ];

  const normalizedSql = sql.toLowerCase();
  for (const token of forbiddenTokens) {
    assert(
      `forbidden token absent: ${token}`,
      !normalizedSql.includes(token),
      `found forbidden token: ${token}`,
    );
  }
});

suite("Priority Score Sanity", () => {
  const outOfRange = tuples.filter((t) => !Number.isFinite(t.priorityScore) || t.priorityScore < 0 || t.priorityScore > 1);
  assert(
    "all parsed priority scores are between 0 and 1",
    outOfRange.length === 0,
    `out-of-range scores: ${JSON.stringify(outOfRange.slice(0, 5))}`,
  );

  const essentialHighPriorityCount = tuples.filter((t) => t.priorityScore > 0.85).length;
  assert(
    "at least some essentials have priority above 0.85",
    essentialHighPriorityCount >= 10,
    `high-priority count was ${essentialHighPriorityCount}`,
  );
});

suite("Search Terms Quality", () => {
  const targetedChecks = [
    {
      key: "eggs",
      requiredSnippets: ["egg deals near me", "dozen eggs weekly ad", "commissary egg deals"],
    },
    {
      key: "laundry_detergent",
      requiredSnippets: ["laundry detergent deals near me", "Tide deals", "detergent weekly ad"],
    },
    {
      key: "tvs",
      requiredSnippets: ["TV deals near me", "smart TV deals", "electronics weekly ad"],
    },
    {
      key: "diapers",
      requiredSnippets: ["diaper deals near me", "diapers sale", "weekly ad diapers"],
    },
  ];

  for (const check of targetedChecks) {
    const blockRegex = new RegExp(
      `when\\s+'${escapeRegex(check.key)}'\\s+then\\s+array\\[(.*?)\\]`,
      "is",
    );
    const blockMatch = sql.match(blockRegex);
    assert(
      `search-term override block exists for ${check.key}`,
      Boolean(blockMatch),
      `missing search-term block for ${check.key}`,
    );

    if (!blockMatch) continue;
    const block = blockMatch[1];
    for (const snippet of check.requiredSnippets) {
      assert(
        `${check.key} includes search snippet: ${snippet}`,
        block.includes(snippet),
        `missing snippet in ${check.key} block`,
      );
    }
  }
});

suite("Metadata And Seed Flags", () => {
  assert(
    "metadata includes seed_batch",
    sql.includes("'seed_batch', 'initial_deal_intents_v1'"),
    "seed_batch key/value missing",
  );
  assert(
    "metadata includes curated_by",
    sql.includes("'curated_by', 'system'"),
    "curated_by key/value missing",
  );
  assert(
    "metadata includes purpose",
    sql.includes("'purpose', 'ShelfProof item-intent Deal Brain starter catalog'"),
    "purpose key/value missing",
  );
  assert(
    "is_seeded true is set in prepared rows",
    sql.toLowerCase().includes("true as is_seeded"),
    "true as is_seeded not found",
  );
});

const total = passed + failed;
process.stdout.write(`\n${"-".repeat(60)}\n`);
process.stdout.write(`Results: ${passed}/${total} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed.\n`);
process.exit(0);
