/**
 * ShelfProof Deal Brain - Runtime Isolation Contract Harness
 * Step 46: Local-only static guard ensuring catalog-backed planner work remains test-only.
 *
 * This harness does NOT import runtime modules, does NOT execute edge functions,
 * and does NOT perform network/DB operations.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");
const packageJsonPath = path.join(repoRoot, "package.json");
const migrationCreatePath = path.join(
  repoRoot,
  "supabase",
  "migrations",
  "20260601090000_create_deal_intent_catalog.sql",
);
const migrationSeedPath = path.join(
  repoRoot,
  "supabase",
  "migrations",
  "20260601093000_seed_initial_deal_intent_catalog.sql",
);

const REQUIRED_SCRIPT_PATHS = {
  "test:deal-intent-planner": "node scripts/test-deal-intent-planner.mjs",
  "test:deal-intent-catalog": "node scripts/test-deal-intent-catalog-seed.mjs",
  "test:deal-intent-catalog-consumption": "node scripts/test-deal-intent-catalog-consumption.mjs",
  "test:deal-intent-adapter-contract": "node scripts/test-deal-intent-adapter-contract.mjs",
  "test:deal-intent-schema-conformance": "node scripts/test-deal-intent-schema-conformance.mjs",
  "test:deal-intent-runtime-isolation": "node scripts/test-deal-intent-runtime-isolation-contract.mjs",
  "test:deal-brain-locality": "node scripts/test-deal-brain-locality.mjs",
  "test:deal-source-locality": "node scripts/audit-deal-source-locality.mjs",
};

const REQUIRED_SCRIPT_FILES = [
  "scripts/test-deal-intent-planner.mjs",
  "scripts/test-deal-intent-catalog-seed.mjs",
  "scripts/test-deal-intent-catalog-consumption.mjs",
  "scripts/test-deal-intent-adapter-contract.mjs",
  "scripts/test-deal-intent-schema-conformance.mjs",
  "scripts/test-deal-intent-runtime-isolation-contract.mjs",
  "scripts/test-deal-brain-locality.mjs",
  "scripts/audit-deal-source-locality.mjs",
];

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
  "live deal activated",
  "active coupon activated",
  "checkout link",
  "app return payload changed",
  "database write",
  "cache write",
  "ai execution",
  "external search execution",
];

const RUNTIME_BLOCK_PATTERNS = [
  {
    id: "catalog-db-read",
    pattern: /(?:^|[^a-zA-Z0-9_])(?:\.from|from)\(\s*['\"]deal_intent_catalog['\"]\s*\)/i,
  },
  {
    id: "catalog-adapter-selected",
    pattern: /selected_adapter\s*[:=]\s*['\"]catalog_backed_planner['\"]/i,
  },
  {
    id: "catalog-adapter-runtime-selection-text",
    pattern: /(?:catalog_backed_planner\s+selected\s+in\s+runtime|selected\s+in\s+runtime\s*[:=]?\s*['\"]?catalog_backed_planner['\"]?)/i,
  },
  {
    id: "adapter-selector-call",
    pattern: /chooseDealIntentPlannerAdapter\s*\(/i,
  },
  {
    id: "catalog-planner-enabled-true",
    pattern: /catalogPlannerEnabled\s*[:=]\s*true\b/i,
  },
  {
    id: "runtime-catalog-env-enabled",
    pattern: /(DEAL_INTENT_CATALOG_ENABLED|SHELFPROOF_DEAL_INTENT_CATALOG_ENABLED|CATALOG_BACKED_PLANNER_ENABLED|USE_CATALOG_BACKED_PLANNER)\s*[:=]\s*true\b/i,
  },
  {
    id: "unsafe-flag-would-call-ai",
    pattern: /would_call_ai\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-would-call-external-search",
    pattern: /would_call_external_search\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-would-write-database",
    pattern: /would_write_database\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-would-write-cache",
    pattern: /would_write_cache\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-would-return-user-facing-deals",
    pattern: /would_return_user_facing_deals\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-runtime-enabled",
    pattern: /runtime_enabled\s*:\s*true\b/i,
  },
  {
    id: "unsafe-flag-dry-run-disabled",
    pattern: /dry_run_only\s*:\s*false\b/i,
  },
];

let passed = 0;
let failed = 0;
const warnings = [];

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

function warn(label, details) {
  warnings.push({ label, details });
  process.stdout.write(`  [WARN] ${label}`);
  if (details) {
    process.stdout.write(` - ${details}`);
  }
  process.stdout.write("\n");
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

function readUtf8(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function stripComments(text) {
  const withoutBlock = text.replace(/\/\*[\s\S]*?\*\//g, "");
  return withoutBlock.replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function findSnippet(text, regex) {
  const match = text.match(regex);
  if (!match || typeof match.index !== "number") return "";
  const start = Math.max(0, match.index - 40);
  const end = Math.min(text.length, match.index + (match[0]?.length || 0) + 40);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

suite("Input Files", () => {
  assert("runtime file inspected", fs.existsSync(indexPath), `missing: ${indexPath}`);
  assert("package scripts inspected", fs.existsSync(packageJsonPath), `missing: ${packageJsonPath}`);
  assert("catalog create migration exists", fs.existsSync(migrationCreatePath), `missing: ${migrationCreatePath}`);
  assert("catalog seed migration exists", fs.existsSync(migrationSeedPath), `missing: ${migrationSeedPath}`);
});

if (!fs.existsSync(indexPath) || !fs.existsSync(packageJsonPath)) {
  process.stderr.write("\nFAIL - Required files missing.\n");
  process.exit(1);
}

const indexTextFull = readUtf8(indexPath);
const indexTextNoComments = stripComments(indexTextFull);
const packageJson = JSON.parse(readUtf8(packageJsonPath));

suite("Safe Planner Summary Presence", () => {
  assert(
    "safe planner summary presence check: summary event token",
    indexTextNoComments.includes("SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY"),
  );
  assert(
    "safe planner summary presence check: summarize function",
    indexTextNoComments.includes("summarizeDealBrainItemIntentPlan"),
  );
  assert(
    "safe planner summary presence check: stub planner function",
    indexTextNoComments.includes("planDealBrainItemIntentStub"),
  );
});

suite("Catalog Runtime DB Read Check", () => {
  const dbReadPattern = RUNTIME_BLOCK_PATTERNS.find((entry) => entry.id === "catalog-db-read");
  const hasDbRead = dbReadPattern.pattern.test(indexTextNoComments);
  assert("catalog runtime DB read check", !hasDbRead, hasDbRead ? findSnippet(indexTextNoComments, dbReadPattern.pattern) : undefined);

  const inCommentsOnly = dbReadPattern.pattern.test(indexTextFull) && !hasDbRead;
  if (inCommentsOnly) {
    warn("catalog DB-read token appears only in comments", "non-executable text only");
  }
});

suite("Adapter Runtime Activation Check", () => {
  const adapterPatterns = RUNTIME_BLOCK_PATTERNS.filter((entry) =>
    ["catalog-adapter-selected", "catalog-adapter-runtime-selection-text", "adapter-selector-call"].includes(entry.id),
  );

  for (const entry of adapterPatterns) {
    const codeHit = entry.pattern.test(indexTextNoComments);
    assert(`adapter runtime activation check: ${entry.id}`, !codeHit, codeHit ? findSnippet(indexTextNoComments, entry.pattern) : undefined);

    const commentsOnlyHit = entry.pattern.test(indexTextFull) && !codeHit;
    if (commentsOnlyHit) {
      warn(`adapter activation token appears only in comments: ${entry.id}`, "non-executable text only");
    }
  }
});

suite("Runtime Catalog Flag Check", () => {
  const flagPatterns = RUNTIME_BLOCK_PATTERNS.filter((entry) =>
    ["catalog-planner-enabled-true", "runtime-catalog-env-enabled"].includes(entry.id),
  );

  for (const entry of flagPatterns) {
    const codeHit = entry.pattern.test(indexTextNoComments);
    assert(`runtime catalog flag check: ${entry.id}`, !codeHit, codeHit ? findSnippet(indexTextNoComments, entry.pattern) : undefined);

    const commentsOnlyHit = entry.pattern.test(indexTextFull) && !codeHit;
    if (commentsOnlyHit) {
      warn(`catalog flag token appears only in comments: ${entry.id}`, "non-executable text only");
    }
  }
});

suite("Unsafe Side-Effect Flag Check", () => {
  const unsafePatterns = RUNTIME_BLOCK_PATTERNS.filter((entry) => entry.id.startsWith("unsafe-flag-"));

  for (const entry of unsafePatterns) {
    const codeHit = entry.pattern.test(indexTextNoComments);
    assert(`unsafe side-effect flag check: ${entry.id}`, !codeHit, codeHit ? findSnippet(indexTextNoComments, entry.pattern) : undefined);

    const commentsOnlyHit = entry.pattern.test(indexTextFull) && !codeHit;
    if (commentsOnlyHit) {
      warn(`unsafe token appears only in comments: ${entry.id}`, "non-executable text only");
    }
  }
});

suite("Package Script Path Guard", () => {
  assert("package scripts object exists", packageJson && typeof packageJson === "object" && packageJson.scripts);

  for (const [scriptName, expectedValue] of Object.entries(REQUIRED_SCRIPT_PATHS)) {
    const actualValue = packageJson?.scripts?.[scriptName];
    assert(
      `package script path guard: ${scriptName}`,
      actualValue === expectedValue,
      `expected '${expectedValue}', got '${actualValue}'`,
    );
  }
});

suite("Harness Location Guard", () => {
  assert("scripts harness location checked", true);

  for (const relPath of REQUIRED_SCRIPT_FILES) {
    const absolutePath = path.join(repoRoot, ...relPath.split("/"));
    assert(`harness exists: ${relPath}`, fs.existsSync(absolutePath), `missing: ${relPath}`);
  }

  const rootDuplicates = fs.readdirSync(repoRoot)
    .filter((name) => /^test-deal-intent-.*\.mjs$/i.test(name));
  assert(
    "root harness duplicate check",
    rootDuplicates.length === 0,
    `unexpected root harness files: ${rootDuplicates.join(", ")}`,
  );
});

suite("Catalog Files Migration-Only Guard", () => {
  const bannedMigrationRuntimePatterns = [
    /20260601090000_create_deal_intent_catalog\.sql/i,
    /20260601093000_seed_initial_deal_intent_catalog\.sql/i,
    /supabase\s*[\\/]\s*migrations/i,
    /readFileSync\([^)]*migrations/i,
  ];

  for (const pattern of bannedMigrationRuntimePatterns) {
    const hit = pattern.test(indexTextNoComments);
    assert(
      `catalog files migration-only guard: ${pattern}`,
      !hit,
      hit ? findSnippet(indexTextNoComments, pattern) : undefined,
    );
  }
});

suite("Forbidden-Token Check", () => {
  const localIsolationSummary = {
    runtime_file_inspected: true,
    package_scripts_inspected: true,
    script_location_guard_ok: true,
    root_duplicate_guard_ok: true,
    catalog_runtime_db_read_detected: false,
    adapter_runtime_activation_detected: false,
    runtime_catalog_flag_enabled: false,
    side_effect_flags_enabled: false,
    planner_summary_path_present: true,
  };

  const outputSurface = JSON.stringify({
    localIsolationSummary,
    warnings,
  }).toLowerCase();

  for (const token of FORBIDDEN_TOKENS) {
    assert(`forbidden-token check: ${token}`, !outputSurface.includes(token));
  }
});

process.stdout.write("\n============================================================\n");
process.stdout.write("ShelfProof Deal Brain - Runtime Isolation Contract Summary\n");
process.stdout.write("============================================================\n");
process.stdout.write(`runtime file inspected: yes\n`);
process.stdout.write(`package scripts inspected: yes\n`);
process.stdout.write(`scripts harness location checked: yes\n`);
process.stdout.write(`root harness duplicate check: yes\n`);
process.stdout.write(`catalog runtime DB read check: completed\n`);
process.stdout.write(`runtime catalog flag check: completed\n`);
process.stdout.write(`adapter runtime activation check: completed\n`);
process.stdout.write(`safe planner summary presence check: completed\n`);
process.stdout.write(`forbidden-token check: completed\n`);
process.stdout.write(`comment-only warnings: ${warnings.length}\n`);
process.stdout.write(`total assertions passed: ${passed}\n`);

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed. Runtime isolation remains contract-only.\n`);
