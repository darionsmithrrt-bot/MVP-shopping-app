import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const JSON_HEADERS = { ...CORS_HEADERS, "Content-Type": "application/json" };

const DEFAULT_RADIUS_MILES = 20;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const MIN_RADIUS_MILES = 1;
const MAX_RADIUS_MILES = 100;
const DEFAULT_CACHE_TTL_HOURS = 12;
const CACHE_TABLE = "deal_discovery_cache";
const DEAL_DISCOVERY_CACHE_VERSION = "radius_verified_v3";

const DEAL_SEARCH_PROVIDER = (Deno.env.get("DEAL_SEARCH_PROVIDER") || "serpapi").trim().toLowerCase();
const SERPAPI_API_KEY = (Deno.env.get("SERPAPI_API_KEY") || "").trim();
const GOOGLE_PLACES_API_KEY = (Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim();
const configuredCacheTtlHours = Number((Deno.env.get("DEAL_DISCOVERY_CACHE_TTL_HOURS") || "").trim());
const CACHE_TTL_HOURS = Number.isFinite(configuredCacheTtlHours) && configuredCacheTtlHours > 0
  ? configuredCacheTtlHours
  : DEFAULT_CACHE_TTL_HOURS;
const CACHE_TTL_MINUTES = Math.max(1, Math.floor(CACHE_TTL_HOURS * 60));

const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
const supabaseServiceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

const DEAL_KEYWORDS = [
  "deal",
  "deals",
  "coupon",
  "coupons",
  "discount",
  "discounts",
  "promo",
  "promotion",
  "promotions",
  "sale",
  "clearance",
  "markdown",
  "weekly ad",
  "flyer",
  "digital coupon",
  "save",
  "off",
  "bogo",
  "buy one",
  "special",
  "local offer",
  "community savings",
  "military discount",
  "student discount",
  "senior discount",
  "event discount",
];

type DiscoverLocalDealsRequest = {
  latitude?: unknown;
  longitude?: unknown;
  radiusMiles?: unknown;
  limit?: unknown;
  locationName?: unknown;
  searchTerm?: unknown;
  dealCategories?: unknown;
  forceRefresh?: unknown;
};

type DealRecord = {
  id: string;
  display_title: string;
  display_subtitle: string;
  product_name?: string;
  store_name: string;
  business_name?: string;
  deal_category?: string;
  deal_type?: string;
  sale_price?: number;
  regular_price?: number;
  discount_amount?: number;
  discount_percent?: number;
  sale_terms?: string;
  expires_at?: string;
  deal_url?: string;
  source_url?: string;
  source_name?: string;
  source_thumbnail_url?: string | null;
  source_image_url?: string | null;
  image_url?: string;
  thumbnail_url?: string;
  proof_photo_url?: string | null;
  local_relevance_type?: LocalRelevanceType;
  radius_verified?: boolean;
  distance_miles?: number | null;
  verified_latitude?: number | null;
  verified_longitude?: number | null;
  verified_place_name?: string | null;
  verified_address?: string | null;
  proximity_label?: string;
  radius_reject_reason?: string | null;
  deal_display_mode?: DealDisplayMode;
  price_confidence?: PriceConfidence;
  found_at: string;
  deal_feed_source: "app_identified";
  status: "needs_confirmation";
};

type LocalRelevanceType =
  | "local_physical_deal"
  | "local_store_deal"
  | "local_restaurant_deal"
  | "local_service_deal"
  | "local_event_deal"
  | "online_but_locally_usable"
  | "nonlocal_reject";

type DealDisplayMode = "priced_deal" | "view_offer" | "savings_varies";

type PriceConfidence = "high" | "medium" | "low" | "unknown";

type DealClassification = {
  localRelevanceType: LocalRelevanceType;
  reason: string;
  isClearlyNonLocal: boolean;
  isWeakGeneric: boolean;
  isNationallyUsableOnlineDeal: boolean;
};

type RequestedLocalityContext = {
  raw_location_name: string;
  requested_city: string;
  requested_state_name: string;
  requested_state_abbr: string;
  requested_country: string;
  latitude: number;
  longitude: number;
  radius_miles: number;
};

type LocalityClassification = {
  local_relevance_type: LocalRelevanceType;
  reject_reason?: "wrong_state" | "wrong_city" | "generic_directory" | "missing_source_url";
  reason: string;
  isNationallyUsableOnlineDeal: boolean;
  isDirectoryLike: boolean;
  requested_state_abbr: string;
  requested_city: string;
};

type DealQualitySummary = {
  total_candidates: number;
  returned_count: number;
  rejected_wrong_state_count: number;
  rejected_wrong_city_count: number;
  rejected_generic_count: number;
  rejected_out_of_radius_count: number;
  rejected_unverified_distance_count: number;
  returned_radius_verified_count: number;
  returned_online_usable_count: number;
  returned_by_local_relevance_type: Record<string, number>;
  requested_radius_miles: number;
  requested_state_abbr: string;
  requested_city: string;
};

type RadiusVerificationResult = {
  radius_verified: boolean;
  verified_latitude: number | null;
  verified_longitude: number | null;
  verified_place_name: string | null;
  verified_address: string | null;
  distance_miles: number | null;
  radius_reject_reason: string | null;
};

const STATE_NAME_TO_ABBREVIATION: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
};

const STATE_ABBREVIATION_TO_NAME: Record<string, string> = Object.entries(STATE_NAME_TO_ABBREVIATION).reduce(
  (accumulator, [name, abbreviation]) => {
    accumulator[abbreviation] = name;
    return accumulator;
  },
  {} as Record<string, string>,
);

const CITY_STATE_REJECT_MAP: Record<string, string> = {
  chesapeake: "VA",
  "virginia beach": "VA",
  lynnhaven: "VA",
  miami: "FL",
  orlando: "FL",
  tampa: "FL",
  jacksonville: "FL",
  york: "SC",
  columbia: "SC",
  charleston: "SC",
  dallas: "TX",
  houston: "TX",
  austin: "TX",
  "san antonio": "TX",
  "los angeles": "CA",
  "san diego": "CA",
  "las vegas": "NV",
  phoenix: "AZ",
  "new york": "NY",
  chicago: "IL",
  atlanta: "GA",
  seattle: "WA",
  denver: "CO",
};

