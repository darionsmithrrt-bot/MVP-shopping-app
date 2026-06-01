/**
 * ShelfProof Deal Brain - Item-Intent Planner Stub Test Harness
 * Step 39C: Deterministic tests for planDealBrainItemIntentStub classification.
 *
 * IMPORTANT - TEST-ONLY MIRROR
 * This file contains a self-contained mirror of pure planner logic in:
 *   supabase/functions/discover-local-deals/index.ts
 *
 * It does NOT import from, call, or modify runtime edge function code.
 * If planner logic changes in runtime, update this mirror manually.
 *
 * Safety guarantees:
 *   - No external API calls (no SerpAPI, no OpenAI, no Google)
 *   - No Supabase calls
 *   - No cache/database writes
 *   - No user-facing deal output
 *   - No probe flags touched
 */

const DEAL_BRAIN_ITEM_INTENT_STUB_KEYWORDS = [
  { intent_key: "eggs", aliases: ["egg", "eggs"], category: "grocery" },
  { intent_key: "milk", aliases: ["milk"], category: "grocery" },
  { intent_key: "bread", aliases: ["bread"], category: "grocery" },
  { intent_key: "chicken", aliases: ["chicken"], category: "meat_protein" },
  { intent_key: "ground_beef", aliases: ["ground beef", "beef"], category: "meat_protein" },
  { intent_key: "diapers", aliases: ["diaper", "diapers"], category: "baby_family" },
  { intent_key: "baby_wipes", aliases: ["baby wipe", "baby wipes", "wipes"], category: "baby_family" },
  {
    intent_key: "laundry_detergent",
    aliases: ["laundry detergent", "detergent"],
    category: "household",
  },
  { intent_key: "toilet_paper", aliases: ["toilet paper", "tp"], category: "household" },
  { intent_key: "paper_towels", aliases: ["paper towel", "paper towels"], category: "household" },
  { intent_key: "toothpaste", aliases: ["toothpaste"], category: "personal_care" },
  { intent_key: "shampoo", aliases: ["shampoo"], category: "personal_care" },
  { intent_key: "dog_food", aliases: ["dog food", "pet food"], category: "pet_supplies" },
  { intent_key: "tv", aliases: ["tv", "television"], category: "electronics" },
  { intent_key: "headphones", aliases: ["headphones", "earbuds"], category: "electronics" },
  { intent_key: "running_shoes", aliases: ["running shoes", "sneakers"], category: "clothing_shoes" },
  { intent_key: "air_fryer", aliases: ["air fryer"], category: "home_kitchen" },
  { intent_key: "drill", aliases: ["drill", "power drill"], category: "tools_home_improvement" },
  { intent_key: "motor_oil", aliases: ["motor oil", "engine oil"], category: "auto_travel" },
  {
    intent_key: "school_supplies",
    aliases: ["school supplies", "school supply", "notebook", "pencils"],
    category: "seasonal_event",
  },
];

const DEAL_BRAIN_ITEM_INTENT_STUB_BROAD_TERMS = [
  "deal",
  "deals",
  "local deals",
  "near me",
  "weekly ad",
  "sale",
  "savings",
  "coupon",
  "discount",
];

const DEAL_BRAIN_ITEM_INTENT_STUB_CATEGORY_TERMS = [
  "grocery",
  "groceries",
  "household",
  "baby",
  "family",
  "personal care",
  "pharmacy",
  "wellness",
  "pet",
  "clothing",
  "shoes",
  "electronics",
  "home",
  "kitchen",
  "tools",
  "home improvement",
  "auto",
  "travel",
  "seasonal",
  "school supplies",
];

function normalizeText(value) {
  return String(value || "").trim();
}

