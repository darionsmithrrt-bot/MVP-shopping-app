import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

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

type DiscoverLocalDealsRequest = {
  latitude?: unknown;
  longitude?: unknown;
  radiusMiles?: unknown;
  limit?: unknown;
};

type DiscoverLocalDealsResponse = {
  success: boolean;
  source: "discover-local-deals";
  latitude: number;
  longitude: number;
  radiusMiles: number;
  deals: Array<Record<string, unknown>>;
  message?: string;
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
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
      console.warn("DISCOVER_LOCAL_DEALS_INPUT_INVALID", {
        reason: "unsupported_method",
        method: req.method,
      });

      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Use POST with latitude, longitude, and radiusMiles.",
        },
        405,
      );
    }

    let body: DiscoverLocalDealsRequest = {};
    try {
      body = (await req.json()) as DiscoverLocalDealsRequest;
    } catch {
      console.warn("DISCOVER_LOCAL_DEALS_INPUT_INVALID", {
        reason: "invalid_json",
      });

      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Request body must be valid JSON.",
        },
        400,
      );
    }

    const latitude = toFiniteNumber(body.latitude);
    const longitude = toFiniteNumber(body.longitude);
    const radiusMilesRaw = toFiniteNumber(body.radiusMiles);
    const radiusMiles = radiusMilesRaw ?? DEFAULT_RADIUS_MILES;
    const limit = parsePositiveInt(body.limit, DEFAULT_LIMIT);

    const hasValidLatitude = latitude !== null && latitude >= -90 && latitude <= 90;
    const hasValidLongitude = longitude !== null && longitude >= -180 && longitude <= 180;
    const hasValidRadius = Number.isFinite(radiusMiles) && radiusMiles >= MIN_RADIUS_MILES && radiusMiles <= MAX_RADIUS_MILES;

    if (!hasValidLatitude || !hasValidLongitude || !hasValidRadius) {
      console.warn("DISCOVER_LOCAL_DEALS_INPUT_INVALID", {
        reason: "invalid_coordinates_or_radius",
        latitude,
        longitude,
        radiusMiles,
        limit,
      });

      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message:
            "Invalid input. latitude must be -90..90, longitude must be -180..180, and radiusMiles must be 1..100.",
        },
        400,
      );
    }

    console.info("DISCOVER_LOCAL_DEALS_INPUT_VALID", {
      latitude,
      longitude,
      radiusMiles,
      limit,
    });

    // Scaffold behavior only: return a safe stub payload with no external API/database writes.
    const deals: Array<Record<string, unknown>> = [];

    const responsePayload: DiscoverLocalDealsResponse = {
      success: true,
      source: "discover-local-deals",
      latitude,
      longitude,
      radiusMiles,
      deals,
      message: "Scaffold response: no external deal sources connected yet.",
    };

    console.info("DISCOVER_LOCAL_DEALS_RETURN_STUB", {
      deal_count: deals.length,
      latency_ms: Date.now() - startTimeMs,
      radiusMiles,
      limit,
    });

    return jsonResponse(responsePayload, 200);
  } catch (err) {
    console.error("DISCOVER_LOCAL_DEALS_ERROR", {
      message: err instanceof Error ? err.message : String(err),
      latency_ms: Date.now() - startTimeMs,
    });

    return jsonResponse(
      {
        success: false,
        source: "discover-local-deals",
        message: "Unable to discover local deals right now.",
      },
      500,
    );
  }
});
