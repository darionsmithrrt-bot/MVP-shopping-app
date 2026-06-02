const SAFE_EMPTY_SAFETY_CONTRACT = Object.freeze({
  would_call_ai: false,
  would_call_external_search: false,
  would_connect_supabase: false,
  would_write_database: false,
  would_write_cache: false,
  would_change_app_payload: false,
  would_return_user_facing_deals: false,
  would_execute_purchase_or_redemption: false,
  runtime_enabled: false,
  dry_run_only: true,
  candidate_count: 0,
  extracted_deal_count: 0,
});

function uniqueStrings(values) {
  return Array.from(new Set((Array.isArray(values) ? values : []).filter((value) => typeof value === "string" && value.trim().length > 0).map((value) => value.trim())));
}

function normalizeIntentKeyAlias(intentKey) {
  if (intentKey === "tvs") return "tv";
  if (intentKey === "drills") return "drill";
  return intentKey;
}

export function normalizeDealIntentCatalogRowForPlannerContract(row = {}) {
  const intentKey = typeof row.intent_key === "string" ? row.intent_key.trim() : "";
  const category = typeof row.category === "string" ? row.category.trim() : "";
  const displayName = typeof row.display_name === "string" ? row.display_name.trim() : "";
  const normalizedIntentKey = normalizeIntentKeyAlias(intentKey);

  return {
    intent_key: intentKey,
    normalized_intent_key: normalizedIntentKey,
    display_name: displayName,
    category,
    subcategory: typeof row.subcategory === "string" ? row.subcategory.trim() : "",
    priority_score: Number.isFinite(row.priority_score) ? row.priority_score : 0,
    search_terms: uniqueStrings(row.search_terms),
    metadata: {
      ...(row.metadata && typeof row.metadata === "object" ? row.metadata : {}),
      intent_key: intentKey,
      normalized_intent_key: normalizedIntentKey,
      is_seeded: true,
      is_active: true,
      source: typeof row?.metadata?.source === "string" && row.metadata.source.trim().length > 0
        ? row.metadata.source.trim()
        : "deal_intent_catalog_seed_sql",
    },
  };
}

export function buildSafeEmptyDealIntentSafetyContract() {
  return {
    ...SAFE_EMPTY_SAFETY_CONTRACT,
  };
}

export function buildCatalogBackedPlannerContractSummary(input = {}) {
  const normalized = normalizeDealIntentCatalogRowForPlannerContract(input);
  const detectedItemTerm = normalized.normalized_intent_key || normalized.intent_key;
  const requestedCategory = normalized.category || "uncategorized";
  const searchTerms = normalized.search_terms.slice(0, 6);

  return {
    intent_planning_checked: true,
    planning_mode: "item_intent_detected",
    intent_confidence: "medium",
    requested_categories: [requestedCategory],
    detected_item_terms: detectedItemTerm ? [detectedItemTerm] : [],
    suggested_intent_keys: normalized.intent_key ? [normalized.intent_key] : [],
    suggested_query_template_count: Math.max(3, searchTerms.length || 0),
    warnings: [],
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
    planner_source: "catalog_backed_dry_run_contract",
    contract_version: "deal_intent_helper_contract_v1",
    runtime_enabled: false,
    dry_run_only: true,
    would_connect_supabase: false,
    would_change_app_payload: false,
    would_execute_purchase_or_redemption: false,
    search_terms: searchTerms,
    metadata: {
      ...normalized.metadata,
      category: requestedCategory,
      display_name: normalized.display_name,
    },
    safety: buildSafeEmptyDealIntentSafetyContract(),
  };
}

export function assertSafeDealIntentContractShape(summary = {}) {
  if (!summary || typeof summary !== "object") {
    throw new Error("summary must be an object");
  }

  const requiredBooleans = [
    "intent_planning_checked",
    "would_call_ai",
    "would_call_external_search",
    "would_write_cache",
    "would_write_database",
    "would_return_to_app",
    "safe_for_user_facing_results",
    "runtime_enabled",
    "dry_run_only",
    "would_connect_supabase",
    "would_change_app_payload",
    "would_execute_purchase_or_redemption",
  ];

  for (const key of requiredBooleans) {
    if (typeof summary[key] !== "boolean") {
      throw new Error(`summary.${key} must be boolean`);
    }
  }

  const requiredArrays = ["requested_categories", "detected_item_terms", "suggested_intent_keys", "warnings", "search_terms"];
  for (const key of requiredArrays) {
    if (!Array.isArray(summary[key])) {
      throw new Error(`summary.${key} must be an array`);
    }
  }

  const requiredStrings = ["planning_mode", "intent_confidence", "planner_source", "contract_version"];
  for (const key of requiredStrings) {
    if (typeof summary[key] !== "string" || summary[key].trim().length === 0) {
      throw new Error(`summary.${key} must be a non-empty string`);
    }
  }

  if (!Number.isFinite(summary.suggested_query_template_count)) {
    throw new Error("summary.suggested_query_template_count must be numeric");
  }
  if (!Number.isFinite(summary.candidate_count) || summary.candidate_count !== 0) {
    throw new Error("summary.candidate_count must be 0");
  }
  if (!Number.isFinite(summary.extracted_deal_count) || summary.extracted_deal_count !== 0) {
    throw new Error("summary.extracted_deal_count must be 0");
  }
  if (!summary.metadata || typeof summary.metadata !== "object") {
    throw new Error("summary.metadata must be an object");
  }

  const safety = summary.safety;
  if (!safety || typeof safety !== "object") {
    throw new Error("summary.safety must be an object");
  }

  for (const [key, value] of Object.entries(SAFE_EMPTY_SAFETY_CONTRACT)) {
    if (typeof safety[key] !== typeof value) {
      throw new Error(`summary.safety.${key} has an unexpected type`);
    }
    if (safety[key] !== value) {
      throw new Error(`summary.safety.${key} must remain safe-empty`);
    }
  }

  if (summary.runtime_enabled !== false || summary.dry_run_only !== true) {
    throw new Error("summary runtime flags must remain disabled");
  }

  return true;
}