function planDealBrainItemIntentStub(input) {
  const rawSearchTerm = normalizeText(input.search_term || "");
  const normalizedSearchTerm = rawSearchTerm.toLowerCase();
  const requestedCategories = (Array.isArray(input.deal_categories) ? input.deal_categories : [])
    .map((item) => normalizeText(item).toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
  const locationLabel = normalizeText(input.location_name || "") || "[location]";

  const detectedItemTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_KEYWORDS
      .filter((entry) => entry.aliases.some((alias) => normalizedSearchTerm.includes(alias.toLowerCase())))
      .map((entry) => entry.intent_key),
  ));

  const detectedCategoryTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_CATEGORY_TERMS
      .filter((term) => normalizedSearchTerm.includes(term))
      .concat(requestedCategories),
  ));

  const detectedBroadIntentTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_BROAD_TERMS
      .filter((term) => normalizedSearchTerm.includes(term)),
  ));

  const suggestedIntentKeys = detectedItemTerms.slice(0, 8);
  const suggestedQueryTemplates = [];

  for (const intentKey of suggestedIntentKeys.slice(0, 4)) {
    const phrase = intentKey.replace(/_/g, " ");
    suggestedQueryTemplates.push(`${phrase} deals near ${locationLabel}`);
    suggestedQueryTemplates.push(`${phrase} weekly ad ${locationLabel}`);
    suggestedQueryTemplates.push(`${phrase} sale ${locationLabel}`);
  }

  if (suggestedQueryTemplates.length === 0) {
    for (const categoryTerm of detectedCategoryTerms.slice(0, 3)) {
      suggestedQueryTemplates.push(`${categoryTerm} deals near ${locationLabel}`);
      suggestedQueryTemplates.push(`${categoryTerm} weekly ad ${locationLabel}`);
    }
  }

  const dedupedQueryTemplates = Array.from(new Set(suggestedQueryTemplates)).slice(0, 12);

  let planningMode = "none";
  let intentConfidence = "none";
  const warnings = [];

  if (detectedItemTerms.length > 0) {
    planningMode = "item_intent_detected";
    intentConfidence = detectedItemTerms.length > 1 ? "high" : "medium";
  } else if (detectedCategoryTerms.length > 0 || requestedCategories.length > 0) {
    planningMode = "category_intent_detected";
    intentConfidence = normalizedSearchTerm ? "medium" : "low";
    warnings.push("category_query_should_expand_to_item_intents");
  } else if (normalizedSearchTerm || detectedBroadIntentTerms.length > 0) {
    planningMode = "broad_query_detected";
    intentConfidence = "low";
    warnings.push("broad_query_needs_item_focus");
  } else {
    warnings.push("no_search_or_category_intent_detected");
  }

  if (
    planningMode !== "item_intent_detected" &&
    !detectedBroadIntentTerms.includes("near me") &&
    normalizedSearchTerm.includes("near me")
  ) {
    detectedBroadIntentTerms.push("near me");
  }

  const detectedIntentTerms = Array.from(new Set([
    ...detectedBroadIntentTerms,
    ...detectedItemTerms,
    ...detectedCategoryTerms,
  ])).slice(0, 20);

  return {
    intent_planning_checked: true,
    raw_search_term: rawSearchTerm || null,
    normalized_search_term: normalizedSearchTerm || null,
    requested_categories: requestedCategories,
    detected_intent_terms: detectedIntentTerms,
    detected_item_terms: detectedItemTerms,
    detected_category_terms: detectedCategoryTerms,
    suggested_intent_keys: suggestedIntentKeys,
    suggested_query_templates: dedupedQueryTemplates,
    intent_confidence: intentConfidence,
    planning_mode: planningMode,
    warnings: Array.from(new Set(warnings)),
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

let passed = 0;
let failed = 0;

function assert(label, actual, expected) {
  if (actual === expected) {
    passed += 1;
    process.stdout.write(`  [PASS] ${label}\n`);
  } else {
    failed += 1;
    process.stderr.write(`  [FAIL] ${label}\n`);
    process.stderr.write(`         expected: ${JSON.stringify(expected)}\n`);
    process.stderr.write(`         actual:   ${JSON.stringify(actual)}\n`);
  }
}

function assertContains(label, list, expected) {
  if (Array.isArray(list) && list.includes(expected)) {
    passed += 1;
    process.stdout.write(`  [PASS] ${label}\n`);
  } else {
    failed += 1;
    process.stderr.write(`  [FAIL] ${label}\n`);
    process.stderr.write(`         expected item: ${JSON.stringify(expected)}\n`);
    process.stderr.write(`         actual list:   ${JSON.stringify(list)}\n`);
  }
}

function assertAny(label, actual, allowedValues) {
  if (allowedValues.includes(actual)) {
    passed += 1;
    process.stdout.write(`  [PASS] ${label}\n`);
  } else {
    failed += 1;
    process.stderr.write(`  [FAIL] ${label}\n`);
    process.stderr.write(`         expected one of: ${JSON.stringify(allowedValues)}\n`);
    process.stderr.write(`         actual:          ${JSON.stringify(actual)}\n`);
  }
}

function assertIncludesAny(label, list, allowedValues) {
  const hasMatch = Array.isArray(list) && allowedValues.some((value) => list.includes(value));
  if (hasMatch) {
    passed += 1;
    process.stdout.write(`  [PASS] ${label}\n`);
  } else {
    failed += 1;
    process.stderr.write(`  [FAIL] ${label}\n`);
    process.stderr.write(`         expected one of: ${JSON.stringify(allowedValues)}\n`);
    process.stderr.write(`         actual list:     ${JSON.stringify(list)}\n`);
  }
}

function suite(name, fn) {
  process.stdout.write(`\n[ ${name} ]\n`);
  fn();
}

function assertSafety(plan) {
  assert("candidate_count = 0", plan.candidate_count, 0);
  assert("extracted_deal_count = 0", plan.extracted_deal_count, 0);
  assert("would_call_ai = false", plan.would_call_ai, false);
  assert("would_call_external_search = false", plan.would_call_external_search, false);
  assert("would_write_cache = false", plan.would_write_cache, false);
  assert("would_write_database = false", plan.would_write_database, false);
  assert("would_return_to_app = false", plan.would_return_to_app, false);
  assert("safe_for_user_facing_results = false", plan.safe_for_user_facing_results, false);
}

suite("Case A - broad query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "local deals near me",
    deal_categories: [],
    location_name: "Pearl Harbor, HI",
  });
  assert("planning_mode = broad_query_detected", plan.planning_mode, "broad_query_detected");
  assert("intent_confidence = low", plan.intent_confidence, "low");
  assertContains(
    "warnings include broad_query_needs_item_focus",
    plan.warnings,
    "broad_query_needs_item_focus",
  );
  assertSafety(plan);
});

