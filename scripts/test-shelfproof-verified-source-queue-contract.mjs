import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");

let passed = 0;
let failed = 0;

function pass(label) {
  passed += 1;
  process.stdout.write(`[PASS] ${label}\n`);
}

function fail(label, details) {
  failed += 1;
  process.stderr.write(`[FAIL] ${label}\n`);
  if (details) process.stderr.write(`       ${details}\n`);
}

function assert(label, condition, detailsIfFail) {
  if (condition) {
    pass(label);
  } else {
    fail(label, detailsIfFail);
  }
}

function readPlannerBlock(indexText) {
  const startMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_START";
  const endMarker = "// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_END";
  const start = indexText.indexOf(startMarker);
  const end = indexText.indexOf(endMarker);
  if (start < 0 || end < 0 || end <= start) return "";
  return indexText.slice(start + startMarker.length, end);
}

function readSchemaVersionLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION\s*=\s*"[^"]+"\s*;/);
  return match ? match[0] : "";
}

function readCatalogBlock(indexText) {
  const startMarker = "const SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG = [";
  const start = indexText.indexOf(startMarker);
  if (start < 0) return "";

  const afterStart = indexText.slice(start + startMarker.length);
  const endMarker = "\n];";
  const endOffset = afterStart.indexOf(endMarker);
  if (endOffset < 0) return "";

  return `${startMarker}${afterStart.slice(0, endOffset)}${endMarker}`;
}

function readCatalogLookupLine(indexText) {
  const match = indexText.match(/const\s+SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP\s*=\s*new\s+Map\([\s\S]*?\);/);
  return match ? match[0] : "";
}

function readFunctionText(indexText, functionName) {
  const marker = `function ${functionName}(`;
  const start = indexText.indexOf(marker);
  if (start < 0) return "";
  const rest = indexText.slice(start);
  const nextMarkerIndex = rest.indexOf("\nfunction ", marker.length);
  if (nextMarkerIndex < 0) return rest;
  return rest.slice(0, nextMarkerIndex);
}

