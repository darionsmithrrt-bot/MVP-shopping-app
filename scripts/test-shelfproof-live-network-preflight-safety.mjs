import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");
const appPath = path.join(repoRoot, "src", "App.jsx");
const packageJsonPath = path.join(repoRoot, "package.json");

let passed = 0;
let failed = 0;

const sectionCounts = {
  flags: 0,
  disabledMarkers: 0,
  packageScripts: 0,
  protectedDiffs: 0,
  bannedPatterns: 0,
};

function pass(label) {
  passed += 1;
  process.stdout.write(`[PASS] ${label}\n`);
}

function fail(label, details) {
  failed += 1;
  process.stderr.write(`[FAIL] ${label}\n`);
  if (details) {
    process.stderr.write(`       ${details}\n`);
  }
}

function check(section, label, condition, detailsIfFail) {
  sectionCounts[section] += 1;
  if (condition) {
    pass(label);
  } else {
    fail(label, detailsIfFail);
  }
}

function runGitDiff(relativePath) {
  try {
    return execSync(`git diff -- ${relativePath}`, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    const stderr = String(error?.stderr || "").trim();
    throw new Error(stderr || `failed to run git diff for ${relativePath}`);
  }
}

function readPlannerBlock(indexText) {
  const startMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_START";
  const endMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_END";
  const start = indexText.indexOf(startMarker);
  const end = indexText.indexOf(endMarker);
  if (start < 0 || end < 0 || end <= start) {
    return "";
  }
  return indexText.slice(start + startMarker.length, end);
}

function main() {
  check("protectedDiffs", "index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
  check("protectedDiffs", "App.jsx exists", fs.existsSync(appPath), `missing file: ${appPath}`);
  check("packageScripts", "package.json exists", fs.existsSync(packageJsonPath), `missing file: ${packageJsonPath}`);

  const indexText = fs.readFileSync(indexPath, "utf8");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  const scripts = packageJson?.scripts || {};

  const requiredFlagPatterns = [
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false\s*;/,
  ];

  requiredFlagPatterns.forEach((pattern) => {
    check(
      "flags",
      `required hard-false flag present: ${pattern}`,
      pattern.test(indexText),
      "flag not found or changed from false",
    );
  });

  const requiredDisabledMarkers = [
    /public_output_enabled:\s*false\b/,
    /cache_read_enabled:\s*false\b/,
    /cache_write_enabled:\s*false\b/,
    /fetch_attempted:\s*false\b/,
    /network_called:\s*false\b/,
    /ai_called:\s*false\b/,
  ];

  requiredDisabledMarkers.forEach((pattern) => {
    check(
      "disabledMarkers",
      `required disabled marker present: ${pattern}`,
      pattern.test(indexText),
      "disabled marker missing",
    );
  });

  const requiredScripts = [
    "test:shelfproof-disabled-live-fetch-probe-contract",
    "test:shelfproof-cache-revalidation-contract",
    "test:shelfproof-source-parser-fixtures",
    "test:shelfproof-diagnostics-candidate-collector",
    "test:shelfproof-source-adapter-contract",
    "test:shelfproof-app-identified-output-gate-contract",
    "test:shelfproof-candidate-normalization-contract",
    "test:shelfproof-first-run-basket-orchestration",
    "test:shelfproof-first-run-basket-planner",
    "test:deal-intent-locked-enablement-guard",
    "test:deal-intent-live-path-simulation",
    "test:deal-intent-contract-suite",
  ];

  requiredScripts.forEach((scriptName) => {
    check(
      "packageScripts",
      `required npm script exists: ${scriptName}`,
      typeof scripts[scriptName] === "string" && scripts[scriptName].trim().length > 0,
      "required script missing",
    );
  });

  const appDiff = runGitDiff("src/App.jsx");
  check(
    "protectedDiffs",
    "protected file diff check: src/App.jsx clean",
    appDiff.length === 0,
    "src/App.jsx has unexpected working tree diff",
  );

  const allowIndexDiff = String(process.env.ALLOW_INDEX_DIFF_FOR_PREFLIGHT || "").trim().toLowerCase() === "true";
  const indexDiff = runGitDiff("supabase/functions/discover-local-deals/index.ts");
  check(
    "protectedDiffs",
    "protected file diff check: index.ts clean (or explicitly allowed)",
    allowIndexDiff || indexDiff.length === 0,
    "index.ts has working tree diff; set ALLOW_INDEX_DIFF_FOR_PREFLIGHT=true to override intentionally",
  );

  const bannedGlobalPatterns = [
    /ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*true\s*;/,
    /ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*true\s*;/,
    /public_output_enabled:\s*true\b/,
    /cache_write_enabled:\s*true\b/,
    /would_return_public_cards:\s*true\b/,
  ];

  bannedGlobalPatterns.forEach((pattern) => {
    check(
      "bannedPatterns",
      `banned activation pattern absent: ${pattern}`,
      !pattern.test(indexText),
      "banned runtime-enablement text found",
    );
  });

  const plannerBlock = readPlannerBlock(indexText);
  check(
    "bannedPatterns",
    "planner block markers present",
    plannerBlock.length > 0,
    "could not locate planner block markers",
  );

  const fetchMatches = [...plannerBlock.matchAll(/\bfetch\s*\(/g)];
  const suspiciousFetch = fetchMatches.filter((match) => {
    const idx = match.index || 0;
    const contextStart = Math.max(0, idx - 140);
    const context = plannerBlock.slice(contextStart, idx + 20).toLowerCase();
    return !(
      context.includes("if (false)") ||
      context.includes("unreachable") ||
      context.includes("placeholder") ||
      context.includes("future") ||
      context.includes("//")
    );
  });

  check(
    "bannedPatterns",
    "no active fetch() usage in planner/live-fetch helper block",
    suspiciousFetch.length === 0,
    `found ${suspiciousFetch.length} suspicious fetch() occurrence(s) in planner block`,
  );

  process.stdout.write("\n=== SHELFPROOF LIVE-NETWORK PREFLIGHT SUMMARY ===\n");
  process.stdout.write(`flags checked: ${sectionCounts.flags}\n`);
  process.stdout.write(`disabled markers checked: ${sectionCounts.disabledMarkers}\n`);
  process.stdout.write(`package scripts checked: ${sectionCounts.packageScripts}\n`);
  process.stdout.write(`protected diffs checked: ${sectionCounts.protectedDiffs}\n`);
  process.stdout.write(`banned activation patterns checked: ${sectionCounts.bannedPatterns}\n`);
  process.stdout.write(`total passed: ${passed}\n`);
  process.stdout.write(`total failed: ${failed}\n`);

  if (failed > 0) {
    process.stderr.write("\nPreflight safety checklist FAILED.\n");
    process.exit(1);
  }

  process.stdout.write("\nPreflight safety checklist PASSED.\n");
}

main();
