import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const INDEX_PATH = "supabase/functions/discover-local-deals/index.ts";
const APP_PATH = "src/App.jsx";
const PACKAGE_PATH = "package.json";
const PROTOCOL_PATH = "docs/deal-intent-locked-enablement-protocol.md";
const FLAG_NAME = "SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED";
const PREVIEW_FN = "buildDisabledDealIntentHelperIntegrationPreview";

let passed = 0;
let failed = 0;

function pass(message) {
  passed += 1;
  console.log(`[PASS] ${message}`);
}

function fail(message) {
  failed += 1;
  console.error(`[FAIL] ${message}`);
}

function assert(condition, message) {
  if (condition) {
    pass(message);
  } else {
    fail(message);
  }
}

function findAllOccurrences(haystack, needle) {
  const results = [];
  let cursor = 0;
  while (cursor < haystack.length) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx === -1) {
      break;
    }
    results.push(idx);
    cursor = idx + needle.length;
  }
  return results;
}

function findFunctionBlockRange(source, functionSignature) {
  const signatureIndex = source.indexOf(functionSignature);
  if (signatureIndex === -1) {
    return null;
  }

  const openBraceIndex = source.indexOf("{", signatureIndex);
  if (openBraceIndex === -1) {
    return null;
  }

  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return { start: signatureIndex, end: i + 1 };
      }
    }
  }

  return null;
}

function containsNearFlag(indexText, token) {
  const flagPositions = findAllOccurrences(indexText, FLAG_NAME);
  return flagPositions.some((pos) => {
    const start = Math.max(0, pos - 240);
    const end = Math.min(indexText.length, pos + FLAG_NAME.length + 240);
    const window = indexText.slice(start, end);
    return token.test(window);
  });
}

function getTightenedTrueFlagPatterns() {
  return [
    {
      name: "const/let/var ...deal...intent... = true",
      regex:
        /\b(?:const|let|var)\s+[A-Za-z_$][\w$]*deal[\w$]*intent[\w$]*\s*=\s*true\b/i,
    },
    {
      name: "dealIntent... = true",
      regex:
        /\b[A-Za-z_$][\w$]*dealIntent[\w$]*\s*(?<![=!<>])=(?!=)\s*true\b/i,
    },
    {
      name: "dealIntent...: true",
      regex: /\b[A-Za-z_$][\w$]*dealIntent[\w$]*\s*:\s*true\b/i,
    },
    {
      name: "shadow... = true",
      regex: /\b[A-Za-z_$][\w$]*shadow[\w$]*\s*(?<![=!<>])=(?!=)\s*true\b/i,
    },
    {
      name: "shadow...: true",
      regex: /\b[A-Za-z_$][\w$]*shadow[\w$]*\s*:\s*true\b/i,
    },
  ];
}

function collectPatternMatches(filePath, text, pattern) {
  const matches = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    if (pattern.regex.test(lines[i])) {
      matches.push({
        filePath,
        lineNumber: i + 1,
        patternName: pattern.name,
      });
    }
  }

  return matches;
}

