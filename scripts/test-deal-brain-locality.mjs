/**
 * ShelfProof Deal Brain — Locality Eligibility Test Harness
 * Step 31: Deterministic unit tests for evaluateDealBrainSourceLocalityEligibility
 *
 * IMPORTANT — TEST-ONLY COPY
 * This file contains a self-contained copy of the pure locality evaluator helpers
 * that mirror the runtime logic in:
 *   supabase/functions/discover-local-deals/index.ts
 *
 * It does NOT import from, call, or modify any runtime file.
 * Any change to the runtime evaluator should be reflected here manually.
 *
 * Safety guarantees:
 *   - No external API calls (no SerpAPI, no OpenAI, no Google)
 *   - No Supabase connections
 *   - No cache reads or writes
 *   - No database inserts / updates / deletes
 *   - No user-facing output
 *   - No probe flags touched
 *   - Runs without any credentials or env vars
 */

// ─── State lookup tables (mirrored from index.ts) ────────────────────────────

const STATE_NAME_TO_ABBREVIATION = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR",
  california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
  illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
  kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM",
  "new york": "NY", "north carolina": "NC", "north dakota": "ND",
  ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA",
  "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV",
  wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};

const STATE_ABBREVIATION_TO_NAME = Object.entries(STATE_NAME_TO_ABBREVIATION).reduce(
  (acc, [name, abbr]) => { acc[abbr] = name; return acc; },
  {},
);

// ─── Pure helpers (mirrored from index.ts) ───────────────────────────────────

function normalizeText(value) {
  return String(value || "").trim();
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeStateNameOrAbbreviation(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return undefined;
  if (STATE_NAME_TO_ABBREVIATION[normalized]) return STATE_NAME_TO_ABBREVIATION[normalized];
  const upper = normalized.toUpperCase();
  if (STATE_ABBREVIATION_TO_NAME[upper]) return upper;
  return undefined;
}

function getHostnameFromUrlSafe(url) {
  const normalizedUrl = normalizeText(url);
  if (!normalizedUrl) return null;
  try {
    const parsed = new URL(normalizedUrl);
    return normalizeText(parsed.hostname).toLowerCase().replace(/\.+$/, "") || null;
  } catch {
    return null;
  }
}

function calculateDistanceMiles(lat1, lon1, lat2, lon2) {
  if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) {
    return null;
  }
  const earthRadiusMiles = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return earthRadiusMiles * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildRequestedLocalityContext(input) {
  const raw_location_name = normalizeText(input.locationName);
  const locationParts = raw_location_name.split(",").map((p) => p.trim()).filter(Boolean);
  const requested_city = (locationParts[0] || "").toLowerCase().trim();
  let requested_state_abbr = "";
  let requested_state_name = "";

  for (const part of locationParts) {
    const directAbbr = normalizeStateNameOrAbbreviation(part);
    if (directAbbr) {
      requested_state_abbr = directAbbr;
      requested_state_name = STATE_ABBREVIATION_TO_NAME[directAbbr] || "";
      break;
    }
    const lower = part.toLowerCase();
    for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
      const escaped = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
        requested_state_name = stateName;
        requested_state_abbr = abbr;
        break;
      }
    }
    if (requested_state_abbr) break;
  }

  return {
    raw_location_name,
    requested_city,
    requested_state_name,
    requested_state_abbr,
    latitude: Number.isFinite(input.latitude) ? Number(input.latitude) : 0,
    longitude: Number.isFinite(input.longitude) ? Number(input.longitude) : 0,
    radius_miles: Number.isFinite(input.radiusMiles) ? Number(input.radiusMiles) : 25,
  };
}