const STATE_ABBREVIATION_PATTERN = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const CITY_STATE_ABBR_PATTERN = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?:\\s+[A-Z][A-Za-z.'-]+)*)\\s*,?\\s*(${STATE_ABBREVIATION_PATTERN})\\b`, "g");
const ADDRESS_STATE_ABBR_PATTERN = new RegExp(`\\b\\d{1,6}\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+){0,6},\\s*[A-Za-z.'-]+(?:\\s+[A-Za-z.'-]+){0,3},\\s*(${STATE_ABBREVIATION_PATTERN})\\b`, "g");
const GENERIC_DIRECTORY_TERMS = /\bdirectory\b|\blisting\b|\blocal listings\b|\bmap\b|\byellow pages\b|\bbusiness listing\b|\bhours\b|\breviews\b/i;
const BROAD_NATIONAL_DEAL_SITES = [
  "retailmenot.com",
  "coupons.com",
  "slickdeals.net",
  "thekrazycouponlady.com",
  "groupon.com",
  "offers.com",
  "dealnews.com",
  "rakuten.com",
  "honey.com",
];
const RUN_LOCALITY_GUARD_SELF_TESTS = (Deno.env.get("DISCOVER_LOCAL_DEALS_LOCALITY_GUARD_SELF_TEST") || "").trim().toLowerCase() === "true";

const NATIONAL_ONLINE_DEAL_TERMS = [
  /\bonline only\b/i,
  /\bonline deal\b/i,
  /\bweb only\b/i,
  /\bship(?:s|ping)? to\b/i,
  /\bnationwide\b/i,
  /\ball stores\b/i,
  /\ball locations\b/i,
  /\bchain[-\s]?wide\b/i,
  /\bstore[-\s]?wide\b/i,
  /\bfree shipping\b/i,
  /\bavailable online\b/i,
  /\bonline purchase\b/i,
];

const RESTAURANT_TERMS = /\brestaurant|dining|takeout|delivery|pizza|burger|cafe|coffee|bistro|eatery|deli|bakery|bar|grill\b/i;
const SERVICE_TERMS = /\bservice|repair|installation|cleaning|salon|spa|hvac|plumbing|auto service|tire|oil change|pet care|laundry\b/i;
const EVENT_TERMS = /\bevent|concert|festival|ticket|admission|show|museum|zoo|aquarium|theme park|class|workshop|tour\b/i;
const STORE_TERMS = /\bweekly ad|flyer|in-store|storewide|retail|grocery|supermarket|market|warehouse|outlet|coupon|sale|clearance|markdown|pickup|local coupon|near me|deal\b/i;
const LOCAL_PHYSICAL_RELEVANCE_TYPES = new Set<LocalRelevanceType>([
  "local_physical_deal",
  "local_store_deal",
  "local_restaurant_deal",
  "local_service_deal",
  "local_event_deal",
]);

const WRONG_LOCALITY_PATTERN = /\bchesapeake\b|\bvirginia\s+beach\b|\blynnhaven\b|\byork\s*,?\s*sc\b|\bmiami\s*,?\s*fl\b|\borlando\s*,?\s*fl\b|\bcolumbia\s*,?\s*sc\b|\bcharleston\s*,?\s*sc\b|\btampa\s*,?\s*fl\b|\bdallas\s*,?\s*tx\b|\bhouston\s*,?\s*tx\b|\baustin\s*,?\s*tx\b|\blos angeles\s*,?\s*ca\b|\bsan diego\s*,?\s*ca\b|\blas vegas\s*,?\s*nv\b|\bphoenix\s*,?\s*az\b/i;

function isLocalPhysicalRelevanceType(value: string): boolean {
  return LOCAL_PHYSICAL_RELEVANCE_TYPES.has(value as LocalRelevanceType);
}

function calculateDistanceMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number | null {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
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

function extractStateAbbrFromAddress(value: string): string {
  const normalized = normalizeText(value);
  if (!normalized) return "";

  for (const match of normalized.matchAll(CITY_STATE_ABBR_PATTERN)) {
    const stateToken = String(match[2] || "").toUpperCase();
    if (STATE_ABBREVIATION_TO_NAME[stateToken]) return stateToken;
  }

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    if (new RegExp(`\\b${escapeRegex(stateName)}\\b`, "i").test(normalized)) {
      return abbr;
    }
  }

  return "";
}

function containsWrongLocalityPattern(text: string, requestedStateAbbr: string): boolean {
  const lower = text.toLowerCase();
  if (!WRONG_LOCALITY_PATTERN.test(lower)) return false;

  if (!requestedStateAbbr) return true;
  const explicitMentions = extractMentionedStateTokens(lower);
  if (explicitMentions.some((token) => token !== requestedStateAbbr)) {
    return true;
  }

  for (const [city, mappedState] of Object.entries(CITY_STATE_REJECT_MAP)) {
    if (mappedState === requestedStateAbbr) continue;
    if (new RegExp(`\\b${escapeRegex(city)}\\b`, "i").test(lower)) {
      return true;
    }
  }

  return false;
}

function buildDealIdentityTokens(
  deal: {
    businessName: string;
    sourceName: string;
    title: string;
    sourceUrl: string;
  },
  requestedContext: RequestedLocalityContext,
): string[] {
  const stopWords = new Set([
    "deal",
    "deals",
    "coupon",
    "coupons",
    "weekly",
    "ad",
    "sale",
    "savings",
    "offer",
    "offers",
    "local",
    "near",
    "best",
    "top",
    "store",
    "market",
    "grocery",
    "restaurant",
    "service",
    "event",
  ]);

  for (const token of String(requestedContext.requested_city || "").toLowerCase().split(/\s+/)) {
    if (token) stopWords.add(token);
  }
  if (requestedContext.requested_state_abbr) {
    stopWords.add(requestedContext.requested_state_abbr.toLowerCase());
  }

  const sourceHost = normalizeText(deal.sourceUrl).toLowerCase();
  const hostPrimaryToken = sourceHost
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/)[0]
    .split(".")
    .filter(Boolean)[0] || "";

  const rawTokens = `${deal.businessName} ${deal.sourceName} ${deal.title} ${hostPrimaryToken}`
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .map((part) => part.trim())
    .filter((part) => part.length >= 4 && !stopWords.has(part));

  return Array.from(new Set(rawTokens)).slice(0, 12);
}

function isLikelyGenericDirectoryWithoutLocalBusinessSignal(text: string, sourceUrl: string): boolean {
  const combined = `${text} ${sourceUrl}`.toLowerCase();
  const isDirectoryLike = GENERIC_DIRECTORY_TERMS.test(combined);
  const hasLocalBusinessSignal = /\bstore\b|\bmarket\b|\boutlet\b|\bgrocery\b|\brestaurant\b|\bcafe\b|\bdeli\b|\bpharmacy\b|\bhardware\b|\bauto\b|\bshop\b/i.test(combined);
  return isDirectoryLike && !hasLocalBusinessSignal;
}

function getTextForClassification(values: Array<string | undefined>): string {
  return values.filter(Boolean).join(" ").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeCityToken(value: string): string {
  return normalizeText(value)
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStateNameOrAbbreviation(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;

  if (STATE_NAME_TO_ABBREVIATION[normalized]) {
    return STATE_NAME_TO_ABBREVIATION[normalized];
  }

  const upper = normalized.toUpperCase();
  if (STATE_ABBREVIATION_TO_NAME[upper]) {
    return upper;
  }

  return undefined;
}

function extractMentionedStates(value: string): string[] {
  const mentioned = new Set<string>();
  const lower = value.toLowerCase();

  for (const [stateName, abbreviation] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const escapedName = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escapedName}\\b`, "i").test(lower)) {
      mentioned.add(abbreviation);
    }
  }

  for (const match of value.matchAll(/\b([A-Z]{2})\b/g)) {
    const abbreviation = normalizeStateNameOrAbbreviation(match[1]);
    if (abbreviation) {
      mentioned.add(abbreviation);
    }
  }

  return Array.from(mentioned);
}

function extractMentionedCities(value: string): string[] {
  const mentioned = new Set<string>();
  const cityPatterns = [
    /(?:^|[\s,;()])(?:in|near|around|at)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)*)/g,
    /([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)*)\s*,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/g,
  ];

  for (const pattern of cityPatterns) {
    for (const match of value.matchAll(pattern)) {
      const city = normalizeText(match[1]).replace(/\s+/g, " ");
      if (city && city.length >= 2) {
        mentioned.add(city);
      }
    }
  }

  return Array.from(mentioned);
}

function buildRequestedLocalityContext(input: {
  locationName: string;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  radiusMiles: number | null | undefined;
}): RequestedLocalityContext {
  const raw_location_name = normalizeText(input.locationName);
  const lower = raw_location_name.toLowerCase();
  const locationParts = raw_location_name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const requested_city = normalizeCityToken(locationParts[0] || "");
  let requested_state_name = "";
  let requested_state_abbr = "";

  for (const part of locationParts) {
    const normalizedPart = part.toLowerCase();
    const directAbbr = normalizeStateNameOrAbbreviation(part);
    if (directAbbr) {
      requested_state_abbr = directAbbr;
      requested_state_name = STATE_ABBREVIATION_TO_NAME[directAbbr] || "";
      break;
    }

    for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
      if (new RegExp(`\\b${escapeRegex(stateName)}\\b`, "i").test(normalizedPart)) {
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
    requested_country: /\bunited states\b|\busa\b|\bus\b/i.test(lower) ? "united states" : "",
    latitude: Number.isFinite(input.latitude) ? Number(input.latitude) : 0,
    longitude: Number.isFinite(input.longitude) ? Number(input.longitude) : 0,
    radius_miles: Number.isFinite(input.radiusMiles) ? Number(input.radiusMiles) : DEFAULT_RADIUS_MILES,
  };
}

function extractCityStateMentions(text: string): Array<{ city: string; state: string }> {
  const mentions: Array<{ city: string; state: string }> = [];

  for (const match of text.matchAll(CITY_STATE_ABBR_PATTERN)) {
    mentions.push({ city: normalizeCityToken(match[1] || ""), state: String(match[2] || "").toUpperCase() });
  }

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const pattern = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?:\\s+[A-Z][A-Za-z.'-]+)*)\\s*,?\\s*${escapeRegex(stateName)}\\b`, "ig");
    for (const match of text.matchAll(pattern)) {
      mentions.push({ city: normalizeCityToken(match[1] || ""), state: abbr });
    }
  }

  return mentions;
}

function extractMentionedStateTokens(text: string): string[] {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const escaped = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) tokens.add(abbr);
  }

  for (const match of text.matchAll(CITY_STATE_ABBR_PATTERN)) {
    tokens.add(String(match[2] || "").toUpperCase());
  }

  for (const match of text.matchAll(ADDRESS_STATE_ABBR_PATTERN)) {
    tokens.add(String(match[1] || "").toUpperCase());
  }

  return Array.from(tokens);
}

function isNationallyUsableKeyword(text: string): boolean {
  return /\bnationwide\b|\bonline\b|\bonline only\b|\ball stores\b|\ball locations\b|\bshipping\b|\bships to\b|\bnational\b|\bvalid online\b/i.test(text);
}

function isGenericDirectoryPage(text: string, sourceUrl: string): boolean {
  const combined = `${text} ${sourceUrl}`.toLowerCase();
  const hasDirectoryTerms = GENERIC_DIRECTORY_TERMS.test(combined);
  const hasDealSpecificSignal = /\bweekly ad\b|\bpromo code\b|\bbuy one\b|\bbogo\b|\bclearance\b|\bexpires\b|\bvalid through\b/i.test(combined);
  return hasDirectoryTerms && !hasDealSpecificSignal;
}

