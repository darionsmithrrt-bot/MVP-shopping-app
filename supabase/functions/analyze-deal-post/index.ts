import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type DealKind = "item_sale" | "promotion" | "price_drop" | "clearance" | "unknown";
type DealScope = "item_specific" | "brand" | "category" | "storewide" | "unknown";
type PromotionType =
  | "bogo"
  | "multibuy"
  | "percent_off"
  | "dollars_off"
  | "coupon"
  | "loyalty_price"
  | "spend_threshold"
  | "category_sale"
  | "brand_promotion"
  | "storewide"
  | "clearance"
  | "unknown";

type DealPostAnalysis = {
  deal_kind: DealKind;
  deal_scope: DealScope;
  promotion_type: PromotionType;
  product_name: string | null;
  brand: string | null;
  category: string | null;
  sale_price: number | null;
  regular_price: number | null;
  unit_price: number | null;
  price_type: string;
  discount_percent: number | null;
  discount_amount: number | null;
  buy_quantity: number | null;
  get_quantity: number | null;
  bundle_quantity: number | null;
  bundle_price: number | null;
  minimum_spend: number | null;
  limit_quantity: number | null;
  sale_terms: string | null;
  requires_loyalty_card: boolean;
  coupon_required: boolean;
  digital_coupon_required: boolean;
  starts_at: string | null;
  ends_at: string | null;
  expires_at: string | null;
  confidence: number;
  raw_text: string;
  display_title: string;
  display_subtitle: string;
  warnings: string[];
  needs_review: boolean;
};

type InputPayload = {
  imageUrl?: string;
  optionalBarcode?: string;
  selectedStore?: {
    id?: string;
    name?: string;
    address?: string;
  };
  existingVisionText?: string;
  debug?: boolean;
};

type GoogleVisionResponse = {
  responses?: Array<{
    textAnnotations?: Array<{ description?: string }>;
    error?: { message?: string };
  }>;
};

const DEAL_KIND_VALUES: DealKind[] = ["item_sale", "promotion", "price_drop", "clearance", "unknown"];
const DEAL_SCOPE_VALUES: DealScope[] = ["item_specific", "brand", "category", "storewide", "unknown"];
const PROMOTION_TYPE_VALUES: PromotionType[] = [
  "bogo",
  "multibuy",
  "percent_off",
  "dollars_off",
  "coupon",
  "loyalty_price",
  "spend_threshold",
  "category_sale",
  "brand_promotion",
  "storewide",
  "clearance",
  "unknown",
];

const DEFAULT_RESULT: DealPostAnalysis = {
  deal_kind: "unknown",
  deal_scope: "unknown",
  promotion_type: "unknown",
  product_name: null,
  brand: null,
  category: null,
  sale_price: null,
  regular_price: null,
  unit_price: null,
  price_type: "each",
  discount_percent: null,
  discount_amount: null,
  buy_quantity: null,
  get_quantity: null,
  bundle_quantity: null,
  bundle_price: null,
  minimum_spend: null,
  limit_quantity: null,
  sale_terms: null,
  requires_loyalty_card: false,
  coupon_required: false,
  digital_coupon_required: false,
  starts_at: null,
  ends_at: null,
  expires_at: null,
  confidence: 0.5,
  raw_text: "",
  display_title: "Deal needs review",
  display_subtitle: "Check details before posting",
  warnings: ["Could not confidently classify deal from image."],
  needs_review: true,
};