function isCommissaryDealSource(source) {
  const commissaryPattern = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i;
  const metadata = source.metadata && typeof source.metadata === "object" ? source.metadata : null;
  const priorityDomain = normalizeText(metadata?.priority_domain).toLowerCase();
  const candidateFields = [source.source_name, source.brand_name, source.store_name, source.store_chain]
    .map((v) => normalizeText(v).toLowerCase())
    .filter(Boolean);
  const hasFieldMatch = candidateFields.some((v) => commissaryPattern.test(v));
  const hasDomainMatch = normalizeText(source.source_domain).toLowerCase().includes("commissaries.com");
  const hasPriorityDomainMatch = priorityDomain === "military_commissary";
  return hasFieldMatch || hasDomainMatch || hasPriorityDomainMatch;
}

function getDealBrainSourceNumericValue(source, directKeys, metadataKeys) {
  const sourceRecord = source;
  for (const key of directKeys) {
    const value = toFiniteNumber(sourceRecord[key]);
    if (value !== null) return value;
  }
  const metadata = source.metadata && typeof source.metadata === "object" ? source.metadata : null;
  if (!metadata) return null;
  for (const key of metadataKeys) {
    const value = toFiniteNumber(metadata[key]);
    if (value !== null) return value;
  }
  return null;
}

function createDealBrainSourceIdentityKey(source) {
  const sourceId = normalizeText(source.id);
  if (sourceId) return sourceId;
  const sourceUrl = normalizeText(source.source_url).toLowerCase();
  if (sourceUrl) return sourceUrl;
  return normalizeText(source.source_name).toLowerCase();
}

// ─── Core evaluator (mirrored from index.ts: evaluateDealBrainSourceLocalityEligibility) ──

