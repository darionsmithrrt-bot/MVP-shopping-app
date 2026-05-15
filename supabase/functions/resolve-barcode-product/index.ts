import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ─────────────────────────────────────────────────────────────────────────────
// resolve-barcode-product
//
// Accepts { barcode: "0037000962601" }
// Priority:
//   1. catalog_products (short-circuit if already stored)
//   2. product_locations crowd-sourced product fields
//   3. Open Food Facts (free, no API key required)
//   4. Optional OpenAI normalization for noisy names
//
// Returns { found: true, product_name, brand, ... } or { found: false }
// ─────────────────────────────────────────────────────────────────────────────

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

// ── Validation ────────────────────────────────────────────────────────────────

function validateBarcode(raw: unknown): string | null {
  const b = String(raw ?? "").trim().replace(/\s+/g, "");
  return /^\d{8,14}$/.test(b) ? b : null;
}

// ── Size parser ───────────────────────────────────────────────────────────────
// Handles Open Food Facts quantity strings like "500 g", "16 fl oz", "2 lb"

function parseSizeFromQuantityString(quantity: string): {
  size_value: string;
  size_unit: string;
  display_size: string;
} {
  if (!quantity) return { size_value: "", size_unit: "", display_size: "" };
  const cleaned = quantity.trim();

  // Match: optional number, space, unit (including multi-word like "fl oz")
  const match = cleaned.match(/^([\d.,]+)\s*([a-zA-Z][a-zA-Z .]*)$/);
  if (match) {
    const value = match[1].replace(",", ".").trim();
    const unit = match[2].trim().toLowerCase().replace(/\.$/, "");
    return { size_value: value, size_unit: unit, display_size: `${value} ${unit}` };
  }

  return { size_value: "", size_unit: "", display_size: cleaned };
}

// ── Title case helper ─────────────────────────────────────────────────────────

function toTitleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function normalizeDisplayName(raw: string): string {
  if (!raw) return "";
  const isAllCaps = raw === raw.toUpperCase() && /[A-Z]/.test(raw);
  return isAllCaps ? toTitleCase(raw) : raw;
}

// ── Open Food Facts ───────────────────────────────────────────────────────────

interface OFFProduct {
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  quantity?: string;
  image_front_url?: string;
  image_url?: string;
}

interface OFFLookupResult {
  product_name: string;
  brand: string;
  category: string;
  size_value: string;
  size_unit: string;
  display_size: string;
  verified_image_url: string | null;
  confidence: number;
}

