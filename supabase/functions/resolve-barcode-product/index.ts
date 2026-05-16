import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ResolverSource = "catalog_products" | "product_locations" | "open_food_facts";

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

const normalizeBarcode = (value: unknown) => {
  const barcode = cleanText(value);
  return /^\d{8,14}$/.test(barcode) ? barcode : "";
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
  confidence: number,
  source: ResolverSource,
  catalogProduct: CatalogProduct,
  rawSources: unknown[],
) => ({
  found: true,
  barcode,
  confidence,
  source,
  catalog_product: catalogProduct,
  raw_sources: rawSources,
});

const notFoundResponse = (reason = "not_found_or_low_confidence") =>
  jsonResponse({ found: false, reason });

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
) => {
  const { data, error } = await supabase
    .from("catalog_products")
    .select("barcode, product_name, brand, category, size_value, size_unit, quantity, image_url, verified_image_url, source")
    .eq("barcode", barcode)
    .maybeSingle();

  if (error) throw error;
  if (!data || !isConfidentName(data.product_name)) return null;

  const fallbackSize = parseSize(data.quantity || [data.size_value, data.size_unit].filter(Boolean).join(" "));
  return foundResponse(
    barcode,
    0.95,
    "catalog_products",
    makeCatalogProduct(barcode, {
      product_name: data.product_name,
      brand: data.brand || "",
      category: data.category || "",
      size_value: data.size_value || fallbackSize.size_value,
      size_unit: data.size_unit || fallbackSize.size_unit,
      quantity: data.quantity || fallbackSize.quantity,
      display_size: fallbackSize.display_size,
      image_url: data.image_url || "",
      verified_image_url: data.verified_image_url || "",
    }),
    [{ source: "catalog_products", row: data }],
  );
};

const lookupProductLocations = async (
  supabase: ReturnType<typeof createClient>,
  barcode: string,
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

  return foundResponse(
    barcode,
    0.82,
    "product_locations",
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
  const response = await fetch(
    `https://world.openfoodfacts.org/api/v0/product/${encodeURIComponent(barcode)}.json`,
    {
      headers: { "User-Agent": "mvp-app-barcode-resolver/1.0" },
      signal: AbortSignal.timeout(6000),
    },
  );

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
  const size = parseSize(product?.quantity);
  const imageUrl = safeImageUrl(product?.image_front_url || product?.image_url);
  const confidence = brand && size.size_value ? 0.88 : brand ? 0.82 : 0.72;

  return foundResponse(
    barcode,
    confidence,
    "open_food_facts",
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

  const barcode = normalizeBarcode(body?.barcode);
  if (!barcode) {
    return notFoundResponse("invalid_barcode");
  }

  console.log("BARCODE_RESOLVER_START", { barcode });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = supabaseUrl && supabaseServiceRoleKey
    ? createClient(supabaseUrl, supabaseServiceRoleKey)
    : null;

  try {
    if (supabase) {
      const catalogResult = await lookupCatalogProducts(supabase, barcode);
      if (catalogResult) {
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: catalogResult.source });
        return jsonResponse(catalogResult);
      }

      const locationResult = await lookupProductLocations(supabase, barcode);
      if (locationResult) {
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: locationResult.source });
        return jsonResponse(locationResult);
      }
    }

    const offResult = await lookupOpenFoodFacts(barcode);
    if (offResult && offResult.confidence >= 0.72) {
      console.log("BARCODE_RESOLVER_FOUND", { barcode, source: offResult.source });
      return jsonResponse(offResult);
    }

    console.log("BARCODE_RESOLVER_NOT_FOUND", { barcode });
    return notFoundResponse();
  } catch (err) {
    console.error("BARCODE_RESOLVER_ERROR", err);
    return notFoundResponse();
  }
});