function isBroadNationalDealSite(urlValue: string): boolean {
  try {
    const host = new URL(urlValue).hostname.replace(/^www\./i, "").toLowerCase();
    return BROAD_NATIONAL_DEAL_SITES.some((site) => host === site || host.endsWith(`.${site}`));
  } catch {
    return false;
  }
}

function isLocationSpecificFromUrl(urlValue: string): boolean {
  const lower = normalizeText(urlValue).toLowerCase();
  if (!lower) return false;
  return /\/(?:city|store|stores|location|locations|deals|coupons)\//i.test(lower) || /\b(miami|orlando|tampa|jacksonville|york|columbia|charleston|dallas|houston|austin|san-antonio|los-angeles|san-diego|las-vegas|phoenix|new-york|chicago|atlanta|seattle|denver)\b/i.test(lower);
}

function mentionsKnownBadCityState(text: string, requestedState: string): { city: string; state: string } | null {
  const lower = text.toLowerCase();
  for (const [city, state] of Object.entries(CITY_STATE_REJECT_MAP)) {
    if (state === requestedState) continue;
    const cityPattern = new RegExp(`\\b${escapeRegex(city)}\\b`, "i");
    const stateName = (STATE_ABBREVIATION_TO_NAME[state] || "").toLowerCase();
    const statePattern = new RegExp(`\\b${escapeRegex(state)}\\b|\\b${escapeRegex(stateName)}\\b`, "i");
    if (cityPattern.test(lower) && statePattern.test(lower)) {
      return { city: normalizeCityToken(city), state };
    }
  }
  return null;
}

