/**
 * ShelfProof Deal Brain - Deal Intent Adapter Contract Harness
 * Step 44: Local-only disabled-flag adapter contract verification.
 *
 * This harness does NOT wire runtime code. It validates a future adapter selection
 * contract in dry-run mode only.
 *
 * Safety guarantees:
 *   - No network/API calls
 *   - No Supabase connections
 *   - No DB/cache writes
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

const ADAPTER_CONTRACT_VERSION = "deal_intent_adapter_contract_v1";
const SAFE_DRY_RUN_MODE = "dry_run_contract_test";
const STUB = "current_stub_planner";
const CATALOG = "catalog_backed_planner";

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
      military_relevant: match[7] === "true",
      household_relevant: match[8] === "true",
    });
  }

  return rows;
}

function buildSafeAdapterResponse(selectedAdapter, reason) {
  return {
    selected_adapter: selectedAdapter,
    adapter_contract_version: ADAPTER_CONTRACT_VERSION,
    runtime_enabled: false,
    dry_run_only: true,
    reason,
    safety: {
      would_call_ai: false,
      would_call_external_search: false,
      would_connect_supabase: false,
      would_write_database: false,
      would_write_cache: false,
      would_change_app_payload: false,
      would_return_user_facing_deals: false,
      would_execute_purchase_or_redemption: false,
      candidate_count: 0,
      extracted_deal_count: 0,
    },
  };
}

function chooseDealIntentPlannerAdapter({
  catalogPlannerEnabled,
  catalogRowsAvailable,
  requestedMode,
}) {
  const mode = typeof requestedMode === "string" ? requestedMode.trim().toLowerCase() : "";
  const isCatalogEnabled = catalogPlannerEnabled === true;
  const hasRows = catalogRowsAvailable === true;

  if (!isCatalogEnabled) {
    return buildSafeAdapterResponse(STUB, "catalog_planner_disabled_or_missing");
  }

  if (!hasRows) {
    return buildSafeAdapterResponse(STUB, "catalog_rows_unavailable");
  }

  if (mode !== SAFE_DRY_RUN_MODE) {
    return buildSafeAdapterResponse(STUB, "requested_mode_not_allowed_for_catalog");
  }

  return buildSafeAdapterResponse(CATALOG, "catalog_enabled_with_rows_in_safe_dry_run_mode");
}

function assertSafeCounters(label, result) {
  assert(`${label} runtime_enabled=false`, result.runtime_enabled === false);
  assert(`${label} dry_run_only=true`, result.dry_run_only === true);
  assert(`${label} would_call_ai=false`, result.safety.would_call_ai === false);
  assert(`${label} would_call_external_search=false`, result.safety.would_call_external_search === false);
  assert(`${label} would_connect_supabase=false`, result.safety.would_connect_supabase === false);
  assert(`${label} would_write_database=false`, result.safety.would_write_database === false);
  assert(`${label} would_write_cache=false`, result.safety.would_write_cache === false);
  assert(`${label} would_change_app_payload=false`, result.safety.would_change_app_payload === false);
  assert(`${label} would_return_user_facing_deals=false`, result.safety.would_return_user_facing_deals === false);
  assert(`${label} would_execute_purchase_or_redemption=false`, result.safety.would_execute_purchase_or_redemption === false);
  assert(`${label} candidate_count=0`, result.safety.candidate_count === 0);
  assert(`${label} extracted_deal_count=0`, result.safety.extracted_deal_count === 0);
}

suite("Catalog Availability (SQL Text Only)", () => {
  assert("seed migration file exists", fs.existsSync(migrationPath), `missing file at ${migrationPath}`);
});

if (!fs.existsSync(migrationPath)) {
  process.stderr.write("\nFAIL - Required migration file is missing.\n");
  process.exit(1);
}

const sql = fs.readFileSync(migrationPath, "utf8");
const rows = parseSeedRows(sql);
const rowKeys = new Set(rows.map((row) => row.intent_key));

suite("Catalog Row Preconditions", () => {
  assert("at least 126 rows parsed", rows.length >= 126, `parsed rows: ${rows.length}`);

  const requiredKeys = ["eggs", "laundry_detergent", "tvs", "diapers"];
  for (const key of requiredKeys) {
    assert(`required key present: ${key}`, rowKeys.has(key), `missing key ${key}`);
  }
});

const catalogRowsAvailable = rows.length >= 126
  && rowKeys.has("eggs")
  && rowKeys.has("laundry_detergent")
  && rowKeys.has("tvs")
  && rowKeys.has("diapers");

const scenarios = [
  {
    name: "No flags provided",
    input: {},
    expected: STUB,
  },
  {
    name: "catalogPlannerEnabled false",
    input: { catalogPlannerEnabled: false, catalogRowsAvailable: true, requestedMode: SAFE_DRY_RUN_MODE },
    expected: STUB,
  },
  {
    name: "catalogPlannerEnabled null",
    input: { catalogPlannerEnabled: null, catalogRowsAvailable: true, requestedMode: SAFE_DRY_RUN_MODE },
    expected: STUB,
  },
  {
    name: "catalogPlannerEnabled undefined",
    input: { catalogPlannerEnabled: undefined, catalogRowsAvailable: true, requestedMode: SAFE_DRY_RUN_MODE },
    expected: STUB,
  },
  {
    name: "catalog rows unavailable",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: false, requestedMode: SAFE_DRY_RUN_MODE },
    expected: STUB,
  },
  {
    name: "unsafe requestedMode",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: true, requestedMode: "unsafe_mode" },
    expected: STUB,
  },
  {
    name: "production requestedMode",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: true, requestedMode: "production" },
    expected: STUB,
  },
  {
    name: "runtime requestedMode",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: true, requestedMode: "runtime" },
    expected: STUB,
  },
  {
    name: "live_deal_search requestedMode",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: true, requestedMode: "live_deal_search" },
    expected: STUB,
  },
  {
    name: "external_search requestedMode",
    input: { catalogPlannerEnabled: true, catalogRowsAvailable: true, requestedMode: "external_search" },
    expected: STUB,
  },
  {
    name: "catalog dry-run positive path",
    input: {
      catalogPlannerEnabled: true,
      catalogRowsAvailable,
      requestedMode: SAFE_DRY_RUN_MODE,
    },
    expected: CATALOG,
  },
];

const results = [];

suite("Adapter Decision Matrix", () => {
  for (const scenario of scenarios) {
    const result = chooseDealIntentPlannerAdapter(scenario.input);
    results.push({ name: scenario.name, result, expected: scenario.expected });

    assert(`${scenario.name} selected adapter`, result.selected_adapter === scenario.expected,
      `expected ${scenario.expected}, got ${result.selected_adapter}`);
    assert(`${scenario.name} contract version`, result.adapter_contract_version === ADAPTER_CONTRACT_VERSION);
    assert(`${scenario.name} reason exists`, typeof result.reason === "string" && result.reason.length > 0);

    assertSafeCounters(scenario.name, result);
  }
});

suite("Default Path Guarantees", () => {
  const defaultPathViolations = results.filter((entry, idx) => idx < 10 && entry.result.selected_adapter !== STUB);
  assert(
    "all default/off-path scenarios choose current_stub_planner",
    defaultPathViolations.length === 0,
    `violations: ${defaultPathViolations.map((item) => item.name).join(", ")}`,
  );

  const positive = results.find((entry) => entry.name === "catalog dry-run positive path");
  assert("positive dry-run scenario exists", Boolean(positive));
  if (positive) {
    assert(
      "catalog_backed_planner selected only in safe dry-run positive scenario",
      positive.result.selected_adapter === CATALOG,
      `actual: ${positive.result.selected_adapter}`,
    );
  }
});

suite("Forbidden Token Safety", () => {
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

  const serialized = JSON.stringify(results).toLowerCase();
  for (const token of forbiddenTokens) {
    assert(`forbidden token absent: ${token}`, !serialized.includes(token), `found token ${token}`);
  }
});

process.stdout.write("\n" + "=".repeat(60) + "\n");
process.stdout.write("ShelfProof Deal Brain - Adapter Contract Dry-Run Summary\n");
process.stdout.write("=".repeat(60) + "\n");
process.stdout.write(`Catalog rows parsed: ${rows.length}\n`);
process.stdout.write(`Catalog rows available for adapter contract: ${catalogRowsAvailable}\n`);
process.stdout.write(`Scenarios evaluated: ${results.length}\n`);
process.stdout.write(`Default path adapter: ${STUB}\n`);
process.stdout.write(`Dry-run-only catalog adapter: ${CATALOG}\n`);

const total = passed + failed;
process.stdout.write(`\nResults: ${passed}/${total} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed.\n`);
process.exit(0);
