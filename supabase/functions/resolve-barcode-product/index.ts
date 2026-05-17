import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ResolverSource =
  | "catalog_products"
  | "product_locations"
  | "open_food_facts"
  | "upcitemdb"
  | "barcode_lookup"
  | "go_upc";

type ResolverDiagnostics = {
  receivedBarcode: string;
  normalizedBarcode: string;
  candidates: string[];
  sourceAttempts: Record<string, unknown>[];
  sourceHttpStatuses: Record<string, unknown>[];
  sourceMisses: Record<string, unknown>[];
  upcitemdbMode?: "keyed" | "public_trial" | "skipped";
  finalReason?: string;
};

type CatalogProduct = {
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  size_value: string;
  size_unit: string;
  quantity: string;
  image_url: string | null;
  verified_image_url: string | null;
  source: string;
};

const RESTAURANT_CHAIN_TERMS = [
  "cfa",
  "chick-fil-a",
  "chick fil a",
  "mcdonald",
  "mcdonalds",
  "burger king",
  "wendy",
  "taco bell",
  "kfc",
  "popeyes",
  "subway",
  "starbucks",
  "dunkin",
  "dunkin donuts",
  "domino",
  "pizza hut",
  "little caesars",
  "panda express",
  "chipotle",
  "panera",
  "sonic",
  "arbys",
  "arby's",
  "dairy queen",
  "jack in the box",
  "five guys",
  "shake shack",
  "in-n-out",
  "in n out",
];

const RESTAURANT_RETAIL_ALLOWED_TERMS = [
  "sauce",
  "dressing",
  "condiment",
  "seasoning",
  "marinade",
  "dip",
  "bottle",
  "jar",
  "can",
  "box",
  "bag",
  "pack",
  "packet",
  "retail",
  "grocery",
  "frozen",
  "coffee",
  "ground coffee",
  "k-cup",
  "pods",
  "creamer",
  "chips",
  "snack",
  "ice cream",
  "pint",
  "multipack",
];

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const cleanText = (value: unknown) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim();

const firstText = (...values: unknown[]) => {
  for (const value of values) {
    const text = cleanText(value);
    if (text) return text;
  }
  return "";
};

const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

const toTitleCase = (value: string) =>
  value
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const normalizeName = (value: unknown) => {
  const text = cleanText(value);
  if (!text) return "";
  return /[A-Za-z]/.test(text) && text === text.toUpperCase()
    ? toTitleCase(text)
    : text;
};

const isWeakProductName = (value: unknown) => {
  const normalized = cleanText(value).toLowerCase();
  return ["", "unknown product", "review needed", "product", "item", "n/a", "na"].includes(normalized);
};

const isConfidentName = (value: unknown) => {
  const text = cleanText(value);
  return !isWeakProductName(text) && text.length >= 3 && /[A-Za-z]/.test(text);
};

const buildBarcodeCandidates = (value: unknown) => {
  const rawBarcode = cleanText(value);
  const digitsOnly = rawBarcode.replace(/\D/g, "");
  const candidates = [rawBarcode, digitsOnly];

  if (digitsOnly.length === 13 && digitsOnly.startsWith("0")) {
    candidates.push(digitsOnly.slice(1));
  }

  if (digitsOnly.length === 12) {
    candidates.push(`0${digitsOnly}`);
  }

  return [...new Set(candidates.filter((candidate) => /^\d{8,14}$/.test(candidate)))];
};

const normalizeUnit = (value: unknown) => {
  const unit = cleanText(value).toLowerCase().replace(/\./g, "");
  if (!unit) return "";
  if (["fl oz", "floz", "fluid oz", "fluid ounce", "fluid ounces"].includes(unit)) return "fl oz";
  if (["oz", "ounce", "ounces"].includes(unit)) return "oz";
  if (["lb", "lbs", "pound", "pounds"].includes(unit)) return "lb";
  if (["g", "gram", "grams"].includes(unit)) return "g";
  if (["kg", "kilogram", "kilograms"].includes(unit)) return "kg";
  if (["ml", "milliliter", "milliliters", "millilitre", "millilitres"].includes(unit)) return "ml";
  if (["l", "liter", "liters", "litre", "litres"].includes(unit)) return "liter";
  if (["ct", "count"].includes(unit)) return "count";
  if (["pk", "pack"].includes(unit)) return "pack";
  return unit;
};