function classifyDealLocalityStrict(deal: Record<string, unknown>, requestedLocality: RequestedLocalityContext): LocalityClassification {
  const title = normalizeText(deal.display_title || deal.title || deal.product_name || deal.productName);
  const subtitle = normalizeText(deal.display_subtitle || deal.subtitle || deal.sale_terms);
  const saleTerms = normalizeText(deal.sale_terms || deal.display_subtitle || deal.subtitle);
  const businessName = normalizeText(deal.business_name || deal.store_name);
  const storeName = normalizeText(deal.store_name || deal.business_name);
  const sourceName = normalizeText(deal.source_name || deal.business_name || deal.store_name);
  const sourceUrl = normalizeText(deal.source_url || deal.deal_url);
  const dealUrl = normalizeText(deal.deal_url || deal.source_url);
  const combinedText = getTextForClassification([title, subtitle, saleTerms, businessName, storeName, sourceName, sourceUrl, dealUrl]);
  const requestedState = requestedLocality.requested_state_abbr;
  const requestedCity = normalizeCityToken(requestedLocality.requested_city);
  const mentionedStates = extractMentionedStateTokens(combinedText);
  const cityStateMentions = extractCityStateMentions(combinedText);
  const knownBadCityState = mentionsKnownBadCityState(combinedText, requestedState);
  const isNational = isNationallyUsableKeyword(combinedText);
  const isDirectoryLike = isGenericDirectoryPage(combinedText, sourceUrl);
  const sourceIsBroadNational = isBroadNationalDealSite(sourceUrl);
  const locationSpecificByUrl = isLocationSpecificFromUrl(sourceUrl) || isLocationSpecificFromUrl(dealUrl);
  const hasExplicitLocationSignal = cityStateMentions.length > 0 || Boolean(knownBadCityState);

  if (!sourceUrl) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: "missing_source_url",
      reason: "missing_source_url",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (requestedState && mentionedStates.some((state) => state !== requestedState)) {
    if (!(isNational && !hasExplicitLocationSignal && !locationSpecificByUrl)) {
      return {
        local_relevance_type: "nonlocal_reject",
        reject_reason: "wrong_state",
        reason: "wrong_state",
        isNationallyUsableOnlineDeal: false,
        isDirectoryLike,
        requested_state_abbr: requestedState,
        requested_city: requestedCity,
      };
    }
  }

  if (requestedState) {
    const wrongCityWithWrongState = cityStateMentions.find((mention) => {
      if (mention.state === requestedState) return false;
      if (!requestedCity) return true;
      return mention.city !== requestedCity;
    });
    if (wrongCityWithWrongState && !(isNational && !locationSpecificByUrl)) {
      return {
        local_relevance_type: "nonlocal_reject",
        reject_reason: requestedCity && wrongCityWithWrongState.city !== requestedCity ? "wrong_city" : "wrong_state",
        reason: requestedCity && wrongCityWithWrongState.city !== requestedCity ? "wrong_city" : "wrong_state",
        isNationallyUsableOnlineDeal: false,
        isDirectoryLike,
        requested_state_abbr: requestedState,
        requested_city: requestedCity,
      };
    }
  }

  if (knownBadCityState && !(isNational && !locationSpecificByUrl)) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: requestedCity && knownBadCityState.city !== requestedCity ? "wrong_city" : "wrong_state",
      reason: requestedCity && knownBadCityState.city !== requestedCity ? "wrong_city" : "wrong_state",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (isDirectoryLike && !hasExplicitLocationSignal && !(sourceIsBroadNational && !locationSpecificByUrl)) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: "generic_directory",
      reason: "generic_directory",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (isNational && !hasExplicitLocationSignal && !locationSpecificByUrl) {
    return {
      local_relevance_type: "online_but_locally_usable",
      reason: "nationally_usable_online_offer",
      isNationallyUsableOnlineDeal: true,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  return {
    local_relevance_type: /restaurant|dining|takeout|delivery|pizza|burger|cafe|coffee|bistro|eatery|deli|bakery|bar|grill/i.test(combinedText)
      ? "local_restaurant_deal"
      : /service|repair|installation|cleaning|salon|spa|hvac|plumbing|auto service|tire|oil change|pet care|laundry/i.test(combinedText)
        ? "local_service_deal"
        : /event|concert|festival|ticket|admission|show|museum|zoo|aquarium|theme park|class|workshop|tour/i.test(combinedText)
          ? "local_event_deal"
          : /weekly ad|flyer|in-store|storewide|retail|grocery|supermarket|market|warehouse|outlet|coupon|sale|clearance|markdown|pickup|local coupon|near me|deal/i.test(combinedText)
            ? "local_store_deal"
            : "local_physical_deal",
    reason: "local_signal",
    isNationallyUsableOnlineDeal: false,
    isDirectoryLike,
    requested_state_abbr: requestedState,
    requested_city: requestedCity,
  };
}

function runLocalityGuardSelfTests(): void {
  const requestedLocality = buildRequestedLocalityContext({
    locationName: "Kailua-Kona, Hawaii, United States",
    latitude: 19.64,
    longitude: -155.9969,
    radiusMiles: 20,
  });
  const candidates = [
    "Miami, FL Deals, Coupons & Discounts",
    "Bargain City Grocery | York SC",
    "York, SC grocery deals",
    "Florida restaurant coupons",
    "Orlando weekly ad",
  ];

  const results = candidates.map((title) => {
    const classification = classifyDealLocalityStrict(
      {
        display_title: title,
        display_subtitle: title,
        sale_terms: title,
        business_name: "Synthetic",
        store_name: "Synthetic",
        source_name: "Synthetic",
        source_url: "https://example.com/deals",
        deal_url: "https://example.com/deals",
      },
      requestedLocality,
    );
    return {
      title,
      rejected: classification.local_relevance_type === "nonlocal_reject",
      reject_reason: classification.reject_reason || null,
    };
  });

  console.info("DISCOVER_LOCAL_DEALS_SELF_TEST", {
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
    all_rejected: results.every((row) => row.rejected),
    results,
  });
}

function classifyLocalRelevance(input: {
  locationName: string;
  title: string;
  snippet: string;
  sourceName: string;
  sourceUrl: string;
  dealUrl: string;
}): DealClassification {
  const combinedText = getTextForClassification([
    input.title,
    input.snippet,
    input.sourceName,
    input.sourceUrl,
    input.dealUrl,
  ]);
  const requestedLocality = buildRequestedLocalityContext({
    locationName: input.locationName,
    latitude: 0,
    longitude: 0,
    radiusMiles: DEFAULT_RADIUS_MILES,
  });
  const strictClassification = classifyDealLocalityStrict(
    {
      display_title: input.title,
      display_subtitle: input.snippet,
      business_name: input.sourceName,
      source_url: input.sourceUrl,
      deal_url: input.dealUrl,
      sale_terms: input.snippet,
      store_name: input.sourceName,
      source_name: input.sourceName,
    },
    requestedLocality,
  );

  return {
    localRelevanceType: strictClassification.local_relevance_type,
    reason: strictClassification.reason || (isNationallyUsableOnlineDeal(combinedText) ? "nationally_usable_online_offer" : "local_signal"),
    isClearlyNonLocal: strictClassification.local_relevance_type === "nonlocal_reject",
    isWeakGeneric: strictClassification.local_relevance_type === "nonlocal_reject" || strictClassification.isDirectoryLike,
    isNationallyUsableOnlineDeal: strictClassification.isNationallyUsableOnlineDeal,
  };
}

function isNationallyUsableOnlineDeal(value: string): boolean {
  return NATIONAL_ONLINE_DEAL_TERMS.some((pattern) => pattern.test(value));
}

async function verifyDealPlaceWithinRadius(
  deal: Record<string, unknown>,
  requestedContext: RequestedLocalityContext,
): Promise<RadiusVerificationResult> {
  const fallback: RadiusVerificationResult = {
    radius_verified: false,
    verified_latitude: null,
    verified_longitude: null,
    verified_place_name: null,
    verified_address: null,
    distance_miles: null,
    radius_reject_reason: "unverified_distance",
  };

  if (!GOOGLE_PLACES_API_KEY) {
    return { ...fallback, radius_reject_reason: "google_places_unconfigured" };
  }

  if (!Number.isFinite(requestedContext.latitude) || !Number.isFinite(requestedContext.longitude)) {
    return { ...fallback, radius_reject_reason: "missing_request_coordinates" };
  }

  const businessName = normalizeText(deal.business_name || deal.store_name || deal.source_name);
  const sourceName = normalizeText(deal.source_name || deal.store_name || deal.business_name);
  const title = normalizeText(deal.display_title || deal.title || deal.product_name || deal.productName);
  const subtitle = normalizeText(deal.display_subtitle || deal.subtitle || deal.sale_terms);
  const sourceUrl = normalizeText(deal.source_url || deal.deal_url);
  const combinedText = `${title} ${subtitle} ${businessName} ${sourceName} ${sourceUrl}`.trim();
  const requestedState = requestedContext.requested_state_abbr;
  const identityTokens = buildDealIdentityTokens(
    {
      businessName: businessName || "",
      sourceName: sourceName || "",
      title: title || "",
      sourceUrl: sourceUrl || "",
    },
    requestedContext,
  );

  if (!businessName && !sourceName && !title) {
    return { ...fallback, radius_reject_reason: "missing_business_identity" };
  }

  if (containsWrongLocalityPattern(combinedText, requestedState)) {
    return { ...fallback, radius_reject_reason: "wrong_city_or_state_pattern" };
  }

  if (isLikelyGenericDirectoryWithoutLocalBusinessSignal(combinedText, sourceUrl)) {
    return { ...fallback, radius_reject_reason: "generic_directory_unverified" };
  }

  const queryParts = [
    businessName || sourceName || title,
    requestedContext.requested_city,
    requestedContext.requested_state_abbr,
    "deal coupon weekly ad",
  ].filter(Boolean);
  const query = queryParts.join(" ").trim();

  if (!query) {
    return { ...fallback, radius_reject_reason: "empty_place_query" };
  }

  console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_START", {
    deal_id: String(deal.id || "").trim() || null,
    query_preview: truncate(query, 160),
    requested_city: requestedContext.requested_city,
    requested_state_abbr: requestedContext.requested_state_abbr,
    radius_miles: requestedContext.radius_miles,
  });

  try {
    const searchParams = new URLSearchParams({
      query,
      location: `${requestedContext.latitude},${requestedContext.longitude}`,
      region: "us",
      key: GOOGLE_PLACES_API_KEY,
    });

    if (requestedContext.radius_miles <= 31) {
      const radiusMeters = Math.floor(requestedContext.radius_miles * 1609.34);
      searchParams.set("radius", String(Math.max(1600, radiusMeters)));
    }

    const response = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?${searchParams.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "google_places_http_error",
        status: response.status,
      });
      return { ...fallback, radius_reject_reason: "google_places_http_error" };
    }

    const status = normalizeText((payload as Record<string, unknown>)?.status).toUpperCase();
    if (status && status !== "OK" && status !== "ZERO_RESULTS") {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "google_places_status_error",
        google_status: status,
      });
      return { ...fallback, radius_reject_reason: "google_places_status_error" };
    }

    const results = Array.isArray((payload as Record<string, unknown>)?.results)
      ? (payload as Record<string, unknown>).results as Array<Record<string, unknown>>
      : [];

    if (!results.length) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "no_place_match",
      });
      return { ...fallback, radius_reject_reason: "no_place_match" };
    }

    let bestInRadius: RadiusVerificationResult | null = null;
    let sawWrongState = false;
    let sawDistanceOutsideRadius = false;
    let sawPlaceNameMismatch = false;

    for (const result of results.slice(0, 6)) {
      const geometry = (result.geometry || {}) as Record<string, unknown>;
      const location = (geometry.location || {}) as Record<string, unknown>;
      const verifiedLatitude = toFiniteNumber(location.lat);
      const verifiedLongitude = toFiniteNumber(location.lng);
      const formattedAddress = normalizeText(result.formatted_address);
      const placeName = normalizeText(result.name || businessName || sourceName || title);

      const distanceMiles = calculateDistanceMiles(
        requestedContext.latitude,
        requestedContext.longitude,
        Number(verifiedLatitude),
        Number(verifiedLongitude),
      );

      const placeStateAbbr = extractStateAbbrFromAddress(formattedAddress);
      if (requestedState && placeStateAbbr && placeStateAbbr !== requestedState) {
        sawWrongState = true;
        continue;
      }

      if (!Number.isFinite(distanceMiles)) continue;

      if (identityTokens.length > 0) {
        const placeText = `${placeName} ${formattedAddress}`.toLowerCase();
        const overlap = identityTokens.filter((token) => placeText.includes(token));
        if (overlap.length === 0) {
          sawPlaceNameMismatch = true;
          continue;
        }
      }

      if (distanceMiles > requestedContext.radius_miles) {
        sawDistanceOutsideRadius = true;
        continue;
      }

      const candidate: RadiusVerificationResult = {
        radius_verified: true,
        verified_latitude: verifiedLatitude,
        verified_longitude: verifiedLongitude,
        verified_place_name: placeName || null,
        verified_address: formattedAddress || null,
        distance_miles: Number(distanceMiles.toFixed(2)),
        radius_reject_reason: null,
      };

      if (!bestInRadius || Number(candidate.distance_miles || Infinity) < Number(bestInRadius.distance_miles || Infinity)) {
        bestInRadius = candidate;
      }
    }

    if (bestInRadius) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_SUCCESS", {
        deal_id: String(deal.id || "").trim() || null,
        distance_miles: bestInRadius.distance_miles,
        verified_place_name: bestInRadius.verified_place_name,
      });
      return bestInRadius;
    }

    const rejectReason = sawWrongState
      ? "wrong_state"
      : sawDistanceOutsideRadius
        ? "out_of_radius"
        : sawPlaceNameMismatch
          ? "place_name_mismatch"
        : "unverified_distance";

    console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
      deal_id: String(deal.id || "").trim() || null,
      reason: rejectReason,
    });

    return { ...fallback, radius_reject_reason: rejectReason };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
      deal_id: String(deal.id || "").trim() || null,
      reason: "google_places_request_failed",
      message,
    });
    return { ...fallback, radius_reject_reason: "google_places_request_failed" };
  }
}

function cleanPriceFields(deal: DealRecord): {
  deal: DealRecord;
  wasCleaned: boolean;
} {
  let wasCleaned = false;
  const cleanedDeal: DealRecord = { ...deal };

  const salePrice = typeof cleanedDeal.sale_price === "number" && cleanedDeal.sale_price > 0 ? Number(cleanedDeal.sale_price.toFixed(2)) : undefined;
  if (salePrice !== cleanedDeal.sale_price) {
    wasCleaned = true;
  }
  if (salePrice === undefined) {
    delete cleanedDeal.sale_price;
  } else {
    cleanedDeal.sale_price = salePrice;
  }

  const regularPrice = typeof cleanedDeal.regular_price === "number" && cleanedDeal.regular_price > 0 ? Number(cleanedDeal.regular_price.toFixed(2)) : undefined;
  if (regularPrice !== cleanedDeal.regular_price) {
    wasCleaned = true;
  }
  if (regularPrice === undefined) {
    delete cleanedDeal.regular_price;
  } else {
    cleanedDeal.regular_price = regularPrice;
  }

  const discountAmount = typeof cleanedDeal.discount_amount === "number" && cleanedDeal.discount_amount > 0 ? Number(cleanedDeal.discount_amount.toFixed(2)) : undefined;
  if (discountAmount !== cleanedDeal.discount_amount) {
    wasCleaned = true;
  }
  if (discountAmount === undefined) {
    delete cleanedDeal.discount_amount;
  } else {
    cleanedDeal.discount_amount = discountAmount;
  }

  const discountPercent = typeof cleanedDeal.discount_percent === "number" && cleanedDeal.discount_percent > 0 ? Number(cleanedDeal.discount_percent.toFixed(2)) : undefined;
  if (discountPercent !== cleanedDeal.discount_percent) {
    wasCleaned = true;
  }
  if (discountPercent === undefined) {
    delete cleanedDeal.discount_percent;
  } else {
    cleanedDeal.discount_percent = discountPercent;
  }

  if (cleanedDeal.sale_price && cleanedDeal.regular_price) {
    cleanedDeal.price_confidence = "high";
  } else if (cleanedDeal.sale_price || cleanedDeal.regular_price) {
    cleanedDeal.price_confidence = "medium";
  } else if (cleanedDeal.discount_amount || cleanedDeal.discount_percent) {
    cleanedDeal.price_confidence = "low";
  } else {
    cleanedDeal.price_confidence = "unknown";
  }

  return { deal: cleanedDeal, wasCleaned };
}

