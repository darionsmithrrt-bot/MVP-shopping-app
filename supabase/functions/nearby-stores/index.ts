import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const JSON_HEADERS = { ...CORS_HEADERS, "Content-Type": "application/json" };

// Secret names checked in priority order — never logged beyond their names.
const SECRET_NAMES = ["GOOGLE_MAPS_API_KEY", "GOOGLE_PLACES_API_KEY", "GOOGLE_API_KEY"];

// Store-relevant place types for Places API (New) nearby search.
const INCLUDED_TYPES = [
  "supermarket",
  "grocery_store",
  "department_store",
  "shopping_mall",
  "convenience_store",
  "pharmacy",
  "hardware_store",
  "clothing_store",
  "electronics_store",
  "home_goods_store",
];

const TEXT_SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.primaryType";

const STATE_ABBREVIATIONS = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
  "DC",
]);

const STATE_NAMES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
  "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
  "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana",
  "maine", "maryland", "massachusetts", "michigan", "minnesota",
  "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york",
  "north carolina", "north dakota", "ohio", "oklahoma", "oregon",
  "pennsylvania", "rhode island", "south carolina", "south dakota",
  "tennessee", "texas", "utah", "vermont", "virginia", "washington",
  "west virginia", "wisconsin", "wyoming", "district of columbia",
  "ontario", "quebec", "british columbia", "alberta", "nova scotia",
  "new brunswick", "manitoba", "saskatchewan",
];

