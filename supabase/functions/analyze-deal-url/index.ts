import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const JSON_HEADERS = { ...CORS_HEADERS, "Content-Type": "application/json" };

const MAX_FETCH_BYTES = 1_200_000;
const FETCH_TIMEOUT_MS = 7000;
const MAX_REDIRECTS = 3;

const GOOGLE_PLACES_API_KEY = String(Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim();

type RequestBody = {
  url?: unknown;
  viewerLatitude?: unknown;
  viewerLongitude?: unknown;
  viewerRadiusMiles?: unknown;
  viewerLocationName?: unknown;
};

type LocalRelevanceType =
  | "local_store_deal"
  | "local_restaurant_deal"
  | "local_service_deal"
  | "local_event_deal"
  | "online_but_locally_usable"
  | "nonlocal_reject";

type DealVisibilityType =
  | "local_radius_only"
  | "online_but_locally_usable"
  | "national_online"
  | "needs_location_review";

type AnalyzeResult = {
  success: boolean;
  source_url: string;
  extracted_title: string;
  extracted_business_name: string;
  extracted_store_name: string;
  suggested_business_name: string;
  suggested_location_query: string;
  store_extraction_confidence: "low" | "medium" | "high";
  extracted_terms: string;
  sale_price: number | null;
  regular_price: number | null;
  discount_amount: number | null;
  discount_percent: number | null;
  expires_at: string | null;
  source_name: string;
  source_thumbnail_url: string | null;
  source_image_url: string | null;
  detected_location_text: string;
  detected_city: string;
  detected_state_abbr: string;
  detected_state_name: string;
  local_relevance_type: LocalRelevanceType;
  deal_visibility_type: DealVisibilityType;
  radius_verified: boolean;
  distance_miles: number | null;
  verified_latitude: number | null;
  verified_longitude: number | null;
  verified_place_name: string | null;
  verified_address: string | null;
  proximity_label?: string;
  confidence: number;
  warnings: string[];
};

const STATE_NAME_TO_ABBR: Record<string, string> = {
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

const STATE_ABBR_TO_NAME = Object.entries(STATE_NAME_TO_ABBR).reduce((acc, [name, abbr]) => {
  acc[abbr] = name;
  return acc;
}, {} as Record<string, string>);

const SAFE_TEXT_CONTENT_TYPES = ["text/html", "text/plain", "application/xhtml+xml", "text/markdown"];

const CITY_STATE_REGEX = /\b([A-Za-z][A-Za-z\s'.-]{1,50}),\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/g;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function toFiniteOrNull(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeText(value: unknown): string {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function getTitleFromHtml(html: string): string {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return normalizeText(titleMatch?.[1] || "");
}

function getMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regexes = [
    new RegExp(`<meta[^>]+property=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]+name=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${escaped}["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${escaped}["'][^>]*>`, "i"),
  ];

  for (const regex of regexes) {
    const match = html.match(regex);
    if (match?.[1]) return normalizeText(match[1]);
  }

  return "";
}

function getFirstImageMetaUrl(html: string): string | null {
  const candidates = [
    getMetaContent(html, "og:image"),
    getMetaContent(html, "twitter:image"),
  ]
    .map((value) => normalizeText(value))
    .filter(Boolean);

  return candidates[0] || null;
}

function parseJsonLdBlocks(html: string): any[] {
  const blocks: any[] = [];
  const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null = null;

  while ((match = regex.exec(html)) !== null) {
    const content = String(match[1] || "").trim();
    if (!content) continue;

    try {
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        blocks.push(...parsed);
      } else {
        blocks.push(parsed);
      }
    } catch {
      continue;
    }
  }

  return blocks;
}

function isLikelyPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split(".").map((item) => Number(item));
  if (parts.length !== 4 || parts.some((item) => !Number.isInteger(item) || item < 0 || item > 255)) return false;

  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;

  return false;
}

function isLikelyPrivateIpv6(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("fe80")) return true;
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (!normalized) return true;
  if (normalized === "localhost") return true;
  if (normalized.endsWith(".local") || normalized.endsWith(".internal") || normalized.endsWith(".lan")) return true;
  if (isLikelyPrivateIpv4(normalized) || isLikelyPrivateIpv6(normalized)) return true;
  return false;
}

