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
  moderateShelfProofSubmittedSourceForContract,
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
const moderationFnText = readFunctionText(indexText, "moderateShelfProofSubmittedSourceForContract");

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
  fail("moderation contract block loadable", exportsObj.error);
} else {
  pass("moderation contract block loadable");
}

const moderate = exportsObj.moderateShelfProofSubmittedSourceForContract;

assert("moderation helper exists", typeof moderate === "function", "missing moderation helper");
assert("moderation helper text is present", Boolean(moderationFnText), "moderation helper text missing");
assert("moderation helper has no fetch() calls", !/\bfetch\s*\(/.test(moderationFnText), "fetch() usage detected");
assert("moderation helper has no Supabase usage", !/\bsupabase\b/i.test(moderationFnText), "supabase usage detected");
assert("moderation helper has no Deno.env usage", !/Deno\.env/i.test(moderationFnText), "Deno.env usage detected");
assert("moderation helper has no AI invocation", !/openai|anthropic|gemini|llm/i.test(moderationFnText), "AI call-like token detected");

if (typeof moderate === "function") {
  const trustedOfficial = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "trusted-user-1",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 480,
    submitter_previous_accepted_count: 12,
    submitter_previous_rejected_count: 1,
    submitter_recent_submission_count: 2,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 0,
    user_notes: "weekly ad root",
    source_submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  }, {
    submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    source_family: "market_basket",
    source_domain: "marketbasket.com",
  }, {
    confirmation_status: "confirmed_for_future_diagnostics",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
  });

  assert("Trusted official source allowed for queue admission", trustedOfficial.moderation_status === "allowed_for_queue_admission", JSON.stringify(trustedOfficial));
  assert("Trusted official source decision allow_queue_admission", trustedOfficial.moderation_decision === "allow_queue_admission", JSON.stringify(trustedOfficial));

  const newUserValid = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "new-user",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "new",
    submitter_account_age_days: 2,
    submitter_previous_accepted_count: 0,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "weekly ad source",
    source_submission_status: "requires_manual_review",
    triage_decision: "queue_for_manual_review",
    manual_confirmation_status: "requires_manual_review",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  }, {
    submission_status: "requires_manual_review",
    triage_decision: "queue_for_manual_review",
  }, {
    confirmation_status: "requires_manual_review",
  });

  assert(
    "New user valid official source allowed or held for review",
    ["allowed_for_queue_admission", "hold_for_manual_review", "hold_for_trust_review"].includes(newUserValid.moderation_status),
    JSON.stringify(newUserValid),
  );

  const lowTrustHighReject = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "low-trust-user",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "low",
    submitter_account_age_days: 1,
    submitter_previous_accepted_count: 0,
    submitter_previous_rejected_count: 10,
    submitter_recent_submission_count: 14,
    submitter_recent_rejected_count: 8,
    submitter_recent_duplicate_count: 2,
    submitter_recent_spam_flag_count: 2,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "check this",
    source_submission_status: "requires_manual_review",
    triage_decision: "hold_for_trust_review",
    manual_confirmation_status: "requires_manual_review",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  }, {
    submission_status: "requires_manual_review",
    triage_decision: "hold_for_trust_review",
  }, {
    confirmation_status: "requires_manual_review",
  });

  assert(
    "Low-trust high-rejection submitter held or rejected",
    lowTrustHighReject.moderation_status === "hold_for_trust_review" || lowTrustHighReject.moderation_status === "rejected_abuse_or_spam_risk",
    JSON.stringify(lowTrustHighReject),
  );

  const duplicateHeld = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "repeat-user",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 120,
    submitter_previous_accepted_count: 3,
    submitter_previous_rejected_count: 1,
    submitter_recent_submission_count: 8,
    submitter_recent_rejected_count: 1,
    submitter_recent_duplicate_count: 5,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 6,
    duplicate_submission_count_for_user: 5,
    user_notes: "weekly ad root",
    source_submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  }, {
    submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
  }, {
    confirmation_status: "confirmed_for_future_diagnostics",
  });

  assert("Duplicate URL held for duplicate review", duplicateHeld.moderation_status === "hold_for_duplicate_review", JSON.stringify(duplicateHeld));

  const unsupportedRejected = moderate({
    submitted_source_url: "https://coupon-hub.example.com/deals",
    source_domain: "coupon-hub.example.com",
    source_family: "market_basket",
    submitted_by_user_id: "user-unsupported",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 90,
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "coupon promo",
    source_submission_status: "rejected_unsupported_domain",
    triage_decision: "reject_submission",
    manual_confirmation_status: "rejected_unsupported_domain",
    source_url_classification: "unsupported_domain",
    is_official_domain: false,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["unsupported_domain"],
    warnings: [],
  }, {
    submission_status: "rejected_unsupported_domain",
    triage_decision: "reject_submission",
  }, {
    confirmation_status: "rejected_unsupported_domain",
    source_domain: "coupon-hub.example.com",
  });

  assert("Unsupported domain rejected by moderation", unsupportedRejected.moderation_status === "rejected_policy_blocked_source", JSON.stringify(unsupportedRejected));

  const privateRejected = moderate({
    submitted_source_url: "https://www.marketbasket.com/account/login",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "user-private",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 90,
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "login required",
    source_submission_status: "rejected_private_or_account_url",
    triage_decision: "reject_submission",
    manual_confirmation_status: "rejected_private_or_account_url",
    source_url_classification: "private_or_account_url",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: true,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["private_or_account_url"],
    warnings: [],
  }, {
    submission_status: "rejected_private_or_account_url",
    triage_decision: "reject_submission",
  }, {
    confirmation_status: "rejected_private_or_account_url",
  });

  assert("Private/account URL rejected by moderation", privateRejected.moderation_status === "rejected_private_or_account_source", JSON.stringify(privateRejected));

  const syntheticRejectedOrHold = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "user-synthetic",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 90,
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 1,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "weekly ad",
    source_submission_status: "rejected_synthetic_fixture_url",
    triage_decision: "reject_submission",
    manual_confirmation_status: "rejected_synthetic_fixture_url",
    source_url_classification: "synthetic_item_specific_fixture",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: true,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: ["synthetic_fixture_url"],
    warnings: [],
  }, {
    submission_status: "rejected_synthetic_fixture_url",
    triage_decision: "reject_submission",
  }, {
    confirmation_status: "rejected_synthetic_fixture_url",
  });

  assert(
    "Synthetic fixture URL rejected or held",
    syntheticRejectedOrHold.moderation_status === "rejected_policy_blocked_source" || syntheticRejectedOrHold.moderation_status === "hold_for_manual_review",
    JSON.stringify(syntheticRejectedOrHold),
  );

  const malformedRejected = moderate({
    submitted_source_url: "",
    source_domain: "",
    source_family: "unknown",
    submitted_by_user_id: "user-missing",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 90,
    submitter_previous_accepted_count: 0,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 0,
    duplicate_submission_count_for_user: 0,
    user_notes: "",
    source_submission_status: "rejected_malformed_or_missing_url",
    triage_decision: "reject_submission",
    manual_confirmation_status: "rejected_missing_source_url",
    source_url_classification: "missing_url",
    is_official_domain: false,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: false,
    has_required_store_context: false,
    block_reasons: ["missing_source_url"],
    warnings: [],
  }, {
    submission_status: "rejected_malformed_or_missing_url",
    triage_decision: "reject_submission",
  }, {
    confirmation_status: "rejected_missing_source_url",
  });

  assert("Missing/malformed URL rejected", malformedRejected.moderation_status === "rejected_malformed_or_missing_source", JSON.stringify(malformedRejected));

  const suspiciousNotesHoldOrReject = moderate({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "user-suspicious",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "low",
    submitter_account_age_days: 2,
    submitter_previous_accepted_count: 0,
    submitter_previous_rejected_count: 5,
    submitter_recent_submission_count: 8,
    submitter_recent_rejected_count: 4,
    submitter_recent_duplicate_count: 1,
    submitter_recent_spam_flag_count: 1,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "free money promo code click my link referral guaranteed discount",
    source_submission_status: "requires_manual_review",
    triage_decision: "hold_for_trust_review",
    manual_confirmation_status: "requires_manual_review",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  }, {
    submission_status: "requires_manual_review",
    triage_decision: "hold_for_trust_review",
  }, {
    confirmation_status: "requires_manual_review",
  });

  assert(
    "Suspicious notes trigger abuse signal and hold/reject",
    suspiciousNotesHoldOrReject.abuse_signals.suspicious_notes_pattern === true
      && (suspiciousNotesHoldOrReject.moderation_status === "hold_for_trust_review" || suspiciousNotesHoldOrReject.moderation_status === "rejected_abuse_or_spam_risk"),
    JSON.stringify(suspiciousNotesHoldOrReject),
  );

  const familyMismatchHoldOrReject = moderate({
    submitted_source_url: "https://www.heb.com/weekly-ad/katy",
    source_domain: "heb.com",
    source_family: "market_basket",
    submitted_by_user_id: "user-family-mismatch",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 100,
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 1,
    user_notes: "weekly ad",
    source_submission_status: "requires_manual_review",
    triage_decision: "hold_for_source_family_mapping",
    manual_confirmation_status: "requires_manual_review",
    source_url_classification: "official_store_page",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: ["source_family_mapping_required"],
  }, {
    submission_status: "requires_manual_review",
    triage_decision: "hold_for_source_family_mapping",
  }, {
    confirmation_status: "requires_manual_review",
    source_domain: "heb.com",
  });

  assert(
    "Source family/domain mismatch triggers policy signal",
    familyMismatchHoldOrReject.policy_signals.source_family_domain_mismatch === true
      && (familyMismatchHoldOrReject.moderation_status === "rejected_policy_blocked_source" || familyMismatchHoldOrReject.moderation_status === "hold_for_manual_review"),
    JSON.stringify(familyMismatchHoldOrReject),
  );

  const deterministicInput = {
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
    submitted_by_user_id: "trusted-user-1",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_account_age_days: 480,
    submitter_previous_accepted_count: 12,
    submitter_previous_rejected_count: 1,
    submitter_recent_submission_count: 2,
    submitter_recent_rejected_count: 0,
    submitter_recent_duplicate_count: 0,
    submitter_recent_spam_flag_count: 0,
    duplicate_submission_count_for_url: 1,
    duplicate_submission_count_for_user: 0,
    user_notes: "weekly ad root",
    source_submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    manual_confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  };
  const deterministicTriage = {
    submission_status: "accepted_for_future_diagnostics_queue",
    triage_decision: "queue_for_future_readability_probe",
    source_family: "market_basket",
    source_domain: "marketbasket.com",
  };
  const deterministicManual = {
    confirmation_status: "confirmed_for_future_diagnostics",
    source_domain: "marketbasket.com",
    source_family: "market_basket",
  };

  const deterministicA = moderate(deterministicInput, deterministicTriage, deterministicManual);
  const deterministicB = moderate(deterministicInput, deterministicTriage, deterministicManual);
  assert("moderation helper deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "moderation output changed between runs");

  const allResults = [
    trustedOfficial,
    newUserValid,
    lowTrustHighReject,
    duplicateHeld,
    unsupportedRejected,
    privateRejected,
    syntheticRejectedOrHold,
    malformedRejected,
    suspiciousNotesHoldOrReject,
    familyMismatchHoldOrReject,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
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
    assert(`case ${id} planning_only true`, result?.diagnostics?.planning_only === true, JSON.stringify(result?.diagnostics));
  }
}

process.stdout.write(`\nResults: ${passed}/${passed + failed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
process.stdout.write("PASS - ShelfProof source moderation abuse contract checks passed.\n");