function buildDealDisplayMode(deal: DealRecord): DealDisplayMode {
  if ((deal.sale_price && deal.sale_price > 0) || (deal.regular_price && deal.regular_price > 0)) {
    return "priced_deal";
  }

  const combinedText = getTextForClassification([
    deal.display_title,
    deal.display_subtitle,
    deal.sale_terms,
    deal.source_name,
    deal.store_name,
    deal.business_name,
  ]);

  if (hasDealLanguage(combinedText)) {
    return "savings_varies";
  }

  return "view_offer";
}

function stripRetailCreativeFields(deal: DealRecord): DealRecord {
  const sourceThumbnailUrl = normalizeSerpUrl(deal.source_thumbnail_url || deal.thumbnail_url);
  const sourceImageUrl = normalizeSerpUrl(deal.source_image_url || deal.image_url);

  return {
    ...deal,
    source_thumbnail_url: sourceThumbnailUrl || undefined,
    source_image_url: sourceImageUrl || undefined,
    proof_photo_url: null,
    image_url: null,
    thumbnail_url: null,
  };
}

async function finalizeDealRecords(
  deals: DealRecord[],
  input: {
    locationName: string;
    latitude: number;
    longitude: number;
    radiusMiles: number;
  },
  limit: number,
): Promise<{
  deals: DealRecord[];
  summary: DealQualitySummary;
}> {
  console.info("DISCOVER_LOCAL_DEALS_CLASSIFICATION_START", {
    input_location_name: input.locationName,
    input_latitude: input.latitude,
    input_longitude: input.longitude,
    input_radius_miles: input.radiusMiles,
    candidate_count: deals.length,
  });

  const requestedLocality = buildRequestedLocalityContext(input);
  console.info("DISCOVER_LOCAL_DEALS_LOCALITY_CONTEXT", requestedLocality);

  const finalizedDeals: DealRecord[] = [];
  const countsByType: Record<string, number> = {};
  let rejectedWrongStateCount = 0;
  let rejectedWrongCityCount = 0;
  let rejectedGenericDirectoryCount = 0;
  let rejectedOutOfRadiusCount = 0;
  let rejectedUnverifiedDistanceCount = 0;
  let returnedRadiusVerifiedCount = 0;
  let returnedOnlineUsableCount = 0;
  let priceCleanedCount = 0;

  for (const rawDeal of deals) {
    if (finalizedDeals.length >= limit) break;

    const sourceUrl = normalizeSerpUrl(rawDeal.source_url || rawDeal.deal_url);
    const dealUrl = normalizeSerpUrl(rawDeal.deal_url || rawDeal.source_url);
    const title = stripHtml(normalizeText(rawDeal.display_title || rawDeal.product_name || rawDeal.store_name));
    const subtitle = stripHtml(normalizeText(rawDeal.display_subtitle || rawDeal.sale_terms));
    const sourceName = stripHtml(normalizeText(rawDeal.source_name || rawDeal.business_name || rawDeal.store_name));
    const combinedText = `${title} ${subtitle} ${sourceName} ${sourceUrl} ${dealUrl}`.trim();

    if (!sourceUrl || !dealUrl) {
      rejectedGenericDirectoryCount += 1;
      console.info("DISCOVER_LOCAL_DEALS_REJECT_WEAK_GENERIC", {
        id: rawDeal.id,
        reason: "missing_source_url",
        title,
      });
      continue;
    }

    const classification = classifyLocalRelevance({
      locationName: input.locationName,
      title,
      snippet: subtitle,
      sourceName,
      sourceUrl,
      dealUrl,
    });

    if (classification.localRelevanceType === "nonlocal_reject") {
      if (classification.reason === "wrong_state") {
        rejectedWrongStateCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_WRONG_STATE_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      } else if (classification.reason === "wrong_city") {
        rejectedWrongCityCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_WRONG_CITY_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      } else {
        rejectedGenericDirectoryCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_GENERIC_DIRECTORY_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      }
      console.info("DISCOVER_LOCAL_DEALS_REJECT_NONLOCAL", {
        id: rawDeal.id,
        reason: classification.reason,
        title,
        source_url: sourceUrl,
      });
      continue;
    }

    console.info("DISCOVER_LOCAL_DEALS_LOCALITY_GUARD_PASSED", {
      id: rawDeal.id,
      title,
      source_url: sourceUrl,
      local_relevance_type: classification.localRelevanceType,
    });

    const cleanedPrices = cleanPriceFields({
      ...rawDeal,
      source_url: sourceUrl,
      deal_url: dealUrl,
      display_title: title || rawDeal.display_title,
      display_subtitle: subtitle || rawDeal.display_subtitle,
      source_name: sourceName || rawDeal.source_name,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: buildDealDisplayMode(rawDeal),
      price_confidence: rawDeal.price_confidence || "unknown",
      proof_photo_url: rawDeal.deal_feed_source === "app_identified" ? null : rawDeal.proof_photo_url || null,
    });

    const priceCleanedDeal = cleanedPrices.deal;
    const normalizedDeal = stripRetailCreativeFields({
      ...priceCleanedDeal,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: buildDealDisplayMode(priceCleanedDeal),
      proof_photo_url: rawDeal.deal_feed_source === "app_identified" ? null : priceCleanedDeal.proof_photo_url || null,
    });

    const isLocalPhysicalDeal = isLocalPhysicalRelevanceType(classification.localRelevanceType);
    const isOnlineLocallyUsable = classification.localRelevanceType === "online_but_locally_usable";

    let radiusVerification: RadiusVerificationResult = {
      radius_verified: false,
      verified_latitude: null,
      verified_longitude: null,
      verified_place_name: null,
      verified_address: null,
      distance_miles: null,
      radius_reject_reason: null,
    };

    let proximityLabel = "";

    if (isLocalPhysicalDeal) {
      radiusVerification = await verifyDealPlaceWithinRadius(
        {
          ...normalizedDeal,
          local_relevance_type: classification.localRelevanceType,
        },
        requestedLocality,
      );

      if (!radiusVerification.radius_verified) {
        const rejectReason = String(radiusVerification.radius_reject_reason || "unverified_distance");
        if (rejectReason === "wrong_state") {
          rejectedWrongStateCount += 1;
        } else if (rejectReason === "wrong_city") {
          rejectedWrongCityCount += 1;
        } else if (rejectReason === "out_of_radius") {
          rejectedOutOfRadiusCount += 1;
          console.info("DISCOVER_LOCAL_DEALS_REJECT_OUT_OF_RADIUS", {
            id: rawDeal.id,
            title,
            source_url: sourceUrl,
            radius_reject_reason: rejectReason,
          });
        } else {
          rejectedUnverifiedDistanceCount += 1;
          console.info("DISCOVER_LOCAL_DEALS_REJECT_UNVERIFIED_DISTANCE", {
            id: rawDeal.id,
            title,
            source_url: sourceUrl,
            radius_reject_reason: rejectReason,
          });
        }
        continue;
      }

      returnedRadiusVerifiedCount += 1;
      proximityLabel = `Within ${Number(radiusVerification.distance_miles || 0).toFixed(1)} mi`;
    } else if (isOnlineLocallyUsable) {
      if (containsWrongLocalityPattern(combinedText, requestedLocality.requested_state_abbr)) {
        rejectedWrongStateCount += 1;
        continue;
      }
      returnedOnlineUsableCount += 1;
      proximityLabel = "Online / usable locally";
    }

    if (cleanedPrices.wasCleaned) {
      priceCleanedCount += 1;
      console.info("DISCOVER_LOCAL_DEALS_PRICE_CLEANED", {
        id: normalizedDeal.id,
        title: normalizedDeal.display_title,
        source_url: normalizedDeal.source_url,
      });
    }

    finalizedDeals.push({
      ...normalizedDeal,
      local_relevance_type: classification.localRelevanceType,
      radius_verified: isLocalPhysicalDeal ? true : false,
      distance_miles: isLocalPhysicalDeal ? radiusVerification.distance_miles : null,
      verified_latitude: isLocalPhysicalDeal ? radiusVerification.verified_latitude : null,
      verified_longitude: isLocalPhysicalDeal ? radiusVerification.verified_longitude : null,
      verified_place_name: isLocalPhysicalDeal ? radiusVerification.verified_place_name : null,
      verified_address: isLocalPhysicalDeal ? radiusVerification.verified_address : null,
      proximity_label: proximityLabel || (isOnlineLocallyUsable ? "Online / usable locally" : ""),
      radius_reject_reason: null,
      deal_display_mode: buildDealDisplayMode(normalizedDeal),
      price_confidence: normalizedDeal.price_confidence || cleanedPrices.deal.price_confidence || "unknown",
      proof_photo_url: null,
      deal_feed_source: "app_identified",
      status: "needs_confirmation",
    });

    countsByType[classification.localRelevanceType] = (countsByType[classification.localRelevanceType] || 0) + 1;
    console.info("DISCOVER_LOCAL_DEALS_CLASSIFIED", {
      id: normalizedDeal.id,
      title: normalizedDeal.display_title,
      source_url: normalizedDeal.source_url,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: normalizedDeal.deal_display_mode,
      price_confidence: normalizedDeal.price_confidence,
    });

    if (classification.localRelevanceType === "online_but_locally_usable") {
      console.info("DISCOVER_LOCAL_DEALS_ONLINE_LOCALLY_USABLE", {
        id: normalizedDeal.id,
        title: normalizedDeal.display_title,
        source_url: normalizedDeal.source_url,
      });
    }
  }

  console.info("DISCOVER_LOCAL_DEALS_FINAL_QUALITY_COUNTS", {
    total_candidates: deals.length,
    returned_count: finalizedDeals.length,
    rejected_wrong_state_count: rejectedWrongStateCount,
    rejected_wrong_city_count: rejectedWrongCityCount,
    rejected_generic_count: rejectedGenericDirectoryCount,
    rejected_out_of_radius_count: rejectedOutOfRadiusCount,
    rejected_unverified_distance_count: rejectedUnverifiedDistanceCount,
    returned_radius_verified_count: returnedRadiusVerifiedCount,
    returned_online_usable_count: returnedOnlineUsableCount,
    price_cleaned_count: priceCleanedCount,
    returned_by_local_relevance_type: countsByType,
    requested_radius_miles: requestedLocality.radius_miles,
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
  });

  const summary: DealQualitySummary = {
    total_candidates: deals.length,
    returned_count: finalizedDeals.length,
    rejected_wrong_state_count: rejectedWrongStateCount,
    rejected_wrong_city_count: rejectedWrongCityCount,
    rejected_generic_count: rejectedGenericDirectoryCount,
    rejected_out_of_radius_count: rejectedOutOfRadiusCount,
    rejected_unverified_distance_count: rejectedUnverifiedDistanceCount,
    returned_radius_verified_count: returnedRadiusVerifiedCount,
    returned_online_usable_count: returnedOnlineUsableCount,
    returned_by_local_relevance_type: countsByType,
    requested_radius_miles: requestedLocality.radius_miles,
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
  };

  console.info("DISCOVER_LOCAL_DEALS_QUALITY_SUMMARY", summary);
  console.info("DISCOVER_LOCAL_DEALS_RADIUS_QUALITY_SUMMARY", summary);

  return {
    deals: dedupeDeals(finalizedDeals, limit),
    summary,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
}

function successResponse(payload: Record<string, unknown>): Response {
  return jsonResponse({ success: true, ...payload }, 200);
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.floor(parsed);
  if (rounded <= 0) return fallback;
  return Math.min(rounded, MAX_LIMIT);
}

function normalizeText(value: unknown): string {
  return String(value || "").trim();
}

function sanitizeDealCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => normalizeText(item).toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
}