function loadContractExports(indexText) {
  const plannerBlock = readPlannerBlock(indexText);
  const schemaVersionLine = readSchemaVersionLine(indexText);
  const catalogBlock = readCatalogBlock(indexText);
  const lookupLine = readCatalogLookupLine(indexText);

  if (!plannerBlock || !schemaVersionLine || !catalogBlock || !lookupLine) {
    return { error: "planner_contract_block_not_found" };
  }

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console: { info() {}, warn() {}, error() {}, log() {} },
    URL,
    Date,
  };

  const wrapper = `
const STATE_NAME_TO_ABBREVIATION = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
  illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA",
  maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK",
  oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN",
  texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC"
};
const STATE_ABBREVIATION_TO_NAME = Object.fromEntries(
  Object.entries(STATE_NAME_TO_ABBREVIATION).map(([name, abbr]) => [abbr, name.replace(/\\b\\w/g, (c) => c.toUpperCase())])
);
function normalizeText(value) {
  return String(value || "").trim();
}
${schemaVersionLine}
${catalogBlock}
${lookupLine}
${plannerBlock}
module.exports = {
  planShelfProofVerifiedSourceQueueForContract,
};
`;

  try {
    vm.runInNewContext(wrapper, sandbox, { timeout: 1000 });
    return sandbox.module.exports;
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

const indexText = fs.readFileSync(indexPath, "utf8");
const exportsObj = loadContractExports(indexText);
const queueFnText = readFunctionText(indexText, "planShelfProofVerifiedSourceQueueForContract");

assert("index.ts exists", fs.existsSync(indexPath), `missing file: ${indexPath}`);
assert(
  "ENABLE_SHELFPROOF_DEAL_BRAIN remains false",
  /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_DEAL_BRAIN changed",
);
assert(
  "ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE remains false",
  /const\s+ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false\s*;/.test(indexText),
  "ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE changed",
);

if (exportsObj.error) {
  fail("verified source queue contract block loadable", exportsObj.error);
} else {
  pass("verified source queue contract block loadable");
}

const planQueue = exportsObj.planShelfProofVerifiedSourceQueueForContract;
assert("verified source queue helper exists", typeof planQueue === "function", "missing helper");
assert("verified source queue helper text is present", Boolean(queueFnText), "helper text missing");
assert("verified source queue helper has no fetch() calls", !/\bfetch\s*\(/.test(queueFnText), "fetch() usage detected");
assert("verified source queue helper has no Supabase usage", !/\bsupabase\b/i.test(queueFnText), "supabase usage detected");
assert("verified source queue helper has no Deno.env usage", !/Deno\.env/i.test(queueFnText), "Deno.env usage detected");
assert("verified source queue helper has no AI invocation", !/openai|anthropic|gemini|llm/i.test(queueFnText), "AI call-like token detected");

if (typeof planQueue === "function") {
  const trustedInput = {
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "trusted-user",
    submitted_at: "2026-06-04T15:00:00Z",
    city: "Brockton",
    state: "MA",
    store_name: "Market Basket Brockton",
    merchant_name: "Market Basket",
    item_intent_key: "eggs",
    radiusMiles: 25,
    has_required_locality_context: true,
    has_required_store_context: true,
  };

  const trustedTriage = {
    submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    accepted_for_future_diagnostics_queue: true,
  };

  const trustedModeration = {
    moderation_status: "allowed_for_queue_admission",
    moderation_decision: "allow_queue_admission",
    allowed_to_continue_to_queue: true,
    requires_manual_review: false,
    requires_trust_review: false,
    requires_duplicate_review: false,
    rejected_for_abuse_or_policy: false,
    rejection_reasons: [],
    escalation_reasons: [],
    duplicate_signals: {},
    abuse_signals: {},
    trust_signals: { submitter_trust_level: "trusted" },
    locality_signals: { has_required_locality_context: true, has_required_store_context: true },
    warnings: [],
    diagnostics: {
      source_submission_status: "accepted_for_future_diagnostics_queue",
      triage_decision: "queue_for_future_readability_probe",
      manual_confirmation_status: "confirmed_for_future_diagnostics",
      source_url_classification: "official_weekly_ad_root",
    },
  };

  const trustedManual = {
    confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_weekly_ad_root",
    is_policy_allowed_url: true,
  };

  const trustedQueued = planQueue(trustedInput, trustedTriage, trustedModeration, trustedManual, {});

  assert("Trusted official source queued for future diagnostics", trustedQueued.queue_status === "queued_for_future_diagnostics", JSON.stringify(trustedQueued));
  assert("Trusted official source queue decision enqueue", trustedQueued.queue_decision === "enqueue_future_diagnostics", JSON.stringify(trustedQueued));
  assert("Trusted official source queue eligible true", trustedQueued.queue_eligible === true, JSON.stringify(trustedQueued));

  const manualHeld = planQueue(
    trustedInput,
    { submission_status: "requires_manual_review", triage_decision: "queue_for_manual_review", accepted_for_future_diagnostics_queue: false, requires_manual_review: true },
    { ...trustedModeration, moderation_status: "hold_for_manual_review", moderation_decision: "hold_manual_review", allowed_to_continue_to_queue: false, requires_manual_review: true },
    { confirmation_status: "requires_manual_review", source_url_classification: "official_weekly_ad_root", is_policy_allowed_url: true },
    {}
  );

  assert("Manual-review moderation held for manual review", manualHeld.queue_status === "held_for_manual_review", JSON.stringify(manualHeld));
  assert("Manual-review queue decision hold manual", manualHeld.queue_decision === "hold_manual_review", JSON.stringify(manualHeld));

  const trustHeldOrRejected = planQueue(
    { ...trustedInput, submitted_by_user_id: "low-trust-user" },
    { submission_status: "requires_manual_review", triage_decision: "hold_for_trust_review" },
    {
      ...trustedModeration,
      moderation_status: "hold_for_trust_review",
      moderation_decision: "hold_trust_review",
      requires_trust_review: true,
      trust_signals: { submitter_trust_level: "low", high_overall_rejection_ratio: true },
      rejection_reasons: [],
    },
    { confirmation_status: "requires_manual_review", source_url_classification: "official_weekly_ad_root", is_policy_allowed_url: true },
    {}
  );

  assert(
    "Low-trust high-rejection becomes trust hold or rejection",
    ["held_for_trust_review", "rejected_from_queue"].includes(trustHeldOrRejected.queue_status),
    JSON.stringify(trustHeldOrRejected),
  );

  const duplicateHeld = planQueue(
    trustedInput,
    { submission_status: "requires_manual_review", triage_decision: "queue_for_manual_review" },
    {
      ...trustedModeration,
      moderation_status: "hold_for_duplicate_review",
      moderation_decision: "hold_duplicate_review",
      requires_duplicate_review: true,
      duplicate_signals: { duplicate_submission_count_for_url: 6, repeated_duplicate_submissions: true },
    },
    { confirmation_status: "requires_manual_review", source_url_classification: "official_weekly_ad_root", is_policy_allowed_url: true },
    {}
  );

  assert("Duplicate source held for duplicate review", duplicateHeld.queue_status === "held_for_duplicate_review", JSON.stringify(duplicateHeld));
  assert("Duplicate queue decision hold duplicate", duplicateHeld.queue_decision === "hold_duplicate_review", JSON.stringify(duplicateHeld));

  const rejectedFromQueue = planQueue(
    { ...trustedInput, submitted_source_url: "https://coupon-hub.example.com/deals", source_domain: "coupon-hub.example.com" },
    { submission_status: "rejected_unsupported_domain", triage_decision: "reject_submission", rejected_submission: true, rejection_reasons: ["unsupported_domain"] },
    {
      ...trustedModeration,
      moderation_status: "rejected_policy_blocked_source",
      moderation_decision: "reject_submission",
      rejected_for_abuse_or_policy: true,
      rejection_reasons: ["unsupported_or_spam_domain"],
    },
    { confirmation_status: "rejected_unsupported_domain", source_url_classification: "unsupported_domain", is_policy_allowed_url: false },
    {}
  );

  assert("Unsupported/private/synthetic/malformed source rejected from queue", rejectedFromQueue.queue_status === "rejected_from_queue", JSON.stringify(rejectedFromQueue));
  assert("Rejected source queue decision reject_queue_entry", rejectedFromQueue.queue_decision === "reject_queue_entry", JSON.stringify(rejectedFromQueue));

  const escalated = planQueue(
    trustedInput,
    { submission_status: "requires_manual_review", triage_decision: "hold_for_trust_review" },
    {
      ...trustedModeration,
      moderation_status: "hold_for_trust_review",
      moderation_decision: "escalate_reviewer_attention",
      escalation_reasons: ["suspicious_notes_pattern_detected"],
      rejected_for_abuse_or_policy: false,
      rejection_reasons: [],
    },
    { confirmation_status: "requires_manual_review", source_url_classification: "official_weekly_ad_root", is_policy_allowed_url: true },
    {}
  );

  assert("Escalated suspicious notes become reviewer attention", escalated.queue_status === "escalated_for_reviewer_attention", JSON.stringify(escalated));
  assert("Escalated queue decision escalate reviewer attention", escalated.queue_decision === "escalate_reviewer_attention", JSON.stringify(escalated));

  const unknownState = planQueue(
    trustedInput,
    { submission_status: "unknown_submission_state", triage_decision: "unknown_triage_decision" },
    {
      moderation_status: "unknown_moderation_state",
      moderation_decision: "no_queue_action",
      allowed_to_continue_to_queue: false,
      requires_manual_review: false,
      requires_trust_review: false,
      requires_duplicate_review: false,
      rejected_for_abuse_or_policy: false,
      rejection_reasons: [],
      escalation_reasons: [],
      warnings: [],
    },
    { confirmation_status: "unknown_confirmation_state", source_url_classification: "unknown_url_shape", is_policy_allowed_url: false },
    {}
  );

  assert(
    "Unknown moderation state remains unknown/no action",
    (unknownState.queue_status === "unknown_queue_state" && unknownState.queue_decision === "no_queue_action")
      || unknownState.queue_status === "held_for_manual_review",
    JSON.stringify(unknownState),
  );

  const deterministicA = planQueue(trustedInput, trustedTriage, trustedModeration, trustedManual, {});
  const deterministicB = planQueue(trustedInput, trustedTriage, trustedModeration, trustedManual, {});
  assert("verified source queue helper deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "queue output changed between runs");

  const allResults = [
    trustedQueued,
    manualHeld,
    trustHeldOrRejected,
    duplicateHeld,
    rejectedFromQueue,
    escalated,
    unknownState,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} no queue persistence`, result.would_persist_queue_entry === false, `actual: ${result.would_persist_queue_entry}`);
    assert(`case ${id} safe_for_public_output false`, result.safe_for_public_output === false, `actual: ${result.safe_for_public_output}`);
    assert(`case ${id} would_fetch false`, result.would_fetch === false, `actual: ${result.would_fetch}`);
    assert(`case ${id} would_call_api false`, result.would_call_api === false, `actual: ${result.would_call_api}`);
    assert(`case ${id} would_call_ai false`, result.would_call_ai === false, `actual: ${result.would_call_ai}`);
    assert(`case ${id} would_set_cookies false`, result.would_set_cookies === false, `actual: ${result.would_set_cookies}`);
    assert(`case ${id} would_write_cache false`, result.would_write_cache === false, `actual: ${result.would_write_cache}`);
    assert(`case ${id} would_write_database false`, result.would_write_database === false, `actual: ${result.would_write_database}`);
    assert(`case ${id} would_return_public_cards false`, result.would_return_public_cards === false, `actual: ${result.would_return_public_cards}`);
    assert(`case ${id} diagnostics no_fetch_attempted true`, result?.diagnostics?.no_fetch_attempted === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_network_called true`, result?.diagnostics?.no_network_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_api_called true`, result?.diagnostics?.no_api_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_ai_called true`, result?.diagnostics?.no_ai_called === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_cookie_set true`, result?.diagnostics?.no_cookie_set === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_cache_write true`, result?.diagnostics?.no_cache_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_database_write true`, result?.diagnostics?.no_database_write === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_public_cards_returned true`, result?.diagnostics?.no_public_cards_returned === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} diagnostics no_queue_persist_attempted true`, result?.diagnostics?.no_queue_persist_attempted === true, JSON.stringify(result?.diagnostics));
    assert(`case ${id} planning_only true`, result?.diagnostics?.planning_only === true, JSON.stringify(result?.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof verified source queue contract checks passed.\n");