async function hostnameResolvesToPrivateIp(hostname: string): Promise<boolean> {
  const checked: string[] = [];

  for (const recordType of ["A", "AAAA"] as const) {
    try {
      const values = await Deno.resolveDns(hostname, recordType);
      checked.push(...values);
    } catch {
      // DNS resolve failures are ignored here; fetch may still succeed using system DNS.
    }
  }

  return checked.some((value) => {
    const normalized = String(value || "").trim();
    if (!normalized) return false;
    if (isLikelyPrivateIpv4(normalized)) return true;
    if (isLikelyPrivateIpv6(normalized)) return true;
    return false;
  });
}

async function assertSafeUrl(url: URL) {
  if (!/^https?:$/i.test(url.protocol)) {
    throw new Error("URL must use http or https.");
  }

  if (isBlockedHostname(url.hostname)) {
    throw new Error("URL host is not allowed.");
  }

  if (await hostnameResolvesToPrivateIp(url.hostname)) {
    throw new Error("URL resolved to a private/internal network.");
  }
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    total += value.byteLength;
    if (total > maxBytes) {
      throw new Error("Response is too large to analyze safely.");
    }

    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(merged);
}

async function fetchPageSafely(initialUrl: URL) {
  let current = new URL(initialUrl.toString());

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    await assertSafeUrl(current);

    const response = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": "ShelfProofBot/1.0 (+https://shelfproof.app)",
        Accept: "text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirect response missing target location.");
      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Source fetch failed with status ${response.status}.`);
    }

    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const isSafeType = SAFE_TEXT_CONTENT_TYPES.some((allowed) => contentType.includes(allowed));
    if (!isSafeType) {
      throw new Error("Only text/html or safe text responses can be analyzed.");
    }

    const text = await readLimitedText(response, MAX_FETCH_BYTES);

    return {
      finalUrl: current.toString(),
      text,
      contentType,
    };
  }

  throw new Error("Too many redirects while fetching URL.");
}

function getDomainName(url: URL): string {
  const parts = url.hostname.split(".").filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return parts[0] || "";
}

function toTitleCase(value: string): string {
  return String(value || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ")
    .trim();
}

function parsePrice(value: string): number | null {
  const normalized = String(value || "").replace(/[,$]/g, "").trim();
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100) / 100;
}

function extractPricing(text: string) {
  const normalized = String(text || "");

  const saleMatch =
    normalized.match(/(?:sale|now|only|deal(?:\s+price)?)\s*[:\-]?\s*\$\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalized.match(/\$\s*(\d+(?:\.\d{1,2})?)\s*(?:now|today)/i);

  const regularMatch =
    normalized.match(/(?:regular|was|list|orig(?:inal)?)\s*[:\-]?\s*\$\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalized.match(/was\s*\$\s*(\d+(?:\.\d{1,2})?)/i);

  const discountAmountMatch =
    normalized.match(/save\s*\$\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalized.match(/\$\s*(\d+(?:\.\d{1,2})?)\s*off/i);

  const discountPercentMatch = normalized.match(/(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:off|discount)/i);

  const salePrice = parsePrice(saleMatch?.[1] || "");
  const regularPrice = parsePrice(regularMatch?.[1] || "");
  let discountAmount = parsePrice(discountAmountMatch?.[1] || "");
  let discountPercent = parsePrice(discountPercentMatch?.[1] || "");

  if (!discountAmount && salePrice && regularPrice && regularPrice > salePrice) {
    discountAmount = Math.round((regularPrice - salePrice) * 100) / 100;
  }

  if (!discountPercent && salePrice && regularPrice && regularPrice > salePrice) {
    discountPercent = Math.round(((regularPrice - salePrice) / regularPrice) * 10000) / 100;
  }

  return {
    sale_price: salePrice,
    regular_price: regularPrice,
    discount_amount: discountAmount,
    discount_percent: discountPercent,
  };
}

function extractExpiration(text: string): string | null {
  const normalized = String(text || "");
  const expiryMatch =
    normalized.match(/(?:expires?|ends?|valid\s+through|until)\s*[:\-]?\s*([A-Za-z]{3,10}\s+\d{1,2},?\s+\d{4})/i) ||
    normalized.match(/(?:expires?|ends?|valid\s+through|until)\s*[:\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i);

  if (!expiryMatch?.[1]) return null;
  const parsed = Date.parse(expiryMatch[1]);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function detectLocation(text: string) {
  const matches = [...String(text || "").matchAll(CITY_STATE_REGEX)];
  const city = normalizeText(matches[0]?.[1] || "");
  const stateAbbr = normalizeText(matches[0]?.[2] || "").toUpperCase();
  const stateName = stateAbbr ? toTitleCase(STATE_ABBR_TO_NAME[stateAbbr] || "") : "";

  if (city && stateAbbr) {
    return {
      detected_location_text: `${city}, ${stateAbbr}`,
      detected_city: city,
      detected_state_abbr: stateAbbr,
      detected_state_name: stateName,
    };
  }

  const raw = String(text || "");
  const lower = raw.toLowerCase();
  const uppercaseTokens = new Set(
    raw
      .split(/[^A-Za-z]+/)
      .map((token) => token.trim())
      .filter((token) => /^[A-Z]{2}$/.test(token))
  );

  for (const [name, abbr] of Object.entries(STATE_NAME_TO_ABBR)) {
    const stateRegex = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\\]\\]/g, "\\\\$&")}\\b`, "i");
    if (stateRegex.test(lower) || uppercaseTokens.has(abbr)) {
      return {
        detected_location_text: abbr,
        detected_city: "",
        detected_state_abbr: abbr,
        detected_state_name: toTitleCase(name),
      };
    }
  }

  return {
    detected_location_text: "",
    detected_city: "",
    detected_state_abbr: "",
    detected_state_name: "",
  };
}