function evaluateDealBrainSourceLocalityEligibility(source, params) {
  const sourceName = normalizeText(source.source_name);
  const sourceUrl = normalizeText(source.source_url);
  const sourceDomain = normalizeText(source.source_domain) || getHostnameFromUrlSafe(sourceUrl) || null;
  const sourceScope = normalizeText(source.source_scope).toLowerCase();
  const sourceState = normalizeStateNameOrAbbreviation(normalizeText(source.state)) || null;
  const sourceCity = normalizeText(source.city) || null;
  const sourcePlaceId = normalizeText(source.place_id) || null;
  const sourceIdentityKey = createDealBrainSourceIdentityKey(source);

  const requestedLocality = buildRequestedLocalityContext({
    locationName: params.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMiles: params.radiusMiles,
  });
  const requestedLatitude = Number.isFinite(params.latitude) ? Number(params.latitude) : null;
  const requestedLongitude = Number.isFinite(params.longitude) ? Number(params.longitude) : null;
  const requestedRadiusMiles = Number.isFinite(params.radiusMiles) ? Math.max(0, Number(params.radiusMiles)) : null;
  const requestedState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr) || "";

  const sourceLatitude = getDealBrainSourceNumericValue(
    source,
    ["latitude", "lat", "store_latitude", "verified_latitude"],
    ["latitude", "lat", "store_latitude", "verified_latitude"],
  );
  const sourceLongitude = getDealBrainSourceNumericValue(
    source,
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"],
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"],
  );

  const localityBlockReasons = [];
  const localityWarnings = [];

  let computedDistanceMiles = null;
  let insideRequestedRadius = false;
  let canBeConsideredNearby = false;
  let canBeConsideredLocal = false;
  let requiresStoreLocationResolution = false;
  let requiresRedeemableLocationVerification = false;

  const hasRequestedCoordinates =
    requestedLatitude !== null && requestedLongitude !== null && requestedRadiusMiles !== null;
  const hasSourceCoordinates = sourceLatitude !== null && sourceLongitude !== null;
  const isCommissarySource = isCommissaryDealSource(source);
  const sourceNameLower = sourceName.toLowerCase();
  const sourceDomainLower = normalizeText(sourceDomain).toLowerCase();
  const isKtaSource = sourceNameLower.includes("kta") || sourceDomainLower.includes("ktasuperstores.com");
  const isOnlineScope = sourceScope === "online";

  if (hasRequestedCoordinates && hasSourceCoordinates) {
    const distance = calculateDistanceMiles(
      Number(requestedLatitude), Number(requestedLongitude),
      Number(sourceLatitude), Number(sourceLongitude),
    );
    if (Number.isFinite(distance)) {
      computedDistanceMiles = Number(distance.toFixed(2));
      if (distance <= Number(requestedRadiusMiles)) {
        insideRequestedRadius = true;
        canBeConsideredNearby = true;
        canBeConsideredLocal = true;
      } else {
        localityBlockReasons.push("source_outside_requested_radius");
        requiresRedeemableLocationVerification = true;
      }
    } else {
      localityBlockReasons.push("unable_to_compute_source_distance");
      requiresStoreLocationResolution = true;
      requiresRedeemableLocationVerification = true;
    }
  } else {
    if (!hasRequestedCoordinates) {
      localityWarnings.push("missing_request_coordinates_for_locality_gate");
    }
    if (["state", "city", "specific_store", "brand_or_chain"].includes(sourceScope)) {
      localityBlockReasons.push("source_coordinates_missing_for_locality_scope");
      requiresStoreLocationResolution = true;
      requiresRedeemableLocationVerification = true;
    }
    if (sourceScope === "national") {
      localityWarnings.push("national_source_not_nearby_without_redeemable_location");
      requiresRedeemableLocationVerification = true;
    }
    if (sourceScope === "online") {
      localityWarnings.push("online_scope_not_nearby_by_default");
    }
  }

  if (sourceScope === "state" && requestedState && sourceState && sourceState !== requestedState) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    localityBlockReasons.push("source_state_mismatch_requested_state");
    requiresRedeemableLocationVerification = true;
  }

  if (sourceScope === "state" && requestedState && sourceState && sourceState === requestedState && !insideRequestedRadius) {
    localityWarnings.push("state_match_without_radius_verification");
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
  }

  if (isKtaSource && !insideRequestedRadius) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
    localityBlockReasons.push("kta_requires_redeemable_location_inside_radius");
    localityWarnings.push("kta_not_nearby_without_verified_redeemable_location");
  }

  if (isCommissarySource && !insideRequestedRadius) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
    localityWarnings.push("commissary_requires_local_store_selection_or_verification");
  }

  if (isOnlineScope) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
  }

  return {
    source_identity_key: sourceIdentityKey,
    source_name: sourceName,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    locality_checked: true,
    requested_latitude: requestedLatitude,
    requested_longitude: requestedLongitude,
    requested_radius_miles: requestedRadiusMiles,
    source_scope: sourceScope || null,
    source_state: sourceState,
    source_city: sourceCity,
    source_place_id: sourcePlaceId,
    source_latitude: sourceLatitude,
    source_longitude: sourceLongitude,
    computed_distance_miles: computedDistanceMiles,
    inside_requested_radius: insideRequestedRadius,
    can_be_considered_nearby: canBeConsideredNearby,
    can_be_considered_local: canBeConsideredLocal,
    requires_store_location_resolution: requiresStoreLocationResolution,
    requires_redeemable_location_verification: requiresRedeemableLocationVerification,
    locality_block_reasons: Array.from(new Set(localityBlockReasons)),
    locality_warnings: Array.from(new Set(localityWarnings)),
    safe_for_preview_parser: true,
    safe_for_controlled_extraction:
      canBeConsideredLocal && insideRequestedRadius && !requiresRedeemableLocationVerification,
    safe_for_user_facing_results: false,
  };
}

// ─── Minimal test runner ─────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(label, actual, expected) {
  if (actual === expected) {
    passed++;
    process.stdout.write(`  \u2713  ${label}\n`);
  } else {
    failed++;
    process.stderr.write(`  \u2717  ${label}\n`);
    process.stderr.write(`       expected: ${JSON.stringify(expected)}\n`);
    process.stderr.write(`       actual:   ${JSON.stringify(actual)}\n`);
  }
}

