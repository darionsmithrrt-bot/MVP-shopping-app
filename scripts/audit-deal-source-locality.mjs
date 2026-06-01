/**
 * ShelfProof Deal Brain — Real Registry Locality Audit
 * Step 32: Audit all deal_source_registry rows against the hard locality/radius rules.
 *
 * DATA SOURCE
 * Queries the LOCAL Supabase REST API (read-only SELECT).
 * Resolves local credentials from environment variables or supabase status JSON.
 * Falls back to scripts/registry-dump.json if the local stack is unreachable.
 *
 * SAFETY GUARANTEES
 *   - SELECT only — zero INSERT / UPDATE / DELETE
 *   - No external API calls (no SerpAPI, no OpenAI, no Google)
 *   - No cache reads or writes
 *   - No user-facing output
 *   - No probe flags touched
 *   - No hardcoded credentials
 *
 * USAGE
 *   npm run test:deal-source-locality
 *   node scripts/audit-deal-source-locality.mjs
 */

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { execSync } from "child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Local Supabase connection resolution (no hardcoded keys) ───────────────

const REGISTRY_DUMP_PATH = path.join(__dirname, "registry-dump.json");

function getSupabaseConfigFromEnv() {
  const supabaseUrl = normalizeText(process.env.SUPABASE_URL || process.env.API_URL);
  const serviceRoleKey = normalizeText(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY);
  return {
    supabaseUrl: supabaseUrl || null,
    serviceRoleKey: serviceRoleKey || null,
    source: "environment",
  };
}

function getSupabaseConfigFromStatus() {
  try {
    const statusRaw = execSync("supabase status --output json", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const parsed = JSON.parse(statusRaw);
    const supabaseUrl = normalizeText(parsed.API_URL || parsed.SUPABASE_URL || parsed.Project_URL);
    const serviceRoleKey = normalizeText(parsed.SERVICE_ROLE_KEY || parsed.service_role_key);
    return {
      supabaseUrl: supabaseUrl || null,
      serviceRoleKey: serviceRoleKey || null,
      source: "supabase status",
    };
  } catch {
    return null;
  }
}

function resolveSupabaseConfig() {
  const envConfig = getSupabaseConfigFromEnv();
  const statusConfig = getSupabaseConfigFromStatus();
  const supabaseUrl = envConfig?.supabaseUrl || statusConfig?.supabaseUrl || null;
  const serviceRoleKey = envConfig?.serviceRoleKey || statusConfig?.serviceRoleKey || null;
  if (!supabaseUrl || !serviceRoleKey) return null;

  const source = [
    envConfig?.supabaseUrl ? "environment(url)" : null,
    envConfig?.serviceRoleKey ? "environment(key)" : null,
    !envConfig?.supabaseUrl && statusConfig?.supabaseUrl ? "supabase status(url)" : null,
    !envConfig?.serviceRoleKey && statusConfig?.serviceRoleKey ? "supabase status(key)" : null,
  ].filter(Boolean).join(" + ");

  return {
    supabaseUrl,
    serviceRoleKey,
    source: source || "unknown",
  };
}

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
  (acc, [name, abbr]) => { acc[abbr] = name; return acc; }, {},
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
  } catch { return null; }
}

function calculateDistanceMiles(lat1, lon1, lat2, lon2) {
  if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) return null;
  const R = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildRequestedLocalityContext(input) {
  const raw_location_name = normalizeText(input.locationName);
  const locationParts = raw_location_name.split(",").map((p) => p.trim()).filter(Boolean);
  let requested_state_abbr = "";
  let requested_state_name = "";
  for (const part of locationParts) {
    const directAbbr = normalizeStateNameOrAbbreviation(part);
    if (directAbbr) { requested_state_abbr = directAbbr; requested_state_name = STATE_ABBREVIATION_TO_NAME[directAbbr] || ""; break; }
    const lower = part.toLowerCase();
    for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
      const escaped = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) { requested_state_name = stateName; requested_state_abbr = abbr; break; }
    }
    if (requested_state_abbr) break;
  }
  return {
    raw_location_name, requested_state_name, requested_state_abbr,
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
    .map((v) => normalizeText(v).toLowerCase()).filter(Boolean);
  const hasFieldMatch = candidateFields.some((v) => commissaryPattern.test(v));
  const hasDomainMatch = normalizeText(source.source_domain).toLowerCase().includes("commissaries.com");
  const hasPriorityDomainMatch = priorityDomain === "military_commissary";
  return hasFieldMatch || hasDomainMatch || hasPriorityDomainMatch;
}