const DEAL_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    deal_kind: { type: "string", enum: DEAL_KIND_VALUES },
    deal_scope: { type: "string", enum: DEAL_SCOPE_VALUES },
    promotion_type: { type: "string", enum: PROMOTION_TYPE_VALUES },
    product_name: { type: ["string", "null"] },
    brand: { type: ["string", "null"] },
    category: { type: ["string", "null"] },
    sale_price: { type: ["number", "null"] },
    regular_price: { type: ["number", "null"] },
    unit_price: { type: ["number", "null"] },
    price_type: { type: "string" },
    discount_percent: { type: ["number", "null"] },
    discount_amount: { type: ["number", "null"] },
    buy_quantity: { type: ["number", "null"] },
    get_quantity: { type: ["number", "null"] },
    bundle_quantity: { type: ["number", "null"] },
    bundle_price: { type: ["number", "null"] },
    minimum_spend: { type: ["number", "null"] },
    limit_quantity: { type: ["number", "null"] },
    sale_terms: { type: ["string", "null"] },
    requires_loyalty_card: { type: "boolean" },
    coupon_required: { type: "boolean" },
    digital_coupon_required: { type: "boolean" },
    starts_at: { type: ["string", "null"] },
    ends_at: { type: ["string", "null"] },
    expires_at: { type: ["string", "null"] },
    confidence: { type: "number" },
    raw_text: { type: "string" },
    display_title: { type: "string" },
    display_subtitle: { type: "string" },
    warnings: { type: "array", items: { type: "string" } },
    needs_review: { type: "boolean" },
  },
  required: [
    "deal_kind",
    "deal_scope",
    "promotion_type",
    "product_name",
    "brand",
    "category",
    "sale_price",
    "regular_price",
    "unit_price",
    "price_type",
    "discount_percent",
    "discount_amount",
    "buy_quantity",
    "get_quantity",
    "bundle_quantity",
    "bundle_price",
    "minimum_spend",
    "limit_quantity",
    "sale_terms",
    "requires_loyalty_card",
    "coupon_required",
    "digital_coupon_required",
    "starts_at",
    "ends_at",
    "expires_at",
    "confidence",
    "raw_text",
    "display_title",
    "display_subtitle",
    "warnings",
    "needs_review",
  ],
};

const ANALYZE_DEAL_SYSTEM_PROMPT = `You analyze grocery/retail deal photos and return strict JSON only.

You must classify one deal record for user review before posting.
Never include prose, markdown, code fences, or extra keys.

Classification rules:
- One clear product + reduced price => deal_kind=item_sale and deal_scope=item_specific.
- "was/now", "save", markdown, or lower than regular => deal_kind=price_drop unless clearly broader promotion.
- "clearance", "closeout", "final markdown", "reduced to clear" => deal_kind=clearance and promotion_type=clearance.
- "BOGO", "buy one get one", "2 for", "3 for", "mix and match", "with card", "digital coupon", "spend X save Y", "% off", "$ off", "all [category]", "all [brand]", or storewide language => deal_kind=promotion.
- If sign applies to brand/category/storewide, deal_scope must not be item_specific.
- If loyalty required, requires_loyalty_card=true.
- If coupon required, set coupon_required or digital_coupon_required.
- Extract end date to ends_at and expires_at in ISO 8601 when possible.
- If uncertain, set deal_kind=unknown, confidence < 0.65, needs_review=true.

Output must exactly match schema.`;

const debugLog = (enabled: boolean, ...args: unknown[]) => {
  if (enabled) console.log("ANALYZE_DEAL_POST DEBUG:", ...args);
};

const parseNumber = (value: unknown): number | null => {
  if (value == null) return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[$,% ,]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Number(n.toFixed(2));
};

const normalizeConfidence = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0.5;
  const bounded = Math.max(0, Math.min(1, n));
  return Number(bounded.toFixed(4));
};

const cleanNullableText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return s ? s : null;
};

const toIsoDateOrNull = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s) return null;
  const direct = new Date(s);
  if (!Number.isNaN(direct.getTime())) return direct.toISOString();

  // MM/DD/YYYY or MM/DD/YY
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  let yyyy = Number(m[3]);
  if (yyyy < 100) yyyy += 2000;
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
};

const extractJsonObjectText = (raw: string): string => {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();

  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last !== -1 && last > first) {
    return cleaned.slice(first, last + 1);
  }
  return cleaned;
};

const extractModelText = (data: Record<string, unknown>): string => {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const output = Array.isArray(data.output) ? data.output : [];
  for (const item of output) {
    const itemObj = item as Record<string, unknown>;
    const content = Array.isArray(itemObj.content) ? itemObj.content : [];
    for (const part of content) {
      const partObj = part as Record<string, unknown>;
      if (typeof partObj.text === "string" && partObj.text.trim()) {
        return partObj.text.trim();
      }
    }
  }
  return "";
};