function assertContains(label, array, item) {
  if (Array.isArray(array) && array.includes(item)) {
    passed++;
    process.stdout.write(`  \u2713  ${label}\n`);
  } else {
    failed++;
    process.stderr.write(`  \u2717  ${label}\n`);
    process.stderr.write(`       expected array to include: ${JSON.stringify(item)}\n`);
    process.stderr.write(`       actual array: ${JSON.stringify(array)}\n`);
  }
}

function assertLte(label, actual, threshold) {
  if (typeof actual === "number" && actual <= threshold) {
    passed++;
    process.stdout.write(`  \u2713  ${label}\n`);
  } else {
    failed++;
    process.stderr.write(`  \u2717  ${label}\n`);
    process.stderr.write(`       expected: <= ${threshold}\n`);
    process.stderr.write(`       actual:   ${JSON.stringify(actual)}\n`);
  }
}

function suite(name, fn) {
  process.stdout.write(`\n[ ${name} ]\n`);
  fn();
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

const USER_LOCATIONS = {
  pearl_harbor_25: {
    locationName: "Pearl Harbor, HI",
    latitude: 21.3515,
    longitude: -157.9547,
    radiusMiles: 25,
  },
  pearl_harbor_50: {
    locationName: "Pearl Harbor, HI",
    latitude: 21.3515,
    longitude: -157.9547,
    radiusMiles: 50,
  },
  kailua_kona_25: {
    locationName: "Kailua-Kona, HI",
    latitude: 19.6400,
    longitude: -155.9969,
    radiusMiles: 25,
  },
  katy_tx_25: {
    locationName: "Katy, TX",
    latitude: 29.7858,
    longitude: -95.8244,
    radiusMiles: 25,
  },
};

const SOURCES = {
  // KTA — state-scoped HI source, no coordinates
  kta_weekly_ad: {
    source_name: "KTA Super Stores Weekly Ad",
    source_url: "https://ktasuperstores.com/weekly-ad/",
    source_domain: "ktasuperstores.com",
    source_scope: "state",
    state: "HI",
  },

  // DeCA — national commissary source, no coordinates
  deca_flyer: {
    source_name: "DeCA Sales Flyer and Featured Items",
    source_url: "https://corp.commissaries.com/shopping/sales-flyer",
    source_domain: "corp.commissaries.com",
    source_scope: "national",
    state: null,
  },

  // Generic national retailer, no coordinates
  generic_national: {
    source_name: "Generic National Retailer Weekly Ad",
    source_url: "https://www.example-retailer.com/weekly-ad",
    source_domain: "example-retailer.com",
    source_scope: "national",
    state: null,
  },

  // Mock specific store ~1.3 miles from Pearl Harbor (inside any reasonable radius)
  in_radius_store: {
    source_name: "Mock In-Radius Store",
    source_url: "https://example.com/store/oahu-near-phl",
    source_domain: "example.com",
    source_scope: "specific_store",
    state: "HI",
    latitude: 21.3610,
    longitude: -157.9720,
  },

  // Mock specific store on Maui (~108 miles from Pearl Harbor)
  out_of_radius_store: {
    source_name: "Mock Out-of-Radius Store (Maui)",
    source_url: "https://example.com/store/maui",
    source_domain: "example.com",
    source_scope: "specific_store",
    state: "HI",
    latitude: 20.8783,
    longitude: -156.6825,
  },
};

// ─── Test suites ─────────────────────────────────────────────────────────────

suite("KTA Weekly Ad / Pearl Harbor 25 miles", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.kta_weekly_ad, USER_LOCATIONS.pearl_harbor_25);
  assert("inside_requested_radius = false", r.inside_requested_radius, false);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("can_be_considered_local = false", r.can_be_considered_local, false);
  assert("requires_redeemable_location_verification = true", r.requires_redeemable_location_verification, true);
  assertContains(
    "locality_block_reasons includes kta_requires_redeemable_location_inside_radius",
    r.locality_block_reasons,
    "kta_requires_redeemable_location_inside_radius",
  );
  assert("safe_for_controlled_extraction = false", r.safe_for_controlled_extraction, false);
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("KTA Weekly Ad / Pearl Harbor 50 miles — expanded radius must NOT promote state-only to nearby", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.kta_weekly_ad, USER_LOCATIONS.pearl_harbor_50);
  assert("inside_requested_radius = false", r.inside_requested_radius, false);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("requires_redeemable_location_verification = true", r.requires_redeemable_location_verification, true);
  assertContains(
    "locality_block_reasons includes kta_requires_redeemable_location_inside_radius",
    r.locality_block_reasons,
    "kta_requires_redeemable_location_inside_radius",
  );
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("KTA Weekly Ad / Kailua-Kona 25 miles — Big Island, not auto-nearby without resolved store", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.kta_weekly_ad, USER_LOCATIONS.kailua_kona_25);
  assert("inside_requested_radius = false", r.inside_requested_radius, false);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("requires_redeemable_location_verification = true", r.requires_redeemable_location_verification, true);
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("KTA Weekly Ad / Katy TX 25 miles — HI source, TX user, state mismatch must block", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.kta_weekly_ad, USER_LOCATIONS.katy_tx_25);
  assert("inside_requested_radius = false", r.inside_requested_radius, false);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("can_be_considered_local = false", r.can_be_considered_local, false);
  assertContains(
    "locality_block_reasons includes source_state_mismatch_requested_state",
    r.locality_block_reasons,
    "source_state_mismatch_requested_state",
  );
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("DeCA Sales Flyer / Pearl Harbor 25 miles — commissary requires local store verification", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.deca_flyer, USER_LOCATIONS.pearl_harbor_25);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("can_be_considered_local = false", r.can_be_considered_local, false);
  assert("requires_redeemable_location_verification = true", r.requires_redeemable_location_verification, true);
  assert("requires_store_location_resolution = true", r.requires_store_location_resolution, true);
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("Generic national retailer / Pearl Harbor 25 miles — not nearby without redeemable location", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.generic_national, USER_LOCATIONS.pearl_harbor_25);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assert("requires_redeemable_location_verification = true", r.requires_redeemable_location_verification, true);
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("In-radius mock store / Pearl Harbor 25 miles — verified coords inside radius", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.in_radius_store, USER_LOCATIONS.pearl_harbor_25);
  assert("computed_distance_miles is not null", r.computed_distance_miles !== null, true);
  assertLte("computed_distance_miles <= 25", r.computed_distance_miles, 25);
  assert("inside_requested_radius = true", r.inside_requested_radius, true);
  assert("can_be_considered_nearby = true", r.can_be_considered_nearby, true);
  // safe_for_user_facing_results is always false (hard-coded) regardless of locality
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

suite("Out-of-radius mock store / Pearl Harbor 25 miles — Maui coords outside radius", () => {
  const r = evaluateDealBrainSourceLocalityEligibility(SOURCES.out_of_radius_store, USER_LOCATIONS.pearl_harbor_25);
  assert("computed_distance_miles is not null", r.computed_distance_miles !== null, true);
  assert("inside_requested_radius = false", r.inside_requested_radius, false);
  assert("can_be_considered_nearby = false", r.can_be_considered_nearby, false);
  assertContains(
    "locality_block_reasons includes source_outside_requested_radius",
    r.locality_block_reasons,
    "source_outside_requested_radius",
  );
  assert("safe_for_user_facing_results = false", r.safe_for_user_facing_results, false);
});

// ─── Summary ─────────────────────────────────────────────────────────────────

const total = passed + failed;
process.stdout.write(`\n${"─".repeat(60)}\n`);
process.stdout.write(`Results: ${passed}/${total} passed, ${failed} failed\n`);
if (failed > 0) {
  process.stderr.write(`\nFAIL — ${failed} assertion(s) did not pass.\n`);
  process.exit(1);
} else {
  process.stdout.write(`\nPASS — All ${passed} assertions passed.\n`);
  process.exit(0);
}