function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return false;
}

function truncate(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash +=
      (hash << 1) +
      (hash << 4) +
      (hash << 7) +
      (hash << 8) +
      (hash << 24);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function stripHtml(input: string): string {
  return input.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function deriveBusinessNameFromUrl(urlValue: string): string {
  try {
    const url = new URL(urlValue);
    const host = url.hostname.replace(/^www\./i, "");
    const parts = host.split(".").filter(Boolean);
    if (parts.length === 0) return "Local Deal";
    return parts[0]
      .split(/[-_]/g)
      .filter(Boolean)
      .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
      .join(" ") || "Local Deal";
  } catch {
    return "Local Deal";
  }
}

function parsePriceCandidates(text: string): number[] {
  const matches = [...text.matchAll(/\$\s?([0-9]+(?:\.[0-9]{1,2})?)/g)];
  const values = matches
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value > 0);
  return Array.from(new Set(values)).slice(0, 3);
}

function parseDiscountPercent(text: string): number | undefined {
  const match = text.match(/(\d{1,2})\s?%\s?(off|discount|save)/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value >= 100) return undefined;
  return value;
}

function parseDiscountAmount(text: string): number | undefined {
  const match = text.match(/save\s+\$\s?([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function parseExpiry(text: string): string | undefined {
  const match = text.match(
    /(expires?|valid\s+through|ends?)\s*(on|by|:)?\s*([A-Za-z]{3,9}\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i,
  );
  if (!match) return undefined;
  const parsed = Date.parse(match[3]);
  if (!Number.isFinite(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function inferDealCategory(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/\bgrocery|supermarket|produce|meat|dairy|food\b/.test(lower)) return "grocery";
  if (/\brestaurant|dining|takeout|pizza|burger|cafe\b/.test(lower)) return "restaurant";
  if (/\bservice|cleaning|repair|auto service|salon|spa\b/.test(lower)) return "local_service";
  if (/\bactivity|museum|zoo|theme park|family|event\b/.test(lower)) return "family_activity";
  if (/\bclearance|markdown|closeout\b/.test(lower)) return "clearance";
  if (/\bweekly ad|flyer\b/.test(lower)) return "weekly_ad";
  if (/\bcoupon|promo code|digital coupon\b/.test(lower)) return "coupon";
  return "local_promotion";
}

function inferDealType(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes("bogo") || lower.includes("buy one")) return "bogo";
  if (/%\s*off/.test(lower)) return "percent_off";
  if (lower.includes("save $") || lower.includes("$ off")) return "dollars_off";
  if (lower.includes("coupon")) return "coupon";
  if (lower.includes("clearance") || lower.includes("markdown")) return "clearance";
  if (lower.includes("weekly ad") || lower.includes("flyer")) return "weekly_ad";
  return "promotion";
}

function hasDealLanguage(text: string): boolean {
  const lower = text.toLowerCase();
  return DEAL_KEYWORDS.some((keyword) => lower.includes(keyword));
}

function parseSaleAndRegularPrice(text: string): {
  salePrice?: number;
  regularPrice?: number;
  discountAmount?: number;
} {
  const values = parsePriceCandidates(text);
  if (values.length === 0) return {};

  const salePrice = values[0];
  const regularPrice = values.length > 1 && values[1] > salePrice ? values[1] : undefined;
  const discountAmount = regularPrice && regularPrice > salePrice
    ? Number((regularPrice - salePrice).toFixed(2))
    : undefined;

  return {
    salePrice,
    regularPrice,
    discountAmount,
  };
}

function normalizeSerpUrl(value: unknown): string | undefined {
  const urlValue = normalizeText(value);
  if (!urlValue) return undefined;
  if (!/^https?:\/\//i.test(urlValue)) return undefined;
  return urlValue;
}

function parseGoogleSearchDeals(
  payload: Record<string, unknown>,
  limit: number,
): DealRecord[] {
  const foundAt = new Date().toISOString();
  const organicResults = Array.isArray(payload.organic_results)
    ? payload.organic_results as Array<Record<string, unknown>>
    : [];
  const shoppingResults = Array.isArray(payload.shopping_results)
    ? payload.shopping_results as Array<Record<string, unknown>>
    : [];

  const combined = [...organicResults, ...shoppingResults];
  const deals: DealRecord[] = [];

  for (const row of combined) {
    if (deals.length >= limit) break;

    const title = stripHtml(normalizeText(row.title));
    const snippet = stripHtml(normalizeText(row.snippet || row.description));
    const sourceName = stripHtml(normalizeText(row.source || row.displayed_link || row.domain));
    const url = normalizeSerpUrl(row.link || row.product_link || row.url || row.serpapi_link);
    const thumbnailUrl = normalizeSerpUrl(row.thumbnail || row.thumbnail_url || row.image || row.rich_snippet?.top?.detected_extensions?.thumbnail);
    const imageUrl = normalizeSerpUrl(row.image || row.thumbnail || row.thumbnail_url);

    if (!title || !url) continue;

    const combinedText = `${title} ${snippet} ${sourceName}`.trim();
    const shoppingDiscountSignal = Boolean(normalizeText(row.old_price)) || parsePriceCandidates(combinedText).length >= 2;
    const isDeal = hasDealLanguage(combinedText) || shoppingDiscountSignal;
    if (!isDeal) continue;

    const { salePrice, regularPrice, discountAmount } = parseSaleAndRegularPrice(combinedText);
    const discountPercent = parseDiscountPercent(combinedText);
    const explicitDiscountAmount = parseDiscountAmount(combinedText);

    const businessName = sourceName || deriveBusinessNameFromUrl(url);
    const id = `app-deal-${hashString(`${url}|${title}`)}`;

    deals.push({
      id,
      display_title: truncate(title, 140),
      display_subtitle: truncate(snippet || `Deal found from ${businessName}`, 180),
      product_name: truncate(title, 120),
      store_name: truncate(businessName, 80),
      business_name: truncate(businessName, 80),
      deal_category: inferDealCategory(combinedText),
      deal_type: inferDealType(combinedText),
      sale_price: salePrice,
      regular_price: regularPrice,
      discount_amount: explicitDiscountAmount || discountAmount,
      discount_percent: discountPercent,
      sale_terms: snippet ? truncate(snippet, 220) : undefined,
      expires_at: parseExpiry(combinedText),
      deal_url: url,
      source_url: url,
      source_name: sourceName || deriveBusinessNameFromUrl(url),
      image_url: imageUrl,
      thumbnail_url: thumbnailUrl || imageUrl,
      found_at: foundAt,
      deal_feed_source: "app_identified",
      status: "needs_confirmation",
    });
  }

  return deals;
}

function parseGoogleShoppingDeals(
  payload: Record<string, unknown>,
  limit: number,
): DealRecord[] {
  const foundAt = new Date().toISOString();
  const shoppingResults = Array.isArray(payload.shopping_results)
    ? payload.shopping_results as Array<Record<string, unknown>>
    : [];

  const deals: DealRecord[] = [];
  for (const row of shoppingResults) {
    if (deals.length >= limit) break;

    const title = stripHtml(normalizeText(row.title));
    const sourceName = stripHtml(normalizeText(row.source || row.store_name || row.merchant_name));
    const snippet = stripHtml(normalizeText(row.snippet || row.extensions?.join(" ")));
    const url = normalizeSerpUrl(row.product_link || row.link || row.serpapi_link);
    const thumbnailUrl = normalizeSerpUrl(row.thumbnail || row.image);
    const imageUrl = normalizeSerpUrl(row.image || row.thumbnail);

    if (!title || !url) continue;

    const text = `${title} ${snippet} ${sourceName} ${normalizeText(row.price)} ${normalizeText(row.old_price)}`.trim();
    const priceSignals = parsePriceCandidates(text);
    const hasDiscountSignal = Boolean(normalizeText(row.old_price)) || priceSignals.length >= 2 || hasDealLanguage(text);
    if (!hasDiscountSignal) continue;

    const { salePrice, regularPrice, discountAmount } = parseSaleAndRegularPrice(text);
    const discountPercent = parseDiscountPercent(text);
    const businessName = sourceName || deriveBusinessNameFromUrl(url);
    const id = `app-deal-${hashString(`${url}|${title}|shopping`)}`;

    deals.push({
      id,
      display_title: truncate(title, 140),
      display_subtitle: truncate(snippet || `Shopping deal from ${businessName}`, 180),
      product_name: truncate(title, 120),
      store_name: truncate(businessName, 80),
      business_name: truncate(businessName, 80),
      deal_category: inferDealCategory(text),
      deal_type: inferDealType(text),
      sale_price: salePrice,
      regular_price: regularPrice,
      discount_amount: discountAmount,
      discount_percent: discountPercent,
      sale_terms: snippet ? truncate(snippet, 220) : undefined,
      expires_at: parseExpiry(text),
      deal_url: url,
      source_url: url,
      source_name: sourceName || deriveBusinessNameFromUrl(url),
      image_url: imageUrl,
      thumbnail_url: thumbnailUrl || imageUrl,
      found_at: foundAt,
      deal_feed_source: "app_identified",
      status: "needs_confirmation",
    });
  }

  return deals;
}

function dedupeDeals(deals: DealRecord[], limit: number): DealRecord[] {
  const seen = new Set<string>();
  const deduped: DealRecord[] = [];

  for (const deal of deals) {
    if (deduped.length >= limit) break;
    const key = `${deal.source_url || ""}|${deal.display_title}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(deal);
  }

  return deduped;
}

function buildBroadLocalDealQuery(input: {
  locationName: string;
  searchTerm: string;
  dealCategories: string[];
  latitude: number;
  longitude: number;
}): string {
  const { locationName, searchTerm, dealCategories, latitude, longitude } = input;
  const categoryHint = dealCategories.length > 0
    ? `${dealCategories.join(" ")} `
    : "grocery retail restaurant local service family activity event ";

  const locationHint = locationName
    ? `near ${locationName}`
    : `near ${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;

  if (searchTerm) {
    return `${searchTerm} deals coupons discounts promotions ${locationHint}`;
  }

  return `${categoryHint}deals coupons discounts clearance markdown weekly ad flyer digital coupons local promotions community savings ${locationHint}`;
}

function buildCacheKey(input: {
  latitude: number;
  longitude: number;
  radiusMiles: number;
  locationName: string;
  searchTerm: string;
  dealCategories: string[];
}): string {
  const fingerprint = JSON.stringify({
    version: DEAL_DISCOVERY_CACHE_VERSION,
    latitude: Number(input.latitude.toFixed(3)),
    longitude: Number(input.longitude.toFixed(3)),
    radiusMiles: Number(input.radiusMiles.toFixed(1)),
    locationName: input.locationName.toLowerCase(),
    searchTerm: input.searchTerm.toLowerCase(),
    dealCategories: input.dealCategories,
  });
  return `discover_local_deals:${DEAL_DISCOVERY_CACHE_VERSION}:${hashString(fingerprint)}`;
}

async function readDealsCache(cacheKey: string): Promise<DealRecord[] | null> {
  if (!supabase) return null;

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_START", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
  });

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from(CACHE_TABLE)
    .select("deals, expires_at")
    .eq("cache_key", cacheKey)
    .eq("provider", DEAL_SEARCH_PROVIDER)
    .gt("expires_at", nowIso)
    .maybeSingle();

  if (error) {
    console.error("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_ERROR", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      error: error.message,
    });
    return null;
  }

  if (!data) {
    console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_MISS", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      reason: "not_found_or_expired",
    });
    return null;
  }

  const rawDeals = data?.deals;
  if (!Array.isArray(rawDeals)) {
    console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_MISS", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      reason: "invalid_deals_payload",
    });
    return null;
  }

  const deals = rawDeals
    .filter((item) => item && typeof item === "object")
    .map((item) => item as DealRecord);

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_HIT", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
    expires_at: data.expires_at,
  });

  return deals;
}

async function writeDealsCache(
  cacheKey: string,
  input: {
    latitude: number;
    longitude: number;
    radiusMiles: number;
    locationName: string;
    searchTerm: string;
    dealCategories: string[];
    requestQuery: string;
    limit: number;
  },
  deals: DealRecord[],
): Promise<void> {
  if (!supabase) return;

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_START", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
  });

  const expiresAt = new Date(Date.now() + CACHE_TTL_MINUTES * 60 * 1000).toISOString();

  const { error } = await supabase
    .from(CACHE_TABLE)
    .upsert(
      {
        cache_key: cacheKey,
        provider: DEAL_SEARCH_PROVIDER,
        latitude: input.latitude,
        longitude: input.longitude,
        radius_miles: input.radiusMiles,
        location_label: input.locationName || null,
        deals,
        search_metadata: {
          request_query: input.requestQuery,
          search_term: input.searchTerm,
          deal_categories: input.dealCategories,
          limit: input.limit,
          cache_ttl_minutes: CACHE_TTL_MINUTES,
        },
        expires_at: expiresAt,
      },
      { onConflict: "cache_key" },
    );

  if (error) {
    console.error("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_ERROR", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      error: error.message,
    });
    return;
  }

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_SUCCESS", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
    expires_at: expiresAt,
  });
}

