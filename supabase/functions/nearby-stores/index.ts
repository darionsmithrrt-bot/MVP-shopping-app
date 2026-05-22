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

/** Coerce a value to a finite number, or return null. Accepts numeric strings. */
function toFiniteOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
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
    error: string | null;
    endpointKind: "places_new" | "places_legacy" | null;
    checkedSecretNames: string[];
    hasGoogleApiKey: boolean;
    inputLatitude: number | null;
    inputLongitude: number | null;
    rawBodyKeys: string[];
    googleHttpStatus: number | null;
    googleStatus: string | null;
    googleErrorMessage: string | null;
    rawPlaceCount: number;
    mappedStoreCount: number;
    sampleStore: object | null;
  } = {
    ok: false,
    error: null,
    endpointKind: null,
    checkedSecretNames: SECRET_NAMES,
    hasGoogleApiKey: false,
    inputLatitude: null,
    inputLongitude: null,
    rawBodyKeys: [],
    googleHttpStatus: null,
    googleStatus: null,
    googleErrorMessage: null,
    rawPlaceCount: 0,
    mappedStoreCount: 0,
    sampleStore: null,
  };

  try {
    // ── Parse request body ────────────────────────────────────────────────────
    // Accept: { latitude, longitude } | { lat, lng } |
    //         { coords: { latitude, longitude } } | { location: { latitude, longitude } }
    let inputLatitude: number | null = null;
    let inputLongitude: number | null = null;
    let rawBodyKeys: string[] = [];

    if (req.method === "POST") {
      try {
        const body = await req.json();
        rawBodyKeys = body && typeof body === "object" ? Object.keys(body) : [];
        debug.rawBodyKeys = rawBodyKeys;

        console.info("NEARBY_STORES: raw body keys =", rawBodyKeys);
        console.info("NEARBY_STORES: typeof body.latitude =", typeof body.latitude);
        console.info("NEARBY_STORES: typeof body.longitude =", typeof body.longitude);
        console.info("NEARBY_STORES: typeof body.lat =", typeof body.lat);
        console.info("NEARBY_STORES: typeof body.lng =", typeof body.lng);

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

    const validCoords =
      inputLatitude !== null &&
      inputLongitude !== null &&
      Math.abs(inputLatitude) <= 90 &&
      Math.abs(inputLongitude) <= 180;

    console.info("NEARBY_STORES: parsed coordinates", {
      latitude: inputLatitude,
      longitude: inputLongitude,
      validNumbers: validCoords,
    });

    // ── Reject missing / invalid coordinates — do NOT fall back ──────────────
    if (!validCoords) {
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
        console.info(`NEARBY_STORES: found key under secret name "${name}" (exists: true)`);
        break;
      }
      console.info(`NEARBY_STORES: secret "${name}" not found`);
    }

    debug.hasGoogleApiKey = !!apiKey;
    console.info("NEARBY_STORES: hasGoogleApiKey =", debug.hasGoogleApiKey);

    if (!apiKey) {
      debug.error = "missing_google_api_key";
      return new Response(
        JSON.stringify({ stores: [], debug }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    // ── Build Places API (New) request ────────────────────────────────────────
    const ENDPOINT = "https://places.googleapis.com/v1/places:searchNearby";
    debug.endpointKind = "places_new";
    console.info("NEARBY_STORES: using endpoint", ENDPOINT, "(kind: places_new)");

    const requestBody = {
      includedTypes: INCLUDED_TYPES,
      maxResultCount: 20,
      locationRestriction: {
        circle: {
          center: { latitude: inputLatitude, longitude: inputLongitude },
          radius: 15000,
        },
      },
    };

    // ── Call Google Places API ────────────────────────────────────────────────
    const googleResponse = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.primaryType",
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

    const topLevelKeys = Object.keys(googleData);
    console.info("NEARBY_STORES: Google response top-level keys =", topLevelKeys);

    // ── Handle Google error ───────────────────────────────────────────────────
    if (!googleResponse.ok || googleData?.error) {
      const errStatus = googleData?.error?.status ?? null;
      const errMessage = googleData?.error?.message ?? null;
      console.info("NEARBY_STORES: Google error", { status: errStatus, message: errMessage });
      debug.googleStatus = errStatus;
      debug.googleErrorMessage = errMessage;
      debug.error = "google_api_error";
      return new Response(
        JSON.stringify({ stores: [], debug }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    // ── Map places → stores ───────────────────────────────────────────────────
    const places: any[] = Array.isArray(googleData?.places) ? googleData.places : [];
    debug.rawPlaceCount = places.length;
    console.info("NEARBY_STORES: raw place count =", places.length);

    const stores = places.map((place: any) => ({
      google_place_id: place.id ?? null,
      name: place.displayName?.text ?? "Unknown Store",
      address: place.formattedAddress ?? null,
      latitude: place.location?.latitude ?? null,
      longitude: place.location?.longitude ?? null,
      source: "google_places",
      primary_type: place.primaryType ?? null,
      types: place.types ?? [],
    }));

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