async function lookupOpenFoodFacts(barcode: string): Promise<OFFLookupResult | null> {
  try {
    const url = `https://world.openfoodfacts.org/api/v0/product/${encodeURIComponent(barcode)}.json`;
    console.log("BARCODE_RESOLVER: Calling Open Food Facts", { barcode });

    const resp = await fetch(url, {
      headers: { "User-Agent": "mvp-barcode-resolver/1.0 (contact@mvp-app.io)" },
      signal: AbortSignal.timeout(5000),
    });

    if (!resp.ok) {
      console.warn("BARCODE_RESOLVER: OFF non-ok response", { status: resp.status });
      return null;
    }

    const json = await resp.json() as { status: number; product?: OFFProduct };

    if (!json || json.status !== 1 || !json.product) {
      console.log("BARCODE_RESOLVER: OFF product not found", { barcode });
      return null;
    }

    const p = json.product;

    // Product name
    const rawName = String(p.product_name_en || p.product_name || "").trim();
    if (!rawName) return null;
    const product_name = normalizeDisplayName(rawName);

    // Brand (can be comma-separated; take first)
    const rawBrands = String(p.brands || "").trim();
    const brand = normalizeDisplayName(rawBrands.split(",")[0].trim());

    // Category: prefer short en: tags
    let category = "";
    if (Array.isArray(p.categories_tags)) {
      const enTags = (p.categories_tags as string[])
        .filter((t) => t.startsWith("en:"))
        .map((t) => t.replace("en:", "").replace(/-/g, " "))
        .filter((t) => t.length > 2 && t.length < 30);
      if (enTags.length > 0) category = enTags[0];
    }
    if (!category && p.categories) {
      const firstCat = String(p.categories).split(",")[0].trim();
      if (firstCat.length > 2 && firstCat.length < 30) category = firstCat;
    }

    // Size from quantity string
    const quantityStr = String(p.quantity || "").trim();
    const sizeData = quantityStr
      ? parseSizeFromQuantityString(quantityStr)
      : { size_value: "", size_unit: "", display_size: "" };

    // Image (front preferred)
    const imageCandidate = p.image_front_url || p.image_url || null;
    const verified_image_url =
      typeof imageCandidate === "string" && imageCandidate.startsWith("https://")
        ? imageCandidate
        : null;

    // Confidence scoring
    let confidence = 0.60;
    if (product_name && brand) confidence = 0.80;
    if (product_name && brand && sizeData.size_value) confidence = 0.87;
    if (product_name && brand && sizeData.size_value && verified_image_url) confidence = 0.90;

    console.log("BARCODE_RESOLVER: OFF result", { barcode, product_name, brand, confidence });

    return {
      product_name,
      brand,
      category,
      size_value: sizeData.size_value,
      size_unit: sizeData.size_unit,
      display_size: sizeData.display_size,
      verified_image_url,
      confidence,
    };
  } catch (err) {
    console.warn(
      "BARCODE_RESOLVER: OFF lookup failed",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

// ── Optional OpenAI normalization ─────────────────────────────────────────────
// Only called when product name is clearly noisy (all-caps, long, abbreviations)

async function normalizeWithOpenAI(
  rawProductName: string,
  rawBrand: string,
  rawCategory: string,
  barcode: string,
): Promise<{ product_name: string; brand: string; category: string } | null> {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return null;

  const isNoisy =
    rawProductName === rawProductName.toUpperCase() ||
    rawProductName.length > 60 ||
    /\b\d+CT\b|\bPK\b|\bOZ\b/i.test(rawProductName);

  if (!isNoisy) return null;

  try {
    const prompt = `Clean and normalize this grocery product name for display in a consumer app.
Input: product_name="${rawProductName}", brand="${rawBrand}", category="${rawCategory}", barcode="${barcode}"
Return ONLY valid JSON:
{
  "product_name": "clean consumer-facing product name, title case, brand-first",
  "brand": "brand name, title case",
  "category": "simple category like dairy, produce, frozen, etc."
}
Rules:
- product_name must start with the brand if brand is known
- Remove size/count from product_name unless it is part of the product identity
- Use title case
- Keep it short (max 6 words)
- Do not invent data not present in the input`;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        temperature: 0,
        max_tokens: 150,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) return null;

    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;

    const parsed = JSON.parse(content) as Record<string, unknown>;
    if (!parsed?.product_name) return null;

    return {
      product_name: String(parsed.product_name).trim(),
      brand: String(parsed.brand || rawBrand).trim(),
      category: String(parsed.category || rawCategory).trim(),
    };
  } catch (err) {
    console.warn(
      "BARCODE_RESOLVER: OpenAI normalization failed",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

// ── Main handler ──────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const rawBarcode = (body as Record<string, unknown>)?.barcode;
  const barcode = validateBarcode(rawBarcode);

  if (!barcode) {
    return jsonResponse(
      { error: "Invalid barcode. Must be 8-14 digits." },
      400,
    );
  }

  console.log("BARCODE_RESOLVER_START", { barcode });

  // ── Step 1: Check catalog_products ─────────────────────────────────────────
  if (supabaseUrl && supabaseServiceRoleKey) {
    try {
      const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);
      const { data: catalogRow } = await supabase
        .from("catalog_products")
        .select(
          "id, barcode, product_name, brand, category, size_value, size_unit, verified_image_url, image_url, source",
        )
        .eq("barcode", barcode)
        .maybeSingle();

      if (catalogRow?.product_name) {
        console.log("BARCODE_RESOLVER_FOUND", { barcode, source: "catalog" });
        return jsonResponse({
          found: true,
          barcode,
          product_name: catalogRow.product_name,
          brand: catalogRow.brand || "",
          category: catalogRow.category || "",
          size_value: catalogRow.size_value || "",
          size_unit: catalogRow.size_unit || "",
          display_size:
            catalogRow.size_value && catalogRow.size_unit
              ? `${catalogRow.size_value} ${catalogRow.size_unit}`
              : "",
          verified_image_url:
            catalogRow.verified_image_url || catalogRow.image_url || null,
          confidence: 0.95,
          source: "catalog",
        });
      }
    } catch (dbErr) {
      console.warn("BARCODE_RESOLVER: catalog_products check failed", dbErr);
    }
  }

  // ── Step 2: Check product_locations for crowd-sourced product data ──────────
  let crowdSourcedData: { product_name: string; brand: string; category: string } | null = null;
  if (supabaseUrl && supabaseServiceRoleKey) {
    try {
      const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);
      const { data: locationRows } = await supabase
        .from("product_locations")
        .select("product_name, brand, category, confidence_score")
        .eq("barcode", barcode)
        .not("product_name", "is", null)
        .order("confidence_score", { ascending: false })
        .limit(1);

      if (locationRows && locationRows.length > 0) {
        const best = locationRows[0] as {
          product_name: string;
          brand?: string;
          category?: string;
          confidence_score?: number;
        };
        if (best?.product_name) {
          crowdSourcedData = {
            product_name: best.product_name,
            brand: best.brand || "",
            category: best.category || "",
          };
          console.log("BARCODE_RESOLVER: Found crowd-sourced data in product_locations", { barcode });
        }
      }
    } catch (dbErr) {
      console.warn("BARCODE_RESOLVER: product_locations check failed", dbErr);
    }
  }

  // ── Step 3: Call Open Food Facts ────────────────────────────────────────────
  const offResult = await lookupOpenFoodFacts(barcode);

  if (!offResult && !crowdSourcedData) {
    console.log("BARCODE_RESOLVER_NOT_FOUND", { barcode, reason: "not_found_in_any_source" });
    return jsonResponse({ found: false, reason: "not_found_or_low_confidence" });
  }

  // Merge: prefer OFF data, fill gaps from crowd-sourced
  let finalProductName = offResult?.product_name || crowdSourcedData?.product_name || "";
  let finalBrand = offResult?.brand || crowdSourcedData?.brand || "";
  let finalCategory = offResult?.category || crowdSourcedData?.category || "";
  const finalSizeValue = offResult?.size_value || "";
  const finalSizeUnit = offResult?.size_unit || "";
  const finalDisplaySize = offResult?.display_size || "";
  const finalImageUrl = offResult?.verified_image_url || null;
  let finalConfidence = offResult?.confidence ?? 0.65;

  // Small confidence boost when crowd-sourced name aligns with OFF result
  if (crowdSourcedData && offResult && crowdSourcedData.product_name === finalProductName) {
    finalConfidence = Math.min(1.0, finalConfidence + 0.05);
  }

  // Guard: reject if below confidence threshold or name is missing
  if (finalConfidence < 0.65 || !finalProductName) {
    console.log("BARCODE_RESOLVER_NOT_FOUND", {
      barcode,
      reason: "low_confidence",
      confidence: finalConfidence,
    });
    return jsonResponse({ found: false, reason: "not_found_or_low_confidence" });
  }

  // ── Step 4: Optional OpenAI normalization for messy names ──────────────────
  const aiNormalized = await normalizeWithOpenAI(
    finalProductName,
    finalBrand,
    finalCategory,
    barcode,
  );
  if (aiNormalized) {
    finalProductName = aiNormalized.product_name || finalProductName;
    finalBrand = aiNormalized.brand || finalBrand;
    finalCategory = aiNormalized.category || finalCategory;
    finalConfidence = Math.min(1.0, finalConfidence + 0.03);
  }

  console.log("BARCODE_RESOLVER_FOUND", {
    barcode,
    product_name: finalProductName,
    brand: finalBrand,
    confidence: finalConfidence,
  });

  return jsonResponse({
    found: true,
    barcode,
    product_name: finalProductName,
    brand: finalBrand,
    category: finalCategory,
    size_value: finalSizeValue,
    size_unit: finalSizeUnit,
    display_size: finalDisplaySize,
    verified_image_url: finalImageUrl,
    confidence: finalConfidence,
    source: "barcode_lookup",
  });
});