async function fetchSerpApi(engine: "google" | "google_shopping", params: {
  query: string;
  limit: number;
  locationName: string;
  latitude: number;
  longitude: number;
}): Promise<Record<string, unknown>> {
  const searchParams = new URLSearchParams({
    api_key: SERPAPI_API_KEY,
    engine,
    q: params.query,
    hl: "en",
    gl: "us",
    num: String(Math.min(Math.max(params.limit * 2, 20), 100)),
  });

  if (params.locationName) {
    searchParams.set("location", params.locationName);
  }

  searchParams.set("ll", `@${params.latitude.toFixed(6)},${params.longitude.toFixed(6)},12z`);

  const response = await fetch(`https://serpapi.com/search.json?${searchParams.toString()}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.error) {
    throw new Error(payload?.error || `SerpAPI ${engine} request failed with status ${response.status}`);
  }

  return payload as Record<string, unknown>;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  const startTimeMs = Date.now();
  console.info("DISCOVER_LOCAL_DEALS_START", {
    method: req.method,
  });

  try {
    if (req.method !== "POST") {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Use POST with latitude, longitude, and radiusMiles.",
          deals: [],
        },
        405,
      );
    }

    let body: DiscoverLocalDealsRequest = {};
    try {
      body = (await req.json()) as DiscoverLocalDealsRequest;
    } catch {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Request body must be valid JSON.",
          deals: [],
        },
        400,
      );
    }

    const latitude = toFiniteNumber(body.latitude);
    const longitude = toFiniteNumber(body.longitude);
    const radiusMilesRaw = toFiniteNumber(body.radiusMiles);
    const radiusMiles = radiusMilesRaw ?? DEFAULT_RADIUS_MILES;
    const limit = parsePositiveInt(body.limit, DEFAULT_LIMIT);
    const locationName = normalizeText(body.locationName);
    const searchTerm = normalizeText(body.searchTerm);
    const dealCategories = sanitizeDealCategories(body.dealCategories);
    const forceRefresh = toBoolean(body.forceRefresh);
    const requestedLocality = buildRequestedLocalityContext({
      locationName,
      latitude,
      longitude,
      radiusMiles,
    });

    const hasValidLatitude = latitude !== null && latitude >= -90 && latitude <= 90;
    const hasValidLongitude = longitude !== null && longitude >= -180 && longitude <= 180;
    const hasValidRadius = Number.isFinite(radiusMiles) && radiusMiles >= MIN_RADIUS_MILES && radiusMiles <= MAX_RADIUS_MILES;

    if (!hasValidLatitude || !hasValidLongitude || !hasValidRadius) {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message:
            "Invalid input. latitude must be -90..90, longitude must be -180..180, and radiusMiles must be 1..100.",
          deals: [],
        },
        400,
      );
    }

    console.info("DISCOVER_LOCAL_DEALS_INPUT_VALID", {
      latitude,
      longitude,
      radiusMiles,
      limit,
      has_location_name: Boolean(locationName),
      has_search_term: Boolean(searchTerm),
      deal_categories_count: dealCategories.length,
      force_refresh: forceRefresh,
    });

    if (DEAL_SEARCH_PROVIDER !== "serpapi") {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Unsupported provider. Set DEAL_SEARCH_PROVIDER=serpapi.",
          deals: [],
        },
        500,
      );
    }

    if (!SERPAPI_API_KEY) {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Server missing SERPAPI_API_KEY.",
          deals: [],
        },
        500,
      );
    }

    console.info("DISCOVER_LOCAL_DEALS_PROVIDER_SELECTED", {
      provider: DEAL_SEARCH_PROVIDER,
      cache_enabled: Boolean(supabase),
    });
    console.info("DISCOVER_LOCAL_DEALS_CACHE_VERSION", {
      cache_version: DEAL_DISCOVERY_CACHE_VERSION,
    });
    console.info("DISCOVER_LOCAL_DEALS_LOCALITY_CONTEXT", requestedLocality);

    if (RUN_LOCALITY_GUARD_SELF_TESTS) {
      runLocalityGuardSelfTests();
    }

    const query = buildBroadLocalDealQuery({
      locationName,
      searchTerm,
      dealCategories,
      latitude,
      longitude,
    });

    const cacheKey = buildCacheKey({
      latitude,
      longitude,
      radiusMiles,
      locationName,
      searchTerm,
      dealCategories,
    });

    console.info("DISCOVER_LOCAL_DEALS_CACHE_CHECK", {
      cache_key: cacheKey,
      force_refresh: forceRefresh,
    });

    if (!forceRefresh) {
      const cachedDeals = await readDealsCache(cacheKey);
      if (cachedDeals && cachedDeals.length > 0) {
        const finalCachedResult = await finalizeDealRecords(
          cachedDeals,
          {
            locationName,
            latitude,
            longitude,
            radiusMiles,
          },
          limit,
        );
        console.info("DISCOVER_LOCAL_DEALS_CACHE_HIT", {
          cache_key: cacheKey,
          deal_count: finalCachedResult.deals.length,
        });
        return jsonResponse(
          {
            success: true,
            source: "discover-local-deals",
            latitude,
            longitude,
            radiusMiles,
            deals: finalCachedResult.deals.slice(0, limit),
            quality_summary: finalCachedResult.summary,
            provider: "serpapi",
            cached: true,
          },
          200,
        );
      }
    }

    console.info("DISCOVER_LOCAL_DEALS_CACHE_MISS", {
      cache_key: cacheKey,
      reason: forceRefresh ? "force_refresh" : "no_cached_results",
    });

    console.info("DISCOVER_LOCAL_DEALS_SERPAPI_GOOGLE_START", {
      query,
      limit,
      has_location_name: Boolean(locationName),
    });

    let googleDeals: DealRecord[] = [];
    let weakGoogleResult = true;
    let googleProviderError: string | null = null;
    let shoppingProviderError: string | null = null;

    try {
      const googlePayload = await fetchSerpApi("google", {
        query,
        limit,
        locationName,
        latitude,
        longitude,
      });

      googleDeals = parseGoogleSearchDeals(googlePayload, limit);
      console.info("DISCOVER_LOCAL_DEALS_SERPAPI_SUCCESS", {
        engine: "google",
        raw_result_count: Array.isArray(googlePayload?.organic_results)
          ? googlePayload.organic_results.length
          : 0,
        parsed_deal_count: googleDeals.length,
      });

      weakGoogleResult = googleDeals.length < Math.max(2, Math.ceil(limit / 4));
    } catch (error) {
      googleProviderError = error instanceof Error ? error.message : String(error);
      console.warn("DISCOVER_LOCAL_DEALS_SERPAPI_NON_BLOCKING_ERROR", {
        engine: "google",
        message: googleProviderError,
      });
    }

    if (weakGoogleResult) {
      console.info("DISCOVER_LOCAL_DEALS_SERPAPI_GOOGLE_SHOPPING_START", {
        query,
        limit,
      });

      try {
        const shoppingPayload = await fetchSerpApi("google_shopping", {
          query,
          limit,
          locationName,
          latitude,
          longitude,
        });

        const shoppingDeals = parseGoogleShoppingDeals(shoppingPayload, limit);

        console.info("DISCOVER_LOCAL_DEALS_SERPAPI_SUCCESS", {
          engine: "google_shopping",
          raw_result_count: Array.isArray(shoppingPayload?.shopping_results)
            ? shoppingPayload.shopping_results.length
            : 0,
          parsed_deal_count: shoppingDeals.length,
        });

        googleDeals = dedupeDeals([...googleDeals, ...shoppingDeals], limit);
      } catch (error) {
        shoppingProviderError = error instanceof Error ? error.message : String(error);
        console.warn("DISCOVER_LOCAL_DEALS_SERPAPI_NON_BLOCKING_ERROR", {
          engine: "google_shopping",
          message: shoppingProviderError,
        });
      }
    }

    const finalDealResult = await finalizeDealRecords(
      googleDeals,
      {
        locationName,
        latitude,
        longitude,
        radiusMiles,
      },
      limit,
    );
    console.info("DISCOVER_LOCAL_DEALS_PARSED", {
      deal_count: finalDealResult.deals.length,
      query,
      used_shopping_fallback: weakGoogleResult,
    });

    if (finalDealResult.deals.length === 0 && googleProviderError && shoppingProviderError) {
      console.warn("DISCOVER_LOCAL_DEALS_PROVIDER_DEGRADED_EMPTY", {
        google_error: googleProviderError,
        shopping_error: shoppingProviderError,
      });

      return successResponse({
        source: "discover-local-deals",
        latitude,
        longitude,
        radiusMiles,
        deals: [],
        provider: "serpapi",
        cached: false,
        degraded: true,
        message: "Deal provider temporarily unavailable.",
      });
    }

    if (finalDealResult.deals.length === 0) {
      console.info("DISCOVER_LOCAL_DEALS_EMPTY", {
        query,
        radiusMiles,
        latitude,
        longitude,
      });
    }

    await writeDealsCache(
      cacheKey,
      {
        latitude,
        longitude,
        radiusMiles,
        locationName,
        searchTerm,
        dealCategories,
        requestQuery: query,
        limit,
      },
      finalDealResult.deals,
    );

    return jsonResponse(
      {
        success: true,
        source: "discover-local-deals",
        latitude,
        longitude,
        radiusMiles,
        deals: finalDealResult.deals,
        quality_summary: finalDealResult.summary,
        provider: "serpapi",
        cached: false,
      },
      200,
    );
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("DISCOVER_LOCAL_DEALS_ERROR", {
      message: errorMessage,
      latency_ms: Date.now() - startTimeMs,
    });

    return successResponse({
      source: "discover-local-deals",
      message: "Unable to discover local deals right now.",
      deals: [],
      provider: DEAL_SEARCH_PROVIDER,
      cached: false,
      degraded: true,
      error_message: errorMessage,
    });
  }
});
