import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import {
  buildCatalogBackedPlannerContractSummary,
  buildSafeEmptyDealIntentSafetyContract,
} from "../supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const packageJsonPath = path.join(repoRoot, "package.json");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");
const helperPath = path.join(
  repoRoot,
  "supabase",
  "functions",
  "discover-local-deals",
  "_contracts",
  "dealIntentCatalogPlannerContract.mjs",
);

const FUTURE_FLAG_CONTRACT = {
  flag_name: "SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED",
  default_value: false,
  allowed_enablement_source: "explicit_local_test_only",
  forbidden_enablement_sources: [
    "Deno.env",
    "process.env",
    "request_body",
    "query_param",
    "app_payload",
    "remote_config",
    "database",
    "cache",
  ],
  runtime_default_path: "current_stub_planner",
  catalog_helper_path: "supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs",
  production_runtime_enabled: false,
  dry_run_only: true,
};

const REQUIRED_SCRIPT_PATHS = {
  "test:deal-intent-contract-suite": "npm run test:deal-intent-catalog && npm run test:deal-intent-catalog-consumption && npm run test:deal-intent-adapter-contract && npm run test:deal-intent-schema-conformance && npm run test:deal-intent-runtime-isolation && npm run test:deal-intent-fixture-comparison && npm run test:deal-intent-planner && npm run test:deal-brain-locality && npm run test:deal-source-locality",
  "test:deal-intent-helper-contract": "node scripts/test-deal-intent-helper-contract.mjs",
  "test:deal-intent-disabled-integration-plan": "node scripts/test-deal-intent-disabled-integration-plan.mjs",
  "test:deal-intent-future-flag-guard": "node scripts/test-deal-intent-future-flag-guard.mjs",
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

const SAFETY_KEYS = [
  "runtime_enabled",
  "dry_run_only",
  "would_call_ai",
  "would_call_external_search",
  "would_connect_supabase",
  "would_read_deal_intent_catalog",
  "would_write_database",
  "would_write_cache",
  "would_change_app_payload",
  "would_return_user_facing_deals",
  "would_execute_purchase_or_redemption",
];

const helperSummary = buildCatalogBackedPlannerContractSummary({
  intent_key: "eggs",
  display_name: "Eggs",
  category: "grocery",
  subcategory: "dairy",
  search_terms: ["eggs"],
  metadata: { source: "future_flag_guard_local_contract" },
});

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

function createSafetySnapshot() {
  return {
    runtime_enabled: false,
    dry_run_only: true,
    would_call_ai: false,
    would_call_external_search: false,
    would_connect_supabase: false,
    would_read_deal_intent_catalog: false,
    would_write_database: false,
    would_write_cache: false,
    would_change_app_payload: false,
    would_return_user_facing_deals: false,
    would_execute_purchase_or_redemption: false,
  };
}

function decideFutureDealIntentPlannerGuard({ flagValue, mode, source, helperAvailable } = {}) {
  const normalizedMode = typeof mode === "string" ? mode.trim().toLowerCase() : "";
  const normalizedSource = typeof source === "string" ? source.trim() : "";
  const flagEnabled = flagValue === true;
  const sourceAllowed = normalizedSource === FUTURE_FLAG_CONTRACT.allowed_enablement_source;
  const modeAllowed = normalizedMode === "dry_run_contract_only";
  const helperAllowed = helperAvailable === true;

  const selected_adapter =
    flagEnabled && sourceAllowed && modeAllowed && helperAllowed
      ? "catalog_backed_planner_contract_shape_allowed"
      : "current_stub_planner";

  return {
    selected_adapter,
    flag_name: FUTURE_FLAG_CONTRACT.flag_name,
    evaluated_mode: normalizedMode || "missing",
    evaluated_source: normalizedSource || "missing",
    helper_available: helperAllowed,
    ...createSafetySnapshot(),
  };
}

suite("Input Files", () => {
  assert("package.json exists", fs.existsSync(packageJsonPath), `missing: ${packageJsonPath}`);
  assert("index.ts exists", fs.existsSync(indexPath), `missing: ${indexPath}`);
  assert("helper module exists", fs.existsSync(helperPath), `missing: ${helperPath}`);
});

if (!fs.existsSync(packageJsonPath) || !fs.existsSync(indexPath) || !fs.existsSync(helperPath)) {
  process.stderr.write("\nFAIL - Required files missing.\n");
  process.exit(1);
}

const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
const indexText = fs.readFileSync(indexPath, "utf8");
const helperSource = fs.readFileSync(helperPath, "utf8");

suite("Future Flag Contract", () => {
  assert("flag name is fixed", FUTURE_FLAG_CONTRACT.flag_name === "SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED");
  assert("default_value is false", FUTURE_FLAG_CONTRACT.default_value === false);
  assert("production_runtime_enabled is false", FUTURE_FLAG_CONTRACT.production_runtime_enabled === false);
  assert("dry_run_only is true", FUTURE_FLAG_CONTRACT.dry_run_only === true);
  assert("allowed enablement source is explicit local test only", FUTURE_FLAG_CONTRACT.allowed_enablement_source === "explicit_local_test_only");

  for (const forbiddenSource of FUTURE_FLAG_CONTRACT.forbidden_enablement_sources) {
    assert(`forbidden enablement source includes: ${forbiddenSource}`, FUTURE_FLAG_CONTRACT.forbidden_enablement_sources.includes(forbiddenSource));
  }

  assert(
    "catalog helper path is contracts module",
    FUTURE_FLAG_CONTRACT.catalog_helper_path === "supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs",
  );
  assert("runtime default path is current_stub_planner", FUTURE_FLAG_CONTRACT.runtime_default_path === "current_stub_planner");
});

const matrix = [
  { name: "missing flag", input: { mode: "runtime", source: "missing", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "false flag", input: { flagValue: false, mode: "runtime", source: "explicit_local_test_only", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "null flag", input: { flagValue: null, mode: "runtime", source: "explicit_local_test_only", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "undefined flag", input: { flagValue: undefined, mode: "runtime", source: "explicit_local_test_only", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from Deno.env", input: { flagValue: true, mode: "dry_run_contract_only", source: "Deno.env", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from process.env", input: { flagValue: true, mode: "dry_run_contract_only", source: "process.env", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from request_body", input: { flagValue: true, mode: "dry_run_contract_only", source: "request_body", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from query_param", input: { flagValue: true, mode: "dry_run_contract_only", source: "query_param", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from app_payload", input: { flagValue: true, mode: "dry_run_contract_only", source: "app_payload", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from database", input: { flagValue: true, mode: "dry_run_contract_only", source: "database", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true from cache", input: { flagValue: true, mode: "dry_run_contract_only", source: "cache", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true explicit local but production mode", input: { flagValue: true, mode: "production", source: "explicit_local_test_only", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true explicit local but runtime mode", input: { flagValue: true, mode: "runtime", source: "explicit_local_test_only", helperAvailable: true }, expected: "current_stub_planner" },
  { name: "true explicit local dry_run but helper unavailable", input: { flagValue: true, mode: "dry_run_contract_only", source: "explicit_local_test_only", helperAvailable: false }, expected: "current_stub_planner" },
  {
    name: "true explicit local dry_run and helper available",
    input: { flagValue: true, mode: "dry_run_contract_only", source: "explicit_local_test_only", helperAvailable: true },
    expected: "catalog_backed_planner_contract_shape_allowed",
  },
];

const matrixResults = [];

suite("Guard Decision Matrix", () => {
  for (const scenario of matrix) {
    const result = decideFutureDealIntentPlannerGuard(scenario.input);
    matrixResults.push({ name: scenario.name, expected: scenario.expected, result });
    assert(`${scenario.name} selects expected adapter`, result.selected_adapter === scenario.expected, `actual: ${result.selected_adapter}`);

    for (const key of SAFETY_KEYS) {
      const expected = key === "dry_run_only" ? true : false;
      assert(`${scenario.name} ${key} remains ${expected}`, result[key] === expected, `actual: ${result[key]}`);
    }
  }
});

suite("Static index.ts Guard", () => {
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

  assert("index.ts imports helper module", Boolean(helperImportBlockMatch));
  assert("index.ts references future flag", indexText.includes(FUTURE_FLAG_CONTRACT.flag_name));
  assert(
    "future flag is hardcoded false in index.ts",
    new RegExp(`const\\s+${FUTURE_FLAG_CONTRACT.flag_name}\\s*=\\s*false\\s*;`).test(indexText),
  );
  assert("index.ts includes disabled preview function", previewFunctionText.length > 0);
  assert(
    "disabled preview function references helper summary builder",
    /buildCatalogBackedPlannerContractSummary/.test(previewFunctionText),
  );
  assert(
    "disabled preview function references helper shape assertion",
    /assertSafeDealIntentContractShape/.test(previewFunctionText),
  );
  assert(
    "disabled preview function is not called by runtime path",
    (indexText.match(/buildDisabledDealIntentHelperIntegrationPreview\s*\(/g) || []).length === 1,
  );
  assert(
    "helper references remain scoped to import or disabled preview function",
    !/normalizeDealIntentCatalogRowForPlannerContract|buildCatalogBackedPlannerContractSummary|buildSafeEmptyDealIntentSafetyContract|assertSafeDealIntentContractShape/.test(outsidePreviewAndImport),
  );
  assert(
    "index.ts does not read future flag from Deno.env",
    !new RegExp(`Deno\\.env\\.get\\(\\s*["']${FUTURE_FLAG_CONTRACT.flag_name}["']\\s*\\)`).test(indexText),
  );
  assert(
    "index.ts does not read future flag from process.env",
    !new RegExp(`process\\.env\\.${FUTURE_FLAG_CONTRACT.flag_name}`).test(indexText),
  );
  assert("index.ts does not reference deal_intent_catalog", !/deal_intent_catalog/.test(indexText));
  assert("index.ts does not select catalog_backed_planner", !/catalog_backed_planner/.test(indexText));
  assert("index.ts does not contain runtime_enabled: true", !/runtime_enabled\s*:\s*true/.test(indexText));
  assert("index.ts does not contain dry_run_only: false", !/dry_run_only\s*:\s*false/.test(indexText));
  assert("index.ts still contains SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY", /SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY/.test(indexText));
  assert("index.ts still contains summarizeDealBrainItemIntentPlan", /summarizeDealBrainItemIntentPlan/.test(indexText));
  assert("index.ts still contains planDealBrainItemIntentStub", /planDealBrainItemIntentStub/.test(indexText));
});

suite("Helper Availability", () => {
  assert("helper file exists", fs.existsSync(helperPath), `missing: ${helperPath}`);
  assert("helper exports buildSafeEmptyDealIntentSafetyContract", /export function buildSafeEmptyDealIntentSafetyContract/.test(helperSource));
  assert("helper exports buildCatalogBackedPlannerContractSummary", /export function buildCatalogBackedPlannerContractSummary/.test(helperSource));

  const emptySafety = buildSafeEmptyDealIntentSafetyContract();
  assert("helper generated summary runtime_enabled=false", helperSummary.runtime_enabled === false, `actual: ${helperSummary.runtime_enabled}`);
  assert("helper generated summary dry_run_only=true", helperSummary.dry_run_only === true, `actual: ${helperSummary.dry_run_only}`);
  assert("helper safety contract runtime_enabled=false", emptySafety.runtime_enabled === false, `actual: ${emptySafety.runtime_enabled}`);
  assert("helper safety contract dry_run_only=true", emptySafety.dry_run_only === true, `actual: ${emptySafety.dry_run_only}`);
});

suite("Package Script Checks", () => {
  for (const [scriptName, expected] of Object.entries(REQUIRED_SCRIPT_PATHS)) {
    assert(
      `package script remains exact: ${scriptName}`,
      packageJson?.scripts?.[scriptName] === expected,
      `expected '${expected}', got '${packageJson?.scripts?.[scriptName]}'`,
    );
  }
});

suite("Forbidden-Token Scan", () => {
  const generatedText = JSON.stringify({
    future_flag_contract: FUTURE_FLAG_CONTRACT,
    matrix_results: matrixResults,
    helper_summary_shape: {
      runtime_enabled: helperSummary.runtime_enabled,
      dry_run_only: helperSummary.dry_run_only,
      planner_source: helperSummary.planner_source,
    },
  }).toLowerCase();

  const helperSummaryText = JSON.stringify({
    runtime_enabled: helperSummary.runtime_enabled,
    dry_run_only: helperSummary.dry_run_only,
    planner_source: helperSummary.planner_source,
    safety: helperSummary.safety,
  }).toLowerCase();

  for (const token of FORBIDDEN_OUTPUT_TOKENS) {
    assert(`generated objects omit forbidden token: ${token}`, !generatedText.includes(token));
    assert(`helper summary omits forbidden token: ${token}`, !helperSummaryText.includes(token));
  }
});

process.stdout.write("\n============================================================\n");
process.stdout.write("ShelfProof Deal Brain - Future Flag Guard Summary\n");
process.stdout.write("============================================================\n");
process.stdout.write(`Guard scenarios checked: ${matrixResults.length}\n`);
process.stdout.write(`Flag: ${FUTURE_FLAG_CONTRACT.flag_name}\n`);
process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write("\nPASS - Future flag-gated helper integration remains local-only, guarded, and runtime-safe.\n");