const parseSize = (raw: unknown) => {
  const text = cleanText(raw);
  if (!text) return { size_value: "", size_unit: "", quantity: "", display_size: "" };

  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(fl\s*oz|fluid\s*oz|oz|ounces?|lbs?|pounds?|kg|g|grams?|ml|liters?|litres?|l|ct|count|pk|pack)\b/i);
  if (!match) return { size_value: "", size_unit: "", quantity: text, display_size: text };

  const sizeValue = match[1].replace(",", ".");
  const sizeUnit = normalizeUnit(match[2]);
  const displayUnit = sizeUnit === "liter" ? "L" : sizeUnit;
  const displaySize = [sizeValue, displayUnit].filter(Boolean).join(" ");
  return {
    size_value: sizeValue,
    size_unit: sizeUnit,
    quantity: text,
    display_size: displaySize,
  };
};

const parseOpenFoodFactsSize = (product: Record<string, unknown>) => {
  const quantity = firstText(product?.quantity);
  if (quantity) return parseSize(quantity);

  const productQuantity = firstText(product?.product_quantity);
  const productQuantityUnit = firstText(
    product?.product_quantity_unit,
    product?.quantity_unit,
    product?.product_unit,
    product?.unit,
  );

  if (productQuantity && productQuantityUnit) {
    return parseSize(`${productQuantity} ${productQuantityUnit}`);
  }

  if (productQuantity) {
    return {
      size_value: productQuantity,
      size_unit: "",
      quantity: productQuantity,
      display_size: productQuantity,
    };
  }

  return parseSize("");
};

const safeImageUrl = (value: unknown) => {
  const text = cleanText(value);
  return /^https?:\/\//i.test(text) ? text : "";
};

const firstSafeImageUrl = (...values: unknown[]) => {
  for (const value of values) {
    if (Array.isArray(value)) {
      const nested = firstSafeImageUrl(...value);
      if (nested) return nested;
      continue;
    }

    const imageUrl = safeImageUrl(value);
    if (imageUrl) return imageUrl;
  }

  return "";
};

const makeCatalogProduct = (
  barcode: string,
  fields: Partial<CatalogProduct> & { product_name: string },
): CatalogProduct => ({
  barcode,
  product_name: normalizeName(fields.product_name),
  brand: normalizeName(fields.brand || ""),
  category: normalizeName(fields.category || ""),
  size_value: cleanText(fields.size_value),
  size_unit: cleanText(fields.size_unit),
  quantity: cleanText(fields.quantity),
  image_url: safeImageUrl(fields.image_url) || null,
  verified_image_url: safeImageUrl(fields.verified_image_url) || null,
  source: "barcode_resolver",
});

const normalizeExternalProduct = (
  barcode: string,
  fields: Partial<CatalogProduct> & { product_name: string },
): CatalogProduct | null => {
  const productName = normalizeName(fields.product_name);
  if (!isConfidentName(productName)) return null;

  return makeCatalogProduct(barcode, fields);
};