function detectViewerState(viewerLocationName: string): string {
  const normalized = String(viewerLocationName || "").toLowerCase();
  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBR)) {
    if (normalized.includes(stateName) || new RegExp(`\\b${abbr}\\b`, "i").test(normalized)) {
      return abbr;
    }
  }
  return "";
}

function inferLocalRelevanceType(text: string): LocalRelevanceType {
  const lower = String(text || "").toLowerCase();
  if (/\b(event|festival|fair|concert|show)\b/.test(lower)) return "local_event_deal";
  if (/\b(service|repair|cleaning|appointment|spa|salon)\b/.test(lower)) return "local_service_deal";
  if (/\b(restaurant|grill|cafe|diner|pizza|burger|taco|sushi)\b/.test(lower)) return "local_restaurant_deal";
  return "local_store_deal";
}

function hasNationalOnlineSignals(text: string): boolean {
  return /\bonline\b|\bnationwide\b|\ball locations\b|\ball stores\b|\bships?\b|\bshipping\b|\bavailable nationwide\b/i.test(
    String(text || "")
  );
}

function getJsonLdBusinessName(jsonLdBlocks: any[]): string {
  for (const item of jsonLdBlocks) {
    const ownName = normalizeText(item?.name);
    if (ownName) return ownName;

    const providerName = normalizeText(item?.provider?.name);
    if (providerName) return providerName;

    const sellerName = normalizeText(item?.seller?.name);
    if (sellerName) return sellerName;

    const brandName = normalizeText(item?.brand?.name || item?.brand);
    if (brandName) return brandName;
  }

  return "";
}

