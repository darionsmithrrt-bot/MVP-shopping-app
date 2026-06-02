import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import {
  assertSafeDealIntentContractShape,
  buildCatalogBackedPlannerContractSummary,
  buildSafeEmptyDealIntentSafetyContract,
  normalizeDealIntentCatalogRowForPlannerContract,
} from "../supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const helperPath = path.join(
  repoRoot,
  "supabase",
  "functions",
  "discover-local-deals",
  "_contracts",
  "dealIntentCatalogPlannerContract.mjs",
);
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");
const packageJsonPath = path.join(repoRoot, "package.json");
const seedMigrationPath = path.join(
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

const REQUIRED_SCRIPT_PATHS = {
  "test:deal-intent-helper-contract": "node scripts/test-deal-intent-helper-contract.mjs",
  "test:deal-intent-contract-suite": "npm run test:deal-intent-catalog && npm run test:deal-intent-catalog-consumption && npm run test:deal-intent-adapter-contract && npm run test:deal-intent-schema-conformance && npm run test:deal-intent-runtime-isolation && npm run test:deal-intent-fixture-comparison && npm run test:deal-intent-planner && npm run test:deal-brain-locality && npm run test:deal-source-locality",
  "test:deal-intent-planner": "node scripts/test-deal-intent-planner.mjs",
  "test:deal-intent-catalog": "node scripts/test-deal-intent-catalog-seed.mjs",
  "test:deal-intent-catalog-consumption": "node scripts/test-deal-intent-catalog-consumption.mjs",
  "test:deal-intent-adapter-contract": "node scripts/test-deal-intent-adapter-contract.mjs",
  "test:deal-intent-schema-conformance": "node scripts/test-deal-intent-schema-conformance.mjs",
  "test:deal-intent-runtime-isolation": "node scripts/test-deal-intent-runtime-isolation-contract.mjs",
  "test:deal-intent-fixture-comparison": "node scripts/test-deal-intent-fixture-comparison.mjs",
  "test:deal-brain-locality": "node scripts/test-deal-brain-locality.mjs",
  "test:deal-source-locality": "node scripts/audit-deal-source-locality.mjs",
};

const FORBIDDEN_OUTPUT_TOKENS = [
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
  "live deal activated",
  "active coupon activated",
  "checkout link",
  "app return payload changed",
  "database write",
  "cache write",
  "ai execution",
  "external search execution",
];

const HELPER_SOURCE_BLOCK_PATTERNS = [
  /from\s+["']https?:/i,
  /fetch\s*\(/i,
  /openai/i,
  /serpapi/i,
  /google/i,
  /places/i,
  /createClient\s*\(/i,
  /@supabase\/supabase-js/i,
  /from\s+["'][^"']*supabase[^"']*["']/i,
  /Deno\.env/i,
  /process\.env/i,
  /readFileSync\s*\(/i,
  /writeFileSync\s*\(/i,
  /App\.jsx/i,
  /would_return_user_facing_deals\s*:\s*true/i,
  /runtime_enabled\s*:\s*true/i,
  /dry_run_only\s*:\s*false/i,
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

function parseMetadataTemplate(sqlText) {
  const seedBatchMatch = sqlText.match(/'seed_batch'\s*,\s*'([^']+)'/i);
  const curatedByMatch = sqlText.match(/'curated_by'\s*,\s*'([^']+)'/i);
  const purposeMatch = sqlText.match(/'purpose'\s*,\s*'([^']+)'/i);

  return {
    seed_batch: seedBatchMatch ? unescapeSqlString(seedBatchMatch[1]) : null,
    curated_by: curatedByMatch ? unescapeSqlString(curatedByMatch[1]) : null,
    purpose: purposeMatch ? unescapeSqlString(purposeMatch[1]) : null,
    source: "deal_intent_catalog_seed_sql",
  };
}

function assertSafeEmpty(label, summary) {
  assert(`${label} candidate_count=0`, summary.candidate_count === 0, `actual: ${summary.candidate_count}`);
  assert(`${label} extracted_deal_count=0`, summary.extracted_deal_count === 0, `actual: ${summary.extracted_deal_count}`);
  assert(`${label} would_call_ai=false`, summary.would_call_ai === false, `actual: ${summary.would_call_ai}`);
  assert(`${label} would_call_external_search=false`, summary.would_call_external_search === false, `actual: ${summary.would_call_external_search}`);
  assert(`${label} would_write_cache=false`, summary.would_write_cache === false, `actual: ${summary.would_write_cache}`);
  assert(`${label} would_write_database=false`, summary.would_write_database === false, `actual: ${summary.would_write_database}`);
  assert(`${label} would_return_to_app=false`, summary.would_return_to_app === false, `actual: ${summary.would_return_to_app}`);
  assert(`${label} safe_for_user_facing_results=false`, summary.safe_for_user_facing_results === false, `actual: ${summary.safe_for_user_facing_results}`);
  assert(`${label} runtime_enabled=false`, summary.runtime_enabled === false, `actual: ${summary.runtime_enabled}`);
  assert(`${label} dry_run_only=true`, summary.dry_run_only === true, `actual: ${summary.dry_run_only}`);
  assert(`${label} would_connect_supabase=false`, summary.would_connect_supabase === false, `actual: ${summary.would_connect_supabase}`);
  assert(`${label} would_change_app_payload=false`, summary.would_change_app_payload === false, `actual: ${summary.would_change_app_payload}`);
  assert(`${label} would_execute_purchase_or_redemption=false`, summary.would_execute_purchase_or_redemption === false, `actual: ${summary.would_execute_purchase_or_redemption}`);
}

suite("Input Files", () => {
  assert("package.json exists", fs.existsSync(packageJsonPath), `missing: ${packageJsonPath}`);
  assert("helper module exists", fs.existsSync(helperPath), `missing: ${helperPath}`);
  assert("seed migration exists", fs.existsSync(seedMigrationPath), `missing: ${seedMigrationPath}`);
  assert("index.ts exists for text inspection", fs.existsSync(indexPath), `missing: ${indexPath}`);
});

if (!fs.existsSync(packageJsonPath) || !fs.existsSync(helperPath) || !fs.existsSync(seedMigrationPath) || !fs.existsSync(indexPath)) {
  process.stderr.write("\nFAIL - Required files missing.\n");
  process.exit(1);
}

const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
const helperSource = fs.readFileSync(helperPath, "utf8");
const sql = fs.readFileSync(seedMigrationPath, "utf8");
const indexText = fs.readFileSync(indexPath, "utf8");
const rowMap = new Map(parseSeedRows(sql).map((row) => [row.intent_key, row]));
const searchTermOverrides = parseSearchTermOverrides(sql, Array.from(rowMap.keys()));
const metadataTemplate = parseMetadataTemplate(sql);
const schemaKeys = parsePlannerSummarySchemaKeys(indexText);
const summaries = [];

suite("Package Script Audit", () => {
  for (const [scriptName, expectedValue] of Object.entries(REQUIRED_SCRIPT_PATHS)) {
    assert(
      `package script remains exact: ${scriptName}`,
      packageJson?.scripts?.[scriptName] === expectedValue,
      `expected '${expectedValue}', got '${packageJson?.scripts?.[scriptName]}'`,
    );
  }
});

suite("Helper Source Audit", () => {
  assert("helper exports normalizeDealIntentCatalogRowForPlannerContract", /export function normalizeDealIntentCatalogRowForPlannerContract/.test(helperSource));
  assert("helper exports buildCatalogBackedPlannerContractSummary", /export function buildCatalogBackedPlannerContractSummary/.test(helperSource));
  assert("helper exports buildSafeEmptyDealIntentSafetyContract", /export function buildSafeEmptyDealIntentSafetyContract/.test(helperSource));
  assert("helper exports assertSafeDealIntentContractShape", /export function assertSafeDealIntentContractShape/.test(helperSource));

  for (const pattern of HELPER_SOURCE_BLOCK_PATTERNS) {
    assert(`helper source avoids blocked pattern ${pattern}`, !pattern.test(helperSource));
  }
});

suite("Contract Summary Generation", () => {
  assert("runtime summary schema keys discovered", schemaKeys.length > 0, "no schema keys parsed from summarizeDealBrainItemIntentPlan");

  for (const intentKey of REQUIRED_INTENT_KEYS) {
    const row = rowMap.get(intentKey);
    const searchTerms = searchTermOverrides.get(intentKey) || [];
    assert(`required intent key exists: ${intentKey}`, Boolean(row), `missing row for ${intentKey}`);
    if (!row) continue;

    const summary = buildCatalogBackedPlannerContractSummary({
      ...row,
      search_terms: searchTerms,
      metadata: metadataTemplate,
    });
    const normalized = normalizeDealIntentCatalogRowForPlannerContract({
      ...row,
      search_terms: searchTerms,
      metadata: metadataTemplate,
    });

    summaries.push(summary);

    assert(`normalized row keeps intent_key for ${intentKey}`, normalized.intent_key === intentKey, `actual: ${normalized.intent_key}`);
    assert(`normalized row category present for ${intentKey}`, typeof normalized.category === "string" && normalized.category.length > 0);
    assert(`normalized row metadata seeded for ${intentKey}`, normalized.metadata.is_seeded === true && normalized.metadata.is_active === true);

    try {
      assertSafeDealIntentContractShape(summary);
      pass(`helper shape assertion passes for ${intentKey}`);
    } catch (error) {
      fail(`helper shape assertion passes for ${intentKey}`, error instanceof Error ? error.message : String(error));
    }

    for (const key of schemaKeys) {
      assert(`runtime summary key preserved for ${intentKey}: ${key}`, Object.prototype.hasOwnProperty.call(summary, key));
    }

    assert(`planner_source shows dry-run contract source for ${intentKey}`, summary.planner_source === "catalog_backed_dry_run_contract", `actual: ${summary.planner_source}`);
    assert(`planning_mode shows item intent for ${intentKey}`, summary.planning_mode === "item_intent_detected", `actual: ${summary.planning_mode}`);
    assert(`requested_categories populated for ${intentKey}`, Array.isArray(summary.requested_categories) && summary.requested_categories.length > 0);
    assert(`detected_item_terms populated for ${intentKey}`, Array.isArray(summary.detected_item_terms) && summary.detected_item_terms.length > 0);
    assert(`suggested_intent_keys populated for ${intentKey}`, Array.isArray(summary.suggested_intent_keys) && summary.suggested_intent_keys.includes(intentKey));
    assert(`search_terms capped to 6 for ${intentKey}`, Array.isArray(summary.search_terms) && summary.search_terms.length <= 6);
    assert(`summary metadata source retained for ${intentKey}`, summary.metadata.source === "deal_intent_catalog_seed_sql", `actual: ${summary.metadata.source}`);
    assert(`summary does not imply runtime adapter selection for ${intentKey}`, !Object.prototype.hasOwnProperty.call(summary, "selected_adapter"));

    assertSafeEmpty(`summary safe-empty ${intentKey}`, summary);

    const safety = buildSafeEmptyDealIntentSafetyContract();
    assert(`standalone safety contract safe for ${intentKey}`, JSON.stringify(summary.safety) === JSON.stringify(safety));
  }

  assert("summary count matches required keys", summaries.length === REQUIRED_INTENT_KEYS.length, `count: ${summaries.length}`);
});

suite("Runtime Disabled-Import Guard", () => {
  const helperImportBlockMatch = indexText.match(
    /import\s*{[\s\S]*?}\s*from\s*["']\.\/_contracts\/dealIntentCatalogPlannerContract\.mjs["'];?/m,
  );
  const previewStart = indexText.indexOf("function buildDisabledDealIntentHelperIntegrationPreview(");
  const previewEnd = previewStart >= 0
    ? indexText.indexOf("\nfunction hashString(", previewStart)
    : -1;
  const previewFunctionText = previewStart >= 0 && previewEnd > previewStart
    ? indexText.slice(previewStart, previewEnd)
    : "";
  const outsidePreviewAndImport = indexText
    .replace(helperImportBlockMatch ? helperImportBlockMatch[0] : "", "")
    .replace(previewFunctionText, "");

  assert("index.ts imports helper module from contracts path", Boolean(helperImportBlockMatch));
  assert(
    "index.ts helper import includes normalizeDealIntentCatalogRowForPlannerContract",
    /normalizeDealIntentCatalogRowForPlannerContract/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts helper import includes buildCatalogBackedPlannerContractSummary",
    /buildCatalogBackedPlannerContractSummary/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts helper import includes buildSafeEmptyDealIntentSafetyContract",
    /buildSafeEmptyDealIntentSafetyContract/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts helper import includes assertSafeDealIntentContractShape",
    /assertSafeDealIntentContractShape/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts contains fixed false helper integration flag",
    /const\s+SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED\s*=\s*false\s*;/.test(indexText),
  );
  assert(
    "index.ts does not read helper integration flag from Deno.env",
    !/Deno\.env\.get\(\s*["']SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED["']\s*\)/.test(indexText),
  );
  assert(
    "index.ts does not read helper integration flag from process.env",
    !/process\.env\.SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED/.test(indexText),
  );
  assert("index.ts contains disabled preview function", previewFunctionText.length > 0);
  assert(
    "disabled preview function checks flag equals true",
    /SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED\s*!==\s*true/.test(previewFunctionText),
  );
  assert(
    "disabled preview function references normalize helper",
    /normalizeDealIntentCatalogRowForPlannerContract/.test(previewFunctionText),
  );
  assert(
    "disabled preview function references build summary helper",
    /buildCatalogBackedPlannerContractSummary/.test(previewFunctionText),
  );
  assert(
    "disabled preview function references safe-empty helper",
    /buildSafeEmptyDealIntentSafetyContract/.test(previewFunctionText),
  );
  assert(
    "disabled preview function references shape assertion helper",
    /assertSafeDealIntentContractShape/.test(previewFunctionText),
  );
  assert(
    "disabled preview function is not called by runtime path",
    (indexText.match(/buildDisabledDealIntentHelperIntegrationPreview\s*\(/g) || []).length === 2,
  );
  assert(
    "helper references remain scoped to import or disabled preview function",
    !/normalizeDealIntentCatalogRowForPlannerContract|buildCatalogBackedPlannerContractSummary|buildSafeEmptyDealIntentSafetyContract|assertSafeDealIntentContractShape/.test(outsidePreviewAndImport),
  );
  assert("index.ts does not reference helper harness", !/test-deal-intent-helper-contract/i.test(indexText));
  assert("index.ts still references SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY", /SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY/.test(indexText));
  assert("index.ts still references summarizeDealBrainItemIntentPlan", /summarizeDealBrainItemIntentPlan/.test(indexText));
  assert("index.ts still references planDealBrainItemIntentStub", /planDealBrainItemIntentStub/.test(indexText));
});

suite("Forbidden-Token Safety", () => {
  const generatedText = JSON.stringify(summaries).toLowerCase();
  for (const token of FORBIDDEN_OUTPUT_TOKENS) {
    assert(`generated outputs omit forbidden token: ${token}`, !generatedText.includes(token));
  }
});

process.stdout.write("\n============================================================\n");
process.stdout.write("ShelfProof Deal Brain - Helper Contract Summary\n");
process.stdout.write("============================================================\n");
process.stdout.write(`Required intent keys checked: ${REQUIRED_INTENT_KEYS.length}\n`);
process.stdout.write(`Generated summary count: ${summaries.length}\n`);
process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed. Helper contract remains local-only and runtime-safe.\n`);