const isRestaurantChainCandidate = (product: Partial<CatalogProduct> = {}) => {
  const text = [
    product?.product_name,
    product?.brand,
    product?.category,
    product?.source,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return RESTAURANT_CHAIN_TERMS.some((term) => text.includes(term));
};

const hasRetailPackagedSignal = (product: Partial<CatalogProduct> = {}) => {
  const text = [
    product?.product_name,
    product?.brand,
    product?.category,
    product?.size_value,
    product?.size_unit,
    product?.quantity,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const hasAllowedRetailTerm = RESTAURANT_RETAIL_ALLOWED_TERMS.some((term) => text.includes(term));
  const hasSize = Boolean(cleanText(product?.size_value) && cleanText(product?.size_unit));

  return hasAllowedRetailTerm || hasSize;
};

const isBlockedRestaurantBarcodeCandidate = (product: Partial<CatalogProduct> = {}) =>
  isRestaurantChainCandidate(product) && !hasRetailPackagedSignal(product);

const foundResponse = (
  barcode: string,
  confidence: number,
  source: ResolverSource,
  catalogProduct: CatalogProduct,
  rawSources: unknown[],
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const attemptRows = diagnostics
    ? Array.from(
        new Set(
          diagnostics.sourceAttempts
            .map((attempt) => String((attempt as Record<string, unknown>)?.source || "").trim())
            .filter(Boolean),
        ),
      ).map((attemptSource) => {
        const rejection = diagnostics.sourceAttempts.find((entry) => {
          const asRecord = entry as Record<string, unknown>;
          return (
            String(asRecord?.source || "").trim() === attemptSource &&
            Boolean(asRecord?.rejected)
          );
        }) as Record<string, unknown> | undefined;
        const miss = diagnostics.sourceMisses.find(
          (entry) => String((entry as Record<string, unknown>)?.source || "").trim() === attemptSource,
        ) as Record<string, unknown> | undefined;
        const isWinner = attemptSource === source;
        return {
          source: attemptSource,
          attempted: true,
          found: isWinner,
          rejected: Boolean(rejection),
          rejection_reason: rejection?.rejection_reason || null,
          product_name: isWinner
            ? catalogProduct?.product_name || null
            : rejection?.product_name || null,
          brand: isWinner
            ? catalogProduct?.brand || null
            : rejection?.brand || null,
          category: isWinner
            ? catalogProduct?.category || null
            : rejection?.category || null,
          image_url: isWinner
            ? catalogProduct?.image_url || null
            : rejection?.image_url || null,
          verified_image_url: isWinner
            ? catalogProduct?.verified_image_url || null
            : rejection?.verified_image_url || null,
          reason: miss?.reason || null,
        };
      })
    : [];

  return {
    found: true,
    barcode,
    confidence,
    source,
    catalog_product: {
      ...catalogProduct,
      source,
    },
    raw_sources: rawSources,
    source_attempts: attemptRows,
    debug: {
      winner_source: source,
      winner_image_url: catalogProduct?.verified_image_url || catalogProduct?.image_url || null,
      ...(diagnostics ? { diagnostics } : {}),
    },
  };
};

const notFoundResponse = (
  reason = "not_found_or_low_confidence",
  diagnostics: ResolverDiagnostics | null = null,
) =>
  jsonResponse({
    found: false,
    reason,
    ...(diagnostics ? { debug: diagnostics } : {}),
  });

const logDiagnostic = (
  event: string,
  payload: Record<string, unknown>,
  diagnostics?: ResolverDiagnostics | null,
) => {
  console.log(event, payload);
  if (diagnostics && event === "BARCODE_RESOLVER_SOURCE_ATTEMPT") {
    diagnostics.sourceAttempts.push({
      event,
      ...payload,
    });
  }
};

const logSourceAttempt = (
  diagnostics: ResolverDiagnostics | null,
  source: ResolverSource,
  barcode: string,
  meta: Record<string, unknown> = {},
) => {
  logDiagnostic("BARCODE_RESOLVER_SOURCE_ATTEMPT", { source, barcode, ...meta }, diagnostics);
};

const logSourceFound = (
  source: ResolverSource,
  barcode: string,
  meta: Record<string, unknown> = {},
) => {
  console.log("BARCODE_RESOLVER_SOURCE_FOUND", { source, barcode, ...meta });
};

const logSourceMiss = (
  source: ResolverSource,
  barcode: string,
  meta: Record<string, unknown> = {},
  diagnostics?: ResolverDiagnostics | null,
) => {
  console.log("BARCODE_RESOLVER_SOURCE_MISS", { source, barcode, ...meta });
  if (diagnostics) {
    diagnostics.sourceMisses.push({
      event: "BARCODE_RESOLVER_SOURCE_MISS",
      source,
      barcode,
      ...meta,
    });
  }
};

const logSourceHttpStatus = (
  source: ResolverSource,
  barcode: string,
  status: number | string,
  meta: Record<string, unknown> = {},
  diagnostics?: ResolverDiagnostics | null,
) => {
  console.log("BARCODE_RESOLVER_SOURCE_HTTP_STATUS", { source, barcode, status, ...meta });
  if (diagnostics) {
    diagnostics.sourceHttpStatuses.push({
      event: "BARCODE_RESOLVER_SOURCE_HTTP_STATUS",
      source,
      barcode,
      status,
      ...meta,
    });
  }
};

const rejectRestaurantCandidate = (
  source: ResolverSource,
  barcode: string,
  product: Partial<CatalogProduct>,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  console.log("BARCODE_RESOLVER_REJECTED_RESTAURANT_CHAIN", {
    source,
    barcode,
    product_name: product?.product_name || null,
    brand: product?.brand || null,
    category: product?.category || null,
    image_url: product?.image_url || null,
    verified_image_url: product?.verified_image_url || null,
  });

  if (diagnostics) {
    diagnostics.sourceAttempts.push({
      source,
      attempted: true,
      found: false,
      rejected: true,
      rejection_reason: "restaurant_chain_false_positive",
      product_name: product?.product_name || null,
      brand: product?.brand || null,
      category: product?.category || null,
      image_url: product?.image_url || null,
      verified_image_url: product?.verified_image_url || null,
    });
  }
};

const isMissingOptionalColumnError = (err: unknown) => {
  const text = JSON.stringify(err || {}).toLowerCase();
  return (
    text.includes("column") ||
    text.includes("schema cache") ||
    text.includes("does not exist") ||
    text.includes("could not find") ||
    text.includes("42703") ||
    text.includes("pgrst")
  );
};

const lookupCatalogProducts = async (
  supabase: ReturnType<typeof createClient>,
  barcode: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const { data, error } = await supabase
    .from("catalog_products")
    .select("barcode, product_name, brand, category, size_value, size_unit, quantity, image_url, verified_image_url, source")
    .eq("barcode", barcode)
    .maybeSingle();

  if (error) throw error;
  if (!data || !isConfidentName(data.product_name)) return null;

  const fallbackSize = parseSize(data.quantity || [data.size_value, data.size_unit].filter(Boolean).join(" "));
  const catalogCandidate = makeCatalogProduct(barcode, {
    product_name: data.product_name,
    brand: data.brand || "",
    category: data.category || "",
    size_value: data.size_value || fallbackSize.size_value,
    size_unit: data.size_unit || fallbackSize.size_unit,
    quantity: data.quantity || fallbackSize.quantity,
    image_url: data.image_url || "",
    verified_image_url: data.verified_image_url || "",
  });

  if (isBlockedRestaurantBarcodeCandidate(catalogCandidate)) {
    rejectRestaurantCandidate("catalog_products", barcode, catalogCandidate, diagnostics);
    return null;
  }

  return foundResponse(
    barcode,
    0.95,
    "catalog_products",
    catalogCandidate,
    [{ source: "catalog_products", row: data }],
    diagnostics,
  );
};

const lookupProductLocations = async (
  supabase: ReturnType<typeof createClient>,
  barcode: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const safeSelect = "product_name, brand, category, size_value, size_unit";
  const displaySelect = `${safeSelect}, display_size`;

  let rows: Record<string, unknown>[] | null = null;
  let error: unknown = null;

  const withDisplay = await supabase
    .from("product_locations")
    .select(displaySelect)
    .eq("barcode", barcode)
    .not("product_name", "is", null)
    .limit(20);

  if (withDisplay.error && isMissingOptionalColumnError(withDisplay.error)) {
    const fallback = await supabase
      .from("product_locations")
      .select(safeSelect)
      .eq("barcode", barcode)
      .not("product_name", "is", null)
      .limit(20);
    rows = fallback.data as Record<string, unknown>[] | null;
    error = fallback.error;
  } else {
    rows = withDisplay.data as Record<string, unknown>[] | null;
    error = withDisplay.error;
  }

  if (error) throw error;

  const row = (rows || []).find((candidate) => isConfidentName(candidate.product_name));
  if (!row) return null;

  const displaySize =
    cleanText(row.display_size) ||
    [row.size_value, row.size_unit].map(cleanText).filter(Boolean).join(" ");

  const locationCandidate = makeCatalogProduct(barcode, {
    product_name: String(row.product_name || ""),
    brand: String(row.brand || ""),
    category: String(row.category || ""),
    size_value: String(row.size_value || ""),
    size_unit: String(row.size_unit || ""),
    quantity: displaySize,
  });

  if (isBlockedRestaurantBarcodeCandidate(locationCandidate)) {
    rejectRestaurantCandidate("product_locations", barcode, locationCandidate, diagnostics);
    return null;
  }

  return foundResponse(
    barcode,
    0.82,
    "product_locations",
    locationCandidate,
    [{ source: "product_locations", row }],
    diagnostics,
  );
};

const lookupOpenFoodFacts = async (
  barcode: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const response = await fetch(
    `https://world.openfoodfacts.org/api/v0/product/${encodeURIComponent(barcode)}.json`,
    {
      headers: { "User-Agent": "mvp-app-barcode-resolver/1.0" },
      signal: AbortSignal.timeout(6000),
    },
  );

  logSourceHttpStatus("open_food_facts", barcode, response.status, {
    ok: response.ok,
  }, diagnostics);

  if (!response.ok) return null;

  const json = await response.json();
  const product = json?.status === 1 ? json?.product : null;
  const productName = firstText(product?.product_name_en, product?.product_name);
  if (!isConfidentName(productName)) return null;

  const brand = firstText(String(product?.brands || "").split(",")[0]);
  const category = Array.isArray(product?.categories_tags)
    ? firstText(
        ...product.categories_tags
          .filter((tag: string) => String(tag).startsWith("en:"))
          .map((tag: string) => String(tag).replace(/^en:/, "").replace(/-/g, " ")),
        product?.categories,
      )
    : firstText(product?.categories);
  const size = parseOpenFoodFactsSize(product);
  const imageUrl = firstSafeImageUrl(
    product?.image_front_url,
    product?.selected_images?.front?.display?.en,
    product?.selected_images?.front?.small?.en,
    product?.selected_images?.front?.thumb?.en,
    product?.image_url,
    product?.image_small_url,
    product?.image_thumb_url,
  );
  const confidence = brand && size.size_value ? 0.88 : brand ? 0.82 : 0.72;

  const catalogProduct = normalizeExternalProduct(barcode, {
    product_name: productName,
    brand,
    category,
    ...size,
    image_url: imageUrl,
    verified_image_url: imageUrl,
  });
  if (!catalogProduct) return null;

  if (isBlockedRestaurantBarcodeCandidate(catalogProduct)) {
    rejectRestaurantCandidate("open_food_facts", barcode, catalogProduct, diagnostics);
    return null;
  }

  return foundResponse(
    barcode,
    confidence,
    "open_food_facts",
    catalogProduct,
    [{ source: "open_food_facts", product }],
    diagnostics,
  );
};

const parseExternalSize = (...values: unknown[]) => {
  for (const value of values) {
    const parsed = parseSize(value);
    if (parsed.size_value || parsed.quantity) return parsed;
  }

  return parseSize("");
};

const getConfiguredExternalProvider = () => {
  const upcitemdbKey = cleanText(Deno.env.get("UPCITEMDB_API_KEY"));
  if (upcitemdbKey) return { source: "upcitemdb" as const, apiKey: upcitemdbKey };

  const barcodeLookupKey = cleanText(Deno.env.get("BARCODE_LOOKUP_API_KEY"));
  if (barcodeLookupKey) return { source: "barcode_lookup" as const, apiKey: barcodeLookupKey };

  const goUpcKey = cleanText(Deno.env.get("GO_UPC_API_KEY"));
  if (goUpcKey) return { source: "go_upc" as const, apiKey: goUpcKey };

  return null;
};

const lookupUpcItemDb = async (
  barcode: string,
  options: { apiKey?: string; mode: "keyed" | "public_trial" },
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const source = "upcitemdb";
  const isKeyed = options.mode === "keyed" && Boolean(options.apiKey);
  const url = isKeyed
    ? `https://api.upcitemdb.com/prod/v1/lookup?upc=${encodeURIComponent(barcode)}`
    : `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`;
  const headers: Record<string, string> = {
    "User-Agent": "mvp-app-barcode-resolver/1.0",
  };

  if (isKeyed && options.apiKey) {
    headers.user_key = options.apiKey;
    headers.key_type = "3scale";
  }

  console.log("BARCODE_RESOLVER_UPCITEMDB_START", {
    barcode,
    mode: options.mode,
  });

  const response = await fetch(
    url,
    {
      headers,
      signal: AbortSignal.timeout(7000),
    },
  );

  console.log("BARCODE_RESOLVER_UPCITEMDB_HTTP_STATUS", {
    barcode,
    status: response.status,
    ok: response.ok,
    mode: options.mode,
  });
  logSourceHttpStatus(source, barcode, response.status, { ok: response.ok }, diagnostics);
  if (!response.ok) {
    if (options.mode === "public_trial") {
      throw new Error(`public_trial_unavailable_http_${response.status}`);
    }
    return null;
  }

  const json = await response.json();
  const item = Array.isArray(json?.items) ? json.items[0] : null;
  const productName = firstText(item?.title, item?.description);
  if (!isConfidentName(productName)) return null;

  const size = parseExternalSize(item?.size, item?.description, item?.title);
  const imageUrl = firstSafeImageUrl(item?.images);
  const catalogProduct = normalizeExternalProduct(barcode, {
    product_name: productName,
    brand: firstText(item?.brand),
    category: firstText(item?.category).toLowerCase(),
    ...size,
    quantity: "1",
    image_url: imageUrl,
    verified_image_url: imageUrl,
  });
  if (!catalogProduct) return null;

  if (isBlockedRestaurantBarcodeCandidate(catalogProduct)) {
    rejectRestaurantCandidate("upcitemdb", barcode, catalogProduct, diagnostics);
    return null;
  }

  console.log("BARCODE_RESOLVER_UPCITEMDB_FOUND", {
    barcode,
    product_name: catalogProduct.product_name,
    brand: catalogProduct.brand,
    mode: options.mode,
  });

  return foundResponse(
    barcode,
    0.86,
    source,
    catalogProduct,
    [],
    diagnostics,
  );
};

const lookupUpcItemDbFallback = async (
  barcode: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const apiKey = cleanText(Deno.env.get("UPCITEMDB_API_KEY"));
  const mode = apiKey ? "keyed" : "public_trial";
  if (diagnostics) diagnostics.upcitemdbMode = mode;

  try {
    const result = await lookupUpcItemDb(barcode, { apiKey, mode }, diagnostics);
    if (result) return result;

    console.log("BARCODE_RESOLVER_UPCITEMDB_MISS", {
      barcode,
      mode,
      reason: "no_confident_product",
    });
    logSourceMiss("upcitemdb", barcode, { reason: "no_confident_product", mode }, diagnostics);
    return null;
  } catch (err) {
    const error = errorMessage(err);
    if (!apiKey) {
      if (diagnostics) diagnostics.upcitemdbMode = "skipped";
      console.log("BARCODE_RESOLVER_UPCITEMDB_SKIPPED", {
        barcode,
        reason: "missing_api_key_or_public_unavailable",
        error,
      });
      logSourceMiss("upcitemdb", barcode, {
        reason: "missing_api_key_or_public_unavailable",
      }, diagnostics);
      return null;
    }

    console.log("BARCODE_RESOLVER_UPCITEMDB_MISS", {
      barcode,
      mode,
      reason: "lookup_error",
      error,
    });
    logSourceMiss("upcitemdb", barcode, { reason: "lookup_error", mode }, diagnostics);
    return null;
  }
};

const lookupBarcodeLookup = async (
  barcode: string,
  apiKey: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const source = "barcode_lookup";
  const url = new URL("https://api.barcodelookup.com/v3/products");
  url.searchParams.set("barcode", barcode);
  url.searchParams.set("formatted", "y");
  url.searchParams.set("key", apiKey);

  const response = await fetch(url, {
    headers: { "User-Agent": "mvp-app-barcode-resolver/1.0" },
    signal: AbortSignal.timeout(7000),
  });

  logSourceHttpStatus(source, barcode, response.status, { ok: response.ok }, diagnostics);
  if (!response.ok) return null;

  const json = await response.json();
  const product = Array.isArray(json?.products) ? json.products[0] : null;
  const productName = firstText(product?.title, product?.product_name);
  if (!isConfidentName(productName)) return null;

  const size = parseExternalSize(product?.size, product?.description, product?.title);
  const catalogProduct = normalizeExternalProduct(barcode, {
    product_name: productName,
    brand: firstText(product?.brand, product?.manufacturer),
    category: firstText(product?.category),
    ...size,
    quantity: size.size_value ? "1" : size.quantity,
    image_url: firstSafeImageUrl(product?.images),
    verified_image_url: firstSafeImageUrl(product?.images),
  });
  if (!catalogProduct) return null;

  if (isBlockedRestaurantBarcodeCandidate(catalogProduct)) {
    rejectRestaurantCandidate("barcode_lookup", barcode, catalogProduct, diagnostics);
    return null;
  }

  return foundResponse(
    barcode,
    catalogProduct.size_value ? 0.84 : 0.78,
    source,
    catalogProduct,
    [{ source, product }],
    diagnostics,
  );
};

const lookupGoUpc = async (
  barcode: string,
  apiKey: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const source = "go_upc";
  const response = await fetch(
    `https://go-upc.com/api/v1/code/${encodeURIComponent(barcode)}`,
    {
      headers: {
        "User-Agent": "mvp-app-barcode-resolver/1.0",
        "Authorization": `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(7000),
    },
  );

  logSourceHttpStatus(source, barcode, response.status, { ok: response.ok }, diagnostics);
  if (!response.ok) return null;

  const json = await response.json();
  const product = json?.product || null;
  const productName = firstText(product?.name, product?.title);
  if (!isConfidentName(productName)) return null;

  const size = parseExternalSize(product?.size, product?.description, product?.name);
  const catalogProduct = normalizeExternalProduct(barcode, {
    product_name: productName,
    brand: firstText(product?.brand),
    category: firstText(product?.category),
    ...size,
    quantity: size.size_value ? "1" : size.quantity,
    image_url: firstSafeImageUrl(product?.imageUrl, product?.image_url, product?.images),
    verified_image_url: firstSafeImageUrl(product?.imageUrl, product?.image_url, product?.images),
  });
  if (!catalogProduct) return null;

  if (isBlockedRestaurantBarcodeCandidate(catalogProduct)) {
    rejectRestaurantCandidate("go_upc", barcode, catalogProduct, diagnostics);
    return null;
  }

  return foundResponse(
    barcode,
    catalogProduct.size_value ? 0.84 : 0.78,
    source,
    catalogProduct,
    [{ source, product }],
    diagnostics,
  );
};

const lookupConfiguredExternalProvider = async (
  barcode: string,
  diagnostics: ResolverDiagnostics | null = null,
) => {
  const provider = getConfiguredExternalProvider();
  if (!provider) return null;

  if (provider.source === "upcitemdb") {
    return lookupUpcItemDb(barcode, provider.apiKey, diagnostics);
  }
  if (provider.source === "barcode_lookup") {
    return lookupBarcodeLookup(barcode, provider.apiKey, diagnostics);
  }
  return lookupGoUpc(barcode, provider.apiKey, diagnostics);
};

// Test barcode:
// 016000125933
// Expected:
// Cinnamon Toast Crunch Breakfast Cereal / General Mills / 16.8 oz

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return notFoundResponse("method_not_allowed");
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return notFoundResponse("invalid_json");
  }

  const receivedBarcode = cleanText(body?.barcode);
  const normalizedBarcode = receivedBarcode.replace(/\D/g, "");
  const wantsDebug = Boolean(body?.debug);
  const barcodeCandidates = buildBarcodeCandidates(body?.barcode);
  const diagnostics: ResolverDiagnostics | null = wantsDebug
    ? {
        receivedBarcode,
        normalizedBarcode,
        candidates: barcodeCandidates,
        sourceAttempts: [],
        sourceHttpStatuses: [],
        sourceMisses: [],
      }
    : null;

  console.log("BARCODE_RESOLVER_RECEIVED", { barcode: receivedBarcode, debug: wantsDebug });

  if (barcodeCandidates.length === 0) {
    if (diagnostics) diagnostics.finalReason = "invalid_barcode";
    return notFoundResponse("invalid_barcode", diagnostics);
  }

  console.log("BARCODE_RESOLVER_START", { barcode: receivedBarcode });
  console.log("BARCODE_RESOLVER_CANDIDATES", { candidates: barcodeCandidates });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = supabaseUrl && supabaseServiceRoleKey
    ? createClient(supabaseUrl, supabaseServiceRoleKey)
    : null;

  for (const barcode of barcodeCandidates) {
    if (supabase) {
      logSourceAttempt(diagnostics, "catalog_products", barcode);
      console.log("BARCODE_RESOLVER_CATALOG_START", { barcode });
      try {
        const catalogResult = await lookupCatalogProducts(supabase, barcode, diagnostics);
        if (catalogResult) {
          console.log("BARCODE_RESOLVER_CATALOG_FOUND", { barcode });
          logSourceFound("catalog_products", barcode);
          console.log("BARCODE_RESOLVER_FOUND", { barcode, source: catalogResult.source });
          if (diagnostics) diagnostics.finalReason = "found_catalog_products";
          return jsonResponse(catalogResult);
        }
        console.log("BARCODE_RESOLVER_CATALOG_MISS", { barcode });
        logSourceMiss("catalog_products", barcode, { reason: "no_confident_row" }, diagnostics);
      } catch (err) {
        console.error("BARCODE_RESOLVER_CATALOG_ERROR", { barcode, error: errorMessage(err) });
        logSourceMiss("catalog_products", barcode, { reason: "query_error" }, diagnostics);
      }

      logSourceAttempt(diagnostics, "product_locations", barcode);
      console.log("BARCODE_RESOLVER_PRODUCT_LOCATIONS_START", { barcode });
      try {
        const locationResult = await lookupProductLocations(supabase, barcode, diagnostics);
        if (locationResult) {
          console.log("BARCODE_RESOLVER_PRODUCT_LOCATIONS_FOUND", { barcode });
          logSourceFound("product_locations", barcode);
          console.log("BARCODE_RESOLVER_FOUND", { barcode, source: locationResult.source });
          if (diagnostics) diagnostics.finalReason = "found_product_locations";
          return jsonResponse(locationResult);
        }
        console.log("BARCODE_RESOLVER_PRODUCT_LOCATIONS_MISS", { barcode });
        logSourceMiss("product_locations", barcode, { reason: "no_confident_row" }, diagnostics);
      } catch (err) {
        console.error("BARCODE_RESOLVER_PRODUCT_LOCATIONS_ERROR", { barcode, error: errorMessage(err) });
        logSourceMiss("product_locations", barcode, { reason: "query_error" }, diagnostics);
      }
    }

    logSourceAttempt(diagnostics, "open_food_facts", barcode);
    try {
      console.log("BARCODE_RESOLVER_OPEN_FOOD_FACTS_START", { barcode });
      const offResult = await lookupOpenFoodFacts(barcode, diagnostics);
      if (offResult && offResult.confidence >= 0.72) {
        console.log("BARCODE_RESOLVER_OPEN_FOOD_FACTS_FOUND", { barcode });
        logSourceFound("open_food_facts", barcode, { confidence: offResult.confidence });
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: offResult.source });
        if (diagnostics) diagnostics.finalReason = "found_open_food_facts";
        return jsonResponse(offResult);
      }
      console.log("BARCODE_RESOLVER_OPEN_FOOD_FACTS_MISS", { barcode });
      logSourceMiss("open_food_facts", barcode, { reason: "no_confident_product" }, diagnostics);
    } catch (err) {
      console.error("BARCODE_RESOLVER_OPEN_FOOD_FACTS_ERROR", { barcode, error: errorMessage(err) });
      logSourceMiss("open_food_facts", barcode, { reason: "lookup_error" }, diagnostics);
    }

    logSourceAttempt(diagnostics, "upcitemdb", barcode);
    const upcItemDbResult = await lookupUpcItemDbFallback(barcode, diagnostics);
    if (upcItemDbResult) {
      logSourceFound("upcitemdb", barcode, { confidence: upcItemDbResult.confidence });
      console.log("BARCODE_RESOLVER_FOUND", { barcode, source: upcItemDbResult.source });
      if (diagnostics) diagnostics.finalReason = "found_upcitemdb";
      return jsonResponse(upcItemDbResult);
    }
  }

  if (diagnostics && !diagnostics.upcitemdbMode) {
    diagnostics.upcitemdbMode = "skipped";
  }

  if (diagnostics) diagnostics.finalReason = "not_found_or_low_confidence";
  console.log("BARCODE_RESOLVER_NOT_FOUND", { candidates: barcodeCandidates });
  console.log("BARCODE_RESOLVER_NOT_FOUND_FINAL", {
    receivedBarcode,
    candidates: barcodeCandidates,
    reason: "not_found_or_low_confidence",
  });
  return notFoundResponse("not_found_or_low_confidence", diagnostics);
});