/** Coerce a value to a finite number, or return null. Accepts numeric strings. */
function toFiniteOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function hasValidCoordinates(latitude: number | null, longitude: number | null): boolean {
  return (
    latitude !== null &&
    longitude !== null &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

function queryHasLocationClue(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (trimmed.includes(",")) return true;
  if (/\b\d{5}(?:-\d{4})?\b/.test(trimmed)) return true;
  if (/\b(?:in|near)\s+[a-z0-9]/i.test(trimmed)) return true;
  if (/\b\d+\s+[a-z0-9]/i.test(trimmed)) return true;

  const tokens = trimmed.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  if (tokens.some((token) => STATE_ABBREVIATIONS.has(token))) {
    return true;
  }

  return STATE_NAMES.some((name) => lower.includes(name));
}

function mapPlaceToStore(place: any, source: "google_places_text" | "google_places_nearby") {
  return {
    id: place.id ?? null,
    google_place_id: place.id ?? null,
    name: place.displayName?.text ?? "Unknown Store",
    address: place.formattedAddress ?? null,
    latitude: place.location?.latitude ?? null,
    longitude: place.location?.longitude ?? null,
    primary_type: place.primaryType ?? null,
    types: Array.isArray(place.types) ? place.types : [],
    source,
  };
}

serve(async (req: Request) => {
  // ── CORS preflight ──────────────────────────────────────────────────────────
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  console.info("NEARBY_STORES_REQUEST_RECEIVED", { method: req.method });

  // Typed debug bag — every early-return path leaves a fully-populated object.
  const debug: {
    ok: boolean;
    mode: "text_search" | "nearby_search";
    query: string | null;
    usedLocationBias: boolean;
    inputLatitude: number | null;
    inputLongitude: number | null;
    googleHttpStatus: number | null;
    rawPlaceCount: number;
    mappedStoreCount: number;
    sampleStore: object | null;
    error: string | null;
  } = {
    ok: false,
    mode: "nearby_search",
    query: null,
    usedLocationBias: false,
    inputLatitude: null,
    inputLongitude: null,
    googleHttpStatus: null,
    rawPlaceCount: 0,
    mappedStoreCount: 0,
    sampleStore: null,
    error: null,
  };

  try {
    // ── Parse request body ────────────────────────────────────────────────────
    // Accept: { latitude, longitude } | { lat, lng } |
    //         { coords: { latitude, longitude } } | { location: { latitude, longitude } }
    let inputLatitude: number | null = null;
    let inputLongitude: number | null = null;
    let query = "";

    if (req.method === "POST") {
      try {
        const body = await req.json();
        query = typeof body?.query === "string" ? body.query.trim() : "";

        // Priority: top-level latitude/longitude → lat/lng → coords → location
        if (body.latitude !== undefined || body.longitude !== undefined) {
          inputLatitude = toFiniteOrNull(body.latitude);
          inputLongitude = toFiniteOrNull(body.longitude);
        } else if (body.lat !== undefined || body.lng !== undefined) {
          inputLatitude = toFiniteOrNull(body.lat);
          inputLongitude = toFiniteOrNull(body.lng);
        } else if (body.coords && typeof body.coords === "object") {
          inputLatitude = toFiniteOrNull(body.coords.latitude);
          inputLongitude = toFiniteOrNull(body.coords.longitude);
        } else if (body.location && typeof body.location === "object") {
          inputLatitude = toFiniteOrNull(body.location.latitude);
          inputLongitude = toFiniteOrNull(body.location.longitude);
        }
      } catch (_) {
        console.info("NEARBY_STORES: failed to parse request body as JSON");
      }
    }

    debug.inputLatitude = inputLatitude;
    debug.inputLongitude = inputLongitude;
    debug.query = query || null;
    debug.mode = query ? "text_search" : "nearby_search";

    const validCoords = hasValidCoordinates(inputLatitude, inputLongitude);

    console.info("NEARBY_STORES: parsed coordinates", {
      latitude: inputLatitude,
      longitude: inputLongitude,
      validNumbers: validCoords,
      mode: debug.mode,
      hasQuery: Boolean(query),
    });

    // ── Reject missing / invalid coordinates for nearby mode only ────────────
    if (!query && !validCoords) {
      debug.error = "invalid_coordinates";
      console.info("NEARBY_STORES: aborting — invalid coordinates, not calling Google");
      return new Response(
        JSON.stringify({ stores: [], debug }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    // ── Resolve Google API key ────────────────────────────────────────────────
    console.info("NEARBY_STORES: checking secret names", SECRET_NAMES);
    let apiKey: string | undefined;
    for (const name of SECRET_NAMES) {
      const val = Deno.env.get(name);
      if (val) {
        apiKey = val;
        console.info(`NEARBY_STORES: found key under secret name "${name}"`);
        break;
      }
      console.info(`NEARBY_STORES: secret "${name}" not found`);
    }

    if (!apiKey) {
      debug.error = "missing_google_api_key";
      return new Response(
        JSON.stringify({ stores: [], debug }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    // ── Build Places API (New) request ────────────────────────────────────────
    const isTextSearch = Boolean(query);
    const endpoint = isTextSearch
      ? "https://places.googleapis.com/v1/places:searchText"
      : "https://places.googleapis.com/v1/places:searchNearby";

    const shouldUseLocationBias = isTextSearch && validCoords && !queryHasLocationClue(query);
    debug.usedLocationBias = shouldUseLocationBias;

    const requestBody = isTextSearch
      ? {
          textQuery: query,
          languageCode: "en",
          ...(shouldUseLocationBias
            ? {
                locationBias: {
                  circle: {
                    center: { latitude: inputLatitude, longitude: inputLongitude },
                    radius: 25000,
                  },
                },
              }
            : {}),
        }
      : {
          includedTypes: INCLUDED_TYPES,
          maxResultCount: 20,
          locationRestriction: {
            circle: {
              center: { latitude: inputLatitude, longitude: inputLongitude },
              radius: 15000,
            },
          },
        };

    console.info("NEARBY_STORES: using endpoint", endpoint, {
      mode: debug.mode,
      usedLocationBias: debug.usedLocationBias,
    });

    // ── Call Google Places API ────────────────────────────────────────────────
    const googleResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": TEXT_SEARCH_FIELD_MASK,
      },
      body: JSON.stringify(requestBody),
    });

    debug.googleHttpStatus = googleResponse.status;
    console.info("NEARBY_STORES: Google HTTP status =", googleResponse.status);

    let googleData: any;
    try {
      googleData = await googleResponse.json();
    } catch (_) {
      googleData = {};
    }

    // ── Handle Google error ───────────────────────────────────────────────────
    if (!googleResponse.ok || googleData?.error) {
      const errMessage = googleData?.error?.message ?? null;
      console.info("NEARBY_STORES: Google error", { message: errMessage });
      debug.error = errMessage || "google_api_error";
      return new Response(
        JSON.stringify({ stores: [], debug }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    // ── Map places → stores ───────────────────────────────────────────────────
    const places: any[] = Array.isArray(googleData?.places) ? googleData.places : [];
    debug.rawPlaceCount = places.length;
    console.info("NEARBY_STORES: raw place count =", places.length);

    const stores = places.map((place: any) =>
      mapPlaceToStore(
        place,
        isTextSearch ? "google_places_text" : "google_places_nearby"
      )
    );

    debug.mappedStoreCount = stores.length;
    debug.ok = true;

    if (stores.length > 0) {
      const { name, address, latitude: sLat, longitude: sLng } = stores[0];
      debug.sampleStore = { name, address, latitude: sLat, longitude: sLng };
      console.info("NEARBY_STORES: first mapped store preview =", debug.sampleStore);
    }

    console.info("NEARBY_STORES: mapped store count =", stores.length);

    return new Response(
      JSON.stringify({ stores, debug }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (error) {
    const safeMsg = error instanceof Error ? error.message : String(error);
    console.error("NEARBY_STORES: unexpected error", safeMsg);
    debug.error = safeMsg;
    return new Response(
      JSON.stringify({ stores: [], debug }),
      { status: 200, headers: JSON_HEADERS }
    );
  }
});
