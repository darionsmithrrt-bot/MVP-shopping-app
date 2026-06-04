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
  triageShelfProofUserSubmittedSourceUrlForContract,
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
const triageFnText = readFunctionText(indexText, "triageShelfProofUserSubmittedSourceUrlForContract");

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
  fail("user-submitted triage block loadable", exportsObj.error);
} else {
  pass("user-submitted triage block loadable");
}

const triage = exportsObj.triageShelfProofUserSubmittedSourceUrlForContract;

assert("user-submitted triage helper exists", typeof triage === "function", "missing triage helper");
assert("user-submitted triage function text is present", Boolean(triageFnText), "triage function text missing");
assert("triage function has no fetch() calls", !/\bfetch\s*\(/.test(triageFnText), "fetch() usage detected");
assert("triage function has no Supabase usage", !/\bsupabase\b/i.test(triageFnText), "supabase usage detected");
assert("triage function has no Deno.env usage", !/Deno\.env/i.test(triageFnText), "Deno.env usage detected");
assert("triage function has no AI invocation", !/openai|anthropic|gemini|llm/i.test(triageFnText), "AI call-like token detected");

if (typeof triage === "function") {
  const trustedOfficialQueued = triage({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    submitted_source_name: "Market Basket Weekly Ad",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-1",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 8,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 2,
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    latitude: 42.0834,
    longitude: -71.0184,
    item_intent_key: "eggs",
    expected_source_purpose: "weekly_ad_root",
    user_notes: "store weekly ad root",
  }, {
    confirmation_status: "confirmed_for_future_diagnostics",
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
  });

  assert("Trusted official source queued for diagnostics", trustedOfficialQueued.accepted_for_future_diagnostics_queue === true, JSON.stringify(trustedOfficialQueued));
  assert("Trusted official source triage decision is queue_for_future_readability_probe", trustedOfficialQueued.triage_decision === "queue_for_future_readability_probe", JSON.stringify(trustedOfficialQueued));

  const syntheticRejected = triage({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad/brockton-eggs",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-2",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 5,
    submitter_previous_rejected_count: 1,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    item_intent_key: "eggs",
  }, {
    confirmation_status: "rejected_synthetic_fixture_url",
    source_url_classification: "synthetic_item_specific_fixture",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: true,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: ["synthetic_fixture_url_not_allowed"],
    warnings: [],
  });

  assert("Synthetic fixture URL rejected", syntheticRejected.rejected_submission === true && syntheticRejected.submission_status === "rejected_synthetic_fixture_url", JSON.stringify(syntheticRejected));

  const privateRejected = triage({
    submitted_source_url: "https://www.marketbasket.com/account/login",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-3",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 5,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
  }, {
    confirmation_status: "rejected_private_or_account_url",
    source_url_classification: "private_or_account_url",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: true,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["private_or_account_url_not_allowed"],
    warnings: [],
  });

  assert("Private/account URL rejected", privateRejected.submission_status === "rejected_private_or_account_url", JSON.stringify(privateRejected));

  const unsupportedRejected = triage({
    submitted_source_url: "https://www.coupon-hub.example.com/deals",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-4",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 4,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
  }, {
    confirmation_status: "rejected_unsupported_domain",
    source_url_classification: "unsupported_domain",
    is_official_domain: false,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["unsupported_domain_or_family_domain_mismatch"],
    warnings: [],
  });

  assert("Unsupported domain rejected", unsupportedRejected.submission_status === "rejected_unsupported_domain", JSON.stringify(unsupportedRejected));

  const hebWithContext = triage({
    submitted_source_url: "https://www.heb.com/weekly-ad/katy",
    submitted_source_family: "heb",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-5",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "H-E-B",
    store_name: "H-E-B Katy",
    store_id: "heb-katy-1234",
    store_address: "5701 4th St, Katy, TX 77493",
    city: "Katy",
    state: "TX",
    radiusMiles: 10,
    latitude: 29.7858,
    longitude: -95.8245,
    item_intent_key: "ground_beef",
    expected_source_purpose: "weekly_ad_root",
  }, {
    confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_store_page",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: true,
    block_reasons: [],
    warnings: [],
  });

  assert(
    "H-E-B with context accepted or manual review queued",
    hebWithContext.submission_status === "accepted_for_future_diagnostics_queue"
      || hebWithContext.submission_status === "requires_manual_review",
    JSON.stringify(hebWithContext),
  );

  const safewayMissingStore = triage({
    submitted_source_url: "https://local.safeway.com/va/alexandria/weeklyad/laundry-detergent",
    submitted_source_family: "safeway",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-6",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 3,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Safeway",
    city: "Alexandria",
    state: "VA",
    radiusMiles: 5,
    latitude: 38.8048,
    longitude: -77.0469,
    item_intent_key: "laundry_detergent",
  }, {
    confirmation_status: "requires_manual_review",
    source_url_classification: "local_store_page",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["missing_store_context"],
    warnings: ["item_specific_url_requires_manual_review"],
  });

  assert(
    "Safeway local URL missing store context held for store/manual review",
    safewayMissingStore.triage_decision === "hold_for_store_context" || safewayMissingStore.submission_status === "requires_manual_review",
    JSON.stringify(safewayMissingStore),
  );

  const lowTrustHighRejection = triage({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "new-user",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "low",
    submitter_previous_accepted_count: 0,
    submitter_previous_rejected_count: 9,
    submitter_recent_submission_count: 14,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    user_notes: "free money promo code login required",
  }, {
    confirmation_status: "confirmed_for_future_diagnostics",
    source_url_classification: "official_weekly_ad_root",
    is_official_domain: true,
    is_supported_family: true,
    is_policy_allowed_url: true,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: [],
    warnings: [],
  });

  assert(
    "Low-trust high-rejection submitter held or rejected",
    lowTrustHighRejection.triage_decision === "hold_for_trust_review" || lowTrustHighRejection.submission_status === "rejected_spam_or_abuse_risk",
    JSON.stringify(lowTrustHighRejection),
  );

  const missingUrlRejected = triage({
    submitted_source_url: "",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-7",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 1,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
  }, {
    confirmation_status: "rejected_missing_source_url",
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
  });

  assert("Missing URL rejected", missingUrlRejected.submission_status === "rejected_malformed_or_missing_url", JSON.stringify(missingUrlRejected));

  const malformedUrlRejected = triage({
    submitted_source_url: "ht!tp://bad-url",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-8",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 1,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
  }, {
    confirmation_status: "rejected_malformed_url",
    source_url_classification: "malformed_url",
    is_official_domain: false,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: false,
    has_required_store_context: false,
    block_reasons: ["malformed_source_url"],
    warnings: [],
  });

  assert("Malformed URL rejected", malformedUrlRejected.submission_status === "rejected_malformed_or_missing_url", JSON.stringify(malformedUrlRejected));

  const manualFailedRejected = triage({
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-9",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 2,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 1,
    merchant_name: "Market Basket",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
  }, {
    confirmation_status: "rejected_unsupported_domain",
    source_url_classification: "unsupported_domain",
    is_official_domain: false,
    is_supported_family: true,
    is_policy_allowed_url: false,
    is_likely_synthetic_fixture_url: false,
    is_likely_private_or_account_url: false,
    has_required_locality_context: true,
    has_required_store_context: false,
    block_reasons: ["unsupported_domain_or_family_domain_mismatch"],
    warnings: [],
  });

  assert("Manual confirmation failure rejected", manualFailedRejected.submission_status === "rejected_unsupported_domain" || manualFailedRejected.submission_status === "rejected_manual_confirmation_failed", JSON.stringify(manualFailedRejected));

  const deterministicInput = {
    submitted_source_url: "https://www.marketbasket.com/weekly-ad",
    submitted_source_name: "Market Basket Weekly Ad",
    submitted_source_family: "market_basket",
    submitted_source_type: "weekly_ad",
    submitted_by_user_id: "trusted-user-1",
    submitted_at: "2026-06-04T12:00:00Z",
    submitter_trust_level: "trusted",
    submitter_previous_accepted_count: 8,
    submitter_previous_rejected_count: 0,
    submitter_recent_submission_count: 2,
    merchant_name: "Market Basket",
    store_name: "Market Basket Brockton",
    city: "Brockton",
    state: "MA",
    radiusMiles: 10,
    latitude: 42.0834,
    longitude: -71.0184,
    item_intent_key: "eggs",
    expected_source_purpose: "weekly_ad_root",
    user_notes: "store weekly ad root",
  };
  const deterministicManual = {
    confirmation_status: "confirmed_for_future_diagnostics",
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
  const deterministicA = triage(deterministicInput, deterministicManual);
  const deterministicB = triage(deterministicInput, deterministicManual);
  assert("user-submitted triage helper deterministic output", JSON.stringify(deterministicA) === JSON.stringify(deterministicB), "triage output changed between runs");

  const allResults = [
    trustedOfficialQueued,
    syntheticRejected,
    privateRejected,
    unsupportedRejected,
    hebWithContext,
    safewayMissingStore,
    lowTrustHighRejection,
    missingUrlRejected,
    malformedUrlRejected,
    manualFailedRejected,
  ];

  for (const [index, result] of allResults.entries()) {
    const id = index + 1;
    assert(`case ${id} allowed_for_public_output false`, result.allowed_for_public_output === false, `actual: ${result.allowed_for_public_output}`);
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
process.stdout.write("PASS - ShelfProof user-submitted verified source contract checks passed.\n");