async function main() {
  const [appText, indexText, packageText, protocolText] = await Promise.all([
    readFile(APP_PATH, "utf8"),
    readFile(INDEX_PATH, "utf8"),
    readFile(PACKAGE_PATH, "utf8"),
    readFile(PROTOCOL_PATH, "utf8"),
  ]);

  let packageJson;
  try {
    packageJson = JSON.parse(packageText);
  } catch {
    fail("package.json parses as valid JSON");
    finish();
    return;
  }

  console.log("\n--- A. Guard lock ---");
  assert(indexText.includes(FLAG_NAME), "index.ts contains guard name");
  assert(
    indexText.includes(`const ${FLAG_NAME} = false;`),
    "index.ts keeps guard hardcoded false"
  );
  assert(
    !indexText.includes(`${FLAG_NAME} = true`),
    "index.ts does not set guard true"
  );

  const disallowedFlagSources = [
    ["Deno.env", /Deno\.env/i],
    ["process.env", /process\.env/i],
    ["request body", /request[_\s-]?body|request\.body/i],
    ["query params", /query[_\s-]?param|searchparam|urlsearchparams/i],
    ["app payload", /app[_\s-]?payload|payload/i],
    ["database", /database|supabase/i],
    ["cache", /cache/i],
    ["remote config", /remote[_\s-]?config/i],
  ];

  for (const [name, regex] of disallowedFlagSources) {
    assert(
      !containsNearFlag(indexText, regex),
      `guard is not sourced from ${name}`
    );
  }

  console.log("\n--- B. Shadow call-site lock ---");
  assert(
    indexText.includes(`function ${PREVIEW_FN}(`),
    "preview builder function exists"
  );

  const fnRange = findFunctionBlockRange(
    indexText,
    `function ${PREVIEW_FN}(`
  );
  assert(Boolean(fnRange), "preview function block is parseable");

  const previewMentions = findAllOccurrences(indexText, `${PREVIEW_FN}(`);
  const previewMentionsOutsideFunction = fnRange
    ? previewMentions.filter((pos) => pos < fnRange.start || pos >= fnRange.end)
    : [];

  assert(
    previewMentionsOutsideFunction.length === 1,
    "exactly one preview call-site exists outside function definition"
  );

  assert(
    indexText.includes(`${FLAG_NAME} === true`),
    "preview call-site is guard-locked behind === true"
  );

  assert(
    indexText.includes("void disabledDealIntentHelperPreview"),
    "preview result is voided/discarded"
  );

  assert(
    !/return\s+disabledDealIntentHelperPreview\b/.test(indexText),
    "preview result is not returned"
  );

  const previewUseLines = indexText
    .split(/\r?\n/)
    .filter((line) => line.includes("disabledDealIntentHelperPreview"));

  const previewUnsafeUse = previewUseLines.some((line) =>
    /payload|cache|database|\bdb\b|return/i.test(line)
  );

  assert(
    !previewUnsafeUse,
    "preview result is not added to app payload or written to cache/DB"
  );

  console.log("\n--- C. Forbidden runtime tokens ---");
  const forbiddenTokens = [
    '.from("deal_intent_catalog")',
    ".from('deal_intent_catalog')",
    "catalog_backed_planner",
    "runtime_enabled: true",
    "dry_run_only: false",
    "would_change_app_payload: true",
    "would_write_cache: true",
    "would_write_database: true",
    "would_call_ai: true",
    "would_call_external_search: true",
  ];

  for (const token of forbiddenTokens) {
    assert(!indexText.includes(token), `index.ts omits forbidden token: ${token}`);
  }

  console.log("\n--- D. Protocol document checks ---");
  assert(protocolText.length > 0, "protocol document exists and is readable");
  assert(protocolText.includes(FLAG_NAME), "protocol includes guard name");
  assert(protocolText.includes("Current value: false"), "protocol states current value is false");
  assert(protocolText.toLowerCase().includes("runtime remains disabled"), "protocol states runtime remains disabled");
  assert(
    protocolText.includes("I approve beginning a Deal Intent runtime enablement proposal."),
    "protocol includes required explicit approval language"
  );
  assert(
    /Stop\/Revert Conditions|Stop and revert if:/i.test(protocolText),
    "protocol includes stop/revert conditions"
  );

  console.log("\n--- E. Package script checks ---");
  const scriptValue = packageJson?.scripts?.["test:deal-intent-locked-enablement-guard"];
  assert(Boolean(scriptValue), "package.json includes locked enablement guard script key");
  assert(
    scriptValue === "node scripts/test-deal-intent-locked-enablement-guard.mjs",
    "package script points to node scripts/test-deal-intent-locked-enablement-guard.mjs"
  );
  assert(
    scriptValue !== "node test-deal-intent-locked-enablement-guard.mjs",
    "package script does not use root-path form (missing scripts/ prefix)"
  );

  console.log("\n--- F. File path reality checks ---");
  assert(
    existsSync("docs/deal-intent-locked-enablement-protocol.md"),
    "docs/deal-intent-locked-enablement-protocol.md exists at expected path"
  );
  assert(
    existsSync("scripts/test-deal-intent-locked-enablement-guard.mjs"),
    "scripts/test-deal-intent-locked-enablement-guard.mjs exists at expected path"
  );
  assert(
    !existsSync("deal-intent-locked-enablement-protocol.md"),
    "deal-intent-locked-enablement-protocol.md does not exist at repo root"
  );
  assert(
    !existsSync("test-deal-intent-locked-enablement-guard.mjs"),
    "test-deal-intent-locked-enablement-guard.mjs does not exist at repo root"
  );

  console.log("\n--- G. Tightened true-flag scan ---");
  const tightenedTrueFlagPatterns = getTightenedTrueFlagPatterns();
  const activationMatches = tightenedTrueFlagPatterns.flatMap((pattern) => [
    ...collectPatternMatches(APP_PATH, appText, pattern),
    ...collectPatternMatches(INDEX_PATH, indexText, pattern),
  ]);

  assert(
    activationMatches.length === 0,
    `tightened true-flag scan finds zero enabled-flag matches (found ${activationMatches.length})`
  );

  const knownGuardComparisonLines = indexText
    .split(/\r?\n/)
    .filter(
      (line) =>
        line.includes(FLAG_NAME) && /(?:===|!==)\s*true\b/.test(line)
    );

  assert(
    knownGuardComparisonLines.length >= 2,
    "known guard comparison expressions are present in index.ts"
  );

  const comparisonFalsePositives = knownGuardComparisonLines.filter((line) =>
    tightenedTrueFlagPatterns.some((pattern) => pattern.regex.test(line))
  );

  assert(
    comparisonFalsePositives.length === 0,
    "known guard comparisons are treated as allowed comparisons, not activation assignments"
  );

  finish();
}

function finish() {
  const total = passed + failed;
  console.log("\n============================================================");
  console.log("Deal Intent Locked Enablement Guard Summary");
  console.log("============================================================");
  console.log(`Results: ${passed}/${total} passed, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
    console.error("FAIL - Locked enablement guard detected violations.");
    return;
  }

  console.log("PASS - Locked enablement guard confirms runtime remains disabled.");
}

main().catch((error) => {
  console.error("FAIL - Locked enablement guard crashed.");
  console.error(error?.stack || error);
  process.exitCode = 1;
});