const inferDealFromText = (text: string): Partial<DealPostAnalysis> => {
  const t = text.toLowerCase();

  const hasClearance = /(clearance|closeout|final markdown|reduced to clear)/i.test(t);
  const hasBogo = /(bogo|buy\s+one\s+get\s+one|buy\s*1\s*get\s*1)/i.test(t);
  const hasMultiBuy = /\b(\d+)\s+for\s+\$?(\d+(?:\.\d{1,2})?)\b|mix\s+and\s+match/i.test(t);
  const hasPercentOff = /(\d{1,2})\s*%\s*off/i.test(t);
  const hasDollarsOff = /(save\s*\$\d+(?:\.\d{1,2})?|\$\d+(?:\.\d{1,2})?\s*off)/i.test(t);
  const hasSpendThreshold = /(spend\s*\$\d+(?:\.\d{1,2})?\s*(and|&)?\s*save\s*\$\d+(?:\.\d{1,2})?)/i.test(t);
  const hasWasNow = /(was\s*\$?\d|now\s*\$?\d|markdown|price\s*drop|reduced)/i.test(t);

  const cardRequired = /(with\s+card|loyalty|member\s+price|club\s+price)/i.test(t);
  const digitalCoupon = /(digital\s+coupon|e-?coupon|app\s+coupon)/i.test(t);
  const coupon = /(coupon\s+required|paper\s+coupon|manufacturer\s+coupon)/i.test(t);

  let deal_kind: DealKind = "unknown";
  let promotion_type: PromotionType = "unknown";
  let deal_scope: DealScope = "unknown";

  if (hasClearance) {
    deal_kind = "clearance";
    promotion_type = "clearance";
  } else if (hasBogo || hasMultiBuy || hasPercentOff || hasDollarsOff || hasSpendThreshold || cardRequired || digitalCoupon || coupon) {
    deal_kind = "promotion";
    if (hasBogo) promotion_type = "bogo";
    else if (hasMultiBuy) promotion_type = "multibuy";
    else if (hasPercentOff) promotion_type = "percent_off";
    else if (hasDollarsOff) promotion_type = "dollars_off";
    else if (hasSpendThreshold) promotion_type = "spend_threshold";
    else if (digitalCoupon || coupon) promotion_type = "coupon";
    else if (cardRequired) promotion_type = "loyalty_price";
  } else if (hasWasNow) {
    deal_kind = "price_drop";
  }

  const scopeStorewide = /\b(storewide|entire\s+store|all\s+items|all\s+departments)\b/i.test(t);
  const scopeCategory = /\b(all\s+[a-z]+\s+(products|items)|all\s+produce|all\s+dairy|all\s+snacks|all\s+beverages)\b/i.test(t);
  const scopeBrand = /\ball\s+([a-z0-9\-']+)\s+(brand|products|items)\b/i.test(t) || /\bby\s+([a-z0-9\-']+)\b/i.test(t);

  if (scopeStorewide) deal_scope = "storewide";
  else if (scopeCategory) deal_scope = "category";
  else if (scopeBrand) deal_scope = "brand";
  else if (deal_kind === "item_sale" || deal_kind === "price_drop") deal_scope = "item_specific";

  const prices = Array.from(text.matchAll(/\$(\d+(?:\.\d{1,2})?)/g)).map((m) => Number(m[1]));
  const sale_price = prices.length > 0 ? Number(prices[0].toFixed(2)) : null;
  const regular_price = prices.length > 1 ? Number(prices[1].toFixed(2)) : null;

  // Single clear product + reduced price signal heuristics
  if ((deal_kind === "unknown" || deal_kind === "price_drop") && sale_price != null && !scopeStorewide && !scopeCategory && !scopeBrand) {
    if (/\b(each|ea\.?|single|one\s+item)\b/i.test(t) || prices.length <= 2) {
      if (deal_kind === "unknown") deal_kind = "item_sale";
      if (deal_scope === "unknown") deal_scope = "item_specific";
    }
  }

  const warnings: string[] = [];
  if (deal_kind === "unknown") warnings.push("Deal type is uncertain from visible text.");

  return {
    deal_kind,
    deal_scope,
    promotion_type,
    sale_price,
    regular_price,
    requires_loyalty_card: cardRequired,
    coupon_required: coupon,
    digital_coupon_required: digitalCoupon,
    warnings,
  };
};

