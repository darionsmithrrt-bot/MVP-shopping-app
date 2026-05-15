import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ResolverSource =
  | "open_food_facts"
  | "upcitemdb"
  | "barcode_lookup"
  | "go_upc"
  | "product_locations"
  | "catalog_products";

type CatalogProduct = {
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  size_value: string;
  size_unit: string;
  quantity: string;
  display_size: string;
  image_url: string;
  verified_image_url: string;
  source: "barcode_resolver";
};

type LookupResult = {
  found: true;
  barcode: string;
  confidence: number;
  source: ResolverSource;
  catalog_product: CatalogProduct;
  raw_sources: unknown[];
};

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
  const hasLetters = /[A-Za-z]/.test(text);
  return hasLetters && text === text.toUpperCase() ? toTitleCase(text) : text;
};

const isWeakProductName = (value: unknown) => {
  const normalized = cleanText(value).toLowerCase();
  return ["", "unknown product", "review needed", "product", "item", "n/a", "na"].includes(normalized);
};

const isConfidentName = (value: unknown) => {
  const text = cleanText(value);
  if (isWeakProductName(text) || text.length < 3) return false;
  return /[A-Za-z]/.test(text);
};

const normalizeBarcode = (value: unknown) => {
  const barcode = cleanText(value);
  return /^\d{8,14}$/.test(barcode) ? barcode : "";
};

const normalizeUnit = (value: string) => {
  const unit = value.trim().toLowerCase().replace(/\./g, "");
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
  if (!text) {
    return { size_value: "", size_unit: "", quantity: "", display_size: "" };
  }

  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(fl\s*oz|fluid\s*oz|oz|ounces?|lbs?|pounds?|kg|g|grams?|ml|liters?|litres?|l|ct|count|pk|pack)\b/i);
  if (!match) {
    return { size_value: "", size_unit: "", quantity: text, display_size: text };
  }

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

const safeImageUrl = (value: unknown) => {
  const text = cleanText(value);
  return /^https?:\/\//i.test(text) ? text : "";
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
  display_size: cleanText(fields.display_size),
  image_url: safeImageUrl(fields.image_url),
  verified_image_url: safeImageUrl(fields.verified_image_url),
  source: "barcode_resolver",
});

const foundResponse = (
  barcode: string,
  source: ResolverSource,
  confidence: number,
  catalogProduct: CatalogProduct,
  rawSources: unknown[],
): LookupResult => ({
  found: true,
  barcode,
  confidence,
  source,
  catalog_product: catalogProduct,
  raw_sources: rawSources,
});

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

const lookupCatalogProduct = async (supabase: ReturnType<typeof createClient>, barcode: string) => {
  const { data, error } = await supabase
    .from("catalog_products")
    .select("barcode, product_name, brand, category, size_value, size_unit, quantity, image_url, verified_image_url, source")
    .eq("barcode", barcode)
    .maybeSingle();

  if (error) throw error;
  if (!data || !isConfidentName(data.product_name)) return null;

  const size = parseSize(data.quantity || [data.size_value, data.size_unit].filter(Boolean).join(" "));
  return foundResponse(
    barcode,
    "catalog_products",
    0.95,
    makeCatalogProduct(barcode, {
      product_name: data.product_name,
      brand: data.brand || "",
      category: data.category || "",
      size_value: data.size_value || size.size_value,
      size_unit: data.size_unit || size.size_unit,
      quantity: data.quantity || size.quantity,
      display_size: size.display_size,
      image_url: data.image_url || "",
      verified_image_url: data.verified_image_url || "",
    }),
    [{ source: "catalog_products", row: data }],
  );
};

const lookupProductLocations = async (supabase: ReturnType<typeof createClient>, barcode: string) => {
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

  const displaySize = cleanText(row.display_size) || [row.size_value, row.size_unit].map(cleanText).filter(Boolean).join(" ");
  return foundResponse(
    barcode,
    "product_locations",
    0.82,
    makeCatalogProduct(barcode, {
      product_name: String(row.product_name || ""),
      brand: String(row.brand || ""),
      category: String(row.category || ""),
      size_value: String(row.size_value || ""),
      size_unit: String(row.size_unit || ""),
      quantity: displaySize,
      display_size: displaySize,
    }),
    [{ source: "product_locations", row }],
  );
};

