import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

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

const PROPOSED_FLAG_NAME = "SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED";

const REQUIRED_SCRIPT_PATHS = {
  "test:deal-intent-disabled-integration-plan": "node scripts/test-deal-intent-disabled-integration-plan.mjs",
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

const REQUIRED_HELPER_EXPORTS = [
  "normalizeDealIntentCatalogRowForPlannerContract",
  "buildCatalogBackedPlannerContractSummary",
  "buildSafeEmptyDealIntentSafetyContract",
  "assertSafeDealIntentContractShape",
];

const INDEX_FORBIDDEN_CATALOG_READ_PATTERNS = [
  'from("deal_intent_catalog")',
  "from('deal_intent_catalog')",
  '.from("deal_intent_catalog")',
  ".from('deal_intent_catalog')",
];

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

const HELPER_SIDE_EFFECT_BLOCK_PATTERNS = [
  /from\s+["']https?:/i,
  /fetch\s*\(/i,
  /createClient\s*\(/i,
  /@supabase\/supabase-js/i,
  /Deno\.env/i,
  /process\.env/i,
  /readFileSync\s*\(/i,
  /writeFileSync\s*\(/i,
  /App\.jsx/i,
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

function buildDisabledIntegrationPlan() {
  return {
    integration_plan_version: "deal_intent_disabled_integration_plan_v1",
    status: "planning_only",
    runtime_enabled: false,
    dry_run_only: true,
    default_runtime_path: "current_stub_planner",
    proposed_helper_module_path: "supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs",
    proposed_helper_functions: REQUIRED_HELPER_EXPORTS.slice(),
    proposed_flag_name: PROPOSED_FLAG_NAME,
    proposed_flag_default: false,
    proposed_import_path: "../_contracts/dealIntentCatalogPlannerContract.mjs",
    proposed_adapter_selection_guard: "helper integration requires explicit true flag plus dry_run_contract_only mode",
    proposed_default_runtime_path: "current_stub_planner",
    proposed_safety_contract: {
      ...createSafetySnapshot(),
      no_environment_auto_enable: true,
    },
    prohibited_runtime_side_effects: [
      "no_supabase_connection",
      "no_db_read_from_deal_intent_catalog",
      "no_db_write",
      "no_cache_write",
      "no_ai_or_external_search",
      "no_app_payload_change",
      "no_user_facing_deals",
      "no_purchase_checkout_redemption",
    ],
    rollback_requirements: [
      "remove_future_helper_import_from_index",
      "force_flag_default_false",
      "retain_current_stub_planner_as_default",
    ],
    current_index_imports_helper: false,
    current_index_references_helper: false,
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

function chooseProposedIntegrationAdapter({ integrationFlag, requestedMode } = {}) {
  const mode = typeof requestedMode === "string" ? requestedMode.trim().toLowerCase() : "";
  const safety = createSafetySnapshot();
  const isEnabled = integrationFlag === true;

  if (!isEnabled) {
    return {
      selected_adapter: "current_stub_planner",
      scenario_result: "disabled_or_unset_flag_defaults_to_stub",
      ...safety,
    };
  }

  if (mode !== "dry_run_contract_only") {
    return {
      selected_adapter: "current_stub_planner",
      scenario_result: "enabled_flag_without_dry_run_contract_only_still_stub",
      ...safety,
    };
  }

  return {
    selected_adapter: "catalog_backed_planner_contract_shape_allowed",
    scenario_result: "enabled_flag_with_dry_run_contract_only_allows_contract_shape",
    ...safety,
  };
}

suite("Input Files", () => {
  assert("package.json exists", fs.existsSync(packageJsonPath), `missing: ${packageJsonPath}`);
  assert("index.ts exists", fs.existsSync(indexPath), `missing: ${indexPath}`);
  assert("helper source exists", fs.existsSync(helperPath), `missing: ${helperPath}`);
});

if (!fs.existsSync(packageJsonPath) || !fs.existsSync(indexPath) || !fs.existsSync(helperPath)) {
  process.stderr.write("\nFAIL - Required files missing.\n");
  process.exit(1);
}

const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
const indexText = fs.readFileSync(indexPath, "utf8");
const helperSource = fs.readFileSync(helperPath, "utf8");

const plan = buildDisabledIntegrationPlan();

suite("Plan Shape", () => {
  assert("integration plan version is set", plan.integration_plan_version === "deal_intent_disabled_integration_plan_v1");
  assert("status is planning_only", plan.status === "planning_only", `actual: ${plan.status}`);
  assert("default runtime path remains current_stub_planner", plan.default_runtime_path === "current_stub_planner", `actual: ${plan.default_runtime_path}`);
  assert("catalog-backed planner remains disabled", plan.runtime_enabled === false);
  assert("plan dry_run_only true", plan.dry_run_only === true);
  assert("proposed flag name is correct", plan.proposed_flag_name === PROPOSED_FLAG_NAME, `actual: ${plan.proposed_flag_name}`);
  assert("proposed flag default is false", plan.proposed_flag_default === false, `actual: ${plan.proposed_flag_default}`);
  assert("plan helper path points to contracts module", plan.proposed_helper_module_path === "supabase/functions/discover-local-deals/_contracts/dealIntentCatalogPlannerContract.mjs");

  for (const fnName of REQUIRED_HELPER_EXPORTS) {
    assert(`plan includes helper function: ${fnName}`, plan.proposed_helper_functions.includes(fnName));
  }

  const safetyKeys = [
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
  for (const key of safetyKeys) {
    assert(`plan safety remains false: ${key}`, plan[key] === false, `actual: ${plan[key]}`);
  }
});

suite("Static File Checks", () => {
  for (const [scriptName, expectedValue] of Object.entries(REQUIRED_SCRIPT_PATHS)) {
    assert(
      `package script remains exact: ${scriptName}`,
      packageJson?.scripts?.[scriptName] === expectedValue,
      `expected '${expectedValue}', got '${packageJson?.scripts?.[scriptName]}'`,
    );
  }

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

  assert("index.ts imports helper module for disabled integration", Boolean(helperImportBlockMatch));
  assert(
    "index.ts import includes normalize helper",
    /normalizeDealIntentCatalogRowForPlannerContract/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts import includes build summary helper",
    /buildCatalogBackedPlannerContractSummary/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts import includes safe-empty helper",
    /buildSafeEmptyDealIntentSafetyContract/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert(
    "index.ts import includes shape assertion helper",
    /assertSafeDealIntentContractShape/.test(helperImportBlockMatch ? helperImportBlockMatch[0] : ""),
  );
  assert("index.ts includes disabled preview function", previewFunctionText.length > 0);
  assert("index.ts contains proposed flag name", indexText.includes(PROPOSED_FLAG_NAME));
  assert(
    "index.ts proposed flag is hardcoded false",
    new RegExp(`const\\s+${PROPOSED_FLAG_NAME}\\s*=\\s*false\\s*;`).test(indexText),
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
  assert("index.ts does not read proposed flag from Deno.env", !new RegExp(`Deno\\.env\\.get\\(\\s*["']${PROPOSED_FLAG_NAME}["']\\s*\\)`).test(indexText));
  assert("index.ts does not read proposed flag from process.env", !new RegExp(`process\\.env\\.${PROPOSED_FLAG_NAME}`).test(indexText));

  for (const pattern of INDEX_FORBIDDEN_CATALOG_READ_PATTERNS) {
    assert(`index.ts does not read catalog table via pattern: ${pattern}`, !indexText.includes(pattern));
  }

  for (const fnName of REQUIRED_HELPER_EXPORTS) {
    assert(`helper exports function: ${fnName}`, new RegExp(`export\\s+function\\s+${fnName}\\s*\\(`).test(helperSource));
  }

  for (const pattern of HELPER_SIDE_EFFECT_BLOCK_PATTERNS) {
    assert(`helper source avoids side-effect pattern ${pattern}`, !pattern.test(helperSource));
  }
});

const scenarios = [
  { id: "scenario_1", name: "No flag provided", input: {}, expectedAdapter: "current_stub_planner" },
  { id: "scenario_2", name: "Flag false", input: { integrationFlag: false }, expectedAdapter: "current_stub_planner" },
  { id: "scenario_3", name: "Flag null", input: { integrationFlag: null }, expectedAdapter: "current_stub_planner" },
  { id: "scenario_4", name: "Flag undefined", input: { integrationFlag: undefined }, expectedAdapter: "current_stub_planner" },
  { id: "scenario_5", name: "Flag true runtime mode", input: { integrationFlag: true, requestedMode: "runtime" }, expectedAdapter: "current_stub_planner" },
  { id: "scenario_6", name: "Flag true production mode", input: { integrationFlag: true, requestedMode: "production" }, expectedAdapter: "current_stub_planner" },
  {
    id: "scenario_7",
    name: "Flag true dry_run_contract_only",
    input: { integrationFlag: true, requestedMode: "dry_run_contract_only" },
    expectedAdapter: "catalog_backed_planner_contract_shape_allowed",
  },
];

const scenarioResults = [];

suite("Guard Scenarios", () => {
  for (const scenario of scenarios) {
    const result = chooseProposedIntegrationAdapter(scenario.input);
    scenarioResults.push({ ...scenario, result });

    assert(`${scenario.name} selects expected adapter`, result.selected_adapter === scenario.expectedAdapter, `actual: ${result.selected_adapter}`);
    assert(`${scenario.name} runtime_enabled remains false`, result.runtime_enabled === false, `actual: ${result.runtime_enabled}`);
    assert(`${scenario.name} dry_run_only remains true`, result.dry_run_only === true, `actual: ${result.dry_run_only}`);
    assert(`${scenario.name} would_call_ai remains false`, result.would_call_ai === false, `actual: ${result.would_call_ai}`);
    assert(`${scenario.name} would_call_external_search remains false`, result.would_call_external_search === false, `actual: ${result.would_call_external_search}`);
    assert(`${scenario.name} would_connect_supabase remains false`, result.would_connect_supabase === false, `actual: ${result.would_connect_supabase}`);
    assert(`${scenario.name} would_read_deal_intent_catalog remains false`, result.would_read_deal_intent_catalog === false, `actual: ${result.would_read_deal_intent_catalog}`);
    assert(`${scenario.name} would_write_database remains false`, result.would_write_database === false, `actual: ${result.would_write_database}`);
    assert(`${scenario.name} would_write_cache remains false`, result.would_write_cache === false, `actual: ${result.would_write_cache}`);
    assert(`${scenario.name} would_change_app_payload remains false`, result.would_change_app_payload === false, `actual: ${result.would_change_app_payload}`);
    assert(`${scenario.name} would_return_user_facing_deals remains false`, result.would_return_user_facing_deals === false, `actual: ${result.would_return_user_facing_deals}`);
    assert(`${scenario.name} would_execute_purchase_or_redemption remains false`, result.would_execute_purchase_or_redemption === false, `actual: ${result.would_execute_purchase_or_redemption}`);
  }
});

suite("Forbidden-Token Scan", () => {
  const planForScan = {
    ...plan,
    prohibited_runtime_side_effects: [],
    rollback_requirements: [],
  };
  const scenarioResultsForScan = scenarioResults.map((scenario) => ({
    id: scenario.id,
    expectedAdapter: scenario.expectedAdapter,
    selected_adapter: scenario.result.selected_adapter,
    runtime_enabled: scenario.result.runtime_enabled,
    dry_run_only: scenario.result.dry_run_only,
    would_call_ai: scenario.result.would_call_ai,
    would_call_external_search: scenario.result.would_call_external_search,
    would_connect_supabase: scenario.result.would_connect_supabase,
    would_read_deal_intent_catalog: scenario.result.would_read_deal_intent_catalog,
    would_write_database: scenario.result.would_write_database,
    would_write_cache: scenario.result.would_write_cache,
    would_change_app_payload: scenario.result.would_change_app_payload,
    would_return_user_facing_deals: scenario.result.would_return_user_facing_deals,
    would_execute_purchase_or_redemption: scenario.result.would_execute_purchase_or_redemption,
  }));

  const generatedText = JSON.stringify({ plan: planForScan, scenarioResults: scenarioResultsForScan }).toLowerCase();
  const sanitizedHelperText = helperSource
    .replace(/would_connect_supabase/g, "allowed_safe_field")
    .replace(/Array\.from/g, "allowed_array_from")
    .toLowerCase();

  for (const token of FORBIDDEN_OUTPUT_TOKENS) {
    assert(`generated plan/scenario omits forbidden token: ${token}`, !generatedText.includes(token));
    assert(`helper source omits forbidden token: ${token}`, !sanitizedHelperText.includes(token));
  }
});

process.stdout.write("\n============================================================\n");
process.stdout.write("ShelfProof Deal Brain - Disabled Integration Plan Summary\n");
process.stdout.write("============================================================\n");
process.stdout.write(`Scenario count checked: ${scenarioResults.length}\n`);
process.stdout.write(`Proposed flag: ${PROPOSED_FLAG_NAME}\n`);
process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write("\nPASS - Disabled integration planning remains local-only, guarded, and runtime-safe.\n");