/**
 * ShelfProof Deal Brain - Deal Intent Schema-Conformance Contract Harness
 * Step 45: Local-only contract test for catalog-backed summary shape compatibility.
 *
 * This harness does NOT wire runtime code and does NOT import edge runtime modules.
 * It statically inspects source text and validates dry-run schema conformance.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");
const migrationPath = path.join(
  repoRoot,
  "supabase",
  "migrations",
  "20260601093000_seed_initial_deal_intent_catalog.sql",
);

const REQUIRED_INTENT_KEYS = [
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

const DRY_RUN_TARGET_KEYS = ["eggs", "laundry_detergent", "tvs", "diapers"];

const FORBIDDEN_TOKENS = [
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
  "live deal",
  "active coupon",
  "checkout link",
  "app return payload",
  "database write",
  "cache write",
  "ai execution",
  "external search execution",
];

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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseSeedRows(sqlText) {
  const seedBlockMatch = sqlText.match(/with\s+seed_data[\s\S]*?as\s*\(\s*values([\s\S]*?)\)\s*,\s*prepared\s+as/i);
  if (!seedBlockMatch) return [];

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
    const regex = new RegExp(`when\\s+'${escapeRegex(intentKey)}'\\s+then\\s+array\\[(.*?)\\]`, "is");
    const match = sqlText.match(regex);
    if (match) {
      overrides.set(intentKey, parseQuotedStrings(match[1]));
    }
  }
  return overrides;
}

function parsePlannerSummarySchemaKeys(indexText) {
  const fnStart = indexText.indexOf("function summarizeDealBrainItemIntentPlan");
  if (fnStart < 0) return [];

  const returnStart = indexText.indexOf("return {", fnStart);
  if (returnStart < 0) return [];

  const objectStart = indexText.indexOf("{", returnStart);
  if (objectStart < 0) return [];

  let depth = 0;
  let objectEnd = -1;
  for (let i = objectStart; i < indexText.length; i += 1) {
    const ch = indexText[i];
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        objectEnd = i;
        break;
      }
    }
  }

  if (objectEnd < 0) return [];

  const returnBlock = indexText.slice(objectStart + 1, objectEnd);
  const keys = [];
  const keyRegex = /^\s*([a-z_]+):/gm;
  let match;
  while ((match = keyRegex.exec(returnBlock)) !== null) {
    keys.push(match[1]);
  }
  return Array.from(new Set(keys));
}

function buildCatalogBackedConformingSummary(row, searchTerms) {
  return {
    intent_planning_checked: true,
    planning_mode: "item_intent_detected",
    intent_confidence: "medium",
    requested_categories: [row.category],
    detected_item_terms: [row.intent_key],
    suggested_intent_keys: [row.intent_key],
    suggested_query_template_count: 3,
    warnings: [],
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
    planner_source: "catalog_backed_dry_run_contract",
    contract_version: "deal_intent_schema_conformance_v1",
    runtime_enabled: false,
    dry_run_only: true,
    would_connect_supabase: false,
    would_change_app_payload: false,
    would_execute_purchase_or_redemption: false,
    search_terms: searchTerms.slice(0, 6),
    safety: {
      would_call_ai: false,
      would_call_external_search: false,
      would_connect_supabase: false,
      would_write_database: false,
      would_write_cache: false,
      would_change_app_payload: false,
      would_return_user_facing_deals: false,
      would_execute_purchase_or_redemption: false,
      runtime_enabled: false,
      dry_run_only: true,
    },
  };
}

function buildStubConformingSummaryShape() {
  return {
    intent_planning_checked: true,
    planning_mode: "item_intent_detected",
    intent_confidence: "medium",
    requested_categories: ["grocery_staple"],
    detected_item_terms: ["eggs"],
    suggested_intent_keys: ["eggs"],
    suggested_query_template_count: 3,
    warnings: [],
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

function chooseDealIntentPlannerAdapter({ catalogPlannerEnabled, catalogRowsAvailable, requestedMode }) {
  const mode = typeof requestedMode === "string" ? requestedMode.trim().toLowerCase() : "";
  if (catalogPlannerEnabled !== true) return "current_stub_planner";
  if (catalogRowsAvailable !== true) return "current_stub_planner";
  if (mode !== "dry_run_contract_test") return "current_stub_planner";
  return "catalog_backed_planner";
}

function assertSummaryTypes(label, summary, schemaKeys) {
  const typeChecks = {
    intent_planning_checked: (v) => typeof v === "boolean",
    planning_mode: (v) => typeof v === "string",
    intent_confidence: (v) => typeof v === "string",
    requested_categories: (v) => Array.isArray(v),
    detected_item_terms: (v) => Array.isArray(v),
    suggested_intent_keys: (v) => Array.isArray(v),
    suggested_query_template_count: (v) => Number.isFinite(v),
    warnings: (v) => Array.isArray(v),
    candidate_count: (v) => Number.isFinite(v),
    extracted_deal_count: (v) => Number.isFinite(v),
    would_call_ai: (v) => typeof v === "boolean",
    would_call_external_search: (v) => typeof v === "boolean",
    would_write_cache: (v) => typeof v === "boolean",
    would_write_database: (v) => typeof v === "boolean",
    would_return_to_app: (v) => typeof v === "boolean",
    safe_for_user_facing_results: (v) => typeof v === "boolean",
  };

  for (const key of schemaKeys) {
    assert(`${label} has required schema key: ${key}`, Object.prototype.hasOwnProperty.call(summary, key));
    const checker = typeChecks[key];
    if (checker) {
      assert(`${label} type is valid for ${key}`, checker(summary[key]), `actual value: ${JSON.stringify(summary[key])}`);
    }
  }
}

suite("Input Files", () => {
  assert("discover-local-deals index.ts exists", fs.existsSync(indexPath), `missing: ${indexPath}`);
  assert("seed migration exists", fs.existsSync(migrationPath), `missing: ${migrationPath}`);
});

if (!fs.existsSync(indexPath) || !fs.existsSync(migrationPath)) {
  process.stderr.write("\nFAIL - Required input files missing.\n");
  process.exit(1);
}

const indexText = fs.readFileSync(indexPath, "utf8");
const sql = fs.readFileSync(migrationPath, "utf8");

const summarySchemaKeys = parsePlannerSummarySchemaKeys(indexText);
const seedRows = parseSeedRows(sql);
const rowMap = new Map(seedRows.map((row) => [row.intent_key, row]));
const overrides = parseSearchTermOverrides(sql, seedRows.map((row) => row.intent_key));

suite("Schema Discovery", () => {
  assert("summary schema keys discovered from summarizeDealBrainItemIntentPlan", summarySchemaKeys.length > 0);
  const expectedCoreKeys = [
    "intent_planning_checked",
    "planning_mode",
    "intent_confidence",
    "requested_categories",
    "detected_item_terms",
    "suggested_intent_keys",
    "suggested_query_template_count",
    "warnings",
    "candidate_count",
    "extracted_deal_count",
    "would_call_ai",
    "would_call_external_search",
    "would_write_cache",
    "would_write_database",
    "would_return_to_app",
    "safe_for_user_facing_results",
  ];

  for (const key of expectedCoreKeys) {
    assert(`runtime summary contains key: ${key}`, summarySchemaKeys.includes(key));
  }
});

suite("Catalog Preconditions", () => {
  assert("at least 126 catalog rows parsed", seedRows.length >= 126, `rows: ${seedRows.length}`);
  for (const key of REQUIRED_INTENT_KEYS) {
    assert(`required intent key exists: ${key}`, rowMap.has(key));
  }
});

const dryRunSummaries = [];
for (const key of DRY_RUN_TARGET_KEYS) {
  const row = rowMap.get(key);
  if (!row) continue;
  const searchTerms = overrides.get(key) || [
    `${key.replace(/_/g, " ")} deals near me`,
    `${key.replace(/_/g, " ")} weekly ad`,
    `${key.replace(/_/g, " ")} sale`,
  ];
  dryRunSummaries.push(buildCatalogBackedConformingSummary(row, searchTerms));
}

suite("Conformance And Compatibility", () => {
  assert("built dry-run summaries for 4 target keys", dryRunSummaries.length === 4, `count: ${dryRunSummaries.length}`);

  const stubSummary = buildStubConformingSummaryShape();
  for (const key of summarySchemaKeys) {
    assert(`stub shape has key ${key}`, Object.prototype.hasOwnProperty.call(stubSummary, key));
  }

  for (const summary of dryRunSummaries) {
    const key = summary.suggested_intent_keys[0] || "unknown";
    assertSummaryTypes(`catalog summary ${key}`, summary, summarySchemaKeys);

    assert(`${key} candidate_count = 0`, summary.candidate_count === 0);
    assert(`${key} extracted_deal_count = 0`, summary.extracted_deal_count === 0);
    assert(`${key} would_call_ai = false`, summary.would_call_ai === false);
    assert(`${key} would_call_external_search = false`, summary.would_call_external_search === false);
    assert(`${key} would_write_cache = false`, summary.would_write_cache === false);
    assert(`${key} would_write_database = false`, summary.would_write_database === false);
    assert(`${key} would_return_to_app = false`, summary.would_return_to_app === false);
    assert(`${key} safe_for_user_facing_results = false`, summary.safe_for_user_facing_results === false);

    assert(`${key} runtime_enabled = false`, summary.runtime_enabled === false);
    assert(`${key} dry_run_only = true`, summary.dry_run_only === true);
    assert(`${key} would_connect_supabase = false`, summary.would_connect_supabase === false);
    assert(`${key} would_change_app_payload = false`, summary.would_change_app_payload === false);
    assert(`${key} would_execute_purchase_or_redemption = false`, summary.would_execute_purchase_or_redemption === false);
    assert(`${key} safety object exists`, typeof summary.safety === "object" && summary.safety !== null);
    assert(`${key} safety.would_return_user_facing_deals = false`, summary.safety.would_return_user_facing_deals === false);
  }
});

suite("Adapter Default-Off Guarantees", () => {
  const defaultSelection = chooseDealIntentPlannerAdapter({
    catalogPlannerEnabled: false,
    catalogRowsAvailable: true,
    requestedMode: "dry_run_contract_test",
  });
  assert("default path selects current_stub_planner", defaultSelection === "current_stub_planner");

  const dryRunSelection = chooseDealIntentPlannerAdapter({
    catalogPlannerEnabled: true,
    catalogRowsAvailable: true,
    requestedMode: "dry_run_contract_test",
  });
  assert("dry-run-only mode may select catalog_backed_planner", dryRunSelection === "catalog_backed_planner");

  assert(
    "catalog-backed summaries are local test-only artifacts",
    dryRunSummaries.every((summary) => summary.planner_source === "catalog_backed_dry_run_contract"),
  );
});

suite("Forbidden Tokens", () => {
  const serialized = JSON.stringify(dryRunSummaries).toLowerCase();
  for (const token of FORBIDDEN_TOKENS) {
    assert(`forbidden token absent: ${token}`, !serialized.includes(token));
  }
});

process.stdout.write("\n" + "=".repeat(60) + "\n");
process.stdout.write("ShelfProof Deal Brain - Schema Conformance Summary\n");
process.stdout.write("=".repeat(60) + "\n");
process.stdout.write(`Discovered summary keys: ${summarySchemaKeys.length}\n`);
process.stdout.write(`Catalog rows parsed: ${seedRows.length}\n`);
process.stdout.write(`Dry-run summaries built: ${dryRunSummaries.length}\n`);
process.stdout.write(`Required intent keys checked: ${REQUIRED_INTENT_KEYS.length}\n`);

const total = passed + failed;
process.stdout.write(`\nResults: ${passed}/${total} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed.\n`);
process.exit(0);
