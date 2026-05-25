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

type SubscriptionAttempt = {
  user_id: string;
  payload_mode: "full" | "minimal";
  action: "upsert" | "exists_check" | "insert";
  ok: boolean;
  stage: string;
  error_message: string | null;
  error_code: string | null;
  error_details: unknown;
};

const toErrorMessage = (error: unknown) => {
  if (!error || typeof error !== "object") return "Unknown error";
  const maybeError = error as Record<string, unknown>;
  return String(maybeError.message || "Unknown error");
};

const toErrorCode = (error: unknown) => {
  if (!error || typeof error !== "object") return null;
  const maybeError = error as Record<string, unknown>;
  return maybeError.code ? String(maybeError.code) : null;
};

const isOnConflictConstraintError = (error: unknown) => {
  const message = toErrorMessage(error).toLowerCase();
  const details = String(
    (error && typeof error === "object" && "details" in error
      ? (error as Record<string, unknown>).details
      : "") || "",
  ).toLowerCase();
  const code = (toErrorCode(error) || "").toLowerCase();

  return (
    code === "42p10" ||
    message.includes("on conflict") ||
    details.includes("on conflict") ||
    message.includes("unique or exclusion constraint") ||
    details.includes("unique or exclusion constraint")
  );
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
    const storeResolution = {
      matched_by: null as string | null,
      inserted_store: false,
      recovered_after_insert_conflict: false,
    };

    let canonicalStore = await findByUuidId();
    if (canonicalStore) {
      storeResolution.matched_by = "uuid_id";
    }

    if (!canonicalStore) {
      canonicalStore = await findByGooglePlaceId();
      if (canonicalStore) {
        storeResolution.matched_by = "google_place_id";
      }
    }

    if (!canonicalStore) {
      const candidates = await findByNameCandidates();
      canonicalStore = toCanonicalStore(candidates.find(matchesNameAddressCityState));
      if (canonicalStore) {
        storeResolution.matched_by = "name_address_city_state";
      }
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesNameAddress));
        if (canonicalStore) {
          storeResolution.matched_by = "name_address";
        }
      }
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesNameCityState));
        if (canonicalStore) {
          storeResolution.matched_by = "name_city_state";
        }
      }
      if (!canonicalStore) {
        canonicalStore = toCanonicalStore(candidates.find(matchesCoordinateProximity));
        if (canonicalStore) {
          storeResolution.matched_by = "name_coordinate_proximity";
        }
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
        const fallbackByGooglePlaceId = await findByGooglePlaceId();
        if (fallbackByGooglePlaceId) {
          canonicalStore = fallbackByGooglePlaceId;
          storeResolution.matched_by = "post_insert_google_place_id";
          storeResolution.recovered_after_insert_conflict = true;
        } else {
          const candidates = await findByNameCandidates();
          canonicalStore =
            toCanonicalStore(candidates.find(matchesNameAddress)) ||
            toCanonicalStore(candidates.find(matchesNameCityState));
          if (canonicalStore) {
            storeResolution.matched_by = "post_insert_name_fallback";
            storeResolution.recovered_after_insert_conflict = true;
          }
        }

        if (!canonicalStore) {
          throw { stage: "insert_store", error: insertError };
        }
      } else {
        canonicalStore = toCanonicalStore(inserted);
        storeResolution.matched_by = "inserted";
        storeResolution.inserted_store = true;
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

    const candidateUserIds = Array.from(
      new Set([
        isUuid(requestedProfileId) ? requestedProfileId : null,
        isUuid(user.id) ? user.id : null,
      ].filter((value): value is string => Boolean(value))),
    );

    if (candidateUserIds.length === 0) {
      throw {
        stage: "resolve_subscription_user",
        error: {
          message: "No valid subscription user id candidates were available.",
          details: {
            requested_profile_id: requestedProfileId || null,
            auth_user_id: user.id || null,
          },
          code: "SUBSCRIPTION_USER_ID_INVALID",
          hint: "Send a valid profile_id UUID or authenticate with a valid Supabase user.",
        },
      };
    }

    const attempts: SubscriptionAttempt[] = [];

    const createAttempt = (
      userId: string,
      payloadMode: "full" | "minimal",
      action: "upsert" | "exists_check" | "insert",
      ok: boolean,
      stage: string,
      error: unknown,
    ): SubscriptionAttempt => ({
      user_id: userId,
      payload_mode: payloadMode,
      action,
      ok,
      stage,
      error_message: ok ? null : toErrorMessage(error),
      error_code: ok ? null : toErrorCode(error),
      error_details: ok
        ? null
        : (error && typeof error === "object" && "details" in (error as Record<string, unknown>)
          ? (error as Record<string, unknown>).details
          : null),
    });

    let successfulSubscription:
      | {
        user_id: string;
        store_id: string;
        method: "upsert" | "insert" | "existing";
        payload_mode: "full" | "minimal";
      }
      | null = null;

    for (const candidateUserId of candidateUserIds) {
      const fullPayload = {
        user_id: candidateUserId,
        store_id: canonicalStoreId,
        notify_deals: true,
        notify_item_sales: true,
        notify_promotions: true,
        notify_clearance: true,
        notify_expiring_deals: true,
      };

      const minimalPayload = {
        user_id: candidateUserId,
        store_id: canonicalStoreId,
      };

      const payloads: Array<{ mode: "full" | "minimal"; value: Record<string, unknown> }> = [
        { mode: "full", value: fullPayload },
        { mode: "minimal", value: minimalPayload },
      ];

      for (const payloadOption of payloads) {
        const { error: upsertError } = await supabase
          .from("store_subscriptions")
          .upsert([payloadOption.value], { onConflict: "user_id,store_id", ignoreDuplicates: false });

        if (!upsertError) {
          attempts.push(createAttempt(candidateUserId, payloadOption.mode, "upsert", true, "upsert_subscription", null));
          successfulSubscription = {
            user_id: candidateUserId,
            store_id: canonicalStoreId,
            method: "upsert",
            payload_mode: payloadOption.mode,
          };
          break;
        }

        attempts.push(createAttempt(candidateUserId, payloadOption.mode, "upsert", false, "upsert_subscription", upsertError));

        if (!isOnConflictConstraintError(upsertError)) {
          continue;
        }

        const { data: existingSubscription, error: existingError } = await supabase
          .from("store_subscriptions")
          .select("user_id, store_id")
          .eq("user_id", candidateUserId)
          .eq("store_id", canonicalStoreId)
          .maybeSingle();

        if (!existingError && existingSubscription) {
          attempts.push(createAttempt(candidateUserId, payloadOption.mode, "exists_check", true, "check_existing_subscription", null));
          successfulSubscription = {
            user_id: candidateUserId,
            store_id: canonicalStoreId,
            method: "existing",
            payload_mode: payloadOption.mode,
          };
          break;
        }

        attempts.push(
          createAttempt(
            candidateUserId,
            payloadOption.mode,
            "exists_check",
            false,
            "check_existing_subscription",
            existingError || { message: "No existing subscription found." },
          ),
        );

        const { error: insertError } = await supabase
          .from("store_subscriptions")
          .insert([payloadOption.value]);

        if (!insertError) {
          attempts.push(createAttempt(candidateUserId, payloadOption.mode, "insert", true, "insert_subscription_fallback", null));
          successfulSubscription = {
            user_id: candidateUserId,
            store_id: canonicalStoreId,
            method: "insert",
            payload_mode: payloadOption.mode,
          };
          break;
        }

        attempts.push(
          createAttempt(candidateUserId, payloadOption.mode, "insert", false, "insert_subscription_fallback", insertError),
        );
      }

      if (successfulSubscription) {
        break;
      }
    }

    const diagnostics = {
      auth_user_id: user.id,
      requested_profile_id: requestedProfileId || null,
      candidate_user_ids: candidateUserIds,
      canonical_store_id: canonicalStoreId,
      store_resolution: storeResolution,
    };

    if (!successfulSubscription) {
      throw {
        stage: "subscription_write_failed",
        error: {
          message: "Could not follow this store right now.",
          details: null,
          code: "SUBSCRIPTION_WRITE_FAILED",
          hint: "All candidate subscription write attempts failed.",
        },
        attempts,
        diagnostics,
      };
    }

    return jsonResponse({
      ok: true,
      store: canonicalStore,
      subscription: successfulSubscription,
      diagnostics: {
        ...diagnostics,
        attempts,
      },
    });
  } catch (err) {
    const stage = String((err as { stage?: string })?.stage || "unknown");
    const error = (err as { error?: Record<string, unknown> })?.error || {};
    const attempts = (err as { attempts?: SubscriptionAttempt[] })?.attempts || [];
    const diagnostics = (err as { diagnostics?: Record<string, unknown> })?.diagnostics || {
      auth_user_id: null,
      requested_profile_id: requestedProfileId || null,
      candidate_user_ids: [],
      canonical_store_id: null,
      store_resolution: null,
    };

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
      attempts,
      diagnostics,
      store_summary: storeSummary,
    });

    if (stage === "subscription_write_failed") {
      return jsonResponse(
        {
          ok: false,
          error: {
            stage,
            message,
            attempts,
            diagnostics,
            store_summary: storeSummary,
          },
        },
        500,
      );
    }

    return jsonResponse(safeError(stage, message, details, code, hint, storeSummary), 500);
  }
});