const deriveDisplay = (result: DealPostAnalysis): Pick<DealPostAnalysis, "display_title" | "display_subtitle"> => {
  const titleBase =
    result.product_name ??
    result.brand ??
    (result.deal_scope === "storewide" ? "Storewide deal" : "Deal offer");

  let subtitle = "Review details before posting";
  if (result.sale_price != null && result.regular_price != null) {
    subtitle = `$${result.sale_price.toFixed(2)} (was $${result.regular_price.toFixed(2)})`;
  } else if (result.sale_price != null) {
    subtitle = `$${result.sale_price.toFixed(2)} ${result.price_type}`;
  } else if (result.promotion_type === "bogo") {
    subtitle = "Buy one, get one offer";
  } else if (result.sale_terms) {
    subtitle = result.sale_terms;
  }

  return {
    display_title: String(titleBase).slice(0, 80),
    display_subtitle: String(subtitle).slice(0, 160),
  };
};

const extractEndsAtFromText = (text: string): string | null => {
  const m = text.match(/\b(ends?|exp(?:ires|\.)?)\s*(on)?\s*:?\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/i);
  if (!m) return null;
  return toIsoDateOrNull(m[3]);
};

const analyzeWithGoogleVision = async (imageUrl: string, debug: boolean): Promise<string> => {
  const apiKey = Deno.env.get("GOOGLE_CLOUD_VISION_API_KEY") || Deno.env.get("GOOGLE_API_KEY");
  if (!apiKey) {
    debugLog(debug, "No Google Vision key present; skipping OCR call");
    return "";
  }

  try {
    const requestBody = {
      requests: [
        {
          image: { source: { imageUri: imageUrl } },
          features: [{ type: "TEXT_DETECTION", maxResults: 20 }],
        },
      ],
    };

    const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });

    if (!res.ok) {
      debugLog(debug, "Google Vision OCR failed", { status: res.status });
      return "";
    }

    const data: GoogleVisionResponse = await res.json();
    const first = data.responses?.[0];
    if (!first || first.error) {
      debugLog(debug, "Google Vision OCR returned empty/error", first?.error?.message ?? "unknown");
      return "";
    }

    const full = first.textAnnotations?.[0]?.description?.trim() ?? "";
    debugLog(debug, "Google Vision OCR text length", full.length);
    return full;
  } catch (err) {
    debugLog(debug, "Google Vision OCR exception", err instanceof Error ? err.message : String(err));
    return "";
  }
};

const analyzeWithOpenAI = async (
  input: {
    imageUrl: string;
    optionalBarcode: string | null;
    selectedStore: { id?: string; name?: string; address?: string } | null;
    existingVisionText: string;
    heuristic: Partial<DealPostAnalysis>;
  },
  debug: boolean,
): Promise<Partial<DealPostAnalysis> | null> => {
  const openaiApiKey = Deno.env.get("OPENAI_API_KEY");
  if (!openaiApiKey) {
    debugLog(debug, "No OPENAI_API_KEY present; skipping AI call");
    return null;
  }

  const userInput = {
    imageUrl: input.imageUrl,
    optionalBarcode: input.optionalBarcode,
    selectedStore: input.selectedStore,
    existingVisionText: input.existingVisionText,
    heuristicHints: input.heuristic,
    requiredOutputKeys: Object.keys(DEFAULT_RESULT),
  };

  const reqBody = {
    model: "gpt-4.1-mini",
    input: [
      {
        role: "system",
        content: [{ type: "input_text", text: ANALYZE_DEAL_SYSTEM_PROMPT }],
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `Analyze this deal image and context, then return strict JSON only: ${JSON.stringify(userInput)}`,
          },
          { type: "input_image", image_url: input.imageUrl },
        ],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "deal_post_analysis",
        schema: DEAL_OUTPUT_SCHEMA,
        strict: true,
      },
    },
  };

  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(reqBody),
    });

    if (!res.ok) {
      const body = await res.text();
      debugLog(debug, "OpenAI analyze-deal-post failed", { status: res.status, body: body.slice(0, 400) });
      return null;
    }

    const data = (await res.json()) as Record<string, unknown>;
    const modelText = extractModelText(data);
    const jsonText = extractJsonObjectText(modelText);

    if (!jsonText) {
      debugLog(debug, "OpenAI returned empty text");
      return null;
    }

    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    debugLog(debug, "OpenAI parsed keys", Object.keys(parsed));
    return parsed as Partial<DealPostAnalysis>;
  } catch (err) {
    debugLog(debug, "OpenAI exception", err instanceof Error ? err.message : String(err));
    return null;
  }
};