function extractStoreOrBusinessName(
  htmlText: string,
  jsonLdBlocks: any[],
  domainName: string
): { name: string; confidence: "low" | "medium" | "high" } {
  // Priority 1: JSON-LD LocalBusiness / Organization / Store / Restaurant schema
  const jsonLdName = getJsonLdBusinessName(jsonLdBlocks);
  if (jsonLdName && jsonLdName.length >= 3 && jsonLdName.length <= 120) {
    console.info("ANALYZE_DEAL_URL_STORE_EXTRACTED", {
      extraction_method: "json_ld",
      store_name: jsonLdName,
    });
    return { name: jsonLdName, confidence: "high" };
  }

  // Priority 2: Open Graph site_name
  const ogSiteName = normalizeText(getMetaContent(htmlText, "og:site_name"));
  if (ogSiteName && ogSiteName.length >= 3 && ogSiteName.length <= 120) {
    console.info("ANALYZE_DEAL_URL_STORE_EXTRACTED", {
      extraction_method: "og_site_name",
      store_name: ogSiteName,
    });
    return { name: ogSiteName, confidence: "high" };
  }

  // Priority 3: Page title (first part before | or -)
  const pageTitle = getTitleFromHtml(htmlText);
  if (pageTitle) {
    const titlePrefix = pageTitle.split(/\s*[\|—-]\s*/)[0].trim();
    if (titlePrefix && titlePrefix.length >= 3 && titlePrefix.length <= 120) {
      console.info("ANALYZE_DEAL_URL_STORE_EXTRACTED", {
        extraction_method: "page_title",
        store_name: titlePrefix,
      });
      return { name: titlePrefix, confidence: "medium" };
    }
  }

  // Priority 4: Meta description (first meaningful phrase)
  const metaDesc = normalizeText(getMetaContent(htmlText, "description"));
  if (metaDesc && metaDesc.length >= 10 && metaDesc.length <= 150) {
    const firstSentence = metaDesc.split(/[.!?]/)[0].trim();
    const words = firstSentence.split(/\s+/).slice(0, 4).join(" ");
    if (words.length >= 3 && words.length <= 60) {
      console.info("ANALYZE_DEAL_URL_STORE_EXTRACTION_UNCERTAIN", {
        extraction_method: "meta_description",
        store_name: words,
      });
      return { name: words, confidence: "low" };
    }
  }

  // Priority 5: Visible text near deal terms
  const visibleText = stripHtmlTags(htmlText).slice(0, 8000);
  const dealTermsRegex = /\b(deal|discount|offer|sale|save|price|coupon|promotion|today|limited|special|exclusive)\b/gi;
  const matches = visibleText.matchAll(dealTermsRegex);
  let nearestPhrase = "";

  for (const match of matches) {
    const start = Math.max(0, match.index - 100);
    const end = Math.min(visibleText.length, (match.index || 0) + 100);
    const context = visibleText.slice(start, end);

    // Extract first capitalized phrase from context
    const phraseMatch = context.match(/([A-Z][a-zA-Z\s&'-]{2,40}?)[\s.,:]/);
    if (phraseMatch && phraseMatch[1].length >= 3 && phraseMatch[1].length <= 80) {
      nearestPhrase = phraseMatch[1].trim();
      break;
    }
  }

  if (nearestPhrase) {
    console.info("ANALYZE_DEAL_URL_STORE_EXTRACTION_UNCERTAIN", {
      extraction_method: "visible_text",
      store_name: nearestPhrase,
    });
    return { name: nearestPhrase, confidence: "low" };
  }

  // Priority 6: Domain name (source name)
  const sourceName = toTitleCase(domainName.replace(/[-_]+/g, " ")) || "Source";
  if (sourceName && sourceName.length >= 3) {
    console.info("ANALYZE_DEAL_URL_STORE_EXTRACTION_UNCERTAIN", {
      extraction_method: "domain_name",
      store_name: sourceName,
    });
    return { name: sourceName, confidence: "low" };
  }

  return { name: "Store or Business", confidence: "low" };
}


function getLocalityQueryLabel(businessName: string, location: { detected_city: string; detected_state_abbr: string }) {
  const parts = [businessName, location.detected_city, location.detected_state_abbr].filter(Boolean);
  return parts.join(" ").trim();
}

function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

async function verifyPlaceDistance(
  localityQuery: string,
  viewerLatitude: number,
  viewerLongitude: number,
): Promise<{
  verified_latitude: number | null;
  verified_longitude: number | null;
  verified_place_name: string | null;
  verified_address: string | null;
  distance_miles: number | null;
}> {
  if (!GOOGLE_PLACES_API_KEY || !localityQuery) {
    return {
      verified_latitude: null,
      verified_longitude: null,
      verified_place_name: null,
      verified_address: null,
      distance_miles: null,
    };
  }

  const params = new URLSearchParams({
    query: localityQuery,
    key: GOOGLE_PLACES_API_KEY,
  });

  const response = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?${params.toString()}`, {
    method: "GET",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      verified_latitude: null,
      verified_longitude: null,
      verified_place_name: null,
      verified_address: null,
      distance_miles: null,
    };
  }

  const data = await response.json().catch(() => ({}));
  const first = Array.isArray(data?.results) ? data.results[0] : null;

  const placeLatitude = toFiniteOrNull(first?.geometry?.location?.lat);
  const placeLongitude = toFiniteOrNull(first?.geometry?.location?.lng);

  if (!Number.isFinite(placeLatitude) || !Number.isFinite(placeLongitude)) {
    return {
      verified_latitude: null,
      verified_longitude: null,
      verified_place_name: null,
      verified_address: null,
      distance_miles: null,
    };
  }

  return {
    verified_latitude: placeLatitude,
    verified_longitude: placeLongitude,
    verified_place_name: normalizeText(first?.name) || null,
    verified_address: normalizeText(first?.formatted_address) || null,
    distance_miles: haversineMiles(viewerLatitude, viewerLongitude, placeLatitude, placeLongitude),
  };
}

serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (request.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = (await request.json().catch(() => ({}))) as RequestBody;

    const rawUrl = normalizeText(body?.url);
    const viewerLatitude = toFiniteOrNull(body?.viewerLatitude);
    const viewerLongitude = toFiniteOrNull(body?.viewerLongitude);
    const viewerRadiusMiles = toFiniteOrNull(body?.viewerRadiusMiles) ?? 20;
    const viewerLocationName = normalizeText(body?.viewerLocationName);

    console.info("ANALYZE_DEAL_URL_START", {
      has_url: Boolean(rawUrl),
      has_viewer_coordinates: Number.isFinite(viewerLatitude) && Number.isFinite(viewerLongitude),
      viewer_radius_miles: viewerRadiusMiles,
      viewer_location_name: viewerLocationName || null,
    });

    if (!rawUrl) {
      return jsonResponse({ success: false, error: "URL is required." }, 400);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return jsonResponse({ success: false, error: "URL is invalid." }, 400);
    }

    if (!/^https?:$/i.test(parsedUrl.protocol)) {
      return jsonResponse({ success: false, error: "URL must use http or https." }, 400);
    }

    await assertSafeUrl(parsedUrl);

    const { finalUrl, text: htmlText } = await fetchPageSafely(parsedUrl);

    console.info("ANALYZE_DEAL_URL_FETCH_SUCCESS", {
      source_url: finalUrl,
      html_length: htmlText.length,
    });

    const normalizedHtml = String(htmlText || "");
    const visibleText = stripHtmlTags(normalizedHtml).slice(0, 35000);
    const jsonLdBlocks = parseJsonLdBlocks(normalizedHtml);

    const title =
      getMetaContent(normalizedHtml, "og:title") ||
      getMetaContent(normalizedHtml, "twitter:title") ||
      getTitleFromHtml(normalizedHtml);

    const description =
      getMetaContent(normalizedHtml, "description") ||
      getMetaContent(normalizedHtml, "og:description") ||
      getMetaContent(normalizedHtml, "twitter:description");

    const sourceName = toTitleCase(getDomainName(new URL(finalUrl)).replace(/[-_]+/g, " ")) || "Source";
    const businessFromJsonLd = getJsonLdBusinessName(jsonLdBlocks);
    const businessName = businessFromJsonLd || sourceName;

    // Enhanced store extraction with confidence levels
    const { name: extractedStoreName, confidence: storeExtractionConfidence } = extractStoreOrBusinessName(
      normalizedHtml,
      jsonLdBlocks,
      getDomainName(new URL(finalUrl))
    );
    const suggestedBusinessName = normalizeText(extractedStoreName) || normalizeText(businessName) || sourceName;

    const combinedText = [title, description, visibleText, finalUrl].filter(Boolean).join(" ");
    const pricing = extractPricing(combinedText);
    const expiresAt = extractExpiration(combinedText);
    const location = detectLocation(combinedText);
    const viewerStateAbbr = detectViewerState(viewerLocationName);
    const hasNationalSignals = hasNationalOnlineSignals(combinedText);
    const suggestedLocationQuery =
      getLocalityQueryLabel(suggestedBusinessName, location) ||
      (viewerLocationName ? `${suggestedBusinessName} near ${viewerLocationName}` : suggestedBusinessName);

    console.info("ANALYZE_DEAL_URL_EXTRACTION_SUCCESS", {
      source_url: finalUrl,
      extracted_title: title || null,
      extracted_business_name: businessName || null,
      has_national_signals: hasNationalSignals,
      detected_location_text: location.detected_location_text || null,
    });

    if (location.detected_location_text) {
      console.info("ANALYZE_DEAL_URL_LOCATION_DETECTED", {
        source_url: finalUrl,
        detected_city: location.detected_city || null,
        detected_state_abbr: location.detected_state_abbr || null,
      });
    }

    let localRelevanceType: LocalRelevanceType = inferLocalRelevanceType(combinedText);
    let dealVisibilityType: DealVisibilityType = "local_radius_only";
    let radiusVerified = false;
    let proximityLabel = "";

    const warnings: string[] = [];

    let verified_latitude: number | null = null;
    let verified_longitude: number | null = null;
    let verified_place_name: string | null = null;
    let verified_address: string | null = null;
    let distance_miles: number | null = null;

    if (hasNationalSignals) {
      localRelevanceType = "online_but_locally_usable";
      dealVisibilityType = /\bnationwide\b|\ball locations\b|\ball stores\b|\bships?\b/i.test(combinedText)
        ? "national_online"
        : "online_but_locally_usable";
      proximityLabel = "Online / usable locally";
    } else {
      const canComputeDistance = Number.isFinite(viewerLatitude) && Number.isFinite(viewerLongitude);
      const localityQuery = getLocalityQueryLabel(businessName, location);

      if (canComputeDistance && localityQuery) {
        const placeResult = await verifyPlaceDistance(localityQuery, viewerLatitude as number, viewerLongitude as number);
        verified_latitude = placeResult.verified_latitude;
        verified_longitude = placeResult.verified_longitude;
        verified_place_name = placeResult.verified_place_name;
        verified_address = placeResult.verified_address;
        distance_miles = placeResult.distance_miles;
      }

      const hasDetectedOtherState = Boolean(
        location.detected_state_abbr &&
        viewerStateAbbr &&
        location.detected_state_abbr !== viewerStateAbbr,
      );

      if (Number.isFinite(distance_miles)) {
        if ((distance_miles as number) <= viewerRadiusMiles) {
          radiusVerified = true;
          proximityLabel = `Within ${(distance_miles as number).toFixed(1)} mi`;
          console.info("ANALYZE_DEAL_URL_RADIUS_VERIFIED", {
            source_url: finalUrl,
            distance_miles,
            viewer_radius_miles: viewerRadiusMiles,
          });
        } else {
          dealVisibilityType = "needs_location_review";
          warnings.push("Deal appears outside your selected area.");
          console.info("ANALYZE_DEAL_URL_OUTSIDE_RADIUS", {
            source_url: finalUrl,
            distance_miles,
            viewer_radius_miles: viewerRadiusMiles,
          });
        }
      } else if (location.detected_location_text || hasDetectedOtherState) {
        dealVisibilityType = "needs_location_review";
        warnings.push("Deal location could not be verified for your selected area.");
        console.info("ANALYZE_DEAL_URL_NEEDS_LOCATION_REVIEW", {
          source_url: finalUrl,
          reason: "missing_geocoded_location",
        });
      }

      if (hasDetectedOtherState && dealVisibilityType !== "needs_location_review") {
        dealVisibilityType = "needs_location_review";
        warnings.push("Deal appears outside your selected area.");
        console.info("ANALYZE_DEAL_URL_OUTSIDE_RADIUS", {
          source_url: finalUrl,
          reason: "state_mismatch",
          detected_state_abbr: location.detected_state_abbr,
          viewer_state_abbr: viewerStateAbbr,
        });
      }

      if (dealVisibilityType === "needs_location_review") {
        console.info("ANALYZE_DEAL_URL_NEEDS_LOCATION_REVIEW", {
          source_url: finalUrl,
          warning_count: warnings.length,
        });
      }
    }

    const responsePayload: AnalyzeResult = {
      success: true,
      source_url: finalUrl,
      extracted_title: normalizeText(title),
      extracted_business_name: normalizeText(businessName),
      extracted_store_name: normalizeText(extractedStoreName),
      suggested_business_name: suggestedBusinessName,
      suggested_location_query: normalizeText(suggestedLocationQuery),
      store_extraction_confidence: storeExtractionConfidence,
      extracted_terms: normalizeText(description || visibleText.slice(0, 320)),
      sale_price: pricing.sale_price,
      regular_price: pricing.regular_price,
      discount_amount: pricing.discount_amount,
      discount_percent: pricing.discount_percent,
      expires_at: expiresAt,
      source_name: sourceName,
      source_thumbnail_url: getFirstImageMetaUrl(normalizedHtml),
      source_image_url: getFirstImageMetaUrl(normalizedHtml),
      detected_location_text: location.detected_location_text,
      detected_city: location.detected_city,
      detected_state_abbr: location.detected_state_abbr,
      detected_state_name: location.detected_state_name,
      local_relevance_type: localRelevanceType,
      deal_visibility_type: dealVisibilityType,
      radius_verified: radiusVerified,
      distance_miles,
      verified_latitude,
      verified_longitude,
      verified_place_name,
      verified_address,
      proximity_label: proximityLabel || undefined,
      confidence: Math.max(0.35, Math.min(0.95, (normalizeText(title) ? 0.25 : 0.1) + (normalizeText(businessName) ? 0.2 : 0.05) + (location.detected_location_text ? 0.2 : 0.05) + (pricing.sale_price || pricing.discount_percent || pricing.discount_amount ? 0.2 : 0.05) + (radiusVerified ? 0.1 : 0))),
      warnings,
    };

    return jsonResponse(responsePayload, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse({ success: false, error: message }, 400);
  }
});
