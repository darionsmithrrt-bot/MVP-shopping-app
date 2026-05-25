import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const isUuid = (value: unknown) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "").trim(),
  );

const normalizeIdentityText = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .trim();

const toFiniteNumberOrNull = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const toStoreSummary = (store: Record<string, unknown> | null | undefined) => ({
  id: String(store?.id || "").trim() || null,
  google_place_id: String(store?.google_place_id || "").trim() || null,
  name: String(store?.name || "").trim() || null,
  address: String(store?.address || "").trim() || null,
  city: String(store?.city || "").trim() || null,
  state: String(store?.state || "").trim() || null,
  latitude: toFiniteNumberOrNull(store?.latitude),
  longitude: toFiniteNumberOrNull(store?.longitude),
});

const calculateDistanceMiles = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusMiles = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMiles * c;
};

const safeError = (
  stage: string,
  message: string,
  details: unknown,
  code: unknown,
  hint: unknown,
  storeSummary: ReturnType<typeof toStoreSummary>,
) => ({
  ok: false,
  error: {
    stage,
    message,
    details: details ?? null,
    code: code ?? null,
    hint: hint ?? null,
    store_summary: storeSummary,
  },
});

type StoreRow = {
  id: string;
  name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  google_place_id: string | null;
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: { stage: "method", message: "Method not allowed" } }, 405);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse(
      safeError("parse_body", "Invalid JSON body.", null, "INVALID_JSON", null, toStoreSummary(null)),
      400,
    );
  }

  const rawStore = (body?.store && typeof body.store === "object")
    ? (body.store as Record<string, unknown>)
    : null;
  const requestedProfileId = String(body?.profile_id || "").trim();
  const storeSummary = toStoreSummary(rawStore);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      safeError(
        "env",
        "Server configuration is missing required Supabase environment values.",
        null,
        "MISSING_ENV",
        "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
        storeSummary,
      ),
      500,
    );
  }

  const authorization = req.headers.get("Authorization") || req.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResponse(
      safeError("auth", "Authentication required.", null, "UNAUTHORIZED", null, storeSummary),
      401,
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);

  if (authError || !user?.id) {
    return jsonResponse(
      safeError(
        "auth",
        "Authentication required.",
        authError?.details || authError?.message || null,
        authError?.code || "UNAUTHORIZED",
        authError?.hint || null,
        storeSummary,
      ),
      401,
    );
  }

  const subscriptionUserId = requestedProfileId && isUuid(requestedProfileId)
    ? requestedProfileId
    : user.id;
  console.info("FOLLOW_STORE_SUBSCRIPTION_USER_CONTEXT", {
    auth_user_id: user.id,
    requested_profile_id: requestedProfileId || null,
    subscription_user_id: subscriptionUserId,
    profile_matches_auth_user: Boolean(requestedProfileId && requestedProfileId === user.id),
  });

  const incomingStore = {
    id: String(rawStore?.id || "").trim(),
    google_place_id: String(rawStore?.google_place_id || "").trim(),
    name: String(rawStore?.name || "").trim(),
    address: String(rawStore?.address || "").trim() || null,
    city: String(rawStore?.city || "").trim() || null,
    state: String(rawStore?.state || "").trim() || null,
    zip: String(rawStore?.zip || "").trim() || null,
    postal_code: String(rawStore?.postal_code || "").trim() || null,
    latitude: toFiniteNumberOrNull(rawStore?.latitude),
    longitude: toFiniteNumberOrNull(rawStore?.longitude),
  };

  if (!incomingStore.name) {
    return jsonResponse(
      safeError(
        "validate_store",
        "Store name is required.",
        null,
        "MISSING_STORE_NAME",
        null,
        storeSummary,
      ),
      400,
    );
  }

  const usableStoreIdentity = Boolean(
    incomingStore.id ||
      incomingStore.google_place_id ||
      incomingStore.address ||
      (incomingStore.city && incomingStore.state) ||
      (incomingStore.latitude !== null && incomingStore.longitude !== null),
  );

  if (!usableStoreIdentity) {
    return jsonResponse(
      safeError(
        "validate_store",
        "Store identity is missing required identifying fields.",
        null,
        "MISSING_STORE_IDENTITY",
        "Provide at least one of id, google_place_id, address, city/state, or coordinates.",
        storeSummary,
      ),
      400,
    );
  }

  const storesSelect = "id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id";

  const normalizedName = normalizeIdentityText(incomingStore.name);
  const normalizedAddress = normalizeIdentityText(incomingStore.address);
  const normalizedCity = normalizeIdentityText(incomingStore.city);
  const normalizedState = normalizeIdentityText(incomingStore.state);
  const hasCoordinates =
    incomingStore.latitude !== null &&
    incomingStore.longitude !== null &&
    Math.abs(incomingStore.latitude) <= 90 &&
    Math.abs(incomingStore.longitude) <= 180;

  const toCanonicalStore = (candidate: StoreRow | null | undefined): StoreRow | null => {
    const candidateId = String(candidate?.id || "").trim();
    if (!candidateId || !isUuid(candidateId)) return null;
    return candidate as StoreRow;
  };

  const findByUuidId = async (): Promise<StoreRow | null> => {
    if (!incomingStore.id || !isUuid(incomingStore.id)) return null;
    const { data, error } = await supabase
      .from("stores")
      .select(storesSelect)
      .eq("id", incomingStore.id)
      .maybeSingle<StoreRow>();
    if (error) throw { stage: "resolve_uuid", error };
    return toCanonicalStore(data);
  };

  const findByGooglePlaceId = async (): Promise<StoreRow | null> => {
    const placeIdCandidate = incomingStore.google_place_id || (incomingStore.id && !isUuid(incomingStore.id) ? incomingStore.id : "");
    if (!placeIdCandidate) return null;

    const { data, error } = await supabase
      .from("stores")
      .select(storesSelect)
      .eq("google_place_id", placeIdCandidate)
      .maybeSingle<StoreRow>();
    if (error) throw { stage: "resolve_google_place_id", error };
    return toCanonicalStore(data);
  };

  const findByNameCandidates = async (): Promise<StoreRow[]> => {
    if (!normalizedName) return [];
    const { data, error } = await supabase
      .from("stores")
      .select(storesSelect)
      .eq("name", incomingStore.name)
      .limit(100);
    if (error) throw { stage: "resolve_name_candidates", error };
    return (data || []) as StoreRow[];
  };

  const matchesNameAddressCityState = (candidate: StoreRow) =>
    Boolean(
      normalizedName &&
        normalizedAddress &&
        normalizedCity &&
        normalizedState &&
        normalizeIdentityText(candidate.name) === normalizedName &&
        normalizeIdentityText(candidate.address) === normalizedAddress &&
        normalizeIdentityText(candidate.city) === normalizedCity &&
        normalizeIdentityText(candidate.state) === normalizedState,
    );

  const matchesNameAddress = (candidate: StoreRow) =>
    Boolean(
      normalizedName &&
        normalizedAddress &&
        normalizeIdentityText(candidate.name) === normalizedName &&
        normalizeIdentityText(candidate.address) === normalizedAddress,
    );

  const matchesNameCityState = (candidate: StoreRow) =>
    Boolean(
      normalizedName &&
        normalizedCity &&
        normalizedState &&
        normalizeIdentityText(candidate.name) === normalizedName &&
        normalizeIdentityText(candidate.city) === normalizedCity &&
        normalizeIdentityText(candidate.state) === normalizedState,
    );

  const matchesCoordinateProximity = (candidate: StoreRow) => {
    if (!hasCoordinates || !normalizedName) return false;
    if (normalizeIdentityText(candidate.name) !== normalizedName) return false;
    const candidateLat = toFiniteNumberOrNull(candidate.latitude);
    const candidateLng = toFiniteNumberOrNull(candidate.longitude);
    if (candidateLat === null || candidateLng === null) return false;
    const distance = calculateDistanceMiles(incomingStore.latitude as number, incomingStore.longitude as number, candidateLat, candidateLng);
    return Number.isFinite(distance) && distance <= 0.2;
  };

  try {
    let canonicalStore = await findByUuidId();
    if (!canonicalStore) {
      canonicalStore = await findByGooglePlaceId();
    }

    if (!canonicalStore) {
      const candidates = await findByNameCandidates();
      canonicalStore = toCanonicalStore(candidates.find(matchesNameAddressCityState));
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesNameAddress));
      }
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesNameCityState));
      }
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesCoordinateProximity));
      }
    }

    if (!canonicalStore) {
      const insertPayload = {
        name: incomingStore.name,
        address: incomingStore.address,
        city: incomingStore.city,
        state: incomingStore.state,
        zip: incomingStore.zip,
        postal_code: incomingStore.postal_code,
        latitude: incomingStore.latitude,
        longitude: incomingStore.longitude,
        google_place_id:
          incomingStore.google_place_id || (incomingStore.id && !isUuid(incomingStore.id) ? incomingStore.id : null),
      };

      const { data: inserted, error: insertError } = await supabase
        .from("stores")
        .insert([insertPayload])
        .select(storesSelect)
        .single<StoreRow>();

      if (insertError) {
        // Retry lookups after insert conflict/race.
        const fallbackByGooglePlaceId = await findByGooglePlaceId();
        if (fallbackByGooglePlaceId) {
          canonicalStore = fallbackByGooglePlaceId;
        } else {
          const candidates = await findByNameCandidates();
          canonicalStore =
            toCanonicalStore(candidates.find(matchesNameAddress)) ||
            toCanonicalStore(candidates.find(matchesNameCityState));
        }

        if (!canonicalStore) {
          throw { stage: "insert_store", error: insertError };
        }
      } else {
        canonicalStore = toCanonicalStore(inserted);
      }
    }

    const canonicalStoreId = String(canonicalStore?.id || "").trim();
    if (!canonicalStoreId || !isUuid(canonicalStoreId)) {
      throw {
        stage: "resolve_canonical_store",
        error: {
          message: "Could not resolve canonical store id.",
          details: null,
          code: "CANONICAL_STORE_ID_MISSING",
          hint: null,
        },
      };
    }

    const payload = {
      user_id: subscriptionUserId,
      store_id: canonicalStoreId,
      notify_deals: true,
      notify_item_sales: true,
      notify_promotions: true,
      notify_clearance: true,
      notify_expiring_deals: true,
    };

    const { error: subscriptionError } = await supabase
      .from("store_subscriptions")
      .upsert([payload], { onConflict: "user_id,store_id", ignoreDuplicates: false });

    if (subscriptionError) {
      throw { stage: "upsert_subscription", error: subscriptionError };
    }

    return jsonResponse({
      ok: true,
      store: canonicalStore,
      subscription: {
        user_id: subscriptionUserId,
        store_id: canonicalStoreId,
      },
    });
  } catch (err) {
    const stage = String((err as { stage?: string })?.stage || "unknown");
    const error = (err as { error?: Record<string, unknown> })?.error || {};
    const message =
      String(error?.message || (err as Error)?.message || "Could not follow this store right now.") ||
      "Could not follow this store right now.";
    const details = error?.details ?? null;
    const code = error?.code ?? null;
    const hint = error?.hint ?? null;

    console.warn("FOLLOW_STORE_SUBSCRIPTION_ERROR", {
      stage,
      message,
      details,
      code,
      hint,
      store_summary: storeSummary,
    });

    return jsonResponse(safeError(stage, message, details, code, hint, storeSummary), 500);
  }
});