const lookupOpenFoodFacts = async (barcode: string) => {
  const response = await fetch(`https://world.openfoodfacts.org/api/v0/product/${encodeURIComponent(barcode)}.json`, {
    headers: { "User-Agent": "mvp-app-barcode-resolver/1.0" },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;

  const json = await response.json();
  const product = json?.status === 1 ? json?.product : null;
  const productName = firstText(product?.product_name_en, product?.product_name);
  if (!isConfidentName(productName)) return null;

  const brand = firstText(String(product?.brands || "").split(",")[0]);
  const category =
    Array.isArray(product?.categories_tags)
      ? firstText(
          ...product.categories_tags
            .filter((tag: string) => String(tag).startsWith("en:"))
            .map((tag: string) => String(tag).replace(/^en:/, "").replace(/-/g, " ")),
          product?.categories,
        )
      : firstText(product?.categories);
  const size = parseSize(product?.quantity);
  const imageUrl = safeImageUrl(product?.image_front_url || product?.image_url);
  const confidence = brand && size.size_value ? 0.88 : brand ? 0.82 : 0.72;

  return foundResponse(
    barcode,
    "open_food_facts",
    confidence,
    makeCatalogProduct(barcode, {
      product_name: productName,
      brand,
      category,
      ...size,
      verified_image_url: imageUrl,
    }),
    [{ source: "open_food_facts", product }],
  );
};

const lookupUpcItemDb = async (barcode: string) => {
  const apiKey = Deno.env.get("UPCITEMDB_API_KEY");
  if (!apiKey) return null;

  const response = await fetch(`https://api.upcitemdb.com/prod/v1/lookup?upc=${encodeURIComponent(barcode)}`, {
    headers: { user_key: apiKey, key_type: "3scale" },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;

  const json = await response.json();
  const item = Array.isArray(json?.items) ? json.items[0] : null;
  const productName = firstText(item?.title);
  if (!isConfidentName(productName)) return null;

  const size = parseSize(item?.size);
  const imageUrl = safeImageUrl(Array.isArray(item?.images) ? item.images[0] : "");
  const brand = firstText(item?.brand);
  return foundResponse(
    barcode,
    "upcitemdb",
    brand ? 0.84 : 0.74,
    makeCatalogProduct(barcode, {
      product_name: productName,
      brand,
      category: firstText(item?.category),
      ...size,
      verified_image_url: imageUrl,
    }),
    [{ source: "upcitemdb", item }],
  );
};

const lookupBarcodeLookup = async (barcode: string) => {
  const apiKey = Deno.env.get("BARCODE_LOOKUP_API_KEY");
  if (!apiKey) return null;

  const url = `https://api.barcodelookup.com/v3/products?barcode=${encodeURIComponent(barcode)}&formatted=y&key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) return null;

  const json = await response.json();
  const product = Array.isArray(json?.products) ? json.products[0] : null;
  const productName = firstText(product?.title, product?.product_name);
  if (!isConfidentName(productName)) return null;

  const size = parseSize(firstText(product?.size, product?.description));
  const imageUrl = safeImageUrl(Array.isArray(product?.images) ? product.images[0] : product?.image);
  const brand = firstText(product?.brand, product?.manufacturer);
  return foundResponse(
    barcode,
    "barcode_lookup",
    brand ? 0.84 : 0.74,
    makeCatalogProduct(barcode, {
      product_name: productName,
      brand,
      category: firstText(product?.category),
      ...size,
      verified_image_url: imageUrl,
    }),
    [{ source: "barcode_lookup", product }],
  );
};

const lookupGoUpc = async (barcode: string) => {
  const apiKey = Deno.env.get("GO_UPC_API_KEY");
  if (!apiKey) return null;

  const response = await fetch(`https://go-upc.com/api/v1/code/${encodeURIComponent(barcode)}?key=${encodeURIComponent(apiKey)}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;

  const json = await response.json();
  const product = json?.product;
  const productName = firstText(product?.name, product?.title);
  if (!isConfidentName(productName)) return null;

  const size = parseSize(firstText(product?.size, product?.description));
  const brand = firstText(product?.brand);
  return foundResponse(
    barcode,
    "go_upc",
    brand ? 0.84 : 0.74,
    makeCatalogProduct(barcode, {
      product_name: productName,
      brand,
      category: firstText(product?.category),
      ...size,
      verified_image_url: safeImageUrl(product?.imageUrl || product?.image_url),
    }),
    [{ source: "go_upc", product }],
  );
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  const barcode = normalizeBarcode(body?.barcode);
  if (!barcode) {
    return jsonResponse({ error: "invalid_barcode", message: "Barcode must be 8 to 14 digits." }, 400);
  }

  console.log("BARCODE_RESOLVER_START", { barcode });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = supabaseUrl && supabaseServiceRoleKey
    ? createClient(supabaseUrl, supabaseServiceRoleKey)
    : null;

  try {
    if (supabase) {
      const catalogResult = await lookupCatalogProduct(supabase, barcode);
      if (catalogResult) {
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: catalogResult.source, confidence: catalogResult.confidence });
        return jsonResponse(catalogResult);
      }

      const locationResult = await lookupProductLocations(supabase, barcode);
      if (locationResult) {
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: locationResult.source, confidence: locationResult.confidence });
        return jsonResponse(locationResult);
      }
    }

    const externalLookups = [
      lookupOpenFoodFacts,
      lookupUpcItemDb,
      lookupBarcodeLookup,
      lookupGoUpc,
    ];

    for (const lookup of externalLookups) {
      try {
        const result = await lookup(barcode);
        if (result && result.confidence >= 0.72 && isConfidentName(result.catalog_product.product_name)) {
          console.log("BARCODE_RESOLVER_FOUND", { barcode, source: result.source, confidence: result.confidence });
          return jsonResponse(result);
        }
      } catch (err) {
        console.warn("BARCODE_RESOLVER_LOOKUP_ERROR", {
          barcode,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    console.log("BARCODE_RESOLVER_NOT_FOUND", { barcode });
    return jsonResponse({ found: false, reason: "not_found_or_low_confidence" });
  } catch (err) {
    console.error("BARCODE_RESOLVER_ERROR", err);
    return jsonResponse({ found: false, reason: "not_found_or_low_confidence" });
  }
});