function getDealBrainSourceNumericValue(source, directKeys, metadataKeys) {
  for (const key of directKeys) {
    const value = toFiniteNumber(source[key]);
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

// ─── Core evaluator (mirrored from index.ts) ─────────────────────────────────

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

  const sourceLatitude = getDealBrainSourceNumericValue(source,
    ["latitude", "lat", "store_latitude", "verified_latitude"],
    ["latitude", "lat", "store_latitude", "verified_latitude"]);
  const sourceLongitude = getDealBrainSourceNumericValue(source,
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"],
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"]);

  const localityBlockReasons = [];
  const localityWarnings = [];
  let computedDistanceMiles = null;
  let insideRequestedRadius = false;
  let canBeConsideredNearby = false;
  let canBeConsideredLocal = false;
  let requiresStoreLocationResolution = false;
  let requiresRedeemableLocationVerification = false;

  const hasRequestedCoordinates = requestedLatitude !== null && requestedLongitude !== null && requestedRadiusMiles !== null;
  const hasSourceCoordinates = sourceLatitude !== null && sourceLongitude !== null;
  const isCommissarySource = isCommissaryDealSource(source);
  const sourceNameLower = sourceName.toLowerCase();
  const sourceDomainLower = normalizeText(sourceDomain).toLowerCase();
  const isKtaSource = sourceNameLower.includes("kta") || sourceDomainLower.includes("ktasuperstores.com");
  const isOnlineScope = sourceScope === "online";

  if (hasRequestedCoordinates && hasSourceCoordinates) {
    const distance = calculateDistanceMiles(
      Number(requestedLatitude), Number(requestedLongitude),
      Number(sourceLatitude), Number(sourceLongitude));
    if (Number.isFinite(distance)) {
      computedDistanceMiles = Number(distance.toFixed(2));
      if (distance <= Number(requestedRadiusMiles)) {
        insideRequestedRadius = true; canBeConsideredNearby = true; canBeConsideredLocal = true;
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
    if (!hasRequestedCoordinates) localityWarnings.push("missing_request_coordinates_for_locality_gate");
    if (["state", "city", "specific_store", "brand_or_chain"].includes(sourceScope)) {
      localityBlockReasons.push("source_coordinates_missing_for_locality_scope");
      requiresStoreLocationResolution = true;
      requiresRedeemableLocationVerification = true;
    }
    if (sourceScope === "national") {
      localityWarnings.push("national_source_not_nearby_without_redeemable_location");
      requiresRedeemableLocationVerification = true;
    }
    if (sourceScope === "online") localityWarnings.push("online_scope_not_nearby_by_default");
  }

  if (sourceScope === "state" && requestedState && sourceState && sourceState !== requestedState) {
    canBeConsideredNearby = false; canBeConsideredLocal = false;
    localityBlockReasons.push("source_state_mismatch_requested_state");
    requiresRedeemableLocationVerification = true;
  }
  if (sourceScope === "state" && requestedState && sourceState && sourceState === requestedState && !insideRequestedRadius) {
    localityWarnings.push("state_match_without_radius_verification");
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
  }
  if (isKtaSource && !insideRequestedRadius) {
    canBeConsideredNearby = false; canBeConsideredLocal = false;
    requiresStoreLocationResolution = true; requiresRedeemableLocationVerification = true;
    localityBlockReasons.push("kta_requires_redeemable_location_inside_radius");
    localityWarnings.push("kta_not_nearby_without_verified_redeemable_location");
  }
  if (isCommissarySource && !insideRequestedRadius) {
    canBeConsideredNearby = false; canBeConsideredLocal = false;
    requiresStoreLocationResolution = true; requiresRedeemableLocationVerification = true;
    localityWarnings.push("commissary_requires_local_store_selection_or_verification");
  }
  if (isOnlineScope) { canBeConsideredNearby = false; canBeConsideredLocal = false; }

  return {
    source_identity_key: sourceIdentityKey,
    source_name: sourceName,
    source_scope: sourceScope || null,
    source_state: sourceState,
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
    safe_for_controlled_extraction: canBeConsideredLocal && insideRequestedRadius && !requiresRedeemableLocationVerification,
    safe_for_user_facing_results: false,
  };
}

// ─── Minimal assertion helpers ────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(label, actual, expected) {
  if (actual === expected) { passed++; process.stdout.write(`  \u2713  ${label}\n`); }
  else {
    failed++;
    process.stderr.write(`  \u2717  ${label}\n`);
    process.stderr.write(`       expected: ${JSON.stringify(expected)}   actual: ${JSON.stringify(actual)}\n`);
  }
}

function assertContains(label, array, item) {
  if (Array.isArray(array) && array.includes(item)) { passed++; process.stdout.write(`  \u2713  ${label}\n`); }
  else {
    failed++;
    process.stderr.write(`  \u2717  ${label}\n`);
    process.stderr.write(`       expected array to include: ${JSON.stringify(item)}   actual: ${JSON.stringify(array)}\n`);
  }
}

// ─── Registry loader ─────────────────────────────────────────────────────────

async function loadRegistryRows() {
  const supabaseConfig = resolveSupabaseConfig();

  // Attempt 1: live local Supabase REST API (read-only SELECT)
  if (supabaseConfig) {
    try {
      const { supabaseUrl, serviceRoleKey, source } = supabaseConfig;
    const fields = [
      "id", "source_name", "source_url", "source_domain",
      "brand_name", "store_name", "store_chain", "source_type", "source_scope",
      "country", "state", "city", "place_id", "store_id",
      "is_official_source", "is_active", "crawl_allowed",
      "requires_ocr", "requires_js", "trust_score", "metadata",
    ].join(",");
      const url = `${supabaseUrl}/rest/v1/deal_source_registry?select=${fields}&limit=500`;
    const resp = await fetch(url, {
      headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
    const rows = await resp.json();
      process.stdout.write(`[loader] Loaded ${rows.length} rows from local Supabase REST API (${source}).\n`);
    return rows;
    } catch (liveErr) {
      process.stderr.write(`[loader] Live API query failed (${liveErr.message}). Falling back to registry-dump.json.\n`);
    }
  } else {
    process.stderr.write("[loader] No Supabase credentials found in env or supabase status output. Falling back to registry-dump.json.\n");
  }

  // Attempt 2: local dump file
  try {
    const raw = readFileSync(REGISTRY_DUMP_PATH, "utf8");
    // The dump file starts with COUNT_HEADER / ROW_COUNT lines, then JSON array
    const jsonStart = raw.indexOf("[");
    if (jsonStart === -1) throw new Error("No JSON array found in dump file.");
    const rows = JSON.parse(raw.slice(jsonStart));
    process.stdout.write(`[loader] Loaded ${rows.length} rows from registry-dump.json.\n`);
    return rows;
  } catch (dumpErr) {
    throw new Error(
      "Cannot load registry rows.\n" +
      "  1) Start local Supabase and ensure credentials are available via SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY\n" +
      "     or via: supabase status --output json\n" +
      `  2) Dump file fallback failed: ${dumpErr.message}\n` +
      "  3) To create a local dump, run a read-only query and write scripts/registry-dump.json (gitignored).",
    );
  }
}

// ─── User location fixtures ───────────────────────────────────────────────────

const USER_LOCATIONS = [
  { label: "Pearl Harbor / Oahu  25 mi", locationName: "Pearl Harbor, HI", latitude: 21.3515, longitude: -157.9547, radiusMiles: 25 },
  { label: "Pearl Harbor / Oahu  50 mi", locationName: "Pearl Harbor, HI", latitude: 21.3515, longitude: -157.9547, radiusMiles: 50 },
  { label: "Kailua-Kona / Big Island 25 mi", locationName: "Kailua-Kona, HI", latitude: 19.6400, longitude: -155.9969, radiusMiles: 25 },
  { label: "Katy, TX               25 mi", locationName: "Katy, TX", latitude: 29.7858, longitude: -95.8244, radiusMiles: 25 },
];

// ─── Source classifiers ───────────────────────────────────────────────────────

function classifySource(row) {
  const nameL = normalizeText(row.source_name).toLowerCase();
  const domainL = normalizeText(row.source_domain).toLowerCase();
  const scope = normalizeText(row.source_scope).toLowerCase();
  if (nameL.includes("kta") || domainL.includes("ktasuperstores.com")) return "kta";
  if (domainL.includes("commissaries.com") || nameL.includes("deca") || nameL.includes("mycommissary") || nameL.includes("commissary")) return "commissary";
  if (scope === "national") return "national";
  if (scope === "state") return "state";
  return "other";
}

// ─── Main audit ───────────────────────────────────────────────────────────────

async function main() {
  process.stdout.write("\nShelfProof Deal Brain — Registry Locality Audit (Step 32)\n");
  process.stdout.write("=".repeat(60) + "\n");

  const rows = await loadRegistryRows();
  process.stdout.write(`\nTotal registry rows: ${rows.length}\n`);

  // ── Per-location × all-rows matrix table ────────────────────────────────────
  for (const loc of USER_LOCATIONS) {
    process.stdout.write(`\n${"─".repeat(60)}\n`);
    process.stdout.write(`Location: ${loc.label}\n`);
    process.stdout.write(`${"─".repeat(60)}\n`);
    process.stdout.write(
      `${"Source".padEnd(40)} ${"Scope".padEnd(14)} ${"Nearby".padEnd(7)} ${"InRadius".padEnd(9)} ${"ReqVerify".padEnd(10)} BlockReasons\n`,
    );
    process.stdout.write(`${"─".repeat(120)}\n`);

    let anyIncorrectlyNearby = false;

    for (const row of rows) {
      const r = evaluateDealBrainSourceLocalityEligibility(row, loc);
      const name = normalizeText(row.source_name).slice(0, 38).padEnd(40);
      const scope = (r.source_scope || "").padEnd(14);
      const nearby = String(r.can_be_considered_nearby).padEnd(7);
      const inRadius = String(r.inside_requested_radius).padEnd(9);
      const reqVerify = String(r.requires_redeemable_location_verification).padEnd(10);
      const blockStr = r.locality_block_reasons.join(", ") || "(none)";
      process.stdout.write(`${name} ${scope} ${nearby} ${inRadius} ${reqVerify} ${blockStr}\n`);

      if (r.can_be_considered_nearby && r.source_latitude === null) {
        anyIncorrectlyNearby = true;
        process.stderr.write(
          `  [SAFETY VIOLATION] "${normalizeText(row.source_name)}" marked nearby with no source coordinates!\n`,
        );
      }
    }

    if (!anyIncorrectlyNearby) {
      process.stdout.write(`\n  [OK] No source without coordinates was incorrectly marked nearby.\n`);
    }
  }

  // ── Structured assertions ────────────────────────────────────────────────────
  process.stdout.write(`\n${"=".repeat(60)}\nAssertion Suite\n${"=".repeat(60)}\n`);

  const ktaRows = rows.filter((r) => classifySource(r) === "kta");
  const commissaryRows = rows.filter((r) => classifySource(r) === "commissary");
  const nationalRows = rows.filter((r) => classifySource(r) === "national");
  const stateHiRows = rows.filter((r) => normalizeText(r.source_scope).toLowerCase() === "state" && normalizeText(r.state).toUpperCase() === "HI");

  process.stdout.write(`\nKTA rows found: ${ktaRows.length}\n`);
  process.stdout.write(`Commissary/DeCA rows found: ${commissaryRows.length}\n`);
  process.stdout.write(`National retailer rows found: ${nationalRows.length}\n`);
  process.stdout.write(`State-HI rows found: ${stateHiRows.length}\n\n`);

  // KTA assertions
  for (const row of ktaRows) {
    const label = normalizeText(row.source_name);

    process.stdout.write(`\n[ KTA: "${label}" ]\n`);

    const ph25 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[0]);
    assert(`${label} / Pearl Harbor 25mi — inside_requested_radius = false`, ph25.inside_requested_radius, false);
    assert(`${label} / Pearl Harbor 25mi — can_be_considered_nearby = false`, ph25.can_be_considered_nearby, false);
    assert(`${label} / Pearl Harbor 25mi — requires_redeemable_location_verification = true`, ph25.requires_redeemable_location_verification, true);
    assertContains(`${label} / Pearl Harbor 25mi — block reason includes kta_requires_redeemable_location_inside_radius`, ph25.locality_block_reasons, "kta_requires_redeemable_location_inside_radius");

    const ph50 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[1]);
    assert(`${label} / Pearl Harbor 50mi — inside_requested_radius = false`, ph50.inside_requested_radius, false);
    assert(`${label} / Pearl Harbor 50mi — can_be_considered_nearby = false`, ph50.can_be_considered_nearby, false);
    assert(`${label} / Pearl Harbor 50mi — requires_redeemable_location_verification = true`, ph50.requires_redeemable_location_verification, true);

    const kk25 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[2]);
    assert(`${label} / Kailua-Kona 25mi — can_be_considered_nearby = false`, kk25.can_be_considered_nearby, false);
    assert(`${label} / Kailua-Kona 25mi — requires_redeemable_location_verification = true`, kk25.requires_redeemable_location_verification, true);

    const tx25 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[3]);
    assert(`${label} / Katy TX 25mi — can_be_considered_nearby = false`, tx25.can_be_considered_nearby, false);
    assert(`${label} / Katy TX 25mi — can_be_considered_local = false`, tx25.can_be_considered_local, false);
    assertContains(`${label} / Katy TX 25mi — block reason includes source_state_mismatch_requested_state`, tx25.locality_block_reasons, "source_state_mismatch_requested_state");

    assert(`${label} / any location — safe_for_user_facing_results = false (Pearl Harbor)`, ph25.safe_for_user_facing_results, false);
  }

  // DeCA / commissary assertions
  for (const row of commissaryRows) {
    const label = normalizeText(row.source_name);
    process.stdout.write(`\n[ Commissary: "${label}" ]\n`);

    for (const loc of USER_LOCATIONS) {
      const r = evaluateDealBrainSourceLocalityEligibility(row, loc);
      assert(`${label} / ${loc.label} — can_be_considered_nearby = false`, r.can_be_considered_nearby, false);
      assert(`${label} / ${loc.label} — requires_redeemable_location_verification = true`, r.requires_redeemable_location_verification, true);
      assert(`${label} / ${loc.label} — requires_store_location_resolution = true`, r.requires_store_location_resolution, true);
      assert(`${label} / ${loc.label} — safe_for_user_facing_results = false`, r.safe_for_user_facing_results, false);
    }
  }

  // National retailer assertions
  for (const row of nationalRows) {
    const label = normalizeText(row.source_name);
    process.stdout.write(`\n[ National: "${label}" ]\n`);

    for (const loc of USER_LOCATIONS) {
      const r = evaluateDealBrainSourceLocalityEligibility(row, loc);
      // National rows have no coordinates — they must not be nearby
      assert(`${label} / ${loc.label} — can_be_considered_nearby = false`, r.can_be_considered_nearby, false);
      assert(`${label} / ${loc.label} — requires_redeemable_location_verification = true`, r.requires_redeemable_location_verification, true);
      assert(`${label} / ${loc.label} — safe_for_user_facing_results = false`, r.safe_for_user_facing_results, false);
    }
  }

  // State-HI rows: state match alone must not promote to nearby
  for (const row of stateHiRows) {
    const label = normalizeText(row.source_name);
    process.stdout.write(`\n[ State-HI: "${label}" ]\n`);

    // HI user location without in-radius coordinates must NOT pass
    const ph25 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[0]);
    if (ph25.inside_requested_radius && ph25.source_latitude !== null) {
      // Row has real coordinates that happen to be inside 25mi — that's valid, skip nearby check
      process.stdout.write(`  [INFO] Row has verified in-radius coordinates — inside_radius=true is acceptable.\n`);
    } else {
      assert(`${label} / Pearl Harbor 25mi — state-only match does NOT grant can_be_considered_nearby = false`, ph25.can_be_considered_nearby, false);
      assert(`${label} / Pearl Harbor 25mi — requires_redeemable_location_verification = true`, ph25.requires_redeemable_location_verification, true);
    }

    // TX user location must always block HI state rows
    const tx25 = evaluateDealBrainSourceLocalityEligibility(row, USER_LOCATIONS[3]);
    assert(`${label} / Katy TX 25mi — can_be_considered_nearby = false (state mismatch)`, tx25.can_be_considered_nearby, false);
    assertContains(`${label} / Katy TX 25mi — locality_block_reasons includes source_state_mismatch_requested_state`, tx25.locality_block_reasons, "source_state_mismatch_requested_state");
  }

  // Global safety check: no row with null source coordinates may be marked nearby
  process.stdout.write(`\n[ Global: no source without coordinates may be considered nearby ]\n`);
  let globalViolations = 0;
  for (const row of rows) {
    for (const loc of USER_LOCATIONS) {
      const r = evaluateDealBrainSourceLocalityEligibility(row, loc);
      if (r.can_be_considered_nearby && r.source_latitude === null) {
        globalViolations++;
        failed++;
        process.stderr.write(
          `  \u2717  GLOBAL SAFETY VIOLATION: "${normalizeText(row.source_name)}" is nearby with no source coordinates at ${loc.label}\n`,
        );
      }
    }
  }
  if (globalViolations === 0) {
    passed++;
    process.stdout.write(`  \u2713  No source without coordinates is marked nearby across all ${rows.length} rows × ${USER_LOCATIONS.length} locations.\n`);
  }

  // ── Summary ─────────────────────────────────────────────────────────────────
  const total = passed + failed;
  process.stdout.write(`\n${"─".repeat(60)}\n`);
  process.stdout.write(`Registry rows audited : ${rows.length}\n`);
  process.stdout.write(`User locations tested : ${USER_LOCATIONS.length}\n`);
  process.stdout.write(`Assertions            : ${passed}/${total} passed, ${failed} failed\n`);

  if (failed > 0) {
    process.stderr.write(`\nFAIL — ${failed} assertion(s) did not pass.\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`\nPASS — All ${passed} assertions passed. Registry is safe.\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`\nFATAL: ${err.message}\n`);
  process.exit(2);
});