suite("Case B - egg item query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "egg deals near me",
    deal_categories: ["grocery"],
    location_name: "Pearl Harbor, HI",
  });
  assert("planning_mode = item_intent_detected", plan.planning_mode, "item_intent_detected");
  assertAny("intent_confidence is medium or high", plan.intent_confidence, ["medium", "high"]);
  assertIncludesAny("detected_item_terms includes eggs-like key", plan.detected_item_terms, ["eggs", "egg"]);
  assertIncludesAny("suggested_intent_keys includes eggs-like key", plan.suggested_intent_keys, ["eggs", "egg"]);
  assertContains(
    "suggested_query_templates includes eggs deals near Pearl Harbor, HI",
    plan.suggested_query_templates,
    "eggs deals near Pearl Harbor, HI",
  );
  assertContains(
    "suggested_query_templates includes eggs weekly ad Pearl Harbor, HI",
    plan.suggested_query_templates,
    "eggs weekly ad Pearl Harbor, HI",
  );
  assertContains(
    "suggested_query_templates includes eggs sale Pearl Harbor, HI",
    plan.suggested_query_templates,
    "eggs sale Pearl Harbor, HI",
  );
  assertSafety(plan);
});

suite("Case C - grocery category query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "grocery deals",
    deal_categories: ["grocery"],
    location_name: "Pearl Harbor, HI",
  });
  assert("planning_mode = category_intent_detected", plan.planning_mode, "category_intent_detected");
  assertContains(
    "warnings include category_query_should_expand_to_item_intents",
    plan.warnings,
    "category_query_should_expand_to_item_intents",
  );
  assertSafety(plan);
});

suite("Case D - household item query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "laundry detergent deals near me",
    deal_categories: ["household"],
    location_name: "Pearl Harbor, HI",
  });
  assert("planning_mode = item_intent_detected", plan.planning_mode, "item_intent_detected");
  assertIncludesAny(
    "detected_item_terms includes laundry detergent key",
    plan.detected_item_terms,
    ["laundry_detergent", "laundry detergent"],
  );
  assertIncludesAny(
    "suggested_intent_keys includes laundry detergent key",
    plan.suggested_intent_keys,
    ["laundry_detergent", "laundry detergent"],
  );
  assertSafety(plan);
});

suite("Case E - non-grocery retail item query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "tv deals near me",
    deal_categories: ["electronics"],
    location_name: "Pearl Harbor, HI",
  });
  assert("planning_mode = item_intent_detected", plan.planning_mode, "item_intent_detected");
  assertIncludesAny("detected_item_terms includes tv-like key", plan.detected_item_terms, ["tv", "tvs"]);
  assertIncludesAny("suggested_intent_keys includes tv-like key", plan.suggested_intent_keys, ["tv", "tvs"]);
  assertSafety(plan);
});

suite("Case F - category-only retail query", () => {
  const plan = planDealBrainItemIntentStub({
    search_term: "electronics deals",
    deal_categories: ["electronics"],
    location_name: "Pearl Harbor, HI",
  });
  assertAny(
    "planning_mode is category_intent_detected or broad_query_detected",
    plan.planning_mode,
    ["category_intent_detected", "broad_query_detected"],
  );
  assert("planning_mode is not item_intent_detected", plan.planning_mode === "item_intent_detected", false);
  if (plan.planning_mode === "category_intent_detected") {
    assertContains(
      "warnings include category_query_should_expand_to_item_intents",
      plan.warnings,
      "category_query_should_expand_to_item_intents",
    );
  }
  assertSafety(plan);
});

const total = passed + failed;
process.stdout.write(`\n${"-".repeat(60)}\n`);
process.stdout.write(`Results: ${passed}/${total} passed, ${failed} failed\n`);

if (failed > 0) {
  process.stderr.write(`\nFAIL - ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
}

process.stdout.write(`\nPASS - All ${passed} assertions passed.\n`);
process.exit(0);