const normalizeResult = (value: Partial<DealPostAnalysis>, base: DealPostAnalysis): DealPostAnalysis => {
  const merged = { ...base, ...value } as DealPostAnalysis;

  const deal_kind: DealKind = DEAL_KIND_VALUES.includes(merged.deal_kind) ? merged.deal_kind : "unknown";
  const deal_scope: DealScope = DEAL_SCOPE_VALUES.includes(merged.deal_scope) ? merged.deal_scope : "unknown";
  const promotion_type: PromotionType = PROMOTION_TYPE_VALUES.includes(merged.promotion_type)
    ? merged.promotion_type
    : "unknown";

  const sale_price = parseNumber(merged.sale_price);
  const regular_price = parseNumber(merged.regular_price);
  const unit_price = parseNumber(merged.unit_price);

  const discount_percent = parseNumber(merged.discount_percent);
  const discount_amount = parseNumber(merged.discount_amount);
  const buy_quantity = parseNumber(merged.buy_quantity);
  const get_quantity = parseNumber(merged.get_quantity);
  const bundle_quantity = parseNumber(merged.bundle_quantity);
  const bundle_price = parseNumber(merged.bundle_price);
  const minimum_spend = parseNumber(merged.minimum_spend);
  const limit_quantity = parseNumber(merged.limit_quantity);

  let ends_at = toIsoDateOrNull(merged.ends_at);
  let expires_at = toIsoDateOrNull(merged.expires_at);
  const starts_at = toIsoDateOrNull(merged.starts_at);

  if (!ends_at && merged.raw_text) {
    ends_at = extractEndsAtFromText(merged.raw_text);
  }
  if (!expires_at && ends_at) {
    expires_at = ends_at;
  }

  const raw_text = typeof merged.raw_text === "string" ? merged.raw_text.trim() : "";

  let confidence = normalizeConfidence(merged.confidence);
  const warnings = Array.isArray(merged.warnings)
    ? merged.warnings.map((w) => String(w)).filter(Boolean)
    : [];

  if (deal_kind === "unknown") {
    confidence = Math.min(confidence, 0.64);
  }

  let needs_review = Boolean(merged.needs_review);
  if (deal_kind === "unknown" || confidence < 0.65) {
    needs_review = true;
    if (!warnings.includes("Low confidence classification. Please review before posting.")) {
      warnings.push("Low confidence classification. Please review before posting.");
    }
  }

  if (deal_kind === "promotion" && deal_scope === "item_specific") {
    needs_review = true;
    warnings.push("Promotion appears broader than a single item; verify scope.");
  }

  const result: DealPostAnalysis = {
    ...merged,
    deal_kind,
    deal_scope,
    promotion_type,
    product_name: cleanNullableText(merged.product_name),
    brand: cleanNullableText(merged.brand),
    category: cleanNullableText(merged.category),
    sale_price,
    regular_price,
    unit_price,
    price_type: typeof merged.price_type === "string" && merged.price_type.trim() ? merged.price_type.trim() : "each",
    discount_percent,
    discount_amount,
    buy_quantity,
    get_quantity,
    bundle_quantity,
    bundle_price,
    minimum_spend,
    limit_quantity,
    sale_terms: cleanNullableText(merged.sale_terms),
    requires_loyalty_card: Boolean(merged.requires_loyalty_card),
    coupon_required: Boolean(merged.coupon_required),
    digital_coupon_required: Boolean(merged.digital_coupon_required),
    starts_at,
    ends_at,
    expires_at,
    confidence,
    raw_text,
    display_title: cleanNullableText(merged.display_title) ?? "Deal offer",
    display_subtitle: cleanNullableText(merged.display_subtitle) ?? "Review terms before posting",
    warnings,
    needs_review,
  };

  const display = deriveDisplay(result);
  if (!cleanNullableText(merged.display_title)) result.display_title = display.display_title;
  if (!cleanNullableText(merged.display_subtitle)) result.display_subtitle = display.display_subtitle;

  return result;
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(
      JSON.stringify({
        ...DEFAULT_RESULT,
        warnings: ["CORS preflight response."],
        confidence: 0,
        needs_review: true,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  const jsonResponse = (status: number, payload: DealPostAnalysis) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") {
    const fallback = {
      ...DEFAULT_RESULT,
      warnings: ["Method not allowed. Use POST."],
      confidence: 0.4,
      needs_review: true,
    };
    return jsonResponse(405, fallback);
  }

  try {
    const body = (await req.json()) as InputPayload;
    const debug = Boolean(body?.debug);

    const imageUrl = typeof body?.imageUrl === "string" ? body.imageUrl.trim() : "";
    const optionalBarcode = typeof body?.optionalBarcode === "string" ? body.optionalBarcode.trim() : "";
    const selectedStore = body?.selectedStore && typeof body.selectedStore === "object" ? body.selectedStore : null;
    const existingVisionText = typeof body?.existingVisionText === "string" ? body.existingVisionText.trim() : "";

    debugLog(debug, "Request received", {
      hasImageUrl: Boolean(imageUrl),
      hasOptionalBarcode: Boolean(optionalBarcode),
      hasSelectedStore: Boolean(selectedStore),
      existingVisionTextLength: existingVisionText.length,
    });

    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
      const fallback = {
        ...DEFAULT_RESULT,
        warnings: ["Valid imageUrl is required."],
        confidence: 0.35,
        needs_review: true,
      };
      return jsonResponse(200, fallback);
    }

    const ocrText = existingVisionText || (await analyzeWithGoogleVision(imageUrl, debug));
    const heuristic = inferDealFromText(ocrText);
    const aiResult = await analyzeWithOpenAI(
      {
        imageUrl,
        optionalBarcode: optionalBarcode || null,
        selectedStore,
        existingVisionText: ocrText,
        heuristic,
      },
      debug,
    );

    let base: DealPostAnalysis = {
      ...DEFAULT_RESULT,
      ...heuristic,
      raw_text: ocrText,
      confidence: heuristic.deal_kind && heuristic.deal_kind !== "unknown" ? 0.72 : 0.58,
      warnings: Array.isArray(heuristic.warnings) ? heuristic.warnings : [],
    };

    if (optionalBarcode) {
      base.warnings = [...base.warnings, "Barcode provided as optional context; verify item match."];
    }

    const finalResult = normalizeResult(aiResult ?? {}, base);

    debugLog(debug, "Final classification", {
      deal_kind: finalResult.deal_kind,
      deal_scope: finalResult.deal_scope,
      promotion_type: finalResult.promotion_type,
      confidence: finalResult.confidence,
      needs_review: finalResult.needs_review,
      warnings: finalResult.warnings,
    });

    return jsonResponse(200, finalResult);
  } catch (err) {
    const fallback = {
      ...DEFAULT_RESULT,
      warnings: ["Unexpected analysis error. Please review manually before posting."],
      confidence: 0.3,
      needs_review: true,
    };

    console.error("ANALYZE_DEAL_POST ERROR:", err instanceof Error ? err.message : String(err));
    return jsonResponse(200, fallback);
  }
});
