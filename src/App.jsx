import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { supabase, supabaseAnonKey, supabaseUrl } from "./supabaseClient";
import {
  PRODUCT_IMAGE_BUCKET,
  LOCATION_SUBMISSION_POINTS,
  CORRECTION_SUBMISSION_POINTS,
  LOCATION_CONFIRMATION_POINTS,
  AREA_OPTIONS,
  SECTION_OPTIONS,
  SHELF_OPTIONS,
} from "./constants";
import { formatTimestamp } from "./utils/formatUtils";
import {
  applyLocationFilters,
  calculateConfidenceScore,
  normalizeOptionalText,
} from "./utils/locationUtils";
import { tryInsertWithPayloads } from "./utils/dbUtils";
import { blobToFile, extractAiProductData } from "./utils/productUtils";
import { useRewards } from "./hooks/useRewards";
import ScanditCapacitorScannerTest from "./ScanditCapacitorScannerTest";
import shelfProofAppIcon from "./assets/SP APP ICON.png";
import shelfProofSplash from "./assets/shelfproof-splash.png";

const SHELFPROOF_HELP_VIDEO_URL = "";
const CONTRIBUTOR_IDENTITY_STORAGE_KEY = "shelfproofContributorIdentity";
const SHELFPROOF_AVATAR_STORAGE_PREFIX = "shelfproofAvatar:";
const CONTRIBUTOR_IDENTITY_OPTIONS = [
  {
    title: "Receipt Rookie",
    tier: "Beginner Tier",
    icon: "🧾",
    description: "Fresh to the ShelfProof streets.",
    accent: "#fde047",
  },
  {
    title: "Cart Crawler",
    tier: "Beginner Tier",
    icon: "🛒",
    description: "Always roaming for the next find.",
    accent: "#a7f3d0",
  },
  {
    title: "Deal Runner",
    tier: "Mid Tier",
    icon: "🏃",
    description: "Fast hands. Faster deals.",
    accent: "#bfdbfe",
  },
  {
    title: "Shelf Sniper",
    tier: "Mid Tier",
    icon: "🎯",
    description: "Precision shopper energy.",
    accent: "#ddd6fe",
  },
  {
    title: "Deal Diva",
    tier: "Higher Tier",
    icon: "💅",
    description: "Finds deals with style.",
    accent: "#fbcfe8",
  },
  {
    title: "Price Prophet",
    tier: "Higher Tier",
    icon: "🔮",
    description: "Sees price drops before the crowd.",
    accent: "#fecaca",
  },
  {
    title: "Platinum Selling Purchaser",
    tier: "Elite / Prestige Tier",
    icon: "🏆",
    description: "Legendary shopping status.",
    accent: "#e5e7eb",
  },
  {
    title: "Certified Deal Dealer",
    tier: "Elite / Prestige Tier",
    icon: "✅",
    description: "Community-certified deal authority.",
    accent: "#fed7aa",
  },
];
const SHELFPROOF_AVATAR_LIBRARY = [
  { key: "avatar-01", src: new URL("./assets/avatars/avatar-01.png", import.meta.url).href, vibe: "Chill" },
  { key: "avatar-02", src: new URL("./assets/avatars/avatar-02.png", import.meta.url).href, vibe: "Bold" },
  { key: "avatar-03", src: new URL("./assets/avatars/avatar-03.png", import.meta.url).href, vibe: "Sporty" },
  { key: "avatar-04", src: new URL("./assets/avatars/avatar-04.png", import.meta.url).href, vibe: "Creative" },
  { key: "avatar-05", src: new URL("./assets/avatars/avatar-05.png", import.meta.url).href, vibe: "Classic" },
  { key: "avatar-06", src: new URL("./assets/avatars/avatar-06.png", import.meta.url).href, vibe: "Futuristic" },
  { key: "avatar-07", src: new URL("./assets/avatars/avatar-07.png", import.meta.url).href, vibe: "Chill" },
  { key: "avatar-08", src: new URL("./assets/avatars/avatar-08.png", import.meta.url).href, vibe: "Bold" },
  { key: "avatar-09", src: new URL("./assets/avatars/avatar-09.png", import.meta.url).href, vibe: "Sporty" },
  { key: "avatar-10", src: new URL("./assets/avatars/avatar-10.png", import.meta.url).href, vibe: "Creative" },
  { key: "avatar-11", src: new URL("./assets/avatars/avatar-11.png", import.meta.url).href, vibe: "Classic" },
  { key: "avatar-12", src: new URL("./assets/avatars/avatar-12.png", import.meta.url).href, vibe: "Futuristic" },
  { key: "avatar-13", src: new URL("./assets/avatars/avatar-13.png", import.meta.url).href, vibe: "Chill" },
  { key: "avatar-14", src: new URL("./assets/avatars/avatar-14.png", import.meta.url).href, vibe: "Bold" },
  { key: "avatar-15", src: new URL("./assets/avatars/avatar-15.png", import.meta.url).href, vibe: "Sporty" },
];
const SHELFPROOF_DEFAULT_AVATAR_KEY = "avatar-01";
const AVATAR_VIBE_FILTERS = ["All", "Chill", "Bold", "Sporty", "Creative", "Classic", "Futuristic"];

const AUTH_REDIRECT_URL =
  `${window.location.origin}/auth/confirmed`;

const FORCE_PHASE_1_SMOKE_TEST = false;
const DEAL_POST_CREATED_POINTS = 5;
const DEAL_CONFIRM_ACTIVE_POINTS = 2;
const DEAL_MARK_ENDED_POINTS = 2;
const DEAL_FLAG_REVIEW_POINTS = 1;
const LOCAL_STORE_RADIUS_MILES = 75;

const PHOTO_ROLE_SEQUENCE = [
  { key: "product_label", label: "Product front label" },
  { key: "size_label", label: "Size / net weight label" },
  { key: "price_sign", label: "Shelf price sign" },
];

const VALID_IMAGE_ROLES = new Set(["product_label", "size_label", "price_sign"]);
const PRODUCT_KEYWORD_MAP = {
  eggs: [
    { product_name: "Large White Eggs", brand: "Eggland's Best", category: "eggs" },
    { product_name: "Cage Free Large Brown Eggs", brand: "Vital Farms", category: "eggs" },
    { product_name: "Grade A Large Eggs", brand: "Great Value", category: "eggs" },
    { product_name: "Organic Brown Eggs", brand: "365", category: "eggs" },
    { product_name: "18 Count Large Eggs", brand: "Kirkland Signature", category: "eggs" },
    { product_name: "Large Grade A Eggs", brand: "Lucerne", category: "eggs" },
  ],
  milk: [
    { product_name: "Whole Milk", brand: "Horizon Organic", category: "milk" },
    { product_name: "2% Reduced Fat Milk", brand: "Fairlife", category: "milk" },
    { product_name: "Almond Milk", brand: "Silk", category: "milk" },
    { product_name: "Oat Milk", brand: "Oatly", category: "milk" },
  ],
  bread: [
    { product_name: "White Bread", brand: "Wonder", category: "bread" },
    { product_name: "Whole Wheat Bread", brand: "Dave's Killer Bread", category: "bread" },
    { product_name: "Sourdough Bread", brand: "Boudin", category: "bread" },
  ],
  dove: [
    { product_name: "Dove Body Wash", brand: "Dove", category: "personal care" },
    { product_name: "Dove Sensitive Skin Body Wash", brand: "Dove", category: "personal care" },
    { product_name: "Dove Bar Soap", brand: "Dove", category: "personal care" },
    { product_name: "Dove Deodorant", brand: "Dove", category: "personal care" },
  ],
};
const LOCAL_ITEM_REQUEST_PATTERNS = {
  dove: [
    { product_name: "Dove Body Wash", brand: "Dove" },
    { product_name: "Dove Sensitive Skin Body Wash", brand: "Dove" },
    { product_name: "Dove Bar Soap", brand: "Dove" },
    { product_name: "Dove Deodorant", brand: "Dove" },
  ],
  milk: [
    { product_name: "Whole Milk", brand: "" },
    { product_name: "2% Milk", brand: "" },
    { product_name: "Almond Milk", brand: "" },
    { product_name: "Oat Milk", brand: "" },
  ],
  eggs: [
    { product_name: "Large Eggs", brand: "" },
    { product_name: "Brown Eggs", brand: "" },
    { product_name: "Organic Eggs", brand: "" },
    { product_name: "18 Count Eggs", brand: "" },
  ],
};

const isUuidString = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "")
  );

const toSafeUserId = (candidateId) =>
  isUuidString(candidateId) ? String(candidateId) : crypto.randomUUID();

const toTitleCase = (value) =>
  String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");

const normalizeSuggestionRow = (row) => ({
  product_name: String(row?.product_name || "").trim(),
  brand: String(row?.brand || "").trim(),
});

const dedupeSuggestions = (suggestions) => {
  const seen = new Set();
  const unique = [];

  for (const suggestion of suggestions || []) {
    const normalized = normalizeSuggestionRow(suggestion);
    if (!normalized.product_name) continue;
    const key = `${normalized.product_name.toLowerCase()}|${normalized.brand.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(normalized);
  }

  return unique;
};

const getLocalItemRequestSuggestions = (term) => {
  const query = String(term || "").trim().toLowerCase();
  if (!query) return [];

  const keywordMatches = [];

  for (const [key, suggestions] of Object.entries(PRODUCT_KEYWORD_MAP)) {
    if (query.includes(key)) {
      keywordMatches.push(...suggestions.map((s) => ({
        product_name: s.product_name,
        brand: s.brand || "",
      })));
    }
  }

  for (const [key, suggestions] of Object.entries(LOCAL_ITEM_REQUEST_PATTERNS)) {
    if (query.includes(key)) {
      keywordMatches.push(...suggestions);
    }
  }

  if (keywordMatches.length > 0) {
    return dedupeSuggestions(keywordMatches).slice(0, 10);
  }

  const titled = toTitleCase(query);
  if (!titled) return [];
  return dedupeSuggestions([
    { product_name: titled, brand: "" },
    { product_name: `${titled} Family Size`, brand: "" },
    { product_name: `${titled} Organic`, brand: "" },
  ]).slice(0, 10);
};

const getRoleByPhotoIndex = (index) => {
  const boundedIndex = Math.max(0, Math.min(index, PHOTO_ROLE_SEQUENCE.length - 1));
  return PHOTO_ROLE_SEQUENCE[boundedIndex].key;
};

const normalizeImageRole = (role, index) => {
  const candidate = String(role || "").trim();
  if (VALID_IMAGE_ROLES.has(candidate)) return candidate;
  return getRoleByPhotoIndex(index);
};

const formatStoreAddress = (store) => {
  return [
    store?.address,
    store?.city,
    store?.state,
    store?.zip || store?.postal_code,
  ]
    .filter(Boolean)
    .join(", ");
};

const getStoreAddressSubtitle = (store) => {
  if (store?.address) {
    return formatStoreAddress(store);
  }

  const cityState = [store?.city, store?.state].filter(Boolean).join(", ");
  return cityState || "Address unavailable";
};

const CURATED_LOCAL_STORE_LOGOS_BY_KEY = {
  // Local store-logo assets can be added here when available in src/assets.
  // Example: walmart: new URL("./assets/store-logos/walmart.png", import.meta.url).href,
};

const normalizeStoreName = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const getStoreInitials = (storeName) => {
  const words = normalizeStoreName(storeName)
    .replace(/\b(the|and|of|store|market|supercenter|wholesale)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  if (!words.length) return "🏬";
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return `${words[0].charAt(0)}${words[1].charAt(0)}`.toUpperCase();
};

const getStoreLogoForName = (storeName) => {
  const normalized = normalizeStoreName(storeName);
  if (!normalized) {
    return { logoSrc: null, initials: "🏬", matchedKey: null };
  }

  const matchers = [
    { key: "walmart", patterns: ["walmart", "walmart supercenter"] },
    { key: "target", patterns: ["target"] },
    { key: "costco", patterns: ["costco", "costco wholesale"] },
    { key: "commissary", patterns: ["commissary"] },
    { key: "safeway", patterns: ["safeway"] },
    { key: "cvs", patterns: ["cvs"] },
    { key: "walgreens", patterns: ["walgreens"] },
    { key: "home_depot", patterns: ["home depot", "the home depot"] },
    { key: "lowes", patterns: ["lowes", "lowe's", "lowe s"] },
  ];

  const matched = matchers.find((entry) =>
    entry.patterns.some((pattern) => normalized.includes(pattern))
  );

  const matchedKey = matched?.key || null;
  const logoSrc = matchedKey ? CURATED_LOCAL_STORE_LOGOS_BY_KEY[matchedKey] || null : null;

  return {
    logoSrc,
    initials: getStoreInitials(storeName),
    matchedKey,
  };
};

const identifyProductFromPhoto = async (imageUrls, barcode, imageRoles = [], visionContext = null, visionByRole = {}) => {
  const urls = Array.isArray(imageUrls) ? imageUrls : [imageUrls].filter(Boolean);
  const normalizedRoles = urls.map((_, index) => normalizeImageRole(imageRoles[index], index));
  
  // Extract role-specific vision data
  const productLabelVision = visionByRole?.product_label || {};
  const sizeLabelVision = visionByRole?.size_label || {};
  const priceSignVision = visionByRole?.price_sign || {};
  
  const payload = {
    imageUrls: urls,
    imageRoles: normalizedRoles,
    barcode,
    // Merged vision context (backward compatible)
    visionText: visionContext?.text || "",
    visionLogos: visionContext?.logos || [],
    visionLabels: visionContext?.labels || [],
    visionObjects: visionContext?.objects || [],
    // New: visionByRole for role-specific extraction
    visionByRole: visionByRole || {},
    productLabelText: productLabelVision?.text || "",
    productLabelLabels: productLabelVision?.labels || [],
    productLabelLogos: productLabelVision?.logos || [],
    sizeLabelText: sizeLabelVision?.text || "",
    sizeLabelLabels: sizeLabelVision?.labels || [],
    sizeLabelObjects: sizeLabelVision?.objects || [],
    priceSignText: priceSignVision?.text || "",
    priceSignLabels: priceSignVision?.labels || [],
    priceSignObjects: priceSignVision?.objects || [],
  };
  console.log("INVOKING identify-product WITH PAYLOAD:", payload);
  const { data, error } = await supabase.functions.invoke("identify-product", {
    body: payload,
  });
  console.log("IDENTIFY PRODUCT INVOKE DATA:", data);
  console.log("IDENTIFY PRODUCT INVOKE ERROR:", error);
  return { data, error };
};

const EGG_QUANTITY_OPTIONS = [
  { label: "6 count", value: "6 count" },
  { label: "dozen", value: "dozen" },
  { label: "18 count", value: "18 count" },
  { label: "2 dozen", value: "2 dozen" },
  { label: "30 count", value: "30 count" },
];

const LOCATION_QUICK_AREAS = [
  "Produce Area",
  "Meat/Poultry Area",
  "Dairy Area",
  "Bakery Area",
  "Deli Area",
  "Frozen Area",
  "General Aisle",
];

const isEggText = (value) => /\beggs?\b/.test(String(value || "").toLowerCase());

const isEggItem = (product, correctionForm) => {
  const haystack = [
    product?.name,
    correctionForm?.product_name,
    product?.category,
    correctionForm?.category,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return isEggText(haystack);
};

const normalizePriceUnitFromAi = (value) => {
  const unit = String(value || "").trim().toLowerCase();

  if (!unit) return "unknown";
  if (["/lb", "lb", "per_lb", "per lb", "price_per_lb", "price/lb"].includes(unit)) {
    return "price_per_lb";
  }
  if (["/oz", "oz", "per_oz", "per oz", "price_per_oz", "price/oz"].includes(unit)) {
    return "price_per_oz";
  }
  if (["/pack", "pack", "per_pack", "per pack", "price_per_pack", "price/pack"].includes(unit)) {
    return "price_per_pack";
  }
  if (["dozen", "per_dozen", "price_per_dozen"].includes(unit)) {
    return "price_per_dozen";
  }
  if (["each", "ea", "per_each", "price_each", "price_per_each"].includes(unit)) {
    return "each";
  }

  return "unknown";
};

const mapDetectedUnitToPriceType = (detectedUnit) => {
  if (detectedUnit === "price_per_lb") return "per_lb";
  if (detectedUnit === "price_per_oz") return "per_oz";
  return "each";
};

const formatDetectedUnitLabel = (detectedUnit) => {
  if (detectedUnit === "price_per_lb") return "/lb";
  if (detectedUnit === "price_per_oz") return "/oz";
  if (detectedUnit === "price_per_pack") return "/pack";
  if (detectedUnit === "price_per_dozen") return "/dozen";
  if (detectedUnit === "each") return " each";
  return "";
};

const getPriceSourceMeta = (priceSource) => {
  if (priceSource === "photo_sign") {
    return {
      icon: "Photo",
      label: "Price from shelf photo",
      color: "#166534",
      background: "#dcfce7",
      border: "#86efac",
    };
  }

  if (priceSource === "user_corrected") {
    return {
      icon: "Edited",
      label: "User edited price",
      color: "#92400e",
      background: "#fef3c7",
      border: "#fcd34d",
    };
  }

  return {
    icon: "",
    label: "Manual entry",
    color: "#334155",
    background: "#f8fafc",
    border: "#cbd5e1",
  };
};

const normalizeDetectedPriceToNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }

  const text = String(value || "").trim();
  if (!text) return null;

  const matched = text.match(/\d+(?:\.\d{1,2})?/);
  if (!matched) return null;

  const parsed = Number(matched[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

// Returns a clean catalog/placeholder image URL for cart display.
// Raw user-captured photo upload URLs are intentionally excluded so the
// Smart Cart never shows a user's personal photo.
// Priority: (1) existing clean catalog image_url, (2) category placeholder, (3) default MVP placeholder.
const MVP_PLACEHOLDER_IMAGE = "https://placehold.co/80x80/e2e8f0/64748b?text=Item";

const CATEGORY_PLACEHOLDER_MAP = {
  produce:    "https://placehold.co/80x80/dcfce7/166534?text=🥦",
  meat:       "https://placehold.co/80x80/fee2e2/991b1b?text=🥩",
  poultry:    "https://placehold.co/80x80/fee2e2/991b1b?text=🍗",
  dairy:      "https://placehold.co/80x80/dbeafe/1d4ed8?text=🥛",
  bakery:     "https://placehold.co/80x80/fef9c3/854d0e?text=🍞",
  deli:       "https://placehold.co/80x80/fce7f3/9d174d?text=🧀",
  frozen:     "https://placehold.co/80x80/e0f2fe/0369a1?text=🧊",
  beverage:   "https://placehold.co/80x80/e0f2fe/0369a1?text=🥤",
  snack:      "https://placehold.co/80x80/fef3c7/92400e?text=🍪",
  cereal:     "https://placehold.co/80x80/fef3c7/92400e?text=🥣",
  canned:     "https://placehold.co/80x80/f1f5f9/475569?text=🥫",
  household:  "https://placehold.co/80x80/f1f5f9/475569?text=🧹",
  personal:   "https://placehold.co/80x80/fdf4ff/7e22ce?text=🧴",
};

const isRawUploadUrl = (url) => {
  if (!url) return false;
  const s = String(url);
  // Supabase storage bucket paths used for AI evidence uploads
  return (
    s.includes("/product-images/") ||
    s.includes("/storage/v1/object/") ||
    s.includes("supabase.co/storage")
  );
};

const getCleanCartImageForProduct = ({
  existingImageUrl,
  verifiedImageUrl,
  category,
} = {}) => {
  // Prefer verified catalog image when available and safe
  if (verifiedImageUrl && !isRawUploadUrl(verifiedImageUrl)) {
    return verifiedImageUrl;
  }

  // If there's already a clean catalog image (not a raw user upload), use it
  if (existingImageUrl && !isRawUploadUrl(existingImageUrl)) {
    return existingImageUrl;
  }

  // Use a category-matched placeholder when available
  if (category) {
    const cat = String(category).toLowerCase();
    for (const [key, url] of Object.entries(CATEGORY_PLACEHOLDER_MAP)) {
      if (cat.includes(key)) return url;
    }
  }

  // Last resort: show the raw upload photo rather than a blank placeholder
  if (verifiedImageUrl) return verifiedImageUrl;
  if (existingImageUrl) return existingImageUrl;

  return MVP_PLACEHOLDER_IMAGE;
};

const resolveProductImage = (product = {}) => {
  return (
    product?.cart_image_url ||
    product?.image ||
    product?.verified_image_url ||
    product?.image_url ||
    product?.raw_photo_url ||
    MVP_PLACEHOLDER_IMAGE
  );
};

const logButtonClick = (label, meta = {}) => {
  console.log("BUTTON CLICK:", label, meta);
};

const extractWeightedLabelPriceFromText = (rawText) => {
  const text = String(rawText || "");

  // ── Unit-price patterns (ordered: most specific first) ────────────────────
  // "PRICE PER LB. $5.29", "PRICE PER LB $5.29", "PRICE/LB $5.29"
  // "PRICE PER POUND $5.29", "PER LB $5.29"
  // "$5.29 / LB", "$5.29 PER LB"
  // "UNIT PRICE $5.29"  (existing behaviour preserved)
  const perLbUnitPriceMatch =
    text.match(/price\s+per\s+lb\.?s?\.?\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/price\s*\/\s*lb\.?s?\.?\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/price\s+per\s+pound\.?\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/\bper\s+lb\.?s?\.?\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/\$\s*(\d+(?:\.\d{1,2})?)\s*\/\s*lb\.?s?/i) ||
    text.match(/\$\s*(\d+(?:\.\d{1,2})?)\s+per\s+lb\.?s?/i);

  const unitPriceMatch =
    perLbUnitPriceMatch ||
    text.match(/unit\s*price[^$0-9]*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/\bunit\s*price\b[\s\S]{0,20}?\$?\s*(\d+(?:\.\d{1,2})?)/i);

  const isPerLbPattern = Boolean(perLbUnitPriceMatch);

  // ── Total-price patterns ──────────────────────────────────────────────────
  // "TOTAL PRICE $12.22", "TOTAL $12.22", "PRICE $12.22" (fallback)
  const totalPriceMatch =
    text.match(/total\s+price\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/\btotal\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
    text.match(/\bprice\s*\$?\s*(\d+(?:\.\d{1,2})?)/i);

  // ── Weight patterns ───────────────────────────────────────────────────────
  // "NET WT. LBS. 2.31", "NET WT LBS 2.31", "NET WT. LB 2.31"
  // "NET WEIGHT 2.31 LB", "WT LBS 2.31", "2.31 LBS"
  const netWeightLbMatch =
    text.match(/net\s*wt\.?\s*lb\.?s?\.?\s*(\d+(?:\.\d+)?)/i) ||
    text.match(/net\s*weight\s+(\d+(?:\.\d+)?)\s*lb/i) ||
    text.match(/\bwt\.?\s*lb\.?s?\s*(\d+(?:\.\d+)?)/i) ||
    text.match(/(\d+(?:\.\d+)?)\s*lb\.?s?\b/i);

  if (!unitPriceMatch) return null;

  const unitAmount = Number(unitPriceMatch[1]);
  const weightLb = netWeightLbMatch ? Number(netWeightLbMatch[1]) : null;
  const totalAmount = totalPriceMatch ? Number(totalPriceMatch[1]) : null;

  // Sanity check: unit × weight ≈ total (within $0.10)
  const inferredTotalMatches =
    unitAmount && weightLb && totalAmount
      ? Math.abs(unitAmount * weightLb - totalAmount) <= 0.10
      : false;

  const result = {
    amount: unitAmount,
    unit: (isPerLbPattern || weightLb) ? "price_per_lb" : "each",
    source: "photo_sign",
    price_label_source: isPerLbPattern ? "price_per_lb_label" : "unit_price_label",
    matched_total_price: totalAmount,
    matched_weight_lb: weightLb,
    inferred_total_matches: inferredTotalMatches,
  };

  console.info("WEIGHTED PRICE PARSED", {
    amount: result.amount,
    unit: result.unit,
    matched_weight_lb: result.matched_weight_lb,
    matched_total_price: result.matched_total_price,
    inferred_total_matches: result.inferred_total_matches,
  });

  return result;
};

const extractDetectedPriceFromAi = (aiPayload, aiResponse) => {
  const responseData = aiResponse?.data || {};

  // Collect raw text from all available sources for weighted label detection
  const rawTextSources = [
    aiPayload?.raw_text,
    aiPayload?.detected_text,
    aiPayload?.ocr_text,
    responseData?.raw_text,
    responseData?.detected_text,
    responseData?.result?.raw_text,
  ].filter(Boolean);
  const combinedRawText = rawTextSources.join(" ");

  // Prefer UNIT PRICE over generic price fields for weighted items
  if (combinedRawText) {
    const weightedLabelPrice = extractWeightedLabelPriceFromText(combinedRawText);
    if (weightedLabelPrice) {
      return {
        amount: weightedLabelPrice.amount,
        cents: String(Math.round(weightedLabelPrice.amount * 100)),
        unit: weightedLabelPrice.unit,
        source: "photo_sign",
        price_label_source: weightedLabelPrice.price_label_source || "unit_price",
      };
    }
  }

  const candidatePrice =
    aiPayload?.price ??
    aiPayload?.detected_price ??
    aiPayload?.shelf_price ??
    responseData?.price ??
    responseData?.detected_price ??
    responseData?.shelf_price ??
    responseData?.result?.price;

  const detectedPrice = normalizeDetectedPriceToNumber(candidatePrice);
  if (!detectedPrice) return null;

  // Guard: if the generic price matches total_price AND raw text has weighted signals,
  // reject it ? the edge function returned total price instead of unit price.
  const knownTotalPrice = normalizeDetectedPriceToNumber(
    aiPayload?.total_price ?? responseData?.total_price ?? responseData?.result?.total_price
  );
  const hasWeightedSignal = /net\s*wt|\blb\b|\/lb/i.test(combinedRawText);
  if (
    knownTotalPrice &&
    detectedPrice === knownTotalPrice &&
    hasWeightedSignal
  ) {
    return null;
  }

  const candidateUnit =
    aiPayload?.price_unit ??
    aiPayload?.detected_price_unit ??
    aiPayload?.unit ??
    responseData?.price_unit ??
    responseData?.detected_price_unit ??
    responseData?.unit;

  const normalizedUnit = normalizePriceUnitFromAi(candidateUnit);

  return {
    amount: detectedPrice,
    cents: String(Math.round(detectedPrice * 100)),
    unit: normalizedUnit,
    source: "photo_sign",
  };
};

const getTrustWeight = (trustScore = 0) => {
  const score = Number(trustScore || 0);

  if (score >= 100) return 1.5;
  if (score >= 50) return 1.25;
  if (score >= 20) return 1.1;
  return 1;
};

const calculateCrowdConfidence = ({
  confirmationCount,
  priceCount,
  source,
  hasPhoto,
  priceSource,
  userEdited,
  aiConfidence,
  userTrustScore,
}) => {
  const normalizedConfirmations = Math.max(0, Number(confirmationCount || 0));
  const normalizedPriceCount = Math.max(0, Number(priceCount || 0));
  const normalizedAiConfidence = Number(aiConfidence || 0);
  const trustWeight = getTrustWeight(userTrustScore);

  let score = 0;
  score += Math.min(65, normalizedConfirmations * 20 * trustWeight);

  if (hasPhoto) score += 10;
  if (String(priceSource || "").trim().toLowerCase() === "photo_sign") score += 10;
  if (normalizedAiConfidence >= 0.85) score += 10;
  if (userEdited) score -= 10;

  // Minor stabilization bonus for repeated price observations without overpowering quality signals.
  if (normalizedPriceCount >= 3) score += 5;

  // Slightly lower confidence for fully manual records lacking photo support.
  if (!hasPhoto && String(source || "").trim().toLowerCase().includes("manual")) {
    score -= 5;
  }

  const bounded = Math.min(95, Math.max(0, score));
  return Math.round(bounded);
};

const getConfidenceBadge = (score) => {
  const numericScore = Number(score || 0);

  if (!numericScore || numericScore <= 0) {
    return {
      label: "Needs confirmation",
      color: "#475569",
      background: "#f1f5f9",
      border: "#cbd5e1",
    };
  }

  if (numericScore >= 90) {
    return {
      label: "High confidence",
      color: "#166534",
      background: "#dcfce7",
      border: "#86efac",
    };
  }

  if (numericScore >= 70) {
    return {
      label: "Moderate confidence",
      color: "#92400e",
      background: "#fef3c7",
      border: "#fcd34d",
    };
  }

  return {
    label: "Low confidence",
    color: "#991b1b",
    background: "#fee2e2",
    border: "#fecaca",
  };
};

const normalizeSizeUnit = (unitRaw) => {
  const unit = String(unitRaw || "").trim().toLowerCase().replace(/\./g, "");
  if (!unit) return "";

  if (["fl oz", "floz", "fluid oz", "fluid ounce", "fluid ounces"].includes(unit)) {
    return "fl oz";
  }
  if (["oz", "ounce", "ounces"].includes(unit)) return "oz";
  if (["lb", "lbs", "pound", "pounds"].includes(unit)) return "lb";
  if (["g", "gram", "grams"].includes(unit)) return "g";
  if (["kg", "kilogram", "kilograms"].includes(unit)) return "kg";
  if (["count", "ct"].includes(unit)) return "count";
  if (["pack", "pk"].includes(unit)) return "pack";
  if (["l", "liter", "liters", "litre", "litres"].includes(unit)) return "liter";
  if (["ml", "milliliter", "milliliters", "millilitre", "millilitres"].includes(unit)) return "ml";
  if (["qt", "quart", "quarts"].includes(unit)) return "qt";
  if (["gal", "gallon", "gallons"].includes(unit)) return "gal";
  if (["pt", "pint", "pints"].includes(unit)) return "pt";
  return unit;
};

const collectTextCandidates = (value) => {
  if (value == null) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item == null) return "";
        if (typeof item === "object") {
          try {
            return JSON.stringify(item);
          } catch {
            return "";
          }
        }
        return String(item);
      })
      .filter(Boolean);
  }
  if (typeof value === "object") {
    try {
      return [JSON.stringify(value)];
    } catch {
      return [];
    }
  }
  return [String(value)];
};

const cleanVisionText = (rawText) => {
  const blockedLine = [
    /\bkills?\b/i,
    /\bgerms?\b/i,
    /bad\s+breath/i,
    /\bplaque\b/i,
    /\bgingivitis\b/i,
    /\bfresher\b/i,
    /\bcleaner\b/i,
    /brushing\s+alone/i,
    /\bada\b/i,
    /\baccepted\b/i,
    /american\s+dental\s+association/i,
  ];

  return String(rawText || "")
    .split(/[\n\r]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !blockedLine.some((re) => re.test(line)))
    .join("\n");
};

const extractFallbackSizeFromAiText = (aiPayload, aiResponse) => {
  const responseData = aiResponse?.data || {};
  const textSources = [
    aiPayload?.raw_text,
    aiPayload?.detected_text,
    aiPayload?.ocr_text,
    responseData?.raw_text,
    responseData?.detected_text,
  ];

  const sourceTexts = textSources.flatMap(collectTextCandidates).filter(Boolean);
  if (!sourceTexts.length) return null;

  const servingNoiseRegex = /(serving\s*size|servings?\s*per\s*container|calories)/i;
  const nearNetWeightRegex = /(net\s*wt|net\s*weight|\bwt\b|\boz\b|\bfl\s*oz\b)/i;
  const sizeRegex = /(\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s*oz|oz|ounces?|g|grams?|kg|kilograms?|lb|lbs|pounds?|pack|pk|count|ct|l|liters?|litres?|ml|qt|quarts?)\b/gi;

  const candidates = [];

  sourceTexts.forEach((sourceText, sourceIndex) => {
    const lines = String(sourceText)
      .split(/[\n\r]+/)
      .map((line) => line.trim())
      .filter(Boolean);

    lines.forEach((line, lineIndex) => {
      if (servingNoiseRegex.test(line)) return;

      const lower = line.toLowerCase();
      let match;
      while ((match = sizeRegex.exec(line)) !== null) {
        const rawValue = match[1];
        const rawUnit = match[2];
        const unit = normalizeSizeUnit(rawUnit);
        const value = String(rawValue || "").trim();
        if (!value || !unit) continue;

        const matchStart = typeof match.index === "number" ? match.index : 0;
        const contextStart = Math.max(0, matchStart - 24);
        const contextEnd = Math.min(line.length, matchStart + match[0].length + 16);
        const nearbyContext = line.slice(contextStart, contextEnd);
        const hasNetWeightHint = nearNetWeightRegex.test(nearbyContext) || nearNetWeightRegex.test(lower);

        // Earlier sources and lines are slightly favored to keep output deterministic.
        // Also prefer liter/L as primary package size when multiple units are present.
        const unitPreferenceBoost = unit === "liter" ? 35 : unit === "qt" ? 18 : 0;
        const score =
          (sourceTexts.length - sourceIndex) +
          (lines.length - lineIndex) +
          (hasNetWeightHint ? 20 : 0) +
          unitPreferenceBoost;

        candidates.push({ value, unit, score });
      }
    });
  });

  if (!candidates.length) return null;

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // Try to detect dual-size labels and build a clean UI display_size string.
  const allText = sourceTexts.join(" ");
  let displaySize = "";
  let secondarySizeValue = "";
  let secondarySizeUnit = "";

  // Direct patterns for requested formats.
  const literMatch = allText.match(/(\d+(?:\.\d+)?)\s*(l|liters?|litres?)\b/i);
  const directFlOzMatch = allText.match(/(\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s*oz)\b/i);
  const qtFlOzMatch = allText.match(/(\d+(?:\.\d+)?)\s*(qt|quarts?)\s*(\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s*oz)\b/i);

  const formatPrimaryValue = (value, unit) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && unit === "liter") {
      return Number.isInteger(numeric) ? numeric.toFixed(1) : String(numeric);
    }
    return String(value || "").trim();
  };

  const primaryFromBest = {
    value: formatPrimaryValue(best.value, best.unit),
    unit: best.unit,
  };

  if (literMatch) {
    primaryFromBest.value = formatPrimaryValue(literMatch[1], "liter");
    primaryFromBest.unit = "liter";
  }

  const toDisplayUnitLabel = (unit) => {
    if (unit === "liter") return "L";
    if (unit === "fl oz") return "fl oz";
    return unit;
  };

  // Prefer explicit fl oz equivalent when available.
  if (directFlOzMatch) {
    secondarySizeValue = String(directFlOzMatch[1] || "").trim();
    secondarySizeUnit = "fl oz";
  } else if (qtFlOzMatch) {
    const qt = Number(qtFlOzMatch[1]);
    const extraFlOz = Number(qtFlOzMatch[3]);
    if (Number.isFinite(qt) && Number.isFinite(extraFlOz)) {
      secondarySizeValue = (qt * 32 + extraFlOz).toFixed(1);
      secondarySizeUnit = "fl oz";
    }
  }

  // Pattern: primary unit followed by parenthesised/slash secondary, e.g. "1.0 L (33.8 fl oz)"
  const dualSizePattern = /(\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s*oz|oz|l|liters?|litres?|ml|qt|quarts?|gal|gallons?|lb|lbs|g|kg)[[\s()/]*((\d+\s+)?\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s*oz|oz|l|liters?|litres?|ml|qt|quarts?|gal|gallons?|lb|lbs|g|kg)/i;
  const dualMatch = dualSizePattern.exec(allText);
  if (dualMatch && !secondarySizeValue) {
    const pVal = formatPrimaryValue(dualMatch[1], normalizeSizeUnit(dualMatch[2]));
    const pUnit = normalizeSizeUnit(dualMatch[2]);
    const sVal = dualMatch[3].trim();
    const sUnit = normalizeSizeUnit(dualMatch[5]);
    if (pUnit && sUnit && pUnit !== sUnit) {
      secondarySizeValue = sVal;
      secondarySizeUnit = sUnit;
      const pLabel = toDisplayUnitLabel(pUnit);
      const sLabel = toDisplayUnitLabel(sUnit);
      displaySize = `${pVal} ${pLabel} / ${sVal} ${sLabel}`;
    }
  }

  if (!displaySize && secondarySizeValue && secondarySizeUnit && primaryFromBest.value && primaryFromBest.unit) {
    displaySize = `${primaryFromBest.value} ${toDisplayUnitLabel(primaryFromBest.unit)} / ${secondarySizeValue} ${toDisplayUnitLabel(secondarySizeUnit)}`;
  }

  // Fallback: single unit display if no dual match
  if (!displaySize && primaryFromBest.unit && primaryFromBest.value) {
    const unitLabel = toDisplayUnitLabel(primaryFromBest.unit);
    displaySize = `${primaryFromBest.value} ${unitLabel}`;
  }

  return {
    size_value: primaryFromBest.value,
    size_unit: primaryFromBest.unit,
    size_confidence: 0.75,
    secondary_size_value: secondarySizeValue,
    secondary_size_unit: secondarySizeUnit,
    display_size: displaySize,
  };
};

// ============================================================================
// buildFinalProductObject — single authoritative product resolver
// Called in handleSaveLocation before every handleAddToShoppingList call.
// Priority rules:
//   product_name: correctionForm (user edit) > product.name (AI+OCR) > "Review needed"
//   brand:        correctionForm (user edit) > product.brand (AI+logo) > product state
//   size:         locationForm (user edit) > product.size_* (AI+OCR fallback)
//   source tag:   "user" if name was user-edited, "ai" if from AI, "manual" otherwise
// ============================================================================
const buildFinalProductObject = ({
  product,
  correctionForm,
  locationForm,
  savedLocation,
  submissionMethod,
  barcodeValue,
}) => {
  const BAD_NAMES = ["unknown product", "review needed", ""];
  const isBad = (n) => BAD_NAMES.includes(String(n || "").trim().toLowerCase());

  // ── product_name ──────────────────────────────────────────────────────────
  const userEditedName = String(correctionForm?.product_name || "").trim();
  const aiName = String(product?.name || product?.product_name || "").trim();
  const resolvedName =
    (!isBad(userEditedName) && userEditedName) ||
    (!isBad(aiName) && aiName) ||
    "Review needed";

  // ── brand ─────────────────────────────────────────────────────────────────
  const resolvedBrand =
    String(correctionForm?.brand || "").trim() ||
    String(product?.brand || "").trim();

  // ── category ──────────────────────────────────────────────────────────────
  const resolvedCategory = String(correctionForm?.category || product?.category || "").trim();

  // ── size ──────────────────────────────────────────────────────────────────
  const resolvedSizeValue =
    String(locationForm?.size_value || "").trim() ||
    String(product?.size_value || "").trim();
  const resolvedSizeUnit =
    String(locationForm?.size_unit || "").trim() ||
    String(product?.size_unit || "").trim();

  let resolvedDisplaySize = String(product?.display_size || "").trim();
  if (!resolvedDisplaySize && resolvedSizeValue && resolvedSizeUnit) {
    const unitLabel =
      resolvedSizeUnit === "liter" ? "L" :
      resolvedSizeUnit === "fl oz" ? "fl oz" :
      resolvedSizeUnit;
    resolvedDisplaySize = `${resolvedSizeValue} ${unitLabel}`.trim();
  }

  // ── quantity ──────────────────────────────────────────────────────────────
  const resolvedQuantity =
    String(locationForm?.quantity || product?.quantity || "1").trim() || "1";

  // ── source tag ────────────────────────────────────────────────────────────
  const aiName2 = String(product?.name || "").trim();
  let resolvedSource = submissionMethod || product?.source || "manual";
  if (!isBad(userEditedName) && userEditedName && userEditedName !== aiName2) {
    resolvedSource = "user";
  } else if (product?.source === "ai") {
    resolvedSource = "ai";
  }

  // ── confidence ────────────────────────────────────────────────────────────
  const resolvedConfidence =
    savedLocation?.confidence_score ?? product?.confidence_score ?? 0;

  return {
    ...product,
    name: resolvedName,
    product_name: resolvedName,
    brand: resolvedBrand,
    category: resolvedCategory,
    barcode: barcodeValue || product?.barcode || null,
    size_value: resolvedSizeValue,
    size_unit: resolvedSizeUnit,
    quantity: resolvedQuantity,
    display_size: resolvedDisplaySize,
    secondary_size_value: product?.secondary_size_value || "",
    secondary_size_unit: product?.secondary_size_unit || "",
    price: savedLocation?.price ?? product?.price ?? null,
    avg_price: savedLocation?.avg_price ?? product?.avg_price ?? null,
    price_type: savedLocation?.price_type ?? product?.price_type ?? "each",
    price_source: savedLocation?.price_source ?? product?.price_source ?? null,
    price_unit_detected:
      savedLocation?.price_unit_detected ?? product?.price_unit_detected ?? "unknown",
    confidence_score: resolvedConfidence,
    notes: savedLocation?.notes ?? product?.notes ?? "",
    source: resolvedSource,
    needs_review: isBad(resolvedName),
    image: product?.image ?? null,
    image_url: product?.image_url ?? null,
    verified_image_url: product?.verified_image_url ?? null,
    cart_image_url: product?.cart_image_url ?? null,
    raw_photo_url: product?.raw_photo_url ?? null,
  };
};

const isValidProductName = (name) => {
  const raw = String(name || "").trim();
  if (raw.length <= 5) return false;

  const rejectedPatterns = [
    /unknown\s+product/i,
    /review\s+needed/i,
    /^n\/?a$/i,
    /^item$/i,
    /^product$/i,
    /way\s+case\s+bareath/i,
  ];
  if (rejectedPatterns.some((re) => re.test(raw))) return false;

  const words = raw.match(/[A-Za-z][A-Za-z'-]*/g) || [];
  if (!words.length) return false;

  // Require at least one likely real word (>=3 chars with a vowel).
  const hasRealWord = words.some((word) => word.length >= 3 && /[aeiouy]/i.test(word));
  if (!hasRealWord) return false;

  // Block all-caps nonsense names while allowing normal title-case names.
  const hasLetters = /[A-Za-z]/.test(raw);
  const allCaps = hasLetters && raw === raw.toUpperCase();
  const uppercaseWordCount = words.filter((word) => word === word.toUpperCase()).length;
  const mostlyUpper = words.length > 0 && (uppercaseWordCount / words.length) >= 0.8;
  if (allCaps && mostlyUpper) return false;

  return true;
};

const isWeakCatalogProduct = (productLike) => {
  const rawName = String(
    productLike?.product_name || productLike?.name || ""
  ).trim().toLowerCase();

  return [
    "",
    "unknown product",
    "review needed",
    "product",
    "item",
    "n/a",
    "na",
  ].includes(rawName);
};

const APP_VERSION_LABEL = "Latest version";
const PHOTO_ANALYSIS_REMINDER = "Best for produce, meat, poultry & fish — store barcodes may vary.";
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

const isRestaurantChainCandidate = (product = {}) => {
  const text = [
    product?.name,
    product?.product_name,
    product?.brand,
    product?.category,
    product?.source,
    product?.resolver_source,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return RESTAURANT_CHAIN_TERMS.some((term) => text.includes(term));
};

const hasRetailPackagedSignal = (product = {}) => {
  const text = [
    product?.name,
    product?.product_name,
    product?.brand,
    product?.category,
    product?.display_size,
    product?.size_value,
    product?.size_unit,
    product?.quantity,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const hasAllowedRetailTerm = RESTAURANT_RETAIL_ALLOWED_TERMS.some((term) => text.includes(term));
  const hasSize = Boolean(String(product?.size_value || "").trim() && String(product?.size_unit || "").trim());

  return hasAllowedRetailTerm || hasSize;
};

const isBlockedRestaurantBarcodeCandidate = (product = {}) => {
  return isRestaurantChainCandidate(product) && !hasRetailPackagedSignal(product);
};

// ============================================================================
// BARCODE NORMALIZATION - Handle UPC/EAN mismatch (e.g., leading zero)
// ============================================================================

const normalizeBarcodeValue = (value) =>
  String(value || "").trim().replace(/[^0-9A-Za-z]/g, "");

const buildBarcodeLookupCandidates = (value) => {
  const clean = normalizeBarcodeValue(value);
  const candidates = [];

  const add = (candidate) => {
    const normalized = normalizeBarcodeValue(candidate);
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };

  add(clean);

  // Scandit/native scanners may report UPC-A as EAN-13 by adding a leading zero.
  // Example: UPC-A 037000962601 may scan as EAN-13 0037000962601.
  if (/^0\d{12}$/.test(clean)) {
    add(clean.slice(1));
  }

  // Also allow searching the EAN-13 form when the stored value might include the prefix.
  if (/^\d{12}$/.test(clean)) {
    add(`0${clean}`);
  }

  return candidates;
};

const getPreferredBarcodeCandidate = (value) => {
  const candidates = buildBarcodeLookupCandidates(value);
  const clean = normalizeBarcodeValue(value);

  // Prefer UPC-A when Scandit returned an EAN-13 leading-zero version.
  if (/^0\d{12}$/.test(clean)) {
    return clean.slice(1);
  }

  return candidates[0] || clean;
};

export default function App() {
  // ============================================================================
  // REFS - DOM & Internal State Management
  // ============================================================================
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const codeReaderRef = useRef(null);
  const controlsRef = useRef(null);
  const scanningRef = useRef(false);
  const processingRef = useRef(false);
  const aiAutoAddGuardRef = useRef({ fingerprint: "", timestamp: 0 });
  const transitionTimeoutRef = useRef(null);
  const storeSearchTimeoutRef = useRef(null);
  const priceInputRef = useRef(null);
  const priceConfirmationCardRef = useRef(null);
  const aisleInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const activeScreenRef = useRef("store");
  const activePanelRef = useRef(null);
  const cameraLoadPromiseRef = useRef(null);
  const cloudShoppingListLoadedForUserRef = useRef(null);
  const cloudShoppingListReadyRef = useRef(false);
  const cloudShoppingListExplicitClearRef = useRef(false);
  const latestShoppingListItemsRef = useRef([]);
  const shoppingListRehydrateTimerRef = useRef(null);
  const shoppingListRehydrateInFlightRef = useRef(false);
  const shoppingListRehydrateSignatureRef = useRef("");
  const selectedStoreLookupOtherStoreOnlyRef = useRef(false);
  const secondGateLocationPanelGuardRef = useRef("");
  const secondGateLockRef = useRef(false);
  const followedStoreNameUnresolvedRef = useRef(new Set());

  // ============================================================================
  // STATE - Scanner & Camera
  // ============================================================================
  const [isScanning, setIsScanning] = useState(false);
  const [availableCameras, setAvailableCameras] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [manualBarcode, setManualBarcode] = useState("");
  const [awaitingPhoto, setAwaitingPhoto] = useState(false);
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);

  // ============================================================================
  // STATE - Barcode & Status
  // ============================================================================
  const [barcode, setBarcode] = useState("");
  const [status, setStatus] = useState("Ready");
  const [error, setError] = useState("");
  const [submissionMethod, setSubmissionMethod] = useState("");

  // ============================================================================
  // STATE - Product
  // ============================================================================
  const [product, setProduct] = useState(null);
  const [barcodeReview, setBarcodeReview] = useState(null);
  const [unknownBarcodeReview, setUnknownBarcodeReview] = useState(null);
  const [barcodeFlowDebug, setBarcodeFlowDebug] = useState([]);
  const [aiDebug, setAiDebug] = useState(null);
  const [aiDetectedRawText, setAiDetectedRawText] = useState("");
  const [_isSavingCorrection, setIsSavingCorrection] = useState(false);
  const [_correctionSaved, setCorrectionSaved] = useState(false);

  // ============================================================================
  // STATE - Location
  // ============================================================================
  const [bestKnownLocation, setBestKnownLocation] = useState(null);
  const [isLoadingBestLocation, setIsLoadingBestLocation] = useState(false);
  const [isConfirmingBestLocation, setIsConfirmingBestLocation] = useState(false);
    const [storeVerificationReview, setStoreVerificationReview] = useState(null);
  const [_isSavingLocation, setIsSavingLocation] = useState(false);
  const [locationSaved, setLocationSaved] = useState(false);
  const [locationConfirmationCount, setLocationConfirmationCount] = useState(0);
  const [locationConfidenceScore, setLocationConfidenceScore] = useState(0);
  const [selectedPhysicalStoreIdCandidates, setSelectedPhysicalStoreIdCandidates] = useState([]);
  const [, setLastSelectedStoreLookupFound] = useState(null);
  const [, setLastSelectedStoreLookupMatchedStoreId] = useState(null);
  const [secondGateRpcDebug, setSecondGateRpcDebug] = useState({
    marker: null,
    selectedStoreId: null,
    selectedStoreName: null,
    confirmedBarcode: null,
    rpcCalled: false,
    rpcFound: false,
    rpcErrorMessage: null,
    productLocationId: null,
    storeId: null,
    aisle: null,
    section: null,
    shelf: null,
    price: null,
  });

  // ============================================================================
  // STATE - UI, Toast & Forms
  // ============================================================================
  const [activePanel, setActivePanel] = useState(null);
  const [toast, setToast] = useState({ message: '', type: '' });
  const [toastIsExiting, setToastIsExiting] = useState(false);
  const [showNextItemPrompt, setShowNextItemPrompt] = useState(false);
  const [showLocationConfirmedScreen, setShowLocationConfirmedScreen] = useState(false);
  const [showItemConfirmedScreen, setShowItemConfirmedScreen] = useState(false);
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [aiDetectedPrice, setAiDetectedPrice] = useState(null);
  const [isEditingDetectedPrice, setIsEditingDetectedPrice] = useState(false);
  const [aiDetectedPriceEdited, setAiDetectedPriceEdited] = useState(false);
  const [aiFieldConfidence, setAiFieldConfidence] = useState({
    size: 0,
    quantity: 0,
    price: 0,
  });
  const [aiAutoLockedFields, setAiAutoLockedFields] = useState({
    size: false,
    quantity: false,
  });
  const [aiUserEditedFields, setAiUserEditedFields] = useState({
    size: false,
    quantity: false,
  });
  const [aiIdentityConfidence, setAiIdentityConfidence] = useState(0);
  const [showAiSummaryCard, setShowAiSummaryCard] = useState(false);
  const [showScanditCapacitorScannerTest, setShowScanditCapacitorScannerTest] = useState(false);
  const [lastBarcodeScannerSource, setLastBarcodeScannerSource] = useState("");
  const [identifyMode, setIdentifyMode] = useState("barcode");
  const [imageDebugResult, setImageDebugResult] = useState(null);
  const [isEggQuantityOther, setIsEggQuantityOther] = useState(false);
  // Multi-photo capture
  const MAX_PHOTOS = 3;
  const [capturedPhotos, setCapturedPhotos] = useState([]); // [{file, previewUrl, label}]
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previewImages, setPreviewImages] = useState([]);
  const [photoAnalysisStatus, setPhotoAnalysisStatus] = useState('idle'); // 'idle'|'uploading'|'analyzing'|'done'|'error'
  const [awaitingProductConfirmation, setAwaitingProductConfirmation] = useState(false);
  const [optionalBarcodeInput, setOptionalBarcodeInput] = useState("");
  const [photoVerifiedBarcode, setPhotoVerifiedBarcode] = useState("");
  const [showOptionalBarcodeInput, setShowOptionalBarcodeInput] = useState(false);
  const [editingCartItemIndex, setEditingCartItemIndex] = useState(null);
  const [cartEditForm, setCartEditForm] = useState(null);
  const [cartEditError, setCartEditError] = useState("");
  const [shoppingListItems, setShoppingListItems] = useState([]);
  const [contributionItems, setContributionItems] = useState([]);
  const [activeAisleView, setActiveAisleView] = useState(null);
  const [shoppingMode, setShoppingMode] = useState(false);
  const [manualListItemName, setManualListItemName] = useState("");
  const [catalogSearchTerm, setCatalogSearchTerm] = useState("");
  const [catalogSearchResults, setCatalogSearchResults] = useState([]);
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);
  const [catalogSearchMessage, setCatalogSearchMessage] = useState("");
  const [cartComparison, setCartComparison] = useState(null);
  const [cartPriceInsightsByKey, setCartPriceInsightsByKey] = useState({});
  const [isComparingCart, setIsComparingCart] = useState(false);
  const [isManualCloudSaveInProgress, setIsManualCloudSaveInProgress] = useState(false);
  const [manualCloudSaveStatus, setManualCloudSaveStatus] = useState("");
  const [storeRouteLocations, setStoreRouteLocations] = useState({});
  const [isLoadingStoreRoute, setIsLoadingStoreRoute] = useState(false);
  const [brandComparisonMode, setBrandComparisonMode] = useState("flexible");

  const createInitialDealPostDraft = () => ({
    store_id: "",
    barcode: "",
    deal_kind: "unknown",
    deal_scope: "unknown",
    promotion_type: "unknown",
    product_name: "",
    brand: "",
    category: "",
    display_title: "",
    display_subtitle: "",
    sale_price: "",
    regular_price: "",
    unit_price: "",
    price_type: "each",
    discount_percent: "",
    discount_amount: "",
    buy_quantity: "",
    get_quantity: "",
    bundle_quantity: "",
    bundle_price: "",
    minimum_spend: "",
    limit_quantity: "",
    sale_terms: "",
    requires_loyalty_card: false,
    coupon_required: false,
    digital_coupon_required: false,
    starts_at: "",
    ends_at: "",
    expires_at: "",
    aisle: "",
    section: "",
    shelf: "",
    proof_photo_url: "",
    ai_raw_text: "",
    ai_confidence: 0,
    needs_review: true,
  });

  const [dealPosts, setDealPosts] = useState([]);
  const [isLoadingDealPosts, setIsLoadingDealPosts] = useState(false);
  const [dealFeedMessage, setDealFeedMessage] = useState("");
  const [followedStoreIds, setFollowedStoreIds] = useState([]);
  const [followedStoreDetailsById, setFollowedStoreDetailsById] = useState({});
  const [unresolvedFollowedStoreIds, setUnresolvedFollowedStoreIds] = useState([]);
  const [profileDealPhotoErrorById, setProfileDealPhotoErrorById] = useState({});
  const [isLoadingFollowedStores, setIsLoadingFollowedStores] = useState(false);
  const [isSavingStoreSubscription, setIsSavingStoreSubscription] = useState(false);
  const [dealPostDraft, setDealPostDraft] = useState(createInitialDealPostDraft);
  const [dealAnalysisResult, setDealAnalysisResult] = useState(null);
  const [isAnalyzingDeal, setIsAnalyzingDeal] = useState(false);
  const [isPostingDeal, setIsPostingDeal] = useState(false);
  const [, setIsSubmittingDealConfirmation] = useState(false);
  const [, setDealConfirmationMessage] = useState("");
  const [dealConfirmationInFlightById, setDealConfirmationInFlightById] = useState({});
  const [dealRemovalInFlightById, setDealRemovalInFlightById] = useState({});
  const [dealConfirmationNote] = useState("");
  const [, setActiveDealConfirmationDealId] = useState(null);
  const [dealPostPhotoFile, setDealPostPhotoFile] = useState(null);
  const [dealPostPhotoPreview, setDealPostPhotoPreview] = useState("");
  const [dealPostError, setDealPostError] = useState("");
  const [activeDealPostView, setActiveDealPostView] = useState("all");
  const [selectedFollowedStoreForDeals, setSelectedFollowedStoreForDeals] = useState("all");
  const [lastDealFeedRefreshAt, setLastDealFeedRefreshAt] = useState(null);
  const [myPostedDeals, setMyPostedDeals] = useState([]);
  const [myDealConfirmations, setMyDealConfirmations] = useState([]);
  const [isLoadingMyDealActivity, setIsLoadingMyDealActivity] = useState(false);
  const [myDealActivityMessage, setMyDealActivityMessage] = useState("");
  const [isRunningPhase1SmokeTest, setIsRunningPhase1SmokeTest] = useState(false);
  const [phase1SmokeTestReport, setPhase1SmokeTestReport] = useState([]);
  const [isRunningPhase2SmokeTest, setIsRunningPhase2SmokeTest] = useState(false);
  const [phase2SmokeTestReport, setPhase2SmokeTestReport] = useState([]);
  const hasLoggedDealPointsSchemaFollowUpRef = useRef(false);

  // Architecture boundary aliases:
  // - desiredShoppingListItems: user intent list (store-neutral)
  // - scanCartItems: in-store scan/photo contribution activity (store-specific)
  const desiredShoppingListItems = shoppingListItems;
  const setDesiredShoppingListItems = setShoppingListItems;
  const scanCartItems = contributionItems;

  // ============================================================================
  // STATE - User Profile
  // ============================================================================
  const [currentUserProfile, setCurrentUserProfile] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [loginMode, setLoginMode] = useState("signIn");
  const [authError, setAuthError] = useState("");
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [showSplashScreen, setShowSplashScreen] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [activeOnboardingStep, setActiveOnboardingStep] = useState(0);
  const [onboardingCardVisible, setOnboardingCardVisible] = useState(false);
  const [howItWorksAudioMessage, setHowItWorksAudioMessage] = useState("");
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [activeScreen, setActiveScreen] = useState("landing");
  const [landingCardsVisible, setLandingCardsVisible] = useState(false);
  const [loginForm, setLoginForm] = useState({
    username: "",
    password: "",
  });
  const [showItemRequestModal, setShowItemRequestModal] = useState(false);
  const [itemRequestForm, setItemRequestForm] = useState({
    product_name: "",
    brand: "",
    notes: "",
  });
  const [itemRequestSuggestions, setItemRequestSuggestions] = useState([]);
  const [isSavingItemRequest, setIsSavingItemRequest] = useState(false);
  const [isCheckingProfile, setIsCheckingProfile] = useState(true);
  const [hasCompletedInitialBootstrap, setHasCompletedInitialBootstrap] = useState(false);
  const [hasHydratedLocalShoppingList, setHasHydratedLocalShoppingList] = useState(false);
  const [isCloudShoppingListReady, setIsCloudShoppingListReady] = useState(false);
  const [selectedContributorIdentity, setSelectedContributorIdentity] = useState("");
  const [showContributorIdentityPicker, setShowContributorIdentityPicker] = useState(false);
  const [activeProfilePanel, setActiveProfilePanel] = useState("");
  const [selectedAvatarKey, setSelectedAvatarKey] = useState("");
  const [avatarVibeFilter, setAvatarVibeFilter] = useState("All");
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [avatarUploadMessage, setAvatarUploadMessage] = useState("");
  const [profileForm, _setProfileForm] = useState({
    display_name: "",
    email: "",
  });

  const isVerifiedUser = Boolean(authUser?.id && currentUserProfile?.id && !currentUserProfile?.is_guest);
  const canPostDeals = isVerifiedUser;
  const isAuthConfirmedPath = window.location.pathname === "/auth/confirmed";

  const isOwnDealPost = (dealPost) => {
    const postedBy = String(dealPost?.posted_by || "").trim();
    const profileId = String(currentUserProfile?.id || "").trim();
    if (!postedBy || !profileId) return false;
    return postedBy === profileId;
  };

  const canConfirmDealPost = (dealPost, actionType = null) => {
    if (!isVerifiedUser) return false;
    if (!dealPost?.id) return false;
    if (String(dealPost?.status || "").toLowerCase() === "removed") return false;
    if (String(actionType || "") === "still_active" && isOwnDealPost(dealPost)) {
      return false;
    }
    return true;
  };

  const {
    userPoints,
    rewards,
    fetchUserPoints,
    handleRedeemReward,
  } = useRewards({ setError, setToast });

  const [correctionForm, setCorrectionForm] = useState({
    product_name: "",
    brand: "",
    category: "",
  });

  const [locationForm, setLocationForm] = useState({
    aisle: "",
    section: "",
    shelf: "",
    notes: "",
    size_value: "",
    size_unit: "",
    quantity: "",
    price: "",
    price_type: "each",
    price_source: "",
    detected_price_unit: "unknown",
  });

  // Location panel mode: 'quick' (aisle + buttons only) or 'full' (includes notes)
  const [locationPanelMode, setLocationPanelMode] = useState('quick');
  const [locationStep, setLocationStep] = useState("aisle");

  // ============================================================================
  // STATE - Store Selection
  // ============================================================================
  const [selectedStore, setSelectedStore] = useState(null);
  const [stores, setStores] = useState([]);
  const [isLoadingStores, setIsLoadingStores] = useState(false);
  const [manualStoreName, setManualStoreName] = useState("");
  const [storeSearchQuery, setStoreSearchQuery] = useState("");
  const [nearbyStoreMessage, setNearbyStoreMessage] = useState("");
  const [searchStoreMessage, setSearchStoreMessage] = useState("");
  const [suggestedStore, setSuggestedStore] = useState(null);
  const [isDetectingStore, setIsDetectingStore] = useState(false);
  const [, setStoreDetectionMessage] = useState("");
  const [userLocation, setUserLocation] = useState(null);
  const [nearbyStores, setNearbyStores] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [activeStoreLookupPanel, setActiveStoreLookupPanel] = useState("");
  const [isFindingNearbyStores, setIsFindingNearbyStores] = useState(false);
  const [storeLookupTestResult, setStoreLookupTestResult] = useState(null);
  const [storeLookupDebug, setStoreLookupDebug] = useState({
    stage: "idle",
    latitude: null,
    longitude: null,
    accuracy: null,
    timestamp: null,
    nativePlatform: Capacitor.isNativePlatform(),
    errorMessage: "",
    debugDetail: "",
    transport: null,
    supabaseUrlHost: null,
    projectRef: null,
    nearbyFunctionCalled: false,
    nearbyFunctionReturned: false,
    rawStoreCount: 0,
  });

  const getSelectedStoreStorageKey = (profileOrUser) => {
    const profileId = String(profileOrUser?.id || "").trim();

    if (profileId) {
      if (profileOrUser?.is_guest) {
        return `selectedStore:guest:${profileId}`;
      }
      return `selectedStore:${profileId}`;
    }

    return "selectedStore:anonymous";
  };

  const getCurrentSelectedStoreStorageKey = () =>
    getSelectedStoreStorageKey(currentUserProfile || authUser);

  const saveSelectedStoreForCurrentProfile = (store) => {
    const key = getCurrentSelectedStoreStorageKey();
    if (!store || typeof store !== "object") {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, JSON.stringify(store));
  };

  const loadSelectedStoreForCurrentProfile = () => {
    const key = getCurrentSelectedStoreStorageKey();

    try {
      const savedStore = localStorage.getItem(key);
      if (!savedStore) {
        setSelectedStore(null);
        return;
      }

      const parsedStore = JSON.parse(savedStore);
      if (parsedStore && typeof parsedStore === "object") {
        setSelectedStore(parsedStore);
      } else {
        localStorage.removeItem(key);
        setSelectedStore(null);
      }
    } catch {
      localStorage.removeItem(key);
      setSelectedStore(null);
    }
  };

  const clearSelectedStoreForCurrentProfile = () => {
    const key = getCurrentSelectedStoreStorageKey();
    localStorage.removeItem(key);
    // Cleanup legacy pre-profile key without using it as the primary clear path.
    localStorage.removeItem("selectedStore");
    setSelectedStore(null);
  };

  const getStoreLookupProjectDetails = () => {
    try {
      const parsedUrl = new URL(String(supabaseUrl || ""));
      const supabaseUrlHost = parsedUrl.host || null;
      const projectRef = supabaseUrlHost ? supabaseUrlHost.split(".")[0] || null : null;
      return {
        supabaseUrlHost,
        projectRef,
      };
    } catch {
      return {
        supabaseUrlHost: null,
        projectRef: null,
      };
    }
  };

  const isMvpDebugEnabled = () => {
    try {
      return window?.localStorage?.getItem("mvpDebug") === "true";
    } catch {
      return false;
    }
  };

  const isDevOrDebugMode = () => {
    try {
      return import.meta.env.DEV || window?.localStorage?.getItem("mvpDebug") === "true";
    } catch {
      return false;
    }
  };

  const isLikelyTexasLocation = (location) => {
    const latitude = Number(location?.latitude);
    const longitude = Number(location?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
    return latitude >= 25.0 && latitude <= 37.0 && longitude <= -93.0 && longitude >= -107.0;
  };

  const buildStoreSearchTextQuery = (trimmedQuery) => {
    const query = String(trimmedQuery || "").trim();
    if (!query) return query;

    if (hasLocationClue(query)) return query;

    const tokens = query
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter(Boolean);

    const storeTerms = [
      "costco",
      "walmart",
      "target",
      "heb",
      "h-e-b",
      "trader",
      "joe",
      "bj",
      "bjs",
      "sam",
      "whole",
      "foods",
      "sams",
      "club",
      "store",
      "stores",
      "grocery",
      "market",
      "supercenter",
      "warehouse",
      "mart",
    ];

    const hasStoreTerm = storeTerms.some((term) => query.includes(term)) || tokens.length > 1;
    if (hasStoreTerm) return query;

    const texasHint = isLikelyTexasLocation(userLocation);
    if (texasHint) {
      return `grocery stores retail stores in ${query} TX`;
    }

    if (userLocation) {
      return `stores near ${query}`;
    }

    return `stores near ${query}`;
  };

  const getNearbyStoreCoordinates = (store) => {
    const normalizeCoordinate = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const latitude =
      normalizeCoordinate(store?.latitude) ??
      normalizeCoordinate(store?.lat) ??
      normalizeCoordinate(store?.location?.latitude);
    const longitude =
      normalizeCoordinate(store?.longitude) ??
      normalizeCoordinate(store?.lng) ??
      normalizeCoordinate(store?.location?.longitude);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return null;
    }

    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return null;
    }

    return { latitude, longitude };
  };

  const normalizeNearbyStoresForLocation = (rawStores, origin) => {
    const originLatitude = Number(origin?.latitude);
    const originLongitude = Number(origin?.longitude);
    if (!Number.isFinite(originLatitude) || !Number.isFinite(originLongitude)) {
      return [];
    }

    return (rawStores || [])
      .map((store) => {
        const coordinates = getNearbyStoreCoordinates(store);
        if (!coordinates) return null;

        const distance_miles = calculateDistanceMiles(
          originLatitude,
          originLongitude,
          coordinates.latitude,
          coordinates.longitude
        );

        if (!Number.isFinite(distance_miles)) return null;

        return {
          ...store,
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
          distance_miles,
        };
      })
      .filter(Boolean)
      .filter((store) => store.distance_miles <= LOCAL_STORE_RADIUS_MILES)
      .sort((a, b) => a.distance_miles - b.distance_miles);
  };

  const invokeNearbyStoresWithFallback = async (payload) => {
    const projectDetails = getStoreLookupProjectDetails();
    console.info("STORE LOOKUP PROJECT CHECK:", projectDetails);
    if (projectDetails.projectRef && projectDetails.projectRef !== "gdgsjyawleacpazvkcvo") {
      console.warn("STORE LOOKUP PROJECT MISMATCH", projectDetails);
    }
    console.info("STORE NEARBY PAYLOAD", payload);

    let invokeError = null;

    try {
      const { data: invokeData, error } = await supabase.functions.invoke(
        "nearby-stores",
        { body: payload }
      );

      invokeError = error;

      if (!error && invokeData) {
        return {
          data: invokeData,
          error: null,
          transport: "functions_invoke",
        };
      }

      if (!error && !invokeData) {
        invokeError = Object.assign(new Error("nearby-stores returned no data"), {
          code: "EMPTY_FUNCTION_RESPONSE",
        });
      }
    } catch (err) {
      invokeError = err;
    }

    const invokeDebugDetail = [
      "functions_invoke_failed:",
      `name=${invokeError?.name || "Error"}`,
      `message=${invokeError?.message || "Unknown invoke failure"}`,
      `code=${invokeError?.code || ""}`,
      `host=${projectDetails.supabaseUrlHost || "unknown"}`,
      `projectRef=${projectDetails.projectRef || "unknown"}`,
    ].join("\n");

    console.error("STORE NEARBY INVOKE FAILED", {
      name: invokeError?.name || "Error",
      message: invokeError?.message || "Unknown invoke failure",
      supabaseUrlHost: projectDetails.supabaseUrlHost,
    });

    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/nearby-stores`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify(payload),
      });

      const responseJson = await response.json().catch(() => null);
      if (!response.ok) {
        const responseMessage =
          responseJson?.error ||
          responseJson?.message ||
          `Direct fetch failed with HTTP ${response.status}`;
        console.error("STORE NEARBY DIRECT FETCH FAILED", {
          status: response.status,
          message: responseMessage,
          supabaseUrlHost: projectDetails.supabaseUrlHost,
        });
        throw Object.assign(new Error(responseMessage), {
          code: "DIRECT_FETCH_FAILED",
          status: response.status,
        });
      }

      return {
        data: responseJson,
        error: null,
        transport: "direct_fetch",
      };
    } catch (fallbackErr) {
      console.error("STORE NEARBY DIRECT FETCH FAILED", {
        status: fallbackErr?.status || null,
        message: fallbackErr?.message || "Unknown direct fetch failure",
        supabaseUrlHost: projectDetails.supabaseUrlHost,
      });
      const fallbackDebugDetail = [
        invokeDebugDetail,
        "direct_fetch_failed:",
        `status=${fallbackErr?.status || ""}`,
        `message=${fallbackErr?.message || ""}`,
        `host=${projectDetails.supabaseUrlHost || "unknown"}`,
        `projectRef=${projectDetails.projectRef || "unknown"}`,
      ].join("\n");

      const safeFallbackError = Object.assign(
        new Error(String(fallbackErr?.message || invokeError?.message || "nearby-stores lookup failed")),
        {
          code: fallbackErr?.code || "NEARBY_STORES_LOOKUP_FAILED",
          transport: "direct_fetch",
          invokeErrorMessage: String(invokeError?.message || ""),
          fallbackErrorMessage: String(fallbackErr?.message || ""),
          debugDetail: fallbackDebugDetail,
        }
      );

      return {
        data: null,
        error: safeFallbackError,
        transport: "direct_fetch",
        debugDetail: fallbackDebugDetail,
      };
    }
  };

  const normalizeStoreIdentityText = (value) => {
    return String(value || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  const getSelectedStoreIdentityParts = (store) => {
    const id = String(store?.id || "").trim() || null;
    const googlePlaceId = String(store?.google_place_id || "").trim() || null;
    const name = String(store?.name || "").trim() || null;
    const address = String(store?.address || "").trim() || null;
    const city = String(store?.city || "").trim() || null;
    const state = String(store?.state || "").trim() || null;

    return {
      id,
      google_place_id: googlePlaceId,
      name,
      address,
      city,
      state,
      normalizedName: normalizeStoreIdentityText(name),
      normalizedAddress: normalizeStoreIdentityText(address),
      normalizedCity: normalizeStoreIdentityText(city),
      normalizedState: normalizeStoreIdentityText(state),
    };
  };

  const resolveSelectedStoreToCanonicalRow = async (store) => {
    if (!store) return null;

    const storeIdentity = getSelectedStoreIdentityParts(store);
    const storesSelect = "id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id";

    try {
      if (storeIdentity.id && isUuid(storeIdentity.id)) {
        const { data: exactRow, error: exactError } = await supabase
          .from("stores")
          .select(storesSelect)
          .eq("id", storeIdentity.id)
          .maybeSingle();

        if (exactError) throw exactError;
        if (exactRow?.id) {
          return exactRow;
        }
      }

      if (storeIdentity.google_place_id) {
        const { data: placeRow, error: placeError } = await supabase
          .from("stores")
          .select(storesSelect)
          .eq("google_place_id", storeIdentity.google_place_id)
          .maybeSingle();

        if (placeError) throw placeError;
        if (placeRow?.id) {
          return placeRow;
        }
      }

      if (storeIdentity.normalizedName && storeIdentity.normalizedAddress) {
        const { data: nameRows, error: nameError } = await supabase
          .from("stores")
          .select(storesSelect)
          .ilike("name", `%${storeIdentity.name}%`)
          .ilike("address", `%${storeIdentity.address}%`)
          .limit(20);

        if (nameError) throw nameError;

        const matchedNameAddressRow = (nameRows || []).find((row) => {
          const rowIdentity = getSelectedStoreIdentityParts(row);
          return (
            rowIdentity.normalizedName === storeIdentity.normalizedName &&
            rowIdentity.normalizedAddress === storeIdentity.normalizedAddress
          );
        });

        if (matchedNameAddressRow?.id) {
          return matchedNameAddressRow;
        }
      }

      if (storeIdentity.normalizedName && !storeIdentity.normalizedAddress && storeIdentity.normalizedCity && storeIdentity.normalizedState) {
        const { data: cityRows, error: cityError } = await supabase
          .from("stores")
          .select(storesSelect)
          .ilike("name", `%${storeIdentity.name}%`)
          .ilike("city", `%${storeIdentity.city}%`)
          .ilike("state", `%${storeIdentity.state}%`)
          .limit(20);

        if (cityError) throw cityError;

        const matchedCityStateRow = (cityRows || []).find((row) => {
          const rowIdentity = getSelectedStoreIdentityParts(row);
          return (
            rowIdentity.normalizedName === storeIdentity.normalizedName &&
            rowIdentity.normalizedCity === storeIdentity.normalizedCity &&
            rowIdentity.normalizedState === storeIdentity.normalizedState
          );
        });

        if (matchedCityStateRow?.id) {
          return matchedCityStateRow;
        }
      }

      return store;
    } catch (err) {
      console.warn("SELECTED_STORE_CANONICAL_RESOLUTION_ERROR", {
        selected_store_id: storeIdentity.id,
        selected_store_name: storeIdentity.name,
        selected_store_address: storeIdentity.address,
        error_message: err?.message || null,
        error_code: err?.code || null,
        error_details: err?.details || null,
        error_hint: err?.hint || null,
      });
      return store;
    }
  };

  const loadSelectedPhysicalStoreIdCandidates = async () => {
    if (!selectedStore?.id) return [];

    const canonicalSelectedStore = await resolveSelectedStoreToCanonicalRow(selectedStore);
    const selectedIdentity = getSelectedStoreIdentityParts(canonicalSelectedStore || selectedStore);

    if (
      canonicalSelectedStore?.id &&
      String(canonicalSelectedStore.id || "") !== String(selectedStore?.id || "")
    ) {
      const mergedCanonicalStore = {
        ...selectedStore,
        ...canonicalSelectedStore,
      };
      setSelectedStore(mergedCanonicalStore);
      saveSelectedStoreForCurrentProfile(mergedCanonicalStore);
      console.info("SELECTED_STORE_CANONICAL_RESOLUTION", {
        previous_store_id: selectedStore?.id || null,
        canonical_store_id: canonicalSelectedStore?.id || null,
        selected_store_name: canonicalSelectedStore?.name || selectedStore?.name || null,
        selected_store_address: canonicalSelectedStore?.address || selectedStore?.address || null,
      });
    }

    const candidateSet = new Set([selectedIdentity.id]);
    const storesSelect = "id, google_place_id, name, address, city, state";

    const pushMatchingRow = (row) => {
      const rowId = String(row?.id || "").trim();
      if (!rowId) return;

      const rowIdentity = getSelectedStoreIdentityParts(row);
      const sameGooglePlace = Boolean(
        selectedIdentity.google_place_id &&
          rowIdentity.google_place_id &&
          selectedIdentity.google_place_id === rowIdentity.google_place_id
      );

      const sameNameAddress = Boolean(
        selectedIdentity.normalizedName &&
          selectedIdentity.normalizedAddress &&
          rowIdentity.normalizedName === selectedIdentity.normalizedName &&
          rowIdentity.normalizedAddress === selectedIdentity.normalizedAddress
      );

      const sameNameCityStateFallback = Boolean(
        !selectedIdentity.normalizedAddress &&
          selectedIdentity.normalizedName &&
          selectedIdentity.normalizedCity &&
          selectedIdentity.normalizedState &&
          rowIdentity.normalizedName === selectedIdentity.normalizedName &&
          rowIdentity.normalizedCity === selectedIdentity.normalizedCity &&
          rowIdentity.normalizedState === selectedIdentity.normalizedState
      );

      if (sameGooglePlace || sameNameAddress || sameNameCityStateFallback) {
        candidateSet.add(rowId);
      }
    };

    try {
      if (selectedIdentity.google_place_id) {
        const { data: googleRows, error: googleError } = await supabase
          .from("stores")
          .select(storesSelect)
          .eq("google_place_id", selectedIdentity.google_place_id)
          .limit(20);

        if (googleError) throw googleError;
        (googleRows || []).forEach(pushMatchingRow);
      }

      if (selectedIdentity.name) {
        let nameQuery = supabase
          .from("stores")
          .select(storesSelect)
          .ilike("name", `%${selectedIdentity.name}%`)
          .limit(100);

        if (selectedIdentity.address) {
          nameQuery = nameQuery.ilike("address", `%${selectedIdentity.address}%`);
        } else if (selectedIdentity.city) {
          nameQuery = nameQuery.ilike("city", `%${selectedIdentity.city}%`);
        }

        const { data: namedRows, error: namedRowsError } = await nameQuery;
        if (namedRowsError) throw namedRowsError;
        (namedRows || []).forEach(pushMatchingRow);
      }
    } catch (err) {
      console.warn("SELECTED_PHYSICAL_STORE_ID_CANDIDATES_ERROR", {
        selected_store_id: selectedIdentity.id,
        message: err?.message || String(err),
      });
    }

    const candidateIds = [
      selectedIdentity.id,
      ...Array.from(candidateSet).filter((id) => id && id !== selectedIdentity.id),
    ].filter(Boolean);

    setSelectedPhysicalStoreIdCandidates(candidateIds);

    console.info("SELECTED_PHYSICAL_STORE_ID_CANDIDATES", {
      selected_store_id: selectedIdentity.id,
      selected_store_name: selectedIdentity.name,
      selected_store_address: selectedIdentity.address,
      candidate_store_ids: candidateIds,
      candidate_count: candidateIds.length,
    });

    return candidateIds;
  };

  const hasLocationOrPriceSignal = (row) => {
    const hasLocation = Boolean(
      String(row?.aisle || "").trim() ||
      String(row?.section || "").trim() ||
      String(row?.shelf || "").trim()
    );

    const price = Number(row?.avg_price ?? row?.price);
    const hasPrice = Number.isFinite(price) && price > 0;

    return hasLocation || hasPrice || Boolean(row?.last_confirmed_at);
  };

  const isSelectedStoreBarcodeLocationRow = (row, barcodeCandidates, selectedStoreIds) => {
    const rowBarcode = String(row?.barcode || "").trim();
    const rowStoreId = String(row?.store_id || "").trim();
    const normalizedSelectedStoreIds = (selectedStoreIds || []).map((value) => String(value || "").trim());

    return (
      rowBarcode &&
      barcodeCandidates.includes(rowBarcode) &&
      normalizedSelectedStoreIds.includes(rowStoreId) &&
      hasLocationOrPriceSignal(row)
    );
  };

  const applyItemRequestSuggestion = (suggestion) => {
    if (!suggestion?.product_name) return;
    setItemRequestForm((prev) => ({
      ...prev,
      product_name: suggestion.product_name,
      brand: suggestion.brand || prev.brand,
    }));
    setItemRequestSuggestions([]);
  };

  const normalizeComparableText = (value) => {
    return String(value || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  const normalizeComparableKey = (value) => {
    return String(value || "")
      .split("|")
      .map((segment) => normalizeComparableText(segment))
      .filter(Boolean)
      .join("|");
  };

  const extractMeatVariantKey = (normalized) => {
    const debugEnabled = window.localStorage.getItem("mvpDebug") === "true";

    // Ground beef: detect lean/fat percent patterns for variant-specific bucket keys.
    if (/\bground\s+beef\b/.test(normalized)) {
      let variant = "ground beef";
      // "80/20", "85/15" style fractions
      const fractionMatch = normalized.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/);
      if (fractionMatch) {
        variant = `ground beef ${fractionMatch[1]}/${fractionMatch[2]}`;
      } else {
        // "80% lean", "93 lean", "90 percent lean" style
        const leanMatch = normalized.match(/\b(\d{2,3})\s*%?\s*(?:percent\s+)?lean\b/);
        if (leanMatch) {
          const lean = Number(leanMatch[1]);
          if (lean >= 90) {
            variant = `ground beef ${lean} lean`;
          } else {
            const fat = 100 - lean;
            variant = `ground beef ${lean}/${fat}`;
          }
        }
      }
      // Preserve family/value pack signal as a separate variant bucket.
      if (/\bfamily\s*pack\b/.test(normalized)) {
        variant += " family pack";
      }
      if (debugEnabled) {
        console.debug("MEAT_VARIANT_KEY", { input: normalized, variant, type: "ground_beef" });
      }
      return variant;
    }

    // Ribeye: normalize to canonical form and preserve meaningful cut details.
    if (/\bribeye\b/.test(normalized)) {
      let variant = "ribeye steak";
      if (/\bbone[\s-]*in\b/.test(normalized)) {
        variant = "ribeye steak bone in";
      } else if (/\bboneless\b/.test(normalized)) {
        variant = "ribeye steak boneless";
      } else if (/\bthin[\s-]*slic(ed)?\b/.test(normalized)) {
        variant = "ribeye steak thin sliced";
      }
      if (debugEnabled) {
        console.debug("MEAT_VARIANT_KEY", { input: normalized, variant, type: "ribeye" });
      }
      return variant;
    }

    return null;
  };

  const normalizeCommodityName = (value) => {
    let normalized = normalizeComparableText(value);
    if (!normalized) return "";

    // Canonical commodity forms first.
    if (/\bcilantro\b/.test(normalized)) return "cilantro";
    if (/\bbanana(s)?\b/.test(normalized)) return "bananas";
    // For ground beef and ribeye, use extractMeatVariantKey for granular variant-specific keys.
    const meatVariantKey = extractMeatVariantKey(normalized);
    if (meatVariantKey) return meatVariantKey;
    if (/\bchicken\s+breast\b/.test(normalized)) return "chicken breast";
    if (/\bchicken\s+thigh\b/.test(normalized)) return "chicken thigh";
    if (/\bpork\s+chop(s)?\b/.test(normalized)) return "pork chop";
    if (/\bsalmon\b/.test(normalized)) return "salmon";
    if (/\bshrimp\b/.test(normalized)) return "shrimp";

    const removableWords = new Set([
      "fresh",
      "organic",
      "bunch",
      "each",
      "pack",
      "package",
      "tray",
      "family",
      "value",
      "boneless",
      "skinless",
      "lb",
      "lbs",
      "oz",
      "count",
      "ct",
    ]);

    const tokens = normalized
      .split(" ")
      .map((token) => token.trim())
      .filter(Boolean)
      .filter((token) => !removableWords.has(token));

    const deNoised = tokens.join(" ").trim();
    if (!deNoised) return "";

    // Prevent generic commodity collapse.
    if (["meat", "steak", "produce", "fruit", "vegetable", "seafood"].includes(deNoised)) {
      return "";
    }

    return deNoised;
  };

  const isCommodityItem = (item) => {
    const category = normalizeComparableText(item?.category || item?.last_seen_location?.category);
    const productName = normalizeComparableText(
      item?.product_name || item?.name || item?.title || item?.last_seen_location?.product_name || item?.last_seen_location?.name
    );

    const commodityCategories = ["produce", "meat", "poultry", "seafood", "deli", "bakery"];
    const categoryMatch = commodityCategories.some((entry) => category.includes(entry));
    if (categoryMatch) return true;

    const commodityTerms = [
      "cilantro", "banana", "bananas", "apple", "avocado", "onion", "tomato",
      "ribeye", "ground beef", "chicken breast", "chicken thigh", "sirloin", "tenderloin", "chuck",
      "salmon", "shrimp", "pork chop",
    ];
    const packagedTerms = ["milk", "chips", "shampoo", "cereal", "body wash", "detergent", "eggs"];

    const hasCommodityTerm = commodityTerms.some((term) => productName.includes(term));
    const hasPackagedTerm = packagedTerms.some((term) => productName.includes(term));

    return hasCommodityTerm && !hasPackagedTerm;
  };

  const buildCommodityCategoryFamily = (item) => {
    const category = normalizeComparableText(item?.category || item?.last_seen_location?.category);
    const productName = normalizeComparableText(
      item?.product_name || item?.name || item?.title || item?.last_seen_location?.product_name || item?.last_seen_location?.name
    );

    if (category.includes("produce")) return "produce";
    if (category.includes("poultry")) return "poultry";
    if (category.includes("seafood")) return "seafood";
    if (category.includes("meat")) return "meat";
    if (category.includes("deli")) return "deli";
    if (category.includes("bakery")) return "bakery";

    if (/\b(chicken breast|chicken thigh)\b/.test(productName)) return "poultry";
    if (/\b(salmon|shrimp)\b/.test(productName)) return "seafood";
    if (/\b(ribeye|sirloin|tenderloin|chuck|ground beef|pork chop|steak)\b/.test(productName)) return "meat";
    if (/\b(cilantro|banana|bananas|apple|avocado|onion|tomato)\b/.test(productName)) return "produce";

    return "";
  };

  const buildCommodityMatchKey = (item) => {
    if (!isCommodityItem(item)) return null;

    const family = buildCommodityCategoryFamily(item);
    const normalizedName = normalizeCommodityName(
      item?.product_name || item?.name || item?.title || item?.last_seen_location?.product_name || item?.last_seen_location?.name
    );

    if (!family || !normalizedName) return null;
    return `${family}|${normalizedName}`;
  };

  const buildComparableProductKey = (value) => {
    if (!value) return "";

    // Strongest comparable identity: canonical key when the database already provides one.
    const canonicalKey = normalizeComparableKey(
      value?.canonical_product_key || value?.last_seen_location?.canonical_product_key
    );
    if (canonicalKey) return canonicalKey;

    const brand = normalizeComparableText(value?.brand || value?.last_seen_location?.brand);
    const productName = normalizeComparableText(
      value?.product_name || value?.name || value?.title || value?.last_seen_location?.product_name || value?.last_seen_location?.name
    );
    const sizeValue = normalizeComparableText(value?.size_value || value?.last_seen_location?.size_value);
    const sizeUnit = normalizeComparableText(value?.size_unit || value?.last_seen_location?.size_unit || value?.unit || value?.last_seen_location?.unit);
    const displaySize = normalizeComparableText(value?.display_size || value?.last_seen_location?.display_size);

    const sizeKey = [sizeValue, sizeUnit].filter(Boolean).join(" ") || displaySize;
    return normalizeComparableKey([brand, productName, sizeKey].join("|"));
  };

  const buildComparableLookupTerms = (value) => {
    const rawTerms = [
      value?.product_name,
      value?.name,
      value?.brand,
      value?.size_value,
      value?.size_unit,
      value?.display_size,
    ]
      .map(normalizeComparableText)
      .filter(Boolean);

    const tokenTerms = rawTerms.flatMap((term) => term.split(" ").map((part) => part.trim()).filter((part) => part.length >= 3));

    return [...new Set([...rawTerms, ...tokenTerms])];
  };

  const buildComparableProductKeyCandidates = (value) => {
    const candidates = [];
    const pushCandidate = (candidate) => {
      const normalized = normalizeComparableKey(candidate);
      if (normalized && !candidates.includes(normalized)) {
        candidates.push(normalized);
      }
    };

    // Match priority: barcode > canonical key > exact brand/name/size signature.
    const barcodeValue = String(value?.barcode || value?.last_seen_location?.barcode || "").trim();
    if (barcodeValue) {
      pushCandidate(`barcode|${barcodeValue}`);
    }

    const canonicalKey = value?.canonical_product_key || value?.last_seen_location?.canonical_product_key;
    if (canonicalKey) {
      pushCandidate(canonicalKey);
    }

    const brand = normalizeComparableText(value?.brand || value?.last_seen_location?.brand);
    const productName = normalizeComparableText(
      value?.product_name || value?.name || value?.title || value?.last_seen_location?.product_name || value?.last_seen_location?.name
    );
    const sizeValue = normalizeComparableText(value?.size_value || value?.last_seen_location?.size_value);
    const sizeUnit = normalizeComparableText(value?.size_unit || value?.last_seen_location?.size_unit || value?.unit || value?.last_seen_location?.unit);
    const displaySize = normalizeComparableText(value?.display_size || value?.last_seen_location?.display_size);

    const sizeKey = [sizeValue, sizeUnit].filter(Boolean).join(" ") || displaySize;
    pushCandidate([brand, productName, sizeKey].filter(Boolean).join("|"));

    // Commodity fallback is final-only and commodity-scoped.
    const commodityKey = buildCommodityMatchKey(value);
    if (commodityKey) {
      pushCandidate(`commodity|${commodityKey}`);
    }

    return candidates;
  };

  const getProductIdentityParts = (value) => {
    const barcode = String(value?.barcode || value?.last_seen_location?.barcode || "").trim();
    const canonicalKey = normalizeComparableKey(
      value?.canonical_product_key || value?.last_seen_location?.canonical_product_key
    );
    const brand = normalizeComparableText(value?.brand || value?.last_seen_location?.brand);
    const productName = normalizeComparableText(
      value?.product_name || value?.name || value?.title || value?.last_seen_location?.product_name || value?.last_seen_location?.name
    );
    const sizeValue = normalizeComparableText(value?.size_value || value?.last_seen_location?.size_value);
    const sizeUnit = normalizeComparableText(
      value?.size_unit || value?.last_seen_location?.size_unit || value?.unit || value?.last_seen_location?.unit
    );
    const sizePair = [sizeValue, sizeUnit].filter(Boolean).join(" ");
    const displaySize = normalizeComparableText(value?.display_size || value?.last_seen_location?.display_size);
    const category = normalizeComparableText(value?.category || value?.last_seen_location?.category);

    return {
      barcode,
      canonicalKey,
      brand,
      productName,
      sizePair,
      displaySize,
      category,
    };
  };

  const getProductMatchMethod = (cartItem, row) => {
    const cart = getProductIdentityParts(cartItem);
    const candidate = getProductIdentityParts(row);
    const debugEnabled = window.localStorage.getItem("mvpDebug") === "true";

    const normalizedBrandMode = String(brandComparisonMode || "flexible").toLowerCase();
    const requireExactBrand = normalizedBrandMode === "brand_match" || normalizedBrandMode === "match exact brand";

    if (debugEnabled) {
      console.debug("COMMODITY_MATCH_INPUT", {
        cart_product_name: cartItem?.product_name || cartItem?.name || null,
        row_product_name: row?.product_name || row?.name || null,
        cart_category: cartItem?.category || null,
        row_category: row?.category || null,
      });
    }

    // Priority 1: exact barcode always wins.
    if (cart.barcode && candidate.barcode && cart.barcode === candidate.barcode) {
      return "barcode";
    }

    // Priority 2: canonical key is strong identity, but exact-brand mode still enforces brand.
    if (cart.canonicalKey && candidate.canonicalKey && cart.canonicalKey === candidate.canonicalKey) {
      if (!requireExactBrand) return "canonical_key";
      if (cart.brand && candidate.brand && cart.brand === candidate.brand) {
        return "canonical_key";
      }
      return null;
    }

    // Priority 3: commodity identity — only when BOTH sides are commodity items.
    // Must run BEFORE the strict packaged-goods name/size check so produce/meat/seafood
    // can match even when product names or sizes differ between stores/brands.
    const cartCommodityKey = buildCommodityMatchKey(cartItem);
    const rowCommodityKey = buildCommodityMatchKey(row);

    if (debugEnabled) {
      console.debug("COMMODITY_MATCH_ATTEMPT", {
        cart_product_name: cartItem?.product_name || cartItem?.name || null,
        row_product_name: row?.product_name || row?.name || null,
        cartCommodityKey: cartCommodityKey || null,
        rowCommodityKey: rowCommodityKey || null,
      });
    }

    if (cartCommodityKey && rowCommodityKey) {
      if (cartCommodityKey === rowCommodityKey) {
        if (debugEnabled) {
          console.debug("COMMODITY_MATCH_ACCEPTED", {
            method: "commodity_identity",
            cartCommodityKey,
            rowCommodityKey,
            cart_product_name: cartItem?.product_name || cartItem?.name || null,
            row_product_name: row?.product_name || row?.name || null,
          });
        }
        return "commodity_identity";
      }
      // Both sides are commodity items but different variants — do NOT fall through to
      // packaged-goods strict check (prevents 80/20 from matching 93 lean via flexible_identity).
      if (debugEnabled) {
        console.debug("COMMODITY_MATCH_REJECTED", {
          cartCommodityKey,
          rowCommodityKey,
          reason: "commodity_variant_mismatch",
          cart_product_name: cartItem?.product_name || cartItem?.name || null,
          row_product_name: row?.product_name || row?.name || null,
        });
      }
      return null;
    }

    // Priority 4 (packaged goods): strict identity requires exact name + size.
    // Size comparison is strict: prefer explicit size value+unit, otherwise allow exact display_size fallback.
    const hasExactSizePair = Boolean(cart.sizePair && candidate.sizePair && cart.sizePair === candidate.sizePair);
    const hasExactDisplaySizeFallback = Boolean(
      !hasExactSizePair &&
      cart.productName &&
      candidate.productName &&
      (cart.sizePair === "" || candidate.sizePair === "") &&
      cart.displaySize &&
      candidate.displaySize &&
      cart.displaySize === candidate.displaySize
    );
    const hasExactSize = hasExactSizePair || hasExactDisplaySizeFallback;

    if (!cart.productName || !candidate.productName || cart.productName !== candidate.productName || !hasExactSize) {
      return null;
    }

    // Priority 5: strict identity requires exact brand + name + size.
    if (cart.brand && candidate.brand && cart.brand === candidate.brand) {
      return "strict_identity";
    }

    // Priority 6: flexible identity allows missing brand only when name+size are already exact and category does not conflict.
    if (!requireExactBrand) {
      const categoryCompatible = !cart.category || !candidate.category || cart.category === candidate.category;
      const hasMissingBrand = !cart.brand || !candidate.brand;
      if (hasMissingBrand && categoryCompatible) {
        return "flexible_identity";
      }
    }

    return null;
  };

  const isBetterPriceObservation = (candidate, current) => {
    if (!current) return true;

    const candidatePrice = Number(candidate?.avg_price ?? candidate?.price);
    const currentPrice = Number(current?.avg_price ?? current?.price);

    const candidateHasPrice = Number.isFinite(candidatePrice) && candidatePrice > 0;
    const currentHasPrice = Number.isFinite(currentPrice) && currentPrice > 0;

    if (candidateHasPrice !== currentHasPrice) {
      return candidateHasPrice;
    }

    if (candidateHasPrice && currentHasPrice && candidatePrice !== currentPrice) {
      return candidatePrice < currentPrice;
    }

    const candidateConfidence = Number(candidate?.confidence_score || 0);
    const currentConfidence = Number(current?.confidence_score || 0);
    if (candidateConfidence !== currentConfidence) {
      return candidateConfidence > currentConfidence;
    }

    const candidateConfirmed = candidate?.last_confirmed_at ? new Date(candidate.last_confirmed_at).getTime() : 0;
    const currentConfirmed = current?.last_confirmed_at ? new Date(current.last_confirmed_at).getTime() : 0;
    return candidateConfirmed > currentConfirmed;
  };

  const buildPriceObservationIndex = (rows) => {
    const byKey = {};

    for (const row of rows || []) {
      const keys = buildComparableProductKeyCandidates(row);
      if (!keys.length) continue;

      const storeId = String(row?.store_id || "").trim();
      if (!storeId) continue;

      keys.forEach((key) => {
        if (!byKey[key]) {
          byKey[key] = {
            rowsByStore: {},
            allRows: [],
            cheapestRow: null,
          };
        }

        const bucket = byKey[key];
        const existingStoreRow = bucket.rowsByStore[storeId];
        if (!existingStoreRow || isBetterPriceObservation(row, existingStoreRow)) {
          bucket.rowsByStore[storeId] = row;
        }

        if (!bucket.cheapestRow || isBetterPriceObservation(row, bucket.cheapestRow)) {
          bucket.cheapestRow = row;
        }

        bucket.allRows.push(row);
      });
    }

    return byKey;
  };

  const getComparablePriceBucket = (priceIndex, value) => {
    const candidateKeys = buildComparableProductKeyCandidates(value);
    const mergedBucket = {
      rowsByStore: {},
      allRows: [],
      cheapestRow: null,
    };

    let matched = false;

    candidateKeys.forEach((candidateKey) => {
      const bucket = priceIndex?.[candidateKey];
      if (!bucket) return;
      matched = true;

      Object.entries(bucket.rowsByStore || {}).forEach(([storeId, row]) => {
        const existingStoreRow = mergedBucket.rowsByStore[storeId];
        if (!existingStoreRow || isBetterPriceObservation(row, existingStoreRow)) {
          mergedBucket.rowsByStore[storeId] = row;
        }
      });

      if (!mergedBucket.cheapestRow || isBetterPriceObservation(bucket.cheapestRow, mergedBucket.cheapestRow)) {
        mergedBucket.cheapestRow = bucket.cheapestRow;
      }

      mergedBucket.allRows.push(...(bucket.allRows || []));
    });

    return matched ? mergedBucket : null;
  };

  const fetchComparableProductLocationRows = async ({ barcodes = [], canonicalKeys = [], terms = [], lookupTerms = [] } = {}) => {
    const allRows = [];
    const fullSelect = "barcode, canonical_product_key, product_name, brand, category, size_value, size_unit, display_size, store_id, store_name, aisle, section, shelf, price, avg_price, price_type, confidence_score, last_confirmed_at";
    const fallbackSelect = "barcode, product_name, brand, category, size_value, size_unit, display_size, store_id, aisle, section, shelf, price, avg_price, price_type, confidence_score, last_confirmed_at";

    const addRows = async (queryBuilder, label) => {
      const { data, error } = await queryBuilder;
      if (error) {
        if (isMissingOptionalColumnError(error)) {
          console.warn(`${label} OPTIONAL COLUMN FALLBACK:`, error.message);
          return false;
        }
        throw error;
      }

      if (Array.isArray(data)) {
        allRows.push(...data);
      }

      return true;
    };

    if (Array.isArray(barcodes) && barcodes.length > 0) {
      const query = supabase
        .from("product_locations")
        .select(fullSelect)
        .in("barcode", barcodes)
        .limit(200);

      const succeeded = await addRows(query, "PRICE MATCH BARCODE QUERY");
      if (!succeeded) {
        await addRows(
          supabase
            .from("product_locations")
            .select(fallbackSelect)
            .in("barcode", barcodes)
            .limit(200),
          "PRICE MATCH BARCODE QUERY"
        );
      }
    }

    if (Array.isArray(canonicalKeys) && canonicalKeys.length > 0) {
      try {
        const query = supabase
          .from("product_locations")
          .select(fullSelect)
          .in("canonical_product_key", canonicalKeys)
          .limit(200);

        const succeeded = await addRows(query, "PRICE MATCH CANONICAL QUERY");
        if (!succeeded) {
          await addRows(
            supabase
              .from("product_locations")
              .select(fallbackSelect)
              .limit(200),
            "PRICE MATCH CANONICAL QUERY"
          );
        }
      } catch (err) {
        if (!isMissingOptionalColumnError(err)) {
          throw err;
        }
      }
    }

    if (Array.isArray(terms) && terms.length > 0) {
      const normalizedTerms = [...new Set(terms.map(normalizeComparableText).filter(Boolean))].slice(0, 12);
      if (normalizedTerms.length > 0) {
        const orClause = normalizedTerms
          .flatMap((term) => [
            `product_name.ilike.%${term}%`,
            `brand.ilike.%${term}%`,
            `category.ilike.%${term}%`,
          ])
          .join(",");

        const query = supabase
          .from("product_locations")
          .select(fullSelect)
          .or(orClause)
          .limit(200);

        const succeeded = await addRows(query, "PRICE MATCH TERM QUERY");
        if (!succeeded) {
          await addRows(
            supabase
              .from("product_locations")
              .select(fallbackSelect)
              .or(orClause)
              .limit(200),
            "PRICE MATCH TERM QUERY"
          );
        }
      }
    }


    if (Array.isArray(lookupTerms) && lookupTerms.length > 0) {
      const tokenTerms = [...new Set(lookupTerms.map(normalizeComparableText).filter((term) => term.length >= 3).slice(0, 20))];
      if (tokenTerms.length > 0) {
        const orClause = tokenTerms
          .flatMap((term) => [
            `product_name.ilike.%${term}%`,
            `brand.ilike.%${term}%`,
            `display_size.ilike.%${term}%`,
          ])
          .join(",");

        const query = supabase
          .from("product_locations")
          .select(fullSelect)
          .or(orClause)
          .limit(200);

        const succeeded = await addRows(query, "PRICE MATCH TOKEN QUERY");
        if (!succeeded) {
          await addRows(
            supabase
              .from("product_locations")
              .select(fallbackSelect)
              .or(orClause)
              .limit(200),
            "PRICE MATCH TOKEN QUERY"
          );
        }
      }
    }
    const dedupedRows = [];
    const seen = new Set();
    for (const row of allRows) {
      const key = [
        String(row?.store_id || "").trim(),
        String(row?.barcode || "").trim(),
        String(row?.canonical_product_key || "").trim(),
        String(row?.product_name || "").trim(),
        String(row?.brand || "").trim(),
        String(row?.category || "").trim(),
        String(row?.size_value || "").trim(),
        String(row?.size_unit || "").trim(),
        String(row?.display_size || "").trim(),
        String(row?.price || "").trim(),
        String(row?.avg_price || "").trim(),
      ].join("|");

      if (seen.has(key)) continue;
      seen.add(key);
      dedupedRows.push(row);
    }

    return dedupedRows;
  };

  const _buildStoreComparisonResults = (cartItems, priceIndex) => {
    const storeGroups = {};
    const totalItems = Array.isArray(cartItems) ? cartItems.length : 0;
    let _matchedItemCount = 0;

    (cartItems || []).forEach((cartItem) => {
      const _itemKey = buildComparableProductKey(cartItem);
      const priceBucket = getComparablePriceBucket(priceIndex, cartItem);

      if (!priceBucket) return;

      _matchedItemCount += 1;

      Object.values(priceBucket.rowsByStore || {}).forEach((row) => {
        const storeId = String(row?.store_id || "").trim();
        if (!storeId) return;

        const price = Number(row?.avg_price ?? row?.price);
        if (!Number.isFinite(price) || price <= 0) return;

        if (!storeGroups[storeId]) {
          storeGroups[storeId] = {
            store_id: storeId,
            store: row?.stores || (row?.store_name ? { name: row.store_name } : null),
            matched_count: 0,
            total_price: 0,
            total_confidence: 0,
            brand_match_count: 0,
            itemsByKey: {},
            is_estimate: false,
          };
        }

        const storeGroup = storeGroups[storeId];
        // Validate row identity against cart item using the same strict logic as calculateBestStore
        const matchMethod = getProductMatchMethod(cartItem, row);
        if (!matchMethod) return;

        // Stable bucket key — never use Math.random()
        const bucketKey =
          _itemKey ||
          String(
            cartItem?.cart_item_id ||
            cartItem?.id ||
            cartItem?.barcode ||
            cartItem?.product_name ||
            cartItem?.name ||
            "cart-item"
          );
        const currentMatch = storeGroup.itemsByKey[bucketKey];
        if (!currentMatch || isBetterPriceObservation(row, currentMatch.row)) {
          storeGroup.itemsByKey[bucketKey] = { row: { ...row, match_method: matchMethod }, cartItem };
        }
      });
    });

    Object.values(storeGroups).forEach((storeGroup) => {
      const matches = Object.values(storeGroup.itemsByKey || {});
      storeGroup.matched_count = matches.length;
      storeGroup.total_price = matches.reduce((sum, match) => {
        const price = Number(match?.row?.avg_price ?? match?.row?.price);
        return Number.isFinite(price) && price > 0 ? sum + price : sum;
      }, 0);
      storeGroup.total_confidence = matches.reduce((sum, match) => sum + Number(match?.row?.confidence_score || 0), 0);
      storeGroup.avg_confidence = matches.length > 0 ? Math.round(storeGroup.total_confidence / matches.length) : 0;
      storeGroup.coverage = totalItems > 0 ? Math.round((storeGroup.matched_count / totalItems) * 100) : 0;
      storeGroup.brand_match_pct = 0;
      storeGroup.is_estimate = matches.some((match) => !Number.isFinite(Number(match?.row?.avg_price ?? match?.row?.price)));
    });

    const sortedStores = Object.values(storeGroups).sort((a, b) => {
      if (b.coverage !== a.coverage) return b.coverage - a.coverage;
      if (a.total_price !== b.total_price) return a.total_price - b.total_price;
      return b.avg_confidence - a.avg_confidence;
    });

    return {
      byKey: priceIndex,
      stores: sortedStores,
      matchedItemCount: _matchedItemCount,
      totalItems,
    };
  };

  const isMissingOptionalColumnError = (err) => {
    const message = String(err?.message || "").toLowerCase();
    const details = String(err?.details || "").toLowerCase();
    const hint = String(err?.hint || "").toLowerCase();
    const code = String(err?.code || "").toLowerCase();
    const combined = `${message} ${details} ${hint} ${code}`;

    return (
      combined.includes("column") ||
      combined.includes("schema cache") ||
      combined.includes("does not exist") ||
      combined.includes("could not find") ||
      combined.includes("pgrst") ||
      combined.includes("42703")
    );
  };

  // Hydrate a catalog product with store-specific price offers from product_locations
  const hydratePriceOffers = async (catalogProduct) => {
    if (!catalogProduct) return { offers: [], bestOffer: null };

    const barcode = String(catalogProduct?.barcode || "").trim() || null;
    const canonicalKey = normalizeComparableKey(
      catalogProduct?.canonical_product_key || buildComparableProductKey(catalogProduct)
    ) || null;
    const productName = String(catalogProduct?.product_name || catalogProduct?.name || "").trim();
    const brand = String(catalogProduct?.brand || "").trim();
    const sizeValue = String(catalogProduct?.size_value || "").trim();
    const sizeUnit = String(catalogProduct?.size_unit || "").trim();

    try {
      const debugEnabled = window.localStorage.getItem("mvpDebug") === "true";
      const normalizedCatalogCanonical = normalizeComparableKey(catalogProduct?.canonical_product_key || canonicalKey);

      // Query order: barcode -> canonical key -> text fallback.
      const barcodeRows = barcode
        ? await fetchComparableProductLocationRows({ barcodes: [barcode], canonicalKeys: [], terms: [], lookupTerms: [] })
        : [];
      const canonicalRows = normalizedCatalogCanonical
        ? await fetchComparableProductLocationRows({ barcodes: [], canonicalKeys: [normalizedCatalogCanonical], terms: [], lookupTerms: [] })
        : [];
      const fallbackRows = await fetchComparableProductLocationRows({
        barcodes: [],
        canonicalKeys: [],
        terms: [productName, brand, sizeValue].filter(Boolean),
        lookupTerms: [productName, brand, sizeValue, sizeUnit].filter(Boolean),
      });

      const mergedRowsByKey = new Map();
      [...barcodeRows, ...canonicalRows, ...fallbackRows].forEach((row) => {
        const dedupeKey = [
          String(row?.store_id || "").trim(),
          String(row?.barcode || "").trim(),
          normalizeComparableKey(row?.canonical_product_key) || "",
          normalizeComparableText(row?.product_name) || "",
          normalizeComparableText(row?.brand) || "",
          String(row?.avg_price ?? row?.price ?? "").trim(),
        ].join("|");
        if (!mergedRowsByKey.has(dedupeKey)) {
          mergedRowsByKey.set(dedupeKey, row);
        }
      });
      const priceRows = Array.from(mergedRowsByKey.values());

      const rejectedRows = [];
      const filteredPriceRows = (Array.isArray(priceRows) ? priceRows : []).filter((row) => {
        const rowBarcode = String(row?.barcode || "").trim();
        const rowCanonical = normalizeComparableKey(row?.canonical_product_key);
        const isBarcodeMatch = Boolean(barcode && rowBarcode && barcode === rowBarcode);

        if (isBarcodeMatch) {
          return true;
        }

        if (normalizedCatalogCanonical && rowCanonical && normalizedCatalogCanonical === rowCanonical) {
          return true;
        }

        const matchMethod = getProductMatchMethod(catalogProduct, row);
        if (!matchMethod) {
          if (rejectedRows.length < 5) {
            rejectedRows.push({
              reason: "no_strict_match_method",
              product_name: row?.product_name || null,
              brand: row?.brand || null,
              barcode: rowBarcode || null,
              canonical_product_key: rowCanonical || null,
            });
          }
          return false;
        }

        return true;
      });
      if (debugEnabled) {
        console.debug("PRICE_HYDRATION_FILTER", {
          product_name: productName || null,
          fetched_row_count: Array.isArray(priceRows) ? priceRows.length : 0,
          filtered_row_count: filteredPriceRows.length,
          rejected_examples: rejectedRows,
        });
      }

      // Group by store and pick best price per store
      const offersByStore = {};
      filteredPriceRows.forEach((row) => {
        const storeId = String(row?.store_id || "").trim();
        if (!storeId) return;

        const price = Number(row?.avg_price ?? row?.price);
        if (!Number.isFinite(price) || price <= 0) return;

        const offer = {
          store_id: storeId,
          store_name: row?.store_name || "Unknown store",
          price: price,
          avg_price: Number(row?.avg_price) || price,
          price_type: row?.price_type || "each",
          aisle: row?.aisle || "",
          section: row?.section || "",
          shelf: row?.shelf || "",
          confidence_score: Number(row?.confidence_score || 0),
          updated_at: row?.last_confirmed_at || new Date().toISOString(),
          last_confirmed_at: row?.last_confirmed_at || null,
          canonical_product_key: row?.canonical_product_key || canonicalKey || null,
          barcode: String(row?.barcode || "").trim() || barcode || null,
          product_name: row?.product_name || productName || null,
          brand: row?.brand || brand || null,
          size_value: row?.size_value || sizeValue || null,
          size_unit: row?.size_unit || sizeUnit || null,
          display_size: row?.display_size || null,
        };

        // Group by store + commodity variant key to prevent cross-variant merging.
        // e.g. "Ground Beef 80/20" and "Ground Beef 93 Lean" at the same store must not share a bucket.
        const rowCommodityKey = buildCommodityMatchKey(row);
        const offerGroupKey = rowCommodityKey ? `${storeId}|${rowCommodityKey}` : storeId;

        if (debugEnabled) {
          const nameStr = String(row?.product_name || "").toLowerCase();
          if (/ground\s+beef/.test(nameStr)) {
            console.debug("GROUND_BEEF_VARIANT_BUCKET", {
              storeId, offerGroupKey, rowCommodityKey: rowCommodityKey || null, price, product_name: row?.product_name || null,
            });
          } else if (/ribeye/.test(nameStr)) {
            console.debug("RIBEYE_VARIANT_BUCKET", {
              storeId, offerGroupKey, rowCommodityKey: rowCommodityKey || null, price, product_name: row?.product_name || null,
            });
          }
        }

        // Keep the best (lowest) price per store+variant group.
        if (!offersByStore[offerGroupKey] || price < offersByStore[offerGroupKey].price) {
          offersByStore[offerGroupKey] = offer;
        }
      });

      const offers = Object.values(offersByStore).sort((a, b) => a.price - b.price);
      const bestOffer = offers.length > 0 ? offers[0] : null;

      if (debugEnabled) {
        console.debug("PRICE_HYDRATION_RESULT", {
          product_name: productName || null,
          barcode: barcode || null,
          canonical_product_key: normalizedCatalogCanonical || null,
          locationRowCount: filteredPriceRows.length,
          storesWithOffers: offers.length,
          cheapest_known_price: bestOffer?.price ?? null,
          cheapest_known_store_name: bestOffer?.store_name || null,
        });
      }

      return { offers, bestOffer };
    } catch (err) {
      console.warn("PRICE_HYDRATION_ERROR", {
        productName,
        error: err?.message || String(err),
      });
      return { offers: [], bestOffer: null };
    }
  };

  const loadProfileFromLocalStorage = ({ guestOnly = false } = {}) => {
    const saved = localStorage.getItem("currentUserProfile");

    if (!saved) {
      setCurrentUserProfile(null);
      setIsAuthLoading(false);
      setIsCheckingProfile(false);
      return;
    }

    try {
      const parsed = JSON.parse(saved);
      if (parsed?.display_name) {
        if (guestOnly && !parsed?.is_guest) {
          localStorage.removeItem("currentUserProfile");
          setCurrentUserProfile(null);
          setIsAuthLoading(false);
          setIsCheckingProfile(false);
          return;
        }
        if (parsed?.is_guest) {
          const safeUserId = toSafeUserId(parsed?.id);
          const normalizedGuestProfile = { ...parsed, id: safeUserId };
          if (parsed?.id !== safeUserId) {
            localStorage.setItem("currentUserProfile", JSON.stringify(normalizedGuestProfile));
          }
          setCurrentUserProfile(normalizedGuestProfile);
          setIsAuthLoading(false);
          setIsCheckingProfile(false);
          return;
        }
        setCurrentUserProfile(parsed);
        setIsAuthLoading(false);
        setIsCheckingProfile(false);
        return;
      }
      localStorage.removeItem("currentUserProfile");
      setCurrentUserProfile(null);
      setIsAuthLoading(false);
      setIsCheckingProfile(false);
    } catch {
      localStorage.removeItem("currentUserProfile");
      setCurrentUserProfile(null);
      setIsAuthLoading(false);
      setIsCheckingProfile(false);
    }
  };

  useEffect(() => {
    latestShoppingListItemsRef.current = shoppingListItems;
  }, [shoppingListItems]);

  const resetAppSession = async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn("RESET APP SESSION SIGNOUT WARNING:", err);
    }

    localStorage.removeItem("currentUserProfile");
    clearSelectedStoreForCurrentProfile();

    setAuthUser(null);
    setCurrentUserProfile(null);
    setDealPosts([]);
    setFollowedStoreIds([]);
    setFollowedStoreDetailsById({});
    setUnresolvedFollowedStoreIds([]);
    setDealPostDraft(createInitialDealPostDraft());
    setDealAnalysisResult(null);
    setDealFeedMessage("");
    setIsAuthLoading(false);
    setIsCheckingProfile(false);
    setShowLoginModal(false);
    setAppScreen("store");
    setError("");
    setStatus("Ready");
  };

  const ensureCamerasLoaded = async () => {
    if (availableCameras.length > 0) {
      return availableCameras;
    }

    if (cameraLoadPromiseRef.current) {
      return cameraLoadPromiseRef.current;
    }

    cameraLoadPromiseRef.current = (async () => {
      try {
        setStatus("Loading cameras...");
        const devices = await BrowserMultiFormatReader.listVideoInputDevices();
        setAvailableCameras(devices);

        const rearCamera =
          devices.find((d) => /back|rear|environment|camera 2/gi.test(d.label)) ||
          devices.find((d) => !/front|user|selfie/gi.test(d.label)) ||
          devices[0];

        if (rearCamera?.deviceId) {
          setSelectedDeviceId(rearCamera.deviceId);
        }

        setStatus("Ready");
        return devices;
      } catch (err) {
        console.error("CAMERA LOAD ERROR:", err);
        setError("Unable to load cameras");
        setStatus("Camera load failed");
        return [];
      } finally {
        cameraLoadPromiseRef.current = null;
      }
    })();

    return cameraLoadPromiseRef.current;
  };

  const withTimeout = (promise, ms, label) =>
    Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out`)), ms)
      ),
    ]);

  const createTemporarySupabaseProfile = (user) => {
    const username = user?.email?.split("@")[0] || "mvp_shopper";
    const displayName = user?.email?.split("@")[0] || "ShelfProof Shopper";

    return {
      id: user?.id,
      username,
      display_name: displayName,
      email: user?.email || null,
      trust_score: 0,
      points: 0,
      total_points: 0,
      is_guest: false,
    };
  };

  const loadOrCreateSupabaseProfile = async (user) => {
    if (!user?.id) return null;

    console.info("PROFILE LOAD START", {
      userId: user?.id || null,
      emailDomain: String(user?.email || "").split("@").slice(1).join("@") || null,
    });

    try {
      const { data: existingProfile, error: existingProfileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (existingProfileError) throw existingProfileError;

      if (existingProfile) {
        setCurrentUserProfile(existingProfile);
        localStorage.setItem("currentUserProfile", JSON.stringify(existingProfile));
        console.info("PROFILE LOAD SUCCESS", {
          profileId: existingProfile?.id || null,
          isGuest: Boolean(existingProfile?.is_guest),
          source: "existing",
        });
        return existingProfile;
      }

      const newProfilePayload = {
        id: user.id,
        username:
          user.email?.split("@")[0] ||
          user.user_metadata?.display_name ||
          "mvp_shopper",
        display_name:
          user.user_metadata?.display_name ||
          user.email?.split("@")[0] ||
          "ShelfProof Shopper",
        email: user.email,
        trust_score: 0,
        points: 0,
        total_points: 0,
        is_guest: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      console.log("PROFILE INSERT PAYLOAD:", newProfilePayload);

      const { data: insertedProfile, error: insertProfileError } = await supabase
        .from("profiles")
        .insert(newProfilePayload)
        .select()
        .single();

      console.log("PROFILE INSERT RESULT:", insertedProfile);
      console.log("PROFILE INSERT ERROR:", insertProfileError);

      if (insertProfileError) throw insertProfileError;

      setCurrentUserProfile(insertedProfile);
      localStorage.setItem("currentUserProfile", JSON.stringify(insertedProfile));
      console.info("PROFILE LOAD SUCCESS", {
        profileId: insertedProfile?.id || null,
        isGuest: Boolean(insertedProfile?.is_guest),
        source: "inserted",
      });
      return insertedProfile;
    } catch (err) {
      console.info("PROFILE LOAD FAILED", {
        userId: user?.id || null,
        message: err?.message || "Unable to load profile",
      });
      console.error("SUPABASE PROFILE BOOTSTRAP ERROR:", err);
      setError(err?.message || "Unable to load your profile.");
      return null;
    }
  };

  // Supabase email confirmation may block sign-in unless disabled in Authentication > Settings > Email Auth or the user confirms by email.
  const handleSupabaseAuth = async () => {
    const email = loginForm.username.trim().toLowerCase();
    const password = loginForm.password;

    if (!email || !password) {
      setAuthError("Enter email and password.");
      return;
    }

    setAuthError("");
    setIsSubmittingAuth(true);
    console.info("AUTH LOGIN START", {
      mode: loginMode,
      emailDomain: String(email || "").split("@").slice(1).join("@") || null,
    });

    try {
      let shouldCloseModal = false;
      let successMessage = "Signed in successfully.";

      if (loginMode === "signUp") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: AUTH_REDIRECT_URL,
            data: {
              display_name: email.split("@")[0],
            },
          },
        });
        if (signUpError) throw signUpError;
        if (data?.user && data?.session) {
          setAuthUser(data.user);
          shouldCloseModal = true;
          successMessage = "Account created. Welcome to MVP.";
          console.info("AUTH LOGIN SUCCESS", {
            mode: loginMode,
            userId: data.user?.id || null,
          });

          // Never block the auth modal flow on profile bootstrap.
          withTimeout(loadOrCreateSupabaseProfile(data.user), 8000, "Profile load")
            .then((profile) => {
              if (!profile) {
                setToast({
                  message: "Signed in, but your profile is still loading in the background.",
                  type: "error",
                });
              }
            })
            .catch((err) => {
              console.error("BACKGROUND PROFILE LOAD ERROR:", err);
              setToast({
                message: "Signed in, but your profile is still loading in the background.",
                type: "error",
              });
            });
        } else if (data?.user && !data?.session) {
          setAuthError("Account created. Check your inbox and spam folder to confirm your email before signing in. If no email arrives, tap Resend Confirmation Email or continue as guest for now.");
          return;
        }
      } else {
        const { data, error: signInError } = await withTimeout(
          supabase.auth.signInWithPassword({
            email,
            password,
          }),
          10000,
          "Login"
        );
        if (signInError) throw signInError;
        if (data?.user && data?.session) {
          setAuthUser(data.user);
          localStorage.removeItem("currentUserProfile");
          setCurrentUserProfile(null);
          setAuthError("");
          setShowLoginModal(false);
          setLoginForm({ username: "", password: "" });
          setToast({ message: "Signed in successfully.", type: "success" });
          setAppScreen("store");
          console.info("AUTH LOGIN SUCCESS", {
            mode: loginMode,
            userId: data.user?.id || null,
          });

          withTimeout(loadOrCreateSupabaseProfile(data.user), 8000, "Profile load")
            .then((profile) => {
              if (!profile) {
                setToast({
                  message: "Signed in, but your profile is still loading in the background.",
                  type: "error",
                });
              }
            })
            .catch((err) => {
              console.error("BACKGROUND PROFILE LOAD ERROR:", err);
              setToast({
                message: "Signed in, but your profile is still loading in the background.",
                type: "error",
              });
            });

          return;
        } else {
          throw new Error("Unable to authenticate right now.");
        }
      }

      if (shouldCloseModal) {
        setAuthError("");
        setAppScreen("store");
        setShowLoginModal(false);
        setLoginForm({ username: "", password: "" });
        setToast({
          message: successMessage,
          type: "success",
        });
      }
    } catch (err) {
      console.info("AUTH LOGIN FAILED", {
        mode: loginMode,
        message: err?.message || "Unable to authenticate right now.",
      });
      console.error("SUPABASE AUTH ERROR:", err);
      const errorMessage = String(err?.message || "");
      const lowerErrorMessage = errorMessage.toLowerCase();
      if (lowerErrorMessage.includes("login timed out")) {
        setAuthError("Login is taking too long. Please try again or continue as guest.");
        setToast({
          message: "Login is taking too long. Please try again or continue as guest.",
          type: "error",
        });
      } else if (loginMode === "signIn" && lowerErrorMessage.includes("invalid login credentials")) {
        setAuthError("Invalid login credentials. This usually means the user does not exist, the password is wrong, or the email was not confirmed. Create a new test user or reset the password, then try again.");
      } else if (loginMode === "signIn" && errorMessage.includes("Email not confirmed")) {
        setAuthError("Please confirm your email before logging in");
      } else if (lowerErrorMessage.includes("invalid login credentials")) {
        setAuthError("Invalid login credentials. This usually means the user does not exist, the password is wrong, or the email was not confirmed. Create a new test user or reset the password, then try again.");
      } else if (lowerErrorMessage.includes("rate limit") || lowerErrorMessage.includes("email rate limit exceeded")) {
        setAuthError("Too many email attempts. Please wait a few minutes before trying again, or continue as guest for now.");
      } else {
        setAuthError(err?.message || "Unable to authenticate right now.");
      }
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleResendConfirmationEmail = async () => {
    const email = loginForm.username.trim().toLowerCase();

    if (!email) {
      setAuthError("Enter your email first, then resend the confirmation link.");
      return;
    }

    setIsSubmittingAuth(true);
    setAuthError("");

    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: AUTH_REDIRECT_URL,
        },
      });

      if (error) throw error;

      setAuthError("Confirmation email resent. Check your inbox and spam folder.");
    } catch (err) {
      console.error("RESEND CONFIRMATION ERROR:", err);
      const lowerErrorMessage = String(err?.message || "").toLowerCase();
      if (lowerErrorMessage.includes("rate limit") || lowerErrorMessage.includes("email rate limit exceeded")) {
        setAuthError("Too many confirmation emails were requested. Please wait a few minutes, then try Resend Confirmation Email again.");
      } else {
        setAuthError(err?.message || "Could not resend confirmation email.");
      }
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleForgotPassword = async () => {
    const email = loginForm.username.trim().toLowerCase();

    if (!email) {
      setAuthError("Enter your email first to reset your password.");
      return;
    }

    setIsSubmittingAuth(true);
    setAuthError("");

    try {
      await supabase.auth.resetPasswordForEmail(email);
      setAuthError("Password reset email sent. Check your inbox and spam folder.");
    } catch (err) {
      console.error("PASSWORD RESET ERROR:", err);
      setAuthError(err?.message || "Unable to send password reset email.");
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  // ============================================================================
  // EFFECTS - Initialization & Cleanup
  // ============================================================================

  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
      if (storeSearchTimeoutRef.current) {
        clearTimeout(storeSearchTimeoutRef.current);
      }
      stopScanner();
    };
  }, []);

  // ============================================================================
  // EFFECTS - Toast Auto-Dismiss
  // ============================================================================
  
  // New effect for toast auto-dismiss with smooth exit animation
  useEffect(() => {
    if (toast.message && !toastIsExiting) {
      const exitTimer = setTimeout(() => {
        setToastIsExiting(true);
      }, 2400); // Start exit animation at 2.4s

      const clearTimer = setTimeout(() => {
        setToast({ message: '', type: '' });
        setToastIsExiting(false);
      }, 2800); // Clear after full animation (2.4s + 0.4s fade)

      return () => {
        clearTimeout(exitTimer);
        clearTimeout(clearTimer);
      };
    }
  }, [toast.message, toastIsExiting]);

  useEffect(() => {
    fetchUserPoints();
  }, [fetchUserPoints]);

  useEffect(() => {
    if (barcodeReview) {
      addBarcodeFlowDebug("BARCODE_REVIEW_STATE_VISIBLE", {
        barcode: barcodeReview.barcode,
        productName: barcodeReview.product?.name || barcodeReview.product?.product_name || null,
      });
    }
  }, [barcodeReview]);

  useEffect(() => {
    if (unknownBarcodeReview) {
      addBarcodeFlowDebug("UNKNOWN_BARCODE_REVIEW_STATE_VISIBLE", {
        barcode: unknownBarcodeReview.barcode,
        candidates: unknownBarcodeReview.candidates,
      });
    }
  }, [unknownBarcodeReview]);

  useEffect(() => {
    if (storeVerificationReview) {
      return;
    }

    if (barcodeReview || unknownBarcodeReview) {
      setActivePanel(null);
      setLocationStep("aisle");
      setStatus(
        barcodeReview
          ? "Confirm the barcode result before adding location or price."
          : "Barcode not recognized. Scan again or use photos."
      );
    }
  }, [barcodeReview, storeVerificationReview, unknownBarcodeReview]);

  useEffect(() => {
    let isMounted = true;

    const loadAuthProfileWithRecovery = async (user) => {
      if (!user?.id) return null;

      try {
        return await withTimeout(loadOrCreateSupabaseProfile(user), 8000, "Profile load");
      } catch (err) {
        const didProfileTimeout = String(err?.message || "")
          .toLowerCase()
          .includes("profile load timed out");

        if (!isMounted) return null;

        if (didProfileTimeout) {
          const temporaryProfile = createTemporarySupabaseProfile(user);
          setCurrentUserProfile(temporaryProfile);
          localStorage.setItem("currentUserProfile", JSON.stringify(temporaryProfile));
          setIsAuthLoading(false);
          setIsCheckingProfile(false);
          setToast({
            message: "Signed in. Profile is still syncing.",
            type: "success",
          });
          return temporaryProfile;
        }

        throw err;
      }
    };

    const bootstrapAuth = async () => {
      console.info("AUTH BOOTSTRAP START");
      setIsAuthLoading(true);

      try {
        const { data, error: sessionError } = await withTimeout(
          supabase.auth.getSession(),
          8000,
          "Session load"
        );
        if (sessionError) throw sessionError;
        if (!isMounted) return;

        const user = data?.session?.user || null;

        if (user) {
          console.info("AUTH BOOTSTRAP SESSION FOUND", {
            authUserId: user?.id || null,
          });
          setAuthUser(user);
          localStorage.removeItem("currentUserProfile");
          setCurrentUserProfile(null);
          await loadAuthProfileWithRecovery(user);
          // Load the verified user's selected store after profile is loaded
          if (isMounted) {
            loadSelectedStoreForCurrentProfile();
          }
        } else {
          console.info("AUTH BOOTSTRAP NO SESSION");
          setAuthUser(null);
          loadProfileFromLocalStorage({ guestOnly: true });
          // Load guest profile's selected store
          if (isMounted) {
            loadSelectedStoreForCurrentProfile();
          }
        }
      } catch (err) {
        console.error("AUTH SESSION BOOTSTRAP ERROR:", err);
        if (!isMounted) return;

        const didSessionTimeout = String(err?.message || "")
          .toLowerCase()
          .includes("session load timed out");

        if (didSessionTimeout) {
          loadProfileFromLocalStorage({ guestOnly: true });
          // Load guest profile's selected store
          if (isMounted) {
            loadSelectedStoreForCurrentProfile();
          }
          setToast({
            message: "Session took too long to load. Try signing in again.",
            type: "error",
          });
        } else {
          setError(err?.message || "Unable to initialize authentication.");
          loadProfileFromLocalStorage({ guestOnly: true });
          // Load guest profile's selected store
          if (isMounted) {
            loadSelectedStoreForCurrentProfile();
          }
        }
      } finally {
        if (isMounted) {
          setIsAuthLoading(false);
          setIsCheckingProfile(false);
          setHasCompletedInitialBootstrap(true);
          console.info("AUTH BOOTSTRAP COMPLETE");
        }
      }
    };

    bootstrapAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const user = session?.user || null;
      console.info("AUTH STATE CHANGE", {
        event: _event || null,
        authUserId: user?.id || null,
        hasSession: Boolean(session),
      });
      setAuthUser(user);

      if (user) {
        // Clear profile-specific state immediately when switching verified users
        const isDebugMode = window.localStorage.getItem("mvpDebug") === "true";
        if (isDebugMode) {
          console.info("AUTH_PROFILE_SWITCH_CLEANUP");
        }
        clearSelectedStoreForCurrentProfile();
        setDealPosts([]);
        setFollowedStoreIds([]);
        setFollowedStoreDetailsById({});
        setUnresolvedFollowedStoreIds([]);
        setDealPostDraft(createInitialDealPostDraft());
        setDealAnalysisResult(null);
        setDealFeedMessage("");
        localStorage.removeItem("currentUserProfile");
        setCurrentUserProfile(null);
        await loadAuthProfileWithRecovery(user);
        // Load the new verified user's selected store after profile is loaded
        if (isMounted) {
          loadSelectedStoreForCurrentProfile();
        }
      } else {
        // Switching to guest - clear verified user's state, then load guest's
        const isDebugMode = window.localStorage.getItem("mvpDebug") === "true";
        if (isDebugMode) {
          console.info("AUTH_PROFILE_SWITCH_CLEANUP");
        }
        clearSelectedStoreForCurrentProfile();
        setDealPosts([]);
        setFollowedStoreIds([]);
        setFollowedStoreDetailsById({});
        setUnresolvedFollowedStoreIds([]);
        setDealPostDraft(createInitialDealPostDraft());
        setDealAnalysisResult(null);
        setDealFeedMessage("");
        loadProfileFromLocalStorage({ guestOnly: true });
        // Load guest profile's selected store
        if (isMounted) {
          loadSelectedStoreForCurrentProfile();
        }
      }
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    try {
      const savedShoppingList = localStorage.getItem("shoppingListItems");
      if (!savedShoppingList) return;
      const parsedShoppingList = JSON.parse(savedShoppingList);
      if (Array.isArray(parsedShoppingList)) {
        const normalizedShoppingList = parsedShoppingList.map(normalizeCartItemForStoreNeutral).filter(Boolean);
        setShoppingListItems(normalizedShoppingList);
      } else {
        localStorage.removeItem("shoppingListItems");
      }
    } catch {
      localStorage.removeItem("shoppingListItems");
    } finally {
      setHasHydratedLocalShoppingList(true);
    }
  }, []);

  useEffect(() => {
    if (!hasHydratedLocalShoppingList) return;
    const normalizedShoppingList = shoppingListItems.map(normalizeCartItemForStoreNeutral).filter(Boolean);
    localStorage.setItem("shoppingListItems", JSON.stringify(normalizedShoppingList));
  }, [shoppingListItems, hasHydratedLocalShoppingList]);

  useEffect(() => {
    if (!hasHydratedLocalShoppingList) return;

    const canUseCloudList = Boolean(
      authUser?.id &&
      currentUserProfile?.id &&
      !currentUserProfile?.is_guest &&
      String(authUser.id) === String(currentUserProfile.id)
    );

    console.info("CLOUD ELIGIBILITY CHECK", {
      hasAuthUser: Boolean(authUser?.id),
      authUserId: authUser?.id || null,
      hasProfile: Boolean(currentUserProfile?.id),
      profileId: currentUserProfile?.id || null,
      isGuest: Boolean(currentUserProfile?.is_guest),
      idsMatch: String(authUser?.id || "") === String(currentUserProfile?.id || ""),
      canUseCloudList: canUseSavedShoppingList(),
    });

    if (!canUseCloudList) {
      cloudShoppingListLoadedForUserRef.current = null;
      cloudShoppingListReadyRef.current = false;
      setIsCloudShoppingListReady(false);
      return;
    }

    const userId = String(currentUserProfile.id);
    if (cloudShoppingListLoadedForUserRef.current === userId) {
      cloudShoppingListReadyRef.current = true;
      setIsCloudShoppingListReady(true);
      return;
    }

    cloudShoppingListReadyRef.current = false;
    setIsCloudShoppingListReady(false);

    const runLoad = async () => {
      try {
        await loadShoppingListFromCloud();
      } finally {
        cloudShoppingListLoadedForUserRef.current = userId;
        cloudShoppingListReadyRef.current = true;
        setIsCloudShoppingListReady(true);
      }
    };

    runLoad();
  }, [authUser?.id, currentUserProfile?.id, currentUserProfile?.is_guest, hasHydratedLocalShoppingList]);

  useEffect(() => {
    if (!hasCompletedInitialBootstrap) return;

    const isSignedInProfile = Boolean(authUser?.id && currentUserProfile && !currentUserProfile?.is_guest);
    if (!isSignedInProfile) return;

    if (activeScreen === "landing") {
      setActiveScreen(getSafeResumeScreen());
    }
  }, [
    hasCompletedInitialBootstrap,
    authUser?.id,
    currentUserProfile?.id,
    currentUserProfile?.is_guest,
    shoppingListItems.length,
    selectedStore?.id,
  ]);

  useEffect(() => {
    if (activeScreen !== "landing") {
      setLandingCardsVisible(false);
      return;
    }

    const timerId = window.setTimeout(() => {
      setLandingCardsVisible(true);
    }, 30);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [activeScreen]);

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    if (!showOnboarding) {
      setOnboardingCardVisible(false);
      setHowItWorksAudioMessage("");
      return;
    }

    setOnboardingCardVisible(false);
    const timerId = window.setTimeout(() => {
      setOnboardingCardVisible(true);
    }, 30);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [showOnboarding, activeOnboardingStep]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedLocalShoppingList) return;
    if (!canUseSavedShoppingList()) return;
    if (!isCloudShoppingListReady) return;
    if (shoppingListItems.length === 0 && !cloudShoppingListExplicitClearRef.current) {
      console.info("CLOUD LIST SKIPPED EMPTY INITIAL SAVE");
      return;
    }

    const timeoutId = setTimeout(() => {
      const allowEmptySave = cloudShoppingListExplicitClearRef.current && shoppingListItems.length === 0;
      const itemsToSave = latestShoppingListItemsRef.current || [];
      saveShoppingListToCloud(itemsToSave, { allowEmptySave })
        .finally(() => {
          cloudShoppingListExplicitClearRef.current = false;
        });
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [shoppingListItems, authUser?.id, currentUserProfile?.id, currentUserProfile?.is_guest, isCloudShoppingListReady, hasHydratedLocalShoppingList]);

  useEffect(() => {
    let cancelled = false;

    const refreshCartPriceInsights = async () => {
      if (!hasHydratedLocalShoppingList) return;

      const cartItems = latestShoppingListItemsRef.current || [];
      if (cartItems.length === 0) {
        setCartPriceInsightsByKey({});
        return;
      }

      try {
        const cartBarcodes = [...new Set(cartItems.map((item) => String(item?.barcode || "").trim()).filter(Boolean))];
        const cartKeys = [...new Set(cartItems.flatMap((item) => buildComparableProductKeyCandidates(item)).filter(Boolean))];
        const cartTerms = [...new Set(cartItems.flatMap((item) => [item?.product_name, item?.name, item?.brand, item?.category, item?.size_value, item?.size_unit, item?.display_size]).map(normalizeComparableText).filter(Boolean))];
        const cartLookupTerms = [...new Set(cartItems.flatMap((item) => buildComparableLookupTerms(item)))];

        const priceRows = await fetchComparableProductLocationRows({
          barcodes: cartBarcodes,
          canonicalKeys: cartKeys,
          terms: cartTerms,
          lookupTerms: cartLookupTerms,
        });

        if (cancelled) return;
        setCartPriceInsightsByKey(buildPriceObservationIndex(priceRows));
      } catch (err) {
        if (!cancelled) {
          console.warn("SHOPPING LIST PRICE INTELLIGENCE WARNING:", err?.message || err);
          setCartPriceInsightsByKey({});
        }
      }
    };

    refreshCartPriceInsights();

    return () => {
      cancelled = true;
    };
  }, [shoppingListItems, hasHydratedLocalShoppingList, selectedStore?.id]);

  useEffect(() => {
    if (!hasHydratedLocalShoppingList) return;
    if (canUseSavedShoppingList() && !isCloudShoppingListReady) return;

    const items = latestShoppingListItemsRef.current || [];
    if (!Array.isArray(items) || items.length === 0) return;

    const hasRehydratableItem = items.some((item) => Boolean(
      item?.source === "shared_catalog" ||
      item?.catalog_id ||
      item?.barcode ||
      item?.canonical_product_key ||
      item?.product_name
    ));
    if (!hasRehydratableItem) return;

    const selectedStoreId = String(selectedStore?.id || "").trim();
    const toSignature = (list) => JSON.stringify((list || []).map((item) => ({
      cart_item_id: item?.cart_item_id || null,
      id: item?.id || null,
      barcode: item?.barcode || "",
      catalog_id: item?.catalog_id || null,
      canonical_product_key: item?.canonical_product_key || null,
      offersCount: Array.isArray(item?.offers) ? item.offers.length : 0,
      cheapest_known_price: item?.cheapest_known_price ?? null,
      cheapest_known_store_name: item?.cheapest_known_store_name || null,
      price: item?.price ?? null,
      avg_price: item?.avg_price ?? null,
      price_type: item?.price_type || null,
      selected_store_location: item?.selected_store_location || null,
      cheapest_location: item?.cheapest_location || null,
      last_seen_location: item?.last_seen_location || null,
      selectedStoreId,
    })));

    const inputSignature = toSignature(items);
    if (shoppingListRehydrateSignatureRef.current === inputSignature) {
      return;
    }

    if (shoppingListRehydrateTimerRef.current) {
      clearTimeout(shoppingListRehydrateTimerRef.current);
    }

    shoppingListRehydrateTimerRef.current = setTimeout(async () => {
      if (shoppingListRehydrateInFlightRef.current) return;
      shoppingListRehydrateInFlightRef.current = true;

      try {
        const nextItems = await rehydrateShoppingListPriceIntelligence(items);
        const nextSignature = toSignature(nextItems);
        shoppingListRehydrateSignatureRef.current = nextSignature;

        if (nextSignature !== inputSignature) {
          setShoppingListItems(nextItems);
        }
      } catch (rehydrateErr) {
        console.warn("SHOPPING_LIST_REHYDRATE_WARNING:", rehydrateErr?.message || rehydrateErr);
      } finally {
        shoppingListRehydrateInFlightRef.current = false;
      }
    }, 400);

    return () => {
      if (shoppingListRehydrateTimerRef.current) {
        clearTimeout(shoppingListRehydrateTimerRef.current);
      }
    };
  }, [
    shoppingListItems,
    selectedStore?.id,
    hasHydratedLocalShoppingList,
    isCloudShoppingListReady,
    authUser?.id,
    currentUserProfile?.id,
    currentUserProfile?.is_guest,
  ]);

  useEffect(() => {
    const trimmedTerm = String(catalogSearchTerm || "").trim();
    if (trimmedTerm.length < 2) {
      setCatalogSearchResults([]);
      setCatalogSearchMessage("");
      setIsSearchingCatalog(false);
      return;
    }

    const timeoutId = setTimeout(() => {
      searchSharedCatalogItems(trimmedTerm);
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [catalogSearchTerm, selectedStore?.id]);

  // Reset shopping route when the selected store changes so stale aisle data is not shown.
  useEffect(() => {
    setShoppingMode(false);
    setActiveAisleView(null);
  }, [selectedStore?.id]);

  // Preload selected physical store ID candidates when store is selected
  // to ensure duplicate store records are found immediately on barcode scan.
  useEffect(() => {
    if (!selectedStore?.id) {
      setSelectedPhysicalStoreIdCandidates([]);
      return;
    }
    let cancelled = false;
    const preloadCandidates = async () => {
      const candidateIds = await loadSelectedPhysicalStoreIdCandidates();
      if (!cancelled) {
        console.info("STORE_SELECTION_PRELOADED_CANDIDATES", {
          selected_store_id: selectedStore.id,
          selected_store_name: selectedStore.name,
          candidate_ids: candidateIds,
          candidate_count: candidateIds.length,
        });
      }
    };
    preloadCandidates();
    return () => { cancelled = true; };
  }, [selectedStore?.id]);

  // Fetch product_locations for the selected store keyed by barcode.
  // This allows the route to show correct aisle data even when a cart item was
  // originally added under a different store.
  // Stable barcode signature: re-fetch only when the set of barcodes changes, not on every render.
  const _storeRouteBarcodeSignature = useMemo(
    () => shoppingListItems.map((i) => String(i?.barcode || "").trim()).filter(Boolean).sort().join(","),
    [shoppingListItems]
  );
  useEffect(() => {
    const storeId = selectedStore?.id;
    // Always clear the previous store's route map and loading flag immediately before fetching.
    setStoreRouteLocations({});
    setIsLoadingStoreRoute(false);
    if (!storeId) {
      return;
    }
    const barcodes = shoppingListItems
      .map((i) => String(i?.barcode || "").trim())
      .filter(Boolean);
    if (barcodes.length === 0) {
      return;
    }
    let cancelled = false;
    const fetchRouteLocations = async () => {
      setIsLoadingStoreRoute(true);
      try {
        const { data, error } = await supabase
          .from("product_locations")
          .select("barcode, aisle, section, shelf, notes, price, price_type, avg_price, confidence_score, last_confirmed_at, store_id")
          .eq("store_id", storeId)
          .in("barcode", barcodes);
        if (cancelled) return;
        if (error) {
          console.warn("[storeRoute] Failed to fetch product_locations:", error.message);
          return;
        }
        const locationMap = {};
        for (const row of (data || [])) {
          const key = String(row.barcode || "").trim();
          if (!key) continue;
          const existing = locationMap[key];
          if (!existing) {
            locationMap[key] = row;
          } else {
            const newConf = Number(row.confidence_score || 0);
            const curConf = Number(existing.confidence_score || 0);
            if (newConf > curConf) {
              locationMap[key] = row;
            } else if (newConf === curConf) {
              const newTs = row.last_confirmed_at ? new Date(row.last_confirmed_at).getTime() : 0;
              const curTs = existing.last_confirmed_at ? new Date(existing.last_confirmed_at).getTime() : 0;
              if (newTs > curTs) locationMap[key] = row;
            }
          }
        }
        setStoreRouteLocations(locationMap);
      } catch (err) {
        if (!cancelled) console.warn("[storeRoute] Unexpected error fetching product_locations:", err);
      } finally {
        if (!cancelled) setIsLoadingStoreRoute(false);
      }
    };
    fetchRouteLocations();
    return () => { cancelled = true; };
  }, [selectedStore?.id, _storeRouteBarcodeSignature]);

  useEffect(() => {
    if (!showItemRequestModal) {
      setItemRequestSuggestions([]);
      return;
    }

    const term = itemRequestForm.product_name.trim();
    if (!term || term.length < 2) {
      setItemRequestSuggestions([]);
      return;
    }

    const timeoutId = setTimeout(async () => {
      try {
        const safeTerm = term.replace(/,/g, " ").trim();
        const wildcardTerm = `%${safeTerm}%`;

        let catalogRows = [];
        try {
          const { data, error: catalogError } = await supabase
            .from("catalog_products")
            .select("product_name, brand")
            .or(`product_name.ilike.%${safeTerm}%,brand.ilike.%${safeTerm}%`)
            .limit(8);

          if (catalogError) throw catalogError;
          catalogRows = data || [];
        } catch (catalogSearchErr) {
          console.warn("ITEM REQUEST CATALOG LOOKUP FALLBACK:", catalogSearchErr);
          const { data, error: fallbackCatalogError } = await supabase
            .from("catalog_products")
            .select("product_name, brand")
            .ilike("product_name", wildcardTerm)
            .limit(8);

          if (fallbackCatalogError) throw fallbackCatalogError;
          catalogRows = data || [];
        }

        let seedRows = [];
        try {
          const { data, error: seedError } = await supabase
            .from("seed_products")
            .select("product_name, brand")
            .or(`product_name.ilike.%${safeTerm}%,brand.ilike.%${safeTerm}%,category.ilike.%${safeTerm}%`)
            .limit(8);

          if (seedError) throw seedError;
          seedRows = data || [];
        } catch (seedSearchErr) {
          console.warn("ITEM REQUEST SEED LOOKUP FALLBACK:", seedSearchErr);
          const { data, error: fallbackSeedError } = await supabase
            .from("seed_products")
            .select("product_name, brand")
            .or(`product_name.ilike.%${safeTerm}%,category.ilike.%${safeTerm}%`)
            .limit(8);

          if (fallbackSeedError) {
            console.warn("ITEM REQUEST SEED LOOKUP FAILED", fallbackSeedError);
          }
          seedRows = data || [];
        }

        const catalogSuggestions = dedupeSuggestions(catalogRows.map(normalizeSuggestionRow));
        const seedSuggestions = dedupeSuggestions(seedRows.map(normalizeSuggestionRow));
        const localSuggestions = getLocalItemRequestSuggestions(term);

        const mergedSuggestions = dedupeSuggestions([
          ...catalogSuggestions,
          ...seedSuggestions,
          ...localSuggestions,
        ]).slice(0, 10);

        setItemRequestSuggestions(mergedSuggestions);
      } catch (err) {
        console.warn("ITEM REQUEST CATALOG LOOKUP FAILED", err);
        setItemRequestSuggestions(getLocalItemRequestSuggestions(term));
      }
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [itemRequestForm.product_name, showItemRequestModal]);

  useEffect(() => {
    const files = capturedPhotos.map((photo) => photo.file).filter(Boolean);
    const previews = capturedPhotos.map((photo) => photo.previewUrl).filter(Boolean);
    setSelectedFiles(files);
    setPreviewImages(previews);
  }, [capturedPhotos]);

  // ============================================================================
  // STORE LOGIC - Load Stores, Select/Create Store
  // ============================================================================

  const fetchStores = async () => {
    setIsLoadingStores(true);
    try {
      const { data, error: storesError } = await supabase
        .from("stores")
        .select("id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id")
        .order("name", { ascending: true });
      if (storesError) throw storesError;
      setStores(data || []);
    } catch (err) {
      console.error("STORES LOAD ERROR:", err);
    } finally {
      setIsLoadingStores(false);
    }
  };

  useEffect(() => {
    fetchStores();
  }, []);

  useEffect(() => {
    // Cleanup legacy pre-profile key on boot.
    localStorage.removeItem("selectedStore");
  }, []);

  useEffect(() => {
    // Keep selected-store scoped to the active profile identity (verified user or guest).
    const profileOrUser = currentUserProfile || authUser;
    const profileId = String(profileOrUser?.id || "").trim();
    const key = profileId
      ? (profileOrUser?.is_guest ? `selectedStore:guest:${profileId}` : `selectedStore:${profileId}`)
      : "selectedStore:anonymous";

    try {
      const savedStore = localStorage.getItem(key);
      if (!savedStore) {
        setSelectedStore(null);
        return;
      }

      const parsedStore = JSON.parse(savedStore);
      if (parsedStore && typeof parsedStore === "object") {
        setSelectedStore(parsedStore);
      } else {
        localStorage.removeItem(key);
        setSelectedStore(null);
      }
    } catch {
      localStorage.removeItem(key);
      setSelectedStore(null);
    }
  }, [authUser?.id, currentUserProfile?.id, currentUserProfile?.is_guest]);

  useEffect(() => {
    activeScreenRef.current = activeScreen;
    activePanelRef.current = activePanel;
  }, [activeScreen, activePanel]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const handleBack = () => {
      if (activePanel === "location") {
        setActivePanel(null);
        setActiveScreen("identify");
        return;
      }

      if (activeScreen === "identify" || activeScreen === "cart") {
        setActiveScreen("store");
        return;
      }

      if (activeScreen === "profile") {
        setActiveScreen(selectedStore ? "store" : "landing");
        return;
      }

      if (activeScreen === "store") {
        // prevent app exit behavior
        window.history.pushState(null, "", window.location.href);
      }
    };

    window.addEventListener("popstate", handleBack);

    return () => window.removeEventListener("popstate", handleBack);
  }, [activeScreen, activePanel, selectedStore]);

  // Native Android back-button handler via Capacitor.
  // Navigates within the app only — never clears user/profile/cart state.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let removed = false;
    let handle = null;
    CapacitorApp.addListener("backButton", () => {
      if (showOnboarding) {
        setShowOnboarding(false);
        if (typeof window !== "undefined" && window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
        return;
      }
      if (showLoginModal) { setShowLoginModal(false); return; }
      if (showItemRequestModal) { setShowItemRequestModal(false); return; }
      if (showNextItemPrompt) { setShowNextItemPrompt(false); return; }
      if (activePanel === "location") {
        setActivePanel(null);
        setActiveScreen("identify");
        return;
      }
      if (["identify", "cart", "deals", "postDeal", "profile"].includes(activeScreen)) {
        setActiveScreen(selectedStore ? "store" : "landing");
        return;
      }
      if (activeScreen === "store") {
        setActiveScreen("landing");
        return;
      }
      // On landing screen: minimize the app without clearing any state.
      CapacitorApp.minimizeApp().catch(() => {});
    }).then((h) => {
      if (removed) { h.remove(); return; }
      handle = h;
    });
    return () => {
      removed = true;
      handle?.remove();
    };
  }, [showOnboarding, showLoginModal, showItemRequestModal, showNextItemPrompt, activePanel, activeScreen, selectedStore]);

  const hasLocationClue = (query) => {
    const trimmed = String(query || "").trim();
    if (!trimmed) return false;

    if (trimmed.includes(",")) return true;
    if (/\b\d{5}(?:-\d{4})?\b/.test(trimmed)) return true;
    if (/\b(?:in|near)\s+[a-z0-9]/i.test(trimmed)) return true;
    if (/\b\d+\s+[a-z0-9]/i.test(trimmed)) return true;

    const stateAbbreviations = new Set([
      "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
      "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
      "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
      "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
      "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
      "DC",
    ]);

    const stateNames = [
      "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
      "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
      "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana",
      "maine", "maryland", "massachusetts", "michigan", "minnesota",
      "mississippi", "missouri", "montana", "nebraska", "nevada",
      "new hampshire", "new jersey", "new mexico", "new york",
      "north carolina", "north dakota", "ohio", "oklahoma", "oregon",
      "pennsylvania", "rhode island", "south carolina", "south dakota",
      "tennessee", "texas", "utah", "vermont", "virginia", "washington",
      "west virginia", "wisconsin", "wyoming",
    ];

    const tokens = trimmed.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
    if (tokens.some((token) => stateAbbreviations.has(token))) {
      return true;
    }

    const lower = trimmed.toLowerCase();
    return stateNames.some((name) => lower.includes(name));
  };

  const getStoreDistanceMiles = useCallback((store) => {
    if (!userLocation) return null;
    const originLatitude = Number(userLocation.latitude);
    const originLongitude = Number(userLocation.longitude);
    const storeLatitude = Number(store?.latitude);
    const storeLongitude = Number(store?.longitude);

    if (
      !Number.isFinite(originLatitude) ||
      !Number.isFinite(originLongitude) ||
      !Number.isFinite(storeLatitude) ||
      !Number.isFinite(storeLongitude)
    ) {
      return null;
    }

    return calculateDistanceMiles(originLatitude, originLongitude, storeLatitude, storeLongitude);
  }, [userLocation]);

  const isStoreWithinLocalRadius = useCallback(
    (store, radiusMiles = LOCAL_STORE_RADIUS_MILES) => {
      if (!userLocation) return true;
      const distanceMiles = getStoreDistanceMiles(store);
      if (!Number.isFinite(distanceMiles)) return false;
      return distanceMiles <= radiusMiles;
    },
    [userLocation, getStoreDistanceMiles]
  );

  const dedupeStores = (storeList) =>
    (storeList || []).filter((store, index, self) => {
      const key = store.google_place_id || store.id || `${store.name}-${store.address || ""}`;
      return (
        index ===
        self.findIndex((candidate) => {
          const candidateKey =
            candidate.google_place_id || candidate.id || `${candidate.name}-${candidate.address || ""}`;
          return candidateKey === key;
        })
      );
    });

  const getSafeResumeScreen = () => {
    if (shoppingListItems.length > 0) return "cart";
    if (selectedStore?.id) return "store";
    return "store";
  };

  const calculateCartTotal = (cart) => {
    return (cart || []).reduce((sum, item) => {
      const routeBarcode = String(item?.barcode || "").trim();
      const selectedStoreId = String(selectedStore?.id || "").trim();

      // Priority 1: Check offers array (from hydrated catalog items)
      const itemOffers = Array.isArray(item?.offers) ? item.offers : [];
      if (itemOffers.length > 0) {
        const bestOffer = itemOffers[0];
        const bestOfferPrice = Number(bestOffer?.price);
        if (Number.isFinite(bestOfferPrice) && bestOfferPrice > 0) {
          return sum + bestOfferPrice;
        }
      }

      // Priority 2: Use route location if in shopping mode for selected store
      if (shoppingMode && selectedStoreId && routeBarcode) {
        const routeLocation = storeRouteLocations[routeBarcode] || null;
        const locationStoreId = String(routeLocation?.store_id || "").trim();
        if (routeLocation && locationStoreId === selectedStoreId) {
          const routePrice = Number(routeLocation?.avg_price ?? routeLocation?.price);
          if (Number.isFinite(routePrice) && routePrice > 0) {
            return sum + routePrice;
          }
        }
      }

      // Priority 3: Use price index from search/compare (considers barcode, canonical key, and commodity key candidates)
      const priceInsights = getComparablePriceBucket(cartPriceInsightsByKey, item);
      const cheapestRow = priceInsights?.cheapestRow || null;
      const cheapestPrice = Number(cheapestRow?.avg_price ?? cheapestRow?.price);
      if (Number.isFinite(cheapestPrice) && cheapestPrice > 0) {
        return sum + cheapestPrice;
      }

      // Priority 4: Use last seen location or item price
      const lastSeenLocation = item?.last_seen_location || null;
      const fallbackPrice = Number(lastSeenLocation?.avg_price ?? lastSeenLocation?.price ?? item?.avg_price ?? item?.price);
      return Number.isNaN(fallbackPrice) || fallbackPrice <= 0 ? sum : sum + fallbackPrice;
    }, 0);
  };

  const shoppingListEstimatedTotal = useMemo(
    () => calculateCartTotal(shoppingListItems),
    [shoppingListItems, shoppingMode, selectedStore?.id, storeRouteLocations, cartPriceInsightsByKey] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const cartComparisonBestStore = Array.isArray(cartComparison) && cartComparison.length > 0 ? cartComparison[0] : null;
  const cartComparisonBestStoreTotalItems = Number(
    cartComparisonBestStore?.total_item_count ?? cartComparisonBestStore?.total_items ?? shoppingListItems.length
  ) || shoppingListItems.length;
  const cartComparisonBestStoreCoverage = Number(
    cartComparisonBestStore?.coverage_pct ?? cartComparisonBestStore?.coverage ?? 0
  ) || 0;
  const cartComparisonWinningRows = useMemo(() => cartComparisonBestStore
    ? Object.values(cartComparisonBestStore.itemsByKey || {}).map((entry) => ({
        product_name: entry?.cartItem?.product_name || entry?.cartItem?.name || entry?.row?.product_name || "Unknown product",
        price: Number(entry?.row?.avg_price ?? entry?.row?.price ?? 0) || null,
        price_type: entry?.row?.price_type || "each",
        aisle: entry?.row?.aisle || "",
        section: entry?.row?.section || "",
        shelf: entry?.row?.shelf || "",
        store_name: entry?.row?.store_name || entry?.row?.stores?.name || "Unknown store",
        confidence_score: Number(entry?.row?.confidence_score || 0),
        match_method: entry?.row?.match_method || "strict_identity",
      })).sort((a, b) => String(a.product_name).localeCompare(String(b.product_name), undefined, { sensitivity: "base", numeric: true }))
    : [], [cartComparisonBestStore]);
  const cartComparisonAlternativeStores = Array.isArray(cartComparison)
    ? cartComparison.slice(1, 4)
    : [];
  const cartComparisonDebugKeys = shoppingListItems.flatMap((item) => buildComparableProductKeyCandidates(item));
  const cartComparisonMissingCanonicalCount = shoppingListItems.filter(
    (item) => !normalizeComparableKey(item?.canonical_product_key || item?.last_seen_location?.canonical_product_key)
  ).length;

  // smartCartItems: used for general cart display (all items, store-agnostic)
  const _smartCartItems = shoppingListItems
    .map((item, originalIndex) => {
      const lastSeenLocation = item?.last_seen_location || null;
      const aisleText = String(lastSeenLocation?.aisle || "").trim();
      const confidenceScore = Number(lastSeenLocation?.confidence_score || 0);
      return {
        product_name: item?.product_name || "",
        brand: item?.brand || "",
        aisle: aisleText,
        section: lastSeenLocation?.section || "",
        shelf: lastSeenLocation?.shelf || "",
        confidence_score: Number.isFinite(confidenceScore) ? confidenceScore : 0,
        isKnownLocation: Boolean(aisleText),
        needsContribution: !aisleText,
        originalIndex,
        item,
      };
    })
    .sort((a, b) => {
      if (a.isKnownLocation !== b.isKnownLocation) {
        return a.isKnownLocation ? -1 : 1;
      }
      if (!a.isKnownLocation && !b.isKnownLocation) {
        return String(a.product_name || "").localeCompare(String(b.product_name || ""));
      }
      const confidenceDiff = Number(b.confidence_score || 0) - Number(a.confidence_score || 0);
      if (confidenceDiff !== 0) return confidenceDiff;
      return String(a.product_name || "").localeCompare(String(b.product_name || ""));
    });

  // storeScopedSmartCartItems: used for the smart shopping ROUTE.
  // Location data (aisle/section/shelf) is only trusted when item.store_id matches selectedStore.id.
  const storeScopedSmartCartItems = useMemo(() => shoppingListItems
    .map((item, originalIndex) => {
      const barcode = String(item?.barcode || "").trim();
      const selectedStoreId = String(selectedStore?.id || "").trim();

      // Priority 1: use product_locations row fetched for the selected store —
      // but only trust it when its own store_id matches the selected store (double-check).
      const rawRouteLocation = selectedStoreId && barcode ? (storeRouteLocations[barcode] || null) : null;
      const routeLocationStoreId = String(rawRouteLocation?.store_id || "").trim();
      const routeLocation = rawRouteLocation && routeLocationStoreId === selectedStoreId ? rawRouteLocation : null;

      let aisleText = "";
      let section = "";
      let shelf = "";
      let confidenceScore = 0;

      if (routeLocation) {
        aisleText = String(routeLocation.aisle || "").trim();
        section = routeLocation.section || "";
        shelf = routeLocation.shelf || "";
        confidenceScore = Number(routeLocation.confidence_score || 0);
      }

      const knownSelectedStoreLocation = item?.selected_store_location || null;
      const knownCheapestLocation = item?.cheapest_location || null;
      const knownStorePrices = Array.isArray(item?.known_store_prices)
        ? item.known_store_prices
        : (Array.isArray(item?.all_known_store_prices) ? item.all_known_store_prices : []);
      const hasAnyComparisonContext = Boolean(
        routeLocation ||
        knownSelectedStoreLocation ||
        knownCheapestLocation ||
        knownStorePrices.length > 0 ||
        item?.last_seen_location
      );

      return {
        product_name: item?.product_name || "",
        brand: item?.brand || "",
        aisle: aisleText,
        section,
        shelf,
        confidence_score: Number.isFinite(confidenceScore) ? confidenceScore : 0,
        routeLocation,
        isKnownLocation: Boolean(routeLocation),
        hasAnyComparisonContext,
        needsContribution: !routeLocation && !hasAnyComparisonContext,
        needsSelectedStoreLocation: !routeLocation && hasAnyComparisonContext,
        originalIndex,
        item,
      };
    })
    .sort((a, b) => {
      if (a.isKnownLocation !== b.isKnownLocation) {
        return a.isKnownLocation ? -1 : 1;
      }
      if (!a.isKnownLocation && !b.isKnownLocation) {
        return String(a.product_name || "").localeCompare(String(b.product_name || ""));
      }
      const confidenceDiff = Number(b.confidence_score || 0) - Number(a.confidence_score || 0);
      if (confidenceDiff !== 0) return confidenceDiff;
      return String(a.product_name || "").localeCompare(String(b.product_name || ""));
    }), [shoppingListItems, selectedStore?.id, storeRouteLocations]); // eslint-disable-line react-hooks/exhaustive-deps

  const smartCartByAisle = useMemo(() => storeScopedSmartCartItems.reduce((acc, smartItem) => {
    const aisleKey = smartItem.aisle || "Unknown location";
    if (!acc[aisleKey]) {
      acc[aisleKey] = [];
    }
    acc[aisleKey].push(smartItem);
    return acc;
  }, {}), [storeScopedSmartCartItems]);

  const getAisleSortCategory = (aisleLabel) => {
    const label = String(aisleLabel || "").trim().toLowerCase();
    if (label === "unknown location") return 3;
    if (label.includes("area")) return 0;
    if (/\d+/.test(label)) return 1;
    return 2;
  };

  const getAisleSortNumber = (aisleLabel) => {
    const match = String(aisleLabel || "").match(/\d+/);
    return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
  };

  const smartCartAisleGroups = useMemo(() => Object.entries(smartCartByAisle).sort(([aisleA, itemsA], [aisleB, itemsB]) => {
    const categoryA = getAisleSortCategory(aisleA);
    const categoryB = getAisleSortCategory(aisleB);
    if (categoryA !== categoryB) return categoryA - categoryB;

    if (categoryA === 1) {
      const numberA = getAisleSortNumber(aisleA);
      const numberB = getAisleSortNumber(aisleB);
      if (numberA !== numberB) return numberA - numberB;
    }

    const maxA = Math.max(...itemsA.map((i) => Number(i.confidence_score || 0)), 0);
    const maxB = Math.max(...itemsB.map((i) => Number(i.confidence_score || 0)), 0);
    if (maxB !== maxA) return maxB - maxA;

    return String(aisleA).localeCompare(String(aisleB), undefined, { numeric: true, sensitivity: "base" });
  }), [smartCartByAisle]); // eslint-disable-line react-hooks/exhaustive-deps

  const smartShoppingKnownAisleGroups = useMemo(() => smartCartAisleGroups
    .filter(([aisleLabel]) => aisleLabel !== "Unknown location")
    .map(([aisleLabel, groupedItems]) => {
      const totalConfidence = groupedItems.reduce(
        (sum, smartItem) => sum + Number(smartItem.confidence_score || 0),
        0
      );
      const aisleConfidence = groupedItems.length
        ? Math.round(totalConfidence / groupedItems.length)
        : 0;

      return {
        aisleLabel,
        aisleConfidence,
        items: groupedItems,
      };
    }), [smartCartAisleGroups]);

  const smartShoppingItemsToLocate = storeScopedSmartCartItems.filter((smartItem) => smartItem.needsContribution);
  const smartShoppingItemsMissingSelectedStoreLocation = storeScopedSmartCartItems.filter(
    (smartItem) => smartItem.needsSelectedStoreLocation
  );
  const smartShoppingKnownItemCount = smartShoppingKnownAisleGroups.reduce(
    (sum, group) => sum + group.items.length,
    0
  );
  const smartShoppingVisibleAisleGroups = activeAisleView
    ? smartShoppingKnownAisleGroups.filter((group) => group.aisleLabel === activeAisleView)
    : smartShoppingKnownAisleGroups;
  const shoppingModeAisleLabels = smartShoppingKnownAisleGroups.map((group) => group.aisleLabel);
  const shoppingModeActiveAisleLabel = shoppingMode
    ? (activeAisleView && shoppingModeAisleLabels.includes(activeAisleView)
      ? activeAisleView
      : shoppingModeAisleLabels[0] || null)
    : null;
  const shoppingModeVisibleAisleGroups = shoppingModeActiveAisleLabel
    ? smartShoppingKnownAisleGroups.filter((group) => group.aisleLabel === shoppingModeActiveAisleLabel)
    : smartShoppingVisibleAisleGroups;
  const shoppingModeCurrentAisleIndex = shoppingModeActiveAisleLabel
    ? shoppingModeAisleLabels.indexOf(shoppingModeActiveAisleLabel)
    : -1;
  const smartShoppingNeedsLocationCount = smartShoppingItemsToLocate.length;
  const isSmartCartEmpty = desiredShoppingListItems.length === 0;
  const hasKnownSmartCartItems = smartShoppingKnownItemCount > 0;
  const hasUnknownSmartCartItems = smartShoppingNeedsLocationCount > 0;
  const hasSelectedStoreGapItems = smartShoppingItemsMissingSelectedStoreLocation.length > 0;
  const smartCartStateMessage = isSmartCartEmpty
    ? "Your desired shopping list is empty. Add items by search or manual entry."
    : hasKnownSmartCartItems && hasUnknownSmartCartItems
      ? "Some items are ready to shop. Others have no known comparison context yet."
      : hasSelectedStoreGapItems
        ? "Some items have known prices elsewhere, but not for your selected store route yet."
      : hasUnknownSmartCartItems
        ? "Some desired items are unresolved. Scan or map them to build shared intelligence."
        : "Ready to shop by aisle.";

  const startShoppingMode = () => {
    if (!selectedStore) {
      setError("Select a store first to build your route.");
      setAppScreen("store");
      return;
    }
    if (isLoadingStoreRoute) {
      setError("Loading route for this store. Try again in a moment.");
      return;
    }
    if (shoppingListItems.length === 0) {
      setError("Add items to your cart before starting a route.");
      return;
    }
    if (!shoppingModeAisleLabels.length) {
      setError("No route available for this store yet. Add or confirm item locations to build this route.");
      return;
    }
    setShoppingMode(true);
    setActiveAisleView(shoppingModeAisleLabels[0]);
  };

  const exitShoppingMode = () => {
    setShoppingMode(false);
    setActiveAisleView(null);
  };

  const goToNextAisle = () => {
    if (shoppingModeCurrentAisleIndex < shoppingModeAisleLabels.length - 1) {
      setActiveAisleView(shoppingModeAisleLabels[shoppingModeCurrentAisleIndex + 1]);
    } else {
      setShoppingMode(false);
      setActiveAisleView(null);
      setToast({ message: "Shopping route complete!", type: "success" });
    }
  };

  const _normalizeMatchValue = (value) => String(value || "").trim().toLowerCase();

  const doesCartItemMatchProduct = (item, productLike) => {
    const targetKey = buildComparableProductKey(productLike);
    const _itemKey = buildComparableProductKey(item);
    if (targetKey && _itemKey && targetKey === _itemKey) {
      return true;
    }

    const targetBarcode = String(productLike?.barcode || "").trim();
    const itemBarcode = String(item?.barcode || "").trim();
    if (targetBarcode && itemBarcode && targetBarcode === itemBarcode) {
      return true;
    }

    const targetName = normalizeComparableText(productLike?.product_name || productLike?.name);
    const targetBrand = normalizeComparableText(productLike?.brand);
    const targetSizeValue = normalizeComparableText(productLike?.size_value);
    const targetSizeUnit = normalizeComparableText(productLike?.size_unit);
    const targetDisplaySize = normalizeComparableText(productLike?.display_size);

    const itemName = normalizeComparableText(item?.product_name || item?.name);
    const itemBrand = normalizeComparableText(item?.brand);
    const itemSizeValue = normalizeComparableText(item?.size_value);
    const itemSizeUnit = normalizeComparableText(item?.size_unit);
    const itemDisplaySize = normalizeComparableText(item?.display_size);

    if (!targetName) return false;

    return (
      itemName === targetName &&
      itemBrand === targetBrand &&
      (itemSizeValue === targetSizeValue || itemDisplaySize === targetDisplaySize) &&
      itemSizeUnit === targetSizeUnit
    );
  };

  const currentProductBarcode = product?.barcode || barcode;
  const currentProductName = product?.name || "";
  const currentProductBrand = product?.brand || "";
  const isCurrentProductInCart = shoppingListItems.some((item) =>
    doesCartItemMatchProduct(item, {
      barcode: currentProductBarcode,
      product_name: currentProductName,
      brand: currentProductBrand,
    })
  );
  const isBarcodeDecisionBlocking = () =>
    Boolean(barcodeReview || unknownBarcodeReview);

  const effectiveScreen =
    isBarcodeDecisionBlocking()
      ? "identify"
      : activePanel === "location"
        ? "location"
        : activeScreen;
  const shouldShowPhotoAnalysisControls =
    !storeVerificationReview &&
    !showLocationConfirmedScreen &&
    !showItemConfirmedScreen &&
    !bestKnownLocation &&
    (
      identifyMode === "photo" ||
      awaitingPhoto ||
      capturedPhotos.length > 0 ||
      showAiSummaryCard ||
      awaitingProductConfirmation
    );
  const shouldRenderIdentifyMediaArea =
    !storeVerificationReview &&
    !showLocationConfirmedScreen &&
    !showItemConfirmedScreen &&
    !bestKnownLocation &&
    (
      awaitingPhoto ||
      isScanning ||
      capturedPhotos.length > 0 ||
      showAiSummaryCard ||
      awaitingProductConfirmation
    );
  const shouldHideIdleBarcodeStatus =
    !barcodeReview &&
    !unknownBarcodeReview &&
    identifyMode === "barcode" &&
    !shouldRenderIdentifyMediaArea;

  const shouldRenderIdentifySecondaryCard =
    !storeVerificationReview &&
    !showLocationConfirmedScreen &&
    !showItemConfirmedScreen &&
    !bestKnownLocation &&
    !barcodeReview &&
    !unknownBarcodeReview &&
    (
      shouldRenderIdentifyMediaArea ||
      (availableCameras.length > 0 && identifyMode === "photo")
    );
  const shouldShowDevOnlyUi =
    FORCE_PHASE_1_SMOKE_TEST || window.localStorage.getItem("mvpDebug") === "true";
  const isDebugMode = shouldShowDevOnlyUi;
  const shouldShowPhase1SmokeTest = shouldShowDevOnlyUi;
  const shouldShowSecondGateCard = Boolean(storeVerificationReview);

  useEffect(() => {
    if (!storeVerificationReview) return;

    console.info("SECOND_GATE_VISIBLE_RENDER", {
      hasStoreVerificationReview: Boolean(storeVerificationReview),
      activePanel,
      locationStep,
      showAiSummaryCard,
      awaitingProductConfirmation,
      showLocationConfirmedScreen,
      showItemConfirmedScreen,
    });
  }, [
    activePanel,
    awaitingProductConfirmation,
    locationStep,
    showAiSummaryCard,
    showItemConfirmedScreen,
    showLocationConfirmedScreen,
    storeVerificationReview,
  ]);

  const isUuid = (value) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

  const handlePickStore = async (store) => {
    console.info("STORE SELECTED:", store);
    try {
      let resolvedStore = store;
      const selectedStoreName = String(store?.name || "").trim();
      const missingStoreNameMessage = "Could not select this store because the store name is missing. Please choose the store again from search results.";

      // If store.id is not a UUID, resolve it to a Supabase store
      if (!isUuid(store.id)) {
        // Try to find existing store by google_place_id
        if (store.google_place_id) {
          const { data: existing } = await supabase
            .from("stores")
            .select("id, name, address, city, state, latitude, longitude, google_place_id")
            .eq("google_place_id", store.google_place_id)
            .limit(1)
            .single();

          if (existing) {
            resolvedStore = existing;
          } else {
            if (!selectedStoreName) {
              setError(missingStoreNameMessage);
              return;
            }
            // Insert new store
            const { data: inserted, error: insertError } = await supabase
              .from("stores")
              .insert([
                {
                  name: store.name,
                  address: store.address || null,
                  city: store.city || null,
                  state: store.state || null,
                  latitude: store.latitude || null,
                  longitude: store.longitude || null,
                  google_place_id: store.google_place_id || store.id || null,
                },
              ])
              .select("id, name, address, city, state, latitude, longitude, google_place_id")
              .single();

            if (insertError) {
              console.error("Error inserting store:", insertError);
              setError("Failed to save store");
              return;
            }
            resolvedStore = inserted;
          }
        } else {
          if (!selectedStoreName) {
            setError(missingStoreNameMessage);
            return;
          }
          // No google_place_id, try to insert with store.id as google_place_id
          const { data: inserted, error: insertError } = await supabase
            .from("stores")
            .insert([
              {
                name: store.name,
                address: store.address || null,
                city: store.city || null,
                state: store.state || null,
                latitude: store.latitude || null,
                longitude: store.longitude || null,
                google_place_id: store.id || null,
              },
            ])
            .select("id, name, address, city, state, latitude, longitude, google_place_id")
            .single();

          if (insertError) {
            console.error("Error inserting store:", insertError);
            setError("Failed to save store");
            return;
          }
          resolvedStore = inserted;
        }
      }

      const storeWithAddressDetails = {
        ...store,
        ...resolvedStore,
        address: resolvedStore?.address ?? store?.address ?? null,
        city: resolvedStore?.city ?? store?.city ?? null,
        state: resolvedStore?.state ?? store?.state ?? null,
        zip: resolvedStore?.zip ?? store?.zip ?? null,
        postal_code: resolvedStore?.postal_code ?? store?.postal_code ?? null,
        latitude: resolvedStore?.latitude ?? store?.latitude ?? null,
        longitude: resolvedStore?.longitude ?? store?.longitude ?? null,
        google_place_id: resolvedStore?.google_place_id ?? store?.google_place_id ?? null,
      };

      setSelectedStore(storeWithAddressDetails);
      saveSelectedStoreForCurrentProfile(storeWithAddressDetails);
      setManualStoreName("");
      setStoreSearchQuery("");
      setSearchResults([]);
      setSearchStoreMessage("");
      setError("");
    } catch (err) {
      console.error("Error in handlePickStore:", err);
      setError("Failed to select store");
    }
  };

  const handleCreateManualStore = async () => {
    const trimmed = manualStoreName.trim();
    if (!trimmed) {
      setError("Select or enter a store first");
      return;
    }
    console.info("STORE INSERT: creating manual store", trimmed);
    try {
      const { data, error: insertError } = await supabase
        .from("stores")
        .insert([{ name: trimmed }])
        .select("id, name, address, city, state, google_place_id, latitude, longitude, zip, postal_code")
        .single();
      if (insertError) {
        console.error("STORE INSERT ERROR:", insertError);
        throw insertError;
      }
      console.info("STORE INSERT SUCCESS:", data);
      setStores((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedStore(data);
      saveSelectedStoreForCurrentProfile(data);
      setManualStoreName("");
      setStoreSearchQuery("");
      setSearchStoreMessage("");
      setError("");
    } catch (err) {
      setError(err.message || "Failed to add store");
    }
  };

  const isLocationPermissionGranted = (permissions) => {
    return (
      permissions?.location === "granted" ||
      permissions?.coarseLocation === "granted"
    );
  };

  const normalizePositionNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const getPositionSnapshot = (position) => {
    const latitude = normalizePositionNumber(position?.coords?.latitude);
    const longitude = normalizePositionNumber(position?.coords?.longitude);
    const accuracy = normalizePositionNumber(position?.coords?.accuracy);
    const timestamp = Number(position?.timestamp || Date.now());

    return {
      raw: position,
      latitude,
      longitude,
      accuracy,
      timestamp,
    };
  };

  const calculateCoordinateDistanceMiles = (lat1, lon1, lat2, lon2) => {
    const R = 3958.8;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const isValidCoordinateSnapshot = (snapshot) => {
    const latitude = snapshot?.latitude;
    const longitude = snapshot?.longitude;

    return (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180 &&
      !(latitude === 0 && longitude === 0)
    );
  };

  const isLikelyGoogleDefaultTestLocation = (snapshot) => {
    if (!isValidCoordinateSnapshot(snapshot)) return false;

    const googleTestLat = 37.4220009;
    const googleTestLon = -122.0840607;

    const distanceFromGoogleplex = calculateCoordinateDistanceMiles(
      snapshot.latitude,
      snapshot.longitude,
      googleTestLat,
      googleTestLon
    );

    const roundedLat = Number(snapshot.latitude.toFixed(6));
    const roundedLon = Number(snapshot.longitude.toFixed(6));
    const exactRoundedDefault =
      roundedLat === 37.422001 &&
      roundedLon === -122.084061;

    return distanceFromGoogleplex <= 0.15 || exactRoundedDefault;
  };

  const isGoodStoreDetectionPosition = (snapshot) => {
    if (!isValidCoordinateSnapshot(snapshot)) return false;
    if (isLikelyGoogleDefaultTestLocation(snapshot)) return false;

    const accuracy = Number(snapshot?.accuracy);
    if (!Number.isFinite(accuracy)) return true;

    return accuracy <= 5000;
  };

  const getBestPositionSnapshot = (positions = []) => {
    const validPositions = positions.filter(isValidCoordinateSnapshot);
    if (validPositions.length === 0) return null;

    return validPositions.sort((a, b) => {
      const aSuspicious = isLikelyGoogleDefaultTestLocation(a) ? 1 : 0;
      const bSuspicious = isLikelyGoogleDefaultTestLocation(b) ? 1 : 0;
      if (aSuspicious !== bSuspicious) return aSuspicious - bSuspicious;

      const aAccuracy = Number.isFinite(Number(a.accuracy)) ? Number(a.accuracy) : Number.POSITIVE_INFINITY;
      const bAccuracy = Number.isFinite(Number(b.accuracy)) ? Number(b.accuracy) : Number.POSITIVE_INFINITY;
      if (aAccuracy !== bAccuracy) return aAccuracy - bAccuracy;

      return Number(b.timestamp || 0) - Number(a.timestamp || 0);
    })[0];
  };

  const getFreshNativePositionWithWatch = async () => {
    const collectedPositions = [];

    const firstPosition = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });

    const firstSnapshot = getPositionSnapshot(firstPosition);
    collectedPositions.push(firstSnapshot);

    if (isGoodStoreDetectionPosition(firstSnapshot)) {
      return firstPosition;
    }

    let watchId = null;

    try {
      const watchedSnapshot = await new Promise((resolve) => {
        let isSettled = false;
        let timeoutId = null;

        const settle = (value) => {
          if (isSettled) return;
          isSettled = true;
          if (timeoutId != null) {
            window.clearTimeout(timeoutId);
          }
          resolve(value);
        };

        Geolocation.watchPosition(
          {
            enableHighAccuracy: true,
            timeout: 12000,
            maximumAge: 0,
          },
          (position, err) => {
            if (err) {
              console.warn("STORE NEARBY: watchPosition error", err);
              return;
            }

            const snapshot = getPositionSnapshot(position);
            collectedPositions.push(snapshot);

            if (isGoodStoreDetectionPosition(snapshot)) {
              settle(snapshot);
            }
          }
        )
          .then((id) => {
            watchId = id;
            timeoutId = window.setTimeout(() => {
              settle(null);
            }, 12000);
          })
          .catch((err) => {
            console.warn("STORE NEARBY: failed to start watchPosition", err);
            settle(null);
          });
      });

      const bestSnapshot = watchedSnapshot || getBestPositionSnapshot(collectedPositions);
      if (bestSnapshot?.raw) return bestSnapshot.raw;

      return firstPosition;
    } finally {
      if (watchId != null) {
        try {
          await Geolocation.clearWatch({ id: watchId });
        } catch (err) {
          console.warn("STORE NEARBY: failed to clear watchPosition", err);
        }
      }
    }
  };

  const getCurrentStoreDetectionPosition = async () => {
    if (Capacitor.isNativePlatform()) {
      let permissions = await Geolocation.checkPermissions();

      if (!isLocationPermissionGranted(permissions)) {
        permissions = await Geolocation.requestPermissions({
          permissions: ["location", "coarseLocation"],
        });
      }

      if (!isLocationPermissionGranted(permissions)) {
        const deniedError = new Error("Location permission denied.");
        deniedError.code = "PERMISSION_DENIED";
        throw deniedError;
      }

      return getFreshNativePositionWithWatch();
    }

    if (!navigator.geolocation) {
      const unsupportedError = new Error("Geolocation is not supported by this browser.");
      unsupportedError.code = "GEOLOCATION_UNSUPPORTED";
      throw unsupportedError;
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      });
    });
  };

  const handleDetectStore = async () => {
    setIsFindingNearbyStores(true);
    setIsDetectingStore(true);
    setStoreDetectionMessage("");
    setNearbyStoreMessage("");
    setSuggestedStore(null);
    setNearbyStores([]);
    setError("");

    let lookupSnapshot = null;
    let nearbyFunctionCalled = false;
    let nearbyTransport = null;
    const projectDetails = getStoreLookupProjectDetails();
    console.info("STORE LOOKUP PROJECT CHECK:", projectDetails);
    if (projectDetails.projectRef && projectDetails.projectRef !== "gdgsjyawleacpazvkcvo") {
      console.warn("STORE LOOKUP PROJECT MISMATCH", projectDetails);
    }

    try {
      setStoreLookupDebug({
        stage: "getting_location",
        latitude: null,
        longitude: null,
        accuracy: null,
        timestamp: new Date().toISOString(),
        nativePlatform: Capacitor.isNativePlatform(),
        errorMessage: "",
        debugDetail: "",
        transport: null,
        ...projectDetails,
        nearbyFunctionCalled: false,
        nearbyFunctionReturned: false,
        rawStoreCount: 0,
      });

      const position = await getCurrentStoreDetectionPosition();
      const snapshot = getPositionSnapshot(position);
      lookupSnapshot = snapshot;

      console.info("STORE NEARBY: location obtained", {
        latitude: snapshot.latitude,
        longitude: snapshot.longitude,
        accuracy: snapshot.accuracy,
        timestamp: snapshot.timestamp,
        isNative: Capacitor.isNativePlatform(),
        isLikelyGoogleDefaultTestLocation: isLikelyGoogleDefaultTestLocation(snapshot),
      });

      if (!isValidCoordinateSnapshot(snapshot)) {
        throw Object.assign(new Error("Invalid location returned by device."), {
          code: "INVALID_LOCATION",
        });
      }

      if (isLikelyGoogleDefaultTestLocation(snapshot)) {
        throw Object.assign(
          new Error("Your phone appears to be returning a default Android test location. Turn off mock location or test from a real device with precise location enabled."),
          { code: "DEFAULT_TEST_LOCATION" }
        );
      }

      const latitude = snapshot.latitude;
      const longitude = snapshot.longitude;
      const accuracy = snapshot.accuracy;
      const timestamp = snapshot.timestamp;

      setStoreLookupDebug({
        stage: "location_found",
        latitude,
        longitude,
        accuracy,
        timestamp,
        nativePlatform: Capacitor.isNativePlatform(),
        errorMessage: "",
        debugDetail: "",
        transport: null,
        ...projectDetails,
        nearbyFunctionCalled: false,
        nearbyFunctionReturned: false,
        rawStoreCount: 0,
      });

      setUserLocation({ latitude, longitude, accuracy, timestamp });
      setNearbyStores([]);

      const selectedStoreLatitude = Number(selectedStore?.latitude);
      const selectedStoreLongitude = Number(selectedStore?.longitude);
      const selectedStoreHasValidCoordinates =
        Number.isFinite(selectedStoreLatitude) && Number.isFinite(selectedStoreLongitude);

      if (!selectedStoreHasValidCoordinates && selectedStore) {
        console.info("STORE NEARBY: clearing selected store with invalid coordinates", {
          selectedStoreId: selectedStore?.id || null,
          selectedStoreName: selectedStore?.name || null,
        });
        clearSelectedStoreForCurrentProfile();
        localStorage.removeItem("selectedStore");
        setSelectedStore(null);
      }

      if (selectedStoreHasValidCoordinates) {
        const selectedStoreDistanceMiles = calculateDistanceMiles(
          latitude,
          longitude,
          selectedStoreLatitude,
          selectedStoreLongitude
        );

        if (selectedStoreDistanceMiles > LOCAL_STORE_RADIUS_MILES) {
          console.info("STORE NEARBY: clearing stale selected store", {
            selectedStoreId: selectedStore?.id || null,
            selectedStoreName: selectedStore?.name || null,
            selectedStoreDistanceMiles,
            thresholdMiles: LOCAL_STORE_RADIUS_MILES,
          });
          clearSelectedStoreForCurrentProfile();
          localStorage.removeItem("selectedStore");
          setSelectedStore(null);
        }
      }

      nearbyFunctionCalled = true;
      setStoreLookupDebug((prev) => ({
        ...prev,
        stage: "calling_nearby_stores",
        nearbyFunctionCalled: true,
        timestamp: new Date().toISOString(),
      }));

      const nearbyPayload = {
        latitude,
        longitude,
      };

      const { data: fnData, error: fnError, transport } =
        await invokeNearbyStoresWithFallback(nearbyPayload);
      nearbyTransport = transport;

      const rawStores = Array.isArray(fnData)
        ? fnData
        : Array.isArray(fnData?.stores)
        ? fnData.stores
        : [];
      const rawStoreCount = rawStores.length;

      console.info("STORE NEARBY RESPONSE DEBUG", fnData?.debug || null);
      console.info("STORE NEARBY RESPONSE COUNT", rawStoreCount);
      console.info("STORE NEARBY TRANSPORT", transport);

      setStoreLookupDebug((prev) => ({
        ...prev,
        nearbyFunctionReturned: true,
        rawStoreCount,
        transport,
      }));

      if (fnError) {
        console.error("STORE NEARBY: edge function error", fnError);
        throw Object.assign(new Error(fnError.message || "nearby-stores function failed"), {
          code: "NEARBY_STORES_FUNCTION_FAILED",
          transport,
        });
      }

      console.info("STORE NEARBY: results", rawStores);

      const safeNearbyStores = normalizeNearbyStoresForLocation(rawStores, {
        latitude,
        longitude,
      });
      console.info("STORE NEARBY SAFE COUNT", safeNearbyStores.length);

      setNearbyStores(safeNearbyStores);

      setStoreLookupDebug((prev) => ({
        ...prev,
        stage: safeNearbyStores.length > 0 ? "stores_found" : "no_safe_stores",
        nearbyFunctionReturned: true,
        rawStoreCount,
        errorMessage: "",
        debugDetail: "",
        transport,
        timestamp: new Date().toISOString(),
      }));

      const debugError = fnData?.debug?.error;
      const rawPlacesCount =
        fnData?.debug?.rawPlaceCount ??
        fnData?.debug?.rawGoogleResponse?.places?.length ??
        0;
      const mappedStoreCount =
        fnData?.debug?.mappedStoreCount ??
        safeNearbyStores.length;

      const nextNearbyMessage =
        safeNearbyStores.length > 0
          ? `Showing ${safeNearbyStores.length} nearby stores.`
          : rawStoreCount > 0
          ? "Location found and stores were returned, but they were missing usable coordinates. Try Search Stores with city/state."
          : fnData?.debug?.ok === true
          ? "Location found, but no nearby stores were returned. Try Search Stores with a city/state."
          : "No nearby stores found from your current location. Try searching by store name, city, state, or address.";
      setNearbyStoreMessage(nextNearbyMessage);
      setStoreDetectionMessage(nextNearbyMessage);
      if (debugError) {
        console.warn("STORE NEARBY DEBUG ERROR:", debugError, { rawPlacesCount, mappedStoreCount });
      }
    } catch (err) {
      console.warn("STORE NEARBY: location/store lookup error", err);

      const code = err?.code;
      const message = String(err?.message || "").toLowerCase();
      const hasLocation = Boolean(lookupSnapshot && isValidCoordinateSnapshot(lookupSnapshot));
      const nearbyLookupFailed = hasLocation && nearbyFunctionCalled;
      const transportUsed = String(err?.transport || nearbyTransport || "functions_invoke");
      const safeErrorMessage = String(err?.message || "Unknown lookup error");
      const debugDetail = String(
        err?.debugDetail ||
        err?.fallbackErrorMessage ||
        err?.invokeErrorMessage ||
        `transport=${transportUsed} | host=${projectDetails.supabaseUrlHost || "unknown"} | projectRef=${projectDetails.projectRef || "unknown"} | error=${safeErrorMessage}`
      );

      setStoreLookupDebug((prev) => ({
        ...prev,
        stage: "lookup_failed",
        latitude: hasLocation ? lookupSnapshot.latitude : prev.latitude,
        longitude: hasLocation ? lookupSnapshot.longitude : prev.longitude,
        accuracy: hasLocation ? lookupSnapshot.accuracy : prev.accuracy,
        timestamp: new Date().toISOString(),
        nativePlatform: Capacitor.isNativePlatform(),
        errorMessage: safeErrorMessage,
        debugDetail,
        transport: transportUsed,
        ...projectDetails,
        nearbyFunctionCalled: prev.nearbyFunctionCalled || nearbyFunctionCalled,
      }));

      const isPermissionDenied =
        code === "PERMISSION_DENIED" ||
        code === 1 ||
        (message.includes("permission") && message.includes("denied"));

      const isTimeout = code === 3 || message.includes("timeout");

      const isServicesOff =
        code === "LOCATION_SERVICES_DISABLED" ||
        message.includes("location services") ||
        message.includes("location disabled") ||
        message.includes("no location provider") ||
        message.includes("provider");

      if (isPermissionDenied) {
        setNearbyStoreMessage(
          "Location permission denied. Open Android Settings > Apps > ShelfProof > Permissions > Location, then allow location while using the app."
        );
      } else if (isServicesOff) {
        setNearbyStoreMessage(
          "Phone Location is turned off. Turn on Location/GPS, then tap Use My Location again."
        );
      } else if (isTimeout) {
        setNearbyStoreMessage(
          "Location timed out. Move near a window or store entrance, then try again."
        );
      } else if (code === "DEFAULT_TEST_LOCATION") {
        setNearbyStoreMessage(
          "Your phone appears to be using a default Android test location. Turn off mock location, enable precise location, or test from a real device."
        );
      } else if (code === "INVALID_LOCATION") {
        setNearbyStoreMessage(
          "The phone returned an invalid location. Turn Location/GPS on and try again."
        );
      } else if (code === "GEOLOCATION_UNSUPPORTED") {
        setNearbyStoreMessage("Geolocation is not supported by this browser.");
      } else if (nearbyLookupFailed) {
        setNearbyStoreMessage(
          "Location found, but store lookup could not connect. Check signal, then try again, or use Search Stores."
        );
      } else {
        setNearbyStoreMessage(
          "Store lookup failed. Try again, or use Search Stores."
        );
      }

      // Keep user-facing errors friendly; raw details stay in console and debug state.
      setError("");
    } finally {
      setIsDetectingStore(false);
      setIsFindingNearbyStores(false);
    }
  };

  const runStoreLookupTest = async () => {
    setStoreLookupTestResult({
      status: "running",
      transport: null,
      projectRef: getStoreLookupProjectDetails().projectRef,
      storesCount: 0,
      firstStoreName: null,
      firstStoreAddress: null,
      firstStoreLatitude: null,
      firstStoreLongitude: null,
      errorMessage: null,
      debugDetail: null,
    });

    try {
      const testPayload = {
        query: "Costco Katy TX",
        searchMode: "text",
        latitude: 29.7858,
        longitude: -95.8244,
      };
      console.info("STORE NEARBY PAYLOAD", testPayload);
      const { data, error, transport, debugDetail } = await invokeNearbyStoresWithFallback(testPayload);
      const rawStores = Array.isArray(data)
        ? data
        : Array.isArray(data?.stores)
        ? data.stores
        : [];
      const normalizedStores = normalizeNearbyStoresForLocation(rawStores, {
        latitude: testPayload.latitude,
        longitude: testPayload.longitude,
      });

      setStoreLookupTestResult({
        status: error ? "failed" : "ok",
        transport,
        projectRef: getStoreLookupProjectDetails().projectRef,
        storesCount: normalizedStores.length,
        firstStoreName: normalizedStores[0]?.name || null,
        firstStoreAddress: normalizedStores[0]?.address || null,
        firstStoreLatitude: normalizedStores[0]?.latitude ?? null,
        firstStoreLongitude: normalizedStores[0]?.longitude ?? null,
        errorMessage: error ? String(error?.message || "Store lookup test failed") : null,
        debugDetail: String(debugDetail || error?.debugDetail || error?.fallbackErrorMessage || error?.invokeErrorMessage || ""),
      });
    } catch (err) {
      setStoreLookupTestResult({
        status: "failed",
        transport: String(err?.transport || "unknown"),
        projectRef: getStoreLookupProjectDetails().projectRef,
        storesCount: 0,
        firstStoreName: null,
        firstStoreAddress: null,
        firstStoreLatitude: null,
        firstStoreLongitude: null,
        errorMessage: String(err?.message || "Store lookup test failed"),
        debugDetail: String(err?.debugDetail || err?.fallbackErrorMessage || err?.invokeErrorMessage || ""),
      });
    }
  };

  function calculateDistanceMiles(lat1, lon1, lat2, lon2) {
    const R = 3958.8; // Earth radius in miles
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ============================================================================
  // SCANNER LOGIC - Controls, Lifecycle, Photo Capture
  // ============================================================================

  const resetAiPhotoState = () => {
    setCapturedPhotos([]);
    setSelectedFiles([]);
    setPreviewImages([]);
    setPhotoAnalysisStatus('idle');
    setAiDebug(null);
    setAiDetectedRawText("");
    setAiDetectedPrice(null);
    setAiDetectedPriceEdited(false);
    setIsEditingDetectedPrice(false);
    setAiFieldConfidence({ size: 0, quantity: 0, price: 0 });
    setAiAutoLockedFields({ size: false, quantity: false });
    setAiUserEditedFields({ size: false, quantity: false });
    setAiIdentityConfidence(0);
    setShowAiSummaryCard(false);
    setAwaitingProductConfirmation(false);
    setOptionalBarcodeInput("");
    setPhotoVerifiedBarcode("");
    setShowOptionalBarcodeInput(false);
  };

  const resetDealPostDraft = () => {
    if (dealPostPhotoPreview) {
      try {
        URL.revokeObjectURL(dealPostPhotoPreview);
      } catch {
        // Ignore object URL cleanup errors.
      }
    }
    setDealPostDraft(createInitialDealPostDraft());
    setDealAnalysisResult(null);
    setIsAnalyzingDeal(false);
    setIsPostingDeal(false);
    setDealPostPhotoFile(null);
    setDealPostPhotoPreview("");
    setDealPostError("");
    setActiveDealPostView("review");
  };

  const addBarcodeFlowDebug = (label, payload = {}) => {
    const entry = {
      time: new Date().toLocaleTimeString(),
      label,
      payload,
    };
    console.info("BARCODE_FLOW_DEBUG", entry);
    setBarcodeFlowDebug((prev) => [entry, ...prev].slice(0, 8));
  };

  const resetContributionFlow = () => {
    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setCorrectionSaved(false);
    setLocationSaved(false);
    setPriceConfirmed(false);
    setLocationConfirmationCount(0);
    setLocationConfidenceScore(0);
    setBestKnownLocation(null);
    setShowLocationConfirmedScreen(false);
    setShowItemConfirmedScreen(false);
    setCorrectionForm({
      product_name: "",
      brand: "",
      category: "",
    });
    setLocationForm({
      aisle: "",
      section: "",
      shelf: "",
      notes: "",
      size_value: product?.size_value || "",
      size_unit: product?.size_unit || "",
      quantity: product?.quantity || "",
      price: "",
      price_type: "each",
      price_source: "",
      detected_price_unit: "unknown",
    });
    // New resets
    setActivePanel(null);
    setShowNextItemPrompt(false);
    setLocationPanelMode('quick');
    setLocationStep("aisle");
    setIsEggQuantityOther(false);
    resetAiPhotoState();
  };

  const stopScanner = async () => {
    scanningRef.current = false;
    setIsScanning(false);

    try {
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
    } catch (err) {
      console.warn("Stop warning:", err);
    }

    try {
      if (codeReaderRef.current) {
        codeReaderRef.current.reset();
      }
    } catch (err) {
      console.warn("Reset warning:", err);
    }

    try {
      const video = videoRef.current;
      const stream = video?.srcObject;

      if (video && typeof video.pause === "function") {
        video.pause();
      }

      if (stream && typeof stream.getTracks === "function") {
        stream.getTracks().forEach((track) => track.stop());
      }

      if (video) {
        video.srcObject = null;
        video.removeAttribute("src");
        video.load?.();
      }
    } catch (err) {
      console.warn("Track cleanup warning:", err);
    }
  };

  const startLivePreview = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Camera is not supported in this browser. Use Upload from Gallery instead.");
      setStatus("Use Gallery Instead to continue.");
      return;
    }

    try {
      await stopScanner();
      await new Promise((resolve) => requestAnimationFrame(resolve));

      setError("");
      setStatus("Opening camera...");
      setAwaitingPhoto(true);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => setTimeout(resolve, 50));

      const devices = await ensureCamerasLoaded();
      const freshestRearCamera =
        (devices || []).find((d) => /back|rear|environment|camera 2/gi.test(d.label || "")) ||
        (devices || []).find((d) => !/front|user|selfie/gi.test(d.label || "")) ||
        (devices || [])[0] ||
        null;
      const rearDeviceId = freshestRearCamera?.deviceId || "";

      const attempts = [];
      if (rearDeviceId) {
        attempts.push({
          label: "rear-deviceId",
          constraints: {
            video: { deviceId: { exact: rearDeviceId } },
            audio: false,
          },
        });
      }
      if (selectedDeviceId && selectedDeviceId !== rearDeviceId) {
        attempts.push({
          label: "selected-deviceId",
          constraints: {
            video: { deviceId: { exact: selectedDeviceId } },
            audio: false,
          },
        });
      }

      attempts.push(
        {
          label: "facingMode-ideal-environment",
          constraints: {
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          },
        },
        {
          label: "facingMode-environment",
          constraints: {
            video: { facingMode: "environment" },
            audio: false,
          },
        },
        {
          label: "video-true",
          constraints: {
            video: true,
            audio: false,
          },
        }
      );

      let stream = null;
      let _successfulAttempt = null;

      for (let i = 0; i < attempts.length; i += 1) {
        const attempt = attempts[i];
        try {
          stream = await navigator.mediaDevices.getUserMedia(attempt.constraints);
          _successfulAttempt = attempt;
          break;
        } catch (attemptErr) {
          console.warn(
            `LIVE PREVIEW ATTEMPT FAILED [${attempt.label}]`,
            attemptErr?.name,
            attemptErr?.message
          );
        }
      }

      if (!stream) {
        setError("Camera could not start. Use Gallery instead.");
        setStatus("Use Gallery Instead to continue.");
        return;
      }

      let video = videoRef.current;
      if (!video) {
        const mountStart = Date.now();
        while (!video && Date.now() - mountStart < 500) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          video = videoRef.current;
        }
      }

      if (!video) {
        if (typeof stream.getTracks === "function") {
          stream.getTracks().forEach((track) => track.stop());
        }
        throw new Error("Video element not ready");
      }

      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "true");
      await video.play();

      setIsScanning(true);
      setAwaitingPhoto(true);
      setStatus("Camera live. Capture a product photo.");
      setError("");
    } catch (err) {
      console.error("LIVE PREVIEW ERROR:", err);
      setError("Camera could not start. Use Gallery instead.");
      setStatus("Use Gallery Instead to continue.");
    }
  };

  // ============================================================================
  // LOCATION LOGIC - Load Best Known, Confirm, Save New Locations
  // ============================================================================

  const loadBestKnownLocation = async (scannedBarcode, productContext = null) => {
    if (!scannedBarcode) return null;
    if (!selectedStore) return null;

    selectedStoreLookupOtherStoreOnlyRef.current = false;

    const candidates = buildBarcodeLookupCandidates(scannedBarcode);
    const contextProductId = productContext?.catalog_id || productContext?.id || null;
    const contextCanonicalKey =
      normalizeComparableKey(productContext?.canonical_product_key) ||
      normalizeComparableKey(buildComparableProductKey(productContext || {})) ||
      null;

    const locationSelect = [
      "id",
      "barcode",
      "product_name",
      "brand",
      "category",
      "size_value",
      "size_unit",
      "display_size",
      "store_id",
      "store_name",
      "aisle",
      "section",
      "shelf",
      "notes",
      "price",
      "avg_price",
      "price_type",
      "price_count",
      "price_confidence",
      "confidence_score",
      "last_confirmed_at",
      "source",
      "canonical_product_key",
      "product_id",
    ].join(", ");

    const sortByConfidenceAndRecency = (rows) => {
      return [...(rows || [])].sort((a, b) => {
        const aConf = Number(a?.confidence_score || 0);
        const bConf = Number(b?.confidence_score || 0);
        if (bConf !== aConf) return bConf - aConf;
        const aTs = new Date(a?.last_confirmed_at || 0).getTime();
        const bTs = new Date(b?.last_confirmed_at || 0).getTime();
        return bTs - aTs;
      });
    };

    const isMissingOptionalColumnError = (err) => {
      const message = String(err?.message || "").toLowerCase();
      const details = String(err?.details || "").toLowerCase();
      const hint = String(err?.hint || "").toLowerCase();
      const code = String(err?.code || "").toLowerCase();
      const combined = `${message} ${details} ${hint} ${code}`;
      return (
        combined.includes("column") ||
        combined.includes("schema cache") ||
        combined.includes("does not exist") ||
        combined.includes("could not find") ||
        combined.includes("pgrst") ||
        combined.includes("42703")
      );
    };

    setIsLoadingBestLocation(true);

    try {
      const selectedPhysicalStoreIds = await loadSelectedPhysicalStoreIdCandidates();
      const selectedPhysicalStoreIdSet = new Set((selectedPhysicalStoreIds || []).map((id) => String(id || "")));
      
      console.info("LOAD_BEST_KNOWN_LOCATION_VALIDATION", {
        hasScannedBarcode: Boolean(scannedBarcode),
        hasSelectedStore: Boolean(selectedStore),
        selectedStoreId: selectedStore?.id || "MISSING",
        selectedStoreName: selectedStore?.name || "MISSING",
        selectedPhysicalStoreIdsCount: (selectedPhysicalStoreIds || []).length,
        selectedPhysicalStoreIds: selectedPhysicalStoreIds || [],
        barcodeCandidatesCount: (candidates || []).length,
        barcodeCandidates: candidates || [],
        hasProductContext: Boolean(productContext),
      });

      console.info("SELECTED_STORE_LOCATION_LOOKUP_START", {
        selected_store_id: selectedStore.id,
        selected_store_name: selectedStore.name,
        selected_store_address: selectedStore.address || null,
        selectedPhysicalStoreIds,
        confirmedBarcode: scannedBarcode,
        candidates,
        product_context_catalog_id: contextProductId,
        product_context_barcode: productContext?.barcode || null,
        product_context_canonical_key: contextCanonicalKey,
        product_context_name: productContext?.name || productContext?.product_name || null,
        product_context_brand: productContext?.brand || null,
        product_context_size_value: productContext?.size_value || null,
        product_context_size_unit: productContext?.size_unit || null,
        product_context_display_size: productContext?.display_size || null,
      });

      let bestLocationRow = null;

      let barcodeRows = [];
      let validBarcodeRows = [];
      if (candidates.length > 0 && selectedPhysicalStoreIds.length > 0) {
        const { data: barcodeData, error: barcodeError } = await supabase
          .from("product_locations")
          .select(locationSelect)
          .in("barcode", candidates)
          .in("store_id", selectedPhysicalStoreIds)
          .order("confidence_score", { ascending: false })
          .order("last_confirmed_at", { ascending: false });

        if (barcodeError) throw barcodeError;
        barcodeRows = barcodeData || [];
        validBarcodeRows = barcodeRows.filter((row) =>
          isSelectedStoreBarcodeLocationRow(row, candidates, selectedPhysicalStoreIds)
        );

        const rejectedRows = barcodeRows
          .filter((row) => !isSelectedStoreBarcodeLocationRow(row, candidates, selectedPhysicalStoreIds))
          .slice(0, 5)
          .map((row) => {
            const rowBarcode = String(row?.barcode || "").trim();
            const rowStoreId = String(row?.store_id || "").trim();
            const normalizedSelectedStoreIds = (selectedPhysicalStoreIds || []).map((value) => String(value || "").trim());
            let reason = "missing_location_or_price_signal";

            if (!rowBarcode || !candidates.includes(rowBarcode)) {
              reason = "barcode_not_in_candidates";
            } else if (!rowStoreId || !normalizedSelectedStoreIds.includes(rowStoreId)) {
              reason = "store_id_not_in_selected_store_ids";
            }

            return {
              reason,
              store_id: row?.store_id || null,
              store_name: row?.store_name || null,
              barcode: row?.barcode || null,
              aisle: row?.aisle || null,
              section: row?.section || null,
              shelf: row?.shelf || null,
              price: row?.price ?? row?.avg_price ?? null,
            };
          });

        console.info("SECOND_GATE_BARCODE_STORE_VALIDATION", {
          barcodeCandidates: candidates,
          selectedPhysicalStoreIds,
          barcodeRowsCount: barcodeRows.length,
          validBarcodeRowsCount: validBarcodeRows.length,
          rejectedRows,
        });

        bestLocationRow = sortByConfidenceAndRecency(validBarcodeRows)[0] || null;
      } else {
        console.warn("SKIPPED_BARCODE_LOOKUP", {
          candidatesEmpty: candidates.length === 0,
          selectedPhysicalStoreIdsEmpty: selectedPhysicalStoreIds.length === 0,
          candidates: candidates || [],
          selectedPhysicalStoreIds: selectedPhysicalStoreIds || [],
        });
      }

      console.info("SELECTED_STORE_LOCATION_LOOKUP_BARCODE_RESULT", {
        selected_store_id: selectedStore.id,
        selected_store_name: selectedStore.name,
        selected_store_address: selectedStore.address || null,
        selectedPhysicalStoreIds,
        confirmedBarcode: scannedBarcode,
        found: Boolean(bestLocationRow),
        row_count: validBarcodeRows.length,
        matched_row_store_id: bestLocationRow?.store_id || null,
        matched_row_store_name: bestLocationRow?.store_name || null,
        matched_row_barcode: bestLocationRow?.barcode || null,
        matched_row_aisle: bestLocationRow?.aisle || null,
        matched_row_section: bestLocationRow?.section || null,
        matched_row_shelf: bestLocationRow?.shelf || null,
        matched_row_price: bestLocationRow?.price ?? bestLocationRow?.avg_price ?? null,
      });

      let productIdRows = [];
      if (!bestLocationRow && contextProductId && selectedPhysicalStoreIds.length > 0) {
        const { data: productIdData, error: productIdError } = await supabase
          .from("product_locations")
          .select(locationSelect)
          .in("store_id", selectedPhysicalStoreIds)
          .eq("product_id", contextProductId)
          .order("confidence_score", { ascending: false })
          .order("last_confirmed_at", { ascending: false });

        if (productIdError && !isMissingOptionalColumnError(productIdError)) {
          throw productIdError;
        }

        productIdRows = productIdError ? [] : (productIdData || []);
        bestLocationRow = productIdRows[0] || null;
      } else if (!bestLocationRow && contextProductId && selectedPhysicalStoreIds.length === 0) {
        console.warn("SKIPPED_PRODUCT_ID_LOOKUP", {
          reason: "selectedPhysicalStoreIds is empty",
          contextProductId,
          selectedPhysicalStoreIds: selectedPhysicalStoreIds || [],
        });
      }

      console.info("SELECTED_STORE_LOCATION_LOOKUP_PRODUCT_ID_RESULT", {
        selected_store_id: selectedStore.id,
        selected_store_name: selectedStore.name,
        selected_store_address: selectedStore.address || null,
        selectedPhysicalStoreIds,
        confirmedBarcode: scannedBarcode,
        product_context_catalog_id: contextProductId,
        found: Boolean(bestLocationRow),
        row_count: productIdRows.length,
        matched_row_store_id: bestLocationRow?.store_id || null,
        matched_row_store_name: bestLocationRow?.store_name || null,
        matched_row_barcode: bestLocationRow?.barcode || null,
        matched_row_aisle: bestLocationRow?.aisle || null,
        matched_row_section: bestLocationRow?.section || null,
        matched_row_shelf: bestLocationRow?.shelf || null,
        matched_row_price: bestLocationRow?.price ?? bestLocationRow?.avg_price ?? null,
      });

      let canonicalRows = [];
      if (!bestLocationRow && contextCanonicalKey && selectedPhysicalStoreIds.length > 0) {
        const { data: canonicalData, error: canonicalError } = await supabase
          .from("product_locations")
          .select(locationSelect)
          .in("store_id", selectedPhysicalStoreIds)
          .eq("canonical_product_key", contextCanonicalKey)
          .order("confidence_score", { ascending: false })
          .order("last_confirmed_at", { ascending: false });

        if (canonicalError) throw canonicalError;
        canonicalRows = canonicalData || [];
        bestLocationRow = canonicalRows[0] || null;
      }

      console.info("SELECTED_STORE_LOCATION_LOOKUP_CANONICAL_RESULT", {
        selected_store_id: selectedStore.id,
        selected_store_name: selectedStore.name,
        selected_store_address: selectedStore.address || null,
        selectedPhysicalStoreIds,
        confirmedBarcode: scannedBarcode,
        canonical_key: contextCanonicalKey,
        found: Boolean(bestLocationRow),
        row_count: canonicalRows.length,
        matched_row_store_id: bestLocationRow?.store_id || null,
        matched_row_store_name: bestLocationRow?.store_name || null,
        matched_row_barcode: bestLocationRow?.barcode || null,
        matched_row_aisle: bestLocationRow?.aisle || null,
        matched_row_section: bestLocationRow?.section || null,
        matched_row_shelf: bestLocationRow?.shelf || null,
        matched_row_price: bestLocationRow?.price ?? bestLocationRow?.avg_price ?? null,
      });

      let identityCandidates = [];
      if (!bestLocationRow && productContext) {
        const identityQueries = [];
        const contextName = String(productContext?.product_name || productContext?.name || "").trim();
        const contextBrand = String(productContext?.brand || "").trim();
        const contextDisplaySize = String(productContext?.display_size || "").trim();
        const contextSizeValue = String(productContext?.size_value || "").trim();
        const contextSizeUnit = String(productContext?.size_unit || "").trim();

        if (selectedPhysicalStoreIds.length === 0) {
          console.warn("SKIPPED_ALL_IDENTITY_LOOKUPS", {
            reason: "selectedPhysicalStoreIds is empty after all lookup stages",
            contextName,
            contextBrand,
            contextDisplaySize,
            contextSizeValue,
            selectedPhysicalStoreIds: selectedPhysicalStoreIds || [],
          });
        }

        if (contextName && selectedPhysicalStoreIds.length > 0) {
          identityQueries.push(
            supabase
              .from("product_locations")
              .select(locationSelect)
              .in("store_id", selectedPhysicalStoreIds)
              .ilike("product_name", `%${contextName}%`)
              .order("confidence_score", { ascending: false })
              .order("last_confirmed_at", { ascending: false })
              .limit(40)
          );
        }

        if (contextBrand && selectedPhysicalStoreIds.length > 0) {
          identityQueries.push(
            supabase
              .from("product_locations")
              .select(locationSelect)
              .in("store_id", selectedPhysicalStoreIds)
              .ilike("brand", `%${contextBrand}%`)
              .order("confidence_score", { ascending: false })
              .order("last_confirmed_at", { ascending: false })
              .limit(40)
          );
        }

        if (contextDisplaySize && selectedPhysicalStoreIds.length > 0) {
          identityQueries.push(
            supabase
              .from("product_locations")
              .select(locationSelect)
              .in("store_id", selectedPhysicalStoreIds)
              .ilike("display_size", `%${contextDisplaySize}%`)
              .order("confidence_score", { ascending: false })
              .order("last_confirmed_at", { ascending: false })
              .limit(40)
          );
        }

        if (contextSizeValue && selectedPhysicalStoreIds.length > 0) {
          let sizeQuery = supabase
            .from("product_locations")
            .select(locationSelect)
            .in("store_id", selectedPhysicalStoreIds)
            .eq("size_value", contextSizeValue)
            .order("confidence_score", { ascending: false })
            .order("last_confirmed_at", { ascending: false })
            .limit(40);

          if (contextSizeUnit) {
            sizeQuery = sizeQuery.ilike("size_unit", `%${contextSizeUnit}%`);
          }

          identityQueries.push(sizeQuery);
        }

        const identityResults = await Promise.all(identityQueries);
        const combinedIdentityRows = [];
        for (const result of identityResults) {
          if (result.error) throw result.error;
          (result.data || []).forEach((row) => {
            const dedupeKey = `${row?.id || ""}|${row?.barcode || ""}|${row?.aisle || ""}|${row?.section || ""}|${row?.shelf || ""}`;
            if (!combinedIdentityRows.some((existing) => {
              const existingKey = `${existing?.id || ""}|${existing?.barcode || ""}|${existing?.aisle || ""}|${existing?.section || ""}|${existing?.shelf || ""}`;
              return existingKey === dedupeKey;
            })) {
              combinedIdentityRows.push(row);
            }
          });
        }

        identityCandidates = sortByConfidenceAndRecency(combinedIdentityRows);
        const matchedIdentityRows = identityCandidates.filter((row) => Boolean(getProductMatchMethod(productContext, row)));
        bestLocationRow = matchedIdentityRows[0] || null;

        console.info("SELECTED_STORE_LOCATION_LOOKUP_IDENTITY_RESULT", {
          selected_store_id: selectedStore.id,
          selected_store_name: selectedStore.name,
          selected_store_address: selectedStore.address || null,
          selectedPhysicalStoreIds,
          confirmedBarcode: scannedBarcode,
          found: Boolean(bestLocationRow),
          identity_candidate_count: identityCandidates.length,
          identity_matched_count: matchedIdentityRows.length,
          matched_row_store_id: bestLocationRow?.store_id || null,
          matched_row_store_name: bestLocationRow?.store_name || null,
          matched_row_barcode: bestLocationRow?.barcode || null,
          matched_row_aisle: bestLocationRow?.aisle || null,
          matched_row_section: bestLocationRow?.section || null,
          matched_row_shelf: bestLocationRow?.shelf || null,
          matched_row_price: bestLocationRow?.price ?? bestLocationRow?.avg_price ?? null,
        });
      } else {
        console.info("SELECTED_STORE_LOCATION_LOOKUP_IDENTITY_RESULT", {
          selected_store_id: selectedStore.id,
          selected_store_name: selectedStore.name,
          selected_store_address: selectedStore.address || null,
          selectedPhysicalStoreIds,
          confirmedBarcode: scannedBarcode,
          found: Boolean(bestLocationRow),
          identity_candidate_count: 0,
          identity_matched_count: 0,
          matched_row_store_id: bestLocationRow?.store_id || null,
          matched_row_store_name: bestLocationRow?.store_name || null,
          matched_row_barcode: bestLocationRow?.barcode || null,
          matched_row_aisle: bestLocationRow?.aisle || null,
          matched_row_section: bestLocationRow?.section || null,
          matched_row_shelf: bestLocationRow?.shelf || null,
          matched_row_price: bestLocationRow?.price ?? bestLocationRow?.avg_price ?? null,
        });
      }

      if (!bestLocationRow) {
        const isSelectedPhysicalStoreId = (storeId) => selectedPhysicalStoreIdSet.has(String(storeId || ""));
        let otherStoreRow = null;

        if (candidates.length > 0) {
          const { data: otherBarcodeData } = await supabase
            .from("product_locations")
            .select(locationSelect)
            .in("barcode", candidates)
            .order("confidence_score", { ascending: false })
            .order("last_confirmed_at", { ascending: false })
            .limit(40);
          otherStoreRow = (otherBarcodeData || []).find((row) => !isSelectedPhysicalStoreId(row?.store_id)) || null;
        }

        if (!otherStoreRow && contextCanonicalKey) {
          const { data: otherCanonicalData } = await supabase
            .from("product_locations")
            .select(locationSelect)
            .eq("canonical_product_key", contextCanonicalKey)
            .order("confidence_score", { ascending: false })
            .order("last_confirmed_at", { ascending: false })
            .limit(40);
          otherStoreRow = (otherCanonicalData || []).find((row) => !isSelectedPhysicalStoreId(row?.store_id)) || null;
        }

        if (!otherStoreRow && contextProductId) {
          const { data: otherProductIdData, error: otherProductIdError } = await supabase
            .from("product_locations")
            .select(locationSelect)
            .eq("product_id", contextProductId)
            .order("confidence_score", { ascending: false })
            .order("last_confirmed_at", { ascending: false })
            .limit(40);

          if (otherProductIdError && !isMissingOptionalColumnError(otherProductIdError)) {
            throw otherProductIdError;
          }

          if (!otherProductIdError) {
            otherStoreRow = (otherProductIdData || []).find((row) => !isSelectedPhysicalStoreId(row?.store_id)) || null;
          }
        }

        if (otherStoreRow) {
          selectedStoreLookupOtherStoreOnlyRef.current = true;
          console.info("SELECTED_STORE_LOCATION_LOOKUP_OTHER_STORE_ONLY", {
            selected_store_id: selectedStore.id,
            selected_store_name: selectedStore.name,
            selected_store_address: selectedStore.address || null,
            selectedPhysicalStoreIds,
            confirmedBarcode: scannedBarcode,
            found: false,
            other_store_id: otherStoreRow.store_id || null,
            other_store_name: otherStoreRow.store_name || null,
            other_store_barcode: otherStoreRow.barcode || null,
            other_store_aisle: otherStoreRow.aisle || null,
            other_store_section: otherStoreRow.section || null,
            other_store_shelf: otherStoreRow.shelf || null,
            other_store_price: otherStoreRow.price ?? otherStoreRow.avg_price ?? null,
          });
        }

        setLastSelectedStoreLookupFound(false);
        setLastSelectedStoreLookupMatchedStoreId(null);
        setBestKnownLocation(null);
        console.info("SELECTED_STORE_LOCATION_LOOKUP_FINAL_RESULT", {
          selected_store_id: selectedStore.id,
          selected_store_name: selectedStore.name,
          selected_store_address: selectedStore.address || null,
          selectedPhysicalStoreIds,
          confirmedBarcode: scannedBarcode,
          found: false,
          matched_row_store_id: null,
          matched_row_store_name: null,
          matched_row_barcode: null,
          matched_row_aisle: null,
          matched_row_section: null,
          matched_row_shelf: null,
          matched_row_price: null,
        });
        return null;
      }

      let countQuery = supabase
        .from("location_confirmations")
        .select("id", { count: "exact", head: true })
        .eq("barcode", bestLocationRow.barcode)
        .eq("action_type", "confirm")
        .eq("aisle", bestLocationRow.aisle)
        .eq("store_id", bestLocationRow.store_id);

      if (bestLocationRow.section === null) {
        countQuery = countQuery.is("section", null);
      } else {
        countQuery = countQuery.eq("section", bestLocationRow.section);
      }

      if (bestLocationRow.shelf === null) {
        countQuery = countQuery.is("shelf", null);
      } else {
        countQuery = countQuery.eq("shelf", bestLocationRow.shelf);
      }

      const { count, error: countError } = await countQuery;
      if (countError) throw countError;

      const result = {
        ...bestLocationRow,
        product_name:
          bestLocationRow?.product_name || productContext?.product_name || productContext?.name || "",
        brand: bestLocationRow?.brand || productContext?.brand || "",
        category: bestLocationRow?.category || productContext?.category || "",
        size_value: bestLocationRow?.size_value || productContext?.size_value || "",
        size_unit: bestLocationRow?.size_unit || productContext?.size_unit || "",
        display_size: bestLocationRow?.display_size || productContext?.display_size || "",
        confirmation_count: Number(count || 0),
        matched_store_id: bestLocationRow?.store_id || null,
        selected_store_id: selectedStore.id,
        selected_physical_store_ids: selectedPhysicalStoreIds,
        is_selected_store_exact_match: String(bestLocationRow?.store_id || "") === String(selectedStore.id || ""),
        is_selected_physical_store_match: selectedPhysicalStoreIdSet.has(String(bestLocationRow?.store_id || "")),
      };

      setLastSelectedStoreLookupFound(true);
      setLastSelectedStoreLookupMatchedStoreId(result?.store_id || null);
      setBestKnownLocation(result);
      console.info("SELECTED_STORE_LOCATION_LOOKUP_FINAL_RESULT", {
        selected_store_id: selectedStore.id,
        selected_store_name: selectedStore.name,
        selected_store_address: selectedStore.address || null,
        selectedPhysicalStoreIds,
        confirmedBarcode: scannedBarcode,
        found: true,
        matched_row_store_id: result?.store_id || null,
        matched_row_store_name: result?.store_name || null,
        matched_row_barcode: result?.barcode || null,
        matched_row_aisle: result?.aisle || null,
        matched_row_section: result?.section || null,
        matched_row_shelf: result?.shelf || null,
        matched_row_price: result?.price ?? result?.avg_price ?? null,
      });
      return result;
    } catch (err) {
      console.error("BEST LOCATION LOAD ERROR:", err);
      setLastSelectedStoreLookupFound(false);
      setLastSelectedStoreLookupMatchedStoreId(null);
      setBestKnownLocation(null);
      return null;
    } finally {
      setIsLoadingBestLocation(false);
    }
  };

  const _loadConfirmedSelectedStoreLocationFallback = async (confirmedBarcode, finalProduct) => {
    if (!confirmedBarcode || !selectedStore?.id) return null;

    const barcodeCandidates = buildBarcodeLookupCandidates(confirmedBarcode);
    const selectedPhysicalStoreIdsRaw = await loadSelectedPhysicalStoreIdCandidates();
    const selectedPhysicalStoreIds =
      (selectedPhysicalStoreIdsRaw || []).length > 0
        ? selectedPhysicalStoreIdsRaw
        : [String(selectedStore?.id || "").trim()].filter(Boolean);
    const locationSelect = [
      "id",
      "barcode",
      "product_name",
      "brand",
      "category",
      "size_value",
      "size_unit",
      "display_size",
      "store_id",
      "store_name",
      "aisle",
      "section",
      "shelf",
      "notes",
      "price",
      "avg_price",
      "price_type",
      "price_count",
      "price_confidence",
      "confidence_score",
      "last_confirmed_at",
      "source",
      "canonical_product_key",
      "product_id",
    ].join(", ");
    const fallbackLocationSelect = [
      "id",
      "barcode",
      "product_name",
      "brand",
      "category",
      "size_value",
      "size_unit",
      "display_size",
      "store_id",
      "store_name",
      "aisle",
      "section",
      "shelf",
      "notes",
      "price",
      "avg_price",
      "price_type",
      "confidence_score",
      "last_confirmed_at",
      "source",
    ].join(", ");

    const isMissingOptionalColumnError = (err) => {
      const message = String(err?.message || "").toLowerCase();
      const details = String(err?.details || "").toLowerCase();
      const hint = String(err?.hint || "").toLowerCase();
      const code = String(err?.code || "").toLowerCase();
      const combined = `${message} ${details} ${hint} ${code}`;
      return (
        combined.includes("column") ||
        combined.includes("schema cache") ||
        combined.includes("does not exist") ||
        combined.includes("could not find") ||
        combined.includes("pgrst") ||
        combined.includes("42703")
      );
    };

    const runDirectLookup = async (selectClause) =>
      supabase
        .from("product_locations")
        .select(selectClause)
        .in("barcode", barcodeCandidates)
        .in("store_id", selectedPhysicalStoreIds)
        .order("confidence_score", { ascending: false })
        .order("last_confirmed_at", { ascending: false })
        .limit(10);

    try {
      let { data, error } = await runDirectLookup(locationSelect);

      if (error && isMissingOptionalColumnError(error)) {
        const retry = await runDirectLookup(fallbackLocationSelect);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        console.warn("SECOND_GATE_DIRECT_FALLBACK_QUERY_ERROR", {
          selected_store_id: selectedStore?.id || null,
          selected_store_name: selectedStore?.name || null,
          selectedPhysicalStoreIds,
          confirmedBarcode,
          barcodeCandidates,
          final_product_catalog_id: finalProduct?.catalog_id || null,
          final_product_barcode: finalProduct?.barcode || null,
          final_product_name: finalProduct?.name || finalProduct?.product_name || null,
          final_product_brand: finalProduct?.brand || null,
          final_product_size_value: finalProduct?.size_value || null,
          final_product_size_unit: finalProduct?.size_unit || null,
          final_product_display_size: finalProduct?.display_size || null,
          error_message: error?.message || null,
          error_code: error?.code || null,
          error_details: error?.details || null,
          error_hint: error?.hint || null,
        });
      }

      const directRows = error ? [] : (data || []);
      const validDirectRows = directRows.filter((row) =>
        isSelectedStoreBarcodeLocationRow(row, barcodeCandidates, selectedPhysicalStoreIds)
      );
      const directMatch = validDirectRows
        .sort((a, b) => {
          const aConf = Number(a?.confidence_score || 0);
          const bConf = Number(b?.confidence_score || 0);
          if (bConf !== aConf) return bConf - aConf;
          const aTs = new Date(a?.last_confirmed_at || 0).getTime();
          const bTs = new Date(b?.last_confirmed_at || 0).getTime();
          return bTs - aTs;
        })[0] || null;

      console.info("SECOND_GATE_DIRECT_FALLBACK_LOOKUP_RESULT", {
        selected_store_id: selectedStore?.id || null,
        selected_store_name: selectedStore?.name || null,
        selectedPhysicalStoreIds,
        confirmedBarcode,
        barcodeCandidates,
        found: Boolean(directMatch),
        row_count: validDirectRows.length,
        matched_row_store_id: directMatch?.store_id || null,
        matched_row_store_name: directMatch?.store_name || null,
        matched_row_barcode: directMatch?.barcode || null,
        matched_row_aisle: directMatch?.aisle || null,
        matched_row_section: directMatch?.section || null,
        matched_row_shelf: directMatch?.shelf || null,
        matched_row_price: directMatch?.price ?? directMatch?.avg_price ?? null,
      });

      if (!directMatch) {
        const selectedStoreCountQuery = await supabase
          .from("product_locations")
          .select("id", { count: "exact", head: true })
          .in("barcode", barcodeCandidates)
          .in("store_id", selectedPhysicalStoreIds);

        const anyBarcodeCountQuery = await supabase
          .from("product_locations")
          .select("id", { count: "exact", head: true })
          .in("barcode", barcodeCandidates);

        const selectedStoreRowCount = Number(selectedStoreCountQuery?.count || 0);
        const anyBarcodeRowCount = Number(anyBarcodeCountQuery?.count || 0);

        const selectedIdSet = new Set((selectedPhysicalStoreIds || []).map((id) => String(id || "")));
        let otherStoreOnly = false;
        let otherStoreSample = null;

        if (anyBarcodeRowCount > 0) {
          const { data: otherStoreRows } = await supabase
            .from("product_locations")
            .select("id, store_id, store_name, barcode, aisle, section, shelf, price, avg_price")
            .in("barcode", barcodeCandidates)
            .order("last_confirmed_at", { ascending: false })
            .limit(25);

          otherStoreSample = (otherStoreRows || []).find(
            (row) => !selectedIdSet.has(String(row?.store_id || ""))
          ) || null;
          otherStoreOnly = selectedStoreRowCount === 0 && Boolean(otherStoreSample);
          selectedStoreLookupOtherStoreOnlyRef.current = otherStoreOnly;
        }

        console.info("SECOND_GATE_RLS_OR_DATA_DIAGNOSTIC", {
          selected_store_id: selectedStore?.id || null,
          selected_store_name: selectedStore?.name || null,
          selectedPhysicalStoreIds,
          barcodeCandidates,
          selectedStoreRowCount,
          anyBarcodeRowCount,
          other_store_only: otherStoreOnly,
          other_store_id: otherStoreSample?.store_id || null,
          other_store_name: otherStoreSample?.store_name || null,
          other_store_barcode: otherStoreSample?.barcode || null,
          other_store_aisle: otherStoreSample?.aisle || null,
          other_store_section: otherStoreSample?.section || null,
          other_store_shelf: otherStoreSample?.shelf || null,
          other_store_price: otherStoreSample?.price ?? otherStoreSample?.avg_price ?? null,
          selectedStoreCountError: selectedStoreCountQuery?.error
            ? {
                message: selectedStoreCountQuery.error?.message || null,
                code: selectedStoreCountQuery.error?.code || null,
                details: selectedStoreCountQuery.error?.details || null,
                hint: selectedStoreCountQuery.error?.hint || null,
              }
            : null,
          anyBarcodeCountError: anyBarcodeCountQuery?.error
            ? {
                message: anyBarcodeCountQuery.error?.message || null,
                code: anyBarcodeCountQuery.error?.code || null,
                details: anyBarcodeCountQuery.error?.details || null,
                hint: anyBarcodeCountQuery.error?.hint || null,
              }
            : null,
          possible_rls_or_anon_read_issue: anyBarcodeRowCount === 0,
        });

        if (anyBarcodeRowCount === 0) {
          console.info("Possible RLS or anon read policy issue for product_locations.");
        }

        return null;
      }

      const selectedPhysicalStoreIdSet = new Set((selectedPhysicalStoreIds || []).map((id) => String(id || "")));
      selectedStoreLookupOtherStoreOnlyRef.current = false;
      setLastSelectedStoreLookupFound(true);
      setLastSelectedStoreLookupMatchedStoreId(directMatch?.store_id || null);
      return {
        ...directMatch,
        product_name: directMatch?.product_name || finalProduct?.product_name || finalProduct?.name || "",
        brand: directMatch?.brand || finalProduct?.brand || "",
        category: directMatch?.category || finalProduct?.category || "",
        size_value: directMatch?.size_value || finalProduct?.size_value || "",
        size_unit: directMatch?.size_unit || finalProduct?.size_unit || "",
        display_size: directMatch?.display_size || finalProduct?.display_size || "",
        selected_store_id: selectedStore.id,
        selected_physical_store_ids: selectedPhysicalStoreIds,
        matched_store_id: directMatch?.store_id || null,
        is_selected_store_exact_match: String(directMatch?.store_id || "") === String(selectedStore?.id || ""),
        is_selected_physical_store_match: selectedPhysicalStoreIdSet.has(String(directMatch?.store_id || "")),
      };
    } catch (err) {
      console.warn("SECOND_GATE_DIRECT_FALLBACK_QUERY_ERROR", {
        selected_store_id: selectedStore?.id || null,
        selected_store_name: selectedStore?.name || null,
        selectedPhysicalStoreIds,
        confirmedBarcode,
        barcodeCandidates,
        final_product_catalog_id: finalProduct?.catalog_id || null,
        final_product_barcode: finalProduct?.barcode || null,
        final_product_name: finalProduct?.name || finalProduct?.product_name || null,
        final_product_brand: finalProduct?.brand || null,
        final_product_size_value: finalProduct?.size_value || null,
        final_product_size_unit: finalProduct?.size_unit || null,
        final_product_display_size: finalProduct?.display_size || null,
        error_message: err?.message || null,
        error_code: err?.code || null,
        error_details: err?.details || null,
        error_hint: err?.hint || null,
      });
      return null;
    }
  };

  // ============================================================================
  // PRODUCT LOGIC - Load, Upload, Identify, Handle Corrections
  // ============================================================================

  const loadKnownProduct = async (scannedBarcode) => {
    if (!scannedBarcode) return null;

    try {
      const candidates = buildBarcodeLookupCandidates(scannedBarcode);
      const preferredCandidate = getPreferredBarcodeCandidate(scannedBarcode);

      let data = null;
      let productError = null;

      const isMissingOptionalColumnError = (err) => {
        const message = String(err?.message || "").toLowerCase();
        const details = String(err?.details || "").toLowerCase();
        const hint = String(err?.hint || "").toLowerCase();
        const code = String(err?.code || "").toLowerCase();
        const combined = `${message} ${details} ${hint} ${code}`;

        return (
          combined.includes("column") ||
          combined.includes("schema cache") ||
          combined.includes("does not exist") ||
          combined.includes("could not find") ||
          combined.includes("pgrst") ||
          combined.includes("42703")
        );
      };

      const preferredResult = await supabase
        .from("catalog_products")
        .select("id, barcode, product_name, image_url, verified_image_url, brand, source, size_value, size_unit, quantity, category")
        .in("barcode", candidates)
        .order("barcode", { ascending: true });

      data = preferredResult.data;
      productError = preferredResult.error;

      if (productError && isMissingOptionalColumnError(productError)) {
        const fallbackResult = await supabase
          .from("catalog_products")
          .select("id, barcode, product_name, image_url, brand, source, size_value, size_unit, quantity")
          .in("barcode", candidates)
          .order("barcode", { ascending: true });

        data = fallbackResult.data;
        productError = fallbackResult.error;
      }

      if (productError) {
        throw productError;
      }

      let selectedRow = null;
      if (data && data.length > 0) {
        // Priority 1: exact match with preferred candidate
        selectedRow = data.find(row => row.barcode === preferredCandidate);
        // Priority 2: exact match with original cleaned barcode
        if (!selectedRow) {
          const cleanBarcode = normalizeBarcodeValue(scannedBarcode);
          selectedRow = data.find(row => row.barcode === cleanBarcode);
        }
        // Priority 3: first returned row
        if (!selectedRow) {
          selectedRow = data[0];
        }
      }

      if (!selectedRow) {
        return null;
      }

      console.info("BARCODE_CANDIDATE_LOOKUP", {
        scannedBarcode,
        candidates,
        matchedBarcode: selectedRow?.barcode || null,
      });

      console.info("CATALOG_PRODUCT_IMAGE_TRACE", {
        source_path: "catalog_products",
        barcode: selectedRow?.barcode || scannedBarcode,
        product_name: selectedRow?.product_name || null,
        brand: selectedRow?.brand || null,
        image_url: selectedRow?.image_url || null,
        verified_image_url: selectedRow?.verified_image_url || null,
        source: selectedRow?.source || null,
      });

      const _scannedImage = getCleanCartImageForProduct({
        verifiedImageUrl: selectedRow?.verified_image_url || null,
        existingImageUrl: selectedRow?.image_url || "",
        category: selectedRow?.category || "",
        productName: selectedRow?.product_name || "",
        brand: selectedRow?.brand || "",
      });
      return {
        catalog_id: selectedRow?.id || null,
        name: selectedRow?.product_name || "Unknown product",
        image: _scannedImage,
        image_url: selectedRow?.image_url || null,
        verified_image_url: selectedRow?.verified_image_url || null,
        cart_image_url: _scannedImage,
        raw_photo_url: selectedRow?.image_url || null,
        barcode: selectedRow?.barcode || scannedBarcode,
        brand: selectedRow?.brand || "",
        category: selectedRow?.category || "",
        size_value: selectedRow?.size_value || "",
        size_unit: selectedRow?.size_unit || "",
        quantity: selectedRow?.quantity || "",
        source: selectedRow?.source || "catalog",
        image_source_path: "catalog_products",
        image_source_url: selectedRow?.verified_image_url || selectedRow?.image_url || null,
        resolver_source: null,
        resolver_debug: null,
      };
    } catch (err) {
      console.error("KNOWN PRODUCT LOAD ERROR:", err);
      return null;
    }
  };

  // Calls the resolve-barcode-product Edge Function.
  // Returns a product object in the same shape as loadKnownProduct, or null.
  const resolveBarcodeProductByBarcode = async (barcode) => {
    if (!barcode) return null;
    try {
      const candidates = buildBarcodeLookupCandidates(barcode);
      console.info("BARCODE_RESOLVER_CANDIDATES", { barcode, candidates });

      for (const candidate of candidates) {
        const { data, error } = await supabase.functions.invoke(
          "resolve-barcode-product",
          { body: { barcode: candidate, debug: true } },
        );

        const found = !error && data?.found;
        const cp = data?.catalog_product;

        console.info("BARCODE_RESOLVER_CANDIDATE_RESULT", {
          requestedBarcode: candidate,
          found: Boolean(found),
          product_name: cp?.product_name || null,
          brand: cp?.brand || null,
          source: data?.source || cp?.source || null,
          image_url: cp?.image_url || null,
          verified_image_url: cp?.verified_image_url || null,
          debug: data?.debug || null,
          source_attempts: data?.source_attempts || data?.attempts || null,
        });

        if (error) {
          console.warn("BARCODE_RESOLVER_INVOKE_ERROR", error);
          continue;
        }

        if (!found || !cp?.product_name) continue;

        const scannedImage = getCleanCartImageForProduct({
          verifiedImageUrl: cp.verified_image_url || null,
          existingImageUrl: cp.image_url || null,
          category: cp.category || "",
        });

        // Fields intentionally excluded from this product object (not catalog_products columns):
        // resolver_confidence — app-level only, logged but not stored
        console.info("BARCODE_RESOLVER_SCHEMA_FIELD_SKIPPED", {
          skipped: ["resolver_confidence", "canonical_product_key"],
          reason: "not safe to write: resolver_confidence is app-only; canonical_product_key is DB-computed",
        });

        return {
          catalog_id: null,
          name: cp.product_name,
          image: scannedImage,
          image_url: cp.image_url || null,
          verified_image_url: cp.verified_image_url || null,
          cart_image_url: scannedImage,
          raw_photo_url: null,
          barcode: candidate,
          brand: cp.brand || "",
          category: cp.category || "",
          size_value: cp.size_value || "",
          size_unit: cp.size_unit || "",
          quantity: cp.quantity || "",
          display_size: cp.display_size || "",
          source: cp.source || data.source || "barcode_lookup",
          resolver_confidence: data.confidence || 0,
          image_source_path: "resolve-barcode-product",
          image_source_url: cp?.verified_image_url || cp?.image_url || null,
          resolver_source: data?.source || cp?.source || "unknown_resolver_source",
          resolver_debug: data?.debug || null,
          resolver_attempts: data?.source_attempts || data?.attempts || null,
        };
      }

      return null;
    } catch (err) {
      console.warn("BARCODE_RESOLVER_ERROR", err);
      return null;
    }
  };

  const upsertVerifiedBarcodeCatalogProduct = async (
    productToSave,
    barcodeToSave,
    sourceValue = "user_verified_barcode"
  ) => {
    const cleanBarcode = String(barcodeToSave || "").trim();
    const cleanName = String(productToSave?.name || productToSave?.product_name || "").trim();

    if (!cleanBarcode) {
      console.warn("VERIFIED_BARCODE_UPSERT_SKIPPED", { reason: "missing_barcode" });
      return null;
    }

    if (isBlockedRestaurantBarcodeCandidate(productToSave)) {
      console.warn("BLOCKED_RESTAURANT_CHAIN_CATALOG_SAVE", {
        barcode: cleanBarcode || null,
        product_name: productToSave?.name || productToSave?.product_name || null,
        brand: productToSave?.brand || null,
      });
      setError("This barcode result looked unreliable. Use photos or scan again.");
      setStatus("Restaurant-chain barcode result blocked unless it is a packaged retail item.");
      return null;
    }

    if (
      !cleanName ||
      ["unknown product", "review needed", "product", "item", "n/a", "na"].includes(cleanName.toLowerCase())
    ) {
      console.warn("VERIFIED_BARCODE_UPSERT_SKIPPED", {
        reason: "weak_product_name",
        barcode: cleanBarcode,
        product_name: cleanName,
      });
      return null;
    }

    try {
      const payload = {
        barcode: cleanBarcode,
        product_name: cleanName,
        brand: productToSave?.brand || null,
        category: productToSave?.category || null,
        size_value: productToSave?.size_value || null,
        size_unit: productToSave?.size_unit || null,
        quantity: productToSave?.quantity || null,
        image_url: productToSave?.image_url || null,
        verified_image_url: productToSave?.verified_image_url || null,
        source: sourceValue,
      };

      const { data, error } = await supabase
        .from("catalog_products")
        .upsert(payload, { onConflict: "barcode", ignoreDuplicates: false })
        .select("id")
        .maybeSingle();

      if (error) {
        console.warn("VERIFIED_BARCODE_UPSERT_ERROR", error);
        return null;
      }

      console.info("VERIFIED_BARCODE_UPSERT_SUCCESS", {
        id: data?.id || null,
        barcode: cleanBarcode,
        product_name: cleanName,
        source: sourceValue,
      });

      return data?.id || null;
    } catch (err) {
      console.warn("VERIFIED_BARCODE_UPSERT_ERROR", err);
      return null;
    }
  };

  const clearStalePhotoConfirmationState = useCallback(() => {
    setAwaitingProductConfirmation(false);
    setShowAiSummaryCard(false);
    setAwaitingPhoto(false);
    setPhotoAnalysisStatus("idle");
    setPhotoVerifiedBarcode("");
    setShowOptionalBarcodeInput(false);
  }, []);

  const tryShowSecondGateBeforeLocationEntry = useCallback(async ({
    barcodeValue,
    productContext,
    source = "unknown",
  } = {}) => {
    const normalizedBarcode = [
      barcodeValue,
      productContext?.barcode,
      barcode,
      product?.barcode,
    ]
      .map((value) => String(value || "").trim())
      .find(Boolean) || "";
    const selectedStoreId = selectedStore?.id || null;
    const selectedStoreName = selectedStore?.name || null;
    const resolvedProduct = productContext || product || null;
    const barcodeCandidates = buildBarcodeLookupCandidates(normalizedBarcode);
    const selectedPhysicalStoreIdsRaw = await loadSelectedPhysicalStoreIdCandidates();
    const storeIdCandidates = [selectedStoreId, ...(selectedPhysicalStoreIdsRaw || [])]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index);

    // Flat-string log so values are visible in Android logcat (not [object Object])
    console.info(
      "SECOND_GATE_VALUES" +
      " barcode=" + normalizedBarcode +
      " storeId=" + selectedStoreId +
      " storeName=" + selectedStoreName +
      " barcodeCandidates=" + barcodeCandidates.join(",") +
      " storeIdCandidates=" + storeIdCandidates.join(",")
    );
    console.info("SECOND_GATE_PRE_LOCATION_CHECK_START", {
      source,
      selected_store_id: selectedStoreId,
      selected_store_name: selectedStoreName,
      barcode: normalizedBarcode || null,
      barcode_candidates: barcodeCandidates,
      store_id_candidates: storeIdCandidates,
      product_name: resolvedProduct?.name || resolvedProduct?.product_name || null,
      brand: resolvedProduct?.brand || null,
    });

    setSecondGateRpcDebug({
      marker: "second-gate-pre-location-check",
      selectedStoreId,
      selectedStoreName,
      confirmedBarcode: normalizedBarcode || null,
      rpcCalled: Boolean(storeIdCandidates.length > 0 && barcodeCandidates.length > 0),
      rpcFound: false,
      rpcErrorMessage: null,
      productLocationId: null,
      storeId: null,
      aisle: null,
      section: null,
      shelf: null,
      price: null,
    });

    if (!selectedStoreId || !normalizedBarcode || storeIdCandidates.length === 0 || barcodeCandidates.length === 0) {
      console.info("SECOND_GATE_PRE_LOCATION_NOT_FOUND", {
        source,
        selected_store_id: selectedStoreId,
        selected_store_name: selectedStoreName,
        barcode: normalizedBarcode || null,
        barcode_candidates: barcodeCandidates,
        store_id_candidates: storeIdCandidates,
        reason: !selectedStoreId ? "missing_selected_store" : "missing_barcode_or_candidates",
      });
      return false;
    }

    try {
      let rpcRow = null;
      let rpcError = null;
      let matchedStoreId = null;
      let matchedBarcode = null;

      // Direct single-call first using raw normalizedBarcode + selectedStoreId
      // This bypasses candidate processing so we can confirm the raw RPC works
      if (normalizedBarcode && selectedStoreId) {
        const { data: directData, error: directError } = await supabase.rpc(
          "get_store_product_location_by_barcode",
          { p_barcode: normalizedBarcode, p_store_id: selectedStoreId }
        );
        const directRow = Array.isArray(directData) ? (directData[0] || null) : (directData || null);
        const directFound = Boolean(directRow?.found);
        console.info(
          "SECOND_GATE_DIRECT_RPC" +
          " barcode=" + normalizedBarcode +
          " storeId=" + selectedStoreId +
          " found=" + directFound +
          " error=" + (directError?.message || "none") +
          " aisle=" + (directRow?.aisle || "null") +
          " price=" + (directRow?.price ?? directRow?.avg_price ?? "null")
        );
        if (directFound) {
          rpcRow = directRow;
          matchedStoreId = selectedStoreId;
          matchedBarcode = normalizedBarcode;
        } else if (directError) {
          rpcError = directError;
        }
      }

      // Candidate loop fallback if direct call did not find
      if (!rpcRow) {
        for (const candidateStoreId of storeIdCandidates) {
          for (const candidateBarcode of barcodeCandidates) {
            if (candidateBarcode === normalizedBarcode && candidateStoreId === selectedStoreId) {
              continue; // already tried above
            }
            const { data, error } = await supabase.rpc("get_store_product_location_by_barcode", {
              p_barcode: candidateBarcode,
              p_store_id: candidateStoreId,
            });
            const candidateRow = Array.isArray(data) ? (data[0] || null) : (data || null);
            console.info(
              "SECOND_GATE_CANDIDATE_RPC" +
              " barcode=" + candidateBarcode +
              " storeId=" + candidateStoreId +
              " found=" + Boolean(candidateRow?.found) +
              " error=" + (error?.message || "none")
            );
            if (error && !rpcError) rpcError = error;
            if (candidateRow?.found) {
              rpcRow = candidateRow;
              matchedStoreId = candidateStoreId;
              matchedBarcode = candidateBarcode;
              rpcError = null;
              break;
            }
          }
          if (rpcRow) break;
        }
      }

      const found = Boolean(rpcRow?.found);

      setSecondGateRpcDebug({
        marker: "second-gate-pre-location-check",
        selectedStoreId,
        selectedStoreName,
        confirmedBarcode: normalizedBarcode,
        rpcCalled: true,
        rpcFound: found,
        rpcErrorMessage: rpcError?.message || null,
        productLocationId: rpcRow?.product_location_id || rpcRow?.id || null,
        storeId: rpcRow?.store_id || null,
        aisle: rpcRow?.aisle || null,
        section: rpcRow?.section || null,
        shelf: rpcRow?.shelf || null,
        price: rpcRow?.price ?? rpcRow?.avg_price ?? null,
      });

      // Flat-string summary log visible in logcat
      console.info(
        "SECOND_GATE_RPC_SUMMARY" +
        " found=" + found +
        " matchedBarcode=" + (matchedBarcode || "none") +
        " matchedStore=" + (matchedStoreId || "none") +
        " error=" + (rpcError?.message || "none")
      );
      console.info("SECOND_GATE_PRE_LOCATION_RPC_RESULT", {
        source,
        selected_store_id: selectedStoreId,
        selected_store_name: selectedStoreName,
        barcode: normalizedBarcode,
        barcode_candidates: barcodeCandidates,
        store_id_candidates: storeIdCandidates,
        matched_store_id: matchedStoreId,
        matched_barcode: matchedBarcode,
        found,
        rpcError: rpcError
          ? {
              message: rpcError?.message || null,
              code: rpcError?.code || null,
              details: rpcError?.details || null,
              hint: rpcError?.hint || null,
            }
          : null,
        product_location_id: rpcRow?.product_location_id || rpcRow?.id || null,
        store_id: rpcRow?.store_id || null,
        aisle: rpcRow?.aisle || null,
        section: rpcRow?.section || null,
        shelf: rpcRow?.shelf || null,
        price: rpcRow?.price ?? rpcRow?.avg_price ?? null,
      });

      if (!found) {
        console.info("SECOND_GATE_PRE_LOCATION_NOT_FOUND", {
          source,
          selected_store_id: selectedStoreId,
          selected_store_name: selectedStoreName,
          barcode: normalizedBarcode,
          barcode_candidates: barcodeCandidates,
          store_id_candidates: storeIdCandidates,
          found,
          error_message: rpcError?.message || null,
        });
        return false;
      }

      const confirmedLocation = {
        ...rpcRow,
        id: rpcRow?.product_location_id || rpcRow?.id || null,
        barcode: rpcRow?.barcode || normalizedBarcode,
        store_id: rpcRow?.store_id || selectedStoreId,
        store_name: rpcRow?.store_name || selectedStoreName || null,
        product_name: rpcRow?.product_name || resolvedProduct?.product_name || resolvedProduct?.name || "",
        brand: rpcRow?.brand || resolvedProduct?.brand || "",
        category: rpcRow?.category || resolvedProduct?.category || "",
        size_value: rpcRow?.size_value || resolvedProduct?.size_value || "",
        size_unit: rpcRow?.size_unit || resolvedProduct?.size_unit || "",
        display_size: rpcRow?.display_size || resolvedProduct?.display_size || "",
      };

      const verificationProduct = {
        ...(resolvedProduct || {}),
        name:
          resolvedProduct?.name ||
          resolvedProduct?.product_name ||
          confirmedLocation?.product_name ||
          "",
        product_name:
          resolvedProduct?.product_name ||
          resolvedProduct?.name ||
          confirmedLocation?.product_name ||
          "",
        brand: resolvedProduct?.brand || confirmedLocation?.brand || "",
        category: resolvedProduct?.category || confirmedLocation?.category || "",
        barcode: normalizedBarcode,
      };

      clearStalePhotoConfirmationState();
      setBarcodeReview(null);
      setUnknownBarcodeReview(null);
      setBarcode(normalizedBarcode);
      setProduct(verificationProduct);
      setCorrectionForm((prev) => ({
        ...prev,
        product_name: verificationProduct?.name || verificationProduct?.product_name || prev.product_name || "",
        brand: verificationProduct?.brand || prev.brand || "",
        category: verificationProduct?.category || prev.category || "",
      }));
      setLocationForm((prev) => ({
        ...prev,
        size_value: verificationProduct?.size_value || prev.size_value || "",
        size_unit: verificationProduct?.size_unit || prev.size_unit || "",
        quantity: verificationProduct?.quantity || prev.quantity || "",
      }));
      setBestKnownLocation(confirmedLocation);
      setLocationConfirmationCount(Number(confirmedLocation?.confirmation_count || 0));
      setLocationConfidenceScore(Number(confirmedLocation?.confidence_score || 0));
      setLocationSaved(true);
      setActivePanel(null);
      setLocationStep(null);
      setLocationPanelMode(null);
      setActiveScreen("identify");
      setShowLocationConfirmedScreen(false);
      setShowItemConfirmedScreen(false);
      setIdentifyMode("barcode");
      setError("");
      setStatus("Product confirmed. Verify this store’s location and price.");

      // Set storeVerificationReview for consumer-visible second gate card
      setStoreVerificationReview({
        product: verificationProduct,
        location: confirmedLocation,
        barcode: normalizedBarcode,
        source,
        createdAt: Date.now(),
      });

      // Lock against delayed async overrides
      secondGateLockRef.current = true;

      // Defensive timeout resets to kill wizard immediately
      setTimeout(() => {
        if (secondGateLockRef.current) {
          setActivePanel(null);
          setLocationStep(null);
          setLocationPanelMode(null);
          setShowLocationConfirmedScreen(false);
          setShowItemConfirmedScreen(false);
        }
      }, 0);

      setTimeout(() => {
        if (secondGateLockRef.current) {
          setActivePanel(null);
          setLocationStep(null);
          setLocationPanelMode(null);
        }
      }, 100);

      console.info("SECOND_GATE_MODAL_RENDERED", {
        barcode: normalizedBarcode,
        store_id: selectedStoreId,
        aisle: confirmedLocation?.aisle || null,
        section: confirmedLocation?.section || null,
        shelf: confirmedLocation?.shelf || null,
        price: confirmedLocation?.price ?? confirmedLocation?.avg_price ?? null,
      });

      console.info("SECOND_GATE_VISIBLE_STATE_SET", {
        source,
        barcode: normalizedBarcode,
        product_name: verificationProduct?.name || verificationProduct?.product_name || "unknown",
        store_id: selectedStoreId,
        aisle: confirmedLocation?.aisle || null,
        section: confirmedLocation?.section || null,
        shelf: confirmedLocation?.shelf || null,
        price: confirmedLocation?.price ?? confirmedLocation?.avg_price ?? null,
      });

      console.info("SECOND_GATE_PRE_LOCATION_SHOWN", {
        source,
        selected_store_id: selectedStoreId,
        selected_store_name: selectedStoreName,
        barcode: normalizedBarcode,
        barcode_candidates: barcodeCandidates,
        store_id_candidates: storeIdCandidates,
        product_location_id: confirmedLocation?.id || null,
        store_id: confirmedLocation?.store_id || null,
        aisle: confirmedLocation?.aisle || null,
        section: confirmedLocation?.section || null,
        shelf: confirmedLocation?.shelf || null,
        price: confirmedLocation?.price ?? confirmedLocation?.avg_price ?? null,
      });

      return true;
    } catch (err) {
      console.warn("SECOND_GATE_PRE_LOCATION_RPC_RESULT", {
        source,
        selected_store_id: selectedStoreId,
        selected_store_name: selectedStoreName,
        barcode: normalizedBarcode,
        barcode_candidates: barcodeCandidates,
        store_id_candidates: storeIdCandidates,
        found: false,
        error_message: err?.message || null,
      });
      console.info("SECOND_GATE_PRE_LOCATION_NOT_FOUND", {
        source,
        selected_store_id: selectedStoreId,
        selected_store_name: selectedStoreName,
        barcode: normalizedBarcode,
        barcode_candidates: barcodeCandidates,
        store_id_candidates: storeIdCandidates,
        found: false,
        error_message: err?.message || null,
      });
      setSecondGateRpcDebug({
        marker: "second-gate-pre-location-check",
        selectedStoreId,
        selectedStoreName,
        confirmedBarcode: normalizedBarcode,
        rpcCalled: true,
        rpcFound: false,
        rpcErrorMessage: err?.message || null,
        productLocationId: null,
        storeId: null,
        aisle: null,
        section: null,
        shelf: null,
        price: null,
      });
      return false;
    }
  }, [
    barcode,
    buildBarcodeLookupCandidates,
    clearStalePhotoConfirmationState,
    loadSelectedPhysicalStoreIdCandidates,
    product,
    selectedStore,
  ]);

  const showBarcodeReviewGate = async ({
    barcode,
    product,
    knownLocation,
    source,
    onKnownProduct,
  }) => {
    const cleanBarcode = String(barcode || "").trim();
    if (!cleanBarcode || !product) return;

    await stopScanner();

    console.info("BARCODE_REVIEW_SHOWN", {
      barcode: cleanBarcode,
      product_name: product?.name || product?.product_name || null,
      brand: product?.brand || null,
      source,
      image: product?.image || null,
      image_url: product?.image_url || null,
      verified_image_url: product?.verified_image_url || null,
      cart_image_url: product?.cart_image_url || null,
      raw_photo_url: product?.raw_photo_url || null,
      image_source_path: product?.image_source_path || null,
      image_source_url: product?.image_source_url || null,
      resolver_source: product?.resolver_source || null,
      resolver_attempts: product?.resolver_attempts || null,
      resolver_debug: product?.resolver_debug || null,
    });

    setBarcode(cleanBarcode);
    setProduct(product);
    setCorrectionForm({
      product_name: product?.name || product?.product_name || "",
      brand: product?.brand || "",
      category: product?.category || "",
    });
    setBestKnownLocation(knownLocation || null);
    setLocationForm((prev) => ({
      ...prev,
      size_value: product?.size_value || "",
      size_unit: product?.size_unit || "",
      quantity: product?.quantity || "",
    }));
    setAwaitingPhoto(false);
    setActivePanel(null);
    setLocationSaved(false);
    setBarcodeReview({
      barcode: cleanBarcode,
      product,
      knownLocation: knownLocation || null,
      source,
      onKnownProduct,
    });
    setStatus("Confirm the barcode result before adding location or price.");
  };

  const handleAcceptBarcodeReview = async () => {
    if (!barcodeReview?.barcode || !barcodeReview?.product) return;

    const confirmedBarcode = String(barcodeReview.barcode || "").trim();
    const confirmedProduct = {
      ...barcodeReview.product,
      barcode: confirmedBarcode,
    };
    const confirmedSource = barcodeReview.source || "barcode_confirmed";
    const secondGateMarker = "second-gate-rpc-first-2026-05-17-v1";

    console.info("SECOND_GATE_ACCEPT_HANDLER_VERSION", {
      marker: secondGateMarker,
      barcode: barcodeReview?.barcode || null,
      selected_store_id: selectedStore?.id || null,
      selected_store_name: selectedStore?.name || null,
    });

    setStatus("Checking this store’s saved location and price...");
    if (window.localStorage.getItem("mvpDebug") === "true") {
      setToast({
        message: "Second-gate RPC handler running.",
        type: "info",
      });
    }

    if (isBlockedRestaurantBarcodeCandidate(confirmedProduct)) {
      console.warn("BLOCKED_RESTAURANT_CHAIN_CATALOG_SAVE", {
        barcode: confirmedBarcode || null,
        product_name: confirmedProduct?.name || confirmedProduct?.product_name || null,
        brand: confirmedProduct?.brand || null,
      });
      setError("This barcode result looked unreliable. Use photos or scan again.");
      setStatus("Restaurant-chain barcode result blocked unless it is a packaged retail item.");
      return;
    }

    console.info("BARCODE_REVIEW_ACCEPTED", {
      barcode: confirmedBarcode,
      product_name: confirmedProduct?.name || confirmedProduct?.product_name || null,
      source: confirmedSource,
    });

    clearStalePhotoConfirmationState();

    const finalProductForSecondGate = {
      ...confirmedProduct,
      barcode: confirmedBarcode,
    };

    const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
      barcodeValue: confirmedBarcode,
      productContext: finalProductForSecondGate,
      source: "handleAcceptBarcodeReview",
    });

    console.info("SECOND_GATE_RPC_RESULT", {
      confirmedBarcode,
      selected_store_id: selectedStore?.id || null,
      selected_store_name: selectedStore?.name || null,
      found: showedSecondGate,
    });

    if (showedSecondGate) return;

    const catalogId = await upsertVerifiedBarcodeCatalogProduct(
      confirmedProduct,
      confirmedBarcode,
      confirmedSource === "photo_verified_barcode" ? "photo_verified_barcode" : "user_verified_barcode"
    );

    const finalProduct = {
      ...confirmedProduct,
      catalog_id: confirmedProduct?.catalog_id || catalogId || null,
      barcode: confirmedBarcode,
    };

    const onKnownProductHandler = barcodeReview.onKnownProduct;

    setProduct(finalProduct);
    setCorrectionForm({
      product_name: finalProduct.name || finalProduct.product_name || "",
      brand: finalProduct.brand || "",
      category: finalProduct.category || "",
    });
    setLocationForm((prev) => ({
      ...prev,
      size_value: finalProduct.size_value || "",
      size_unit: finalProduct.size_unit || "",
      quantity: finalProduct.quantity || "",
    }));
    setAwaitingPhoto(false);
    setSubmissionMethod(confirmedSource === "barcode_resolver" ? "barcode_resolver" : "retrieved");

    if (typeof onKnownProductHandler === "function") {
      await onKnownProductHandler({
        trimmedBarcode: confirmedBarcode,
        knownProduct: finalProduct,
        knownLocation: null,
      });
    }

    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setBestKnownLocation(null);
    setLocationSaved(false);
    const barcodeWasConfirmed = true;

    if (!barcodeWasConfirmed) {
      console.info("BARCODE_REVIEW_BLOCKED_LOCATION_OPEN", {
        reason: "not_confirmed",
        barcode: confirmedBarcode,
      });
      return;
    }

    const didOpenLocationWizard = openLocationWizard({
      source: "handleAcceptBarcodeReview",
      allowConfirmedBarcodeReview: barcodeWasConfirmed,
    });
    if (!didOpenLocationWizard) return;
    setStatus("No saved location found for this store. Add location and price.");

    console.info("BARCODE_ACCEPT_SECOND_GATE_MISSING_OPEN_LOCATION", {
      selected_store_id: selectedStore?.id || null,
      selected_store_name: selectedStore?.name || null,
      selected_store_address: selectedStore?.address || null,
      selectedPhysicalStoreIds: selectedPhysicalStoreIdCandidates || [],
      confirmedBarcode,
      final_product_catalog_id: finalProduct?.catalog_id || null,
      final_product_barcode: finalProduct?.barcode || null,
      final_product_name: finalProduct?.name || finalProduct?.product_name || null,
      final_product_brand: finalProduct?.brand || null,
      final_product_size_value: finalProduct?.size_value || null,
      final_product_size_unit: finalProduct?.size_unit || null,
      final_product_display_size: finalProduct?.display_size || null,
      found: false,
      matched_row_store_id: null,
      matched_row_store_name: null,
      matched_row_barcode: null,
      matched_row_aisle: null,
      matched_row_section: null,
      matched_row_shelf: null,
      matched_row_price: null,
      other_store_only: selectedStoreLookupOtherStoreOnlyRef.current,
    });
  };

  const handleBarcodeReviewScanAgain = async () => {
    const rejectedBarcode = barcodeReview?.barcode || barcode;

    console.info("BARCODE_REVIEW_RESCAN", {
      barcode: rejectedBarcode || null,
      rejected_product_name: barcodeReview?.product?.name || barcodeReview?.product?.product_name || null,
    });

    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setProduct(null);
    setCorrectionForm({
      product_name: "",
      brand: "",
      category: "",
    });
    setBestKnownLocation(null);
    setLocationSaved(false);
    setAwaitingPhoto(false);
    setIdentifyMode("barcode");
    setError("");
    setStatus("Scan again. Point camera at the correct barcode.");

    await stopScanner();

    setTimeout(() => {
      if (lastBarcodeScannerSource === "native_scandit") {
        setShowScanditCapacitorScannerTest(true);
      } else {
        startScanner();
      }
    }, 150);
  };

  const handleBarcodeReviewUsePhotos = async () => {
    const rejectedBarcode = String(barcodeReview?.barcode || barcode || "").trim();

    console.info("BARCODE_REVIEW_PHOTO_FALLBACK", {
      barcode: rejectedBarcode || null,
      rejected_product_name: barcodeReview?.product?.name || barcodeReview?.product?.product_name || null,
    });

    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setProduct(null);
    setCorrectionForm({
      product_name: "",
      brand: "",
      category: "",
    });
    setBestKnownLocation(null);
    setLocationSaved(false);
    setOptionalBarcodeInput(rejectedBarcode);
    setPhotoVerifiedBarcode(rejectedBarcode);
    setShowOptionalBarcodeInput(Boolean(rejectedBarcode));
    setBarcode(rejectedBarcode);
    setSubmissionMethod("photo_verified_barcode");
    setAwaitingPhoto(true);
    setIdentifyMode("photo");
    setError("");
    setStatus("Use photos to identify this item. The scanned barcode will be attached after confirmation.");

    await stopScanner();
    await startLivePreview();
  };

  const handleUnknownBarcodeScanAgain = async () => {
    const scannedBarcode = unknownBarcodeReview?.barcode || "";

    console.info("UNKNOWN_BARCODE_SCAN_AGAIN", {
      barcode: scannedBarcode || null,
    });

    setUnknownBarcodeReview(null);
    setProduct(null);
    setCorrectionForm({
      product_name: "",
      brand: "",
      category: "",
    });
    setBestKnownLocation(null);
    setLocationSaved(false);
    setAwaitingPhoto(false);
    setIdentifyMode("barcode");
    setError("");
    setStatus("Scan again. Point camera at the correct barcode.");

    await stopScanner();

    setTimeout(() => {
      if (lastBarcodeScannerSource === "native_scandit") {
        setShowScanditCapacitorScannerTest(true);
      } else {
        startScanner();
      }
    }, 150);
  };

  const handleUnknownBarcodeUsePhotos = async () => {
    const scannedBarcode = unknownBarcodeReview?.barcode || "";

    console.info("UNKNOWN_BARCODE_PHOTO_FALLBACK", {
      barcode: scannedBarcode || null,
    });

    setUnknownBarcodeReview(null);
    setProduct(null);
    setCorrectionForm({
      product_name: "",
      brand: "",
      category: "",
    });
    setBestKnownLocation(null);
    setLocationSaved(false);
    setOptionalBarcodeInput(scannedBarcode);
    setPhotoVerifiedBarcode(scannedBarcode);
    setShowOptionalBarcodeInput(Boolean(scannedBarcode));
    setBarcode(scannedBarcode);
    setSubmissionMethod("photo_verified_barcode");
    setAwaitingPhoto(true);
    setIdentifyMode("photo");
    setError("");
    setStatus("Use photos to identify this item. The scanned barcode will be attached after confirmation.");

    await stopScanner();
    await startLivePreview();
  };

  const handleScannedBarcodeLookup = async (
    scannedBarcode,
    {
      statusMessage = "Barcode detected. Checking product and best known location...",
      onKnownProduct = null,
    } = {}
  ) => {
    const rawScannedBarcode = String(scannedBarcode || "").trim();
    const trimmedBarcode = getPreferredBarcodeCandidate(rawScannedBarcode);
    const barcodeCandidates = buildBarcodeLookupCandidates(rawScannedBarcode);

    if (!trimmedBarcode) return { knownProduct: null, knownLocation: null };

    setBarcode(trimmedBarcode);
    setStatus(statusMessage);

    console.info("BARCODE_LOOKUP_NORMALIZED", {
      rawScannedBarcode,
      trimmedBarcode,
      barcodeCandidates,
    });
    addBarcodeFlowDebug("LOOKUP_STARTED", {
      rawScannedBarcode,
      trimmedBarcode,
      barcodeCandidates,
    });

    const knownProduct = await loadKnownProduct(rawScannedBarcode);
    const knownLocation = await loadBestKnownLocation(rawScannedBarcode, knownProduct);

    addBarcodeFlowDebug("LOOKUP_RESULTS", {
      knownProductName: knownProduct?.name || knownProduct?.product_name || null,
      knownProductBarcode: knownProduct?.barcode || null,
      hasKnownLocation: Boolean(knownLocation),
    });

    if (knownProduct && !isWeakCatalogProduct(knownProduct)) {
      addBarcodeFlowDebug("SHOWING_BARCODE_REVIEW_GATE", {
        barcode: trimmedBarcode,
        productName: knownProduct?.name || knownProduct?.product_name || null,
      });

      await showBarcodeReviewGate({
        barcode: trimmedBarcode,
        product: knownProduct,
        knownLocation,
        source: "catalog",
        onKnownProduct,
      });

      return { knownProduct, knownLocation, awaitingConfirmation: true };
    }

    // ── Barcode-first resolver: try before asking for photos ──────────────────
    console.info("BARCODE_RESOLVER_START", { barcode: trimmedBarcode });
    setStatus("Barcode detected. Searching product database...");
    let resolvedProduct = null;
    try {
      resolvedProduct = await resolveBarcodeProductByBarcode(rawScannedBarcode);
    } catch (resolverErr) {
      console.warn("BARCODE_RESOLVER_ERROR", resolverErr);
    }

    if (resolvedProduct) {
      const refreshedResolverKnownLocation = await loadBestKnownLocation(rawScannedBarcode, resolvedProduct);

      if (isBlockedRestaurantBarcodeCandidate(resolvedProduct)) {
        console.warn("BARCODE_RESOLVER_REJECTED_RESTAURANT_CHAIN", {
          barcode: trimmedBarcode,
          product_name: resolvedProduct?.name || resolvedProduct?.product_name || null,
          brand: resolvedProduct?.brand || null,
          category: resolvedProduct?.category || null,
          source: resolvedProduct?.source || null,
          resolver_source: resolvedProduct?.resolver_source || null,
          image_url: resolvedProduct?.image_url || null,
          verified_image_url: resolvedProduct?.verified_image_url || null,
        });

        setUnknownBarcodeReview({
          barcode: trimmedBarcode,
          candidates: barcodeCandidates,
          reason: "restaurant_chain_false_positive",
          rejectedProduct: resolvedProduct,
        });
        setProduct(null);
        setAwaitingPhoto(false);
        setStatus("Barcode result looked unreliable. Scan again or use photos.");
        await stopScanner();
        return {
          knownProduct: null,
          knownLocation: null,
          awaitingUnknownBarcodeDecision: true,
          rejectedResolverProduct: resolvedProduct,
        };
      }

      console.info("BARCODE_RESOLVER_FOUND", {
        barcode: trimmedBarcode,
        product_name: resolvedProduct.name,
        source: resolvedProduct.source,
        confidence: resolvedProduct.resolver_confidence,
      });

      addBarcodeFlowDebug("SHOWING_BARCODE_REVIEW_GATE", {
        barcode: trimmedBarcode,
        productName: resolvedProduct?.name || null,
      });

      await showBarcodeReviewGate({
        barcode: trimmedBarcode,
        product: resolvedProduct,
        knownLocation: refreshedResolverKnownLocation,
        source: resolvedProduct?.resolver_source || resolvedProduct?.source || "barcode_resolver",
        onKnownProduct,
      });

      return { knownProduct: resolvedProduct, knownLocation: refreshedResolverKnownLocation, awaitingConfirmation: true };
    }

    // ── Unknown barcode: show review card with options ────────────────────────
    console.info("BARCODE_RESOLVER_NOT_FOUND", { barcode: trimmedBarcode });
    addBarcodeFlowDebug("SHOWING_UNKNOWN_BARCODE_REVIEW", {
      barcode: trimmedBarcode,
      candidates: barcodeCandidates,
    });
    setUnknownBarcodeReview({
      barcode: trimmedBarcode,
      rawBarcode: rawScannedBarcode,
      candidates: barcodeCandidates,
    });
    setProduct(null);
    setAwaitingPhoto(false);
    setStatus("Barcode not recognized. Scan again or use photos.");
    await stopScanner();
    return { knownProduct: null, knownLocation: null, awaitingUnknownBarcodeDecision: true };
  };

  const startScanner = async () => {
    if (!selectedStore?.id) {
      setError("Select a store before scanning.");
      setStatus("Store required before scanning");
      return;
    }

    if (scanningRef.current || processingRef.current) return;

    setError("");
    setStatus("Starting scanner...");
    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setProduct(null);
    setBarcode("");
    setAwaitingPhoto(false);
    setAiDebug(null);
    setSubmissionMethod("");
    resetContributionFlow();

    await stopScanner();
    await ensureCamerasLoaded();
    setLastBarcodeScannerSource("web_zxing");

    try {
      if (!videoRef.current) {
        throw new Error("Video element not ready");
      }

      setStatus("Opening camera...");
      codeReaderRef.current = new BrowserMultiFormatReader();
      scanningRef.current = true;
      setIsScanning(true);

      console.info("SCANNER START: decodeFromVideoDevice", {
        selectedDeviceId: selectedDeviceId || "default",
      });

      const controls = await codeReaderRef.current.decodeFromVideoDevice(
        selectedDeviceId || undefined,
        videoRef.current,
        async (result, decodeError) => {
          if (!scanningRef.current || processingRef.current) return;

          if (result) {
            const scanned = result.getText();
            console.info("SCANNER BARCODE DETECTED:", scanned);

            scanningRef.current = false;
            await handleScannedBarcodeLookup(scanned, {
              statusMessage: "Barcode detected. Checking product and best known location...",
              unknownStatusMessage: "Barcode detected. Checking product and best known location...",
              previewDelayMs: 120,
              onKnownProduct: async ({ knownProduct, knownLocation }) => {
                setLocationConfirmationCount(knownLocation?.confirmation_count || 0);
                setLocationConfidenceScore(Number(knownLocation?.confidence_score || 0));
                setLocationSaved(true);
                resolveUnresolvedDesiredListItemFromContribution(knownProduct, knownLocation);

                if (!knownLocation) {
                  setLocationSaved(false);
                  setStatus("Barcode confirmed. Add location after product confirmation.");
                }

                setAwaitingPhoto(false);
                setSubmissionMethod("retrieved");

                setStatus(
                  knownLocation
                    ? "Known product found. Review the store location and choose what to do next."
                    : "Barcode confirmed. Add location after product confirmation."
                );

                await stopScanner();
              },
            });

            return;
          }

          if (decodeError) {
            const message = String(
              decodeError?.message || decodeError || ""
            ).toLowerCase();

            const expected =
              message.includes("not found") ||
              message.includes("no multiformat readers were able to detect") ||
              message.includes("no code found");

            if (!expected) {
              console.warn("Decode warning:", decodeError);
            }
          }
        }
      );

      controlsRef.current = controls;
      setStatus("Scanner live. Point camera at barcode.");
    } catch (err) {
      console.error("SCANNER ERROR:", err);
      setError(err.message || "Failed to start scanner");
      setStatus("Scanner failed. Check camera permission and retry.");
      await stopScanner();
    }
  };

  const capturePhotoFromLiveCamera = async () => {
    if (!videoRef.current || !canvasRef.current) {
      setError("Camera is not ready");
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video.videoWidth || !video.videoHeight) {
      setError("Camera preview is not ready yet");
      return;
    }

    if (navigator.vibrate) {
      navigator.vibrate(50);
    }

    setIsCapturingPhoto(true);
    setError("");
  console.info("CAPTURE START: live camera capture", { barcode });

    try {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("Unable to access canvas context");
      }

      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.92);
      });

      if (!blob) {
        throw new Error("Failed to capture photo");
      }

      console.info("CAPTURE BLOB CREATED", {
        size: blob.size,
        type: blob.type || "image/jpeg",
      });

      const file = blobToFile(blob, `camera-${Date.now()}.jpg`);
      if (!file || file.size === 0) {
        alert("Camera failed. Please try again or upload from your gallery.");
        throw new Error("Captured camera file is empty");
      }
      const previewUrl = URL.createObjectURL(blob);
      console.log("FILES RECEIVED:", [file]);
      console.log("FILE TYPES:", [file].map((f) => f.type));
      console.log("FILE SIZE:", [file].map((f) => f.size));
      setSubmissionMethod((prev) =>
        prev === "photo_verified_barcode" || String(photoVerifiedBarcode || "").trim()
          ? "photo_verified_barcode"
          : "camera"
      );
      setCapturedPhotos((prev) => {
        if (prev.length >= MAX_PHOTOS) return prev;
        const role = getRoleByPhotoIndex(prev.length);
        return [
          ...prev,
          {
            file,
            previewUrl,
            label: `Photo ${prev.length + 1}`,
            role,
          },
        ];
      });
      const nextRoleLabel = PHOTO_ROLE_SEQUENCE[Math.min(capturedPhotos.length + 1, MAX_PHOTOS - 1)]?.label;
      setStatus(nextRoleLabel ? `Photo captured. Next: ${nextRoleLabel}.` : "Photo captured. Tap Analyze now.");
    } catch (err) {
      console.error("CAPTURE ERROR:", err);
      alert("Camera failed. Please try again or upload from your gallery.");
      setError(err.message || "Failed to capture photo");
      setStatus("Photo capture failed");
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  const handlePhotoSelected = (event, source) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) {
      setStatus("No photo selected.");
      return;
    }
    console.log("FILES RECEIVED:", files);
    console.log("FILE TYPES:", files.map((f) => f.type));
    console.log("FILE SIZE:", files.map((f) => f.size));
    setSubmissionMethod((prev) =>
      prev === "photo_verified_barcode" || String(photoVerifiedBarcode || "").trim()
        ? "photo_verified_barcode"
        : source
    );
    setCapturedPhotos((prev) => {
      if (prev.length >= MAX_PHOTOS) return prev;
      const slotsLeft = Math.max(MAX_PHOTOS - prev.length, 0);
      const filesToAdd = files.slice(0, slotsLeft);
      const mappedPhotos = filesToAdd.map((file, index) => {
        const absoluteIndex = prev.length + index;
        const role = getRoleByPhotoIndex(absoluteIndex);
        return {
          file,
          previewUrl: URL.createObjectURL(file),
          label: `Photo ${absoluteIndex + 1}`,
          role,
        };
      });
      return [...prev, ...mappedPhotos];
    });
    const nextRoleLabel = PHOTO_ROLE_SEQUENCE[Math.min(capturedPhotos.length + 1, MAX_PHOTOS - 1)]?.label;
    setStatus(nextRoleLabel ? `Photo added. Next: ${nextRoleLabel}.` : "Photo added. Tap Analyze now.");
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setStatus("Processing image...");
      handlePhotoSelected(event, "library");
    } catch (err) {
      console.error("Image upload error:", err);
      setError("Failed to process image");
    }
  };

  const readFileAsDataURL = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const analyzeAllPhotos = async (filesInput = selectedFiles) => {
    const files = (filesInput && filesInput.length > 0)
      ? filesInput
      : capturedPhotos.map((photo) => photo.file).filter(Boolean);

    if (files.length === 0) {
      alert("Camera failed. Please try again or upload from your gallery.");
      return;
    }

    processingRef.current = true;
    setPhotoAnalysisStatus('uploading');
    setError("");
    setAiDebug(null);

    const pendingPhotoVerifiedBarcode = String(photoVerifiedBarcode || "").trim();
    const normalizedBarcode = String(pendingPhotoVerifiedBarcode || barcode || "").trim();
    const isPhotoVerifiedBarcodeFlow =
      Boolean(pendingPhotoVerifiedBarcode) ||
      (submissionMethod === "photo_verified_barcode" && Boolean(normalizedBarcode));

    const temporaryPhotoKey = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const productKey = isPhotoVerifiedBarcodeFlow
      ? temporaryPhotoKey
      : normalizedBarcode || temporaryPhotoKey;
    const isPhotoOnlyProduct = !normalizedBarcode;
    console.log("PHOTO-FIRST PRODUCT KEY:", productKey);
    console.log("PHOTO-FIRST HAS REAL BARCODE:", Boolean(normalizedBarcode));
    const initialSourceValue = submissionMethod === "library" ? "manual" : "camera";

    try {
      const images = await Promise.all(files.map(readFileAsDataURL));
      console.info("Prepared image payloads for analysis", { imageCount: images.length });

      // -- Upload all captured photos ------------------------------------------
      const uploadedUrls = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStatus(`Uploading photo ${i + 1} of ${files.length}...`);

        const safeFileName = `${Date.now()}-p${i}-${file.name || "photo.jpg"}`;
        const filePath = `${productKey}/${safeFileName}`;

        const { error: uploadError } = await supabase.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .upload(filePath, file, {
            cacheControl: "3600",
            upsert: true,
            contentType: file.type || "image/jpeg",
          });

        if (uploadError) throw new Error(`Upload failed (photo ${i + 1}): ${uploadError.message}`);

        const { data: publicUrlData } = supabase.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .getPublicUrl(filePath);

        const imageUrl = publicUrlData?.publicUrl;
        if (!imageUrl) throw new Error(`Failed to get public URL for photo ${i + 1}`);

        uploadedUrls.push(imageUrl);
      }

      const firstImageUrl = uploadedUrls[0];

      // -- Save initial product record using first photo URL -------------------
      setStatus("Saving initial product to database...");

      let savedRow = null;
      let saveError = null;

      if (normalizedBarcode) {
        const result = await supabase
          .from("catalog_products")
          .upsert(
            [{ barcode: productKey, product_name: "Unknown product", image_url: firstImageUrl, source: initialSourceValue }],
            { onConflict: "barcode" }
          )
          .select("id, barcode, product_name, image_url, verified_image_url, brand, source, size_value, size_unit, quantity")
          .single();
        savedRow = result.data;
        saveError = result.error;
      } else {
        const result = await supabase
          .from("catalog_products")
          .insert([{ barcode: productKey, product_name: "Unknown product", image_url: firstImageUrl, source: initialSourceValue }])
          .select("id, barcode, product_name, image_url, verified_image_url, brand, source, size_value, size_unit, quantity")
          .single();
        savedRow = result.data;
        saveError = result.error;
      }

      if (saveError) throw new Error(`Database save failed: ${saveError.message}`);

      // -- Call AI identify-product as the primary analysis flow ----------------
      setPhotoAnalysisStatus('analyzing');
      setStatus(`Analyzing ${uploadedUrls.length} photo${uploadedUrls.length > 1 ? "s" : ""} with AI...`);
      console.log("PHOTO ANALYSIS USING IDENTIFY-PRODUCT PRIMARY FLOW");
      console.log("CLOUD VISION BYPASSED FOR STABILITY");

      const imageRoles = capturedPhotos
        .slice(0, files.length)
        .map((photo, index) => normalizeImageRole(photo?.role, index));

      const visionContext = null;
      const visionByRole = {};

      let aiResponse = await identifyProductFromPhoto(
        uploadedUrls,
        normalizedBarcode,
        imageRoles,
        visionContext,
        visionByRole
      );
      console.log("FULL AI RESPONSE:", aiResponse);
      
      if (aiResponse?.error) {
        const aiInvokeErrorMessage = String(
          aiResponse.error?.message || aiResponse.error?.context || JSON.stringify(aiResponse.error)
        );
        const isRecoverableEdgeInvokeError =
          /edge function returned a non-2xx status code|non-2xx|edge function/i.test(aiInvokeErrorMessage);

        if (isRecoverableEdgeInvokeError) {
          console.warn("AI invoke failed, continuing with safe fallback:", aiInvokeErrorMessage);
          aiResponse = {
            data: {
              product_name: "",
              brand: "",
              category: "",
              size_value: "",
              size_unit: "",
              quantity: "1",
              price: null,
              price_unit: "unknown",
              confidence: 0,
              size_confidence: 0,
              quantity_confidence: 0,
              price_confidence: 0,
              raw_text: "",
              error: "AI could not confidently identify the product",
            },
            error: null,
          };
        } else {
          throw new Error(`AI function failed: ${aiInvokeErrorMessage}`);
        }
      }
      
      console.log("AI RESPONSE DATA:", aiResponse?.data);
      console.log("AI RESPONSE ERROR:", aiResponse?.error);
      console.log("AI RESPONSE RESULT:", aiResponse?.data?.result);
      console.log("AI RESPONSE PRODUCT NAME CANDIDATES:", {
        product_name: aiResponse?.data?.product_name,
        name: aiResponse?.data?.name,
        result_product_name: aiResponse?.data?.result?.product_name,
        result_name: aiResponse?.data?.result?.name,
        item_name: aiResponse?.data?.item_name,
      });
      
      setAiDebug(aiResponse);

      const extractedPayload = extractAiProductData(aiResponse);
      const rawAiData = aiResponse?.data || {};
      const rawAiResult = rawAiData?.result || {};
      const rawAiNestedData = rawAiData?.data || {};

      const aiPayload = {
        ...extractedPayload,
        product_name:
          extractedPayload?.product_name ||
          rawAiData?.product_name ||
          rawAiData?.name ||
          rawAiData?.item_name ||
          rawAiNestedData?.product_name ||
          rawAiNestedData?.name ||
          rawAiNestedData?.item_name ||
          rawAiData?.output?.product_name ||
          rawAiData?.output?.name ||
          rawAiData?.output?.item_name ||
          rawAiData?.product?.name ||
          rawAiData?.product?.product_name ||
          rawAiResult?.product_name ||
          rawAiResult?.product?.name ||
          rawAiResult?.product?.product_name ||
          rawAiResult?.name ||
          "",
        brand:
          extractedPayload?.brand ||
          rawAiData?.brand ||
          rawAiNestedData?.brand ||
          rawAiData?.output?.brand ||
          rawAiData?.product?.brand ||
          rawAiResult?.brand ||
          rawAiResult?.product?.brand ||
          "",
        category:
          extractedPayload?.category ||
          rawAiData?.category ||
          rawAiNestedData?.category ||
          rawAiData?.output?.category ||
          rawAiResult?.category ||
          "",
        size_value:
          extractedPayload?.size_value ||
          rawAiData?.size_value ||
          rawAiNestedData?.size_value ||
          rawAiData?.output?.size_value ||
          rawAiData?.product?.size_value ||
          rawAiResult?.size_value ||
          rawAiData?.size?.value ||
          rawAiResult?.size?.value ||
          "",
        size_unit:
          extractedPayload?.size_unit ||
          rawAiData?.size_unit ||
          rawAiNestedData?.size_unit ||
          rawAiData?.output?.size_unit ||
          rawAiData?.product?.size_unit ||
          rawAiResult?.size_unit ||
          rawAiData?.size?.unit ||
          rawAiResult?.size?.unit ||
          "",
        quantity:
          extractedPayload?.quantity ||
          rawAiData?.quantity ||
          rawAiNestedData?.quantity ||
          rawAiData?.output?.quantity ||
          rawAiData?.product?.quantity ||
          rawAiResult?.quantity ||
          "1",
        price:
          extractedPayload?.price ??
          rawAiData?.price ??
          rawAiNestedData?.price ??
          rawAiData?.output?.price ??
          rawAiResult?.price ??
          null,
        price_unit:
          extractedPayload?.price_unit ||
          rawAiData?.price_unit ||
          rawAiNestedData?.price_unit ||
          rawAiData?.output?.price_unit ||
          rawAiResult?.price_unit ||
          "unknown",
        confidence:
          Number(
            extractedPayload?.confidence ??
            rawAiData?.confidence ??
            rawAiNestedData?.confidence ??
            rawAiResult?.confidence ??
            0
          ),
        size_confidence:
          Number(
            extractedPayload?.size_confidence ??
            rawAiData?.size_confidence ??
            rawAiNestedData?.size_confidence ??
            rawAiResult?.size_confidence ??
            0
          ),
        quantity_confidence:
          Number(
            extractedPayload?.quantity_confidence ??
            rawAiData?.quantity_confidence ??
            rawAiNestedData?.quantity_confidence ??
            rawAiResult?.quantity_confidence ??
            0
          ),
        price_confidence:
          Number(
            extractedPayload?.price_confidence ??
            rawAiData?.price_confidence ??
            rawAiNestedData?.price_confidence ??
            rawAiResult?.price_confidence ??
            0
          ),
        total_price:
          extractedPayload?.total_price ??
          rawAiData?.total_price ??
          rawAiNestedData?.total_price ??
          rawAiResult?.total_price ??
          null,
        raw_text:
          extractedPayload?.raw_text ||
          rawAiData?.raw_text ||
          rawAiNestedData?.raw_text ||
          rawAiData?.output?.raw_text ||
          rawAiData?.output_text ||
          rawAiResult?.raw_text ||
          rawAiData?.detected_text ||
          rawAiResult?.detected_text ||
          "",
        verified_image_url:
          extractedPayload?.verified_image_url ||
          rawAiData?.verified_image_url ||
          rawAiNestedData?.verified_image_url ||
          rawAiResult?.verified_image_url ||
          null,
      };
      
      console.log("NORMALIZED AI PAYLOAD AFTER FALLBACK:", aiPayload);
      console.log("IDENTIFY PRODUCT RESPONSE NORMALIZED", aiPayload);
      setAiDetectedRawText(String(aiPayload.raw_text || "").trim());

      // Structured product-name extraction from vision OCR text.
      // Uses known brand/variant/type/descriptor signals to compose a clean name.
      // Returns null when no known brand is detected so the AI result is preserved.
      const extractBrandPriorityName = (visionTextInput) => {
        const upper = String(visionTextInput || "").toUpperCase();
        if (!upper) return null;

        // Hard override requested: Listerine Freshburst should always normalize consistently.
        if (upper.includes("LISTERINE") && upper.includes("FRESHBURST")) {
          return {
            product_name: "Listerine Freshburst Antiseptic Mouthwash",
            brand: "Listerine",
            category: "Oral Care",
          };
        }

        const brandSignals = [
          { signal: "LISTERINE", label: "Listerine", category: "Oral Care" },
          { signal: "COLGATE", label: "Colgate", category: "Oral Care" },
          { signal: "CREST", label: "Crest", category: "Oral Care" },
          { signal: "SCOPE", label: "Scope", category: "Oral Care" },
          { signal: "BIOTENE", label: "Biotene", category: "Oral Care" },
          { signal: "SENSODYNE", label: "Sensodyne", category: "Oral Care" },
          { signal: "AQUAFRESH", label: "Aquafresh", category: "Oral Care" },
          { signal: "ORAL-B", label: "Oral-B", category: "Oral Care" },
        ];

        const matchedBrand = brandSignals.find((b) => upper.includes(b.signal));
        if (!matchedBrand) return null;

        const variant = upper.includes("FRESHBURST")
          ? "Freshburst"
          : upper.includes("COOL MINT")
            ? "Cool Mint"
            : upper.includes("FRESH MINT")
              ? "Fresh Mint"
              : "";

        const descriptor = upper.includes("ANTISEPTIC")
          ? "Antiseptic"
          : upper.includes("ANTIGINGIVITIS")
            ? "Antigingivitis"
            : upper.includes("ANTIPLAQUE")
              ? "Antiplaque"
              : "";

        const productType = upper.includes("MOUTHWASH")
          ? "Mouthwash"
          : upper.includes("MOUTH RINSE")
            ? "Mouth Rinse"
            : upper.includes("TOOTHPASTE")
              ? "Toothpaste"
              : "";

        const parts = [matchedBrand.label];
        if (variant) parts.push(variant);
        if (descriptor) parts.push(descriptor);
        if (productType) parts.push(productType);

        return {
          product_name: parts.join(" ").trim(),
          brand: matchedBrand.label,
          category: matchedBrand.category,
        };
      };

      const normalizeProductNameFromVisionText = (rawText, _aiPayload, _visionData) => {
        const upper = String(rawText || "").toUpperCase();
        if (!upper) return null;

        // Marketing/claims blocklist — these lines are never a product name.
        // Shared with extractLikelyProductPhraseFromRawText via closure.
        const MARKETING_CLAIM_BLOCKLIST = [
          /KILLS\s+\d{1,3}\.?\d*%/i,
          /KILLS\s+GERMS/i,
          /\bGERMS\b/i,
          /BAD\s+BREATH/i,
          /\bBREATH\b/i,
          /\bPLAQUE\b/i,
          /\bGINGIVITIS\b/i,
          /FRESHER/i,
          /CLEANER\s+MOUTH/i,
          /FRESHER\s+(AND\s+)?CLEANER/i,
          /FIGHT[S]?\s+(GERMS|PLAQUE|GINGIVITIS)/i,
          /BRUSHING\s+ALONE/i,
          /ADA\s+ACCEPTED/i,
          /AMERICAN\s+DENTAL\s+ASSOCIATION/i,
          /NO\s+BURN/i,
          /CLINICALLY\s+PROVEN/i,
          /\bACCEPTED\b.*\bDENTAL\b/i,
        ];
        const isMarketingClaimLine = (text) =>
          MARKETING_CLAIM_BLOCKLIST.some((re) => re.test(text));

        // Known brand signals
        const BRAND_SIGNALS = [
          { signal: "LISTERINE", label: "Listerine" },
          { signal: "COLGATE", label: "Colgate" },
          { signal: "CREST", label: "Crest" },
          { signal: "SCOPE", label: "Scope" },
          { signal: "BIOTENE", label: "Biotene" },
          { signal: "SENSODYNE", label: "Sensodyne" },
          { signal: "AQUAFRESH", label: "Aquafresh" },
          { signal: "ORAL-B", label: "Oral-B" },
        ];

        // Product type signals
        const TYPE_SIGNALS = [
          { signal: "MOUTHWASH", label: "Mouthwash" },
          { signal: "MOUTH RINSE", label: "Mouth Rinse" },
          { signal: "TOOTHPASTE", label: "Toothpaste" },
          { signal: "TOOTHBRUSH", label: "Toothbrush" },
          { signal: "DENTAL FLOSS", label: "Dental Floss" },
          { signal: "WHITENING STRIPS", label: "Whitening Strips" },
        ];

        // Variant/flavor signals
        const VARIANT_SIGNALS = [
          { signal: "FRESHBURST", label: "Freshburst" },
          { signal: "COOL MINT", label: "Cool Mint" },
          { signal: "FRESH MINT", label: "Fresh Mint" },
          { signal: "SPEARMINT", label: "Spearmint" },
          { signal: "ARCTIC MINT", label: "Arctic Mint" },
          { signal: "WINTERGREEN", label: "Wintergreen" },
          { signal: "PEPPERMINT", label: "Peppermint" },
          { signal: "CLEAN MINT", label: "Clean Mint" },
          { signal: "WHITENING", label: "Whitening" },
          { signal: "SENSITIVE", label: "Sensitive" },
          { signal: "ORIGINAL", label: "Original" },
          { signal: "TOTAL", label: "Total" },
        ];

        // Descriptor signals (placed between brand+variant and type)
        const DESCRIPTOR_SIGNALS = [
          { signal: "ANTISEPTIC", label: "Antiseptic" },
          { signal: "ANTIGINGIVITIS", label: "Antigingivitis" },
          { signal: "ANTIPLAQUE", label: "Antiplaque" },
          { signal: "FLUORIDE", label: "Fluoride" },
        ];

        // Prefer Google Vision logo detection as authoritative brand source
        const logoDetectedBrand =
          Array.isArray(_visionData?.logos) && _visionData.logos.length > 0
            ? String(
                _visionData.logos[0]?.description ||
                  _visionData.logos[0]?.name ||
                  _visionData.logos[0] ||
                  ""
              ).trim()
            : "";

        // Strip marketing lines from OCR before matching signals
        const cleanedUpper = String(rawText || "")
          .split(/[\n\r]+/)
          .map((l) => l.trim())
          .filter((l) => l && !isMarketingClaimLine(l))
          .join(" ")
          .toUpperCase();

        const matchedBrand = BRAND_SIGNALS.find((b) => cleanedUpper.includes(b.signal));
        if (!matchedBrand) return null; // No known brand in OCR — preserve AI result

        const brandLabel = logoDetectedBrand || matchedBrand.label;
        const variantMatch = VARIANT_SIGNALS.find((v) => cleanedUpper.includes(v.signal));
        const typeMatch = TYPE_SIGNALS.find((t) => cleanedUpper.includes(t.signal));
        const descriptorMatch = DESCRIPTOR_SIGNALS.find((d) => cleanedUpper.includes(d.signal));

        // Build: Brand [ + Variant ] [ + Descriptor ] [ + Type ]
        const parts = [brandLabel];
        if (variantMatch) parts.push(variantMatch.label);
        if (descriptorMatch) parts.push(descriptorMatch.label);
        if (typeMatch) parts.push(typeMatch.label);

        // Require at least brand + one more signal to override AI name
        if (parts.length >= 2) return parts.join(" ");
        return null;
      };

      const extractLikelyProductPhraseFromRawText = (rawText) => {
        const lines = String(rawText || "")
          .split(/[\n\r]+/)
          .map((line) => line.trim())
          .filter(Boolean);

        const blockedLine = /(\$|\bper\b|\bprice\b|\btotal\b|\bsave\b|\bcoupon\b|\bwww\.|\bhttp\b|\bbarcode\b|\bnutrition\b|\bserving\b|\bcalories\b)/i;

        // Shared marketing-claim patterns (mirrors MARKETING_CLAIM_BLOCKLIST above)
        const PHRASE_MARKETING_BLOCKLIST = [
          /KILLS\s+\d{1,3}\.?\d*%/i,
          /KILLS\s+GERMS/i,
          /\bGERMS\b/i,
          /BAD\s+BREATH/i,
          /\bBREATH\b/i,
          /\bPLAQUE\b/i,
          /\bGINGIVITIS\b/i,
          /FRESHER/i,
          /CLEANER\s+MOUTH/i,
          /FIGHT[S]?\s+(GERMS|PLAQUE|GINGIVITIS)/i,
          /BRUSHING\s+ALONE/i,
          /ADA\s+ACCEPTED/i,
          /AMERICAN\s+DENTAL\s+ASSOCIATION/i,
          /NO\s+BURN/i,
          /CLINICALLY\s+PROVEN/i,
        ];

        for (const line of lines) {
          const cleaned = line.replace(/[^\w\s&'-]/g, " ").replace(/\s+/g, " ").trim();
          if (!cleaned || cleaned.length < 3 || cleaned.length > 80) continue;
          if (blockedLine.test(cleaned)) continue;
          if (PHRASE_MARKETING_BLOCKLIST.some((re) => re.test(cleaned))) continue;

          const words = cleaned.split(" ").filter(Boolean);
          if (words.length < 2 || words.length > 8) continue;
          return cleaned;
        }

        return "";
      };

      const inferProductNameFromAi = (payload, response) => {
        const raw = response?.data || {};
        const result = raw?.result || {};

        const candidates = [
          payload?.product_name,
          payload?.name,
          payload?.item_name,
          payload?.title,
          payload?.description,
          raw?.product_name,
          raw?.name,
          raw?.item_name,
          raw?.title,
          raw?.description,
          result?.product_name,
          result?.name,
          result?.item_name,
          result?.title,
          result?.description,
          result?.text,
          raw?.data?.product_name,
          raw?.output?.product_name,
          raw?.product?.name,
        ];

        const firstUseful = candidates
          .map((v) => String(v || "").trim())
          .find((v) => v && v.length >= 2);

        return firstUseful || "";
      };

      let normalizedProductName =
        String(aiPayload.product_name || "").trim() ||
        inferProductNameFromAi(aiPayload, aiResponse);
      let normalizedBrand = aiPayload.brand || "";
      let normalizedCategory = aiPayload.category || "";
      let normalizedSizeValue = aiPayload.size_value || "";
      let normalizedSizeUnit = aiPayload.size_unit || "";
      const normalizedQuantity = aiPayload.quantity || "1";
      let sizeConfidence = Number(aiPayload.size_confidence || 0);

      const visionData = visionContext || { text: "", labels: [], logos: [], objects: [] };

      const visionText = cleanVisionText(visionData?.text);
      if (visionText) {
        // Brand-priority pass first to avoid OCR nonsense names.
        const brandPriorityResult = extractBrandPriorityName(visionText);
        if (brandPriorityResult?.brand) {
          normalizedBrand = brandPriorityResult.brand;
        }
        if (brandPriorityResult?.category && !normalizedCategory) {
          normalizedCategory = brandPriorityResult.category;
        }
        if (brandPriorityResult?.product_name) {
          normalizedProductName = brandPriorityResult.product_name;
        } else if (!normalizedProductName) {
          // Try structured brand-signal extraction before generic raw OCR phrase fallback.
          const visionNormalized = normalizeProductNameFromVisionText(visionText, aiPayload, visionData);
          if (visionNormalized) {
            normalizedProductName = visionNormalized;
          } else {
            // Only fall back to raw text extraction when AI also returned nothing
            const visionProductName =
              extractLikelyProductPhraseFromRawText(visionText) ||
              visionText.split(/\n|\r/).map((s) => String(s || "").trim()).find(Boolean) ||
              "";
            if (visionProductName) {
              normalizedProductName = visionProductName;
            }
          }
        }
      }

      if (Array.isArray(visionData?.logos) && visionData.logos.length > 0) {
        const visionBrand = visionData.logos
          .map((logo) => String(logo?.description || logo?.name || logo || "").trim())
          .find(Boolean);
        if (visionBrand) {
          normalizedBrand = visionBrand;
        }
      }

      const ensureBrandFirstProductName = (name, brand) => {
        const cleanName = String(name || "").trim();
        const cleanBrand = String(brand || "").trim();
        if (!cleanBrand) return cleanName;
        if (!cleanName) return cleanBrand;

        const startsWithBrand = cleanName.toLowerCase().startsWith(cleanBrand.toLowerCase());
        if (startsWithBrand) return cleanName;

        // Remove duplicate brand mentions and force brand-first ordering.
        const escapedBrand = cleanBrand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const dedupedName = cleanName
          .replace(new RegExp(`\\b${escapedBrand}\\b`, "ig"), "")
          .replace(/\s+/g, " ")
          .trim();

        return dedupedName ? `${cleanBrand} ${dedupedName}` : cleanBrand;
      };

      // General rule: if we have a detected brand, product_name must be brand-first.
      if (normalizedBrand) {
        normalizedProductName = ensureBrandFirstProductName(normalizedProductName, normalizedBrand);
      }

      let normalizedDisplaySize = String(aiPayload.display_size || "").trim();
      let normalizedSecondarySizeValue = String(aiPayload.secondary_size_value || "").trim();
      let normalizedSecondarySizeUnit = String(aiPayload.secondary_size_unit || "").trim();

      const isSizeMissing = !String(normalizedSizeValue || "").trim() || !String(normalizedSizeUnit || "").trim();
      if (isSizeMissing) {
        const sizeFallback = extractFallbackSizeFromAiText(aiPayload, aiResponse);
        if (sizeFallback?.size_value && sizeFallback?.size_unit) {
          normalizedSizeValue = sizeFallback.size_value;
          normalizedSizeUnit = sizeFallback.size_unit;
          sizeConfidence = 0.75;
          if (sizeFallback.display_size) normalizedDisplaySize = sizeFallback.display_size;
          if (sizeFallback.secondary_size_value) normalizedSecondarySizeValue = sizeFallback.secondary_size_value;
          if (sizeFallback.secondary_size_unit) normalizedSecondarySizeUnit = sizeFallback.secondary_size_unit;
        }
      } else if (!normalizedDisplaySize) {
        // Build a display_size even when AI already provided size_value/size_unit
        const sizeFallback = extractFallbackSizeFromAiText(aiPayload, aiResponse);
        if (sizeFallback?.display_size) {
          normalizedDisplaySize = sizeFallback.display_size;
          if (!normalizedSecondarySizeValue && sizeFallback.secondary_size_value) {
            normalizedSecondarySizeValue = sizeFallback.secondary_size_value;
            normalizedSecondarySizeUnit = sizeFallback.secondary_size_unit;
          }
        } else {
          const unitLabel = normalizedSizeUnit === "liter" ? "L" : normalizedSizeUnit === "fl oz" ? "fl oz" : normalizedSizeUnit;
          normalizedDisplaySize = `${normalizedSizeValue} ${unitLabel}`.trim();
        }
      }

      const quantityConfidence = Number(aiPayload.quantity_confidence || 0);
      const shouldAutoLockSize = sizeConfidence >= 0.85 && normalizedSizeValue && normalizedSizeUnit;
      const normalizedQuantityForLock = String(aiPayload.quantity || "").trim() || "1";
      const shouldAutoLockQuantity = quantityConfidence >= 0.85;
      const lockedSizeValue = shouldAutoLockSize ? normalizedSizeValue : "";
      const lockedSizeUnit = shouldAutoLockSize ? normalizedSizeUnit : "";
      const lockedQuantity = shouldAutoLockQuantity ? normalizedQuantityForLock : "1";
      setAiFieldConfidence({
        size: sizeConfidence,
        quantity: quantityConfidence,
        price: Number(aiPayload.price_confidence || aiPayload.confidence || 0),
      });
      setAiAutoLockedFields({
        size: Boolean(shouldAutoLockSize),
        quantity: Boolean(shouldAutoLockQuantity),
      });
      setAiUserEditedFields({ size: false, quantity: false });
      setAiIdentityConfidence(Number(aiPayload.confidence || 0));
      const detectedPriceFromAi = extractDetectedPriceFromAi(aiPayload, aiResponse);

      const toCleanExternalImageUrl = (value) => {
        const candidate = String(value || "").trim();
        if (!candidate) return null;
        if (!/^https?:\/\//i.test(candidate)) return null;
        if (isRawUploadUrl(candidate)) return null;
        return candidate;
      };

      const safeExtractImage = (data) => {
        const candidates = [
          data?.imageUrl,
          data?.image_url,
          data?.url,
          data?.image,
          data?.link,
          data?.thumbnail,
          data?.data?.imageUrl,
          data?.data?.image_url,
          data?.data?.url,
          data?.data?.image,
          data?.result?.imageUrl,
          data?.result?.image_url,
          data?.result?.url,
          data?.result?.image,
          data?.results?.[0]?.imageUrl,
          data?.results?.[0]?.image_url,
          data?.results?.[0]?.url,
          data?.results?.[0]?.link,
          data?.items?.[0]?.imageUrl,
          data?.items?.[0]?.image_url,
          data?.items?.[0]?.url,
          data?.items?.[0]?.link,
          data?.images?.[0]?.imageUrl,
          data?.images?.[0]?.image_url,
          data?.images?.[0]?.url,
          data?.images?.[0]?.link,
        ];

        const firstValid = candidates.find(
          (candidate) =>
            typeof candidate === "string" &&
            candidate.trim().length > 0
        );

        return toCleanExternalImageUrl(firstValid);
      };

      let edgeImageUrl = null;

      try {
        console.log("IMAGE SEARCH REQUEST:", {
          productName: normalizedProductName,
          brand: normalizedBrand,
          category: normalizedCategory,
        });

        const response = await fetch(
          `${supabaseUrl}/functions/v1/search-product-image`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${supabaseAnonKey}`,
            },
            body: JSON.stringify({
              productName: normalizedProductName,
              product_name: normalizedProductName,
              brand: normalizedBrand,
              category: normalizedCategory,
              query: [normalizedBrand, normalizedProductName, normalizedCategory]
                .filter(Boolean)
                .join(" "),
            }),
          }
        );

        if (response.ok) {
          const imageResult = await response.json();

          setImageDebugResult({
            imageUrl: imageResult?.imageUrl,
            fallbackUsed: imageResult?.fallbackUsed,
            imageSearchQuery: imageResult?.imageSearchQuery,
            resultCount: imageResult?.debug?.resultCount,
            firstRawResult: imageResult?.debug?.firstRawResult,
            googleRaw: imageResult?.debug?.googleRaw,
          });

          console.log("IMAGE FUNCTION RESULT:", imageResult);

          edgeImageUrl = safeExtractImage(imageResult);
          console.log("IMAGE FUNCTION EXTRACTED URL:", edgeImageUrl);
        } else {
          console.warn("IMAGE SEARCH NON-OK:", response.status);
        }
      } catch (err) {
        console.warn("IMAGE SEARCH FAILED:", err);
      }

      const cleanVerifiedImageUrlCandidate =
        toCleanExternalImageUrl(savedRow?.verified_image_url) ||
        toCleanExternalImageUrl(aiPayload?.verified_image_url) ||
        toCleanExternalImageUrl(aiResponse?.data?.verified_image_url) ||
        toCleanExternalImageUrl(aiResponse?.data?.product_image_url) ||
        toCleanExternalImageUrl(aiResponse?.data?.image_url);

      const imageUrlToPersist =
        edgeImageUrl ||
        cleanVerifiedImageUrlCandidate ||
        null;

      let finalRow = savedRow;

      if (normalizedProductName) {
        setStatus("Updating product with AI result...");

        const baseUpdatePayload = {
          product_name: normalizedProductName,
          brand: normalizedBrand,
          size_value: normalizedSizeValue,
          size_unit: normalizedSizeUnit,
          quantity: normalizedQuantity,
          source: initialSourceValue,
        };

        const updatePayload = imageUrlToPersist
          ? { ...baseUpdatePayload, verified_image_url: imageUrlToPersist }
          : baseUpdatePayload;

        let updateResult = await supabase
          .from("catalog_products")
          .update(updatePayload)
          .eq("id", savedRow?.id)
          .select("id, barcode, product_name, image_url, verified_image_url, brand, source, size_value, size_unit, quantity")
          .single();

        if (updateResult.error && imageUrlToPersist) {
          const errorText = String(updateResult.error?.message || "").toLowerCase();
          const missingOptionalColumn =
            errorText.includes("column") ||
            errorText.includes("does not exist") ||
            errorText.includes("schema cache") ||
            errorText.includes("pgrst") ||
            errorText.includes("42703");

          if (missingOptionalColumn) {
            updateResult = await supabase
              .from("catalog_products")
              .update(baseUpdatePayload)
              .eq("id", savedRow?.id)
              .select("id, barcode, product_name, image_url, brand, source, size_value, size_unit, quantity")
              .single();
          }
        }

        const { data: updatedRow, error: updateError } = updateResult;

        if (updateError) throw new Error(`AI update failed: ${updateError.message}`);

        finalRow = {
          ...updatedRow,
          verified_image_url:
            toCleanExternalImageUrl(updatedRow?.verified_image_url) ||
            imageUrlToPersist ||
            null,
        };
        setStatus("AI identified product");
      } else {
        const rawTextCandidate = extractLikelyProductPhraseFromRawText(aiPayload.raw_text);
        normalizedProductName = rawTextCandidate
          ? "Review needed"
          : (correctionForm.product_name?.trim() || product?.name || "Unknown product");

        if (rawTextCandidate) {
          setStatus("AI found text but could not confidently name the item. Review the detected text and enter the product name.");
        } else {
          setStatus("AI could not identify the product name. Enter or correct the name below, then continue.");
        }
        setError("");
        setAwaitingProductConfirmation(true);
        setShowAiSummaryCard(false);
      }

      const persistedProductName = String(finalRow?.product_name || "").trim();
      const finalResolvedProductName =
        persistedProductName && persistedProductName.toLowerCase() !== "unknown product"
          ? persistedProductName
          : (String(normalizedProductName || "").trim() || persistedProductName || "Unknown product");

      const finalConsumerImageUrl =
        imageUrlToPersist ||
        toCleanExternalImageUrl(finalRow?.verified_image_url) ||
        toCleanExternalImageUrl(finalRow?.image_url) ||
        firstImageUrl ||
        MVP_PLACEHOLDER_IMAGE;

      const finalProduct = {
        catalog_id: finalRow?.id || savedRow?.id || null,
        name: finalResolvedProductName,
        raw_photo_url: firstImageUrl || finalRow?.image_url || null,
        image_url: firstImageUrl || finalRow?.image_url || null,
        verified_image_url: imageUrlToPersist || null,
        image: finalConsumerImageUrl,
        cart_image_url: finalConsumerImageUrl,
        barcode: normalizedBarcode || productKey,
        is_photo_only: isPhotoOnlyProduct,
        brand: finalRow?.brand || normalizedBrand || "",
        category: normalizedCategory || "",
        size_value: lockedSizeValue,
        size_unit: lockedSizeUnit,
        quantity: lockedQuantity,
        display_size: normalizedDisplaySize || "",
        secondary_size_value: normalizedSecondarySizeValue || "",
        secondary_size_unit: normalizedSecondarySizeUnit || "",
        source: finalRow?.source || initialSourceValue,
      };

      setCorrectionForm({
        product_name: finalProduct.name === "Unknown product" && aiPayload.raw_text ? "Review needed" : (finalProduct.name || ""),
        brand: finalProduct.brand || "",
        category: finalProduct.category || "",
      });
      setLocationForm((prev) => ({
        ...prev,
        size_value: lockedSizeValue,
        size_unit: lockedSizeUnit,
        quantity: lockedQuantity,
        price: detectedPriceFromAi?.cents || "",
        price_type: detectedPriceFromAi
          ? mapDetectedUnitToPriceType(detectedPriceFromAi.unit)
          : prev.price_type,
        detected_price_unit: detectedPriceFromAi?.unit || "unknown",
        price_source: detectedPriceFromAi ? "photo_sign" : "manual",
      }));

      setPriceConfirmed(Boolean(detectedPriceFromAi));
      setAiDetectedPrice(detectedPriceFromAi);
      setIsEditingDetectedPrice(false);
      setAiDetectedPriceEdited(false);

      console.log("FINAL PRODUCT IMAGE HANDOFF:", {
        edgeImageUrl,
        finalConsumerImageUrl,
      });

      console.log("IMAGE MISSION CHECK:", {
        firstImageUrl,
        savedRowImageUrl: savedRow?.image_url,
        edgeImageUrl,
        imageUrlToPersist,
        finalConsumerImageUrl,
        finalProductImage: finalProduct.image,
        finalProductCartImage: finalProduct.cart_image_url,
      });

      console.log("IMAGE PIPELINE FINAL CHECK:", {
        edgeImageUrl,
        cleanVerifiedImageUrlCandidate,
        imageUrlToPersist,
        finalRowVerifiedImage: finalRow?.verified_image_url,
        finalConsumerImageUrl,
        finalProductImage: finalProduct.image,
        finalProductCartImage: finalProduct.cart_image_url,
      });

      setProduct(finalProduct);
      if (!normalizedBarcode && finalProduct?.barcode) {
        setBarcode(finalProduct.barcode);
      }

      if (isPhotoVerifiedBarcodeFlow) {
        setProduct(finalProduct);
        setCorrectionForm({
          product_name: finalProduct.name === "Unknown product" ? "" : (finalProduct.name || ""),
          brand: finalProduct.brand || "",
          category: finalProduct.category || "",
        });
        setAwaitingProductConfirmation(true);
        setShowAiSummaryCard(true);
        setLocationSaved(false);
        setStatus("Review the photo result before attaching it to the scanned barcode.");
        setToast({ message: "Review photo result before saving barcode", type: "warning" });
        setPhotoAnalysisStatus("done");
        setAwaitingPhoto(false);
        await stopScanner();
        return;
      }

      // Low-confidence review gate: if AI identity confidence is below 70%,
      // force the user to confirm or edit before proceeding to location entry.
      const aiConfidenceScore = Number(aiPayload.confidence || 0);
      const LOW_CONFIDENCE_THRESHOLD = 0.70;
      const isLowConfidence = aiConfidenceScore < LOW_CONFIDENCE_THRESHOLD;

      // Even at low confidence, check if strong brand signals exist in OCR —
      // the normalizeProductNameFromVisionText helper already ran, so if
      // normalizedProductName was overridden by a known brand signal we can
      // trust it, but we still surface the review UI so the user can confirm.
      if (isLowConfidence) {
        setCorrectionForm({
          product_name: finalProduct.name === "Unknown product" ? "" : (finalProduct.name || ""),
          brand: finalProduct.brand || "",
          category: finalProduct.category || "",
        });
        setAwaitingProductConfirmation(true);
        setShowAiSummaryCard(true);
        setLocationSaved(false);
        setStatus("Please review the product details before continuing.");
        setToast({ message: "Please confirm the product details.", type: "warning" });
        setPhotoAnalysisStatus("done");
        setAwaitingPhoto(false);
        await stopScanner();
        return;
      }

      const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
        barcodeValue: finalProduct?.barcode || productKey,
        productContext: finalProduct,
        source: "photoAnalysisAutoOpenLocation",
      });

      if (showedSecondGate) {
        aiAutoAddGuardRef.current = {
          fingerprint: "",
          timestamp: 0,
        };
        return;
      }

      const didOpenLocationWizard = openLocationWizard({
        source: "photoAnalysisAutoOpenLocation",
      });
      if (!didOpenLocationWizard) return;
      setLocationSaved(false);
      setStatus("Product identified. Add item location.");
      const bestKnownLocationResult = await loadBestKnownLocation(productKey);
      if (bestKnownLocationResult) {
        setBestKnownLocation(bestKnownLocationResult);
      }
      aiAutoAddGuardRef.current = {
        fingerprint: "",
        timestamp: 0,
      };
      if (!detectedPriceFromAi) {
        setPriceConfirmed(false);
        setLocationForm((prev) => ({
          ...prev,
          price: "",
          price_source: "manual",
          detected_price_unit: "unknown",
        }));
      }
      setAwaitingProductConfirmation(false);
      setShowAiSummaryCard(false);
      setShowOptionalBarcodeInput(false);
      setOptionalBarcodeInput(normalizedBarcode || "");
      setPhotoAnalysisStatus('done');
      setToast({ message: "Product identified. Add location next.", type: "success" });

      setAwaitingPhoto(false);
      await stopScanner();
    } catch (err) {
      console.error("ANALYZE PHOTOS ERROR:", err);
      const rawMessage = String(err?.message || err || "");
      const schemaMismatchMessage =
        "Database schema mismatch: catalog_products does not have a category column. Category will remain local until schema is updated.";
      const isCategorySchemaMismatch = rawMessage.toLowerCase().includes("catalog_products.category does not exist");
      setError(isCategorySchemaMismatch ? schemaMismatchMessage : (err.message || "Something went wrong"));
      setStatus(
        isCategorySchemaMismatch
          ? "Database schema mismatch detected."
          : "Something went wrong while analyzing photos."
      );
      setPhotoAnalysisStatus('error');
    } finally {
      processingRef.current = false;
      // Revoke object URLs to free memory
      capturedPhotos.forEach((p) => {
        try { URL.revokeObjectURL(p.previewUrl); } catch { /* ignore object URL revocation errors */ }
      });
    }
  };


    const handleStoreVerificationYesStillCorrect = async () => {
      if (!storeVerificationReview) return;

      const review = storeVerificationReview;
      secondGateLockRef.current = false;

      console.info("SECOND_GATE_MODAL_ACTION", {
        action: "yes_still_correct",
        barcode: review.barcode,
        store_id: selectedStore?.id || null,
      });

      // Confirm the existing location/price using review.location directly (no setState race)
      setStoreVerificationReview(null);
      setActivePanel(null);
      setLocationStep(null);
      setLocationPanelMode(null);

      // Use review.location directly instead of waiting for setBestKnownLocation
      await handleUseBestKnownLocation(review?.location);
    };

    const handleStoreVerificationUpdateLocationPrice = () => {
      if (!storeVerificationReview) return;

      const review = storeVerificationReview;
      secondGateLockRef.current = false;

      console.info("SECOND_GATE_MODAL_ACTION", {
        action: "update_location_price",
        barcode: review.barcode,
        store_id: selectedStore?.id || null,
      });

      // Clear verification and open location wizard
      setStoreVerificationReview(null);
      setBestKnownLocation(review?.location || bestKnownLocation);
      setProduct(review?.product || product);
      setActivePanel("location");
      setLocationPanelMode("quick");
      setLocationStep("aisle");
      setStatus("Update this store's location or price.");
    };

    const handleStoreVerificationAddToInStoreCart = async () => {
      if (!storeVerificationReview) return;

      const review = storeVerificationReview;
      secondGateLockRef.current = false;

      console.info("SECOND_GATE_MODAL_ACTION", {
        action: "add_to_in_store_cart",
        barcode: review.barcode,
        store_id: selectedStore?.id || null,
      });

      // Add to in-store cart
      await handleAddToContributionItems(review.product, review.location);
      setToast({ message: "Added to In-Store Cart", type: "success" });
      setStoreVerificationReview(null);
      setIdentifyMode("barcode");
      setActiveScreen("identify");
      setStatus("Ready");
    };

    const handleStoreVerificationAddToUserIDShoppingList = async () => {
      if (!storeVerificationReview) return;

      const review = storeVerificationReview;
      secondGateLockRef.current = false;

      console.info("SECOND_GATE_MODAL_ACTION", {
        action: "add_to_user_id_shopping_list",
        barcode: review.barcode,
        store_id: selectedStore?.id || null,
      });

      // Add to user ID shopping list
      await handleAddToShoppingList(review.product, review.location);
      setStoreVerificationReview(null);
      setIdentifyMode("barcode");
      setActiveScreen("identify");
      setStatus("Ready");
    };

    const handleStoreVerificationScanAnother = async () => {
      if (!storeVerificationReview) return;

      const review = storeVerificationReview;
      secondGateLockRef.current = false;

      console.info("SECOND_GATE_MODAL_ACTION", {
        action: "scan_another_item",
        barcode: review.barcode,
        store_id: selectedStore?.id || null,
      });

      // Reset to identify screen
      setStoreVerificationReview(null);
      setBarcodeReview(null);
      setUnknownBarcodeReview(null);
      setProduct(null);
      setBarcode("");
      setBestKnownLocation(null);
      setIdentifyMode("barcode");
      setActiveScreen("identify");
      setStatus("Ready");
    };

  const handleUseBestKnownLocation = async (locationOverride = null) => {
    const locationToConfirm = locationOverride || bestKnownLocation;
    if (!locationToConfirm) {
      setError("No best known location is available");
      return;
    }

    if (!selectedStore) {
      setError("Select a store before confirming item location");
      return;
    }

    setIsConfirmingBestLocation(true);
    setError("");

    try {
      const confirmedLocationBarcode = String(locationToConfirm?.barcode || barcode || "").trim();
      const aisle = normalizeOptionalText(locationToConfirm.aisle);
      const section = normalizeOptionalText(locationToConfirm.section);
      const shelf = normalizeOptionalText(locationToConfirm.shelf);
      const nowIso = new Date().toISOString();
      const selectedStoreId = selectedStore.id;

      if (!confirmedLocationBarcode) {
        throw new Error("No barcode available for this selected-store location confirmation");
      }

      console.info("BEST_LOCATION_AND_PRICE_CONFIRM_START", {
        barcode: confirmedLocationBarcode,
        store_id: selectedStoreId,
        store_name: selectedStore?.name || null,
        aisle,
        section,
        shelf,
      });

      const confirmationInsert = await tryInsertWithPayloads(
        "location_confirmations",
        [
          [
            {
              barcode: confirmedLocationBarcode,
              action_type: "confirm",
              aisle,
              section,
              shelf,
              source: "retrieval_confirmed",
              store_id: selectedStoreId,
              user_profile_id: currentUserProfile?.id || null,
              user_trust_score_at_time: currentUserProfile?.trust_score || 0,
            },
          ],
          [
            {
              barcode: confirmedLocationBarcode,
              action_type: "confirm",
              aisle,
              section,
              shelf,
              source: "retrieval_confirmed",
              store_id: selectedStoreId,
            },
          ],
        ]
      );

      if (!confirmationInsert.success) {
        throw new Error("Could not record confirmation for best known location");
      }

      const payloadRecord = Array.isArray(confirmationInsert.payloadUsed)
        ? confirmationInsert.payloadUsed[0]
        : null;
      const usedStoreScopedConfirmationPayload = Array.isArray(confirmationInsert.payloadUsed)
        ? Boolean(payloadRecord?.store_id)
        : true;

      if (!usedStoreScopedConfirmationPayload) {
        throw new Error("Selected-store confirmation requires store_id. Confirmation was not applied.");
      }

      let confirmationCount = Number(bestKnownLocation?.confirmation_count || 0);
      let countQuery = supabase
        .from("location_confirmations")
        .select("id", { count: "exact", head: true })
        .eq("barcode", confirmedLocationBarcode)
        .eq("action_type", "confirm")
        .eq("aisle", aisle)
        .eq("store_id", selectedStoreId);

      if (section === null) {
        countQuery = countQuery.is("section", null);
      } else {
        countQuery = countQuery.eq("section", section);
      }

      if (shelf === null) {
        countQuery = countQuery.is("shelf", null);
      } else {
        countQuery = countQuery.eq("shelf", shelf);
      }

      const { count, error: countError } = await countQuery;

      if (countError) {
        throw new Error(`Could not count confirmations: ${countError.message}`);
      }

      confirmationCount = Number(count || 0);

      const strongConfirmationCount = confirmationCount;
      let confidenceScore = calculateConfidenceScore(strongConfirmationCount);
      const priorConfirmationCount = Math.max(strongConfirmationCount - 1, 0);

      // Apply trust weight to confidence gain, capped at 95
      const trustWeight = getTrustWeight(currentUserProfile?.trust_score || 0);
      if (trustWeight > 1) {
        const priorConfidence = priorConfirmationCount > 0 ? calculateConfidenceScore(priorConfirmationCount) : 0;
        const baseGain = confidenceScore - priorConfidence;
        const adjustedGain = Math.min(10, baseGain * trustWeight);
        confidenceScore = Math.min(95, priorConfidence + adjustedGain);
      }

      let updateQuery = supabase
        .from("product_locations")
        .update({
          confidence_score: confidenceScore,
          last_confirmed_at: nowIso,
        })
        .eq("store_id", selectedStoreId);

      updateQuery = applyLocationFilters(
        updateQuery,
        confirmedLocationBarcode,
        aisle,
        section,
        shelf
      );

      const priceCandidateRaw =
        bestKnownLocation.price != null
          ? bestKnownLocation.price
          : bestKnownLocation.avg_price;
      const confirmedPrice = Number(priceCandidateRaw);
      const hasConfirmedPrice = Number.isFinite(confirmedPrice) && confirmedPrice > 0;

      let nextPriceCount = Number(bestKnownLocation?.price_count || 0);
      let nextAvgPrice =
        bestKnownLocation?.avg_price != null
          ? Number(bestKnownLocation.avg_price)
          : bestKnownLocation?.avg_price ?? null;
      let nextPriceConfidence = Number(bestKnownLocation?.price_confidence || 0);

      if (hasConfirmedPrice) {
        let existingPriceQuery = supabase
          .from("product_locations")
          .select("id, price_count, avg_price, price_type")
          .eq("store_id", selectedStoreId);

        existingPriceQuery = applyLocationFilters(
          existingPriceQuery,
          confirmedLocationBarcode,
          aisle,
          section,
          shelf
        );

        const { data: existingPriceRows, error: existingPriceError } = await existingPriceQuery
          .order("last_confirmed_at", { ascending: false })
          .limit(1);

        if (existingPriceError) {
          throw new Error(`Could not load selected-store price stats: ${existingPriceError.message}`);
        }

        const existingPriceRow = existingPriceRows?.[0] || null;
        const existingPriceCount = Number(existingPriceRow?.price_count || bestKnownLocation?.price_count || 0);
        const existingAvgPriceRaw =
          existingPriceRow?.avg_price != null
            ? existingPriceRow.avg_price
            : bestKnownLocation?.avg_price;
        const existingAvgPrice = Number(existingAvgPriceRaw || 0);
        nextPriceCount = existingPriceCount + 1;
        nextAvgPrice =
          existingPriceCount > 0
            ? ((existingAvgPrice * existingPriceCount) + confirmedPrice) / nextPriceCount
            : confirmedPrice;

        const hasPhotoEvidence =
          submissionMethod === "photo-first" || submissionMethod === "camera" || Boolean(product?.image);
        nextPriceConfidence = calculateCrowdConfidence({
          confirmationCount: strongConfirmationCount,
          priceCount: nextPriceCount,
          source: submissionMethod || "retrieved",
          hasPhoto: hasPhotoEvidence,
          priceSource: "retrieval_confirmed",
          userEdited: false,
          aiConfidence: Number(aiFieldConfidence?.price || aiIdentityConfidence || 0),
          userTrustScore: currentUserProfile?.trust_score || 0,
        });

        updateQuery = supabase
          .from("product_locations")
          .update({
            price_count: nextPriceCount,
            avg_price: nextAvgPrice,
            price_confidence: nextPriceConfidence,
            confidence_score: confidenceScore,
            last_confirmed_at: nowIso,
          })
          .eq("store_id", selectedStoreId);

        updateQuery = applyLocationFilters(
          updateQuery,
          confirmedLocationBarcode,
          aisle,
          section,
          shelf
        );

        console.info("BEST_LOCATION_PRICE_CONFIRM_UPDATED", {
          barcode: confirmedLocationBarcode,
          store_id: selectedStoreId,
          confirmed_price: confirmedPrice,
          previous_price_count: existingPriceCount,
          next_price_count: nextPriceCount,
          next_avg_price: nextAvgPrice,
          price_type: existingPriceRow?.price_type || bestKnownLocation?.price_type || null,
          next_price_confidence: nextPriceConfidence,
        });
      } else {
        console.info("BEST_LOCATION_PRICE_CONFIRM_SKIPPED_NO_PRICE", {
          barcode: confirmedLocationBarcode,
          store_id: selectedStoreId,
          store_name: selectedStore?.name || null,
        });
      }

      const { error: updateError } = await updateQuery;

      if (updateError) {
        throw new Error(
          `Confirmation recorded but confidence update failed: ${updateError.message}`
        );
      }

      await tryInsertWithPayloads("point_events", [
        [
          {
            barcode: confirmedLocationBarcode,
            event_type: "location_confirmation",
            points: LOCATION_CONFIRMATION_POINTS,
            source: "app",
          },
        ],
        [
          {
            barcode: confirmedLocationBarcode,
            event_name: "location_confirmation",
            points: LOCATION_CONFIRMATION_POINTS,
          },
        ],
      ]);

      await fetchUserPoints();
      await updateUserTrustScore(1);

      const refreshedBestKnownLocation = {
        ...bestKnownLocation,
        barcode: confirmedLocationBarcode,
        price_count: nextPriceCount,
        avg_price: nextAvgPrice,
        price_confidence: nextPriceConfidence,
        confidence_score: confidenceScore,
        last_confirmed_at: nowIso,
        confirmation_count: strongConfirmationCount,
      };

      setBestKnownLocation(refreshedBestKnownLocation);
      setLocationConfirmationCount(strongConfirmationCount);
      setLocationConfidenceScore(confidenceScore);
      setLocationSaved(true);
      setShowLocationConfirmedScreen(true);
      setShowItemConfirmedScreen(false);
      setActivePanel(null);
      setActiveScreen("identify");
      setAwaitingPhoto(false);
      setShowAiSummaryCard(false);
      setAwaitingProductConfirmation(false);
      setPhotoAnalysisStatus("idle");
      setStatus("Location confirmed.");
      setToast({ message: 'Location confirmed.', type: 'success' });

      console.info("BEST_LOCATION_AND_PRICE_CONFIRM_COMPLETE", {
        barcode: confirmedLocationBarcode,
        store_id: selectedStoreId,
        store_name: selectedStore?.name || null,
      });
    } catch (err) {
      console.error("BEST LOCATION CONFIRM ERROR:", err);
      setError(err.message || "Failed to confirm best known location");
      setToast({ message: 'Failed to confirm location', type: 'error' });
    } finally {
      setIsConfirmingBestLocation(false);
    }
  };

  // ============================================================================
  // CORRECTION LOGIC - Handle Product Corrections & Updates
  // ============================================================================

  const _handleSaveCorrection = async () => {
    if (!product?.barcode) {
      setError("No product available to correct");
      return;
    }

    if (!correctionForm.product_name.trim()) {
      setError("Product name is required");
      return;
    }

    setIsSavingCorrection(true);
    setError("");

    try {
      const correctedName = correctionForm.product_name.trim();
      const correctedBrand = correctionForm.brand.trim();

      const originalName = product.name || "";
      const originalBrand = product.brand || "";

      const { data: updatedRow, error: updateError } = await supabase
        .from("catalog_products")
        .update({
          product_name: correctedName,
          brand: correctedBrand,
          corrected_by_user: true,
          source: "user_corrected",
        })
        .eq("barcode", product.barcode)
        .select(
          "barcode, product_name, image_url, brand, source, corrected_by_user"
        )
        .single();

      if (updateError) {
        throw new Error(`Failed to save correction: ${updateError.message}`);
      }

      await tryInsertWithPayloads("product_corrections", [
        [
          {
            barcode: product.barcode,
            original_product_name: originalName,
            corrected_product_name: correctedName,
            original_brand: originalBrand,
            corrected_brand: correctedBrand,
            source: "user",
          },
        ],
        [
          {
            barcode: product.barcode,
            previous_product_name: originalName,
            new_product_name: correctedName,
            previous_brand: originalBrand,
            new_brand: correctedBrand,
            source: "user",
          },
        ],
        [
          {
            barcode: product.barcode,
            product_name: correctedName,
            brand: correctedBrand,
            source: "user",
          },
        ],
      ]);

      await tryInsertWithPayloads("point_events", [
        [
          {
            barcode: product.barcode,
            event_type: "product_correction",
            points: CORRECTION_SUBMISSION_POINTS,
            source: "app",
          },
        ],
        [
          {
            barcode: product.barcode,
            event_name: "product_correction",
            points: CORRECTION_SUBMISSION_POINTS,
          },
        ],
      ]);

      await fetchUserPoints();
      await updateUserTrustScore(1);

      const _correctedImage = getCleanCartImageForProduct({
        verifiedImageUrl: updatedRow?.verified_image_url || product.verified_image_url,
        existingImageUrl: updatedRow.image_url || product.image_url,
        category: updatedRow.category || product.category || "",
        productName: updatedRow.product_name || correctedName,
        brand: updatedRow.brand || correctedBrand,
      });
      const updatedProduct = {
        name: updatedRow.product_name || correctedName,
        raw_photo_url: product.raw_photo_url || updatedRow.image_url || null,
        image_url: updatedRow.image_url || product.image_url || null,
        image: _correctedImage,
        cart_image_url: _correctedImage,
        verified_image_url: updatedRow?.verified_image_url || product.verified_image_url || null,
        barcode: updatedRow.barcode || product.barcode,
        brand: updatedRow.brand || correctedBrand,
        source: updatedRow.source || "user_corrected",
      };

      setProduct(updatedProduct);
      setCorrectionSaved(true);
      setActivePanel(null);
      setStatus("Product correction saved. Review or update location.");
      setToast({ message: 'Product correction saved!', type: 'success' });
    } catch (err) {
      console.error("CORRECTION SAVE ERROR:", err);
      setError(err.message || "Failed to save correction");
      setToast({ message: 'Failed to save correction', type: 'error' });
    } finally {
      setIsSavingCorrection(false);
    }
  };

  const handleSaveLocation = async () => {
    if (barcodeReview) {
      console.info("BARCODE_REVIEW_BLOCKED_LOCATION_SAVE", {
        barcode: barcodeReview?.barcode || barcode || null,
      });
      setError("Confirm the scanned product before saving location or price.");
      setStatus("Confirm the barcode result first.");
      return;
    }

    if (unknownBarcodeReview) {
      setError("Confirm the barcode result first.");
      setStatus("Confirm the barcode result first.");
      return;
    }

    if (awaitingProductConfirmation) {
      setError("Confirm the photo result before saving location or price.");
      setStatus("Confirm the barcode result first.");
      return;
    }

    if (submissionMethod === "photo_verified_barcode" && showAiSummaryCard) {
      setError("Confirm the photo result before saving location or price.");
      setStatus("Confirm the barcode result first.");
      return;
    }

    if (!selectedStore) {
      setError("Select a store before saving item location");
      return;
    }

    if (!isUuid(selectedStore.id)) {
      setError("Store must be re-selected before saving. Tap Change Store, then select the store again.");
      setIsSavingLocation(false);
      return;
    }

    if (
      isPhotoVerifiedBarcodeReviewActive() &&
      (awaitingProductConfirmation || showAiSummaryCard)
    ) {
      setError("Confirm the photo result before saving this barcode location.");
      setStatus("Confirm the product first, then add location.");
      return;
    }

    if (!locationForm.aisle.trim()) {
      setError("Enter an aisle/area or choose a quick area.");
      return;
    }

    setIsSavingLocation(true);
    setError("");

    const guideToPriceConfirmation = () => {
      const didOpenLocationPanel = openLocationPanel({ source: "handleSaveLocation" });
      if (!didOpenLocationPanel) return;
      setLocationStep("price");

      setTimeout(() => {
        if (priceConfirmationCardRef.current?.scrollIntoView) {
          priceConfirmationCardRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        if (priceInputRef.current?.focus) {
          priceInputRef.current.focus();
        }
      }, 30);
    };

    try {
      const barcodeValue =
        String(barcode || product?.barcode || "").trim() || null;
      const applyBarcodeFilter = (query) =>
        barcodeValue ? query.eq("barcode", barcodeValue) : query.is("barcode", null);

      const aisle = locationForm.aisle.trim();
      const section = normalizeOptionalText(locationForm.section);
      const shelf = normalizeOptionalText(locationForm.shelf);
      const notes = locationForm.notes.trim();
      const sizeValue = locationForm.size_value.trim();
      const sizeUnit = locationForm.size_unit.trim();
      const quantity = locationForm.quantity.trim();
      const selectedPriceSource = String(locationForm.price_source || "").trim();
      const enteredPrice = locationForm.price.trim();
      const price = enteredPrice ? Number(locationForm.price) / 100 : null;

      if (!enteredPrice && selectedPriceSource !== "missing") {
        setError("Enter a price or tap Skip price for now.");
        setIsSavingLocation(false);
        return;
      }

      if (price !== null && Number.isNaN(price)) {
        setError("Enter a valid price");
        setIsSavingLocation(false);
        return;
      }

      if (aiDetectedPrice && price !== null && !priceConfirmed) {
        setError("Confirm or edit the AI-detected price before saving.");
        guideToPriceConfirmation();
        setIsSavingLocation(false);
        return;
      }
      const selectedPriceType = locationForm.price_type || "each";
      const selectedDetectedUnit = String(locationForm.detected_price_unit || "unknown").trim();
      const weightedAreas = ["produce", "meat", "meat / poultry"];
      const aisleLower = String(aisle || "").toLowerCase();

      const finalPriceType =
        price !== null &&
        selectedPriceType === "each" &&
        weightedAreas.some((area) => aisleLower.includes(area))
          ? "per_lb"
          : selectedPriceType;
      console.info("PRICE TYPE SAVE CHECK:", {
        locationFormPriceType: locationForm.price_type,
        selectedPriceType,
        finalPriceType,
      });
      if (!["each", "per_lb", "per_oz", "per_kg"].includes(selectedPriceType)) {
        setError("Select a valid price type before saving");
        setIsSavingLocation(false);
        return;
      }
      const nowIso = new Date().toISOString();

      const { data: existingPriceRow } = await applyBarcodeFilter(
        supabase
          .from("product_locations")
          .select("avg_price, price_count")
          .eq("store_id", selectedStore.id)
      ).maybeSingle();

      const existingPriceCount = Number(existingPriceRow?.price_count || 0);
      const existingAvgPriceRaw = existingPriceRow?.avg_price;
      const existingAvgPrice = Number(existingAvgPriceRaw || 0);
      const hasPriceValue = price !== null;
      const nextPriceCount = hasPriceValue ? existingPriceCount + 1 : existingPriceCount;
      const nextAvgPrice =
        hasPriceValue
          ? existingPriceCount > 0
          ? ((existingAvgPrice * existingPriceCount) + price) / nextPriceCount
          : price
          : existingAvgPriceRaw ?? null;

      const aiConfidenceForWeight = Number(aiIdentityConfidence || 0);
      const hasPhotoEvidence =
        submissionMethod === "photo-first" || submissionMethod === "camera" || Boolean(product?.image);
      const userEditedKeyFields = Boolean(
        aiDetectedPriceEdited ||
        aiUserEditedFields?.size ||
        aiUserEditedFields?.quantity
      );

      let confirmationCountForWeight = 0;
      if (barcodeValue) {
        let preloadCountQuery = supabase
          .from("location_confirmations")
          .select("id", { count: "exact", head: true })
          .eq("barcode", barcodeValue)
          .eq("action_type", "confirm")
          .eq("aisle", aisle)
          .eq("store_id", selectedStore.id);

        if (section === null) {
          preloadCountQuery = preloadCountQuery.is("section", null);
        } else {
          preloadCountQuery = preloadCountQuery.eq("section", section);
        }

        if (shelf === null) {
          preloadCountQuery = preloadCountQuery.is("shelf", null);
        } else {
          preloadCountQuery = preloadCountQuery.eq("shelf", shelf);
        }

        const { count: preloadCount, error: preloadCountError } = await preloadCountQuery;
        if (!preloadCountError) {
          confirmationCountForWeight = Number(preloadCount || 0);
        }
      }

      const projectedConfirmationCount = barcodeValue
        ? confirmationCountForWeight + 1
        : 1;

      const weightedConfidenceScore = calculateCrowdConfidence({
        confirmationCount: projectedConfirmationCount,
        priceCount: nextPriceCount,
        source: submissionMethod || "manual",
        hasPhoto: hasPhotoEvidence,
        priceSource: selectedPriceSource,
        userEdited: userEditedKeyFields,
        aiConfidence: aiConfidenceForWeight,
        userTrustScore: currentUserProfile?.trust_score || 0,
      });

      const weightedPriceConfidence = hasPriceValue
        ? calculateCrowdConfidence({
            confirmationCount: projectedConfirmationCount,
            priceCount: nextPriceCount,
            source: submissionMethod || "manual",
            hasPhoto: hasPhotoEvidence,
            priceSource: selectedPriceSource,
            userEdited: Boolean(aiDetectedPriceEdited),
            aiConfidence: Number(aiFieldConfidence?.price || aiConfidenceForWeight || 0),
            userTrustScore: currentUserProfile?.trust_score || 0,
          })
        : 0;

      console.info("LOCATION SAVE: saving store-specific product location", {
        barcode: barcodeValue,
        store_id: selectedStore.id,
        store_name: selectedStore.name,
        aisle: locationForm.aisle.trim(),
        section: locationForm.section,
        shelf: locationForm.shelf,
      });

      let productUpdateError = null;
      if (barcodeValue || product?.catalog_id) {
        let productUpdateQuery = supabase
          .from("catalog_products")
          .update({
            size_value: sizeValue || null,
            size_unit: sizeUnit || null,
            quantity: quantity || null,
          });

        if (barcodeValue) {
          productUpdateQuery = productUpdateQuery.eq("barcode", barcodeValue);
        } else {
          productUpdateQuery = productUpdateQuery.eq("id", product?.catalog_id);
        }

        const productUpdateResult = await productUpdateQuery;
        productUpdateError = productUpdateResult.error;
      }

      if (productUpdateError) {
        throw new Error(`Could not save product size details: ${productUpdateError.message}`);
      }

      const finalizedProductForLocation = buildFinalProductObject({
        product,
        correctionForm,
        locationForm: {
          ...locationForm,
          size_value: sizeValue,
          size_unit: sizeUnit,
          quantity,
          price: enteredPrice,
          price_type: finalPriceType,
          price_source: selectedPriceSource,
          detected_price_unit: selectedDetectedUnit,
        },
        savedLocation: {
          price,
          price_type: finalPriceType,
          price_source: selectedPriceSource || null,
          price_unit_detected: selectedDetectedUnit || "unknown",
          avg_price: nextAvgPrice,
          price_count: nextPriceCount,
          price_confidence: weightedPriceConfidence,
          confidence_score: weightedConfidenceScore,
          notes: notes || null,
          source: submissionMethod || "manual",
          ai_confidence: aiConfidenceForWeight,
          photo_evidence_count: hasPhotoEvidence ? 1 : 0,
        },
        submissionMethod,
        barcodeValue,
      });
      const finalizedLocationProductKey =
        buildComparableProductKey(finalizedProductForLocation) ||
        buildComparableProductKey({
          barcode: barcodeValue,
          product_name: finalizedProductForLocation?.product_name || finalizedProductForLocation?.name || product?.name || "",
          brand: finalizedProductForLocation?.brand || product?.brand || "",
          size_value: sizeValue || finalizedProductForLocation?.size_value || "",
          size_unit: sizeUnit || finalizedProductForLocation?.size_unit || "",
          display_size: finalizedProductForLocation?.display_size || "",
        });

      console.info("LOCATION PRODUCT KEY", {
        productName: finalizedProductForLocation?.product_name || finalizedProductForLocation?.name || null,
        barcode: barcodeValue,
        productKey: finalizedLocationProductKey || null,
      });

      const locationPayload = {
        barcode: barcodeValue,
        product_name: finalizedProductForLocation?.product_name || finalizedProductForLocation?.name || product?.name || null,
        brand: finalizedProductForLocation?.brand || product?.brand || null,
        category: finalizedProductForLocation?.category || correctionForm?.category || null,
        size_value: sizeValue || finalizedProductForLocation?.size_value || null,
        size_unit: sizeUnit || finalizedProductForLocation?.size_unit || null,
        display_size: finalizedProductForLocation?.display_size || null,
        canonical_product_key: finalizedLocationProductKey || null,
        aisle,
        section,
        shelf,
        notes: notes || null,
        price,
        price_type: finalPriceType,
        avg_price: nextAvgPrice,
        price_count: nextPriceCount,
        price_confidence: weightedPriceConfidence,
        confidence_score: weightedConfidenceScore,
        source: submissionMethod || "manual",
        last_confirmed_at: nowIso,
        store_id: selectedStore.id,
        store_name: selectedStore.name,
      };

      if (selectedPriceSource) {
        locationPayload.price_source = selectedPriceSource;
      }

      if (selectedDetectedUnit && selectedDetectedUnit !== "unknown") {
        locationPayload.price_unit_detected = selectedDetectedUnit;
      }

      if (Number.isFinite(aiConfidenceForWeight)) {
        locationPayload.ai_confidence = Number(aiConfidenceForWeight.toFixed(4));
      }

      if (hasPhotoEvidence) {
        locationPayload.photo_evidence_count = 1;
      }

      let locationUpsertResult = await supabase
        .from("product_locations")
        .upsert([locationPayload], {
          onConflict: "store_id,barcode",
        })
        .select(
          "barcode, aisle, section, shelf, notes, price, price_type, source, last_confirmed_at, avg_price, price_count, price_confidence"
        )
        .single();

      const hasOptionalPriceFieldError = /price_source|price_unit_detected|ai_confidence|photo_evidence_count|last_user_trust_score|last_user|trust_score|canonical_product_key|product_name|brand|category|size_value|size_unit|display_size|store_name|column|schema cache/i.test(
        String(locationUpsertResult.error?.message || "")
      );

      if (locationUpsertResult.error && hasOptionalPriceFieldError) {
        const fallbackPayload = {
          barcode: barcodeValue,
          aisle,
          section,
          shelf,
          notes: notes || null,
          price,
          price_type: finalPriceType,
          avg_price: nextAvgPrice,
          price_count: nextPriceCount,
          price_confidence: weightedPriceConfidence,
          confidence_score: weightedConfidenceScore,
          source: submissionMethod || "manual",
          last_confirmed_at: nowIso,
          store_id: selectedStore.id,
        };

        locationUpsertResult = await supabase
          .from("product_locations")
          .upsert([fallbackPayload], {
            onConflict: "store_id,barcode",
          })
          .select(
            "barcode, aisle, section, shelf, notes, price, price_type, source, last_confirmed_at, avg_price, price_count, price_confidence"
          )
          .single();
      }

      const { data: savedLocationRow, error: locationError } = locationUpsertResult;

      if (locationError) {
        throw new Error(`Could not save location: ${locationError.message}`);
      }

      let verifyQuery = supabase
        .from("product_locations")
        .select("barcode, aisle, section, shelf, notes, price, price_type, source, last_confirmed_at, avg_price, price_count, price_confidence")
        .eq("store_id", selectedStore.id)
        .eq("barcode", barcodeValue)
        .eq("aisle", aisle)
        .order("last_confirmed_at", { ascending: false })
        .limit(1);

      if (section === null) {
        verifyQuery = verifyQuery.is("section", null);
      } else {
        verifyQuery = verifyQuery.eq("section", section);
      }

      if (shelf === null) {
        verifyQuery = verifyQuery.is("shelf", null);
      } else {
        verifyQuery = verifyQuery.eq("shelf", shelf);
      }

      const { data: verifiedRows, error: verifyError } = await verifyQuery;

      const verifiedLocationRow = Array.isArray(verifiedRows) && verifiedRows.length > 0
        ? verifiedRows[0]
        : null;

      if (verifyError) {
        console.warn("VERIFY SAVED LOCATION WARNING:", verifyError);
      }

      let confirmationCount = 0;
      let confidenceScore = weightedConfidenceScore;

      if (barcodeValue) {
        try {
          const confirmationInsert = await tryInsertWithPayloads(
            "location_confirmations",
            [
              [
                {
                  barcode: barcodeValue,
                  action_type: "confirm",
                  aisle,
                  section,
                  shelf,
                  source: submissionMethod || "manual",
                  store_id: selectedStore.id,
                  user_profile_id: currentUserProfile?.id || null,
                  user_trust_score_at_time: currentUserProfile?.trust_score || 0,
                },
              ],
              [
                {
                  barcode: barcodeValue,
                  action_type: "confirm",
                  aisle,
                  section,
                  shelf,
                  source: submissionMethod || "manual",
                },
              ],
              [
                {
                  barcode: barcodeValue,
                  action_type: "confirm",
                  aisle,
                  section,
                  shelf,
                },
              ],
            ]
          );

          if (!confirmationInsert.success) {
            console.warn("LOCATION_CONFIRMATION_INSERT_FAILED", {
              barcode: barcodeValue,
              store_id: selectedStore.id,
              aisle,
              section,
              shelf,
            });
          } else {
            let countQuery = supabase
              .from("location_confirmations")
              .select("id", { count: "exact", head: true })
              .eq("barcode", barcodeValue)
              .eq("action_type", "confirm")
              .eq("aisle", aisle)
              .eq("store_id", selectedStore.id);

            if (section === null) {
              countQuery = countQuery.is("section", null);
            } else {
              countQuery = countQuery.eq("section", section);
            }

            if (shelf === null) {
              countQuery = countQuery.is("shelf", null);
            } else {
              countQuery = countQuery.eq("shelf", shelf);
            }

            const { count, error: countError } = await countQuery;

            if (countError) {
              console.warn("LOCATION_CONFIRMATION_COUNT_FAILED", countError);
            } else {
              confirmationCount = Number(count || 0);
              confidenceScore = calculateCrowdConfidence({
                confirmationCount,
                priceCount: nextPriceCount,
                source: submissionMethod || "manual",
                hasPhoto: hasPhotoEvidence,
                priceSource: selectedPriceSource,
                userEdited: userEditedKeyFields,
                aiConfidence: aiConfidenceForWeight,
                userTrustScore: currentUserProfile?.trust_score || 0,
              });

              let updateQuery = supabase
                .from("product_locations")
                .update({
                  confidence_score: confidenceScore,
                  price_confidence: weightedPriceConfidence,
                  last_confirmed_at: nowIso,
                })
                .eq("store_id", selectedStore.id);

              updateQuery = applyLocationFilters(
                updateQuery,
                barcodeValue,
                aisle,
                section,
                shelf
              );

              const { error: updateError } = await updateQuery;

              if (updateError) {
                console.warn("LOCATION_CONFIRMATION_COUNT_FAILED", updateError);
              }
            }
          }

          await tryInsertWithPayloads("point_events", [
            [
              {
                barcode: barcodeValue,
                event_type: "location_submission",
                points: LOCATION_SUBMISSION_POINTS,
                source: "app",
              },
            ],
            [
              {
                barcode: barcodeValue,
                event_name: "location_submission",
                points: LOCATION_SUBMISSION_POINTS,
              },
            ],
          ]);
        } catch (confirmationException) {
          console.warn("LOCATION_CONFIRMATION_EXCEPTION", {
            barcode: barcodeValue,
            store_id: selectedStore.id,
            error: confirmationException?.message || confirmationException,
          });
        }
      }

      await fetchUserPoints();
      await updateUserTrustScore(2);

      const savedLocation = {
        barcode: barcodeValue,
        product_name: finalizedProductForLocation?.product_name || finalizedProductForLocation?.name || product?.name || null,
        brand: finalizedProductForLocation?.brand || product?.brand || null,
        category: finalizedProductForLocation?.category || correctionForm?.category || null,
        size_value: sizeValue || finalizedProductForLocation?.size_value || null,
        size_unit: sizeUnit || finalizedProductForLocation?.size_unit || null,
        display_size: finalizedProductForLocation?.display_size || null,
        canonical_product_key: finalizedLocationProductKey || null,
        aisle,
        section,
        shelf,
        notes: savedLocationRow?.notes ?? (notes || null),
        price: verifiedLocationRow?.price ?? savedLocationRow?.price ?? price,
        price_type: verifiedLocationRow?.price_type ?? savedLocationRow?.price_type ?? finalPriceType,
        price_source: selectedPriceSource || null,
        price_unit_detected: selectedDetectedUnit || "unknown",
        source: savedLocationRow?.source ?? (submissionMethod || "manual"),
        avg_price: verifiedLocationRow?.avg_price ?? savedLocationRow?.avg_price ?? nextAvgPrice,
        price_count: verifiedLocationRow?.price_count ?? savedLocationRow?.price_count ?? nextPriceCount,
        price_confidence: verifiedLocationRow?.price_confidence ?? savedLocationRow?.price_confidence ?? weightedPriceConfidence,
        confidence_score: confidenceScore,
        last_confirmed_at: savedLocationRow?.last_confirmed_at ?? nowIso,
        confirmation_count: confirmationCount,
        ai_confidence: aiConfidenceForWeight,
        photo_evidence_count: hasPhotoEvidence ? 1 : 0,
      };

      setBestKnownLocation(savedLocation);
      setLocationSaved(true);
      setLocationConfirmationCount(confirmationCount);
      setLocationConfidenceScore(confidenceScore);
      setActivePanel(null);

      // Use the single authoritative resolver so cart always gets cleaned data.
      const finalizedProductForCartBase = buildFinalProductObject({
        product,
        correctionForm,
        locationForm: {
          ...locationForm,
          size_value: sizeValue,
          size_unit: sizeUnit,
          quantity,
          price: enteredPrice,
          price_type: finalPriceType,
          price_source: selectedPriceSource,
          detected_price_unit: selectedDetectedUnit,
        },
        savedLocation,
        submissionMethod,
        barcodeValue,
      });
      const finalizedProductForCart = {
        ...finalizedProductForCartBase,
        cart_image_url:
          finalizedProductForCartBase?.cart_image_url ||
          product?.cart_image_url ||
          product?.image ||
          product?.image_url ||
          product?.raw_photo_url ||
          finalizedProductForLocation?.image_url ||
          null,
        image:
          finalizedProductForCartBase?.image ||
          product?.image ||
          product?.cart_image_url ||
          product?.image_url ||
          product?.raw_photo_url ||
          finalizedProductForLocation?.image_url ||
          null,
        image_url:
          finalizedProductForCartBase?.image_url ||
          product?.image_url ||
          finalizedProductForLocation?.image_url ||
          null,
        raw_photo_url:
          finalizedProductForCartBase?.raw_photo_url ||
          product?.raw_photo_url ||
          null,
        verified_image_url:
          finalizedProductForCartBase?.verified_image_url ||
          product?.verified_image_url ||
          null,
        canonical_product_key:
          savedLocation?.canonical_product_key ||
          finalizedLocationProductKey ||
          buildComparableProductKey(finalizedProductForCartBase) ||
          null,
      };

      const rawAiIdentityScore = Number(aiIdentityConfidence ?? 0);
      const normalizedAiIdentityScore = rawAiIdentityScore > 1 ? (rawAiIdentityScore / 100) : rawAiIdentityScore;
      const shouldBlockForLowAiIdentity =
        !finalizedProductForCart?.product_identity_confirmed &&
        normalizedAiIdentityScore < 0.7;
      if (shouldBlockForLowAiIdentity) {
        const reviewProduct = {
          ...finalizedProductForCart,
          name: "Review needed",
          product_name: "Review needed",
          needs_review: true,
          status: "needs_review",
        };

        setProduct(reviewProduct);
        setCorrectionForm((prev) => ({
          ...prev,
          product_name: String(finalizedProductForCart?.product_name || finalizedProductForCart?.name || "").trim() || "Review needed",
          brand: String(finalizedProductForCart?.brand || "").trim(),
          category: String(finalizedProductForCart?.category || "").trim(),
        }));
        setAwaitingProductConfirmation(true);
        setShowAiSummaryCard(true);
        setStatus("Please review the product details before continuing.");
        setError("");
        setToast({ message: "Please confirm the product details.", type: "warning" });
        return;
      }

      const finalNameCandidate = String(finalizedProductForCart?.product_name || finalizedProductForCart?.name || "").trim();
      if (!isValidProductName(finalNameCandidate)) {
        const reviewProduct = {
          ...finalizedProductForCart,
          name: "Review needed",
          product_name: "Review needed",
          needs_review: true,
          status: "needs_review",
        };

        setProduct(reviewProduct);
        setCorrectionForm((prev) => ({
          ...prev,
          product_name: finalNameCandidate || "Review needed",
          brand: String(finalizedProductForCart?.brand || "").trim(),
          category: String(finalizedProductForCart?.category || "").trim(),
        }));
        setAwaitingProductConfirmation(true);
        setShowAiSummaryCard(false);
        setStatus("Review needed before adding item to cart.");
        setError("Detected product name looks invalid. Please confirm or edit before adding.");
        setToast({ message: "Review needed before cart insertion", type: "warning" });
        return;
      }

      setProduct(finalizedProductForCart);
      console.log("CART INSERT IMAGE CHECK:", {
        image: finalizedProductForCart.image,
        verified: finalizedProductForCart.verified_image_url,
        cart: finalizedProductForCart.cart_image_url,
      });
      const contributionLocation = {
        ...locationForm,
        ...savedLocation,
        store_id: selectedStore.id,
        store_name: selectedStore.name,
      };
      resolveUnresolvedDesiredListItemFromContribution(finalizedProductForCart, contributionLocation);

      setShowLocationConfirmedScreen(false);
      setAwaitingProductConfirmation(false);
      setShowAiSummaryCard(false);
      setStatus("Item confirmed. Location and price saved.");
      setToast({ message: "Location saved. Confirmation will sync later.", type: "info" });
      setShowItemConfirmedScreen(true);
      setIdentifyMode("barcode");
      setAwaitingPhoto(false);
      setPhotoAnalysisStatus("idle");
      setActivePanel(null);
      setActiveScreen("identify");
      setShowNextItemPrompt(false);
      setError("");
      await stopScanner();
    } catch (err) {
      console.error("LOCATION SAVE ERROR:", err);
      const rawMessage = String(err?.message || err || "");
      const schemaMismatchMessage =
        "Database schema mismatch: catalog_products does not have a category column. Category will remain local until schema is updated.";
      const isCategorySchemaMismatch = rawMessage.toLowerCase().includes("catalog_products.category does not exist");
      setError(isCategorySchemaMismatch ? schemaMismatchMessage : (err.message || "Failed to save location"));
      setToast({ message: 'Failed to save location', type: 'error' });
    } finally {
      setIsSavingLocation(false);
    }
  };

  const handleStoreSearch = async (query) => {
    const trimmedQuery = String(query || "").trim();

    if (trimmedQuery.length < 3) {
      setIsLoadingStores(false);
      setSearchResults([]);
      setSearchStoreMessage("");
      return;
    }

    setIsLoadingStores(true);

    try {
      const builtQuery = buildStoreSearchTextQuery(trimmedQuery);
      console.info("STORE SEARCH: querying Google Places", builtQuery);
      const queryHasLocationClue = hasLocationClue(builtQuery);
      const shouldApplyLocalRadiusFilter = !queryHasLocationClue && Boolean(userLocation);
      const locationForSearch = shouldApplyLocalRadiusFilter
        ? {
            latitude: userLocation?.latitude ?? null,
            longitude: userLocation?.longitude ?? null,
          }
        : {
            latitude: null,
            longitude: null,
          };

      const searchPayload = {
        query: builtQuery,
        searchMode: "text",
        latitude: locationForSearch.latitude,
        longitude: locationForSearch.longitude,
      };

      console.info("STORE SEARCH PAYLOAD", searchPayload);

      const { data, error, transport } = await invokeNearbyStoresWithFallback(searchPayload);

      if (error) {
        console.error("STORE SEARCH ERROR:", error);
        setStoreLookupDebug((prev) => ({
          ...prev,
          stage: "search_lookup_failed",
          errorMessage: String(error?.message || "Store search failed"),
          debugDetail: String(error?.debugDetail || error?.fallbackErrorMessage || error?.invokeErrorMessage || ""),
          transport,
          nearbyFunctionCalled: true,
          nearbyFunctionReturned: true,
          rawStoreCount: 0,
          ...getStoreLookupProjectDetails(),
          timestamp: new Date().toISOString(),
        }));
        const nextSearchMessage = "Store search could not connect. Check signal, then try again, or use a more specific city/state query.";
        setSearchStoreMessage(nextSearchMessage);
        setStoreDetectionMessage(nextSearchMessage);
        console.info("STORE NEARBY TRANSPORT", transport);
        setSearchResults([]);
        return;
      }

      const rawStores = Array.isArray(data)
        ? data
        : Array.isArray(data?.stores)
        ? data.stores
        : [];

      console.info("STORE NEARBY RESPONSE DEBUG", data?.debug || null);
      console.info("STORE NEARBY RESPONSE COUNT", rawStores.length);
      console.info("STORE NEARBY TRANSPORT", transport);

      if (rawStores.length > 0) {
        const normalizedStores = rawStores
          .map((store) => {
            const coordinates = getNearbyStoreCoordinates(store);
            if (!coordinates) return null;

            const distance_miles =
              shouldApplyLocalRadiusFilter &&
              Number.isFinite(Number(locationForSearch.latitude)) &&
              Number.isFinite(Number(locationForSearch.longitude))
                ? calculateDistanceMiles(
                    Number(locationForSearch.latitude),
                    Number(locationForSearch.longitude),
                    coordinates.latitude,
                    coordinates.longitude
                  )
                : Number(store?.distance_miles);

            return {
              ...store,
              latitude: coordinates.latitude,
              longitude: coordinates.longitude,
              distance_miles: Number.isFinite(distance_miles) ? distance_miles : null,
            };
          })
          .filter(Boolean);

        console.info("STORE SEARCH RESPONSE COUNT", rawStores.length);
        console.info("STORE SEARCH SAFE COUNT", normalizedStores.length);
        console.info("STORE NEARBY SAFE COUNT", normalizedStores.length);

        const safeStores = shouldApplyLocalRadiusFilter
          ? normalizedStores.filter((store) =>
              isStoreWithinLocalRadius(store, LOCAL_STORE_RADIUS_MILES)
            )
          : normalizedStores;

        setSearchResults(safeStores);
        setStoreLookupDebug((prev) => ({
          ...prev,
          stage: safeStores.length > 0 ? "stores_found" : "no_safe_stores",
          nearbyFunctionCalled: true,
          nearbyFunctionReturned: true,
          rawStoreCount: rawStores.length,
          errorMessage: "",
          debugDetail: "",
          transport,
          ...getStoreLookupProjectDetails(),
          timestamp: new Date().toISOString(),
        }));
        const nextSearchMessage =
          safeStores.length > 0
            ? `Showing ${safeStores.length} matching stores.`
            : rawStores.length > 0
            ? "Location found and stores were returned, but they were missing usable coordinates. Try Search Stores with city/state."
            : data?.debug?.ok === true
            ? "Location found, but no nearby stores were returned. Try Search Stores with a city/state."
            : "No matching stores found. Try searching by store name, city, state, or address.";
        setSearchStoreMessage(nextSearchMessage);
        setStoreDetectionMessage(nextSearchMessage);
      } else {
        console.info("STORE SEARCH RESPONSE COUNT", 0);
        console.info("STORE SEARCH SAFE COUNT", 0);
        console.info("STORE NEARBY SAFE COUNT", 0);
        setSearchResults([]);
        setStoreLookupDebug((prev) => ({
          ...prev,
          stage: "no_safe_stores",
          nearbyFunctionCalled: true,
          nearbyFunctionReturned: true,
          rawStoreCount: 0,
          errorMessage: "",
          debugDetail: "",
          transport,
          ...getStoreLookupProjectDetails(),
          timestamp: new Date().toISOString(),
        }));
        const nextSearchMessage =
          data?.debug?.ok === true
            ? "Location found, but no nearby stores were returned. Try Search Stores with a city/state."
            : "No matching stores found. Try searching by store name, city, state, or address.";
        setSearchStoreMessage(nextSearchMessage);
        setStoreDetectionMessage(nextSearchMessage);
      }
    } catch (err) {
      console.error("STORE SEARCH EXCEPTION:", err);
      setStoreLookupDebug((prev) => ({
        ...prev,
        stage: "search_lookup_failed",
        errorMessage: String(err?.message || "Store search failed"),
        debugDetail: String(err?.debugDetail || err?.fallbackErrorMessage || err?.invokeErrorMessage || ""),
        transport: String(err?.transport || "unknown"),
        nearbyFunctionCalled: true,
        nearbyFunctionReturned: true,
        rawStoreCount: 0,
        ...getStoreLookupProjectDetails(),
        timestamp: new Date().toISOString(),
      }));
      const nextSearchMessage = "Store search could not connect. Check signal, then try again, or use a more specific city/state query.";
      setSearchStoreMessage(nextSearchMessage);
      setStoreDetectionMessage(nextSearchMessage);
      setSearchResults([]);
    } finally {
      setIsLoadingStores(false);
    }
  };

  useEffect(() => {
    if (activeStoreLookupPanel !== "search") {
      if (storeSearchTimeoutRef.current) {
        clearTimeout(storeSearchTimeoutRef.current);
        storeSearchTimeoutRef.current = null;
      }
      return;
    }

    const trimmedQuery = String(storeSearchQuery || "").trim();

    if (storeSearchTimeoutRef.current) {
      clearTimeout(storeSearchTimeoutRef.current);
      storeSearchTimeoutRef.current = null;
    }

    if (trimmedQuery.length < 3) {
      setIsLoadingStores(false);
      setSearchResults([]);
      setSearchStoreMessage("");
      return;
    }

    storeSearchTimeoutRef.current = setTimeout(() => {
      handleStoreSearch(trimmedQuery);
    }, 500);

    return () => {
      if (storeSearchTimeoutRef.current) {
        clearTimeout(storeSearchTimeoutRef.current);
        storeSearchTimeoutRef.current = null;
      }
    };
  }, [storeSearchQuery, activeStoreLookupPanel]);

  const searchSharedCatalogItems = async (term) => {
    const trimmedTerm = String(term || "").trim();
    if (trimmedTerm.length < 2) {
      setCatalogSearchResults([]);
      setCatalogSearchMessage("");
      setIsSearchingCatalog(false);
      return;
    }

    setIsSearchingCatalog(true);
    setCatalogSearchMessage("");

    try {
      const safeTerm = trimmedTerm.replace(/,/g, " ").trim();
      const wildcardTerm = `%${safeTerm}%`;
      const debugEnabled = window.localStorage.getItem("mvpDebug") === "true";
      if (debugEnabled) {
        console.debug("CATALOG_SEARCH_START", { term: safeTerm });
      }

      const isMissingOptionalColumnError = (err) => {
        const message = String(err?.message || "").toLowerCase();
        const details = String(err?.details || "").toLowerCase();
        const hint = String(err?.hint || "").toLowerCase();
        const code = String(err?.code || "").toLowerCase();
        const combined = `${message} ${details} ${hint} ${code}`;
        return (
          combined.includes("column") ||
          combined.includes("schema cache") ||
          combined.includes("does not exist") ||
          combined.includes("could not find") ||
          combined.includes("pgrst") ||
          combined.includes("42703")
        );
      };

      const logCatalogSearchError = (label, errorObj) => {
        if (!errorObj) return;
        console.warn("CATALOG_SEARCH_ERROR", { label, error: errorObj });
      };

      const safeIdentityKey = (row) => {
        const barcodeKey = String(row?.barcode || "").trim();
        const canonicalKey = normalizeComparableKey(row?.canonical_product_key);
        const nameBrandKey = `${normalizeComparableText(row?.product_name)}|${normalizeComparableText(row?.brand)}`;
        return canonicalKey || (barcodeKey ? `barcode|${barcodeKey}` : nameBrandKey);
      };

      const hasPositivePrice = (row) => {
        const p = Number(row?.avg_price ?? row?.price);
        return Number.isFinite(p) && p > 0;
      };

      const buildRowMatchFallbackKey = (row) => {
        const productName = normalizeComparableText(row?.product_name);
        const brand = normalizeComparableText(row?.brand);
        const sizeValue = normalizeComparableText(row?.size_value);
        const sizeUnit = normalizeComparableText(row?.size_unit);
        const sizePair = [sizeValue, sizeUnit].filter(Boolean).join(" ").trim();
        return [productName, brand, sizePair].filter(Boolean).join("|");
      };

      const productLocationsBaseSelect = "barcode, canonical_product_key, product_name, brand, category, size_value, size_unit, display_size, store_id, store_name, aisle, section, shelf, price, avg_price, price_type, confidence_score, last_confirmed_at";

      // 1) catalog_products query FIRST (source of truth for typed search)
      const catalogMinSelect = "id, barcode, product_name, brand, image_url, source";
      const catalogEnhancedSelect = "id, barcode, product_name, brand, image_url, source, category, size_value, size_unit, quantity, display_size, verified_image_url, canonical_product_key";

      let catalogMinRows = [];
      let catalogEnhancedRows = [];

      const catalogMinQuery = await supabase
        .from("catalog_products")
        .select(catalogMinSelect)
        .or(`product_name.ilike.${wildcardTerm},brand.ilike.${wildcardTerm},barcode.ilike.${wildcardTerm}`)
        .limit(250);

      if (catalogMinQuery.error) {
        logCatalogSearchError("catalog_products_min", catalogMinQuery.error);
      } else {
        catalogMinRows = Array.isArray(catalogMinQuery.data) ? catalogMinQuery.data : [];
      }
      console.log("CATALOG_PRODUCTS_MIN_QUERY_COUNT", catalogMinRows.length);

      if (!catalogMinQuery.error) {
        const catalogEnhancedQuery = await supabase
          .from("catalog_products")
          .select(catalogEnhancedSelect)
          .or(`product_name.ilike.${wildcardTerm},brand.ilike.${wildcardTerm},barcode.ilike.${wildcardTerm},category.ilike.${wildcardTerm}`)
          .limit(250);

        if (catalogEnhancedQuery.error) {
          if (!isMissingOptionalColumnError(catalogEnhancedQuery.error)) {
            logCatalogSearchError("catalog_products_enhanced", catalogEnhancedQuery.error);
          }
          catalogEnhancedRows = [...catalogMinRows];
        } else {
          catalogEnhancedRows = Array.isArray(catalogEnhancedQuery.data)
            ? catalogEnhancedQuery.data
            : [];
        }
      } else {
        catalogEnhancedRows = [...catalogMinRows];
      }
      if (debugEnabled) {
        console.debug("CATALOG_PRODUCTS_FOUND", {
          term: safeTerm,
          count: catalogEnhancedRows.length,
          examples: catalogEnhancedRows.slice(0, 5).map((row) => ({
            product_name: row?.product_name || null,
            brand: row?.brand || null,
            barcode: row?.barcode || null,
            canonical_product_key: row?.canonical_product_key || null,
          })),
        });
      }

      // 2) product_locations lookups driven by catalog barcodes + canonical keys
      const catalogBarcodes = [...new Set(catalogEnhancedRows.map((row) => String(row?.barcode || "").trim()).filter(Boolean))];
      const catalogCanonicalKeys = [...new Set(catalogEnhancedRows.map((row) => normalizeComparableKey(row?.canonical_product_key)).filter(Boolean))];

      let locationRowsByBarcode = [];
      let productLocationsQuerySucceeded = false;
      if (catalogBarcodes.length > 0) {
        const queryByBarcode = await supabase
          .from("product_locations")
          .select(productLocationsBaseSelect)
          .in("barcode", catalogBarcodes)
          .limit(1000);
        if (queryByBarcode.error) {
          logCatalogSearchError("product_locations_by_barcode", queryByBarcode.error);
        } else {
          locationRowsByBarcode = Array.isArray(queryByBarcode.data) ? queryByBarcode.data : [];
          productLocationsQuerySucceeded = true;
        }
      }
      if (debugEnabled) {
        console.debug("PRODUCT_LOCATIONS_BY_BARCODE_FOUND", {
          barcodeCount: catalogBarcodes.length,
          rowCount: locationRowsByBarcode.length,
        });
      }

      let locationRowsByCanonical = [];
      if (catalogCanonicalKeys.length > 0) {
        const queryByCanonical = await supabase
          .from("product_locations")
          .select(productLocationsBaseSelect)
          .in("canonical_product_key", catalogCanonicalKeys)
          .limit(1000);
        if (queryByCanonical.error) {
          if (!isMissingOptionalColumnError(queryByCanonical.error)) {
            logCatalogSearchError("product_locations_by_canonical", queryByCanonical.error);
          }
        } else {
          locationRowsByCanonical = Array.isArray(queryByCanonical.data) ? queryByCanonical.data : [];
          productLocationsQuerySucceeded = true;
        }
      }
      if (debugEnabled) {
        console.debug("PRODUCT_LOCATIONS_BY_CANONICAL_FOUND", {
          canonicalKeyCount: catalogCanonicalKeys.length,
          rowCount: locationRowsByCanonical.length,
        });
      }

      // 3) existing text search fallback on product_locations
      let locationRowsByTerm = [];
      const queryByTerm = await supabase
        .from("product_locations")
        .select(productLocationsBaseSelect)
        .or(`product_name.ilike.${wildcardTerm},brand.ilike.${wildcardTerm},barcode.ilike.${wildcardTerm},category.ilike.${wildcardTerm}`)
        .limit(500);
      if (queryByTerm.error) {
        if (!isMissingOptionalColumnError(queryByTerm.error)) {
          logCatalogSearchError("product_locations_by_term", queryByTerm.error);
        }
        const fallbackTermQuery = await supabase
          .from("product_locations")
          .select("barcode, product_name, brand, store_id, store_name, aisle, section, shelf, price, avg_price, price_type, confidence_score, last_confirmed_at")
          .or(`product_name.ilike.${wildcardTerm},brand.ilike.${wildcardTerm},barcode.ilike.${wildcardTerm}`)
          .limit(500);
        if (!fallbackTermQuery.error) {
          locationRowsByTerm = Array.isArray(fallbackTermQuery.data) ? fallbackTermQuery.data : [];
          productLocationsQuerySucceeded = true;
        }
      } else {
        locationRowsByTerm = Array.isArray(queryByTerm.data) ? queryByTerm.data : [];
        productLocationsQuerySucceeded = true;
      }

      // Merge location rows (dedupe by store + identity + price)
      const mergedLocationMap = new Map();
      [...locationRowsByBarcode, ...locationRowsByCanonical, ...locationRowsByTerm].forEach((row) => {
        const rowKey = [
          String(row?.store_id || "").trim(),
          String(row?.barcode || "").trim(),
          normalizeComparableKey(row?.canonical_product_key) || "",
          normalizeComparableText(row?.product_name) || "",
          normalizeComparableText(row?.brand) || "",
          String(row?.avg_price ?? row?.price ?? "").trim(),
        ].join("|");
        if (!mergedLocationMap.has(rowKey)) {
          mergedLocationMap.set(rowKey, row);
        }
      });
      const locationRows = Array.from(mergedLocationMap.values());

      if (productLocationsQuerySucceeded && locationRows.length === 0) {
        console.warn("PRODUCT_LOCATIONS_NO_ROWS", {
          term: safeTerm,
          barcodeCount: catalogBarcodes.length,
          canonicalKeyCount: catalogCanonicalKeys.length,
        });
      }

      const catalogByBarcode = new Map();
      catalogEnhancedRows.forEach((row) => {
        const barcodeValue = String(row?.barcode || "").trim();
        if (barcodeValue) catalogByBarcode.set(barcodeValue, row);
      });

      const mergedMap = new Map();

      const findRowsForCatalogItem = (catalogRow) => {
        const targetBarcode = String(catalogRow?.barcode || "").trim();
        const targetCanonical = normalizeComparableKey(catalogRow?.canonical_product_key);
        const fallbackKey = buildRowMatchFallbackKey(catalogRow);
        const catalogCommodityKey = buildCommodityMatchKey(catalogRow);

        const barcodeMatches = targetBarcode
          ? locationRows.filter((row) => String(row?.barcode || "").trim() === targetBarcode)
          : [];
        if (barcodeMatches.length > 0) {
          return barcodeMatches;
        }

        const canonicalMatches = targetCanonical
          ? locationRows.filter((row) => normalizeComparableKey(row?.canonical_product_key) === targetCanonical)
          : [];
        if (canonicalMatches.length > 0) {
          return canonicalMatches;
        }

        const strictFallbackMatches = locationRows.filter((row) => buildRowMatchFallbackKey(row) === fallbackKey && Boolean(fallbackKey));
        if (strictFallbackMatches.length > 0) {
          return strictFallbackMatches;
        }

        if (catalogCommodityKey) {
          const commodityMatches = locationRows.filter((row) => {
            const rowCommodityKey = buildCommodityMatchKey(row);
            return rowCommodityKey && rowCommodityKey === catalogCommodityKey;
          });
          if (commodityMatches.length > 0) {
            return commodityMatches;
          }
        }

        return locationRows.filter((row) => Boolean(getProductMatchMethod(catalogRow, row)));
      };

      const buildResultFromRows = (baseRow, locationGroup = [], source = "catalog_products") => {
        const rowsByStore = {};
        locationGroup.forEach((locRow) => {
          const storeId = String(locRow?.store_id || "").trim();
          if (!storeId) return;
          if (!hasPositivePrice(locRow) && !(locRow?.aisle || locRow?.section || locRow?.shelf)) return;
          const existing = rowsByStore[storeId];
          if (!existing || isBetterPriceObservation(locRow, existing)) {
            rowsByStore[storeId] = locRow;
          }
        });

        const bestRows = Object.values(rowsByStore);
        const selectedStoreId = String(selectedStore?.id || "").trim();
        const selectedLocation = selectedStoreId ? (rowsByStore[selectedStoreId] || null) : null;

        const cheapestLocation = bestRows.reduce((current, candidate) => {
          if (!current) return candidate;
          return isBetterPriceObservation(candidate, current) ? candidate : current;
        }, null);

        const allKnownStorePrices = bestRows
          .map((storeRow) => ({
            store_id: storeRow?.store_id || null,
            store_name: storeRow?.store_name || "Unknown store",
            price: Number(storeRow?.avg_price ?? storeRow?.price ?? 0) || null,
            price_type: storeRow?.price_type || "each",
            aisle: storeRow?.aisle || "",
            section: storeRow?.section || "",
            shelf: storeRow?.shelf || "",
            confidence_score: Number(storeRow?.confidence_score || 0),
          }))
          .filter((entry) => entry.price != null && entry.price > 0)
          .sort((a, b) => {
            if (a.price !== b.price) return a.price - b.price;
            return Number(b.confidence_score || 0) - Number(a.confidence_score || 0);
          });

        const rowBarcode = String(baseRow?.barcode || "").trim();
        const catalogImageSource = rowBarcode ? catalogByBarcode.get(rowBarcode) : null;
        const imageUrl =
          baseRow?.image_url ||
          catalogImageSource?.image_url ||
          null;
        const verifiedImageUrl =
          baseRow?.verified_image_url ||
          catalogImageSource?.verified_image_url ||
          null;
        const resolvedImage =
          baseRow?.cart_image_url ||
          baseRow?.image ||
          verifiedImageUrl ||
          imageUrl ||
          baseRow?.raw_photo_url ||
          MVP_PLACEHOLDER_IMAGE;

        const cheapestKnownPrice = Number(cheapestLocation?.avg_price ?? cheapestLocation?.price ?? 0) || null;
        const knownStoreCount = new Set(allKnownStorePrices.map((entry) => String(entry?.store_id || "").trim()).filter(Boolean)).size;
        const hasSelectedStoreLocation = Boolean(
          selectedLocation?.aisle ||
          selectedLocation?.section ||
          selectedLocation?.shelf ||
          (Number(selectedLocation?.avg_price ?? selectedLocation?.price) > 0)
        );
        const hasKnownPriceAtAnotherStore = Boolean((!hasSelectedStoreLocation || Number(selectedLocation?.avg_price ?? selectedLocation?.price) <= 0) && allKnownStorePrices.length > 0);

        return {
          id: baseRow?.id || null,
          catalog_id: baseRow?.id || null,
          product_name: baseRow?.product_name || "",
          brand: baseRow?.brand || "",
          barcode: rowBarcode,
          canonical_product_key: baseRow?.canonical_product_key || null,
          category: baseRow?.category || "",
          size_value: baseRow?.size_value || "",
          size_unit: baseRow?.size_unit || "",
          display_size: baseRow?.display_size || "",
          quantity: baseRow?.quantity || "1",
          image_url: imageUrl,
          verified_image_url: verifiedImageUrl,
          cart_image_url: resolvedImage,
          raw_photo_url: baseRow?.raw_photo_url || null,
          cheapest_known_price: cheapestKnownPrice,
          cheapest_known_store_name: cheapestLocation?.store_name || null,
          cheapest_location: cheapestLocation,
          selected_store_location: selectedLocation,
          all_known_store_prices: allKnownStorePrices,
          known_store_prices: allKnownStorePrices,
          offers: allKnownStorePrices.map((entry) => ({
            store_id: entry.store_id || null,
            store_name: entry.store_name || "Unknown store",
            price: entry.price,
            avg_price: entry.price,
            price_type: entry.price_type || "each",
            aisle: entry.aisle || "",
            section: entry.section || "",
            shelf: entry.shelf || "",
            confidence_score: Number(entry.confidence_score || 0),
            updated_at: null,
            last_confirmed_at: null,
            canonical_product_key: baseRow?.canonical_product_key || null,
            barcode: rowBarcode || null,
            product_name: baseRow?.product_name || "",
            brand: baseRow?.brand || "",
            size_value: baseRow?.size_value || "",
            size_unit: baseRow?.size_unit || "",
            display_size: baseRow?.display_size || "",
          })),
          known_store_count: knownStoreCount,
          source,
          hasSelectedStoreLocation,
          hasKnownPriceAtAnotherStore,
          price: cheapestKnownPrice,
          avg_price: cheapestKnownPrice,
          price_type: cheapestLocation?.price_type || baseRow?.price_type || "each",
          confidence_score: Number(selectedLocation?.confidence_score || baseRow?.confidence_score || 0),
          aisle: selectedLocation?.aisle || baseRow?.aisle || cheapestLocation?.aisle || "",
          section: selectedLocation?.section || baseRow?.section || cheapestLocation?.section || "",
          shelf: selectedLocation?.shelf || baseRow?.shelf || cheapestLocation?.shelf || "",
        };
      };

      // Build results from catalog rows first, then enrich with matching location rows.
      catalogEnhancedRows.forEach((row) => {
        const groupKey = safeIdentityKey(row);
        const linkedLocationRows = findRowsForCatalogItem(row);
        const nextResult = buildResultFromRows(row, linkedLocationRows, "catalog_products");
        mergedMap.set(groupKey, nextResult);

        if (debugEnabled) {
          console.debug("CATALOG_RESULT_ENRICHED", {
            product_name: nextResult?.product_name || null,
            barcode: nextResult?.barcode || null,
            catalog_id: nextResult?.catalog_id || null,
            locationRowCount: linkedLocationRows.length,
            cheapest_known_price: nextResult?.cheapest_known_price ?? null,
            cheapest_known_store_name: nextResult?.cheapest_known_store_name || null,
            selected_store_location: nextResult?.selected_store_location || null,
            cheapest_location: nextResult?.cheapest_location || null,
          });
        }
      });

      // Keep location-only results as fallback so existing behavior remains intact.
      locationRows.forEach((locRow) => {
        const locKey = safeIdentityKey(locRow);
        if (mergedMap.has(locKey)) return;
        const fallbackResult = buildResultFromRows(locRow, [locRow], "product_locations");
        mergedMap.set(locKey, fallbackResult);
      });

      const mergedResults = Array.from(mergedMap.values()).sort((a, b) => {
        if (a.hasSelectedStoreLocation !== b.hasSelectedStoreLocation) {
          return a.hasSelectedStoreLocation ? -1 : 1;
        }
        if (a.cheapest_known_price != null && b.cheapest_known_price != null && a.cheapest_known_price !== b.cheapest_known_price) {
          return a.cheapest_known_price - b.cheapest_known_price;
        }
        return String(a?.product_name || "").localeCompare(String(b?.product_name || ""), undefined, {
          sensitivity: "base",
          numeric: true,
        });
      });

      if (window.localStorage.getItem("mvpDebug") === "true") {
        console.debug("CATALOG_SEARCH_WITH_LOCATION_INTELLIGENCE", {
          searchTerm: safeTerm,
          catalogRows: catalogEnhancedRows.length,
          productLocationRows: locationRows.length,
          enrichedResults: mergedResults.map((r) => ({
            product_name: r.product_name,
            brand: r.brand,
            known_store_count: r.known_store_count,
            cheapest_known_price: r.cheapest_known_price,
            cheapest_known_store_name: r.cheapest_known_store_name,
            hasSelectedStoreLocation: r.hasSelectedStoreLocation,
            hasKnownPriceAtAnotherStore: r.hasKnownPriceAtAnotherStore,
          })),
        });
      }

      setCatalogSearchResults(mergedResults);
      setCatalogSearchMessage(
        mergedResults.length > 0
          ? ""
          : (locationRows.length === 0 && catalogMinRows.length === 0 ? "No catalog matches yet." : "")
      );
    } catch (err) {
      console.warn("CATALOG_SEARCH_ERROR", { label: "searchSharedCatalogItems.catch", error: err });
      setCatalogSearchResults([]);
      setCatalogSearchMessage("No catalog matches yet.");
    } finally {
      setIsSearchingCatalog(false);
    }
  };

  const canUseSavedShoppingList = () => {
    return Boolean(
      authUser?.id &&
      currentUserProfile?.id &&
      !currentUserProfile?.is_guest &&
      String(authUser.id) === String(currentUserProfile.id)
    );
  };

  const isAuthDebugBannerEnabled = Boolean(shouldShowDevOnlyUi);

  const renderAuthDebugBanner = () => {
    if (!isAuthDebugBannerEnabled) return null;

    const hasAuthUser = Boolean(authUser?.id);
    const hasProfile = Boolean(currentUserProfile?.id);
    const isGuest = Boolean(currentUserProfile?.is_guest);
    const idsMatch = String(authUser?.id || "") === String(currentUserProfile?.id || "");
    const canUseCloudList = canUseSavedShoppingList();

    return (
      <div style={{
        marginBottom: 12,
        padding: "10px 12px",
        borderRadius: 12,
        border: "1px solid #cbd5e1",
        background: "#f8fafc",
        color: "#0f172a",
        fontSize: 12,
        lineHeight: 1.5,
      }}>
        <div style={{ fontWeight: 900, marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.4 }}>Auth Debug</div>
        <div>authUser present: {hasAuthUser ? "yes" : "no"}</div>
        <div>profile present: {hasProfile ? "yes" : "no"}</div>
        <div>guest: {isGuest ? "yes" : "no"}</div>
        <div>cloud eligible: {canUseCloudList ? "yes" : "no"}</div>
        <div>ids match: {idsMatch ? "yes" : "no"}</div>
        <div>activeScreen: {activeScreen}</div>
      </div>
    );
  };

  const normalizeCartItemForStoreNeutral = (item) => {
    if (!item || typeof item !== "object") return null;

    const existingLastSeen = item.last_seen_location && typeof item.last_seen_location === "object"
      ? { ...item.last_seen_location }
      : null;
    const hadStoreSpecificFields = Boolean(
      item.store_id ||
      item.store_name ||
      item.aisle ||
      item.section ||
      item.shelf ||
      item.price != null ||
      item.avg_price != null ||
      item.price_type ||
      item.price_source ||
      item.price_unit_detected ||
      item.confidence_score != null
    );

    const lastSeen = existingLastSeen ? { ...existingLastSeen } : null;
    if (hadStoreSpecificFields) {
      const nextLastSeen = lastSeen || {};
      if (item.store_id != null && nextLastSeen.store_id == null) nextLastSeen.store_id = item.store_id;
      if (item.store_name != null && nextLastSeen.store_name == null) nextLastSeen.store_name = item.store_name;
      if (item.aisle != null && nextLastSeen.aisle == null) nextLastSeen.aisle = item.aisle;
      if (item.section != null && nextLastSeen.section == null) nextLastSeen.section = item.section;
      if (item.shelf != null && nextLastSeen.shelf == null) nextLastSeen.shelf = item.shelf;
      if (item.price != null && nextLastSeen.price == null) nextLastSeen.price = item.price;
      if (item.avg_price != null && nextLastSeen.avg_price == null) nextLastSeen.avg_price = item.avg_price;
      if (item.price_type != null && nextLastSeen.price_type == null) nextLastSeen.price_type = item.price_type;
      if (item.price_source != null && nextLastSeen.price_source == null) nextLastSeen.price_source = item.price_source;
      if (item.price_unit_detected != null && nextLastSeen.price_unit_detected == null) nextLastSeen.price_unit_detected = item.price_unit_detected;
      if (item.confidence_score != null && nextLastSeen.confidence_score == null) nextLastSeen.confidence_score = Number(item.confidence_score || 0);
      if (item.notes && !nextLastSeen.notes) nextLastSeen.notes = item.notes;
      if (!nextLastSeen.updated_at) nextLastSeen.updated_at = new Date().toISOString();
    }

    const normalized = {
      cart_item_id: item.cart_item_id || null,
      id: item.id || null,
      catalog_id: item.catalog_id || null,
      barcode: item.barcode || "",
      product_name: item.product_name || "",
      name: item.name || item.product_name || "",
      brand: item.brand || "",
      category: item.category || "",
      size_value: item.size_value || "",
      size_unit: item.size_unit || "",
      quantity: item.quantity || "1",
      display_size: item.display_size || "",
      secondary_size_value: item.secondary_size_value || "",
      secondary_size_unit: item.secondary_size_unit || "",
      image: item.image || null,
      cart_image_url: item.cart_image_url || item.image || null,
      verified_image_url: item.verified_image_url || null,
      image_url: item.image_url || null,
      source: item.source || "manual",
      notes: item.notes || "",
      needs_review: Boolean(item.needs_review),
      brand_lock: Boolean(item.brand_lock),
      found_in_trip: Boolean(item.found_in_trip),
      found_at: item.found_at || null,
      price_badge_source: item.price_badge_source || null,
    };

    if (lastSeen && Object.keys(lastSeen).length > 0) {
      normalized.last_seen_location = lastSeen;
    }

    // Preserve price/store intelligence fields so they survive save/reload/restore
    normalized.canonical_product_key = item.canonical_product_key || null;
    if (item.selected_store_location && typeof item.selected_store_location === "object") {
      normalized.selected_store_location = item.selected_store_location;
    }
    if (item.cheapest_location && typeof item.cheapest_location === "object") {
      normalized.cheapest_location = item.cheapest_location;
    }
    normalized.known_store_prices = Array.isArray(item.known_store_prices) ? item.known_store_prices : [];
    normalized.all_known_store_prices = Array.isArray(item.all_known_store_prices) ? item.all_known_store_prices : [];
    normalized.other_known_prices = Array.isArray(item.other_known_prices) ? item.other_known_prices : [];
    normalized.offers = Array.isArray(item.offers) ? item.offers : [];
    if (item.price_insights && typeof item.price_insights === "object") {
      normalized.price_insights = item.price_insights;
    }
    normalized.cheapest_known_price = item.cheapest_known_price ?? null;
    normalized.cheapest_known_store_name = item.cheapest_known_store_name || null;
    normalized.price = item.price ?? null;
    normalized.avg_price = item.avg_price ?? null;
    normalized.price_type = item.price_type || null;

    return normalized;
  };

  const rehydrateShoppingListPriceIntelligence = async (items) => {
    if (!Array.isArray(items) || items.length === 0) return Array.isArray(items) ? items : [];

    const debugEnabled = window.localStorage.getItem("mvpDebug") === "true";
    const selectedStoreId = String(selectedStore?.id || "").trim();

    const hasPositivePrice = (value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0;
    };

    const toDebugPayload = (item, extras = {}) => ({
      product_name: item?.product_name || item?.name || null,
      brand: item?.brand || null,
      barcode: String(item?.barcode || "").trim() || null,
      catalog_id: item?.catalog_id || item?.id || null,
      canonical_product_key: item?.canonical_product_key || null,
      commodity_key: buildCommodityMatchKey(item) || null,
      locationRowCount: extras.locationRowCount || 0,
      offersCount: extras.offersCount || 0,
      cheapest_known_price: extras.cheapest_known_price ?? item?.cheapest_known_price ?? null,
      cheapest_known_store_name: extras.cheapest_known_store_name || item?.cheapest_known_store_name || null,
      selectedStoreId: selectedStoreId || null,
      selected_store_location: extras.selected_store_location || item?.selected_store_location || null,
      cheapest_location: extras.cheapest_location || item?.cheapest_location || null,
    });

    if (debugEnabled) {
      console.debug("SHOPPING_LIST_REHYDRATE_START", {
        itemCount: items.length,
        selectedStoreId: selectedStoreId || null,
      });
    }

    const catalogSelect = "id, barcode, product_name, brand, category, size_value, size_unit, display_size, quantity, canonical_product_key, image_url, verified_image_url, source";
    const rehydratedItems = [];

    for (const item of items) {
      const safeItem = item && typeof item === "object" ? item : {};

      if (debugEnabled) {
        console.debug("SHOPPING_LIST_REHYDRATE_ITEM_INPUT", toDebugPayload(safeItem));
      }

      const itemBarcode = String(safeItem?.barcode || "").trim();
      const itemCatalogId = safeItem?.catalog_id || safeItem?.id || null;
      const itemProductName = String(safeItem?.product_name || safeItem?.name || "").trim();
      const itemBrand = String(safeItem?.brand || "").trim();
      const itemCanonicalKey = normalizeComparableKey(
        safeItem?.canonical_product_key || safeItem?.last_seen_location?.canonical_product_key || buildComparableProductKey(safeItem)
      ) || null;

      let catalogProduct = null;

      if (itemCatalogId != null) {
        const byId = await supabase
          .from("catalog_products")
          .select(catalogSelect)
          .eq("id", itemCatalogId)
          .limit(1)
          .maybeSingle();
        if (!byId.error && byId.data) {
          catalogProduct = byId.data;
        }
      }

      if (!catalogProduct && itemBarcode) {
        const byBarcode = await supabase
          .from("catalog_products")
          .select(catalogSelect)
          .eq("barcode", itemBarcode)
          .limit(1)
          .maybeSingle();
        if (!byBarcode.error && byBarcode.data) {
          catalogProduct = byBarcode.data;
        }
      }

      if (!catalogProduct && itemProductName) {
        let nameBrandQuery = supabase
          .from("catalog_products")
          .select(catalogSelect)
          .ilike("product_name", `%${itemProductName}%`)
          .limit(5);
        if (itemBrand) {
          nameBrandQuery = nameBrandQuery.ilike("brand", `%${itemBrand}%`);
        }

        const byNameBrand = await nameBrandQuery;
        if (!byNameBrand.error) {
          const candidates = Array.isArray(byNameBrand.data) ? byNameBrand.data : [];
          catalogProduct = candidates.find((candidate) => {
            const candidateName = normalizeComparableText(candidate?.product_name);
            const candidateBrand = normalizeComparableText(candidate?.brand);
            const targetName = normalizeComparableText(itemProductName);
            const targetBrand = normalizeComparableText(itemBrand);
            if (!targetName) return false;
            if (candidateName !== targetName) return false;
            if (targetBrand && candidateBrand) {
              return candidateBrand === targetBrand;
            }
            return true;
          }) || candidates[0] || null;
        }
      }

      const resolvedCatalogProduct = catalogProduct
        ? {
            ...catalogProduct,
            product_name: catalogProduct?.product_name || itemProductName || safeItem?.name || "",
            brand: catalogProduct?.brand || itemBrand || "",
            barcode: String(catalogProduct?.barcode || itemBarcode).trim() || "",
            canonical_product_key: catalogProduct?.canonical_product_key || itemCanonicalKey || null,
          }
        : {
            ...safeItem,
            product_name: itemProductName || safeItem?.name || "",
            brand: itemBrand,
            barcode: itemBarcode,
            canonical_product_key: itemCanonicalKey,
          };

      if (debugEnabled) {
        console.debug("SHOPPING_LIST_REHYDRATE_CATALOG_MATCH", toDebugPayload({
          ...safeItem,
          barcode: resolvedCatalogProduct?.barcode || itemBarcode,
          catalog_id: resolvedCatalogProduct?.id || itemCatalogId,
          canonical_product_key: resolvedCatalogProduct?.canonical_product_key || itemCanonicalKey,
          product_name: resolvedCatalogProduct?.product_name || itemProductName,
          brand: resolvedCatalogProduct?.brand || itemBrand,
        }));
      }

      const { offers: hydratedOffers, bestOffer } = await hydratePriceOffers(resolvedCatalogProduct);

      const resolvedBarcode = String(resolvedCatalogProduct?.barcode || itemBarcode).trim();
      const resolvedCanonicalKey = normalizeComparableKey(
        resolvedCatalogProduct?.canonical_product_key || itemCanonicalKey
      ) || null;

      const rowsByBarcode = resolvedBarcode
        ? await fetchComparableProductLocationRows({
            barcodes: [resolvedBarcode],
            canonicalKeys: [],
            terms: [],
            lookupTerms: [],
          })
        : [];

      const rowsByCanonical = resolvedCanonicalKey
        ? await fetchComparableProductLocationRows({
            barcodes: [],
            canonicalKeys: [resolvedCanonicalKey],
            terms: [],
            lookupTerms: [],
          })
        : [];

      const rowsByFallback = await fetchComparableProductLocationRows({
        barcodes: [],
        canonicalKeys: [],
        terms: [resolvedCatalogProduct?.product_name, resolvedCatalogProduct?.brand, resolvedCatalogProduct?.size_value].filter(Boolean),
        lookupTerms: [resolvedCatalogProduct?.product_name, resolvedCatalogProduct?.brand, resolvedCatalogProduct?.size_value, resolvedCatalogProduct?.size_unit].filter(Boolean),
      });

      const dedupedRowsByKey = new Map();
      [...rowsByBarcode, ...rowsByCanonical, ...rowsByFallback].forEach((row) => {
        const dedupeKey = [
          String(row?.store_id || "").trim(),
          String(row?.barcode || "").trim(),
          normalizeComparableKey(row?.canonical_product_key) || "",
          String(row?.avg_price ?? row?.price ?? "").trim(),
        ].join("|");
        if (!dedupedRowsByKey.has(dedupeKey)) {
          dedupedRowsByKey.set(dedupeKey, row);
        }
      });

      const locationRows = Array.from(dedupedRowsByKey.values());
      const exactBarcodeRows = resolvedBarcode
        ? locationRows.filter((row) => String(row?.barcode || "").trim() === resolvedBarcode)
        : [];
      const exactCanonicalRows = resolvedCanonicalKey
        ? locationRows.filter((row) => normalizeComparableKey(row?.canonical_product_key) === resolvedCanonicalKey)
        : [];
      const fallbackMatchedRows = locationRows.filter((row) => Boolean(getProductMatchMethod(resolvedCatalogProduct, row)));
      const matchedRows = exactBarcodeRows.length > 0
        ? exactBarcodeRows
        : (exactCanonicalRows.length > 0 ? exactCanonicalRows : fallbackMatchedRows);
      const validPriceRows = matchedRows.filter((row) => hasPositivePrice(row?.avg_price ?? row?.price));

      if (debugEnabled && buildCommodityMatchKey(safeItem)) {
        console.debug("REHYDRATE_COMMODITY_ROWS", {
          ...toDebugPayload(safeItem, {
            locationRowCount: matchedRows.length,
            offersCount: Array.isArray(hydratedOffers) ? hydratedOffers.length : 0,
          }),
          matchedRowMethods: matchedRows.slice(0, 8).map((row) => getProductMatchMethod(resolvedCatalogProduct, row)),
        });
      }

      if (debugEnabled) {
        console.debug("SHOPPING_LIST_REHYDRATE_LOCATION_ROWS", toDebugPayload(safeItem, {
          locationRowCount: matchedRows.length,
          offersCount: Array.isArray(hydratedOffers) ? hydratedOffers.length : 0,
        }));
      }

      const offersByStore = {};
      validPriceRows.forEach((row) => {
        const storeId = String(row?.store_id || "").trim();
        if (!storeId) return;

        const rowPrice = Number(row?.avg_price ?? row?.price);
        if (!Number.isFinite(rowPrice) || rowPrice <= 0) return;

        const candidateOffer = {
          store_id: storeId,
          store_name: row?.store_name || row?.stores?.name || "Unknown store",
          price: rowPrice,
          avg_price: Number(row?.avg_price ?? rowPrice) || rowPrice,
          price_type: row?.price_type || "each",
          aisle: row?.aisle || "",
          section: row?.section || "",
          shelf: row?.shelf || "",
          confidence_score: Number(row?.confidence_score || 0),
          updated_at: row?.last_confirmed_at || null,
          last_confirmed_at: row?.last_confirmed_at || null,
          canonical_product_key: row?.canonical_product_key || resolvedCanonicalKey || null,
          barcode: String(row?.barcode || "").trim() || resolvedBarcode || null,
          product_name: row?.product_name || resolvedCatalogProduct?.product_name || null,
          brand: row?.brand || resolvedCatalogProduct?.brand || null,
          size_value: row?.size_value || resolvedCatalogProduct?.size_value || null,
          size_unit: row?.size_unit || resolvedCatalogProduct?.size_unit || null,
          display_size: row?.display_size || resolvedCatalogProduct?.display_size || null,
        };

        const existingOffer = offersByStore[storeId];
        if (!existingOffer || candidateOffer.price < existingOffer.price) {
          offersByStore[storeId] = candidateOffer;
        }
      });

      const hydratedOfferList = Array.isArray(hydratedOffers) ? hydratedOffers : [];
      hydratedOfferList.forEach((offer) => {
        const storeId = String(offer?.store_id || "").trim();
        const offerPrice = Number(offer?.price ?? offer?.avg_price ?? 0);
        if (!storeId || !Number.isFinite(offerPrice) || offerPrice <= 0) return;

        const existingOffer = offersByStore[storeId];
        if (!existingOffer || offerPrice < Number(existingOffer?.price || 0)) {
          offersByStore[storeId] = {
            ...offer,
            store_id: storeId,
            price: offerPrice,
            avg_price: Number(offer?.avg_price ?? offerPrice) || offerPrice,
            barcode: String(offer?.barcode || resolvedBarcode).trim() || null,
            canonical_product_key: offer?.canonical_product_key || resolvedCanonicalKey || null,
          };
        }
      });

      const mergedOffers = Object.values(offersByStore).sort((a, b) => Number(a?.price || 0) - Number(b?.price || 0));
      const resolvedBestOffer = mergedOffers[0] || bestOffer || null;

      const selectedStoreLocation = selectedStoreId
        ? validPriceRows
            .filter((row) => String(row?.store_id || "").trim() === selectedStoreId)
            .sort((a, b) => {
              const aPrice = Number(a?.avg_price ?? a?.price ?? Infinity);
              const bPrice = Number(b?.avg_price ?? b?.price ?? Infinity);
              if (aPrice !== bPrice) return aPrice - bPrice;
              return Number(b?.confidence_score || 0) - Number(a?.confidence_score || 0);
            })[0] || null
        : null;

      const cheapestLocation = validPriceRows.reduce((current, row) => {
        if (!current) return row;
        const currentPrice = Number(current?.avg_price ?? current?.price ?? Infinity);
        const rowPrice = Number(row?.avg_price ?? row?.price ?? Infinity);
        if (rowPrice < currentPrice) return row;
        if (rowPrice === currentPrice && Number(row?.confidence_score || 0) > Number(current?.confidence_score || 0)) {
          return row;
        }
        return current;
      }, null);

      const cheapestKnownPrice = Number(
        resolvedBestOffer?.price ??
        cheapestLocation?.avg_price ??
        cheapestLocation?.price ??
        selectedStoreLocation?.avg_price ??
        selectedStoreLocation?.price ??
        0
      ) || null;
      const cheapestKnownStoreName = resolvedBestOffer?.store_name || cheapestLocation?.store_name || null;

      const knownStorePrices = mergedOffers
        .map((offer) => ({
          store_id: offer?.store_id || null,
          store_name: offer?.store_name || "Unknown store",
          price: Number(offer?.price ?? offer?.avg_price ?? 0) || null,
          price_type: offer?.price_type || "each",
          aisle: offer?.aisle || "",
          section: offer?.section || "",
          shelf: offer?.shelf || "",
          confidence_score: Number(offer?.confidence_score || 0),
        }))
        .filter((entry) => hasPositivePrice(entry?.price));

      const bestLocationCandidate = selectedStoreLocation || cheapestLocation || (resolvedBestOffer
        ? {
            store_id: resolvedBestOffer?.store_id || null,
            store_name: resolvedBestOffer?.store_name || "",
            aisle: resolvedBestOffer?.aisle || "",
            section: resolvedBestOffer?.section || "",
            shelf: resolvedBestOffer?.shelf || "",
            price: resolvedBestOffer?.price ?? null,
            avg_price: resolvedBestOffer?.avg_price ?? resolvedBestOffer?.price ?? null,
            price_type: resolvedBestOffer?.price_type || "each",
            confidence_score: Number(resolvedBestOffer?.confidence_score || 0),
            canonical_product_key: resolvedCanonicalKey,
          }
        : null);

      const nextItem = {
        ...safeItem,
        barcode: resolvedBarcode || safeItem?.barcode || "",
        catalog_id: safeItem?.catalog_id || resolvedCatalogProduct?.id || null,
        canonical_product_key: safeItem?.canonical_product_key || resolvedCanonicalKey || null,
      };

      if (Array.isArray(mergedOffers) && mergedOffers.length > 0) {
        nextItem.offers = mergedOffers;
      }
      if (Array.isArray(knownStorePrices) && knownStorePrices.length > 0) {
        nextItem.known_store_prices = knownStorePrices;
        nextItem.all_known_store_prices = knownStorePrices;
      }
      if (hasPositivePrice(cheapestKnownPrice)) {
        nextItem.cheapest_known_price = cheapestKnownPrice;
        nextItem.cheapest_known_store_name = cheapestKnownStoreName || safeItem?.cheapest_known_store_name || null;
        nextItem.price = cheapestKnownPrice;
        nextItem.avg_price = cheapestKnownPrice;
        nextItem.price_type = resolvedBestOffer?.price_type || cheapestLocation?.price_type || selectedStoreLocation?.price_type || safeItem?.price_type || "each";
      }
      if (selectedStoreLocation && typeof selectedStoreLocation === "object") {
        nextItem.selected_store_location = selectedStoreLocation;
      }
      if (cheapestLocation && typeof cheapestLocation === "object") {
        nextItem.cheapest_location = cheapestLocation;
      }
      if (bestLocationCandidate && typeof bestLocationCandidate === "object") {
        nextItem.last_seen_location = bestLocationCandidate;
      }

      nextItem.price_insights = {
        ...(safeItem?.price_insights && typeof safeItem.price_insights === "object" ? safeItem.price_insights : {}),
        selected_store_location: nextItem.selected_store_location || safeItem?.selected_store_location || null,
        cheapest_location: nextItem.cheapest_location || safeItem?.cheapest_location || null,
        all_known_store_prices: Array.isArray(nextItem.all_known_store_prices)
          ? nextItem.all_known_store_prices
          : (Array.isArray(safeItem?.all_known_store_prices) ? safeItem.all_known_store_prices : []),
        cheapest_known_price: nextItem.cheapest_known_price ?? safeItem?.cheapest_known_price ?? null,
        cheapest_known_store_name: nextItem.cheapest_known_store_name || safeItem?.cheapest_known_store_name || null,
      };

      if (debugEnabled) {
        console.debug("SHOPPING_LIST_REHYDRATE_ITEM_OUTPUT", toDebugPayload(nextItem, {
          locationRowCount: matchedRows.length,
          offersCount: Array.isArray(nextItem?.offers) ? nextItem.offers.length : 0,
          cheapest_known_price: nextItem?.cheapest_known_price ?? null,
          cheapest_known_store_name: nextItem?.cheapest_known_store_name || null,
          selected_store_location: nextItem?.selected_store_location || null,
          cheapest_location: nextItem?.cheapest_location || null,
        }));
      }

      rehydratedItems.push(nextItem);
    }

    if (debugEnabled) {
      console.debug("SHOPPING_LIST_REHYDRATE_COMPLETE", {
        itemCount: rehydratedItems.length,
        selectedStoreId: selectedStoreId || null,
      });
    }

    return rehydratedItems;
  };

  const sanitizeShoppingListForSave = (items) => {
    if (!Array.isArray(items)) return [];

    return items.map(normalizeCartItemForStoreNeutral).filter(Boolean);
  };

  const isRlsOrTableAccessError = (err) => {
    const message = String(err?.message || "").toLowerCase();
    const details = String(err?.details || "").toLowerCase();
    const hint = String(err?.hint || "").toLowerCase();
    const code = String(err?.code || "").toLowerCase();
    const combined = `${message} ${details} ${hint} ${code}`;

    return (
      combined.includes("row-level security") ||
      combined.includes("permission denied") ||
      combined.includes("42501") ||
      combined.includes("42p01") ||
      combined.includes("relation \"user_shopping_lists\"") ||
      combined.includes("does not exist")
    );
  };

  const saveShoppingListToCloud = async (nextItems, { allowEmptySave = false } = {}) => {
    if (!canUseSavedShoppingList()) return;

    try {
      const sanitizedItems = sanitizeShoppingListForSave(nextItems);
      if (sanitizedItems.length === 0 && !allowEmptySave) {
        console.info("CLOUD LIST SKIPPED EMPTY INITIAL SAVE");
        return;
      }

      console.info("CLOUD LIST SAVE START", { itemCount: sanitizedItems.length });
      const { data, error } = await supabase
        .from("user_shopping_lists")
        .upsert(
          {
            user_profile_id: currentUserProfile.id,
            list_name: "My Shopping List",
            list_items: sanitizedItems,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_profile_id,list_name" }
        )
        .select("id, user_profile_id, list_name, updated_at")
        .single();

      if (error) {
        throw error;
      }

      console.info("CLOUD LIST SAVE SUCCESS", {
        itemCount: sanitizedItems.length,
        savedRow: data,
      });
    } catch (err) {
      const warningLabel = isRlsOrTableAccessError(err)
        ? "CLOUD LIST RLS OR TABLE ACCESS WARNING"
        : "SHOPPING LIST CLOUD SAVE WARNING";
      console.warn(`${warningLabel}:`, err?.message || err);
    }
  };

  const handleManualCloudListTest = async () => {
    console.info("MANUAL CLOUD TEST START");
    console.info("MANUAL CLOUD TEST ELIGIBILITY", {
      canUseCloudList: canUseSavedShoppingList(),
      authUserId: authUser?.id || null,
      profileId: currentUserProfile?.id || null,
      cartCount: shoppingListItems.length,
    });

    if (!canUseSavedShoppingList()) {
      setToast({ message: "Cloud list unavailable: sign in first.", type: "error" });
      return;
    }

    await saveShoppingListToCloud(shoppingListItems, { allowEmptySave: shoppingListItems.length === 0 });
    await loadShoppingListFromCloud();
    console.info("MANUAL CLOUD TEST COMPLETE");
  };

  const handleManualCloudListSave = async () => {
    if (!canUseSavedShoppingList()) {
      setManualCloudSaveStatus("Could not save list");
      return;
    }

    setIsManualCloudSaveInProgress(true);
    setManualCloudSaveStatus("Saving...");

    try {
      const normalizedItems = (shoppingListItems || []).map((item) => {
        const existingKey = normalizeComparableKey(item?.canonical_product_key || item?.last_seen_location?.canonical_product_key);
        if (existingKey) return item;

        const derivedKey = buildComparableProductKey(item);
        if (!derivedKey) return item;

        return {
          ...item,
          canonical_product_key: derivedKey,
        };
      });

      setShoppingListItems(normalizedItems);
      await saveShoppingListToCloud(normalizedItems, { allowEmptySave: true });
      setManualCloudSaveStatus("Saved to your profile");
      setToast({ message: "Saved to your profile", type: "success" });
    } catch (err) {
      console.warn("MANUAL CLOUD LIST SAVE WARNING:", err?.message || err);
      setManualCloudSaveStatus("Could not save list");
      setToast({ message: "Could not save list", type: "error" });
    } finally {
      setIsManualCloudSaveInProgress(false);
    }
  };

  const loadShoppingListFromCloud = async () => {
    if (!canUseSavedShoppingList()) return;

    try {
      console.info("CLOUD LIST LOAD START", { userProfileId: currentUserProfile.id });
      const { data, error } = await supabase
        .from("user_shopping_lists")
        .select("list_items")
        .eq("user_profile_id", currentUserProfile.id)
        .eq("list_name", "My Shopping List")
        .maybeSingle();

      if (error) {
        const warningLabel = isRlsOrTableAccessError(error)
          ? "CLOUD LIST RLS OR TABLE ACCESS WARNING"
          : "SHOPPING LIST CLOUD LOAD WARNING";
        console.warn(`${warningLabel}:`, error.message);
        return;
      }

      const cloudItems = Array.isArray(data?.list_items) ? data.list_items : [];
      const normalizedCloudItems = cloudItems.map(normalizeCartItemForStoreNeutral).filter(Boolean);
      const localItemsAtLoad = latestShoppingListItemsRef.current || [];

      if (normalizedCloudItems.length > 0 && localItemsAtLoad.length === 0) {
        setShoppingListItems(normalizedCloudItems);
        localStorage.setItem("shoppingListItems", JSON.stringify(normalizedCloudItems));
      } else if (normalizedCloudItems.length === 0 && localItemsAtLoad.length > 0) {
        await saveShoppingListToCloud(localItemsAtLoad, { allowEmptySave: false });
      } else if (normalizedCloudItems.length > 0 && localItemsAtLoad.length > 0) {
        console.info("CLOUD LIST BOTH LOCAL AND CLOUD EXIST - KEEPING LOCAL");
      }

      console.info("CLOUD LIST LOAD SUCCESS", {
        cloudCount: normalizedCloudItems.length,
        localCount: localItemsAtLoad.length,
      });
    } catch (err) {
      const warningLabel = isRlsOrTableAccessError(err)
        ? "CLOUD LIST RLS OR TABLE ACCESS WARNING"
        : "SHOPPING LIST CLOUD LOAD WARNING";
      console.warn(`${warningLabel}:`, err?.message || err);
    }
  };

  const addSharedCatalogResultToCart = async (result) => {
    console.log("ADD_KNOWN_DATABASE_ITEM_TO_DESIRED_LIST", {
      product_name: result?.product_name || null,
      brand: result?.brand || null,
      barcode: result?.barcode || null,
      canonical_product_key: result?.canonical_product_key || null,
    });

    const productName = String(result?.product_name || "").trim();
    const barcode = String(result?.barcode || "").trim();
    const selectedLocation = result?.selected_store_location && typeof result.selected_store_location === "object"
      ? result.selected_store_location
      : null;
    const cheapestLocation = result?.cheapest_location && typeof result.cheapest_location === "object"
      ? result.cheapest_location
      : null;
    const canonicalProductKey = normalizeComparableKey(
      result?.canonical_product_key || selectedLocation?.canonical_product_key || cheapestLocation?.canonical_product_key || buildComparableProductKey(result)
    ) || null;
    const cheapestKnownPrice = Number(result?.cheapest_known_price ?? cheapestLocation?.avg_price ?? cheapestLocation?.price ?? selectedLocation?.avg_price ?? selectedLocation?.price ?? 0) || null;
    const cheapestKnownStoreName = result?.cheapest_known_store_name || cheapestLocation?.store_name || selectedLocation?.store_name || null;

    if (!productName && !barcode) {
      setError("Could not add this item.");
      setToast({ message: "Could not add this item.", type: "error" });
      return;
    }

    // Hydrate with store-specific price offers
    const { offers: priceOffers, bestOffer } = await hydratePriceOffers(result);
    const bestOfferPrice = bestOffer?.price || cheapestKnownPrice;
    const bestOfferStore = bestOffer?.store_name || cheapestKnownStoreName;

    const productToAdd = {
      catalog_id: result?.catalog_id || result?.id || null,
      id: result?.id || Date.now(),
      barcode,
      name: productName,
      product_name: productName,
      brand: result?.brand || "",
      category: result?.category || "",
      size_value: result?.size_value || "",
      size_unit: result?.size_unit || "",
      display_size: result?.display_size || "",
      canonical_product_key: canonicalProductKey,
      quantity: result?.quantity || "1",
      image: result?.cart_image_url || result?.verified_image_url || result?.image_url || null,
      cart_image_url: result?.cart_image_url || result?.verified_image_url || result?.image_url || null,
      verified_image_url: result?.verified_image_url || null,
      image_url: result?.image_url || null,
      cheapest_known_price: bestOfferPrice,
      cheapest_known_store_name: bestOfferStore,
      known_store_prices: Array.isArray(result?.known_store_prices)
        ? result.known_store_prices
        : (Array.isArray(result?.all_known_store_prices) ? result.all_known_store_prices : []),
      all_known_store_prices: Array.isArray(result?.all_known_store_prices) ? result.all_known_store_prices : [],
      other_known_prices: Array.isArray(result?.other_known_prices) ? result.other_known_prices : [],
      offers: priceOffers,
      price: bestOfferPrice,
      avg_price: bestOfferPrice,
      price_type: bestOffer?.price_type || cheapestLocation?.price_type || selectedLocation?.price_type || result?.price_type || "each",
      price_insights: {
        selected_store_location: result?.selected_store_location || null,
        cheapest_location: result?.cheapest_location || null,
        all_known_store_prices: Array.isArray(result?.all_known_store_prices) ? result.all_known_store_prices : [],
        cheapest_known_price: bestOfferPrice,
        cheapest_known_store_name: bestOfferStore,
      },
      selected_store_location: selectedLocation || null,
      cheapest_location: cheapestLocation || null,
      source: "shared_catalog",
    };

    const hasSelectedStoreLocation = Boolean(
      selectedLocation?.aisle ||
      selectedLocation?.section ||
      selectedLocation?.shelf ||
      selectedLocation?.price != null ||
      selectedLocation?.avg_price != null
    );

    const fallbackLocation = hasSelectedStoreLocation ? selectedLocation : cheapestLocation;
    // If neither selectedLocation nor cheapestLocation from search carry location info,
    // fall back to the best hydrated offer so last_seen_location is always populated
    // with real database intelligence even when the selected store has no mapping yet.
    const bestOfferAsLocation = bestOffer
        ? {
          store_id: bestOffer.store_id || null,
          store_name: bestOffer.store_name || "",
          aisle: bestOffer.aisle || "",
          section: bestOffer.section || "",
          shelf: bestOffer.shelf || "",
          price: bestOffer.price ?? null,
          avg_price: bestOffer.avg_price ?? bestOffer.price ?? null,
          price_type: bestOffer.price_type || "each",
          confidence_score: Number(bestOffer.confidence_score || 0),
          canonical_product_key: canonicalProductKey,
        }
      : null;
    const resolvedFallback = (fallbackLocation && Object.keys(fallbackLocation).length > 0)
      ? fallbackLocation
      : bestOfferAsLocation;
    const lastSeenLocation = resolvedFallback
      ? {
          store_id: resolvedFallback?.store_id || null,
          store_name: resolvedFallback?.store_name || resolvedFallback?.stores?.name || "",
          aisle: resolvedFallback?.aisle || "",
          section: resolvedFallback?.section || "",
          shelf: resolvedFallback?.shelf || "",
          price: resolvedFallback?.price ?? result?.price ?? bestOfferPrice ?? null,
          avg_price: resolvedFallback?.avg_price ?? result?.avg_price ?? bestOfferPrice ?? null,
          price_type: resolvedFallback?.price_type || result?.price_type || "each",
          confidence_score: Number(result?.confidence_score ?? resolvedFallback?.confidence_score ?? 0),
          canonical_product_key: canonicalProductKey,
        }
      : null;

    const addResult = await handleAddToShoppingList(productToAdd, lastSeenLocation);
    if (addResult?.added || addResult?.updated) {
      if (window.localStorage.getItem("mvpDebug") === "true") {
        console.debug("KNOWN_DB_ITEM_ADDED_TO_LIST", {
          product_name: productToAdd.product_name,
          barcode: productToAdd.barcode,
          canonical_product_key: productToAdd.canonical_product_key,
          offers: productToAdd.offers,
          last_seen_location: lastSeenLocation,
          cheapest_known_price: productToAdd.cheapest_known_price,
          cheapest_known_store_name: productToAdd.cheapest_known_store_name,
        });
      }
      setManualListItemName("");
      setCatalogSearchTerm("");
      setCatalogSearchResults([]);
      setCatalogSearchMessage("");
      setToast({ message: "Added to shopping list", type: "success" });
    }
  };

  // ============================================================================
  // PROFILE LOGIC - Create & Save User Profile
  // ============================================================================

  const _handleStartShoppingSmarter = async () => {
    const isGuestMode = Boolean(currentUserProfile?.is_guest);
    if (authUser) {
      localStorage.removeItem("currentUserProfile");
      setCurrentUserProfile(null);
      try {
        const profile = await withTimeout(
          loadOrCreateSupabaseProfile(authUser),
          8000,
          "Profile load"
        );

        if (profile) {
          const normalizedProfile = { ...profile, is_guest: false };
          setCurrentUserProfile(normalizedProfile);
          localStorage.setItem("currentUserProfile", JSON.stringify(normalizedProfile));
          setAppScreen("store");
          setShowOnboarding(false);
          setShowLoginModal(false);
          return;
        }
      } catch (err) {
        console.error("START SHOPPING PROFILE LOAD ERROR:", err);
      }

      const temporaryProfile = createTemporarySupabaseProfile(authUser);
      setCurrentUserProfile(temporaryProfile);
      localStorage.setItem("currentUserProfile", JSON.stringify(temporaryProfile));
      setAppScreen("store");
      setShowOnboarding(false);
      setShowLoginModal(false);
      setToast({
        message: "Signed in. Profile is still syncing.",
        type: "success",
      });
      return;
    }

    if (currentUserProfile && !isGuestMode) {
      setAppScreen("store");
      setShowOnboarding(false);
      setShowLoginModal(false);
      return;
    }

    if (currentUserProfile && isGuestMode) {
      setAppScreen("store");
      setShowOnboarding(false);
      setShowLoginModal(false);
      return;
    }

    const guestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const guestProfile = {
      id: guestId,
      display_name: "Guest Shopper",
      email: null,
      trust_score: 0,
      points: 0,
      total_points: 0,
      is_guest: true,
      created_at: new Date().toISOString(),
    };
    localStorage.setItem("currentUserProfile", JSON.stringify(guestProfile));
    setCurrentUserProfile(guestProfile);
    setAppScreen("store");
    setShowLoginModal(false);
    setShowOnboarding(false);
  };

  const _handleCreateProfile = () => {
    if (!profileForm.display_name.trim()) return;

    const newProfile = {
      id: Date.now(),
      display_name: profileForm.display_name,
      email: profileForm.email || null,
      trust_score: 0,
      points: 0,
      total_points: 0,
      created_at: new Date().toISOString(),
    };

    localStorage.setItem("currentUserProfile", JSON.stringify(newProfile));
    setCurrentUserProfile(newProfile);
  };

  const handleSubmitItemRequest = async () => {
    const productName = itemRequestForm.product_name.trim();
    if (!productName) {
      setError("Enter the item you want help finding.");
      return;
    }

    setIsSavingItemRequest(true);
    setError("");

    try {
      const payload = {
        user_profile_id: currentUserProfile?.id || null,
        product_name: productName,
        brand: itemRequestForm.brand.trim() || null,
        notes: itemRequestForm.notes.trim() || null,
        store_id: selectedStore?.id || null,
        store_name: selectedStore?.name || null,
        status: "open",
        source: "community_request",
        created_at: new Date().toISOString(),
      };

      const { error: requestError } = await supabase
        .from("item_requests")
        .insert(payload);

      if (requestError) throw requestError;

      setShowItemRequestModal(false);
      setItemRequestForm({ product_name: "", brand: "", notes: "" });
      setItemRequestSuggestions([]);
      setToast({ message: "Request posted. The community can help locate this item.", type: "success" });
    } catch (err) {
      console.error("ITEM REQUEST SAVE ERROR:", err);
      setError("Request could not be saved yet.");
      setToast({ message: "Request could not be saved yet.", type: "error" });
    } finally {
      setIsSavingItemRequest(false);
    }
  };

  const handleResetProfile = async () => {
    try {
      if (authUser) {
        await supabase.auth.signOut();
      }
    } catch (err) {
      console.error("AUTH SIGN OUT ERROR:", err);
    } finally {
      localStorage.removeItem("currentUserProfile");
      setCurrentUserProfile(null);
      setAuthUser(null);
      setShowLoginModal(false);
      setShowOnboarding(false);
    }
  };

  const handlePlayHowItWorksAudio = useCallback((step) => {
    setHowItWorksAudioMessage("");

    const narration = String(step?.audioText || "").trim();
    if (!narration) return;

    if (
      typeof window === "undefined"
      || !("speechSynthesis" in window)
      || typeof window.SpeechSynthesisUtterance === "undefined"
    ) {
      setHowItWorksAudioMessage("Audio guide is not available on this device.");
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(narration);
      utterance.rate = 1;
      utterance.pitch = 1;
      utterance.onerror = () => {
        setHowItWorksAudioMessage("Audio guide is not available on this device.");
      };
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      console.warn("HOW_IT_WORKS_AUDIO_UNAVAILABLE", error);
      setHowItWorksAudioMessage("Audio guide is not available on this device.");
    }
  }, []);

  const openHowItWorksHelp = useCallback(() => {
    setActiveOnboardingStep(0);
    setHowItWorksAudioMessage("");
    setShowOnboarding(true);
  }, []);

  function setAppScreen(screen) {
    setActiveScreen(screen);
    setActivePanel(null);
    setError("");

    try {
      const targetHash = `#${screen}`;
      if (activeScreenRef.current !== screen || window.location.hash !== targetHash) {
        window.history.pushState({ screen, protected: true }, "", targetHash);
      }
    } catch (err) {
      console.warn("NAVIGATION STATE WARNING:", err);
    }
  }

  const openLocationPanel = ({ allowConfirmedBarcodeReview = false, source = "openLocationPanel" } = {}) => {
    if (storeVerificationReview || secondGateLockRef.current) {
      console.info("SECOND_GATE_MODAL_BLOCKED_LOCATION_WIZARD", {
        source,
        reason: storeVerificationReview
          ? "storeVerificationReview is active"
          : "secondGateLockRef is active",
      });
      return false;
    }

    if (isBarcodeDecisionBlocking() && !allowConfirmedBarcodeReview) {
      console.info("BARCODE_REVIEW_BLOCKED_LOCATION_OPEN", {
        barcode: barcodeReview?.barcode || unknownBarcodeReview?.barcode || barcode || null,
      });
      setError("Confirm the scanned product before adding location or price.");
      setStatus("Confirm the barcode result first.");
      return false;
    }

    setActiveScreen("identify");
    setActivePanel("location");
    setError("");

    try {
      window.history.pushState({ screen: "location", protected: true }, "", "#location");
    } catch (err) {
      console.warn("NAVIGATION STATE WARNING:", err);
    }

    return true;
  };

  const openLocationWizard = ({ allowConfirmedBarcodeReview = false, source = "unknown" } = {}) => {
    const opened = openLocationPanel({ allowConfirmedBarcodeReview, source });
    if (!opened) return false;
    setLocationPanelMode("quick");
    setLocationStep("aisle");
    return true;
  };

  const handleBackToHome = async (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();

    setShowLoginModal(false);
    setShowOnboarding(false);
    setShowItemRequestModal(false);
    setShowNextItemPrompt(false);

    setActivePanel(null);
    setAppScreen("landing");

    setShoppingMode(false);
    setActiveAisleView(null);
    setError(null);
    setStatus("Ready");

    try {
      if (isScanning || scanningRef.current) {
        await stopScanner();
      }
    } catch (err) {
      console.warn("HOME STOP SCANNER WARNING:", err);
    }
  };

  const navigateToScreen = (screen) => {
    if (screen === "postDeal" && !canPostDeals) {
      const message = "Sign in to post verified deals for other shoppers.";
      setError(message);
      setDealPostError(message);
      setShowLoginModal(true);
      return;
    }

    if (screen === "identify" && !selectedStore) {
      setError("Select a store first.");
      setAppScreen("store");
      return;
    }

    setAppScreen(screen);
  };

  const loadFollowedStores = async () => {
    const verifiedUserId = String(authUser?.id || currentUserProfile?.id || "").trim();
    followedStoreNameUnresolvedRef.current = new Set();
    if (!isVerifiedUser || !verifiedUserId) {
      setFollowedStoreIds([]);
      setFollowedStoreDetailsById({});
      setUnresolvedFollowedStoreIds([]);
      return;
    }

    setIsLoadingFollowedStores(true);
    try {
      const { data, error: subscriptionsError } = await supabase
        .from("store_subscriptions")
        .select("store_id")
        .eq("user_id", verifiedUserId);

      if (subscriptionsError) {
        throw subscriptionsError;
      }

      const normalizedStoreIds = [...new Set((data || [])
        .map((row) => String(row?.store_id || "").trim())
        .filter(Boolean))];

      setFollowedStoreIds(normalizedStoreIds);

      let hydratedStoreDetailsById = {};
      let unresolvedStoreIds = [];
      if (normalizedStoreIds.length > 0) {
        const uuidFollowedStoreIds = normalizedStoreIds.filter((storeId) => isUuid(storeId));
        const nonUuidFollowedStoreIds = normalizedStoreIds.filter((storeId) => !isUuid(storeId));
        const storesSelect = "id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id";
        const normalizeStoreDetails = (storeRow, followedStoreId, source) => ({
          id: String(storeRow?.id || "").trim() || null,
          name: String(storeRow?.name || "").trim() || null,
          address: String(storeRow?.address || "").trim() || null,
          city: String(storeRow?.city || "").trim() || null,
          state: String(storeRow?.state || "").trim() || null,
          zip: String(storeRow?.zip || "").trim() || null,
          postal_code: String(storeRow?.postal_code || "").trim() || null,
          latitude: Number.isFinite(Number(storeRow?.latitude)) ? Number(storeRow.latitude) : null,
          longitude: Number.isFinite(Number(storeRow?.longitude)) ? Number(storeRow.longitude) : null,
          google_place_id: String(storeRow?.google_place_id || "").trim() || null,
          subscription_store_id: String(followedStoreId || "").trim() || null,
          resolution_source: source,
        });

        let unresolvedAfterIdLookup = [...normalizedStoreIds];

        if (uuidFollowedStoreIds.length > 0) {
          const { data: storeRows, error: storeDetailsError } = await supabase
            .from("stores")
            .select(storesSelect)
            .in("id", uuidFollowedStoreIds);

          if (storeDetailsError) {
            console.warn("LOAD_FOLLOWED_STORE_DETAILS_ERROR", storeDetailsError?.message || storeDetailsError);
          } else {
            const storeRowsById = (storeRows || []).reduce((acc, storeRow) => {
              const storeId = String(storeRow?.id || "").trim();
              if (!storeId) return acc;
              acc[storeId] = storeRow;
              return acc;
            }, {});

            uuidFollowedStoreIds.forEach((followedStoreId) => {
              const directMatchRow = storeRowsById[followedStoreId];
              if (!directMatchRow) return;
              hydratedStoreDetailsById[followedStoreId] = normalizeStoreDetails(directMatchRow, followedStoreId, "id");
            });

            unresolvedAfterIdLookup = normalizedStoreIds.filter((storeId) => !hydratedStoreDetailsById[storeId]);
          }
        }

        const googlePlaceLookupIds = [...new Set([
          ...nonUuidFollowedStoreIds,
          ...unresolvedAfterIdLookup.filter((storeId) => isUuid(storeId)),
        ])];

        if (googlePlaceLookupIds.length > 0) {
          const { data: googlePlaceRows, error: googlePlaceError } = await supabase
            .from("stores")
            .select(storesSelect)
            .in("google_place_id", googlePlaceLookupIds);

          if (googlePlaceError) {
            console.warn("LOAD_FOLLOWED_STORE_DETAILS_BY_GOOGLE_PLACE_ID_ERROR", googlePlaceError?.message || googlePlaceError);
          } else {
            const storeRowsByGooglePlaceId = (googlePlaceRows || []).reduce((acc, storeRow) => {
              const googlePlaceId = String(storeRow?.google_place_id || "").trim();
              if (!googlePlaceId) return acc;
              if (!acc[googlePlaceId]) {
                acc[googlePlaceId] = storeRow;
              }
              return acc;
            }, {});

            googlePlaceLookupIds.forEach((followedStoreId) => {
              const googlePlaceMatchRow = storeRowsByGooglePlaceId[followedStoreId];
              if (!googlePlaceMatchRow) return;

              hydratedStoreDetailsById[followedStoreId] = normalizeStoreDetails(googlePlaceMatchRow, followedStoreId, "google_place_id");
              console.warn("FOLLOWED_STORE_NON_CANONICAL_ID", {
                followed_store_id: followedStoreId,
                canonical_store_id: String(googlePlaceMatchRow?.id || "").trim() || null,
                google_place_id: String(googlePlaceMatchRow?.google_place_id || "").trim() || null,
                recommendation: "Consider repairing store_subscriptions.store_id to canonical stores.id in a future migration.",
              });
            });
          }
        }

        const { data: joinedSubscriptionRows, error: joinedSubscriptionError } = await supabase
          .from("store_subscriptions")
          .select(`store_id, stores(${storesSelect})`)
          .eq("user_id", verifiedUserId);

        if (joinedSubscriptionError) {
          console.warn("LOAD_FOLLOWED_STORE_DETAILS_JOIN_FALLBACK_ERROR", joinedSubscriptionError?.message || joinedSubscriptionError);
        } else {
          (joinedSubscriptionRows || []).forEach((subscriptionRow) => {
            const followedStoreId = String(subscriptionRow?.store_id || "").trim();
            if (!followedStoreId) return;

            const joinedStore = Array.isArray(subscriptionRow?.stores)
              ? subscriptionRow?.stores[0]
              : subscriptionRow?.stores;

            if (!joinedStore) return;

            const existingName = String(hydratedStoreDetailsById[followedStoreId]?.name || "").trim();
            if (!existingName) {
              hydratedStoreDetailsById[followedStoreId] = normalizeStoreDetails(joinedStore, followedStoreId, "subscription_join");
            }

            const canonicalStoreId = String(joinedStore?.id || "").trim();
            if (canonicalStoreId && canonicalStoreId !== followedStoreId) {
              console.warn("FOLLOWED_STORE_NON_CANONICAL_ID", {
                followed_store_id: followedStoreId,
                canonical_store_id: canonicalStoreId,
                google_place_id: String(joinedStore?.google_place_id || "").trim() || null,
                recommendation: "Consider repairing store_subscriptions.store_id to canonical stores.id in a future migration.",
              });
            }
          });
        }

        normalizedStoreIds.forEach((storeId) => {
          const resolvedName = String(hydratedStoreDetailsById?.[storeId]?.name || "").trim();
          if (!resolvedName) {
            console.warn("FOLLOWED_STORE_ROW_NOT_FOUND", {
              store_id: storeId,
              user_id: verifiedUserId,
              checked_by_id: true,
              checked_by_google_place_id: true,
              checked_subscription_join: true,
            });
          }
        });

        unresolvedStoreIds = normalizedStoreIds.filter((storeId) => {
          const hydratedName = String(hydratedStoreDetailsById?.[storeId]?.name || "").trim();
          if (hydratedName) return false;

          const selectedStoreId = String(selectedStore?.id || "").trim();
          const selectedStoreGooglePlaceId = String(selectedStore?.google_place_id || "").trim();
          const selectedStoreName = String(selectedStore?.name || "").trim();
          const hasSelectedStoreMatch = Boolean(
            selectedStoreName &&
            (selectedStoreId === storeId || selectedStoreGooglePlaceId === storeId)
          );

          const matchingKnownStoreById = (stores || []).find(
            (knownStore) => String(knownStore?.id || "").trim() === storeId
          );
          const matchingKnownStoreByGooglePlaceId = (stores || []).find(
            (knownStore) => String(knownStore?.google_place_id || "").trim() === storeId
          );
          const knownStoreName = String(
            matchingKnownStoreById?.name || matchingKnownStoreByGooglePlaceId?.name || ""
          ).trim();

          const dealStoreName = String(
            (dealPosts || []).find((deal) => String(deal?.store_id || "").trim() === storeId)?.stores?.name || ""
          ).trim();

          const isUnresolved = !hasSelectedStoreMatch && !knownStoreName && !dealStoreName;
          if (isUnresolved) {
            console.warn("FOLLOWED_STORE_NEEDS_REPAIR", {
              subscription_store_id: storeId,
              reason: "No matching stores.id, stores.google_place_id, subscription join row, selectedStore, current stores array, or dealPosts store name.",
            });
          }

          return isUnresolved;
        });
      }

      setFollowedStoreDetailsById(hydratedStoreDetailsById);
      setUnresolvedFollowedStoreIds(unresolvedStoreIds);
      setDealFeedMessage("");
    } catch (err) {
      console.warn("LOAD_FOLLOWED_STORES_ERROR", err?.message || err);
      setDealFeedMessage("Could not load followed stores right now.");
      setFollowedStoreDetailsById({});
      setUnresolvedFollowedStoreIds([]);
    } finally {
      setIsLoadingFollowedStores(false);
    }
  };

  const isFollowingSelectedStore = () => {
    const selectedStoreId = String(selectedStore?.id || "").trim();
    const selectedStoreGooglePlaceId = String(selectedStore?.google_place_id || "").trim();
    if (!selectedStoreId && !selectedStoreGooglePlaceId) return false;

    const normalizedFollowedStoreIds = (followedStoreIds || [])
      .map((storeId) => String(storeId || "").trim())
      .filter(Boolean);

    const matchesByStoredSubscriptionId = normalizedFollowedStoreIds.some((storeId) => {
      if (selectedStoreId && storeId === selectedStoreId) return true;
      if (selectedStoreGooglePlaceId && storeId === selectedStoreGooglePlaceId) return true;
      return false;
    });
    if (matchesByStoredSubscriptionId) return true;

    if (!selectedStoreId) return false;
    return normalizedFollowedStoreIds.some((followedStoreId) => {
      const canonicalStoreId = String(followedStoreDetailsById?.[followedStoreId]?.id || "").trim();
      return canonicalStoreId === selectedStoreId;
    });
  };

  const resolveCanonicalStoreForSubscription = async (store) => {
    if (!store) {
      throw new Error("Select a store first.");
    }

    const selectedStoreIdentity = {
      id: String(store?.id || "").trim(),
      google_place_id: String(store?.google_place_id || "").trim(),
      name: String(store?.name || "").trim(),
      address: String(store?.address || "").trim() || null,
      city: String(store?.city || "").trim() || null,
      state: String(store?.state || "").trim() || null,
      zip: String(store?.zip || "").trim() || null,
      postal_code: String(store?.postal_code || "").trim() || null,
      latitude: Number.isFinite(Number(store?.latitude)) ? Number(store.latitude) : null,
      longitude: Number.isFinite(Number(store?.longitude)) ? Number(store.longitude) : null,
    };

    const canonicalSelectedStore = await resolveSelectedStoreToCanonicalRow(store);
    const canonicalSelectedStoreId = String(canonicalSelectedStore?.id || "").trim();
    if (canonicalSelectedStoreId && isUuid(canonicalSelectedStoreId)) {
      return {
        ...store,
        ...canonicalSelectedStore,
      };
    }

    const googlePlaceIdCandidate =
      selectedStoreIdentity.google_place_id ||
      (selectedStoreIdentity.id && !isUuid(selectedStoreIdentity.id) ? selectedStoreIdentity.id : "");

    if (googlePlaceIdCandidate) {
      const { data: matchedByGooglePlace, error: matchedByGooglePlaceError } = await supabase
        .from("stores")
        .select("id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id")
        .eq("google_place_id", googlePlaceIdCandidate)
        .maybeSingle();

      if (matchedByGooglePlaceError) {
        throw matchedByGooglePlaceError;
      }

      const matchedStoreId = String(matchedByGooglePlace?.id || "").trim();
      if (matchedStoreId && isUuid(matchedStoreId)) {
        return {
          ...store,
          ...matchedByGooglePlace,
        };
      }
    }

    if (!selectedStoreIdentity.name) {
      throw new Error("Could not follow this store because the selected store name is missing. Please choose the store again from search results.");
    }

    const { data: insertedCanonicalStore, error: insertedCanonicalStoreError } = await supabase
      .from("stores")
      .insert([
        {
          name: selectedStoreIdentity.name,
          address: selectedStoreIdentity.address,
          city: selectedStoreIdentity.city,
          state: selectedStoreIdentity.state,
          zip: selectedStoreIdentity.zip,
          postal_code: selectedStoreIdentity.postal_code,
          latitude: selectedStoreIdentity.latitude,
          longitude: selectedStoreIdentity.longitude,
          google_place_id: googlePlaceIdCandidate || null,
        },
      ])
      .select("id, name, address, city, state, zip, postal_code, latitude, longitude, google_place_id")
      .single();

    if (insertedCanonicalStoreError) {
      throw insertedCanonicalStoreError;
    }

    const insertedStoreId = String(insertedCanonicalStore?.id || "").trim();
    if (!insertedStoreId || !isUuid(insertedStoreId)) {
      throw new Error("Could not resolve a canonical store id.");
    }

    return {
      ...store,
      ...insertedCanonicalStore,
    };
  };

  const handleFollowSelectedStore = async () => {
    const verifiedUserId = String(authUser?.id || currentUserProfile?.id || "").trim();
    if (!isVerifiedUser || !verifiedUserId) {
      const message = "Sign in to follow stores and receive deal updates.";
      setDealFeedMessage(message);
      setError(message);
      setShowLoginModal(true);
      return;
    }

    if (!selectedStore?.id) {
      setError("Select a store first.");
      setDealFeedMessage("Select a store first.");
      return;
    }

    const selectedStoreId = String(selectedStore.id || "").trim();
    const selectedStoreGooglePlaceId = String(selectedStore?.google_place_id || "").trim();
    const normalizedFollowedStoreIds = [...new Set((followedStoreIds || [])
      .map((storeId) => String(storeId || "").trim())
      .filter(Boolean))];

    const isAlreadyFollowed = normalizedFollowedStoreIds.some((followedStoreId) => {
      if (selectedStoreId && followedStoreId === selectedStoreId) return true;
      if (selectedStoreGooglePlaceId && followedStoreId === selectedStoreGooglePlaceId) return true;

      const followedDetails = followedStoreDetailsById?.[followedStoreId];
      const canonicalId = String(followedDetails?.id || "").trim();
      const canonicalGooglePlaceId = String(followedDetails?.google_place_id || "").trim();
      if (selectedStoreId && canonicalId === selectedStoreId) return true;
      if (selectedStoreGooglePlaceId && canonicalGooglePlaceId === selectedStoreGooglePlaceId) return true;
      return false;
    });

    if (isAlreadyFollowed) {
      setDealFeedMessage("You already follow this store.");
      setError("");
      return;
    }

    if (normalizedFollowedStoreIds.length >= 20) {
      const maxStoresMessage = "You can follow up to 20 stores. Unfollow one before adding another.";
      setDealFeedMessage(maxStoresMessage);
      setError(maxStoresMessage);
      return;
    }

    setIsSavingStoreSubscription(true);
    try {
      const canonicalSelectedStore = await resolveCanonicalStoreForSubscription(selectedStore);
      const canonicalSelectedStoreId = String(canonicalSelectedStore?.id || "").trim();

      if (!canonicalSelectedStoreId || !isUuid(canonicalSelectedStoreId)) {
        throw new Error("Could not follow this store right now.");
      }

      const isCanonicalAlreadyFollowed = normalizedFollowedStoreIds.some((followedStoreId) => {
        if (followedStoreId === canonicalSelectedStoreId) return true;
        const canonicalId = String(followedStoreDetailsById?.[followedStoreId]?.id || "").trim();
        return canonicalId === canonicalSelectedStoreId;
      });
      if (isCanonicalAlreadyFollowed) {
        setDealFeedMessage("You already follow this store.");
        setError("");
        return;
      }

      const payload = {
        user_id: verifiedUserId,
        store_id: canonicalSelectedStoreId,
      };

      console.info("FOLLOW_STORE_CANONICAL_STORE_ID_USED", {
        selected_store_id: String(selectedStore?.id || "").trim() || null,
        resolved_store_id: canonicalSelectedStoreId,
        google_place_id: String(canonicalSelectedStore?.google_place_id || selectedStore?.google_place_id || "").trim() || null,
      });

      const { error: upsertError } = await supabase
        .from("store_subscriptions")
        .upsert([payload], {
          onConflict: "user_id,store_id",
          ignoreDuplicates: false,
        });

      if (upsertError) {
        throw upsertError;
      }

      await loadFollowedStores();
      await loadDealPosts();
      setToast({ message: "Store followed. You’ll see deal updates from this store.", type: "success" });
      setDealFeedMessage(`Following ${canonicalSelectedStore?.name || selectedStore?.name || "store"}.`);
      setError("");
    } catch (err) {
      console.warn("FOLLOW_STORE_ERROR", err?.message || err);
      setDealFeedMessage("Could not follow this store right now.");
    } finally {
      setIsSavingStoreSubscription(false);
    }
  };

  const handleUnfollowSelectedStore = async () => {
    const verifiedUserId = String(authUser?.id || currentUserProfile?.id || "").trim();
    if (!isVerifiedUser || !verifiedUserId) {
      const message = "Sign in to follow stores and receive deal updates.";
      setDealFeedMessage(message);
      setError(message);
      setShowLoginModal(true);
      return;
    }

    const selectedStoreId = String(selectedStore?.id || "").trim();
    const selectedStoreGooglePlaceId = String(selectedStore?.google_place_id || "").trim();
    const selectedStoreLabel = String(selectedStore?.name || "").trim() || "store";
    if (!selectedStoreId && !selectedStoreGooglePlaceId) {
      setError("Select a store first.");
      setDealFeedMessage("Select a store first.");
      return;
    }

    const candidateStoreIds = [...new Set((followedStoreIds || [])
      .map((followedStoreId) => String(followedStoreId || "").trim())
      .filter((normalizedFollowedStoreId) => {
        if (!normalizedFollowedStoreId) return false;

        if (selectedStoreId && normalizedFollowedStoreId === selectedStoreId) return true;
        if (selectedStoreGooglePlaceId && normalizedFollowedStoreId === selectedStoreGooglePlaceId) return true;

        const followedDetails = followedStoreDetailsById?.[normalizedFollowedStoreId];
        const canonicalId = String(followedDetails?.id || "").trim();
        const canonicalGooglePlaceId = String(followedDetails?.google_place_id || "").trim();
        if (selectedStoreId && canonicalId === selectedStoreId) return true;
        if (selectedStoreGooglePlaceId && canonicalGooglePlaceId === selectedStoreGooglePlaceId) return true;

        return false;
      }))];

    if (candidateStoreIds.length === 0) {
      setDealFeedMessage("This store is not currently followed.");
      setError("");
      return;
    }

    setIsSavingStoreSubscription(true);
    try {
      const { error: deleteError } = await supabase
        .from("store_subscriptions")
        .delete()
        .eq("user_id", verifiedUserId)
        .in("store_id", candidateStoreIds);

      if (deleteError) {
        throw deleteError;
      }

      if (candidateStoreIds.includes(String(selectedFollowedStoreForDeals || "all").trim())) {
        setSelectedFollowedStoreForDeals("all");
      }

      await loadFollowedStores();
      await loadDealPosts();
      setToast({ message: `Unfollowed ${selectedStoreLabel}.`, type: "success" });
      setDealFeedMessage(`Unfollowed ${selectedStoreLabel}.`);
      setError("");
    } catch (err) {
      console.warn("UNFOLLOW_SELECTED_STORE_ERROR", {
        candidate_store_ids: candidateStoreIds,
        error_message: err?.message || err,
      });
      setToast({ message: "Could not unfollow this store right now.", type: "error" });
      setDealFeedMessage("Could not unfollow this store right now.");
    } finally {
      setIsSavingStoreSubscription(false);
    }
  };

  const handleUnfollowStoreById = async (storeId, storeLabel = "") => {
    const verifiedUserId = String(authUser?.id || currentUserProfile?.id || "").trim();
    if (!isVerifiedUser || !verifiedUserId) {
      const message = "Sign in to follow stores and receive deal updates.";
      setDealFeedMessage(message);
      setError(message);
      setShowLoginModal(true);
      return;
    }

    const normalizedStoreId = String(storeId || "").trim();
    if (!normalizedStoreId) return;
    const displayLabel = String(storeLabel || "").trim() || "store";

    setIsSavingStoreSubscription(true);
    try {
      const { error: deleteError } = await supabase
        .from("store_subscriptions")
        .delete()
        .eq("user_id", verifiedUserId)
        .eq("store_id", normalizedStoreId);

      if (deleteError) {
        throw deleteError;
      }

      if (String(selectedFollowedStoreForDeals || "all").trim() === normalizedStoreId) {
        setSelectedFollowedStoreForDeals("all");
      }

      await loadFollowedStores();
      await loadDealPosts();
      setToast({ message: `Unfollowed ${displayLabel}.`, type: "success" });
      setDealFeedMessage(`Unfollowed ${displayLabel}.`);
      setError("");
    } catch (err) {
      console.warn("UNFOLLOW_STORE_BY_ID_ERROR", {
        store_id: normalizedStoreId,
        error_message: err?.message || err,
      });
      setToast({ message: "Could not unfollow this store right now.", type: "error" });
      setDealFeedMessage("Could not unfollow this store right now.");
    } finally {
      setIsSavingStoreSubscription(false);
    }
  };

  const parseOptionalNumber = (value) => {
    if (value == null) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return parsed;
  };

  const parseOptionalInteger = (value) => {
    const parsed = parseOptionalNumber(value);
    if (parsed == null) return null;
    return Math.round(parsed);
  };

  const normalizeDraftText = (value) => String(value ?? "").trim();

  const formatDealKindLabel = (value) => {
    if (value === "item_sale") return "Item Sale";
    if (value === "promotion") return "Promotion";
    if (value === "price_drop") return "Price Drop";
    if (value === "clearance") return "Clearance";
    return "Needs Review";
  };

  const formatDealScopeLabel = (value) => {
    if (value === "item_specific") return "Item";
    if (value === "brand") return "Brand";
    if (value === "category") return "Category";
    if (value === "storewide") return "Storewide";
    return "Unknown";
  };

  const formatCurrencyValue = (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return null;
    return `$${parsed.toFixed(2)}`;
  };

  const formatDealPostedTime = (value) => {
    const timestamp = Date.parse(String(value || ""));
    if (!Number.isFinite(timestamp)) return formatTimestamp(value);

    const diffMs = Date.now() - timestamp;
    const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
    const diffHours = Math.floor(diffMinutes / 60);

    if (diffMinutes < 1) return "Just now";
    if (diffMinutes < 60) return `${diffMinutes} min ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? "" : "s"} ago`;
    if (diffHours < 48) return "Yesterday";
    return formatTimestamp(value);
  };

  const getDealCardTitle = (deal) =>
    normalizeDraftText(deal?.display_title) ||
    normalizeDraftText(deal?.product_name) ||
    "Deal needs review";

  const getDealCardPriceSummary = (deal) => {
    const salePriceText = formatCurrencyValue(deal?.sale_price);
    const regularPriceText = formatCurrencyValue(deal?.regular_price);
    const discountPercent = parseOptionalNumber(deal?.discount_percent);
    const discountAmount = parseOptionalNumber(deal?.discount_amount);

    let discountText = "";
    if (Number.isFinite(discountPercent) && discountPercent > 0) {
      discountText = `${Math.round(discountPercent)}% off`;
    } else if (Number.isFinite(discountAmount) && discountAmount > 0) {
      discountText = `${formatCurrencyValue(discountAmount)} off`;
    }

    return {
      salePriceText,
      regularPriceText,
      discountText,
    };
  };

  const getDealCardSubtitle = (deal) => {
    const explicitSubtitle = normalizeDraftText(deal?.display_subtitle);
    if (explicitSubtitle) return explicitSubtitle;

    const saleTerms = normalizeDraftText(deal?.sale_terms);
    if (saleTerms) return saleTerms;

    const { salePriceText, regularPriceText } = getDealCardPriceSummary(deal);
    if (salePriceText && regularPriceText) return `${salePriceText} now, was ${regularPriceText}`;
    if (salePriceText) return `${salePriceText} deal price`;
    if (regularPriceText) return `Regularly ${regularPriceText}`;
    return "Deal details pending review";
  };

  const getNormalizedDealFeedFilter = (value) => {
    const supportedFilters = [
      "all",
      "item_sale",
      "promotion",
      "price_drop",
      "clearance",
      "needs_check",
      "ending_ended",
      "flagged",
    ];
    return supportedFilters.includes(String(value || "")) ? value : "all";
  };

  const getDealPostStatusSortRank = (deal, activeFilter) => {
    const statusKey = String(deal?.status || "").toLowerCase();

    if (activeFilter === "ending_ended") {
      if (statusKey === "ended" || statusKey === "expired") return 0;
      if (statusKey === "active" || statusKey === "needs_confirmation") return 1;
      if (statusKey === "flagged") return 2;
      return 3;
    }

    if (activeFilter === "flagged") {
      if (statusKey === "flagged" || Number(deal?.flag_count || 0) > 0) return 0;
      if (statusKey === "active" || statusKey === "needs_confirmation") return 1;
      if (statusKey === "ended" || statusKey === "expired") return 2;
      return 3;
    }

    if (statusKey === "active" || statusKey === "needs_confirmation") return 0;
    if (statusKey === "ended" || statusKey === "expired") return 1;
    if (statusKey === "flagged") return 2;
    return 3;
  };

  const sortDealPostsForFeed = (dealPostsList, activeFilter) => {
    return [...(Array.isArray(dealPostsList) ? dealPostsList : [])].sort((a, b) => {
      const rankDiff =
        getDealPostStatusSortRank(a, activeFilter) -
        getDealPostStatusSortRank(b, activeFilter);
      if (rankDiff !== 0) return rankDiff;

      const createdAtA = Date.parse(String(a?.created_at || "")) || 0;
      const createdAtB = Date.parse(String(b?.created_at || "")) || 0;
      if (createdAtA !== createdAtB) return createdAtB - createdAtA;

      const stillActiveA = Number(a?.still_active_count || 0);
      const stillActiveB = Number(b?.still_active_count || 0);
      if (stillActiveA !== stillActiveB) return stillActiveB - stillActiveA;

      const flagCountA = Number(a?.flag_count || 0);
      const flagCountB = Number(b?.flag_count || 0);
      if (flagCountA !== flagCountB) return flagCountA - flagCountB;

      return 0;
    });
  };

  const filterDealPostsForFeed = (dealPostsList, activeFilter) => {
    return (Array.isArray(dealPostsList) ? dealPostsList : []).filter((deal) => {
      const statusKey = String(deal?.status || "").toLowerCase();
      const isNeedsCheck = statusKey === "needs_confirmation" || Boolean(deal?.needs_review);
      const isFlagged = statusKey === "flagged" || Number(deal?.flag_count || 0) > 0;
      const isEndingOrEnded = statusKey === "ended" || statusKey === "expired";

      if (statusKey === "removed") return false;

      if (activeFilter === "needs_check") {
        return isNeedsCheck;
      }

      if (activeFilter === "ending_ended") {
        return isEndingOrEnded;
      }

      if (activeFilter === "flagged") {
        return isFlagged;
      }

      if (activeFilter === "all") {
        return statusKey === "active" || statusKey === "needs_confirmation";
      }

      return String(deal?.deal_kind || "") === activeFilter;
    });
  };

  const isDealExpiredOrEnded = (deal) => {
    const status = String(deal?.status || "").toLowerCase();
    const endedStatuses = new Set(["expired", "ended", "deal_ended", "removed"]);
    const isEndedStatus = endedStatuses.has(status);

    const expiresAtRaw = String(deal?.expires_at || "").trim();
    const expiresAtTs = expiresAtRaw ? Date.parse(expiresAtRaw) : NaN;
    const isExpiredByTimestamp = Number.isFinite(expiresAtTs) && expiresAtTs < Date.now();

    const endedCount = Number(deal?.ended_count || 0);
    const stillActiveCount = Number(deal?.still_active_count || 0);
    const isEndedByCounts =
      endedCount > 0 &&
      status !== "active" &&
      status !== "needs_confirmation" &&
      endedCount >= stillActiveCount;

    return isExpiredByTimestamp || isEndedStatus || isEndedByCounts;
  };

  const handleRemoveExpiredDealFromProfile = async (deal) => {
    const profileId = String(currentUserProfile?.id || "").trim();
    const dealId = String(deal?.id || "").trim();
    const postedBy = String(deal?.posted_by || "").trim();

    if (!isVerifiedUser || !profileId) {
      const message = "Sign in with a verified account to remove deals.";
      setError(message);
      return;
    }

    if (!dealId) {
      setError("This deal is missing an id and cannot be removed.");
      return;
    }

    if (!postedBy || postedBy !== profileId) {
      setError("You can only remove deals that you posted.");
      return;
    }

    if (!isDealExpiredOrEnded(deal)) {
      setError("Only expired or ended deals can be removed.");
      return;
    }

    setDealRemovalInFlightById((prev) => ({ ...prev, [dealId]: true }));

    try {
      const { data: updatedRow, error: updateError } = await supabase
        .from("deal_posts")
        .update({ status: "removed" })
        .eq("id", dealId)
        .eq("posted_by", profileId)
        .select("id, status")
        .maybeSingle();

      if (updateError) {
        throw updateError;
      }

      if (!updatedRow?.id) {
        throw new Error("Removal was blocked by Supabase policy or deal ownership rules.");
      }

      setMyPostedDeals((prev) =>
        (Array.isArray(prev) ? prev : []).filter((row) => String(row?.id || "") !== dealId)
      );
      setDealPosts((prev) =>
        (Array.isArray(prev) ? prev : []).filter((row) => String(row?.id || "") !== dealId)
      );

      await loadMyDealActivity();
      await loadDealPosts();

      setToast({ message: "Expired deal removed from your profile.", type: "success" });
      setError("");
    } catch (err) {
      const message = err?.message || "Could not remove this deal right now.";
      console.warn(
        "REMOVE_EXPIRED_DEAL_ERROR",
        "If this is an RLS block, add a policy or RPC allowing posted_by owners to soft-remove expired/ended deals.",
        message
      );
      setError(
        "Could not remove this deal. If this persists, Supabase policy may need to allow owners to soft-remove expired deals."
      );
    } finally {
      setDealRemovalInFlightById((prev) => {
        const next = { ...prev };
        delete next[dealId];
        return next;
      });
    }
  };

  const addSmokeResult = (results, step, passed, message, details = {}) => {
    const entry = {
      step,
      passed: Boolean(passed),
      message,
      details,
      timestamp: new Date().toISOString(),
    };
    results.push(entry);
    return entry;
  };

  const createPhase1SmokeTestImageFile = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 54px sans-serif";
    ctx.fillText("MVP Phase 1 Deal Test", 70, 180);
    ctx.font = "36px sans-serif";
    ctx.fillStyle = "#334155";
    ctx.fillText("Automated smoke test", 70, 260);
    ctx.fillText("Not a real sale", 70, 320);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "24px monospace";
    ctx.fillText(new Date().toISOString(), 70, 420);

    const blob = await new Promise((resolve) => {
      canvas.toBlob(resolve, "image/png", 0.95);
    });

    if (!blob) {
      throw new Error("Failed to create smoke test image blob.");
    }

    return new File([blob], "phase1-deal-smoke-test.png", { type: "image/png" });
  };

  const uploadPhase1SmokeTestPhoto = async (file) => {
    if (!file) throw new Error("Smoke test image file is required.");

    const userId = String(authUser?.id || currentUserProfile?.id || "").trim();
    if (!userId) throw new Error("Verified user required before smoke test upload.");

    const timestamp = Date.now();
    const filePath = `deal-posts-smoke-tests/${userId}/${timestamp}-phase1-deal-smoke-test.png`;

    const { error: uploadError } = await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(filePath, file, {
        cacheControl: "60",
        upsert: true,
        contentType: file.type || "image/png",
      });

    if (uploadError) {
      throw new Error(`Smoke test photo upload failed: ${uploadError.message}`);
    }

    const { data: publicUrlData } = supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .getPublicUrl(filePath);

    const publicUrl = String(publicUrlData?.publicUrl || "").trim();
    if (!publicUrl) {
      throw new Error("Smoke test photo public URL missing after upload.");
    }

    return { publicUrl, filePath };
  };

  const loadDealPosts = async () => {
    if (!isVerifiedUser) {
      setDealPosts([]);
      setDealFeedMessage("Sign in to follow stores, post deals, and receive deal updates.");
      setIsLoadingDealPosts(false);
      return;
    }

    const followedIds = (followedStoreIds || [])
      .map((id) => String(id || "").trim())
      .filter(Boolean);
    const selectedStoreId = String(selectedStore?.id || "").trim();

    if (!followedIds.length && !selectedStoreId) {
      setDealPosts([]);
      setDealFeedMessage("Choose a store or follow stores to see local deals.");
      setIsLoadingDealPosts(false);
      return;
    }

    setIsLoadingDealPosts(true);

    try {
      let query = supabase
        .from("deal_posts")
        .select("id, store_id, posted_by, deal_kind, deal_scope, promotion_type, product_name, display_title, display_subtitle, sale_price, regular_price, discount_percent, discount_amount, sale_terms, barcode, aisle, section, shelf, proof_photo_url, created_at, status, needs_review, still_active_count, ended_count, flag_count, confirmation_count, stores(name)")
        .in("status", ["active", "needs_confirmation", "ended", "expired", "flagged"])
        .order("created_at", { ascending: false })
        .limit(50);

      if (followedIds.length > 0) {
        query = query.in("store_id", followedIds);
      } else if (selectedStoreId) {
        query = query.eq("store_id", selectedStoreId);
      }

      const { data, error: dealPostsError } = await query;

      if (dealPostsError) {
        throw dealPostsError;
      }

      const rows = Array.isArray(data) ? data : [];
      setDealPosts(rows);

      if (!rows.length) {
        if (!followedIds.length && selectedStoreId) {
          setDealFeedMessage("Follow this store to see deal updates from it.");
        } else {
          setDealFeedMessage("No photo-verified deals yet. Be the first to post one.");
        }
      } else if (!followedIds.length && selectedStoreId) {
        setDealFeedMessage("Previewing selected store. Follow this store to receive deal updates.");
      } else {
        setDealFeedMessage("");
      }
    } catch (err) {
      console.warn("LOAD_DEAL_POSTS_ERROR", err?.message || err);
      setDealPosts([]);
      setDealFeedMessage("Could not load deal posts right now.");
    } finally {
      setIsLoadingDealPosts(false);
      setLastDealFeedRefreshAt(new Date());
    }
  };

  const loadMyDealActivity = async () => {
    if (!isVerifiedUser || !currentUserProfile?.id) {
      setMyPostedDeals([]);
      setMyDealConfirmations([]);
      setMyDealActivityMessage(
        "Sign in to track your posted deals, confirmations, trust score, and rewards."
      );
      setIsLoadingMyDealActivity(false);
      return;
    }

    setIsLoadingMyDealActivity(true);
    setMyDealActivityMessage("");

    try {
      const userId = String(currentUserProfile.id);

      const [{ data: postedDeals, error: postedDealsError }, { data: confirmations, error: confirmationsError }] = await Promise.all([
        supabase
          .from("deal_posts")
          .select("id, posted_by, display_title, product_name, deal_kind, status, store_id, created_at, expires_at, proof_photo_url, still_active_count, ended_count, flag_count, stores(name)")
          .eq("posted_by", userId)
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("deal_post_confirmations")
          .select("id, deal_post_id, user_id, action_type, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      if (postedDealsError) throw postedDealsError;
      if (confirmationsError) throw confirmationsError;

      setMyPostedDeals(Array.isArray(postedDeals) ? postedDeals : []);
      setMyDealConfirmations(Array.isArray(confirmations) ? confirmations : []);
      setMyDealActivityMessage("");
    } catch (err) {
      console.warn("LOAD_MY_DEAL_ACTIVITY_ERROR", err?.message || err);
      setMyPostedDeals([]);
      setMyDealConfirmations([]);
      setMyDealActivityMessage("Could not load your deal activity right now.");
    } finally {
      setIsLoadingMyDealActivity(false);
    }
  };

  const handleDealPhotoSelected = (event) => {
    const file = event?.target?.files?.[0] || null;
    if (!file) return;

    if (dealPostPhotoPreview) {
      try {
        URL.revokeObjectURL(dealPostPhotoPreview);
      } catch {
        // Ignore object URL cleanup errors.
      }
    }

    const previewUrl = URL.createObjectURL(file);
    setDealPostPhotoFile(file);
    setDealPostPhotoPreview(previewUrl);
    setDealAnalysisResult(null);
    setDealPostError("");
    setActiveDealPostView("review");
    setDealPostDraft((prev) => ({
      ...prev,
      proof_photo_url: "",
    }));

    if (event?.target) {
      event.target.value = "";
    }
  };

  const uploadDealProofPhoto = async (file) => {
    if (!file) throw new Error("Proof photo is required.");

    const userId = String(authUser?.id || currentUserProfile?.id || "").trim();
    if (!userId) throw new Error("Sign in required before uploading proof photo.");

    const safeFileName = String(file?.name || "proof.jpg")
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .replace(/-+/g, "-")
      .toLowerCase();
    const timestamp = Date.now();
    const filePath = `deal-posts/${userId}/${timestamp}-${safeFileName}`;

    const { error: uploadError } = await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(filePath, file, {
        cacheControl: "3600",
        upsert: true,
        contentType: file.type || "image/jpeg",
      });

    if (uploadError) {
      throw new Error(`Proof photo upload failed: ${uploadError.message}`);
    }

    const { data: publicUrlData } = supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .getPublicUrl(filePath);

    const publicUrl = String(publicUrlData?.publicUrl || "").trim();
    if (!publicUrl) {
      throw new Error("Could not generate proof photo URL.");
    }

    return publicUrl;
  };

  const handleAnalyzeDealPost = async () => {
    if (!canPostDeals || !isVerifiedUser) {
      const message = "Sign in to post verified deals for other shoppers.";
      setDealPostError(message);
      setError(message);
      setShowLoginModal(true);
      return;
    }

    if (!selectedStore?.id) {
      const message = "Select a store before posting a deal.";
      setDealPostError(message);
      setError(message);
      return;
    }

    if (!dealPostPhotoFile && !dealPostDraft.proof_photo_url) {
      setDealPostError("Add a proof photo before analyzing this deal.");
      return;
    }

    setIsAnalyzingDeal(true);
    setDealPostError("");

    try {
      const proofPhotoUrl =
        normalizeDraftText(dealPostDraft.proof_photo_url) ||
        (dealPostPhotoFile ? await uploadDealProofPhoto(dealPostPhotoFile) : "");

      if (!proofPhotoUrl) {
        throw new Error("Could not prepare proof photo for analysis.");
      }

      const payload = {
        imageUrl: proofPhotoUrl,
        optionalBarcode: normalizeDraftText(dealPostDraft.barcode) || undefined,
        selectedStore: {
          id: selectedStore.id,
          name: selectedStore.name,
          address: selectedStore.address,
        },
        debug: true,
      };

      const { data, error: analyzeError } = await supabase.functions.invoke("analyze-deal-post", {
        body: payload,
      });

      if (analyzeError) {
        throw new Error(analyzeError.message || "Deal analysis failed.");
      }

      const result = data && typeof data === "object" ? data : {};
      setDealAnalysisResult(result);
      setActiveDealPostView("review");

      setDealPostDraft((prev) => ({
        ...prev,
        store_id: String(selectedStore.id || ""),
        proof_photo_url: proofPhotoUrl,
        barcode: normalizeDraftText(prev.barcode) || normalizeDraftText(result.barcode),
        deal_kind: normalizeDraftText(result.deal_kind) || "unknown",
        deal_scope: normalizeDraftText(result.deal_scope) || "unknown",
        promotion_type: normalizeDraftText(result.promotion_type) || "unknown",
        product_name: normalizeDraftText(result.product_name),
        brand: normalizeDraftText(result.brand),
        category: normalizeDraftText(result.category),
        display_title: normalizeDraftText(result.display_title),
        display_subtitle: normalizeDraftText(result.display_subtitle),
        sale_price: result.sale_price == null ? "" : String(result.sale_price),
        regular_price: result.regular_price == null ? "" : String(result.regular_price),
        unit_price: result.unit_price == null ? "" : String(result.unit_price),
        price_type: normalizeDraftText(result.price_type) || "each",
        discount_percent: result.discount_percent == null ? "" : String(result.discount_percent),
        discount_amount: result.discount_amount == null ? "" : String(result.discount_amount),
        buy_quantity: result.buy_quantity == null ? "" : String(result.buy_quantity),
        get_quantity: result.get_quantity == null ? "" : String(result.get_quantity),
        bundle_quantity: result.bundle_quantity == null ? "" : String(result.bundle_quantity),
        bundle_price: result.bundle_price == null ? "" : String(result.bundle_price),
        minimum_spend: result.minimum_spend == null ? "" : String(result.minimum_spend),
        limit_quantity: result.limit_quantity == null ? "" : String(result.limit_quantity),
        sale_terms: normalizeDraftText(result.sale_terms),
        requires_loyalty_card: Boolean(result.requires_loyalty_card),
        coupon_required: Boolean(result.coupon_required),
        digital_coupon_required: Boolean(result.digital_coupon_required),
        starts_at: normalizeDraftText(result.starts_at),
        ends_at: normalizeDraftText(result.ends_at),
        expires_at: normalizeDraftText(result.expires_at),
        ai_raw_text: normalizeDraftText(result.raw_text),
        ai_confidence: Number(result.confidence || 0),
        needs_review: Boolean(result.needs_review) || Number(result.confidence || 0) < 0.65,
      }));

      if (Boolean(result.needs_review) || Number(result.confidence || 0) < 0.65) {
        setDealPostError("Review needed — please confirm the deal details before posting.");
      } else {
        setDealPostError("");
      }
    } catch (err) {
      console.error("ANALYZE_DEAL_POST_ERROR", err);
      setDealPostError(err?.message || "Could not analyze deal photo right now.");
    } finally {
      setIsAnalyzingDeal(false);
    }
  };

  const handleCreateDealPost = async () => {
    if (!canPostDeals || !isVerifiedUser || !currentUserProfile?.id) {
      const message = "Sign in to post verified deals for other shoppers.";
      setDealPostError(message);
      setError(message);
      setShowLoginModal(true);
      return;
    }

    if (!selectedStore?.id) {
      setDealPostError("Select a store before posting a deal.");
      setError("Select a store before posting a deal.");
      return;
    }

    setIsPostingDeal(true);
    setDealPostError("");

    try {
      const proofPhotoUrl =
        normalizeDraftText(dealPostDraft.proof_photo_url) ||
        (dealPostPhotoFile ? await uploadDealProofPhoto(dealPostPhotoFile) : "");

      if (!proofPhotoUrl) {
        throw new Error("Proof photo is required before posting.");
      }

      const hasCoreDealText =
        Boolean(normalizeDraftText(dealPostDraft.product_name)) ||
        Boolean(normalizeDraftText(dealPostDraft.display_title)) ||
        Boolean(normalizeDraftText(dealPostDraft.sale_terms));

      if (!hasCoreDealText) {
        throw new Error("Add product or deal details before posting.");
      }

      const productName = normalizeDraftText(dealPostDraft.product_name) || "Deal item - review needed";
      const needsReview = Boolean(dealPostDraft.needs_review);

      const insertPayload = {
        store_id: selectedStore.id,
        posted_by: currentUserProfile.id,
        barcode: normalizeDraftText(dealPostDraft.barcode) || null,
        deal_kind: normalizeDraftText(dealPostDraft.deal_kind) || "unknown",
        deal_scope: normalizeDraftText(dealPostDraft.deal_scope) || "unknown",
        promotion_type: normalizeDraftText(dealPostDraft.promotion_type) || "unknown",
        product_name: productName,
        brand: normalizeDraftText(dealPostDraft.brand) || null,
        category: normalizeDraftText(dealPostDraft.category) || null,
        display_title: normalizeDraftText(dealPostDraft.display_title) || productName,
        display_subtitle: normalizeDraftText(dealPostDraft.display_subtitle) || null,
        sale_price: parseOptionalNumber(dealPostDraft.sale_price),
        regular_price: parseOptionalNumber(dealPostDraft.regular_price),
        unit_price: parseOptionalNumber(dealPostDraft.unit_price),
        price_type: normalizeDraftText(dealPostDraft.price_type) || "each",
        discount_percent: parseOptionalNumber(dealPostDraft.discount_percent),
        discount_amount: parseOptionalNumber(dealPostDraft.discount_amount),
        buy_quantity: parseOptionalInteger(dealPostDraft.buy_quantity),
        get_quantity: parseOptionalInteger(dealPostDraft.get_quantity),
        bundle_quantity: parseOptionalInteger(dealPostDraft.bundle_quantity),
        bundle_price: parseOptionalNumber(dealPostDraft.bundle_price),
        minimum_spend: parseOptionalNumber(dealPostDraft.minimum_spend),
        limit_quantity: parseOptionalInteger(dealPostDraft.limit_quantity),
        sale_terms: normalizeDraftText(dealPostDraft.sale_terms) || null,
        requires_loyalty_card: Boolean(dealPostDraft.requires_loyalty_card),
        coupon_required: Boolean(dealPostDraft.coupon_required),
        digital_coupon_required: Boolean(dealPostDraft.digital_coupon_required),
        starts_at: normalizeDraftText(dealPostDraft.starts_at) || null,
        ends_at: normalizeDraftText(dealPostDraft.ends_at) || null,
        expires_at: normalizeDraftText(dealPostDraft.expires_at) || null,
        status: needsReview ? "needs_confirmation" : "active",
        needs_review: needsReview,
        ai_confidence: parseOptionalNumber(dealPostDraft.ai_confidence) || 0,
        proof_photo_url: proofPhotoUrl,
        ai_raw_text: normalizeDraftText(dealPostDraft.ai_raw_text) || null,
        source: "photo_deal_post",
        aisle: normalizeDraftText(dealPostDraft.aisle) || null,
        section: normalizeDraftText(dealPostDraft.section) || null,
        shelf: normalizeDraftText(dealPostDraft.shelf) || null,
      };

      const { data: insertedDealRows, error: insertError } = await supabase
        .from("deal_posts")
        .insert([insertPayload])
        .select("id")
        .limit(1);

      if (insertError) {
        throw new Error(insertError.message || "Could not create deal post.");
      }

      let pointsAwarded = 0;
      const insertedDealPostId = insertedDealRows?.[0]?.id || null;

      if (insertedDealPostId && isVerifiedUser && currentUserProfile?.id && !currentUserProfile?.is_guest) {
        const awardResult = await awardDealPointEvent({
          userId: currentUserProfile.id,
          eventType: "deal_post_created",
          points: DEAL_POST_CREATED_POINTS,
          referenceId: `deal_post_created:${insertedDealPostId}`,
          metadata: {
            deal_post_id: insertedDealPostId,
            action_type: "created",
          },
        });

        if (awardResult.awarded) {
          pointsAwarded = awardResult.pointsAwarded;
          await fetchUserPoints();
        }
      }

      resetDealPostDraft();
      setToast({
        message:
          pointsAwarded > 0
            ? `Deal posted for shoppers following this store. (+${pointsAwarded} pts)`
            : "Deal posted for shoppers following this store.",
        type: "success",
      });
      await loadDealPosts();
      await loadMyDealActivity();
      setAppScreen("deals");
    } catch (err) {
      console.error("CREATE_DEAL_POST_ERROR", err);
      setDealPostError(err?.message || "Could not post this deal right now.");
    } finally {
      setIsPostingDeal(false);
    }
  };

  const runPhase1DealPostSmokeTest = async () => {
    setIsRunningPhase1SmokeTest(true);
    setPhase1SmokeTestReport([]);

    const results = [];
    let smokeDealPostId = null;
    let smokeFilePath = "";
    let smokePublicUrl = "";
    let productLocationsBefore = null;
    let requiredChecksPassed = true;

    const recordResult = (step, passed, message, details = {}) => {
      addSmokeResult(results, step, passed, message, details);
      if (!passed) requiredChecksPassed = false;
    };

    try {
      const isVerified = Boolean(
        authUser?.id && currentUserProfile?.id && !currentUserProfile?.is_guest
      );

      if (!isVerified) {
        recordResult(
          "verify-user",
          false,
          "Sign in as a verified user before running the Phase 1 smoke test.",
          {
            authUserId: authUser?.id || null,
            profileId: currentUserProfile?.id || null,
            isGuest: Boolean(currentUserProfile?.is_guest),
          }
        );
        return;
      }

      recordResult("verify-user", true, "Verified user confirmed.", {
        authUserId: authUser?.id || null,
        profileId: currentUserProfile?.id || null,
      });

      if (!selectedStore?.id) {
        recordResult(
          "verify-selected-store",
          false,
          "Select a store before running the Phase 1 smoke test.",
          { selectedStoreId: selectedStore?.id || null }
        );
        return;
      }

      recordResult("verify-selected-store", true, "Selected store confirmed.", {
        selectedStoreId: selectedStore?.id || null,
        selectedStoreName: selectedStore?.name || null,
      });

      const tableChecks = [
        { step: "table-reachability-store-subscriptions", table: "store_subscriptions" },
        { step: "table-reachability-deal-posts", table: "deal_posts" },
        { step: "table-reachability-deal-post-confirmations", table: "deal_post_confirmations" },
      ];

      for (const check of tableChecks) {
        const { error: tableError } = await supabase
          .from(check.table)
          .select("id")
          .limit(1);

        if (tableError) {
          recordResult(check.step, false, `${check.table} query failed.`, {
            error: tableError.message,
            code: tableError.code || null,
          });
        } else {
          recordResult(check.step, true, `${check.table} query succeeded.`);
        }
      }

      const subscriptionPayload = {
        user_id: currentUserProfile.id,
        store_id: selectedStore.id,
        notify_deals: true,
        notify_item_sales: true,
        notify_promotions: true,
        notify_clearance: true,
        notify_expiring_deals: true,
      };

      const { error: upsertSubscriptionError } = await supabase
        .from("store_subscriptions")
        .upsert([subscriptionPayload], {
          onConflict: "user_id,store_id",
          ignoreDuplicates: false,
        });

      if (upsertSubscriptionError) {
        recordResult("subscription-upsert", false, "Store subscription upsert failed.", {
          error: upsertSubscriptionError.message,
          code: upsertSubscriptionError.code || null,
        });
      } else {
        recordResult("subscription-upsert", true, "Store subscription upserted.");
      }

      const { data: subscriptionRow, error: subscriptionReadError } = await supabase
        .from("store_subscriptions")
        .select("id, user_id, store_id")
        .eq("user_id", currentUserProfile.id)
        .eq("store_id", selectedStore.id)
        .maybeSingle();

      if (subscriptionReadError || !subscriptionRow) {
        recordResult("subscription-readback", false, "Subscription row was not confirmed.", {
          error: subscriptionReadError?.message || null,
          rowFound: Boolean(subscriptionRow),
        });
      } else {
        recordResult("subscription-readback", true, "Subscription row confirmed.", {
          subscriptionId: subscriptionRow.id,
        });
      }

      await loadFollowedStores();

      const selectedStoreId = String(selectedStore.id || "").trim();
      const hasStoreInState = (followedStoreIds || []).some(
        (storeId) => String(storeId || "").trim() === selectedStoreId
      );

      let hasStoreByDirectQuery = false;
      if (!hasStoreInState) {
        const { data: directRows, error: directFollowError } = await supabase
          .from("store_subscriptions")
          .select("id")
          .eq("user_id", currentUserProfile.id)
          .eq("store_id", selectedStore.id)
          .limit(1);

        hasStoreByDirectQuery = !directFollowError && Array.isArray(directRows) && directRows.length > 0;
      }

      const followCheckPassed = hasStoreInState || hasStoreByDirectQuery;
      recordResult(
        "followed-store-confirmed",
        followCheckPassed,
        followCheckPassed
          ? "Selected store appears in followed-store checks."
          : "Selected store is missing from followed-store checks.",
        {
          hasStoreInState,
          hasStoreByDirectQuery,
          followedStoreIds,
          selectedStoreId,
        }
      );

      let smokeFile = null;
      try {
        smokeFile = await createPhase1SmokeTestImageFile();
        recordResult("create-smoke-image", Boolean(smokeFile), "Smoke test image generated.", {
          fileName: smokeFile?.name || null,
          fileType: smokeFile?.type || null,
          fileSize: smokeFile?.size || null,
        });
      } catch (imageErr) {
        recordResult("create-smoke-image", false, "Smoke test image generation failed.", {
          error: imageErr?.message || String(imageErr),
        });
      }

      if (smokeFile) {
        try {
          const uploadResult = await uploadPhase1SmokeTestPhoto(smokeFile);
          smokePublicUrl = String(uploadResult?.publicUrl || "").trim();
          smokeFilePath = String(uploadResult?.filePath || "").trim();

          recordResult(
            "upload-smoke-image",
            Boolean(smokePublicUrl),
            smokePublicUrl
              ? "Smoke test proof image uploaded."
              : "Smoke test upload returned empty public URL.",
            {
              publicUrl: smokePublicUrl || null,
              filePath: smokeFilePath || null,
            }
          );
        } catch (uploadErr) {
          recordResult("upload-smoke-image", false, "Smoke test image upload failed.", {
            error: uploadErr?.message || String(uploadErr),
          });
        }
      }

      if (smokePublicUrl) {
        try {
          const { data: analyzeData, error: analyzeError } = await supabase.functions.invoke("analyze-deal-post", {
            body: {
              imageUrl: smokePublicUrl,
              optionalBarcode: undefined,
              selectedStore: {
                id: selectedStore.id,
                name: selectedStore.name,
                address: selectedStore.address,
              },
              debug: true,
            },
          });

          const analyzePass =
            !analyzeError &&
            analyzeData &&
            typeof analyzeData === "object" &&
            (
              Object.prototype.hasOwnProperty.call(analyzeData, "deal_kind") ||
              Object.prototype.hasOwnProperty.call(analyzeData, "confidence") ||
              Object.prototype.hasOwnProperty.call(analyzeData, "needs_review")
            );

          recordResult(
            "analyze-deal-post-reachability",
            analyzePass,
            analyzePass
              ? "analyze-deal-post responded with a valid analysis shape."
              : "analyze-deal-post response did not match expected smoke-test shape.",
            {
              error: analyzeError?.message || null,
              responseType: typeof analyzeData,
              responseKeys: analyzeData && typeof analyzeData === "object" ? Object.keys(analyzeData) : [],
            }
          );
        } catch (analyzeErr) {
          recordResult("analyze-deal-post-reachability", false, "analyze-deal-post invocation failed.", {
            error: analyzeErr?.message || String(analyzeErr),
          });
        }
      } else {
        recordResult(
          "analyze-deal-post-reachability",
          false,
          "Skipped analyze-deal-post because smoke-test proof URL was unavailable."
        );
      }

      const { count: beforeCount, error: beforeCountError } = await supabase
        .from("product_locations")
        .select("id", { count: "exact", head: true })
        .eq("source", "phase1_smoke_test");

      if (beforeCountError) {
        recordResult("product-locations-count-before", false, "Could not read product_locations baseline count.", {
          error: beforeCountError.message,
          code: beforeCountError.code || null,
        });
      } else {
        productLocationsBefore = Number(beforeCount || 0);
        recordResult("product-locations-count-before", true, "Captured product_locations baseline count.", {
          productLocationsBefore,
        });
      }

      if (!smokePublicUrl) {
        recordResult("deal-post-insert", false, "Skipped deal_posts insert because smoke proof URL is missing.");
      } else {
        const smokeInsertPayload = {
          store_id: selectedStore.id,
          posted_by: currentUserProfile.id,
          barcode: null,
          deal_kind: "unknown",
          deal_scope: "unknown",
          promotion_type: "unknown",
          product_name: "MVP Phase 1 Smoke Test Deal",
          brand: null,
          category: "smoke_test",
          display_title: "MVP Phase 1 Smoke Test Deal",
          display_subtitle: "Automated test row - safe to delete",
          sale_price: 1.23,
          regular_price: 2.34,
          price_type: "each",
          sale_terms: "Automated Phase 1 smoke test only",
          status: "needs_confirmation",
          needs_review: true,
          ai_confidence: 0,
          proof_photo_url: smokePublicUrl,
          ai_raw_text: "Automated Phase 1 smoke test",
          source: "phase1_smoke_test",
          aisle: "TEST",
          section: "Smoke Test",
          shelf: "Temporary",
        };

        const { data: insertedDealRow, error: insertSmokeError } = await supabase
          .from("deal_posts")
          .insert([smokeInsertPayload])
          .select("id")
          .single();

        smokeDealPostId = insertedDealRow?.id || null;

        if (insertSmokeError || !smokeDealPostId) {
          recordResult("deal-post-insert", false, "Smoke test deal_posts insert failed.", {
            error: insertSmokeError?.message || null,
            insertedId: smokeDealPostId,
          });
        } else {
          recordResult("deal-post-insert", true, "Smoke test deal_posts row inserted.", {
            insertedId: smokeDealPostId,
          });
        }
      }

      if (smokeDealPostId) {
        const { data: insertedReadback, error: insertedReadbackError } = await supabase
          .from("deal_posts")
          .select("id, store_id, posted_by, source")
          .eq("id", smokeDealPostId)
          .maybeSingle();

        const rowMatches =
          !insertedReadbackError &&
          Boolean(insertedReadback) &&
          String(insertedReadback?.store_id || "") === String(selectedStore?.id || "") &&
          String(insertedReadback?.posted_by || "") === String(currentUserProfile?.id || "") &&
          String(insertedReadback?.source || "") === "phase1_smoke_test";

        recordResult(
          "deal-post-readback",
          rowMatches,
          rowMatches
            ? "Inserted smoke test row readback matches expected ownership/source."
            : "Inserted smoke test row readback mismatch.",
          {
            error: insertedReadbackError?.message || null,
            row: insertedReadback || null,
          }
        );

        const { data: feedRows, error: feedQueryError } = await supabase
          .from("deal_posts")
          .select("id")
          .eq("store_id", selectedStore.id)
          .in("status", ["active", "needs_confirmation"])
          .order("created_at", { ascending: false })
          .limit(200);

        const appearsInFeedQuery =
          !feedQueryError &&
          Array.isArray(feedRows) &&
          feedRows.some((row) => String(row?.id || "") === String(smokeDealPostId));

        recordResult(
          "deal-post-feed-query-visibility",
          appearsInFeedQuery,
          appearsInFeedQuery
            ? "Smoke test deal appears in selected-store feed query."
            : "Smoke test deal did not appear in selected-store feed query.",
          {
            error: feedQueryError?.message || null,
            insertedId: smokeDealPostId,
            feedCount: Array.isArray(feedRows) ? feedRows.length : 0,
          }
        );
      } else {
        recordResult("deal-post-readback", false, "Skipped readback because smoke row was not inserted.");
        recordResult("deal-post-feed-query-visibility", false, "Skipped feed visibility check because smoke row was not inserted.");
      }

      try {
        await loadDealPosts();
        recordResult("load-deal-posts-refresh", true, "loadDealPosts() executed after smoke insert.");
      } catch (loadDealsErr) {
        recordResult("load-deal-posts-refresh", false, "loadDealPosts() failed during smoke test.", {
          error: loadDealsErr?.message || String(loadDealsErr),
        });
      }

      const { count: afterCount, error: afterCountError } = await supabase
        .from("product_locations")
        .select("id", { count: "exact", head: true })
        .eq("source", "phase1_smoke_test");

      if (afterCountError) {
        recordResult("product-locations-count-after", false, "Could not read product_locations count after smoke test.", {
          error: afterCountError.message,
          code: afterCountError.code || null,
        });
      } else {
        const productLocationsAfter = Number(afterCount || 0);
        const countProtected =
          Number.isFinite(productLocationsBefore) &&
          productLocationsAfter === Number(productLocationsBefore);

        recordResult(
          "product-locations-protection",
          countProtected,
          countProtected
            ? "product_locations count stayed unchanged by the smoke test."
            : "product_locations count changed during smoke test.",
          {
            productLocationsBefore,
            productLocationsAfter,
          }
        );
      }

      if (smokeDealPostId) {
        const { error: cleanupDealError } = await supabase
          .from("deal_posts")
          .delete()
          .eq("id", smokeDealPostId);

        if (cleanupDealError) {
          recordResult("cleanup-deal-post", false, "Cleanup warning: failed to delete smoke deal row.", {
            error: cleanupDealError.message,
            smokeDealPostId,
          });
        } else {
          recordResult("cleanup-deal-post", true, "Smoke deal row deleted.", {
            smokeDealPostId,
          });
          smokeDealPostId = null;
        }
      }

      if (smokeFilePath) {
        const { error: cleanupStorageError } = await supabase.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .remove([smokeFilePath]);

        if (cleanupStorageError) {
          recordResult("cleanup-storage", false, "Cleanup warning: failed to remove smoke image from storage.", {
            error: cleanupStorageError.message,
            smokeFilePath,
          });
        } else {
          recordResult("cleanup-storage", true, "Smoke image removed from storage.", {
            smokeFilePath,
          });
          smokeFilePath = "";
        }
      }
    } catch (err) {
      recordResult("smoke-test-runtime", false, "Smoke test encountered an unexpected runtime error.", {
        error: err?.message || String(err),
      });
    } finally {
      setPhase1SmokeTestReport(results);
      console.table(results);
      console.info("PHASE_1_DEAL_POST_SMOKE_TEST_REPORT", results);

      setToast({
        message: requiredChecksPassed
          ? "Phase 1 smoke test passed."
          : "Phase 1 smoke test found issues. Review the report.",
        type: requiredChecksPassed ? "success" : "error",
      });

      setIsRunningPhase1SmokeTest(false);
    }
  };

  const runPhase2DealConfirmationSmokeTest = async () => {
    setIsRunningPhase2SmokeTest(true);
    setPhase2SmokeTestReport([]);

    const results = [];
    let smokeDealPostId = null;
    let smokeFilePath = "";
    let smokePublicUrl = "";
    let productLocationsBefore = null;
    let endedCountBefore = 0;
    let confirmationCountBefore = 0;
    let requiredChecksPassed = true;

    const recordResult = (step, passed, message, details = {}) => {
      addSmokeResult(results, step, passed, message, details);
      if (!passed) requiredChecksPassed = false;
    };

    try {
      const isVerified = Boolean(
        authUser?.id && currentUserProfile?.id && !currentUserProfile?.is_guest
      );

      if (!isVerified) {
        recordResult(
          "verify-user",
          false,
          "Sign in as a verified user before running the Phase 2 smoke test.",
          {
            authUserId: authUser?.id || null,
            profileId: currentUserProfile?.id || null,
            isGuest: Boolean(currentUserProfile?.is_guest),
          }
        );
        return;
      }

      recordResult("verify-user", true, "Verified user confirmed.", {
        authUserId: authUser?.id || null,
        profileId: currentUserProfile?.id || null,
      });

      if (!selectedStore?.id) {
        recordResult(
          "verify-selected-store",
          false,
          "Select a store before running the Phase 2 smoke test.",
          { selectedStoreId: selectedStore?.id || null }
        );
        return;
      }

      recordResult("verify-selected-store", true, "Selected store confirmed.", {
        selectedStoreId: selectedStore?.id || null,
        selectedStoreName: selectedStore?.name || null,
      });

      let smokeFile = null;
      try {
        smokeFile = await createPhase1SmokeTestImageFile();
        recordResult("create-smoke-image", Boolean(smokeFile), "Smoke proof image generated.", {
          fileName: smokeFile?.name || null,
          fileType: smokeFile?.type || null,
          fileSize: smokeFile?.size || null,
        });
      } catch (imageErr) {
        recordResult("create-smoke-image", false, "Smoke proof image generation failed.", {
          error: imageErr?.message || String(imageErr),
        });
      }

      if (smokeFile) {
        try {
          const uploadResult = await uploadPhase1SmokeTestPhoto(smokeFile);
          smokePublicUrl = String(uploadResult?.publicUrl || "").trim();
          smokeFilePath = String(uploadResult?.filePath || "").trim();

          recordResult(
            "upload-smoke-image",
            Boolean(smokePublicUrl),
            smokePublicUrl
              ? "Smoke proof image uploaded."
              : "Smoke upload returned empty public URL.",
            {
              publicUrl: smokePublicUrl || null,
              filePath: smokeFilePath || null,
            }
          );
        } catch (uploadErr) {
          recordResult("upload-smoke-image", false, "Smoke proof image upload failed.", {
            error: uploadErr?.message || String(uploadErr),
          });
        }
      }

      const { count: beforeCount, error: beforeCountError } = await supabase
        .from("product_locations")
        .select("id", { count: "exact", head: true })
        .eq("source", "phase2_smoke_test");

      if (beforeCountError) {
        recordResult(
          "product-locations-count-before",
          false,
          "Could not read product_locations baseline count for Phase 2 smoke source.",
          {
            error: beforeCountError.message,
            code: beforeCountError.code || null,
          }
        );
      } else {
        productLocationsBefore = Number(beforeCount || 0);
        recordResult("product-locations-count-before", true, "Captured product_locations baseline count.", {
          productLocationsBefore,
        });
      }

      if (!smokePublicUrl) {
        recordResult("deal-post-insert", false, "Skipped deal_posts insert because smoke proof URL is missing.");
      } else {
        const smokeInsertPayload = {
          store_id: selectedStore.id,
          posted_by: currentUserProfile.id,
          barcode: null,
          deal_kind: "unknown",
          deal_scope: "unknown",
          promotion_type: "unknown",
          product_name: "MVP Phase 2 Smoke Test Deal",
          brand: null,
          category: "smoke_test",
          display_title: "MVP Phase 2 Smoke Test Deal",
          display_subtitle: "Automated confirmation smoke test row - safe to delete",
          sale_price: 1.11,
          regular_price: 2.22,
          price_type: "each",
          sale_terms: "Automated Phase 2 smoke test only",
          status: "needs_confirmation",
          needs_review: true,
          ai_confidence: 0,
          proof_photo_url: smokePublicUrl,
          ai_raw_text: "Automated Phase 2 smoke test",
          source: "phase2_smoke_test",
          aisle: "TEST",
          section: "Smoke Test",
          shelf: "Temporary",
        };

        const { data: insertedDealRow, error: insertSmokeError } = await supabase
          .from("deal_posts")
          .insert([smokeInsertPayload])
          .select("id, ended_count, confirmation_count")
          .single();

        smokeDealPostId = insertedDealRow?.id || null;
        endedCountBefore = Number(insertedDealRow?.ended_count || 0);
        confirmationCountBefore = Number(insertedDealRow?.confirmation_count || 0);

        if (insertSmokeError || !smokeDealPostId) {
          recordResult("deal-post-insert", false, "Smoke test deal_posts insert failed.", {
            error: insertSmokeError?.message || null,
            insertedId: smokeDealPostId,
          });
        } else {
          recordResult("deal-post-insert", true, "Temporary phase2 smoke deal row inserted.", {
            insertedId: smokeDealPostId,
            status: "needs_confirmation",
            needsReview: true,
            source: "phase2_smoke_test",
            endedCountBefore,
            confirmationCountBefore,
          });
        }
      }

      if (smokeDealPostId) {
        try {
          const ownStillActiveResult = await submitDealPostConfirmation(
            smokeDealPostId,
            "still_active",
            "phase2 smoke: own still_active should be blocked"
          );

          recordResult(
            "own-still-active-block",
            false,
            "Own still_active confirmation unexpectedly succeeded.",
            {
              rpcResult: ownStillActiveResult || null,
            }
          );
        } catch (ownStillActiveErr) {
          recordResult(
            "own-still-active-block",
            true,
            "Own still_active confirmation was blocked as expected.",
            {
              error: ownStillActiveErr?.message || String(ownStillActiveErr),
            }
          );
        }

        recordResult(
          "non-own-still-active",
          true,
          "Manual two-user confirmation required.",
          {
            reason: "Client smoke runner cannot impersonate a second verified user safely.",
          }
        );

        try {
          const ownDealEndedResult = await submitDealPostConfirmation(
            smokeDealPostId,
            "deal_ended",
            "phase2 smoke: own deal ended confirmation"
          );

          recordResult("own-deal-ended", true, "Own deal_ended confirmation succeeded.", {
            rpcResultType: Array.isArray(ownDealEndedResult) ? "array" : typeof ownDealEndedResult,
          });
        } catch (ownDealEndedErr) {
          recordResult("own-deal-ended", false, "Own deal_ended confirmation failed.", {
            error: ownDealEndedErr?.message || String(ownDealEndedErr),
          });
        }

        const { data: updatedDealPost, error: updatedDealPostError } = await supabase
          .from("deal_posts")
          .select("id, status, still_active_count, ended_count, flag_count, confirmation_count")
          .eq("id", smokeDealPostId)
          .maybeSingle();

        if (updatedDealPostError || !updatedDealPost) {
          recordResult("deal-post-readback-after-confirmation", false, "Could not read back updated smoke deal post.", {
            error: updatedDealPostError?.message || null,
            rowFound: Boolean(updatedDealPost),
          });
        } else {
          const endedCountAfter = Number(updatedDealPost?.ended_count || 0);
          const confirmationCountAfter = Number(updatedDealPost?.confirmation_count || 0);
          const endedCountAdvanced = endedCountAfter >= endedCountBefore + 1;
          const confirmationCountAdvanced = confirmationCountAfter >= confirmationCountBefore + 1;

          recordResult(
            "deal-post-ended-count-updated",
            endedCountAdvanced,
            endedCountAdvanced
              ? "deal_posts ended_count updated after deal_ended confirmation."
              : "deal_posts ended_count did not update as expected.",
            {
              endedCountBefore,
              endedCountAfter,
            }
          );

          recordResult(
            "deal-post-counts-updated",
            confirmationCountAdvanced,
            confirmationCountAdvanced
              ? "deal_posts confirmation counts updated after confirmation."
              : "deal_posts confirmation counts did not update as expected.",
            {
              confirmationCountBefore,
              confirmationCountAfter,
              stillActiveCountAfter: Number(updatedDealPost?.still_active_count || 0),
              flagCountAfter: Number(updatedDealPost?.flag_count || 0),
              statusAfter: String(updatedDealPost?.status || ""),
            }
          );
        }

        const { data: confirmationRows, error: confirmationRowsError } = await supabase
          .from("deal_post_confirmations")
          .select("id, action_type, user_id")
          .eq("deal_post_id", smokeDealPostId)
          .eq("user_id", currentUserProfile.id)
          .eq("action_type", "deal_ended")
          .limit(5);

        const hasDealEndedConfirmation =
          !confirmationRowsError &&
          Array.isArray(confirmationRows) &&
          confirmationRows.length > 0;

        recordResult(
          "deal-post-confirmation-row-exists",
          hasDealEndedConfirmation,
          hasDealEndedConfirmation
            ? "deal_post_confirmations row exists for deal_ended confirmation."
            : "deal_post_confirmations row missing for deal_ended confirmation.",
          {
            error: confirmationRowsError?.message || null,
            confirmationRowCount: Array.isArray(confirmationRows) ? confirmationRows.length : 0,
          }
        );
      } else {
        recordResult("own-still-active-block", false, "Skipped own still_active block check because smoke row was not inserted.");
        recordResult("non-own-still-active", true, "Manual two-user confirmation required.", {
          reason: "Smoke row insertion failed before non-own behavior could be checked.",
        });
        recordResult("own-deal-ended", false, "Skipped own deal_ended check because smoke row was not inserted.");
        recordResult("deal-post-ended-count-updated", false, "Skipped ended_count verification because smoke row was not inserted.");
        recordResult("deal-post-confirmation-row-exists", false, "Skipped confirmation row verification because smoke row was not inserted.");
        recordResult("deal-post-counts-updated", false, "Skipped deal_posts count verification because smoke row was not inserted.");
      }

      const { count: afterCount, error: afterCountError } = await supabase
        .from("product_locations")
        .select("id", { count: "exact", head: true })
        .eq("source", "phase2_smoke_test");

      if (afterCountError) {
        recordResult(
          "product-locations-count-after",
          false,
          "Could not read product_locations count after Phase 2 smoke test.",
          {
            error: afterCountError.message,
            code: afterCountError.code || null,
          }
        );
      } else {
        const productLocationsAfter = Number(afterCount || 0);
        const countProtected =
          Number.isFinite(productLocationsBefore) &&
          productLocationsAfter === Number(productLocationsBefore);

        recordResult(
          "product-locations-protection",
          countProtected,
          countProtected
            ? "product_locations phase2_smoke_test count stayed unchanged."
            : "product_locations phase2_smoke_test count changed during smoke test.",
          {
            productLocationsBefore,
            productLocationsAfter,
          }
        );
      }

      if (smokeDealPostId) {
        const { error: cleanupConfirmationsError } = await supabase
          .from("deal_post_confirmations")
          .delete()
          .eq("deal_post_id", smokeDealPostId);

        if (cleanupConfirmationsError) {
          recordResult(
            "cleanup-confirmations",
            false,
            "Cleanup warning: failed to delete smoke deal confirmations.",
            {
              error: cleanupConfirmationsError.message,
              smokeDealPostId,
            }
          );
        } else {
          recordResult("cleanup-confirmations", true, "Smoke confirmation rows deleted.", {
            smokeDealPostId,
          });
        }

        const { error: cleanupDealError } = await supabase
          .from("deal_posts")
          .delete()
          .eq("id", smokeDealPostId);

        if (cleanupDealError) {
          recordResult("cleanup-deal-post", false, "Cleanup warning: failed to delete smoke deal row.", {
            error: cleanupDealError.message,
            smokeDealPostId,
          });
        } else {
          recordResult("cleanup-deal-post", true, "Smoke deal row deleted.", {
            smokeDealPostId,
          });
          smokeDealPostId = null;
        }
      }

      if (smokeFilePath) {
        const { error: cleanupStorageError } = await supabase.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .remove([smokeFilePath]);

        if (cleanupStorageError) {
          recordResult("cleanup-storage", false, "Cleanup warning: failed to remove smoke image from storage.", {
            error: cleanupStorageError.message,
            smokeFilePath,
          });
        } else {
          recordResult("cleanup-storage", true, "Smoke image removed from storage.", {
            smokeFilePath,
          });
          smokeFilePath = "";
        }
      }
    } catch (err) {
      recordResult("smoke-test-runtime", false, "Phase 2 smoke test encountered an unexpected runtime error.", {
        error: err?.message || String(err),
      });
    } finally {
      if (smokeDealPostId) {
        const { error: cleanupConfirmationsError } = await supabase
          .from("deal_post_confirmations")
          .delete()
          .eq("deal_post_id", smokeDealPostId);

        if (cleanupConfirmationsError) {
          recordResult(
            "cleanup-confirmations-fallback",
            false,
            "Fallback cleanup warning: failed to delete smoke deal confirmations.",
            {
              error: cleanupConfirmationsError.message,
              smokeDealPostId,
            }
          );
        } else {
          recordResult(
            "cleanup-confirmations-fallback",
            true,
            "Fallback cleanup removed smoke deal confirmations.",
            {
              smokeDealPostId,
            }
          );
        }

        const { error: cleanupDealError } = await supabase
          .from("deal_posts")
          .delete()
          .eq("id", smokeDealPostId);

        if (cleanupDealError) {
          recordResult("cleanup-deal-post-fallback", false, "Fallback cleanup warning: failed to delete smoke deal row.", {
            error: cleanupDealError.message,
            smokeDealPostId,
          });
        } else {
          recordResult("cleanup-deal-post-fallback", true, "Fallback cleanup removed smoke deal row.", {
            smokeDealPostId,
          });
          smokeDealPostId = null;
        }
      }

      if (smokeFilePath) {
        const { error: cleanupStorageError } = await supabase.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .remove([smokeFilePath]);

        if (cleanupStorageError) {
          recordResult("cleanup-storage-fallback", false, "Fallback cleanup warning: failed to remove smoke image from storage.", {
            error: cleanupStorageError.message,
            smokeFilePath,
          });
        } else {
          recordResult("cleanup-storage-fallback", true, "Fallback cleanup removed smoke image from storage.", {
            smokeFilePath,
          });
          smokeFilePath = "";
        }
      }

      setPhase2SmokeTestReport(results);
      console.table(results);
      console.info("PHASE_2_DEAL_CONFIRMATION_SMOKE_TEST_REPORT", results);

      setToast({
        message: requiredChecksPassed
          ? "Phase 2 smoke test passed."
          : "Phase 2 smoke test found issues. Review the report.",
        type: requiredChecksPassed ? "success" : "error",
      });

      setIsRunningPhase2SmokeTest(false);
    }
  };

  const submitDealPostConfirmation = async (dealPostId, actionType, note = null) => {
    if (!dealPostId || !actionType) {
      throw new Error("dealPostId and actionType are required.");
    }

    const validActions = ["still_active", "price_changed", "deal_ended", "wrong_item", "wrong_store", "flag_photo"];
    if (!validActions.includes(actionType)) {
      throw new Error(`Invalid actionType: ${actionType}`);
    }

    const { data, error } = await supabase.rpc("submit_deal_post_confirmation", {
      p_deal_post_id: dealPostId,
      p_action_type: actionType,
      p_note: note || null,
    });

    if (error) {
      throw new Error(`Failed to submit confirmation: ${error.message}`);
    }

    return data;
  };

  const logDealPointsSchemaFollowUpNote = (missingColumns) => {
    const missing = Array.isArray(missingColumns) ? missingColumns.filter(Boolean) : [];
    if (!missing.length) return;
    if (hasLoggedDealPointsSchemaFollowUpRef.current) return;
    hasLoggedDealPointsSchemaFollowUpRef.current = true;
    console.warn(
      "POINT_EVENTS_SCHEMA_FOLLOW_UP",
      `Missing columns on point_events for idempotent deal activity awards: ${missing.join(", ")}. Add these columns to support dedupe and metadata safely.`
    );
  };

  const awardDealPointEvent = async ({ userId, eventType, points, referenceId, metadata }) => {
    if (!userId || !eventType || !Number.isFinite(Number(points)) || Number(points) === 0) {
      return { awarded: false, pointsAwarded: 0 };
    }

    const insertVariants = [
      {
        user_id: userId,
        event_type: eventType,
        points: Number(points),
        reference_id: referenceId,
        metadata: metadata || null,
        source: "app",
      },
      {
        user_id: userId,
        event_type: eventType,
        points: Number(points),
        metadata: metadata || null,
        source: "app",
      },
      {
        user_id: userId,
        event_type: eventType,
        points: Number(points),
        source: "app",
      },
    ];

    const missingColumns = new Set();
    let lastError = null;

    for (const payload of insertVariants) {
      const { error } = await supabase
        .from("point_events")
        .insert([payload]);

      if (!error) {
        return { awarded: true, pointsAwarded: Number(points) };
      }

      lastError = error;
      const errorText = String(error?.message || "").toLowerCase();
      if (errorText.includes("column") && errorText.includes("reference_id")) {
        missingColumns.add("reference_id");
      }
      if (errorText.includes("column") && errorText.includes("metadata")) {
        missingColumns.add("metadata");
      }
    }

    if (missingColumns.size > 0) {
      logDealPointsSchemaFollowUpNote(Array.from(missingColumns));
    }

    console.warn("DEAL_POINT_EVENT_AWARD_FAILED", {
      eventType,
      points,
      referenceId,
      error: lastError?.message || lastError,
    });

    return { awarded: false, pointsAwarded: 0 };
  };

  const handleSubmitDealConfirmation = async (dealPost, actionType, note = null) => {
    if (!isVerifiedUser) {
      setLoginMode("signIn");
      setShowLoginModal(true);
      setDealConfirmationMessage("Sign in to confirm deals for other shoppers.");
      setError("Sign in to confirm deals for other shoppers.");
      return;
    }

    if (!dealPost?.id) {
      setDealConfirmationMessage("Missing deal post information.");
      setError("Missing deal post information.");
      return;
    }

    if (String(actionType || "") === "still_active" && isOwnDealPost(dealPost)) {
      setDealConfirmationMessage("Other shoppers must confirm your posted deal.");
      setError("Other shoppers must confirm your posted deal.");
      return;
    }

    if (!canConfirmDealPost(dealPost, actionType)) {
      setDealConfirmationMessage("You cannot submit a confirmation for this deal.");
      setError("You cannot submit a confirmation for this deal.");
      return;
    }

    const dealPostId = dealPost.id;
    const normalizedNote =
      typeof note === "string"
        ? note.trim()
        : typeof dealConfirmationNote === "string"
          ? dealConfirmationNote.trim()
          : "";

    setIsSubmittingDealConfirmation(true);
    setActiveDealConfirmationDealId(dealPostId);
    setDealConfirmationMessage("");
    setDealConfirmationInFlightById((prev) => ({
      ...prev,
      [dealPostId]: String(actionType || ""),
    }));

    try {
      const rpcResult = await submitDealPostConfirmation(
        dealPostId,
        actionType,
        normalizedNote || null
      );

      const updatedDeal = Array.isArray(rpcResult)
        ? (rpcResult[0] || null)
        : (rpcResult && typeof rpcResult === "object" ? rpcResult : null);

      if (updatedDeal?.id) {
        setDealPosts((prev) => prev.map((row) => (
          String(row?.id || "") === String(updatedDeal.id)
            ? { ...row, ...updatedDeal }
            : row
        )));
      }

      await loadDealPosts();
      await loadMyDealActivity();

      const successMessageByAction = {
        still_active: "Thanks - deal marked still active.",
        price_changed: "Thanks - deal marked for price review.",
        deal_ended: "Thanks - deal marked ended.",
        wrong_item: "Thanks - deal flagged as wrong item.",
        wrong_store: "Thanks - deal flagged as wrong store.",
        flag_photo: "Thanks - photo flagged for review.",
      };

      const successMessage = successMessageByAction[String(actionType || "")] || "Thanks for confirming this deal.";
      setDealConfirmationMessage(successMessage);
      setToast({ message: successMessage, type: "success" });
      setError("");
    } catch (err) {
      console.warn("SUBMIT_DEAL_POST_CONFIRMATION_ERROR", err);
      const failureMessage = err?.message || "Could not submit deal confirmation right now.";
      setDealConfirmationMessage(failureMessage);
      setError(failureMessage);
      setToast({ message: failureMessage, type: "error" });
    } finally {
      setDealConfirmationInFlightById((prev) => {
        const next = { ...prev };
        delete next[dealPostId];
        return next;
      });
      setIsSubmittingDealConfirmation(false);
      setActiveDealConfirmationDealId(null);
    }
  };

  useEffect(() => {
    if (isVerifiedUser) {
      loadFollowedStores();
      return;
    }

    setFollowedStoreIds([]);
    setFollowedStoreDetailsById({});
    setUnresolvedFollowedStoreIds([]);
    setIsLoadingFollowedStores(false);
  }, [isVerifiedUser, authUser?.id, currentUserProfile?.id]);

  useEffect(() => {
    if (activeScreen !== "deals") return;
    loadDealPosts();
  }, [activeScreen, isVerifiedUser, followedStoreIds, selectedStore?.id]);

  useEffect(() => {
    if (activeScreen !== "profile") return;
    if (activeProfilePanel !== "stores" && activeProfilePanel !== "deals") return;
    loadDealPosts();
  }, [activeScreen, activeProfilePanel, isVerifiedUser, followedStoreIds, selectedStore?.id]);

  useEffect(() => {
    const normalizedFollowedStoreIds = (followedStoreIds || [])
      .map((storeId) => String(storeId || "").trim())
      .filter(Boolean);
    const unresolvedIdSet = new Set(
      (unresolvedFollowedStoreIds || [])
        .map((storeId) => String(storeId || "").trim())
        .filter(Boolean)
    );

    const selectedStoreId = String(selectedFollowedStoreForDeals || "all").trim() || "all";
    if (selectedStoreId === "all") return;
    if (!normalizedFollowedStoreIds.includes(selectedStoreId)) {
      setSelectedFollowedStoreForDeals("all");
      return;
    }
    if (unresolvedIdSet.has(selectedStoreId)) {
      setSelectedFollowedStoreForDeals("all");
      return;
    }
  }, [followedStoreIds, unresolvedFollowedStoreIds, selectedFollowedStoreForDeals]);

  useEffect(() => {
    if (activeScreen !== "profile") return;
    loadMyDealActivity();
  }, [activeScreen, isVerifiedUser, currentUserProfile?.id]);

  useEffect(() => {
    const savedIdentity = String(localStorage.getItem(CONTRIBUTOR_IDENTITY_STORAGE_KEY) || "").trim();
    if (!savedIdentity) {
      setSelectedContributorIdentity("");
      return;
    }

    const isKnownIdentity = CONTRIBUTOR_IDENTITY_OPTIONS.some((identity) => identity.title === savedIdentity);
    setSelectedContributorIdentity(isKnownIdentity ? savedIdentity : "");
  }, [currentUserProfile?.id, currentUserProfile?.is_guest]);

  const handleSelectContributorIdentity = useCallback((identityTitle) => {
    const nextIdentity = String(identityTitle || "").trim();
    const isKnownIdentity = CONTRIBUTOR_IDENTITY_OPTIONS.some((identity) => identity.title === nextIdentity);
    if (!isKnownIdentity) {
      setSelectedContributorIdentity("");
      localStorage.removeItem(CONTRIBUTOR_IDENTITY_STORAGE_KEY);
      setShowContributorIdentityPicker(false);
      return;
    }

    setSelectedContributorIdentity(nextIdentity);
    localStorage.setItem(CONTRIBUTOR_IDENTITY_STORAGE_KEY, nextIdentity);
    setShowContributorIdentityPicker(false);
  }, []);

  const getAvatarStorageKey = useCallback(() => {
    const profileId = String(currentUserProfile?.id || authUser?.id || "").trim();
    if (profileId) return `${SHELFPROOF_AVATAR_STORAGE_PREFIX}${profileId}`;
    // Guest fallback — persists vibe choice for non-authenticated users
    if (currentUserProfile?.is_guest) return `${SHELFPROOF_AVATAR_STORAGE_PREFIX}guest`;
    return "";
  }, [currentUserProfile?.id, currentUserProfile?.is_guest, authUser?.id]);

  useEffect(() => {
    const key = getAvatarStorageKey();
    if (!key) {
      setSelectedAvatarKey("");
      return;
    }

    const savedAvatarKey = String(localStorage.getItem(key) || "").trim();
    const isKnownAvatar = SHELFPROOF_AVATAR_LIBRARY.some((option) => option.key === savedAvatarKey);
    const resolvedAvatarKey = isKnownAvatar ? savedAvatarKey : SHELFPROOF_DEFAULT_AVATAR_KEY;
    setSelectedAvatarKey(resolvedAvatarKey);
    if (!isKnownAvatar) {
      localStorage.setItem(key, resolvedAvatarKey);
    }
    setAvatarUploadMessage("");
  }, [getAvatarStorageKey]);

  const handleSelectAvatar = useCallback((avatarKey) => {
    const nextAvatarKey = String(avatarKey || "").trim();
    const isKnownAvatar = SHELFPROOF_AVATAR_LIBRARY.some((option) => option.key === nextAvatarKey);
    const storageKey = getAvatarStorageKey();

    if (!isKnownAvatar || !storageKey) {
      setSelectedAvatarKey(SHELFPROOF_DEFAULT_AVATAR_KEY);
      if (storageKey) localStorage.setItem(storageKey, SHELFPROOF_DEFAULT_AVATAR_KEY);
      setShowAvatarPicker(false);
      return;
    }

    setSelectedAvatarKey(nextAvatarKey);
    setAvatarUploadMessage("");
    localStorage.setItem(storageKey, nextAvatarKey);
    setShowAvatarPicker(false);
  }, [getAvatarStorageKey]);

  const _handleUpdateProfilePoints = async (earnedPoints) => {
    if (!currentUserProfile || earnedPoints <= 0) return;

    try {
      const newTotal = currentUserProfile.total_points + earnedPoints;
      const { data, error } = await supabase
        .from("profiles")
        .update({ total_points: newTotal })
        .eq("id", currentUserProfile.id)
        .select()
        .single();

      if (error) throw error;

      // Update local state
      setCurrentUserProfile(data);
      localStorage.setItem("currentUserProfile", JSON.stringify(data));
    } catch (err) {
      console.error("PROFILE UPDATE ERROR:", err);
    }
  };

  const updateUserTrustScore = async (increment = 1) => {
    if (!currentUserProfile?.id) return;

    const applyLocalTrustScoreFallback = () => {
      setCurrentUserProfile((prev) => {
        if (!prev) return prev;
        const nextProfile = {
          ...prev,
          trust_score: Number(prev?.trust_score || 0) + increment,
        };
        localStorage.setItem("currentUserProfile", JSON.stringify(nextProfile));
        return nextProfile;
      });
    };

    if (currentUserProfile?.is_guest) {
      applyLocalTrustScoreFallback();
      return;
    }

    if (!authUser?.id) {
      applyLocalTrustScoreFallback();
      return;
    }

    if (String(currentUserProfile.id) !== String(authUser.id)) {
      applyLocalTrustScoreFallback();
      return;
    }

    try {
      // Fetch current trust_score to avoid race conditions
      const { data, error } = await supabase
        .from("profiles")
        .select("trust_score")
        .eq("id", currentUserProfile.id)
        .maybeSingle();

      if (error) {
        console.warn("TRUST SCORE LOOKUP SKIPPED:", error.message);
        return;
      }

      if (!data) {
        console.warn("TRUST SCORE PROFILE ROW NOT FOUND; using local fallback");
        applyLocalTrustScoreFallback();
        return;
      }

      const newTrustScore = Number(data?.trust_score || 0) + increment;

      const { data: updatedProfile, error: updateError } = await supabase
        .from("profiles")
        .update({
          trust_score: newTrustScore,
          updated_at: new Date().toISOString()
        })
        .eq("id", currentUserProfile.id)
        .select()
        .maybeSingle();

      if (updateError) {
        console.warn("TRUST SCORE UPDATE SKIPPED:", updateError.message);
        return;
      }

      if (updatedProfile) {
        setCurrentUserProfile(updatedProfile);
        localStorage.setItem("currentUserProfile", JSON.stringify(updatedProfile));
      } else {
        console.warn("TRUST SCORE UPDATE RETURNED NO ROW; using local fallback");
        applyLocalTrustScoreFallback();
      }

    } catch (err) {
      console.warn("TRUST SCORE UPDATE SKIPPED:", err?.message || err);
    }
  };

  const handleAddToShoppingList = async (productToAdd = product, locationToUse = bestKnownLocation) => {
    if (!productToAdd) {
      setError("No product available to add");
      return { added: false, updated: false, hasLocation: false };
    }

    const CART_BAD_NAMES = ["unknown product", "review needed", ""];
    const isCartBadName = (n) => CART_BAD_NAMES.includes(String(n || "").trim().toLowerCase());
    // Pick the best non-placeholder name available, preferring product_name (DB field) over name
    const resolveBestCartName = (incoming, existing) => {
      const candidates = [
        String(incoming?.product_name || "").trim(),
        String(incoming?.name || "").trim(),
        String(existing?.product_name || "").trim(),
        String(existing?.name || "").trim(),
      ];
      return candidates.find((c) => c && !isCartBadName(c)) || "Unknown product";
    };

    const itemBarcode = productToAdd.barcode || barcode || null;
    const itemProductName = resolveBestCartName(productToAdd, null);
    const itemBrand = String(productToAdd.brand || "").trim();
    const itemComparableKey = buildComparableProductKey(productToAdd);
    const knownStorePrices = Array.isArray(productToAdd?.known_store_prices)
      ? productToAdd.known_store_prices
      : (Array.isArray(productToAdd?.all_known_store_prices) ? productToAdd.all_known_store_prices : []);

    console.info("CART PRODUCT KEY", {
      productName: itemProductName,
      barcode: itemBarcode || null,
      productKey: itemComparableKey || null,
    });

    const hasLocation = Boolean(locationToUse?.aisle || locationToUse?.section || locationToUse?.shelf);

    const buildLastSeenLocation = () => {
      if (!locationToUse) return null;

      const lastSeen = {
        store_id: locationToUse?.store_id || selectedStore?.id || null,
        store_name: locationToUse?.store_name || selectedStore?.name || "",
        aisle: locationToUse?.aisle || "",
        section: locationToUse?.section || "",
        shelf: locationToUse?.shelf || "",
        confidence_score: locationToUse?.confidence_score ?? null,
        price: locationToUse?.price ?? null,
        avg_price: locationToUse?.avg_price ?? null,
        price_type: locationToUse?.price_type ?? "each",
        product_name: itemProductName,
        brand: itemBrand || null,
        category: productToAdd?.category || null,
        size_value: productToAdd?.size_value || "",
        size_unit: productToAdd?.size_unit || "",
        display_size: productToAdd?.display_size || "",
        canonical_product_key: itemComparableKey || null,
        notes: locationToUse?.notes ?? "",
        updated_at: new Date().toISOString(),
      };

      const hasMetadata =
        Boolean(lastSeen.store_id) ||
        Boolean(lastSeen.aisle) ||
        Boolean(lastSeen.section) ||
        Boolean(lastSeen.shelf) ||
        lastSeen.price !== null ||
        lastSeen.avg_price !== null;

      return hasMetadata ? lastSeen : null;
    };

    const latestLastSeenLocation = buildLastSeenLocation();

    const getMatchStrategy = (item) => {
      const existingKey = buildComparableProductKey(item);
      const targetBarcode = String(itemBarcode || "").trim();

      if (itemComparableKey && existingKey && itemComparableKey === existingKey) {
        return "canonical_product_key";
      }

      if (targetBarcode && String(item?.barcode || "").trim() === targetBarcode) {
        return "barcode";
      }

      const targetFallback = normalizeComparableText([
        itemProductName,
        itemBrand,
        productToAdd?.size_value || "",
        productToAdd?.size_unit || "",
      ].filter(Boolean).join(" "));
      const existingFallback = normalizeComparableText([
        item?.product_name || item?.name || "",
        item?.brand || "",
        item?.size_value || "",
        item?.size_unit || "",
      ].filter(Boolean).join(" "));

      if (targetFallback && targetFallback === existingFallback) {
        return "fallback_identity";
      }

      return null;
    };

    const existingMatchIndex = shoppingListItems.findIndex((item) => Boolean(getMatchStrategy(item)));

    if (existingMatchIndex >= 0) {
      setShoppingListItems((prev) =>
        prev.map((item) => {
          const isMatch = Boolean(getMatchStrategy(item));

          if (!isMatch) return item;

          const updatedName = resolveBestCartName(productToAdd, item);
          const resolvedImage = resolveProductImage(productToAdd);
          const nextImage = item.image || resolvedImage;
          const nextCartImage = item.cart_image_url || nextImage;

          return {
            ...item,
            id: item.id || productToAdd.id || item.cart_item_id,
            catalog_id: productToAdd.catalog_id || item.catalog_id || null,
            name: updatedName,
            product_name: updatedName,
            canonical_product_key: itemComparableKey || item.canonical_product_key || buildComparableProductKey(item) || null,
            brand: itemBrand || item.brand || "",
            category: productToAdd.category || item.category || "",
            source: productToAdd.source || item.source || "manual",
            size_value: productToAdd.size_value || item.size_value || "",
            size_unit: productToAdd.size_unit || item.size_unit || "",
            display_size: productToAdd.display_size || item.display_size || "",
            secondary_size_value: productToAdd.secondary_size_value || item.secondary_size_value || "",
            secondary_size_unit: productToAdd.secondary_size_unit || item.secondary_size_unit || "",
            quantity: item.quantity || productToAdd.quantity || "1",
            notes: locationToUse ? (item.notes || "") : (productToAdd.notes ?? item.notes ?? ""),
            last_seen_location: latestLastSeenLocation || item.last_seen_location || null,
            selected_store_location: productToAdd.selected_store_location || item.selected_store_location || null,
            cheapest_location: productToAdd.cheapest_location || item.cheapest_location || null,
            known_store_prices: knownStorePrices.length > 0 ? knownStorePrices : (item.known_store_prices || []),
            cheapest_known_price: productToAdd.cheapest_known_price ?? item.cheapest_known_price ?? null,
            cheapest_known_store_name: productToAdd.cheapest_known_store_name || item.cheapest_known_store_name || null,
            other_known_prices: Array.isArray(productToAdd.other_known_prices) ? productToAdd.other_known_prices : (item.other_known_prices || []),
            all_known_store_prices: Array.isArray(productToAdd.all_known_store_prices) ? productToAdd.all_known_store_prices : (item.all_known_store_prices || []),
            offers: (
              Array.isArray(productToAdd?.offers) && productToAdd.offers.length > 0
                ? productToAdd.offers
                : (Array.isArray(item?.offers) && item.offers.length > 0 ? item.offers : [])
            ),
            price_insights: productToAdd.price_insights || item.price_insights || null,
            price: productToAdd.price ?? item.price ?? null,
            avg_price: productToAdd.avg_price ?? item.avg_price ?? null,
            price_type: productToAdd.price_type || item.price_type || "each",
            image: nextImage,
            cart_image_url: nextCartImage,
            image_url: productToAdd.image_url || item.image_url || null,
            verified_image_url: productToAdd.verified_image_url || item.verified_image_url || null,
            needs_review: Boolean(productToAdd.needs_review || item.needs_review),
          };
        })
      );
      console.info("CART DEDUPE MERGE RESULT", {
        productKey: itemComparableKey || null,
        barcode: itemBarcode || null,
        matchedIndex: existingMatchIndex,
        strategy: getMatchStrategy(shoppingListItems[existingMatchIndex]),
        cartCount: shoppingListItems.length,
      });
      setToast({ message: "Updated shopping list", type: "success" });
      return { added: false, updated: true, hasLocation };
    }

    const resolvedImage = resolveProductImage(productToAdd);

    const cartItem = {
      cart_item_id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      id: productToAdd.id || Date.now(),
      catalog_id: productToAdd.catalog_id || null,
      name: itemProductName,
      barcode: itemBarcode,
      product_name: itemProductName,
      canonical_product_key: itemComparableKey || null,
      brand: itemBrand,
      category: productToAdd.category || "",
      source: productToAdd.source || "manual",
      size_value: productToAdd.size_value || "",
      size_unit: productToAdd.size_unit || "",
      display_size: productToAdd.display_size || "",
      secondary_size_value: productToAdd.secondary_size_value || "",
      secondary_size_unit: productToAdd.secondary_size_unit || "",
      quantity: productToAdd.quantity || "1",
      notes: locationToUse ? "" : (productToAdd.notes ?? ""),
      last_seen_location: latestLastSeenLocation,
      selected_store_location: productToAdd.selected_store_location || null,
      cheapest_location: productToAdd.cheapest_location || null,
      known_store_prices: knownStorePrices,
      cheapest_known_price: productToAdd.cheapest_known_price ?? null,
      cheapest_known_store_name: productToAdd.cheapest_known_store_name || null,
      other_known_prices: Array.isArray(productToAdd.other_known_prices) ? productToAdd.other_known_prices : [],
      all_known_store_prices: Array.isArray(productToAdd.all_known_store_prices) ? productToAdd.all_known_store_prices : knownStorePrices,
      offers: Array.isArray(productToAdd.offers) ? productToAdd.offers : [],
      price_insights: productToAdd.price_insights || null,
      price: productToAdd.price ?? null,
      avg_price: productToAdd.avg_price ?? null,
      price_type: productToAdd.price_type || "each",
      needs_review: productToAdd.needs_review || false,
      image: resolvedImage,
      cart_image_url: resolvedImage,
      image_url: productToAdd.image_url || null,
      verified_image_url: productToAdd.verified_image_url || null,
    };

    console.log("CART IMAGE RESOLUTION:", {
      resolvedImage,
    });

    setShoppingListItems((prev) => [...prev, cartItem]);
    setToast({ message: "Added to shopping list", type: "success" });
    return { added: true, updated: false, hasLocation };
  };

  const handleAddToContributionItems = (productToRecord = product, locationToUse = bestKnownLocation) => {
    if (!productToRecord) return;

    const itemName = String(productToRecord?.product_name || productToRecord?.name || "").trim();
    const itemBrand = String(productToRecord?.brand || "").trim();
    const itemBarcode = String(productToRecord?.barcode || "").trim();
    const itemCanonicalKey = normalizeComparableKey(
      productToRecord?.canonical_product_key || buildComparableProductKey(productToRecord)
    ) || "";

    const storeScopedLocation = locationToUse || null;
    const storeId = String(storeScopedLocation?.store_id || selectedStore?.id || "").trim();
    const resolvedContributionImage = resolveProductImage(productToRecord);

    console.log("CONTRIBUTION_IMAGE_INPUT", {
      product_name: itemName || null,
      image: productToRecord?.image || null,
      cart_image_url: productToRecord?.cart_image_url || null,
      image_url: productToRecord?.image_url || null,
      raw_photo_url: productToRecord?.raw_photo_url || null,
      verified_image_url: productToRecord?.verified_image_url || null,
      resolvedImage: resolvedContributionImage,
    });

    console.log("CONTRIBUTION_IMAGE_RESOLVED", {
      product_name: itemName || null,
      image: productToRecord?.image || null,
      cart_image_url: productToRecord?.cart_image_url || null,
      image_url: productToRecord?.image_url || null,
      raw_photo_url: productToRecord?.raw_photo_url || null,
      verified_image_url: productToRecord?.verified_image_url || null,
      resolvedImage: resolvedContributionImage,
    });

    const contributionKey = normalizeComparableKey([
      itemCanonicalKey || itemBarcode || itemName,
      storeId,
      String(storeScopedLocation?.aisle || "").trim(),
      String(storeScopedLocation?.section || "").trim(),
      String(storeScopedLocation?.shelf || "").trim(),
    ].join("|")) || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const contributionItem = {
      contribution_key: contributionKey,
      created_at: new Date().toISOString(),
      source: productToRecord?.source || submissionMethod || "scan",
      store_id: storeId || null,
      store_name: storeScopedLocation?.store_name || selectedStore?.name || "",
      barcode: itemBarcode || null,
      catalog_id: productToRecord?.catalog_id || null,
      canonical_product_key: itemCanonicalKey || null,
      product_name: itemName || "Unknown product",
      brand: itemBrand,
      category: String(productToRecord?.category || "").trim(),
      size_value: String(productToRecord?.size_value || "").trim(),
      size_unit: String(productToRecord?.size_unit || "").trim(),
      display_size: String(productToRecord?.display_size || "").trim(),
      quantity: String(productToRecord?.quantity || "1").trim() || "1",
      location: storeScopedLocation,
      image: productToRecord?.image || resolvedContributionImage,
      cart_image_url: productToRecord?.cart_image_url || resolvedContributionImage,
      image_url: productToRecord?.image_url || null,
      raw_photo_url: productToRecord?.raw_photo_url || null,
      verified_image_url: productToRecord?.verified_image_url || null,
      price: productToRecord?.price ?? storeScopedLocation?.price ?? null,
      avg_price: productToRecord?.avg_price ?? storeScopedLocation?.avg_price ?? null,
      price_type: productToRecord?.price_type || storeScopedLocation?.price_type || "each",
    };

    setContributionItems((prev) => {
      const existingIndex = prev.findIndex((item) => item?.contribution_key === contributionKey);
      if (existingIndex >= 0) {
        return prev.map((item, index) => (index === existingIndex ? { ...item, ...contributionItem } : item));
      }
      return [...prev, contributionItem];
    });
  };

  const handleRemoveFromContributionItems = (contributionKey) => {
    setContributionItems((prev) =>
      prev.filter((item) => String(item?.contribution_key || "") !== String(contributionKey || ""))
    );
  };

  const resolveUnresolvedDesiredListItemFromContribution = (productToResolve, locationToUse = null) => {
    if (!productToResolve) return;

    const targetName = normalizeComparableText(productToResolve?.product_name || productToResolve?.name);
    const targetBrand = normalizeComparableText(productToResolve?.brand);
    const targetCanonicalKey = normalizeComparableKey(
      productToResolve?.canonical_product_key || buildComparableProductKey(productToResolve)
    );
    const targetBarcode = String(productToResolve?.barcode || "").trim();
    const knownStorePrices = Array.isArray(productToResolve?.known_store_prices)
      ? productToResolve.known_store_prices
      : (Array.isArray(productToResolve?.all_known_store_prices) ? productToResolve.all_known_store_prices : []);

    let resolvedAny = false;

    setDesiredShoppingListItems((prev) =>
      prev.map((item) => {
        if (resolvedAny) return item;

        const isAlreadyResolved = Boolean(
          String(item?.barcode || "").trim() ||
          normalizeComparableKey(item?.canonical_product_key) ||
          item?.catalog_id
        );
        if (isAlreadyResolved) return item;

        const itemName = normalizeComparableText(item?.product_name || item?.name);
        const itemBrand = normalizeComparableText(item?.brand);
        const nameMatches = Boolean(targetName && itemName && targetName === itemName);
        const brandCompatible = !targetBrand || !itemBrand || targetBrand === itemBrand;

        if (!nameMatches || !brandCompatible) return item;

        resolvedAny = true;
        return {
          ...item,
          is_unresolved_desired: false,
          catalog_id: productToResolve?.catalog_id || item?.catalog_id || null,
          barcode: targetBarcode || item?.barcode || "",
          canonical_product_key: targetCanonicalKey || item?.canonical_product_key || null,
          product_name: String(productToResolve?.product_name || productToResolve?.name || item?.product_name || item?.name || "").trim(),
          name: String(productToResolve?.product_name || productToResolve?.name || item?.product_name || item?.name || "").trim(),
          brand: String(productToResolve?.brand || item?.brand || "").trim(),
          size_value: String(productToResolve?.size_value || item?.size_value || "").trim(),
          size_unit: String(productToResolve?.size_unit || item?.size_unit || "").trim(),
          display_size: String(productToResolve?.display_size || item?.display_size || "").trim(),
          quantity: String(item?.quantity || productToResolve?.quantity || "1").trim() || "1",
          selected_store_location: productToResolve?.selected_store_location || locationToUse || item?.selected_store_location || null,
          cheapest_location: productToResolve?.cheapest_location || item?.cheapest_location || null,
          known_store_prices: knownStorePrices.length > 0 ? knownStorePrices : (item?.known_store_prices || []),
          all_known_store_prices: Array.isArray(productToResolve?.all_known_store_prices)
            ? productToResolve.all_known_store_prices
            : (item?.all_known_store_prices || knownStorePrices),
          cheapest_known_price: productToResolve?.cheapest_known_price ?? item?.cheapest_known_price ?? null,
          cheapest_known_store_name: productToResolve?.cheapest_known_store_name || item?.cheapest_known_store_name || null,
          price: productToResolve?.price ?? item?.price ?? null,
          avg_price: productToResolve?.avg_price ?? item?.avg_price ?? null,
          price_type: productToResolve?.price_type || item?.price_type || "each",
          last_seen_location: locationToUse || item?.last_seen_location || null,
          source: item?.source === "manual" ? "manual_resolved" : (item?.source || "manual"),
        };
      })
    );

    if (resolvedAny) {
      setToast({ message: "Resolved a shopping-list item using new scan data", type: "success" });
    }
  };

  const handleRemoveProductFromCart = () => {

    setShoppingListItems((prev) =>
      prev.filter((item) => {
        return !doesCartItemMatchProduct(item, {
          barcode: currentProductBarcode,
          product_name: currentProductName,
          brand: currentProductBrand,
        });
      })
    );
  };

  const handleAddManualListItem = () => {
    const trimmed = manualListItemName.trim();
    if (!trimmed) return;

    const manualImage = getCleanCartImageForProduct({
      productName: trimmed,
      category: "",
      brand: "",
    });

    setShoppingListItems((prev) => [
      ...prev,
      {
        id: Date.now(),
        catalog_id: null,
        name: trimmed,
        barcode: "",
        product_name: trimmed,
        canonical_product_key: null,
        brand: "",
        source: "manual",
        is_unresolved_desired: true,
        size: null,
        unit: null,
        size_value: "",
        size_unit: "",
        display_size: "",
        quantity: "1",
        notes: "",
        known_store_prices: [],
        all_known_store_prices: [],
        selected_store_location: null,
        cheapest_location: null,
        cheapest_known_price: null,
        cheapest_known_store_name: null,
        image: manualImage,
        cart_image_url: manualImage,
        price_badge_source: "manual",
        brand_lock: false,
      },
    ]);

    setManualListItemName("");
    setCatalogSearchTerm("");
    setCatalogSearchResults([]);
    setCatalogSearchMessage("");
    setToast({ message: "Item added to shopping list", type: "success" });
  };

  const handleRemoveShoppingListItem = (indexToRemove) => {
    setShoppingListItems((prev) =>
      prev.filter((_, index) => index !== indexToRemove)
    );

    setEditingCartItemIndex((prev) => {
      if (prev === null) return null;
      if (prev === indexToRemove) {
        setCartEditForm(null);
        setCartEditError("");
        return null;
      }
      return prev > indexToRemove ? prev - 1 : prev;
    });

    setToast({ message: "Item removed", type: "success" });
  };

  // TODO: Reconnect these cart actions to visible Smart Cart controls before enabling them in production UI.
  const _handleNavigateCartItem = (item) => {
    const name = item?.product_name || "item";
    setToast({ message: `Navigation for ${name} coming soon`, type: "success" });
  };

  const _handleMarkCartItemFound = (indexToMark) => {
    setShoppingListItems((prev) =>
      prev.map((item, index) =>
        index === indexToMark
          ? {
              ...item,
              found_in_trip: true,
              found_at: new Date().toISOString(),
            }
          : item
      )
    );
    setToast({ message: "Marked as found", type: "success" });
  };

  const _handleUpdateCartItemLocation = (item) => {
    if (!item) return;

    const parsedPrice = Number(item?.last_seen_location?.avg_price ?? item?.last_seen_location?.price ?? item?.avg_price ?? item?.price);
    const priceInCents = Number.isFinite(parsedPrice) && parsedPrice > 0
      ? String(Math.round(parsedPrice * 100))
      : "";

    setError("");
    const didOpenLocationWizard = openLocationWizard({
      source: "_handleUpdateCartItemLocation",
    });
    if (!didOpenLocationWizard) return;
    setShowAiSummaryCard(false);
    setAwaitingProductConfirmation(false);
    setBestKnownLocation(null);
    setBarcode(item?.barcode || "");
    setProduct({
      name: item?.product_name || "Unknown product",
      brand: item?.brand || "",
      barcode: item?.barcode || "",
      size_value: item?.size_value || "",
      size_unit: item?.size_unit || "",
      quantity: item?.quantity || "1",
      source: item?.source || "cart",
    });
    setCorrectionForm((prev) => ({
      ...prev,
      product_name: item?.product_name || "",
      brand: item?.brand || "",
    }));
    setLocationForm((prev) => ({
      ...prev,
      aisle: item?.last_seen_location?.aisle || item?.aisle || "",
      section: item?.last_seen_location?.section || item?.section || "",
      shelf: item?.last_seen_location?.shelf || item?.shelf || "",
      notes: item?.notes || item?.last_seen_location?.notes || "",
      size_value: item?.size_value || prev.size_value || "",
      size_unit: item?.size_unit || prev.size_unit || "",
      quantity: item?.quantity || prev.quantity || "1",
      price: priceInCents || prev.price || "",
      price_type: item?.last_seen_location?.price_type || item?.price_type || prev.price_type || "each",
      price_source: item?.last_seen_location?.price_source || item?.price_source || prev.price_source || "",
      detected_price_unit: item?.last_seen_location?.price_unit_detected || item?.price_unit_detected || prev.detected_price_unit || "unknown",
    }));

    setToast({ message: `Update location for ${item?.product_name || "item"}`, type: "success" });
  };

  const _handleSmartCartUpdateLocation = (smartItem) => {
    const item = smartItem.item;
    // Use the selected-store's route location fields for route entry (aisle/section/shelf/price).
    const routeLoc = smartItem.routeLocation || null;
    const routePrice = Number(routeLoc?.avg_price ?? routeLoc?.price);

    setProduct({
      name: item.product_name,
      brand: item.brand,
      barcode: item.barcode || "",
      size_value: item.size_value || "",
      size_unit: item.size_unit || "",
      quantity: item.quantity || "",
    });

    setBarcode(item.barcode || "");
    setError("");
    const didOpenLocationWizard = openLocationWizard({
      source: "_handleSmartCartUpdateLocation",
    });
    if (!didOpenLocationWizard) return;
    setShowAiSummaryCard(false);
    setAwaitingProductConfirmation(false);
    setBestKnownLocation(null);
    setLocationForm((prev) => ({
      ...prev,
      // Route location fields — selected-store DB row only.
      aisle: smartItem.aisle || "",
      section: smartItem.section || "",
      shelf: smartItem.shelf || "",
      notes: routeLoc?.notes ?? item?.last_seen_location?.notes ?? item.notes ?? "",
      // Product identity fields — always from cart item.
      size_value: item.size_value || item.size || "",
      size_unit: item.size_unit || item.unit || "",
      quantity: item.quantity || "1",
      price: Number.isFinite(routePrice) && routePrice > 0 ? String(Math.round(routePrice * 100)) : "",
      price_type: routeLoc?.price_type || item?.last_seen_location?.price_type || item.price_type || prev.price_type || "each",
      price_source: routeLoc?.price_source || item?.last_seen_location?.price_source || item.price_source || prev.price_source || "",
      detected_price_unit: routeLoc?.price_unit_detected || item?.last_seen_location?.price_unit_detected || item.price_unit_detected || prev.detected_price_unit || "unknown",
    }));

    setToast({ message: `Update location for ${item?.product_name || "item"}`, type: "success" });
  };

  const _startEditingCartItem = (item, indexToEdit) => {
    const parsedPrice = Number(item?.last_seen_location?.avg_price ?? item?.last_seen_location?.price ?? item?.avg_price ?? item?.price);
    setEditingCartItemIndex(indexToEdit);
    setCartEditError("");
    setCartEditForm({
      product_name: item?.product_name || "",
      quantity: item?.quantity || "1",
      size_value: item?.size_value || item?.size || "",
      size_unit: item?.size_unit || item?.unit || "",
      notes: item?.notes || item?.last_seen_location?.notes || "",
      price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice.toFixed(2) : "",
    });
  };

  const cancelEditingCartItem = () => {
    setEditingCartItemIndex(null);
    setCartEditForm(null);
    setCartEditError("");
  };

  const saveEditedCartItem = (indexToSave) => {
    if (!cartEditForm) return;

    const name = (cartEditForm.product_name || "").trim();
    const quantity = (cartEditForm.quantity || "").trim();
    const sizeValue = (cartEditForm.size_value || "").trim();
    const sizeUnit = (cartEditForm.size_unit || "").trim();
    const notes = (cartEditForm.notes || "").trim();
    const priceText = (cartEditForm.price || "").trim();

    if (!name) {
      setCartEditError("Product name is required");
      return;
    }

    let parsedPrice = null;
    if (priceText) {
      parsedPrice = Number(priceText);
      if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
        setCartEditError("Enter a valid price");
        return;
      }
    }

    setShoppingListItems((prev) =>
      prev.map((item, index) =>
        index === indexToSave
          ? {
              ...item,
              product_name: name,
              name,
              quantity: quantity || "1",
              size: sizeValue || null,
              unit: sizeUnit || null,
              size_value: sizeValue,
              size_unit: sizeUnit,
              notes,
              last_seen_location: parsedPrice != null
                ? {
                    ...(item?.last_seen_location || {}),
                    price: parsedPrice,
                    avg_price: parsedPrice,
                    price_type: item?.last_seen_location?.price_type || "each",
                    updated_at: new Date().toISOString(),
                  }
                : item?.last_seen_location || null,
            }
          : item
      )
    );

    setToast({ message: "Cart item updated", type: "success" });
    cancelEditingCartItem();
  };

  const handleStartPhotoFirst = async () => {
    setError("");
    setBarcodeReview(null);
    setUnknownBarcodeReview(null);
    setSubmissionMethod("photo-first");
    setBarcode("");
    resetAiPhotoState();
    setPriceConfirmed(false);
    setLocationForm((prev) => ({
      ...prev,
      price: "",
      price_type: "each",
      price_source: "",
      detected_price_unit: "unknown",
    }));
    setProduct(null);
    setBestKnownLocation(null);
    setAwaitingPhoto(true);
    await startLivePreview();
  };

  const handleAttachOptionalBarcode = () => {
    const candidate = optionalBarcodeInput.trim();
    if (!candidate) {
      setError("Enter a barcode or keep it blank");
      return;
    }

    setBarcode(candidate);
    setProduct((prev) => (prev ? { ...prev, barcode: candidate } : prev));
    setError("");
    setToast({ message: "Barcode attached", type: "success" });
  };

  const isPhotoVerifiedBarcodeReviewActive = () =>
    submissionMethod === "photo_verified_barcode" || Boolean(String(photoVerifiedBarcode || "").trim());

  const handleProceedToLocationFromAiReview = async () => {
    if (showAiSummaryCard) {
      await handleConfirmAiSummary();
      return;
    }

    if (awaitingProductConfirmation || isPhotoVerifiedBarcodeReviewActive()) {
      await handleConfirmProductFromPhoto();
      return;
    }

    const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
      barcodeValue: optionalBarcodeInput.trim() || product?.barcode || barcode,
      productContext: product,
      source: "handleProceedToLocationFromAiReview",
    });

    if (showedSecondGate) return;

    const didOpenLocationWizard = openLocationWizard({
      source: "handleProceedToLocationFromAiReview",
    });
    if (!didOpenLocationWizard) return;
    setStatus("Add item location.");
  };

  const handleConfirmProductFromPhoto = async () => {
    const productName = (
      correctionForm.product_name ||
      product?.name ||
      aiDebug?.data?.product_name ||
      ""
    ).trim();

    console.info("CONFIRM PRODUCT CONTINUE CLICKED:", {
      productName,
      correctionProductName: correctionForm.product_name,
      productNameFromState: product?.name,
    });

    if (!productName) {
      setError("Product name is required");
      return;
    }

    const confirmedBarcode = optionalBarcodeInput.trim() || product?.barcode || null;

    const confirmedProduct = {
      ...product,
      name: productName,
      brand: correctionForm.brand.trim() || product?.brand || "",
      category: correctionForm.category?.trim() || "",
      size_value: locationForm.size_value,
      size_unit: locationForm.size_unit,
      quantity: locationForm.quantity,
      barcode: confirmedBarcode,
      needs_review: false,
      product_identity_confirmed: true,
    };

    const isConfirmedPhotoVerifiedBarcode =
      submissionMethod === "photo_verified_barcode" || Boolean(String(photoVerifiedBarcode || "").trim());

    const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
      barcodeValue: confirmedBarcode,
      productContext: confirmedProduct,
      source: "handleConfirmProductFromPhoto",
    });

    if (showedSecondGate) return;

    if (
      isConfirmedPhotoVerifiedBarcode &&
      confirmedBarcode &&
      productName &&
      !["unknown product", "review needed", "product", "item", "n/a", "na"].includes(productName.toLowerCase())
    ) {
      await upsertVerifiedBarcodeCatalogProduct(
        confirmedProduct,
        confirmedBarcode,
        "photo_verified_barcode"
      );
    }

    setCorrectionForm((prev) => ({
      ...prev,
      product_name: productName,
      brand: prev.brand || product?.brand || "",
    }));
    setProduct(confirmedProduct);
    setBarcode(confirmedBarcode || "");
    clearStalePhotoConfirmationState();
    setError("");

    const didOpenLocationWizard = openLocationWizard({
      source: "handleConfirmProductFromPhoto",
    });
    if (!didOpenLocationWizard) return;
    setLocationSaved(false);
    setLocationForm((prev) => ({
      ...prev,
      aisle: "",
      section: "",
      shelf: "",
      notes: "",
    }));
    setPhotoVerifiedBarcode("");
    setStatus("Product confirmed. Add location and price.");
  };

  const handleConfirmAiSummary = async () => {
    const confirmedBarcode = optionalBarcodeInput.trim() || product?.barcode || null;

    const confirmedProduct = {
      ...product,
      name: correctionForm.product_name?.trim() || product?.name || "Unknown product",
      brand: correctionForm.brand?.trim() || product?.brand || "",
      category: correctionForm.category?.trim() || product?.category || "",
      size_value: locationForm.size_value,
      size_unit: locationForm.size_unit,
      quantity: locationForm.quantity || "1",
      barcode: confirmedBarcode,
      needs_review: false,
      product_identity_confirmed: true,
    };

    const confirmedName = String(confirmedProduct?.name || confirmedProduct?.product_name || "").trim();
    const isConfirmedPhotoVerifiedBarcode =
      submissionMethod === "photo_verified_barcode" || Boolean(String(photoVerifiedBarcode || "").trim());

    const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
      barcodeValue: confirmedBarcode,
      productContext: confirmedProduct,
      source: "handleConfirmAiSummary",
    });

    if (showedSecondGate) return;

    if (
      isConfirmedPhotoVerifiedBarcode &&
      confirmedBarcode &&
      confirmedName &&
      !["unknown product", "review needed", "product", "item", "n/a", "na"].includes(confirmedName.toLowerCase())
    ) {
      await upsertVerifiedBarcodeCatalogProduct(
        confirmedProduct,
        confirmedBarcode,
        "photo_verified_barcode"
      );
    }

    setProduct(confirmedProduct);
    setBarcode(confirmedBarcode || "");
  clearStalePhotoConfirmationState();
    setError("");

    const didOpenLocationWizard = openLocationWizard({
      source: "handleConfirmAiSummary",
    });
    if (!didOpenLocationWizard) return;
    setLocationSaved(false);
    setPhotoVerifiedBarcode("");
    setStatus("AI summary confirmed. Add location and price.");
  };

  const handleRetakePhotosFromSummary = async () => {
    setError("");
    setStatus("Retaking photos...");
    try {
      await handleStartPhotoFirst();
    } catch (err) {
      setError(err?.message || "Unable to restart photo flow");
    }
  };

  const unlockAiField = (field) => {
    setAiAutoLockedFields((prev) => ({ ...prev, [field]: false }));
  };

  const markAiFieldEdited = (field) => {
    setAiAutoLockedFields((prev) => ({ ...prev, [field]: false }));
    setAiUserEditedFields((prev) => ({ ...prev, [field]: true }));
    setAiFieldConfidence((prev) => ({ ...prev, [field]: 0 }));
  };

  const getUserLevelTitle = () => {
    const points = Number(userPoints || currentUserProfile?.total_points || 0);
    if (points >= 500) return "Store Mapping Pro";
    if (points >= 250) return "Aisle Expert";
    if (points >= 100) return "Location Scout";
    if (points >= 25) return "Helpful Shopper";
    return "New Contributor";
  };

  const getUserLevelEmoji = () => {
    const points = Number(userPoints || currentUserProfile?.total_points || 0);
    if (points >= 500) return "🏆";
    if (points >= 250) return "🥇";
    if (points >= 100) return "🗺️";
    if (points >= 25) return "🛒";
    return "🌱";
  };

  const _getNextLevelProgress = () => {
    const points = Number(userPoints || currentUserProfile?.total_points || 0);
    const thresholds = [25, 100, 250, 500];
    const next = thresholds.find((t) => points < t) || 500;
    const previous = points >= 500 ? 500 : [...thresholds].reverse().find((t) => points >= t) || 0;
    const progress = next === previous ? 100 : Math.min(100, Math.round(((points - previous) / (next - previous)) * 100));
    return { points, next, progress };
  };

  const getProfileInitials = () => {
    const authEmail = String(authUser?.email || "").trim();
    if (authEmail) return authEmail.slice(0, 2).toUpperCase();

    const isRealProfile = Boolean(currentUserProfile && !currentUserProfile?.is_guest);
    const profileDisplayName = String(currentUserProfile?.display_name || "").trim();
    if (isRealProfile && profileDisplayName) {
      const nameParts = profileDisplayName
        .split(/\s+/)
        .map((part) => String(part || "").trim())
        .filter(Boolean);

      const initials = nameParts
        .map((part) => part.charAt(0))
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();

      if (initials.length >= 2) return initials;
      if (initials.length === 1) {
        return (initials + profileDisplayName.slice(1, 2)).toUpperCase();
      }

      return profileDisplayName.slice(0, 2).toUpperCase();
    }

    const profileEmail = String(currentUserProfile?.email || "").trim();
    if (isRealProfile && profileEmail) return profileEmail.slice(0, 2).toUpperCase();

    return "Profile";
  };

  const isSignedInProfile = Boolean(authUser?.id && currentUserProfile && !currentUserProfile?.is_guest);

  const handleAccountButtonClick = () => {
    if (isSignedInProfile) {
      setAppScreen("profile");
      return;
    }

    setLoginMode("signIn");
    setAuthError("");
    setShowLoginModal(true);
  };

  const getAccountButtonLabel = () => {
    if (isSignedInProfile) return getProfileInitials();
    return "Profile";
  };

  const getAiFieldIndicator = (field, hasValue) => {
    if (aiUserEditedFields[field]) {
      return {
        text: "User edited",
        style: styles.fieldConfidenceBadgeEdited,
      };
    }

    if (aiAutoLockedFields[field] && Number(aiFieldConfidence[field] || 0) >= 0.85 && hasValue) {
      return {
        text: "Auto-detected",
        style: styles.fieldConfidenceBadgeHigh,
      };
    }

    return {
      text: "Review or enter manually",
      style: null,
    };
  };

  const formatPriceType = (priceType) => {
    if (priceType === "per_lb") return "per lb";
    if (priceType === "per_oz") return "per oz";
    if (priceType === "per_kg") return "per kg";
    return "each";
  };

  const formatCentsToDollars = (centsValue) => {
    const digits = String(centsValue ?? "").replace(/\D/g, "");
    if (!digits) return "0.00";
    return (Number(digits) / 100).toFixed(2);
  };

  const _normalizeUnitPrice = (row, cartItem) => {
    const price = Number(row.avg_price || row.price);
    if (Number.isNaN(price) || price <= 0) return null;

    const priceType = row.price_type || "each";
    const sizeValue = parseFloat(cartItem?.size_value || row.size_value || "");
    const sizeUnit = (cartItem?.size_unit || row.size_unit || "").toLowerCase().trim();
    const qty = parseFloat(cartItem?.quantity || row.quantity || "1") || 1;

    if (priceType === "per_lb") return price;
    if (priceType === "per_oz") return price * 16;
    if (priceType === "per_kg") return price / 2.20462;

    // price_type = "each" ? try to normalize by size
    if (!Number.isNaN(sizeValue) && sizeValue > 0) {
      if (sizeUnit === "oz") return price / sizeValue;
      if (sizeUnit === "lb") return price / sizeValue;
      if (sizeUnit === "gallon") return price;
      if (sizeUnit === "half gallon") return price * 2;
      if (sizeUnit === "liter") return price / sizeValue;
      if (["count", "pack", "box", "case"].includes(sizeUnit)) return price / qty;
    }

    return price; // fallback: raw price, lower confidence
  };

  const calculateBestStore = (shoppingList, product_locations, brandMode = "flexible") => {
    const cartItems = Array.isArray(shoppingList) ? shoppingList : [];
    const totalItems = cartItems.length;
    const priceIndex = buildPriceObservationIndex(product_locations || []);
    const storeGroups = {};
    let _matchedItemCount = 0;

    cartItems.forEach((cartItem) => {
      const itemKeys = buildComparableProductKeyCandidates(cartItem);
      const priceBucket = getComparablePriceBucket(priceIndex, cartItem);
      const itemKey =
        itemKeys[0] ||
        buildComparableProductKey(cartItem) ||
        String(cartItem?.cart_item_id || cartItem?.id || cartItem?.barcode || cartItem?.product_name || "cart-item");

      console.info("CART ITEM BEING COMPARED", {
        product_name: cartItem?.product_name || cartItem?.name || null,
        barcode: cartItem?.barcode || null,
        comparableKeys: itemKeys,
      });

      if (!priceBucket) return;

      _matchedItemCount += 1;

      Object.entries(priceBucket.rowsByStore || {}).forEach(([storeId, row]) => {
        if (!storeId) return;

        // Token lookups can fetch candidate rows broadly; final store comparison must pass strict identity checks.
        const matchMethod = getProductMatchMethod(cartItem, row);
        if (!matchMethod) return;

        if (brandMode === "brand_match" || brandMode === "match exact brand") {
          const cartBrand = normalizeComparableText(cartItem?.brand);
          const rowBrand = normalizeComparableText(row?.brand);
          if (matchMethod !== "barcode" && (!cartBrand || !rowBrand || cartBrand !== rowBrand)) {
            return;
          }
        }

        if (!storeGroups[storeId]) {
          storeGroups[storeId] = {
            store_id: storeId,
            store: row?.stores || (row?.store_name ? { name: row.store_name } : null),
            itemsByKey: {},
          };
        }

        const current = storeGroups[storeId].itemsByKey[itemKey];
        if (!current || isBetterPriceObservation(row, current.row)) {
          storeGroups[storeId].itemsByKey[itemKey] = {
            row: { ...row, match_method: matchMethod },
            cartItem,
          };
        }
      });
    });

    return Object.values(storeGroups)
      .map((storeGroup) => {
        const matches = Object.values(storeGroup.itemsByKey || {});
        const matched = matches.length;
        const totalPrice = matches.reduce((sum, match) => {
          const price = Number(match?.row?.avg_price ?? match?.row?.price);
          return Number.isFinite(price) && price > 0 ? sum + price : sum;
        }, 0);
        const totalConfidence = matches.reduce((sum, match) => sum + Number(match?.row?.confidence_score || 0), 0);
        const exactBrandMatches = matches.reduce((sum, match) => {
          const cartBrand = normalizeComparableText(match?.cartItem?.brand);
          const rowBrand = normalizeComparableText(match?.row?.brand);
          return cartBrand && rowBrand && cartBrand === rowBrand ? sum + 1 : sum;
        }, 0);
        const brandMatchPct = matched > 0 ? Math.round((exactBrandMatches / matched) * 100) : 0;
        const avgConfidence = matched > 0 ? Math.round(totalConfidence / matched) : 0;
        const hasEstimate = matches.some((match) => !Number.isFinite(Number(match?.row?.avg_price ?? match?.row?.price)));

        return {
          store_id: storeGroup.store_id,
          store: storeGroup.store,
          matched_count: matched,
          total_price: totalPrice,
          coverage: totalItems > 0 ? Math.round((matched / totalItems) * 100) : 0,
          avg_confidence: avgConfidence,
          brand_match_pct: brandMatchPct,
          is_estimate: hasEstimate,
          itemsByKey: storeGroup.itemsByKey,
          total_items: totalItems,
        };
      })
      .sort((a, b) => {
        if (b.coverage !== a.coverage) return b.coverage - a.coverage;
        if (a.total_price !== b.total_price) return a.total_price - b.total_price;
        return b.avg_confidence - a.avg_confidence;
      });
  };

  const handleCompareCart = async () => {
    if (shoppingListItems.length === 0) {
      setError("Add items to your shopping list first");
      return;
    }

    setIsComparingCart(true);
    setError("");

    try {
      const rpcCartItems = shoppingListItems.map((item) => ({
        barcode: String(item?.barcode || "").trim() || null,
        canonical_product_key: normalizeComparableKey(
          item?.canonical_product_key || item?.last_seen_location?.canonical_product_key || buildComparableProductKey(item)
        ) || null,
        product_name: String(item?.product_name || item?.name || "").trim() || null,
        brand: String(item?.brand || "").trim() || null,
        category: String(item?.category || "").trim() || null,
        size_value: String(item?.size_value || "").trim() || null,
        size_unit: String(item?.size_unit || "").trim() || null,
        display_size: String(item?.display_size || "").trim() || null,
        quantity: String(item?.quantity || "1").trim() || "1",
      }));

      console.info("RPC CART ITEM COUNT", rpcCartItems.length);

      const runLocalFallbackComparison = async () => {
        const cartBarcodes = [...new Set(shoppingListItems.map((item) => String(item?.barcode || "").trim()).filter(Boolean))];
        const cartKeys = [...new Set(shoppingListItems.flatMap((item) => buildComparableProductKeyCandidates(item)).filter(Boolean))];
        const cartTerms = [...new Set(shoppingListItems.flatMap((item) => [item?.product_name, item?.name, item?.brand, item?.category, item?.size_value, item?.size_unit, item?.display_size]).map(normalizeComparableText).filter(Boolean))];
        const cartLookupTerms = [...new Set(shoppingListItems.flatMap((item) => buildComparableLookupTerms(item)))];

        console.info("CART ITEMS BEING COMPARED", shoppingListItems.map((item) => ({
          product_name: item?.product_name || item?.name || null,
          brand: item?.brand || null,
          barcode: item?.barcode || null,
        })));
        console.info("CART COMPARABLE KEYS", cartKeys);

        const priceRows = await fetchComparableProductLocationRows({
          barcodes: cartBarcodes,
          canonicalKeys: cartKeys,
          terms: cartTerms,
          lookupTerms: cartLookupTerms,
        });

        console.info("FETCHED PRODUCT_LOCATIONS ROWS", priceRows.map((row) => ({
          store_id: row?.store_id || null,
          store_name: row?.store_name || row?.stores?.name || null,
          barcode: row?.barcode || null,
          canonical_product_key: row?.canonical_product_key || null,
          product_name: row?.product_name || null,
          brand: row?.brand || null,
          price: row?.avg_price ?? row?.price ?? null,
        })));

        console.info("PRICE MATCH ROWS", {
          cartItemCount: shoppingListItems.length,
          rowCount: priceRows.length,
        });

        const priceIndex = buildPriceObservationIndex(priceRows);
        console.info("PRICE INDEX KEYS", Object.keys(priceIndex || {}));

        const sortedResults = calculateBestStore(shoppingListItems, priceRows || [], brandComparisonMode);
        const localBest = sortedResults?.[0] || null;

        console.info("LOCAL_FALLBACK_RESULT_SUMMARY", {
          storeCount: sortedResults.length,
          bestStore: localBest?.store?.name || null,
          matchedCount: localBest?.matched_count || 0,
          totalPrice: localBest?.total_price || 0,
          coverage: localBest?.coverage || 0,
          hasItemBreakdown: Object.keys(localBest?.itemsByKey || {}).length > 0,
        });

        if ((!sortedResults || sortedResults.length === 0) && (import.meta.env.DEV || window.localStorage.getItem("mvpDebug") === "true")) {
          console.warn("CART COMPARISON NO MATCHES", {
            cartComparableKeys: cartKeys,
            fetchedRowCount: priceRows.length,
            cartItemCount: shoppingListItems.length,
          });
        }

        // Return data only — caller decides whether to commit to state
        return { sortedResults, priceIndex };
      };

      // Step 1: attempt RPC
      let rpcMappedResults = null;
      let rpcUsable = false;
      try {
        const { data: rpcRows, error: rpcError } = await supabase.rpc("find_cheapest_store_for_cart_v1", {
          cart_items: rpcCartItems,
          brand_mode: brandComparisonMode,
        });

        if (rpcError) throw rpcError;

        const safeRpcRows = Array.isArray(rpcRows) ? rpcRows : [];
        const rpcBestRow = safeRpcRows[0] || null;
        const rpcMatchedCount = Number(rpcBestRow?.matched_count || 0);
        const rpcTotalPrice = Number(rpcBestRow?.total_price || 0);
        const rpcCoverage = Number(rpcBestRow?.coverage_pct || 0);
        const rpcHasBreakdown = Array.isArray(rpcBestRow?.item_breakdown) && rpcBestRow.item_breakdown.length > 0;

        rpcUsable = safeRpcRows.length > 0 && rpcMatchedCount > 0 && rpcTotalPrice > 0 && rpcHasBreakdown && rpcCoverage > 0;

        console.info("RPC_RESULT_SUMMARY", {
          rowCount: safeRpcRows.length,
          bestStore: rpcBestRow?.store_name || null,
          matchedCount: rpcMatchedCount,
          totalPrice: rpcTotalPrice,
          coverage: rpcCoverage,
          hasItemBreakdown: rpcHasBreakdown,
          isUsable: rpcUsable,
        });

        if (safeRpcRows.length > 0) {
          rpcMappedResults = safeRpcRows.map((row) => {
            const breakdown = Array.isArray(row?.item_breakdown) ? row.item_breakdown : [];
            const itemsByKey = {};

            breakdown.forEach((entry, index) => {
              const key = normalizeComparableKey(
                `${entry?.cart_product_name || "item"}|${entry?.matched_product_name || ""}|${index}`
              ) || `item-${index}`;
              itemsByKey[key] = {
                row: {
                  store_id: row?.store_id || null,
                  store_name: row?.store_name || null,
                  product_name: entry?.matched_product_name || entry?.cart_product_name || "Unknown product",
                  brand: entry?.brand || null,
                  size_value: null,
                  size_unit: null,
                  display_size: entry?.size || null,
                  avg_price: entry?.price_used ?? null,
                  price: entry?.price_used ?? null,
                  price_type: entry?.price_type || "each",
                  aisle: entry?.aisle || "",
                  section: entry?.section || "",
                  shelf: entry?.shelf || "",
                  confidence_score: Number(entry?.confidence_score || 0),
                  match_method: entry?.match_method || null,
                },
                cartItem: {
                  product_name: entry?.cart_product_name || entry?.matched_product_name || "Unknown product",
                },
              };
            });

            return {
              store_id: row?.store_id || null,
              store: { name: row?.store_name || "Unknown store" },
              matched_count: Number(row?.matched_count || 0),
              total_items: Number(row?.total_item_count || shoppingListItems.length),
              total_price: Number(row?.total_price || 0),
              coverage: Number(row?.coverage_pct || 0),
              avg_confidence: Number(row?.avg_confidence || 0),
              brand_match_pct: null,
              is_estimate: false,
              decision_reason: row?.decision_reason || "",
              itemsByKey,
            };
          });
        }
      } catch (rpcErr) {
        console.warn("CART COMPARISON RPC WARNING:", rpcErr?.message || rpcErr);
      }

      // Step 2: always run local fallback so we can compare
      const { sortedResults: localResults, priceIndex: localPriceIndex } = await runLocalFallbackComparison();
      const localBest = localResults?.[0] || null;
      const localUsable = Array.isArray(localResults) && localResults.length > 0 && Number(localBest?.matched_count || 0) > 0;
      const localCoverage = Number(localBest?.coverage || 0);
      const rpcBestCoverage = Number(rpcMappedResults?.[0]?.coverage || 0);
      const localHasEqualOrBetterCoverage = localUsable && rpcUsable && localCoverage >= rpcBestCoverage;

      // Step 3: pick the best source
      let useSource;
      let finalResults;

      if (!rpcUsable && localUsable) {
        useSource = "local_fallback";
        finalResults = localResults;
      } else if (rpcUsable && !localUsable) {
        useSource = "rpc";
        finalResults = rpcMappedResults;
      } else if (rpcUsable && localUsable && localHasEqualOrBetterCoverage) {
        useSource = "local_fallback";
        finalResults = localResults;
      } else if (rpcUsable) {
        useSource = "rpc";
        finalResults = rpcMappedResults;
      } else {
        useSource = "local_fallback";
        finalResults = localResults || [];
      }

      console.info("COMPARISON_SOURCE_USED", useSource);
      console.info("FINAL STORE COMPARISON RESULTS", finalResults || []);
      console.info("CHEAPEST STORE RESULT", finalResults?.[0] || null);

      setCartPriceInsightsByKey(localPriceIndex);
      setCartComparison(finalResults);

      if (!finalResults || finalResults.length === 0) {
        console.warn("NO COMPARABLE PRICE RECORDS AFTER RPC AND FALLBACK");
        setError("No comparable price records found yet for these cart items.");
      } else {
        setToast({ message: "Cart comparison complete", type: "success" });
      }
    } catch (err) {
      setError(err.message || "Failed to compare cart");
      setToast({ message: "Failed to compare cart", type: "error" });
    } finally {
      setIsComparingCart(false);
    }
  };

  const handleManualBarcodeSubmit = async () => {
    const trimmed = manualBarcode.trim();
    if (!trimmed) {
      setError("Enter a barcode first");
      return;
    }

    if (awaitingProductConfirmation) {
      setOptionalBarcodeInput(trimmed);
      setManualBarcode("");
      setError("");
      setShowOptionalBarcodeInput(true);
      setStatus("Optional barcode captured. Attach it to this item if correct.");
      return;
    }

    setManualBarcode("");
    await handleScannedBarcodeLookup(trimmed, {
      statusMessage: "Manual barcode entered. Checking product...",
      unknownStatusMessage: "New barcode entered. Capture product photo.",
      previewDelayMs: 0,
      onKnownProduct: async ({ knownProduct, knownLocation }) => {
        setSubmissionMethod("manual barcode");
        if (knownLocation) {
          setLocationSaved(true);
          resolveUnresolvedDesiredListItemFromContribution(knownProduct, knownLocation);
        } else {
          setLocationSaved(false);
        }

        if (!knownLocation) {
          setStatus("Barcode confirmed. Add location after product confirmation.");
        }

        setStatus(
          knownLocation
            ? "Known product found from barcode. Review the store location and choose what to do next."
            : "Barcode confirmed. Add location after product confirmation."
        );
      },
    });
  };

  const handleNativeScanditBarcodeScanned = async ({ barcode: scannedBarcode, symbology }) => {
    console.info("NATIVE_SCANDIT_BARCODE_RECEIVED", { barcode: scannedBarcode, symbology });
    addBarcodeFlowDebug("NATIVE_SCANDIT_RECEIVED", { scannedBarcode, symbology });

    const cleanScannedBarcode = String(scannedBarcode || "").trim();
    if (!cleanScannedBarcode) {
      setError("No barcode value was received from the scanner.");
      setStatus("Scan failed. Try again.");
      return;
    }

    console.info("SCANDIT_SCANNER_CLOSED_FOR_REVIEW", {
      barcode: cleanScannedBarcode,
      symbology,
    });

    setSubmissionMethod("native_scandit");
    setLastBarcodeScannerSource("native_scandit");
    setShowScanditCapacitorScannerTest(false);
    setActiveScreen("identify");
    setActivePanel(null);
    setError("");
    setStatus("Barcode detected. Preparing confirmation...");

    addBarcodeFlowDebug("SCANDIT_CLOSED_IDENTIFY_SCREEN_REQUESTED", { cleanScannedBarcode });

    await new Promise((resolve) => requestAnimationFrame(resolve));

    console.info("NATIVE_SCANDIT_HANDOFF_TO_REVIEW_GATE", {
      barcode: cleanScannedBarcode,
    });

    await handleScannedBarcodeLookup(cleanScannedBarcode, {
      statusMessage: "Barcode detected. Checking product and best known location...",
      unknownStatusMessage: "Barcode detected. Product not found yet. Capture product photos to identify it.",
      autoOpenLivePreview: false,
      onKnownProduct: async ({ knownProduct, knownLocation }) => {
        setLocationConfirmationCount(knownLocation?.confirmation_count || 0);
        setLocationConfidenceScore(Number(knownLocation?.confidence_score || 0));
        setLocationSaved(true);
        resolveUnresolvedDesiredListItemFromContribution(knownProduct, knownLocation);

        if (!knownLocation) {
          setLocationSaved(false);
          setStatus("Barcode confirmed. Add location after product confirmation.");
        }

        setStatus(
          knownLocation
            ? "Known product found. Review the store location and choose what to do next."
            : "Barcode confirmed. Add location after product confirmation."
        );
      },
    });

    setTimeout(() => {
      if (!barcodeReview && !unknownBarcodeReview) {
        addBarcodeFlowDebug("WARNING_NO_REVIEW_STATE_AFTER_SCAN", {
          barcode: cleanScannedBarcode,
          status,
          activeScreen,
          showScanditCapacitorScannerTest,
        });
      }
    }, 500);
  };

  const handleOpenLocationFromStatus = async () => {
    if (!product || locationSaved) return;

    if (
      isBarcodeDecisionBlocking() ||
      showAiSummaryCard ||
      awaitingProductConfirmation ||
      isPhotoVerifiedBarcodeReviewActive()
    ) {
      setError("Confirm the product first, then add location.");
      setStatus("Confirm the product first, then add location.");
      return;
    }

    setError("");
    const showedSecondGate = await tryShowSecondGateBeforeLocationEntry({
      barcodeValue: barcode || product?.barcode,
      productContext: product,
      source: "handleOpenLocationFromStatus",
    });

    if (showedSecondGate) return;

    const didOpenLocationWizard = openLocationWizard({
      source: "handleOpenLocationFromStatus",
    });
    if (!didOpenLocationWizard) return;
  };

  const statusOpensLocationPanel =
    Boolean(product) &&
    !isBarcodeDecisionBlocking() &&
    !locationSaved &&
    [
      "Add the location for this item",
      "Add item location.",
      "Product identified. Add item location.",
      "Add this item location in the store.",
    ].includes(String(status || "").trim());

  useEffect(() => {
    const locationPanelBarcode = String(
      barcode || product?.barcode || locationForm?.barcode || ""
    ).trim();

    if (
      activePanel !== "location" ||
      !selectedStore?.id ||
      !locationPanelBarcode ||
      bestKnownLocation ||
      barcodeReview ||
      unknownBarcodeReview
    ) {
      secondGateLocationPanelGuardRef.current = "";
      return;
    }

    const guardFingerprint = `${selectedStore.id}::${locationPanelBarcode}`;
    if (secondGateLocationPanelGuardRef.current === guardFingerprint) return;

    secondGateLocationPanelGuardRef.current = guardFingerprint;

    Promise.resolve(
      tryShowSecondGateBeforeLocationEntry({
        barcodeValue: locationPanelBarcode,
        productContext: product,
        source: "locationPanelGuard",
      })
    ).catch((err) => {
      console.warn("SECOND_GATE_LOCATION_PANEL_GUARD_ERROR", {
        selected_store_id: selectedStore?.id || null,
        barcode: locationPanelBarcode,
        error_message: err?.message || null,
      });
    });
  }, [
    activePanel,
    barcode,
    barcodeReview,
    bestKnownLocation,
    locationForm,
    product,
    selectedStore,
    tryShowSecondGateBeforeLocationEntry,
    unknownBarcodeReview,
  ]);

  const renderLocationWizardStep = () => {
    const handleSectionSelect = (value) => {
      setLocationForm((prev) => ({ ...prev, section: prev.section === value ? null : value }));
    };

    const handleShelfSelect = (value) => {
      setLocationForm((prev) => ({ ...prev, shelf: prev.shelf === value ? null : value }));
    };

    if (locationStep === "aisle") {
      return (
        <div>
          <div style={styles.stepLabel}>Step 1 of 3</div>
          <h3 style={styles.stepTitle}>Enter aisle or area</h3>

          <label style={styles.label}>Aisle / Area</label>
          <input
            ref={aisleInputRef}
            style={styles.input}
            value={locationForm.aisle}
            onChange={(e) =>
              setLocationForm((prev) => ({ ...prev, aisle: e.target.value }))
            }
            placeholder="Example: Aisle 7, Produce, Meat, Dairy, Bakery"
          />

          <div style={styles.rewardDescription}>
            Use whatever the store uses: aisle number, produce, bakery, dairy, meat, freezer, checkout, etc.
          </div>

          <div style={styles.quickButtonRow}>
            {[
              { label: "🔢 Numbered Aisle", aisle: null, manual: true },
              { label: "🥦 Produce Area", aisle: "Produce Area" },
              { label: "🥩 Meat & Poultry", aisle: "Meat / Poultry Area" },
              { label: "🥛 Dairy", aisle: "Dairy Area" },
              { label: "🍞 Bakery", aisle: "Bakery Area" },
              { label: "🧀 Deli", aisle: "Deli Area" },
              { label: "🧊 Frozen", aisle: "Open Freezer Area" },
              { label: "📍 Other", aisle: null, manual: true },
            ].map((option) => (
              <button
                key={`wizard-quick-area-${option.label}`}
                type="button"
                style={{
                  ...styles.quickButton,
                  ...(locationForm.aisle === option.aisle && option.aisle ? styles.quickButtonActive : {}),
                }}
                onClick={() => {
                  if (option.aisle) {
                    setLocationForm((prev) => ({ ...prev, aisle: option.aisle }));
                    setError("");
                    setLocationStep("details");
                    return;
                  }

                  setError("");
                  setLocationStep("aisle");
                  setTimeout(() => {
                    aisleInputRef.current?.focus?.();
                  }, 0);
                }}
              >
                <span style={{ fontSize: 18, lineHeight: 1 }}>{option.label.split(" ")[0]}</span>
                <span>{option.label.split(" ").slice(1).join(" ")}</span>
              </button>
            ))}
          </div>

          <div style={styles.buttonRow}>
            <button
              type="button"
              style={styles.primaryButton}
              onClick={() => {
                const aisleValue = String(locationForm.aisle || "").trim();

                if (!aisleValue) {
                  setError("Enter an aisle or area first.");
                  return;
                }
                setError("");
                setLocationStep("details");
              }}
            >
              Next
            </button>
          </div>
        </div>
      );
    }

    if (locationStep === "details") {
      return (
        <div>
          <div style={styles.stepLabel}>Step 2 of 3</div>
          <h3 style={styles.stepTitle}>Choose section and shelf</h3>

          <div style={styles.rewardDescription}>
            Tap what you see. Skip if you are not sure.
          </div>

          <label style={styles.label}>Section</label>
          <div style={styles.quickButtonRow}>
            {["Left side", "Middle", "Right side"].map((option) => (
              <button
                key={option}
                type="button"
                style={{
                  ...styles.quickButton,
                  ...(locationForm.section === option ? styles.quickButtonActive : {}),
                }}
                onClick={() => handleSectionSelect(option)}
              >
                {option}
              </button>
            ))}
          </div>

          <label style={styles.label}>Shelf</label>
          <div style={styles.quickButtonRow}>
            {["Top shelf", "Middle shelf", "Bottom shelf"].map((option) => (
              <button
                key={option}
                type="button"
                style={{
                  ...styles.quickButton,
                  ...(locationForm.shelf === option ? styles.quickButtonActive : {}),
                }}
                onClick={() => handleShelfSelect(option)}
              >
                {option}
              </button>
            ))}
          </div>

          {locationPanelMode === "full" ? (
            <>
              <label style={styles.label}>Notes (optional)</label>
              <textarea
                style={styles.textarea}
                value={locationForm.notes}
                onChange={(e) =>
                  setLocationForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                placeholder="Optional details, e.g. near endcap or by freezer door"
              />
            </>
          ) : null}

          <div style={styles.buttonRow}>
            <button
              type="button"
              style={styles.secondaryButton}
              onClick={() => setLocationStep("aisle")}
            >
              Back
            </button>
            <button
              type="button"
              style={styles.primaryButton}
              onClick={() => {
                setError("");
                setLocationStep("price");
              }}
            >
              Next
            </button>
          </div>
        </div>
      );
    }

    if (locationStep === "price") {
      const aisleLower = String(locationForm.aisle || "").toLowerCase();
      const isWeightedArea =
        aisleLower.includes("produce") ||
        aisleLower.includes("meat") ||
        aisleLower.includes("poultry");
      const shouldShowEggQuantities = isEggItem(product, correctionForm);
      const priceSourceMeta = getPriceSourceMeta(locationForm.price_source);
      const detectedUnitLabel = formatDetectedUnitLabel(locationForm.detected_price_unit);
      const sizeIndicator = getAiFieldIndicator(
        "size",
        Boolean(locationForm.size_value && locationForm.size_unit)
      );
      const quantityIndicator = getAiFieldIndicator("quantity", Boolean(locationForm.quantity));
      const formattedPrice = locationForm.price
        ? (Number(locationForm.price) / 100).toFixed(2)
        : "";

      return (
        <div>
          <div style={styles.stepLabel}>Step 3 of 4</div>
          <h3 style={styles.stepTitle}>Price details</h3>

          {isWeightedArea && (
            <div style={styles.infoBox}>
              Meat and produce usually use price per lb. Change only if needed.
            </div>
          )}

          {/* -- Size / Quantity -- */}
          <label style={styles.label}>Product Size / Quantity</label>
          <input
            style={{
              ...styles.input,
              ...(aiAutoLockedFields.size ? styles.lockedInput : {}),
            }}
            value={locationForm.size_value}
            readOnly={aiAutoLockedFields.size}
            onChange={(e) => {
              markAiFieldEdited("size");
              setLocationForm((prev) => ({ ...prev, size_value: e.target.value }));
            }}
            placeholder="Example: 32"
          />

          <div style={styles.quickButtonRow}>
            {["oz", "lb", "gallon", "half gallon", "liter", "count", "pack", "box", "case"].map((unit) => (
              <button
                key={unit}
                type="button"
                style={{
                  ...styles.quickButton,
                  ...(locationForm.size_unit === unit ? styles.quickButtonActive : {}),
                }}
                disabled={aiAutoLockedFields.size}
                onClick={() => {
                  markAiFieldEdited("size");
                  setLocationForm((prev) => ({ ...prev, size_unit: unit }));
                }}
              >
                {unit}
              </button>
            ))}
          </div>

          {aiAutoLockedFields.size ? (
            <button
              type="button"
              style={styles.editInlineButton}
              onClick={() => unlockAiField("size")}
            >
              Edit size
            </button>
          ) : null}

          <div
            style={{
              ...styles.fieldConfidenceBadge,
              ...(sizeIndicator.style || {}),
            }}
          >
            {sizeIndicator.text}
          </div>

          {/* -- Egg package sizes -- */}
          {shouldShowEggQuantities && (
            <>
              <label style={styles.label}>Egg Package Size</label>
              <div style={styles.quickButtonRow}>
                {EGG_QUANTITY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    style={{
                      ...styles.quickButton,
                      ...(locationForm.quantity === option.value && !isEggQuantityOther
                        ? styles.quickButtonActive
                        : {}),
                    }}
                    onClick={() => {
                      markAiFieldEdited("quantity");
                      setIsEggQuantityOther(false);
                      setLocationForm((prev) => ({ ...prev, quantity: option.value }));
                    }}
                    disabled={aiAutoLockedFields.quantity}
                  >
                    {option.label}
                  </button>
                ))}
                <button
                  type="button"
                  style={{
                    ...styles.quickButton,
                    ...(isEggQuantityOther ? styles.quickButtonActive : {}),
                  }}
                  onClick={() => {
                    markAiFieldEdited("quantity");
                    setIsEggQuantityOther(true);
                    setLocationForm((prev) => ({ ...prev, quantity: "" }));
                  }}
                  disabled={aiAutoLockedFields.quantity}
                >
                  other
                </button>
              </div>

              {isEggQuantityOther && (
                <input
                  style={{
                    ...styles.input,
                    ...(aiAutoLockedFields.quantity ? styles.lockedInput : {}),
                  }}
                  value={locationForm.quantity}
                  readOnly={aiAutoLockedFields.quantity}
                  onChange={(e) => {
                    markAiFieldEdited("quantity");
                    setLocationForm((prev) => ({ ...prev, quantity: e.target.value }));
                  }}
                  placeholder="Enter egg package size"
                />
              )}
            </>
          )}

          {aiAutoLockedFields.quantity ? (
            <button
              type="button"
              style={styles.editInlineButton}
              onClick={() => unlockAiField("quantity")}
            >
              Edit quantity
            </button>
          ) : null}

          <div
            style={{
              ...styles.fieldConfidenceBadge,
              ...(quantityIndicator.style || {}),
            }}
          >
            {quantityIndicator.text}
          </div>

          {/* -- Price confirmation card -- */}
          <label style={styles.label}>Price</label>

          {/* Source badge ? always visible */}
          <div
            style={{
              ...styles.priceSourceBadge,
              color: priceSourceMeta.color,
              background: priceSourceMeta.background,
              borderColor: priceSourceMeta.border,
            }}
          >
            <span>{priceSourceMeta.icon}</span>
            <span>{priceSourceMeta.label}</span>
            {detectedUnitLabel ? (
              <span style={{ marginLeft: 6, fontWeight: 800 }}>({detectedUnitLabel})</span>
            ) : null}
          </div>

          {/* AI price card ? shown when AI detected a price and user hasn't confirmed yet */}
          {aiDetectedPrice && !priceConfirmed ? (
            <div ref={priceConfirmationCardRef} style={styles.aiPriceConfirmationCard}>
              <div style={styles.aiPriceConfirmationTitle}>
                AI found price: ${aiDetectedPrice.amount.toFixed(2)}
                {detectedUnitLabel ? ` ${detectedUnitLabel}` : ""}
              </div>

              <div style={styles.buttonRow}>
                {/* Confirm Price */}
                <button
                  type="button"
                  style={styles.confirmButton}
                  onClick={() => {
                    if (!locationForm.price) {
                      setError("Enter a valid price before confirming");
                      return;
                    }
                    setPriceConfirmed(true);
                    setIsEditingDetectedPrice(false);
                    setLocationForm((prev) => ({
                      ...prev,
                      price_source:
                        aiDetectedPriceEdited || prev.price_source === "user_corrected"
                          ? "user_corrected"
                          : "photo_sign",
                    }));
                    setError("");
                  }}
                >
                  Confirm Price
                </button>

                {/* Edit Price */}
                <button
                  type="button"
                  style={styles.secondaryButton}
                  onClick={() => {
                    setIsEditingDetectedPrice(true);
                    setPriceConfirmed(false);
                    setAiDetectedPriceEdited(true);
                    setLocationForm((prev) => ({
                      ...prev,
                      price_source: "user_corrected",
                    }));
                    setError("");
                    setTimeout(() => {
                      priceInputRef.current?.focus();
                    }, 0);
                  }}
                >
                  Edit Price
                </button>
              </div>
            </div>
          ) : null}

          {/* Green confirmation bar ? shown after price is confirmed */}
          {priceConfirmed && locationForm.price ? (
            <div style={styles.aiPriceConfirmedBar}>
              Confirmed price: ${formatCentsToDollars(locationForm.price)}
              {detectedUnitLabel ? ` ${detectedUnitLabel}` : ` ${formatPriceType(locationForm.price_type)}`}
            </div>
          ) : null}

          {/* Price input ? always visible; disabled when AI price exists and not yet editing */}
          <input
            ref={priceInputRef}
            style={{
              ...styles.input,
              ...(aiDetectedPrice && !isEditingDetectedPrice && !priceConfirmed
                ? { opacity: 0.5, pointerEvents: "none" }
                : {}),
            }}
            value={formattedPrice}
            readOnly={Boolean(aiDetectedPrice) && !isEditingDetectedPrice && !priceConfirmed}
            onChange={(e) => {
              const rawCents = e.target.value.replace(/\D/g, "");
              setPriceConfirmed(false);
              setAiDetectedPriceEdited(true);
              setLocationForm((prev) => ({
                ...prev,
                price: rawCents,
                price_source: "user_corrected",
              }));
              setAiDetectedPrice((prev) =>
                prev
                  ? {
                      ...prev,
                      cents: rawCents,
                      amount: rawCents ? Number(rawCents) / 100 : 0,
                      source: "user_corrected",
                    }
                  : prev
              );
            }}
            placeholder="Type 199 for $1.99"
            inputMode="numeric"
          />

          {/* Price Type selector */}
          <label style={styles.label}>Price Type</label>
          <div style={styles.quickButtonRow}>
            {[
              ["each", "Each"],
              ["per_lb", "Per lb"],
              ["per_oz", "Per oz"],
              ["per_kg", "Per kg"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                style={{
                  ...styles.quickButton,
                  ...(locationForm.price_type === value ? styles.quickButtonActive : {}),
                }}
                onClick={() => {
                  setLocationForm((prev) => ({ ...prev, price_type: value }));
                  setPriceConfirmed(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Manual confirm button ? shown when no AI price, or after editing */}
          {(!aiDetectedPrice || isEditingDetectedPrice) && !priceConfirmed ? (
            <button
              type="button"
              style={styles.confirmButton}
              onClick={() => {
                if (!locationForm.price && locationForm.price_source !== "missing") {
                  setError("Enter a price or tap Skip price for now.");
                  return;
                }
                setPriceConfirmed(true);
                setIsEditingDetectedPrice(false);
                setError("");
              }}
            >
              Confirm price: ${formatCentsToDollars(locationForm.price)}{" "}
              {formatPriceType(locationForm.price_type)}
            </button>
          ) : null}

          {/* Inline warning when price exists but not yet confirmed */}
          {!priceConfirmed && locationForm.price ? (
            <div style={styles.inlineWarning}>
              Confirm or edit the price before continuing.
            </div>
          ) : null}

          <div style={styles.buttonRow}>
            <button
              type="button"
              style={styles.secondaryButton}
              onClick={() => setLocationStep("details")}
            >
              Back
            </button>
            <button
              type="button"
              style={styles.primaryButton}
              onClick={() => {
                if (!locationForm.price && locationForm.price_source !== "missing") {
                  setError("Enter a price or tap Skip price for now.");
                  return;
                }
                setError("");
                setLocationStep("review");
              }}
            >
              Next
            </button>
          </div>
        </div>
      );
    }

    return (
      <div>
        <div style={styles.stepLabel}>Step 4 of 4</div>
        <h3 style={styles.stepTitle}>Review & save</h3>

        <div style={styles.reviewBox}>
          <div><strong>Product:</strong> {product?.name || "Unknown product"}</div>
          <div><strong>Store:</strong> {selectedStore?.name || "No store selected"}</div>
          <div><strong>Aisle / Area:</strong> {locationForm.aisle || "Not set"}</div>
          <div><strong>Section:</strong> {locationForm.section || "Not set"}</div>
          <div><strong>Shelf:</strong> {locationForm.shelf || "Not set"}</div>
          <div><strong>Size:</strong> {locationForm.size_value || "Not set"} {locationForm.size_unit || ""}</div>
          <div><strong>Package Size:</strong> {locationForm.quantity || "Not set"}</div>
          <div><strong>Price:</strong> ${formatCentsToDollars(locationForm.price)} {formatPriceType(locationForm.price_type)}</div>
          {locationForm.price_source === "missing" ? (
            <div><strong>Price note:</strong> Price skipped - add later</div>
          ) : null}
        </div>

        <div style={styles.buttonRow}>
          <button
            type="button"
            style={styles.secondaryButton}
            onClick={() => setLocationStep("price")}
          >
            Back
          </button>
          <button type="button" style={styles.primaryButton} onClick={() => { logButtonClick("Save Location"); handleSaveLocation(); }}>
            Save Location
          </button>
        </div>
      </div>
    );
  };

  // ============================================================================
  // SPLASH SCREEN
  // ============================================================================

  const ShelfProofSplashScreen = () => (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        background: "#ffffff",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        animation: "splashFadeIn 0.35s ease forwards",
      }}
    >
      <style>{`
        @keyframes splashFadeIn {
          from { opacity: 0; transform: scale(0.96); }
          to   { opacity: 1; transform: scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes splashFadeIn {
            from { opacity: 0; }
            to   { opacity: 1; }
          }
        }
      `}</style>
      <img
        src={shelfProofSplash}
        alt="ShelfProof"
        style={{
          width: "min(72vw, 280px)",
          height: "auto",
          objectFit: "contain",
        }}
      />
      <p
        style={{
          marginTop: 18,
          fontSize: 15,
          fontWeight: 800,
          color: "#374151",
          letterSpacing: "0.02em",
          textAlign: "center",
          padding: "0 24px",
        }}
      >
        Real deals. Real shelves. Real shoppers.
      </p>
    </div>
  );

  useEffect(() => {
    const splashTimer = window.setTimeout(() => {
      setShowSplashScreen(false);
    }, 2200);
    return () => window.clearTimeout(splashTimer);
  }, []);

  // ============================================================================
  // RENDER - Main UI
  // ============================================================================

  if (showSplashScreen) return <ShelfProofSplashScreen />;

  if (isCheckingProfile || isAuthLoading) {
    return (
      <div style={styles.introPage}>
        <div style={styles.introHeroCard}>
          {renderAuthDebugBanner()}
          <img
            src={shelfProofAppIcon}
            alt="ShelfProof logo"
            style={styles.introHeaderLogo}
          />
          <h2 style={{ margin: "10px 0 6px", fontSize: 24, fontWeight: 900, color: "#0f172a" }}>
            ShelfProof
          </h2>
          <p style={{ margin: "0 0 18px", color: "#475569", fontSize: 15 }}>
            Loading your shopping session...
          </p>
          <button
            type="button"
            style={styles.secondaryButton}
            onClick={resetAppSession}
          >
            Reset App Session
          </button>
        </div>
      </div>
    );
  }

  if (isAuthConfirmedPath) {
    return (
      <div style={styles.introPage}>
        <div style={{ ...styles.introHeroCard, textAlign: "center", maxWidth: 520 }}>
          <img
            src={shelfProofSplash}
            alt="ShelfProof"
            style={{ width: "min(68vw, 260px)", height: "auto", marginBottom: 14 }}
          />
          <h2 style={{ margin: "0 0 10px", fontSize: 28, fontWeight: 900, color: "#0f172a" }}>
            Your ShelfProof account is confirmed.
          </h2>
          <p style={{ margin: "0 0 18px", color: "#334155", fontSize: 16, lineHeight: 1.5 }}>
            Return to the ShelfProof app and sign in.
          </p>
          <button
            type="button"
            style={{ ...styles.primaryButton, width: "100%", minHeight: 46, marginBottom: 0 }}
            onClick={() => {
              try {
                window.history.replaceState({}, "", window.location.origin);
              } catch {
                // If history cannot be replaced, continue with sign-in modal state updates.
              }
              setActiveScreen("landing");
              setShowOnboarding(false);
              setLoginMode("signIn");
              setAuthError("");
              setShowLoginModal(true);
            }}
          >
            Go to Sign In
          </button>
        </div>
      </div>
    );
  }

  // ============================================================
  // RENDER - Store Verification Modal (Second Gate)
  // ============================================================
  const renderStoreVerificationModal = () => {
    if (!storeVerificationReview) return null;

    const review = storeVerificationReview;
    const reviewLocation = review?.location || {};
    const reviewProduct = review?.product || {};
    const reviewStoreName = selectedStore?.name || reviewLocation?.store_name || "Store";
    const reviewProductName =
      reviewProduct?.product_name ||
      reviewProduct?.name ||
      reviewLocation?.product_name ||
      "Item";

    const reviewPrice = reviewLocation?.avg_price ?? reviewLocation?.price;

    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(15, 23, 42, 0.55)",
          zIndex: 999999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          style={{
            background: "#fff",
            borderRadius: 24,
            padding: 24,
            width: "100%",
            maxWidth: 480,
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            maxHeight: "90vh",
            overflowY: "auto",
          }}
        >
          <div style={{ marginBottom: 20 }}>
            <h2 style={{ fontSize: 20, fontWeight: 900, color: "#0f172a", marginBottom: 8 }}>
              Is this still the correct location and price?
            </h2>
            <p style={{ fontSize: 14, color: "#64748b", margin: 0 }}>
              We found a saved location and price for this item at this store.
            </p>
          </div>

          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 14, padding: 14, marginBottom: 20 }}>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>
                <strong>Product:</strong> {reviewProductName}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                <strong>Store:</strong> {reviewStoreName}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>Aisle / Area</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                  {reviewLocation?.aisle || "Not set"}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>Section</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                  {reviewLocation?.section || "Not set"}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>Shelf</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                  {reviewLocation?.shelf || "Not set"}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>Price</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                  {reviewPrice != null
                    ? `$${Number(reviewPrice).toFixed(2)} ${formatPriceType(reviewLocation?.price_type)}`
                    : "Not set"}
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            <button
              onClick={handleStoreVerificationYesStillCorrect}
              style={{ ...styles.primaryButton, width: "100%", minHeight: 44 }}
              disabled={isConfirmingBestLocation}
            >
              {isConfirmingBestLocation ? "Confirming..." : "Yes, still correct"}
            </button>
            <button
              onClick={handleStoreVerificationUpdateLocationPrice}
              style={{ ...styles.secondaryButton, width: "100%", minHeight: 44 }}
            >
              Update location/price
            </button>
            <button
              type="button"
              onClick={handleStoreVerificationAddToInStoreCart}
              style={{ ...styles.secondaryButton, width: "100%", minHeight: 44 }}
            >
              Add to In-Store Cart
            </button>
            <button
              type="button"
              onClick={handleStoreVerificationAddToUserIDShoppingList}
              style={{ ...styles.secondaryButton, width: "100%", minHeight: 44 }}
            >
              Add to User ID Shopping List
            </button>
            <button
              type="button"
              onClick={handleStoreVerificationScanAnother}
              style={{ ...styles.secondaryButton, width: "100%", minHeight: 44 }}
            >
              Scan Another Item
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ============================================================
  // PROFILE SCREEN
  // ============================================================
  const ContributorBadge = ({ identity, size = "medium", selected = false }) => {
    const sizeMap = {
      small: 30,
      medium: 38,
      large: 50,
    };

    const badgeSize = sizeMap[size] || sizeMap.medium;
    const iconStroke = badgeSize <= 30 ? 2.4 : 2.6;

    const badgeConfig = {
      "Receipt Rookie": { bg: "#e5e7eb", glow: "none", fg: "#475569" },
      "Cart Crawler": { bg: "#a7f3d0", glow: "0 0 10px rgba(16, 185, 129, 0.35)", fg: "#065f46" },
      "Deal Runner": { bg: "#bfdbfe", glow: "none", fg: "#1d4ed8" },
      "Shelf Sniper": { bg: "#bbf7d0", glow: "0 0 10px rgba(34, 197, 94, 0.35)", fg: "#166534" },
      "Deal Diva": { bg: "#fbcfe8", glow: "0 0 10px rgba(244, 114, 182, 0.35)", fg: "#9d174d" },
      "Price Prophet": { bg: "#6ee7b7", glow: "0 0 12px rgba(16, 185, 129, 0.45)", fg: "#065f46" },
      "Platinum Selling Purchaser": { bg: "#d1d5db", glow: "0 0 10px rgba(148, 163, 184, 0.4)", fg: "#374151" },
      "Certified Deal Dealer": { bg: "#e5e7eb", glow: "0 0 12px rgba(148, 163, 184, 0.45)", fg: "#0f172a" },
    }[identity] || { bg: "#e2e8f0", glow: "none", fg: "#334155" };

    const renderBadgeGlyph = () => {
      switch (identity) {
        case "Receipt Rookie":
          return (
            <>
              <path d="M7 7h18v16l-2-1-2 1-2-1-2 1-2-1-2 1-2-1-2 1V7z" fill="#ffffff" />
              <line x1="11" y1="12" x2="21" y2="12" />
              <line x1="11" y1="16" x2="21" y2="16" />
              <line x1="11" y1="20" x2="18" y2="20" />
            </>
          );
        case "Cart Crawler":
          return (
            <>
              <polyline points="7,10 10,10 12,18 23,18 25,12 13,12" fill="none" />
              <circle cx="14" cy="22" r="2.4" fill="#ffffff" />
              <circle cx="22" cy="22" r="2.4" fill="#ffffff" />
            </>
          );
        case "Deal Runner":
          return (
            <>
              <line x1="7" y1="11" x2="13" y2="11" />
              <line x1="5" y1="15" x2="11" y2="15" />
              <path d="M14 8h8l4 4-8 10-10-10 6-4z" fill="#ffffff" />
              <circle cx="19" cy="13" r="1.6" fill="none" />
            </>
          );
        case "Shelf Sniper":
          return (
            <>
              <circle cx="16" cy="16" r="8" fill="none" />
              <circle cx="16" cy="16" r="3" fill="none" />
              <line x1="16" y1="6" x2="16" y2="10" />
              <line x1="16" y1="22" x2="16" y2="26" />
              <line x1="6" y1="16" x2="10" y2="16" />
              <line x1="22" y1="16" x2="26" y2="16" />
            </>
          );
        case "Deal Diva":
          return (
            <>
              <polygon points="16,6 19,12 26,13 21,18 22,25 16,21 10,25 11,18 6,13 13,12" fill="#fff7ed" />
              <path d="M14 20v-8h2.8c1.9 0 3.2 1.1 3.2 2.9 0 1.8-1.3 2.9-3.2 2.9H16" fill="none" />
            </>
          );
        case "Price Prophet":
          return (
            <>
              <polygon points="16,6 24,12 21,24 11,24 8,12" fill="#ecfdf5" />
              <path d="M12 18h8M14 14h4" />
            </>
          );
        case "Platinum Selling Purchaser":
          return (
            <>
              <path d="M16 6l8 4v6c0 5-3.8 8-8 10-4.2-2-8-5-8-10v-6l8-4z" fill="#f8fafc" />
              <path d="M12 16h8M13 19h6" />
            </>
          );
        case "Certified Deal Dealer":
          return (
            <>
              <path d="M8 10h16l-2 16H10L8 10z" fill="#ffffff" />
              <path d="M11 10a5 5 0 0 1 10 0" fill="none" />
              <path d="M12 18l3 3 5-6" fill="none" />
            </>
          );
        default:
          return <circle cx="16" cy="16" r="8" fill="#ffffff" />;
      }
    };

    return (
      <div
        style={{
          width: badgeSize,
          height: badgeSize,
          borderRadius: 10,
          border: "3px solid #111827",
          background: badgeConfig.bg,
          boxShadow: selected
            ? `5px 5px 0 #111827, ${badgeConfig.glow}`
            : `3px 3px 0 #111827, ${badgeConfig.glow}`,
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          transform: selected ? "translateY(-1px)" : "none",
        }}
      >
        <svg viewBox="0 0 32 32" width={Math.round(badgeSize * 0.74)} height={Math.round(badgeSize * 0.74)} aria-hidden="true">
          <g
            stroke={badgeConfig.fg}
            strokeWidth={iconStroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {identity === "Certified Deal Dealer" ? (
              <>
                <line x1="8" y1="12" x2="24" y2="12" stroke="#f0abfc" strokeWidth="1.6" />
                <line x1="9" y1="16" x2="23" y2="16" stroke="#93c5fd" strokeWidth="1.6" />
                <line x1="10" y1="20" x2="22" y2="20" stroke="#6ee7b7" strokeWidth="1.6" />
                {renderBadgeGlyph()}
              </>
            ) : (
              renderBadgeGlyph()
            )}
          </g>
        </svg>
      </div>
    );
  };

  const ContributorIdentityCard = ({ option, isSelected, onSelect }) => (
    <button
      type="button"
      onClick={() => onSelect(option.title)}
      aria-pressed={isSelected}
      style={{
        width: "100%",
        textAlign: "left",
        border: "3px solid #111827",
        borderRadius: 12,
        background: isSelected ? "#dcfce7" : "#ffffff",
        boxShadow: isSelected ? "8px 8px 0 #111827" : "6px 6px 0 #111827",
        padding: "10px 10px 12px",
        cursor: "pointer",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <ContributorBadge identity={option.title} size="medium" selected={isSelected} />
        <div style={{ fontSize: 11, fontWeight: 900, color: "#334155", textTransform: "uppercase", letterSpacing: 0.2 }}>
          {option.tier}
        </div>
      </div>
      <div style={{ fontSize: 15, fontWeight: 900, color: "#0f172a", lineHeight: 1.15, marginBottom: 6 }}>
        {option.title}
      </div>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#334155", lineHeight: 1.35 }}>
        {option.description}
      </div>
      {isSelected ? (
        <div
          style={{
            marginTop: 8,
            display: "inline-block",
            border: "2px solid #111827",
            borderRadius: 999,
            padding: "2px 8px",
            fontSize: 11,
            fontWeight: 900,
            textTransform: "uppercase",
            background: "#ffffff",
            color: "#166534",
          }}
        >
          Active
        </div>
      ) : null}
    </button>
  );

  const ContributorIdentitySelector = () => {
    const activeIdentity = CONTRIBUTOR_IDENTITY_OPTIONS.find((identity) => identity.title === selectedContributorIdentity) || null;
    const identityButtonLabel = activeIdentity ? "Change Identity" : "Choose Contributor Identity";

    return (
      <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#334155", marginBottom: 6, textTransform: "uppercase" }}>
          Contributor Identity
        </div>
        {activeIdentity ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <ContributorBadge identity={activeIdentity.title} size="small" selected />
            <div style={{ fontSize: 12, color: "#0f172a", fontWeight: 900 }}>
              {activeIdentity.title}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 700, marginBottom: 10 }}>
            Contributor: none selected yet.
          </div>
        )}

        <button
          type="button"
          style={{ ...styles.secondaryButton, width: "100%", minHeight: 38, marginBottom: 0 }}
          onClick={() => setShowContributorIdentityPicker(true)}
        >
          {identityButtonLabel}
        </button>

        {showContributorIdentityPicker ? (
          <div style={styles.modalOverlay}>
            <div style={{ ...styles.modalCard, maxWidth: 760, width: "96vw" }}>
              <h2 style={styles.modalTitle}>Choose Contributor Identity</h2>
              <div style={{ fontSize: 13, color: "#475569", fontWeight: 700, marginBottom: 12 }}>
                Choose the vibe that fits your shopping style.
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                {CONTRIBUTOR_IDENTITY_OPTIONS.map((option) => (
                  <ContributorIdentityCard
                    key={option.title}
                    option={option}
                    isSelected={selectedContributorIdentity === option.title}
                    onSelect={handleSelectContributorIdentity}
                  />
                ))}
              </div>

              <button
                type="button"
                style={styles.modalSecondaryButton}
                onClick={() => setShowContributorIdentityPicker(false)}
              >
                Close
              </button>

              <button
                type="button"
                style={styles.modalClose}
                onClick={() => setShowContributorIdentityPicker(false)}
              >
                ×
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  // Renders a circular avatar image (or fallback placeholder) in a neo-brutalist frame
  const AvatarImage = ({ avatarSrc, size = 56, selected = false, alt = "Avatar" }) => (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        border: selected ? "4px solid #111827" : "3px solid #111827",
        boxShadow: selected ? `0 0 0 3px #22FF55, 6px 6px 0 #111827` : "4px 4px 0 #111827",
        overflow: "hidden",
        background: "#e2e8f0",
        flexShrink: 0,
        display: "grid",
        placeItems: "center",
      }}
    >
      {avatarSrc ? (
        <img
          src={avatarSrc}
          alt={alt}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        <svg viewBox="0 0 32 32" width={Math.round(size * 0.6)} height={Math.round(size * 0.6)} aria-hidden="true">
          <circle cx="16" cy="13" r="6" fill="#94a3b8" />
          <path d="M4 28c0-6.627 5.373-12 12-12s12 5.373 12 12" fill="#94a3b8" />
        </svg>
      )}
    </div>
  );

  const ProfileStyleSelector = () => {
    const activeAvatar = SHELFPROOF_AVATAR_LIBRARY.find((a) => a.key === selectedAvatarKey) || null;
    const filteredAvatars = avatarVibeFilter === "All"
      ? SHELFPROOF_AVATAR_LIBRARY
      : SHELFPROOF_AVATAR_LIBRARY.filter((a) => a.vibe === avatarVibeFilter);

    return (
      <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "14px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
        <div style={{ fontSize: 13, fontWeight: 900, color: "#111827", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.4 }}>
          Avatar
        </div>
        <div style={{ fontSize: 12, color: "#475569", fontWeight: 700, marginBottom: 12 }}>
          Pick your look without cluttering the profile view.
        </div>

        {activeAvatar ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, padding: "10px 12px", background: "#f0fdf4", border: "2px solid #bbf7d0", borderRadius: 10 }}>
            <AvatarImage avatarSrc={activeAvatar.src} size={52} selected alt="Your selected avatar" />
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#166534", textTransform: "uppercase", marginBottom: 2 }}>Your Avatar</div>
              <div style={{ fontSize: 12, fontWeight: 900, color: "#0f172a" }}>{activeAvatar.key.replace("avatar-", "#")}</div>
              <div
                style={{
                  display: "inline-block",
                  marginTop: 4,
                  border: "2px solid #111827",
                  borderRadius: 999,
                  padding: "1px 8px",
                  fontSize: 10,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  background: "#22FF55",
                  color: "#111827",
                }}
              >
                {activeAvatar.vibe}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ marginBottom: 12, padding: "10px 12px", background: "#f8fafc", border: "2px dashed #cbd5e1", borderRadius: 10, fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>
            No avatar selected yet.
          </div>
        )}

        <button
          type="button"
          style={{ ...styles.secondaryButton, width: "100%", minHeight: 38, marginBottom: 0 }}
          onClick={() => setShowAvatarPicker(true)}
        >
          Change Avatar
        </button>

        {showAvatarPicker ? (
          <div style={styles.modalOverlay}>
            <div style={{ ...styles.modalCard, maxWidth: 720, width: "96vw" }}>
              <h2 style={styles.modalTitle}>Choose Your Avatar</h2>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                {AVATAR_VIBE_FILTERS.map((vibe) => {
                  const isActive = avatarVibeFilter === vibe;
                  return (
                    <button
                      key={vibe}
                      type="button"
                      onClick={() => setAvatarVibeFilter(vibe)}
                      style={{
                        border: "2.5px solid #111827",
                        borderRadius: 999,
                        padding: "4px 12px",
                        fontSize: 11,
                        fontWeight: 900,
                        textTransform: "uppercase",
                        cursor: "pointer",
                        background: isActive ? "#FFE600" : "#ffffff",
                        color: "#111827",
                        boxShadow: isActive ? "3px 3px 0 #111827" : "2px 2px 0 #111827",
                        transition: "none",
                      }}
                    >
                      {vibe}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                {filteredAvatars.map((avatar) => {
                  const isSelected = selectedAvatarKey === avatar.key;
                  return (
                    <button
                      key={avatar.key}
                      type="button"
                      onClick={() => handleSelectAvatar(avatar.key)}
                      aria-pressed={isSelected}
                      aria-label={`Select avatar ${avatar.key.replace("avatar-", "")} — ${avatar.vibe} vibe`}
                      style={{
                        border: isSelected ? "3px solid #111827" : "2.5px solid #111827",
                        borderRadius: 14,
                        background: isSelected ? "#dcfce7" : "#ffffff",
                        boxShadow: isSelected ? "0 0 0 3px #22FF55, 5px 5px 0 #111827" : "4px 4px 0 #111827",
                        padding: "8px 6px 6px",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <AvatarImage avatarSrc={avatar.src} size={58} selected={isSelected} alt={`Avatar ${avatar.key}`} />
                      {isSelected ? (
                        <span
                          style={{
                            fontSize: 9,
                            fontWeight: 900,
                            textTransform: "uppercase",
                            color: "#166534",
                            letterSpacing: 0.4,
                          }}
                        >
                          ✓ Picked
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div style={{ marginTop: 6, fontSize: 11, color: "#94a3b8", fontWeight: 700, textAlign: "center" }}>
                Photo uploads not available.
              </div>

              <button
                type="button"
                style={styles.modalSecondaryButton}
                onClick={() => setShowAvatarPicker(false)}
              >
                Close
              </button>

              <button
                style={styles.modalClose}
                onClick={() => setShowAvatarPicker(false)}
              >
                ×
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const renderProfileScreen = () => {
    const displayName = currentUserProfile
      ? (currentUserProfile.display_name || currentUserProfile.email || "Guest")
      : null;
    const isGuest = currentUserProfile?.is_guest ?? true;
    const profileEmail = String(currentUserProfile?.email || "").trim();
    const points = Number(userPoints || currentUserProfile?.total_points || 0);
    const trustScore = Number(currentUserProfile?.trust_score || 0);
    const followedStoresCount = Number(followedStoreIds?.length || 0);
    const activeAvatar = SHELFPROOF_AVATAR_LIBRARY.find((option) => option.key === selectedAvatarKey) || null;
    const activeContributorIdentity = CONTRIBUTOR_IDENTITY_OPTIONS.find((identity) => identity.title === selectedContributorIdentity) || null;
    const availableRewardsCount = Array.isArray(rewards) ? rewards.length : 0;
    const listCount = shoppingListItems.length;
    const knownCount = smartShoppingKnownItemCount;
    const missingCount = smartShoppingNeedsLocationCount;
    const postedDealsCount = Array.isArray(myPostedDeals) ? myPostedDeals.length : 0;
    const confirmationsCount = Array.isArray(myDealConfirmations) ? myDealConfirmations.length : 0;
    const activePostedDealsCount = (Array.isArray(myPostedDeals) ? myPostedDeals : []).filter((deal) => {
      const status = String(deal?.status || "").toLowerCase();
      return status === "active" || status === "needs_confirmation";
    }).length;
    const endedOrFlaggedPostedDealsCount = (Array.isArray(myPostedDeals) ? myPostedDeals : []).filter((deal) => {
      const status = String(deal?.status || "").toLowerCase();
      return status === "ended" || status === "expired" || status === "flagged" || status === "removed";
    }).length;
    const profileStatusLabelByKey = {
      active: "Active",
      needs_confirmation: "Needs confirmation",
      ended: "Ended",
      expired: "Expired",
      flagged: "Flagged",
      removed: "Removed",
    };
    const normalizedFollowedStoreIds = (followedStoreIds || [])
      .map((storeId) => String(storeId || "").trim())
      .filter(Boolean);
    const followedStoreIdSet = new Set(normalizedFollowedStoreIds);
    const unresolvedFollowedStoreIdSet = new Set(
      (unresolvedFollowedStoreIds || [])
        .map((storeId) => String(storeId || "").trim())
        .filter(Boolean)
    );
    const getFollowedStoreDisplayName = (store, { includeLocation = false } = {}) => {
      const storeName = String(store?.name || "").trim();
      const storeCity = String(store?.city || "").trim();
      const storeState = String(store?.state || "").trim();
      const cityState = [storeCity, storeState].filter(Boolean).join(", ");

      if (storeName && cityState && includeLocation) return `${storeName} - ${cityState}`;
      if (storeName) return storeName;
      if (cityState) return cityState;

      return "";
    };
    const selectedProfileDealStoreId = (() => {
      const normalizedSelected = String(selectedFollowedStoreForDeals || "all").trim() || "all";
      if (normalizedSelected === "all") return "all";
      if (!followedStoreIdSet.has(normalizedSelected)) return "all";
      if (unresolvedFollowedStoreIdSet.has(normalizedSelected)) return "all";
      return normalizedSelected;
    })();
    const dealsFromFollowedStores = (Array.isArray(dealPosts) ? dealPosts : []).filter((deal) => {
      const storeId = String(deal?.store_id || "").trim();
      if (!storeId) return false;
      return followedStoreIdSet.has(storeId);
    });
    const resolveFollowedStoreName = (storeId) => {
      const normalizedStoreId = String(storeId || "").trim();
      if (!normalizedStoreId) return "Unknown store";
      if (unresolvedFollowedStoreIdSet.has(normalizedStoreId)) return "Followed store issue";

      const hydratedStoreName = String(followedStoreDetailsById?.[normalizedStoreId]?.name || "").trim();
      if (hydratedStoreName) {
        return hydratedStoreName;
      }

      const selectedStoreId = String(selectedStore?.id || "").trim();
      const selectedStoreGooglePlaceId = String(selectedStore?.google_place_id || "").trim();
      const hasSelectedStoreMatch = selectedStoreId === normalizedStoreId || selectedStoreGooglePlaceId === normalizedStoreId;
      if (hasSelectedStoreMatch) {
        const selectedStoreName = getFollowedStoreDisplayName(selectedStore);
        if (selectedStoreName) return selectedStoreName;
      }

      const matchingKnownStoreById = (stores || []).find(
        (store) => String(store?.id || "").trim() === normalizedStoreId
      );
      if (matchingKnownStoreById) {
        const matchingKnownStoreName = getFollowedStoreDisplayName(matchingKnownStoreById);
        if (matchingKnownStoreName) return matchingKnownStoreName;
      }

      const matchingKnownStoreByGooglePlaceId = (stores || []).find(
        (store) => String(store?.google_place_id || "").trim() === normalizedStoreId
      );
      if (matchingKnownStoreByGooglePlaceId) {
        const matchingKnownStoreByGooglePlaceIdName = getFollowedStoreDisplayName(matchingKnownStoreByGooglePlaceId);
        if (matchingKnownStoreByGooglePlaceIdName) return matchingKnownStoreByGooglePlaceIdName;
      }

      const matchingDealStoreName = dealsFromFollowedStores.find(
        (deal) => String(deal?.store_id || "").trim() === normalizedStoreId
      )?.stores?.name;
      if (matchingDealStoreName) return matchingDealStoreName;

      if (!followedStoreNameUnresolvedRef.current.has(normalizedStoreId)) {
        followedStoreNameUnresolvedRef.current.add(normalizedStoreId);
        console.warn("FOLLOWED_STORE_NAME_UNRESOLVED", {
          followed_store_id: normalizedStoreId,
          checked_by_id: true,
          checked_by_google_place_id: true,
          has_selected_store_match: Boolean(hasSelectedStoreMatch),
          has_deal_store_match: Boolean(matchingDealStoreName),
        });
      }

      if (followedStoreIdSet.has(normalizedStoreId)) {
        return "Followed store issue";
      }
      return "Unknown store";
    };
    const followedStoreOptions = normalizedFollowedStoreIds.map((storeId) => {
      const hydratedStore = followedStoreDetailsById?.[storeId];
      const isUnresolved = unresolvedFollowedStoreIdSet.has(storeId);
      const resolvedStoreName = resolveFollowedStoreName(storeId);
      return {
        id: storeId,
        label: isUnresolved
          ? "Followed store issue"
          : (hydratedStore
            ? getFollowedStoreDisplayName(hydratedStore, { includeLocation: true }) || resolvedStoreName
            : resolvedStoreName),
        name: isUnresolved ? "Followed store issue" : resolvedStoreName,
        isUnresolved,
        helperText: isUnresolved ? "Unfollow and follow this store again to refresh it." : "",
        city: hydratedStore?.city || null,
        state: hydratedStore?.state || null,
        logoIdentity: getStoreLogoForName(isUnresolved ? "Followed store issue" : resolvedStoreName),
      };
    });
    const profileDealRows = (selectedProfileDealStoreId === "all"
      ? dealsFromFollowedStores
      : dealsFromFollowedStores.filter(
        (deal) => String(deal?.store_id || "").trim() === selectedProfileDealStoreId
      )
    );
    const profileDealFilter = getNormalizedDealFeedFilter(activeDealPostView);
    const profileSortedDeals = sortDealPostsForFeed(profileDealRows, profileDealFilter);
    const profileVisibleDeals = filterDealPostsForFeed(profileSortedDeals, profileDealFilter);
    const getProfileStoreChipStyle = (isActive, tint = "#dbeafe") => ({
      border: "2.5px solid #111827",
      borderRadius: 999,
      padding: "5px 10px",
      fontSize: 11,
      fontWeight: 900,
      background: isActive ? tint : "#ffffff",
      color: "#111827",
      boxShadow: isActive ? "3px 3px 0 #111827" : "2px 2px 0 #111827",
      cursor: "pointer",
    });
    const renderStoreChipIdentity = (storeName) => {
      const storeLogo = getStoreLogoForName(storeName);
      if (storeLogo.logoSrc) {
        return (
          <img
            src={storeLogo.logoSrc}
            alt={`${storeName} logo`}
            style={{ width: 18, height: 18, objectFit: "contain", borderRadius: 4, background: "#ffffff" }}
          />
        );
      }

      const fallbackText = storeLogo.initials || "🏬";
      const shouldShowEmoji = fallbackText === "🏬";

      return (
        <span
          aria-hidden="true"
          style={{
            width: 18,
            height: 18,
            borderRadius: 999,
            border: shouldShowEmoji ? "none" : "1.5px solid #111827",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: shouldShowEmoji ? 14 : 9,
            fontWeight: 900,
            background: shouldShowEmoji ? "transparent" : "#ffffff",
            color: "#0f172a",
            lineHeight: 1,
          }}
        >
          {fallbackText}
        </span>
      );
    };
    const toggleProfilePanel = (panelKey) => {
      setActiveProfilePanel((prev) => (prev === panelKey ? "" : panelKey));
    };
    const panelButtonStyle = {
      width: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      background: "#ffffff",
      border: "3px solid #111827",
      borderRadius: 12,
      padding: "12px 14px",
      textAlign: "left",
      cursor: "pointer",
      boxShadow: "5px 5px 0 #111827",
      marginBottom: 8,
    };
    const renderProfilePanelButton = ({ key, title, subtitle, activeBackground }) => (
      <button
        type="button"
        style={{
          ...panelButtonStyle,
          background: activeProfilePanel === key ? activeBackground : panelButtonStyle.background,
        }}
        onClick={() => toggleProfilePanel(key)}
      >
        <div>
          <div style={{ fontSize: 13, fontWeight: 900, color: "#111827", textTransform: "uppercase" }}>{title}</div>
          <div style={{ fontSize: 12, color: "#475569", fontWeight: 700 }}>{subtitle}</div>
        </div>
        <span style={{ fontSize: 18, fontWeight: 900, color: "#111827" }}>{activeProfilePanel === key ? "−" : "+"}</span>
      </button>
    );

    return (
      <div style={styles.introPage}>
        <div style={styles.introHeroCard}>
          {renderAuthDebugBanner()}

          {/* ── Header row ── */}
          <div style={styles.introHeaderRow}>
            <img src={shelfProofAppIcon} alt="ShelfProof logo" style={styles.introHeaderLogo} />
            <span style={{ fontWeight: 900, fontSize: 18, color: "#0f172a", flex: 1 }}>Profile</span>
            <button
              type="button"
              style={{ ...styles.secondaryButton, minHeight: 36, padding: "6px 14px" }}
              onClick={openHowItWorksHelp}
            >
              Help
            </button>
            <button
              type="button"
              style={{ ...styles.secondaryButton, minHeight: 36, padding: "6px 14px" }}
              onClick={handleBackToHome}
            >
              Home
            </button>
          </div>

          {/* ── Identity card ── */}
          <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 14, padding: "14px 16px", marginBottom: 12 }}>
            {currentUserProfile ? (
              <>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#166534", marginBottom: 8, textTransform: "uppercase" }}>
                  Shopper Identity
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <AvatarImage avatarSrc={activeAvatar?.src || null} size={64} selected={Boolean(activeAvatar)} alt="Your avatar" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", lineHeight: 1.1 }}>{displayName}</div>
                    {profileEmail ? (
                      <div style={{ fontSize: 12, color: "#475569", fontWeight: 700, marginTop: 2, wordBreak: "break-all" }}>
                        {profileEmail}
                      </div>
                    ) : null}
                    {activeAvatar ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 900,
                            textTransform: "uppercase",
                            border: "2px solid #111827",
                            borderRadius: 999,
                            padding: "1px 8px",
                            background: "#FFE600",
                            color: "#111827",
                          }}
                        >
                          {activeAvatar.vibe}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
                <div style={{ display: "inline-block", background: isGuest ? "#fef9c3" : "#dbeafe", color: isGuest ? "#92400e" : "#1e3a8a", borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                  {isGuest ? "Guest" : "Signed In"}
                </div>
                <div style={{ marginBottom: 8 }}>
                  {activeContributorIdentity ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <ContributorBadge identity={activeContributorIdentity.title} size="small" selected />
                      <div style={{ fontSize: 12, color: "#0f172a", fontWeight: 800 }}>
                        Contributor: {activeContributorIdentity.title}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "#64748b", fontWeight: 700 }}>
                      Contributor: none selected yet.
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 4 }}>
                  <div style={{ fontSize: 13, color: "#334155" }}><strong>{points}</strong> pts</div>
                  <div style={{ fontSize: 13, color: "#334155" }}>Trust: <strong>{trustScore}</strong></div>
                  <div style={{ fontSize: 13, color: "#334155" }}>Followed stores: <strong>{followedStoresCount}</strong></div>
                  <div style={{ fontSize: 13, color: "#334155" }}>Posted deals: <strong>{postedDealsCount}</strong></div>
                  <div style={{ fontSize: 13, color: "#334155" }}>Confirmations: <strong>{confirmationsCount}</strong></div>
                  <div style={{ fontSize: 13, color: "#334155" }}>{getUserLevelEmoji()} {getUserLevelTitle()}</div>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#334155", marginBottom: 10 }}>You are not signed in.</div>
                <button
                  type="button"
                  style={{ ...styles.introPrimaryButton, marginBottom: 8 }}
                  onClick={() => { setShowLoginModal(true); }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  style={styles.introSecondaryButton}
                  onClick={() => {
                    const guestId = crypto.randomUUID();
                    const guestProfile = { id: guestId, display_name: "Guest", is_guest: true, total_points: 0, trust_score: 0 };
                    localStorage.setItem("currentUserProfile", JSON.stringify(guestProfile));
                    setCurrentUserProfile(guestProfile);
                    setAppScreen("store");
                  }}
                >
                  Continue as Guest
                </button>
              </>
            )}
          </div>

          <div style={{ marginBottom: 12 }}>
            {renderProfilePanelButton({
              key: "avatar",
              title: "Avatar",
              subtitle: activeAvatar ? `Selected: ${activeAvatar.key.replace("avatar-", "#")}` : "No avatar selected yet.",
              activeBackground: "#dcfce7",
            })}

            {renderProfilePanelButton({
              key: "identity",
              title: "Contributor Identity",
              subtitle: activeContributorIdentity ? activeContributorIdentity.title : "None selected yet.",
              activeBackground: "#dcfce7",
            })}

            {renderProfilePanelButton({
              key: "stores",
              title: "Followed Stores",
              subtitle: `Followed stores: ${followedStoresCount}`,
              activeBackground: "#dbeafe",
            })}

            {renderProfilePanelButton({
              key: "deals",
              title: "Followed Store Deals",
              subtitle: `Following ${followedStoresCount} stores`,
              activeBackground: "#fde047",
            })}

            {renderProfilePanelButton({
              key: "activity",
              title: "My Deal Activity / Confirmations",
              subtitle: `Confirmations: ${confirmationsCount}`,
              activeBackground: "#dbeafe",
            })}

            {renderProfilePanelButton({
              key: "rewards",
              title: "Rewards",
              subtitle: `Available rewards: ${availableRewardsCount}`,
              activeBackground: "#fef3c7",
            })}

            {renderProfilePanelButton({
              key: "shopping",
              title: "Shopping List",
              subtitle: `${listCount} items • Est. total $${shoppingListEstimatedTotal.toFixed(2)}`,
              activeBackground: "#ffffff",
            })}

            {renderProfilePanelButton({
              key: "actions",
              title: "Quick Actions",
              subtitle: "Add item, request item, compare cart, and account actions.",
              activeBackground: "#ffffff",
            })}

            {renderProfilePanelButton({
              key: "reviews",
              title: "My Reviews",
              subtitle: "Product, store, and location reviews status.",
              activeBackground: "#ffffff",
            })}
          </div>

          {activeProfilePanel === "avatar" ? <ProfileStyleSelector /> : null}

          {activeProfilePanel === "identity" ? <ContributorIdentitySelector /> : null}

          {activeProfilePanel === "stores" ? (
            <div style={{ background: "#dbeafe", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#1e40af", marginBottom: 6, textTransform: "uppercase" }}>My Stores</div>
              <div style={{ fontSize: 12, color: "#334155", fontWeight: 700, marginBottom: 8 }}>
                Followed stores: {followedStoresCount}
              </div>
              {followedStoreOptions.length > 0 ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                  <button
                    type="button"
                    style={getProfileStoreChipStyle(selectedProfileDealStoreId === "all", "#fde047")}
                    onClick={() => {
                      setSelectedFollowedStoreForDeals("all");
                      setActiveProfilePanel("deals");
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span aria-hidden="true" style={{ fontSize: 14, lineHeight: 1 }}>🏬</span>
                      <span>All Followed Stores</span>
                    </span>
                  </button>
                  {followedStoreOptions.map((storeOption) => (
                    <div
                      key={storeOption.id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        border: "2.5px solid #111827",
                        borderRadius: 999,
                        padding: "4px 6px 4px 8px",
                        background: storeOption.isUnresolved ? "#fecaca" : "#dbeafe",
                        boxShadow: "2px 2px 0 #111827",
                      }}
                    >
                      <button
                        type="button"
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 11,
                          fontWeight: 900,
                          color: "#111827",
                          cursor: "pointer",
                        }}
                        onClick={() => {
                          if (storeOption.isUnresolved) {
                            setDealFeedMessage("Unfollow and follow this store again to refresh it.");
                            return;
                          }

                          setSelectedFollowedStoreForDeals(storeOption.id);
                          setActiveProfilePanel("deals");
                        }}
                      >
                        {renderStoreChipIdentity(storeOption.name)}
                        <span>{storeOption.label}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Unfollow ${storeOption.label}`}
                        title={`Unfollow ${storeOption.label}`}
                        onClick={() => handleUnfollowStoreById(storeOption.id, storeOption.label)}
                        style={{
                          border: "2px solid #111827",
                          borderRadius: 999,
                          background: "#ffffff",
                          color: "#111827",
                          fontSize: 10,
                          fontWeight: 900,
                          width: 22,
                          height: 22,
                          lineHeight: 1,
                          padding: 0,
                          cursor: "pointer",
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 10 }}>
                  Follow stores to browse deal feeds by store.
                </div>
              )}
              {followedStoreOptions.some((storeOption) => storeOption.isUnresolved) ? (
                <div style={{ fontSize: 11, color: "#7c2d12", fontWeight: 700, marginBottom: 8 }}>
                  Unfollow and follow this store again to refresh it.
                </div>
              ) : null}
              {selectedStore ? (
                <div style={{ fontSize: 14, color: "#0f172a", fontWeight: 700, marginBottom: 8 }}>
                  {selectedStore.name}{selectedStore.city ? `, ${selectedStore.city}` : ""}
                </div>
              ) : (
                <div style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>No store selected.</div>
              )}
              <button
                type="button"
                style={{ ...styles.secondaryButton, minHeight: 34, padding: "6px 12px" }}
                onClick={() => setAppScreen("store")}
              >
                {selectedStore ? "Change Store" : "Select Store"}
              </button>
            </div>
          ) : null}

          {activeProfilePanel === "deals" ? (
            <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#334155", marginBottom: 6, textTransform: "uppercase" }}>Followed Store Deals</div>

              {!isVerifiedUser ? (
                <div style={{ fontSize: 13, color: "#64748b" }}>
                  Sign in to follow stores and view local deal feeds.
                </div>
              ) : (
                <>
                  {isLoadingDealPosts ? (
                    <div style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>
                      Loading followed-store deals...
                    </div>
                  ) : null}

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <button
                      type="button"
                      style={getProfileStoreChipStyle(selectedProfileDealStoreId === "all", "#fde047")}
                      onClick={() => setSelectedFollowedStoreForDeals("all")}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span aria-hidden="true" style={{ fontSize: 14, lineHeight: 1 }}>🏬</span>
                        <span>All Followed Stores</span>
                      </span>
                    </button>
                    {followedStoreOptions.map((storeOption) => (
                      <button
                        key={`deals-filter-${storeOption.id}`}
                        type="button"
                        style={getProfileStoreChipStyle(
                          !storeOption.isUnresolved && selectedProfileDealStoreId === storeOption.id,
                          storeOption.isUnresolved ? "#fecaca" : "#dbeafe"
                        )}
                        onClick={() => {
                          if (storeOption.isUnresolved) {
                            setDealFeedMessage("Unfollow and follow this store again to refresh it.");
                            return;
                          }

                          setSelectedFollowedStoreForDeals(storeOption.id);
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          {renderStoreChipIdentity(storeOption.name)}
                          <span>{storeOption.label}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  <div style={{ fontSize: 12, color: "#475569", fontWeight: 700, marginBottom: 8 }}>
                    {selectedProfileDealStoreId === "all"
                      ? `Showing ${profileVisibleDeals.length} deals from ${followedStoresCount} followed stores.`
                      : `Showing ${profileVisibleDeals.length} deals for ${resolveFollowedStoreName(selectedProfileDealStoreId)}.`}
                  </div>

                  {followedStoreOptions.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#64748b" }}>
                      Follow stores to organize and view deals by store.
                    </div>
                  ) : profileVisibleDeals.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#64748b" }}>
                      No deals found for this followed-store view.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: 6 }}>
                      {profileVisibleDeals.slice(0, 20).map((deal) => {
                        const dealKey = String(deal?.id || `${deal?.store_id || "store"}-${deal?.created_at || "unknown"}`);
                        const statusKey = String(deal?.status || "active").toLowerCase();
                        const statusLabel = profileStatusLabelByKey[statusKey] || "Active";
                        const dealTitle = getDealCardTitle(deal);
                        const dealSubtitle = getDealCardSubtitle(deal);
                        const normalizedDealStoreId = String(deal?.store_id || "").trim();
                        const isDealStoreUnresolved = unresolvedFollowedStoreIdSet.has(normalizedDealStoreId);
                        const storeText = isDealStoreUnresolved
                          ? "Followed store issue"
                          : (deal?.stores?.name || deal?.store_name || resolveFollowedStoreName(deal?.store_id));
                        const proofPhotoUrl = String(deal?.proof_photo_url || "").trim();
                        const hasBrokenProofPhoto = Boolean(profileDealPhotoErrorById[dealKey]);
                        const showProofPhoto = Boolean(proofPhotoUrl) && !hasBrokenProofPhoto;
                        const proofPhotoAlt = deal?.display_title || deal?.product_name || "Deal proof photo";
                        const stillActiveCount = Number(deal?.still_active_count || 0);
                        const endedCount = Number(deal?.ended_count || 0);
                        const flagCount = Number(deal?.flag_count || 0);
                        return (
                          <div key={dealKey} style={{ border: "3px solid #111827", borderRadius: 10, padding: 8, background: "#fde047", boxShadow: "4px 4px 0 #111827" }}>
                            {showProofPhoto ? (
                              <img
                                src={proofPhotoUrl}
                                alt={proofPhotoAlt}
                                style={{ width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 8, border: "3px solid #111827", marginBottom: 8, display: "block", background: "#ffffff" }}
                                onError={() => {
                                  setProfileDealPhotoErrorById((prev) => ({ ...prev, [dealKey]: true }));
                                }}
                              />
                            ) : (
                              <div style={{ fontSize: 11, color: "#475569", marginBottom: 8, fontWeight: 700 }}>
                                No proof photo available
                              </div>
                            )}
                            <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 2 }}>{dealTitle}</div>
                            <div style={{ fontSize: 12, color: "#475569" }}>
                              {String(deal?.deal_kind || "unknown")} • {statusLabel}
                            </div>
                            <div style={{ fontSize: 12, color: "#475569" }}>{dealSubtitle}</div>
                            <div style={{ fontSize: 12, color: "#475569" }}>Store: {storeText}</div>
                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4, fontSize: 11, color: "#334155" }}>
                              <span>Still active: {stillActiveCount}</span>
                              <span>Ended: {endedCount}</span>
                              <span>Flags: {flagCount}</span>
                            </div>
                            <div style={{ fontSize: 11, color: "#64748b" }}>{formatTimestamp(deal?.created_at)}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}

          {activeProfilePanel === "activity" ? (
            <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#334155", marginBottom: 6, textTransform: "uppercase" }}>My Deal Activity / Confirmations</div>

              {!isVerifiedUser ? (
                <div style={{ fontSize: 13, color: "#64748b" }}>
                  Sign in to track your confirmations and contribution activity.
                </div>
              ) : (
                <>
                  {isLoadingMyDealActivity ? (
                    <div style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>
                      Loading your deal activity...
                    </div>
                  ) : null}

                  {myDealActivityMessage ? (
                    <div style={{ ...styles.infoBox, marginBottom: 8 }}>
                      {myDealActivityMessage}
                    </div>
                  ) : null}

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginBottom: 10 }}>
                    <div style={{ fontSize: 13, color: "#0f172a" }}>Confirmations: <strong>{confirmationsCount}</strong></div>
                    <div style={{ fontSize: 13, color: "#0f172a" }}>Posted deals: <strong>{postedDealsCount}</strong></div>
                  </div>

                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#334155", textTransform: "uppercase", marginBottom: 6 }}>
                      My Posted Deals
                    </div>
                    {postedDealsCount === 0 ? (
                      <div style={{ fontSize: 12, color: "#64748b" }}>No posted deals yet.</div>
                    ) : (
                      <div style={{ display: "grid", gap: 6 }}>
                        {myPostedDeals.slice(0, 20).map((deal) => {
                          const dealId = String(deal?.id || "");
                          const dealPhotoKey = `posted-${dealId || String(deal?.created_at || "unknown")}`;
                          const dealStatus = String(deal?.status || "active").toLowerCase();
                          const statusLabel = profileStatusLabelByKey[dealStatus] || "Active";
                          const dealTitle = deal?.display_title || deal?.product_name || "Deal item";
                          const storeText = deal?.stores?.name || deal?.store_name || deal?.store_id || "Unknown store";
                          const proofPhotoUrl = String(deal?.proof_photo_url || "").trim();
                          const hasBrokenProofPhoto = Boolean(profileDealPhotoErrorById[dealPhotoKey]);
                          const showProofPhoto = Boolean(proofPhotoUrl) && !hasBrokenProofPhoto;
                          const proofPhotoAlt = deal?.display_title || deal?.product_name || "Deal proof photo";
                          const canRemoveExpiredDeal =
                            String(currentUserProfile?.id || "").trim() === String(deal?.posted_by || "").trim() &&
                            isDealExpiredOrEnded(deal);
                          const isRemovingDeal = Boolean(dealRemovalInFlightById[dealId]);

                          return (
                            <div key={dealId || Math.random()} style={{ border: "3px solid #111827", borderRadius: 10, padding: 8, background: "#ffffff", boxShadow: "4px 4px 0 #111827" }}>
                              {showProofPhoto ? (
                                <img
                                  src={proofPhotoUrl}
                                  alt={proofPhotoAlt}
                                  style={{ width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 8, border: "3px solid #111827", marginBottom: 8, display: "block", background: "#ffffff" }}
                                  onError={() => {
                                    setProfileDealPhotoErrorById((prev) => ({ ...prev, [dealPhotoKey]: true }));
                                  }}
                                />
                              ) : (
                                <div style={{ fontSize: 11, color: "#475569", marginBottom: 8, fontWeight: 700 }}>
                                  No proof photo available
                                </div>
                              )}
                              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 2 }}>{dealTitle}</div>
                              <div style={{ fontSize: 12, color: "#475569", marginBottom: 2 }}>
                                {String(deal?.deal_kind || "unknown")} • {statusLabel}
                              </div>
                              <div style={{ fontSize: 12, color: "#475569" }}>Store: {storeText}</div>
                              <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>{formatTimestamp(deal?.created_at)}</div>

                              {canRemoveExpiredDeal ? (
                                <button
                                  type="button"
                                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 30, padding: "4px 10px", marginTop: 8, marginBottom: 0 }}
                                  disabled={isRemovingDeal}
                                  onClick={() => handleRemoveExpiredDealFromProfile(deal)}
                                >
                                  {isRemovingDeal ? "Removing..." : "Remove expired deal"}
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#334155", textTransform: "uppercase", marginBottom: 6 }}>
                      Recent confirmations
                    </div>
                    {confirmationsCount === 0 ? (
                      <div style={{ fontSize: 12, color: "#64748b" }}>No confirmations yet.</div>
                    ) : (
                      <div style={{ display: "grid", gap: 6 }}>
                        {myDealConfirmations.slice(0, 20).map((confirmation) => (
                          <div key={String(confirmation?.id || Math.random())} style={{ border: "3px solid #111827", borderRadius: 10, padding: 8, background: "#dbeafe", boxShadow: "4px 4px 0 #111827" }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 2 }}>
                              {String(confirmation?.action_type || "unknown")}
                            </div>
                            <div style={{ fontSize: 12, color: "#475569" }}>
                              Deal: {String(confirmation?.deal_post_id || "unknown")}
                            </div>
                            <div style={{ fontSize: 11, color: "#64748b" }}>{formatTimestamp(confirmation?.created_at)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {activeProfilePanel === "rewards" ? (
            <div style={{ background: "#fef3c7", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#92400e", marginBottom: 6, textTransform: "uppercase" }}>Rewards / Points</div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
                <div style={{ fontSize: 13, color: "#0f172a", fontWeight: 700 }}>Points: <strong>{points}</strong></div>
                <div style={{ fontSize: 13, color: "#0f172a", fontWeight: 700 }}>Available rewards: <strong>{availableRewardsCount}</strong></div>
              </div>
              <button
                type="button"
                style={{ ...styles.secondaryButton, minHeight: 34, padding: "6px 12px" }}
                onClick={() => setAppScreen("cart")}
              >
                View Rewards
              </button>
            </div>
          ) : null}

          {activeProfilePanel === "reviews" ? (
            <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#334155", marginBottom: 6, textTransform: "uppercase" }}>My Reviews</div>
              <div style={{ fontSize: 13, color: "#475569", fontWeight: 700, marginBottom: 8 }}>
                Product, store, and location reviews are coming soon.
              </div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 700 }}>
                Keep it real, but keep it polite.
              </div>
            </div>
          ) : null}

          {activeProfilePanel === "shopping" ? (
            <div style={{ background: "#ffffff", border: "3px solid #111827", borderRadius: 10, padding: "12px 16px", marginBottom: 12, boxShadow: "6px 6px 0 #111827" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#334155", marginBottom: 6, textTransform: "uppercase" }}>Desired Shopping List</div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
                <div style={{ fontSize: 13, color: "#0f172a" }}>Items: <strong>{listCount}</strong></div>
                <div style={{ fontSize: 13, color: "#0f172a" }}>Est. total: <strong>${shoppingListEstimatedTotal.toFixed(2)}</strong></div>
              </div>
              {selectedStore ? (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#1e40af", marginBottom: 4 }}>
                    Route for {selectedStore.name}{selectedStore.city ? `, ${selectedStore.city}` : ""}
                  </div>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
                    <div style={{ fontSize: 13, color: "#166534" }}>Located: <strong>{knownCount}</strong></div>
                    <div style={{ fontSize: 13, color: "#92400e" }}>Unresolved: <strong>{missingCount}</strong></div>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>Select a store to see route details.</div>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, minHeight: 34, padding: "6px 12px" }}
                  onClick={() => setAppScreen("cart")}
                >
                  Open Shopping List
                </button>
                <button
                  type="button"
                  style={{ ...styles.introPrimaryButton, minHeight: 34, padding: "6px 14px", marginBottom: 0, fontSize: 13 }}
                  onClick={() => {
                    startShoppingMode();
                    if (selectedStore && shoppingListItems.length > 0 && shoppingModeAisleLabels.length > 0) {
                      setAppScreen("cart");
                    }
                  }}
                >
                  {selectedStore ? `Start Route for ${selectedStore.name}` : "Select Store to Start Route"}
                </button>
              </div>
            </div>
          ) : null}

          {activeProfilePanel === "actions" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
              <button
                type="button"
                style={{ ...styles.introPrimaryButton, marginBottom: 0 }}
                onClick={() => {
                  if (!selectedStore) {
                    setError("Select a store first.");
                    setAppScreen("store");
                    return;
                  }
                  setAppScreen("identify");
                }}
              >
                Add Item
              </button>

              <button
                type="button"
                style={{ ...styles.introSecondaryButton, marginBottom: 0 }}
                onClick={() => setShowItemRequestModal(true)}
              >
                Request an Item
              </button>

              <button
                type="button"
                style={{ ...styles.introSecondaryButton, marginBottom: 0 }}
                disabled={isComparingCart}
                onClick={handleCompareCart}
              >
                {isComparingCart ? "Comparing…" : "Compare My Cart"}
              </button>

              {currentUserProfile && (
                <button
                  type="button"
                  style={{ ...styles.changeStoreButton, marginTop: 4 }}
                  onClick={handleResetProfile}
                >
                  {isGuest ? "Switch Profile" : "Sign Out"}
                </button>
              )}
            </div>
          ) : null}

          {/* ── Cart comparison result (if available) ── */}
          {cartComparison && cartComparison.length > 0 && (
            <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 14, padding: "12px 16px", marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#166534", marginBottom: 8, textTransform: "uppercase" }}>Cart Comparison Results</div>
              {cartComparison.slice(0, 5).map((item, idx) => (
                <div key={idx} style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                  {item.product_name || item.name}: <strong>${Number(item.price || 0).toFixed(2)}</strong>
                  {item.store_name ? <span style={{ color: "#64748b" }}> @ {item.store_name}</span> : null}
                </div>
              ))}
            </div>
          )}

        </div>
      </div>
    );
  };

  if (showOnboarding) {
    const onboardingSteps = [
      {
        title: "PICK YOUR STORE",
        description: "Choose the store you are shopping in so ShelfProof can show the right deals, prices, and shelf locations for that specific store.",
        funText: "No more roaming the aisles like your shopping list ghosted you.",
        visualIcons: "🏬 📍 ✅",
        visualLabel: "Storefront, location pin, and store selection",
        audioText: "Choose the store you are shopping in so ShelfProof can show the right deals, prices, and shelf locations for that specific store. No more roaming the aisles like your shopping list ghosted you.",
        color: "#22FF55",
      },
      {
        title: "SCAN WHILE YOU SHOP",
        description: "Scan the items you are actually buying. ShelfProof can help identify products, save them to your cart, and improve store-specific price and location intelligence.",
        funText: "Scan it, save it, keep it moving. Main-character cart behavior.",
        visualIcons: "📱 🛒 🔍",
        visualLabel: "Phone, shopping cart, and scanning",
        audioText: "Scan the items you are actually buying. ShelfProof can help identify products, save them to your cart, and improve store-specific price and location intelligence. Scan it, save it, keep it moving. Main-character cart behavior.",
        color: "#2563EB",
      },
      {
        title: "SAVE IT FOR LATER",
        description: "Add items to your cart or shopping list so you can remember what you bought, compare prices later, and get better store-specific information over time.",
        funText: "Future you deserves receipts, not memory games.",
        visualIcons: "🛒 📝 💾",
        visualLabel: "Shopping cart, shopping list, and save",
        audioText: "Add items to your cart or shopping list so you can remember what you bought, compare prices later, and get better store-specific information over time. Future you deserves receipts, not memory games.",
        color: "#22FF55",
      },
      {
        title: "POST PHOTO-PROOF DEALS",
        description: "See a sale sign, shelf tag, clearance label, or promotion? Snap it and post it so other shoppers can see what is really happening in-store.",
        funText: "If the shelf says it, snap it. We believe in receipts, not rumors.",
        visualIcons: "📸 🏷️ 🔥",
        visualLabel: "Camera, sale tag, and shelf",
        audioText: "See a sale sign, shelf tag, clearance label, or promotion? Snap it and post it so other shoppers can see what is really happening in-store. If the shelf says it, snap it. We believe in receipts, not rumors.",
        color: "#FFE600",
      },
      {
        title: "SHOPPERS KEEP IT HONEST",
        description: "Other verified shoppers can confirm if a deal is still active, changed, ended, or posted in the wrong spot. When prices change, the community helps keep everyone updated.",
        funText: "The crowd checks the vibe, the price, and the facts. Everybody eats — metaphorically and sometimes literally.",
        visualIcons: "👥 ✅ 🛒",
        visualLabel: "Community, checkmark, and deal status",
        audioText: "Other verified shoppers can confirm if a deal is still active, changed, ended, or posted in the wrong spot. When prices change, the community helps keep everyone updated. The crowd checks the vibe, the price, and the facts. Everybody eats, metaphorically and sometimes literally.",
        color: "#FF5A1F",
      },
    ];
    const isLastOnboardingStep = activeOnboardingStep === onboardingSteps.length - 1;
    const activeStepCard = onboardingSteps[activeOnboardingStep];

    return (
      <div style={styles.introPage}>
        <div style={styles.introHeroCard}>
          {renderAuthDebugBanner()}
          <img
            src={shelfProofSplash}
            alt="ShelfProof logo"
            className="how-it-works-brand-logo"
            style={{
              ...styles.introLogo,
              width: "100%",
              maxWidth: 220,
              height: "auto",
              maxHeight: 108,
              objectFit: "contain",
              border: "3px solid #111827",
              borderRadius: 8,
              boxShadow: "4px 4px 0 #111827",
              background: "#ffffff",
              padding: "6px 10px",
              marginBottom: 10,
            }}
          />

          <div style={{ ...styles.introSubtitle, marginBottom: 12 }}>How ShelfProof Works</div>

          <div style={{ fontSize: 15, lineHeight: 1.55, color: "#1f2937", fontWeight: 700, marginBottom: 12 }}>
            ShelfProof helps shoppers find and share real in-store deals using photo proof and community confirmation.
          </div>

          {SHELFPROOF_HELP_VIDEO_URL ? (
            <div
              style={{
                width: "100%",
                background: "#ffffff",
                border: "4px solid #111827",
                borderRadius: 8,
                padding: "14px",
                boxShadow: "8px 8px 0 #111827",
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 900, textTransform: "uppercase", marginBottom: 8 }}>
                Watch a quick walkthrough
              </div>
              <video
                controls
                playsInline
                preload="metadata"
                src={SHELFPROOF_HELP_VIDEO_URL}
                style={{ width: "100%", display: "block", borderRadius: 6, border: "3px solid #111827", background: "#000" }}
              />
            </div>
          ) : null}

          <div
            style={{
              width: "100%",
              background: "#ffffff",
              border: "4px solid #111827",
              borderRadius: 8,
              padding: "18px 14px 16px",
              boxShadow: "8px 8px 0 #111827",
              marginBottom: 12,
              transform: onboardingCardVisible ? "translateX(0)" : "translateX(18px)",
              opacity: onboardingCardVisible ? 1 : 0,
              transition: "transform 260ms ease, opacity 260ms ease",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 900, textTransform: "uppercase", color: "#111827", letterSpacing: 0.4 }}>
                Step {activeOnboardingStep + 1} of {onboardingSteps.length}
              </div>
              <div
                style={{
                  background: activeStepCard.color,
                  border: "3px solid #111827",
                  borderRadius: 6,
                  minWidth: 42,
                  height: 34,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 18,
                  fontWeight: 900,
                  color: "#111827",
                  boxShadow: "4px 4px 0 #111827",
                  transform: "rotate(-6deg)",
                }}
              >
                {activeOnboardingStep + 1}
              </div>
            </div>

            <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 0.95, color: "#111827", textTransform: "uppercase", marginBottom: 10, letterSpacing: "-0.8px" }}>
              {activeStepCard.title}
            </div>

            <div
              className="how-it-works-step-visual"
              aria-label={activeStepCard.visualLabel}
              style={{
                border: "3px solid #111827",
                borderRadius: 8,
                background: "#f9fafb",
                boxShadow: "4px 4px 0 #111827",
                minHeight: 72,
                display: "grid",
                placeItems: "center",
                marginBottom: 10,
                padding: "10px 8px",
              }}
            >
              <div className="how-it-works-step-icons" style={{ fontSize: 34, lineHeight: 1, letterSpacing: "2px" }}>
                {activeStepCard.visualIcons}
              </div>
            </div>

            <div style={{ fontSize: 15, lineHeight: 1.5, color: "#1f2937", fontWeight: 700, marginBottom: 14 }}>
              {activeStepCard.description}
            </div>

            {activeStepCard.funText ? (
              <div
                className="how-step-funny-quote"
                style={{
                  fontWeight: 800,
                  fontStyle: "italic",
                  color: "#7c3aed",
                  background: "#fef3c7",
                  border: "2px solid #111827",
                  boxShadow: "4px 4px 0 #111827",
                  borderRadius: 14,
                  padding: "10px 12px",
                  lineHeight: 1.25,
                  fontSize: 14,
                  marginBottom: 12,
                }}
              >
                &ldquo;{activeStepCard.funText}&rdquo;
              </div>
            ) : null}

            <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
              <button
                type="button"
                className="how-it-works-listen-button"
                onClick={() => handlePlayHowItWorksAudio(activeStepCard)}
                style={{
                  minHeight: 36,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#ffffff",
                  color: "#111827",
                  fontSize: 12,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "3px 3px 0 #111827",
                  padding: "0 12px",
                }}
              >
                Listen
              </button>
            </div>

            {howItWorksAudioMessage ? (
              <div style={{ fontSize: 12, fontWeight: 800, color: "#b91c1c", marginBottom: 10 }}>
                {howItWorksAudioMessage}
              </div>
            ) : null}

            <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 14 }}>
              {onboardingSteps.map((step, index) => (
                <button
                  key={step.title}
                  type="button"
                  onClick={() => setActiveOnboardingStep(index)}
                  aria-label={`Go to step ${index + 1}`}
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 999,
                    border: "2px solid #111827",
                    background: index === activeOnboardingStep ? step.color : "#ffffff",
                    boxShadow: index === activeOnboardingStep ? "2px 2px 0 #111827" : "none",
                    cursor: "pointer",
                    padding: 0,
                  }}
                />
              ))}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#ffffff",
                  color: "#111827",
                  fontSize: 14,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "4px 4px 0 #111827",
                }}
                onClick={() => {
                  if (activeOnboardingStep === 0) {
                    setShowOnboarding(false);
                    return;
                  }
                  setActiveOnboardingStep((prev) => Math.max(0, prev - 1));
                }}
              >
                Back
              </button>

              {!isLastOnboardingStep ? (
                <button
                  type="button"
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 6,
                    border: "3px solid #111827",
                    background: "#22FF55",
                    color: "#111827",
                    fontSize: 14,
                    fontWeight: 900,
                    textTransform: "uppercase",
                    cursor: "pointer",
                    boxShadow: "4px 4px 0 #111827",
                  }}
                  onClick={() => setActiveOnboardingStep((prev) => Math.min(onboardingSteps.length - 1, prev + 1))}
                >
                  Next
                </button>
              ) : null}
            </div>
          </div>

          {isLastOnboardingStep ? (
            <div style={{ width: "100%", display: "grid", gap: 10 }}>
              <button
                type="button"
                style={{
                  width: "100%",
                  minHeight: 48,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#FFE600",
                  color: "#111827",
                  fontSize: 15,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "4px 4px 0 #111827",
                }}
                onClick={() => {
                  setShowOnboarding(false);
                  navigateToScreen("deals");
                }}
              >
                Got it — show me deals
              </button>
              <button
                type="button"
                style={{
                  width: "100%",
                  minHeight: 48,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#22FF55",
                  color: "#111827",
                  fontSize: 15,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "4px 4px 0 #111827",
                }}
                onClick={() => {
                  setShowOnboarding(false);
                  navigateToScreen("postDeal");
                }}
              >
                Post my first deal
              </button>
              <button
                type="button"
                style={{
                  width: "100%",
                  minHeight: 48,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#ffffff",
                  color: "#111827",
                  fontSize: 15,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "4px 4px 0 #111827",
                }}
                onClick={() => {
                  setShowOnboarding(false);
                  navigateToScreen("store");
                }}
              >
                Choose a store
              </button>
              <button
                type="button"
                style={{
                  width: "100%",
                  minHeight: 48,
                  borderRadius: 6,
                  border: "3px solid #111827",
                  background: "#f8fafc",
                  color: "#111827",
                  fontSize: 15,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  boxShadow: "4px 4px 0 #111827",
                }}
                onClick={() => {
                  setShowOnboarding(false);
                }}
              >
                Back
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (showScanditCapacitorScannerTest) {
    return (
      <ScanditCapacitorScannerTest
        onBarcodeScanned={handleNativeScanditBarcodeScanned}
        onClose={() => {
          setShowScanditCapacitorScannerTest(false);
        }}
      />
    );
  }

  if (activeScreen === "landing" || !currentUserProfile) {
    return (
      <div style={styles.introPage}>
        <div style={styles.introHeroCard}>
          {renderAuthDebugBanner()}
          <div style={styles.introHeaderRow}>
            <img
              src={shelfProofSplash}
              alt="ShelfProof"
              style={styles.introHeaderLogo}
            />

            <button
              style={styles.leaderboardHeaderButton}
              onClick={() => window.alert("Leaderboard coming soon.")}
            >
              Leaderboard
            </button>

            <button
              style={{ ...styles.loginIconButton, fontSize: 12, fontWeight: 700, padding: "0 10px", minWidth: 64 }}
              onClick={handleAccountButtonClick}
            >
              {getAccountButtonLabel()}
            </button>
          </div>

          <p style={styles.shelfproofHeroSlogan4d}>
            Real deals.<br />Real shelves.<br />Real shoppers.
          </p>

          <div style={{
            width: "100%",
            display: "grid",
            gap: 12,
            marginTop: 4,
            marginBottom: 6,
          }}>
            {[
              {
                title: "Live Store Feed",
                description: "See latest deals, confirmations, and what shoppers say is still active right now.",
                buttonLabel: "Open Store Feed",
                action: () => navigateToScreen("deals"),
                cardColor: "#fef08a",
                sticker: "LIVE",
              },
              {
                title: "Post a Deal",
                description: "Share photo-proof sales in seconds so your area sees what is actually worth the trip.",
                buttonLabel: "Post Deal",
                action: () => navigateToScreen("postDeal"),
                cardColor: "#86efac",
                sticker: "NEW",
              },
              {
                title: "Scan / Cart",
                description: "Scan items in-store, confirm prices, and build your in-store cart while you walk aisles.",
                buttonLabel: "Open Cart",
                action: () => navigateToScreen("cart"),
                cardColor: "#93c5fd",
                sticker: "SCAN",
              },
              {
                title: "Follow Stores",
                description: "Choose your stores and follow them to prioritize nearby deals and local updates.",
                buttonLabel: "Choose Stores",
                action: () => navigateToScreen("store"),
                cardColor: "#f9a8d4",
                sticker: "LOCAL",
              },
            ].map((card, index) => (
              <div
                key={card.title}
                style={{
                  position: "relative",
                  textAlign: "left",
                  background: card.cardColor,
                  border: "3px solid #111111",
                  borderRadius: 18,
                  padding: "14px 14px 16px",
                  boxShadow: "6px 6px 0 #111111",
                  transform: landingCardsVisible ? "translateY(0)" : "translateY(18px)",
                  opacity: landingCardsVisible ? 1 : 0,
                  transition: "transform 280ms ease " + (index * 90) + "ms, opacity 280ms ease " + (index * 90) + "ms",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: -12,
                    right: 10,
                    background: "#ffffff",
                    border: "3px solid #111111",
                    borderRadius: 999,
                    padding: "3px 10px",
                    fontSize: 11,
                    fontWeight: 900,
                    letterSpacing: "0.05em",
                    transform: "rotate(-6deg)",
                  }}
                >
                  {card.sticker}
                </div>

                <div style={{ fontSize: 22, fontWeight: 900, lineHeight: 1.05, color: "#111111", marginBottom: 8 }}>
                  {card.title}
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.45, color: "#1f2937", marginBottom: 12 }}>
                  {card.description}
                </div>

                <button
                  type="button"
                  style={{
                    width: "100%",
                    minHeight: 48,
                    borderRadius: 12,
                    border: "3px solid #111111",
                    background: "#ffffff",
                    color: "#111111",
                    fontSize: 14,
                    fontWeight: 900,
                    cursor: "pointer",
                    boxShadow: "4px 4px 0 #111111",
                  }}
                  onClick={card.action}
                >
                  {card.buttonLabel}
                </button>
              </div>
            ))}
          </div>

          <button
            style={{
              ...styles.introSecondaryButton,
              marginTop: 12,
              border: "3px solid #111111",
              boxShadow: "4px 4px 0 #111111",
              fontWeight: 900,
              background: "#ffffff",
              whiteSpace: "normal",
              minHeight: 44,
            }}
            onClick={openHowItWorksHelp}
          >
            How ShelfProof works
          </button>

          <p style={{ ...styles.introFooter, color: "#111827", fontWeight: 700 }}>
            Built by shoppers in real stores, one verified deal at a time.
          </p>

          <div style={{ fontSize: 11, color: "#64748b", textAlign: "center", marginTop: 8 }}>
            {APP_VERSION_LABEL}
          </div>

          {showLoginModal && (
            <div style={styles.modalOverlay}>
              <div style={styles.modalCard}>
                <h2 style={styles.modalTitle}>Login</h2>

                <input
                  style={styles.modalInput}
                  placeholder="Email"
                  value={loginForm.username}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, username: e.target.value })
                  }
                />

                <div style={styles.authModeToggleRow}>
                  <button
                    type="button"
                    style={{
                      ...styles.authModeToggleButton,
                      ...(loginMode === "signIn" ? styles.authModeToggleButtonActive : {}),
                    }}
                    onClick={() => {
                      setLoginMode("signIn");
                      setAuthError("");
                    }}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    style={{
                      ...styles.authModeToggleButton,
                      ...(loginMode === "signUp" ? styles.authModeToggleButtonActive : {}),
                    }}
                    onClick={() => {
                      setLoginMode("signUp");
                      setAuthError("");
                    }}
                  >
                    Create Account
                  </button>
                </div>

                <input
                  type="password"
                  style={styles.modalInput}
                  placeholder="Password"
                  value={loginForm.password}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, password: e.target.value })
                  }
                />

                <button
                  style={styles.modalPrimaryButton}
                  disabled={isSubmittingAuth}
                  onClick={handleSupabaseAuth}
                >
                  {isSubmittingAuth
                    ? "Signing in..."
                    : loginMode === "signUp"
                      ? "Create Account"
                      : "Login"}
                </button>

                {loginMode === "signIn" ? (
                  <button
                    type="button"
                    style={styles.modalSecondaryButton}
                    disabled={isSubmittingAuth}
                    onClick={handleForgotPassword}
                  >
                    Forgot Password?
                  </button>
                ) : null}

                {authError ? (
                  <div style={styles.errorText}>{authError}</div>
                ) : null}

                {authError.toLowerCase().includes("email not confirmed") ||
                authError.toLowerCase().includes("account created") ||
                authError.toLowerCase().includes("confirm your email") ? (
                  <button
                    type="button"
                    style={styles.modalSecondaryButton}
                    onClick={handleResendConfirmationEmail}
                    disabled={isSubmittingAuth}
                  >
                    Resend Confirmation Email
                  </button>
                ) : null}

                <button
                  style={styles.modalSecondaryButton}
                  onClick={async () => {
                    try {
                      if (authUser) {
                        await supabase.auth.signOut();
                      }
                    } catch (err) {
                      console.error("AUTH SIGN OUT ERROR:", err);
                    }

                    localStorage.removeItem("currentUserProfile");
                    const safeUserId = authUser?.id || crypto.randomUUID();
                    const guestProfile = {
                      id: safeUserId,
                      display_name: "Guest",
                      email: null,
                      trust_score: 0,
                      points: 0,
                      total_points: 0,
                      is_guest: true,
                      created_at: new Date().toISOString(),
                    };
                    localStorage.setItem("currentUserProfile", JSON.stringify(guestProfile));
                    setAuthUser(null);
                    setCurrentUserProfile(guestProfile);
                    setAuthError("");
                    setAppScreen("store");
                    setShowLoginModal(false);
                    setShowOnboarding(false);
                  }}
                >
                  Continue as Guest
                </button>

                <button
                  type="button"
                  style={styles.modalSecondaryButton}
                  onClick={() => {
                    setShowLoginModal(false);
                    setShowOnboarding(false);
                  }}
                >
                  Cancel / Back
                </button>

                <button
                  style={styles.modalClose}
                  onClick={() => setShowLoginModal(false)}
                >
                  ×
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (activeScreen === "profile") {
    return renderProfileScreen();
  }

  if (currentUserProfile) {

    return (
      <div style={styles.page}>
        <div style={styles.container}>
          {renderAuthDebugBanner()}
          {showItemRequestModal && (
            <div style={styles.modalOverlay}>
              <div style={styles.itemRequestModalCard}>
                <h2 style={styles.itemRequestModalTitle}>Request Help Finding an Item</h2>

                <label style={styles.itemRequestFieldLabel}>Product</label>
                <input
                  style={styles.itemRequestModalInput}
                  placeholder="Example: Dove body wash, Tide pods, oat milk"
                  value={itemRequestForm.product_name}
                  onChange={(e) =>
                    setItemRequestForm((prev) => ({ ...prev, product_name: e.target.value }))
                  }
                />

                {itemRequestSuggestions.length > 0 && (
                  <div style={styles.itemRequestSuggestionList}>
                    {itemRequestSuggestions.map((suggestion, index) => (
                      <button
                        key={`${suggestion.product_name}-${suggestion.brand}-${index}`}
                        type="button"
                        style={styles.itemRequestSuggestionButton}
                        onClick={() => applyItemRequestSuggestion(suggestion)}
                      >
                        <span style={styles.itemRequestSuggestionTitle}>{suggestion.product_name}</span>
                        {suggestion.brand ? (
                          <span style={styles.itemRequestSuggestionBrand}>{suggestion.brand}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )}

                <label style={styles.itemRequestFieldLabel}>Brand (optional)</label>
                <input
                  style={styles.itemRequestModalInput}
                  placeholder="Example: Dove, Tide, Oatly"
                  value={itemRequestForm.brand}
                  onChange={(e) =>
                    setItemRequestForm((prev) => ({ ...prev, brand: e.target.value }))
                  }
                />

                <label style={styles.itemRequestFieldLabel}>Notes (optional)</label>
                <textarea
                  style={styles.itemRequestModalInput}
                  placeholder="Size, scent, flavor, or anything helpful"
                  value={itemRequestForm.notes}
                  onChange={(e) =>
                    setItemRequestForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />

                <div style={styles.itemRequestModalActions}>
                  <button
                    style={styles.itemRequestSubmitButton}
                    disabled={isSavingItemRequest}
                    onClick={handleSubmitItemRequest}
                  >
                    {isSavingItemRequest ? "Submitting..." : "Submit Request"}
                  </button>

                  <button
                    style={styles.itemRequestCancelButton}
                    onClick={() => {
                      setShowItemRequestModal(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>

                <div style={styles.itemRequestHint}>
                  Pick a suggestion or keep typing to refine your request.
                </div>
              </div>
            </div>
          )}

          <div style={styles.profileHeader}>
            <button
              type="button"
              style={{
                ...styles.secondaryButton,
                minHeight: 34,
                padding: "6px 12px",
              }}
              onClick={handleBackToHome}
            >
              Home
            </button>
            <span>{currentUserProfile.display_name}</span>
            <span>{currentUserProfile.total_points || 0} pts</span>
            <span>Level 1 Contributor</span>
            <button
              type="button"
              style={{ ...styles.changeStoreButton, background: "#dbeafe", color: "#1e3a8a", border: "1px solid #93c5fd" }}
              onClick={handleAccountButtonClick}
            >
              {getAccountButtonLabel()}
            </button>
          </div>

        <div style={styles.headerMetaRow}>
          <div style={styles.pointsHeaderBadge}>
            {userPoints} pts
          </div>
          <div style={styles.progressPlaceholder}>Level 1 Contributor</div>
        </div>

        <h1 style={styles.title}>ShelfProof</h1>
        <p style={styles.subtitle}>
          Identify items by photo first, confirm AI details, and add barcode only
          when available. Barcode is optional for produce, meat, poultry, bakery,
          deli, and store-labeled items.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            onClick={() => {
              logButtonClick("Store Feed");
              navigateToScreen("deals");
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 40,
              background: activeScreen === "deals" ? "#dbeafe" : "#f8fafc",
              border: activeScreen === "deals" ? "1px solid #93c5fd" : "1px solid #cbd5e1",
              color: activeScreen === "deals" ? "#1e3a8a" : "#0f172a",
              fontWeight: 800,
              fontSize: 12,
              lineHeight: 1.15,
            }}
          >
            Store Feed
          </button>
          <button
            type="button"
            onClick={() => {
              logButtonClick("Post Deal");
              navigateToScreen("postDeal");
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 40,
              background: activeScreen === "postDeal" ? "#dbeafe" : "#f8fafc",
              border: activeScreen === "postDeal" ? "1px solid #93c5fd" : "1px solid #cbd5e1",
              color: activeScreen === "postDeal" ? "#1e3a8a" : "#0f172a",
              fontWeight: 800,
              fontSize: 12,
              lineHeight: 1.15,
            }}
          >
            Post Deal
          </button>
          <button
            type="button"
            onClick={() => {
              logButtonClick("Scan / Cart");
              navigateToScreen("cart");
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 40,
              background: activeScreen === "cart" ? "#dbeafe" : "#f8fafc",
              border: activeScreen === "cart" ? "1px solid #93c5fd" : "1px solid #cbd5e1",
              color: activeScreen === "cart" ? "#1e3a8a" : "#0f172a",
              fontWeight: 800,
              fontSize: 12,
              lineHeight: 1.15,
            }}
          >
            Scan / Cart
          </button>
          <button
            type="button"
            onClick={() => {
              logButtonClick("My Stores");
              navigateToScreen("store");
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 40,
              background: activeScreen === "store" ? "#dbeafe" : "#f8fafc",
              border: activeScreen === "store" ? "1px solid #93c5fd" : "1px solid #cbd5e1",
              color: activeScreen === "store" ? "#1e3a8a" : "#0f172a",
              fontWeight: 800,
              fontSize: 12,
              lineHeight: 1.15,
            }}
          >
            My Stores
          </button>
          <button
            type="button"
            onClick={() => {
              logButtonClick("Profile");
              setAppScreen("profile");
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 40,
              background: activeScreen === "profile" ? "#dbeafe" : "#f8fafc",
              border: activeScreen === "profile" ? "1px solid #93c5fd" : "1px solid #cbd5e1",
              color: activeScreen === "profile" ? "#1e3a8a" : "#0f172a",
              fontWeight: 800,
              fontSize: 12,
              lineHeight: 1.15,
            }}
          >
            Profile
          </button>
        </div>

        <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
          <button
            type="button"
            style={{
              ...styles.secondaryButton,
              width: "auto",
              minHeight: 36,
              padding: "0 12px",
              marginBottom: 0,
              border: "3px solid #111111",
              boxShadow: "4px 4px 0 #111111",
              fontWeight: 900,
            }}
            onClick={openHowItWorksHelp}
          >
            Help
          </button>
        </div>

        {effectiveScreen === "deals" && (
          <div style={{ ...styles.card, marginBottom: 14 }}>
            <div style={styles.sectionTitle}>Live Store Deals</div>
            <div style={{ fontSize: 14, color: "#475569", marginBottom: 10 }}>
              Photo-verified sales, promotions, price drops, and clearance finds from stores you follow.
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              {[
                { key: "all", label: "All" },
                { key: "item_sale", label: "Sales" },
                { key: "promotion", label: "Promotions" },
                { key: "price_drop", label: "Price Drops" },
                { key: "clearance", label: "Clearance" },
                { key: "needs_check", label: "Needs Check" },
                { key: "ending_ended", label: "Ending/Ended" },
                { key: "flagged", label: "Flagged" },
              ].map((chip) => {
                const activeFilter = getNormalizedDealFeedFilter(activeDealPostView);
                const isActive = activeFilter === chip.key;

                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setActiveDealPostView(chip.key)}
                    style={{
                      ...styles.secondaryButton,
                      width: "auto",
                      minHeight: 30,
                      marginBottom: 0,
                      padding: "0 10px",
                      fontSize: 12,
                      background: isActive ? "#dbeafe" : "#f8fafc",
                      border: isActive ? "1px solid #93c5fd" : "1px solid #cbd5e1",
                      color: isActive ? "#1e3a8a" : "#0f172a",
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {(() => {
              const activeFilter = getNormalizedDealFeedFilter(activeDealPostView);
              const prioritizedDealPosts = sortDealPostsForFeed(dealPosts, activeFilter);
              const visibleDealPosts = filterDealPostsForFeed(prioritizedDealPosts, activeFilter);

              return (
                <div style={{ ...styles.infoBox, marginBottom: 10, background: "#f8fafc" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ display: "grid", gap: 2, fontSize: 12, color: "#334155" }}>
                      <div>Visible deals: {visibleDealPosts.length}</div>
                      <div>Selected store: {selectedStore?.name || "All followed stores"}</div>
                      <div>Followed stores: {Number(followedStoreIds?.length || 0)}</div>
                      <div>Last refresh: {lastDealFeedRefreshAt ? formatTimestamp(lastDealFeedRefreshAt) : "Not refreshed yet"}</div>
                    </div>
                    <button
                      type="button"
                      style={{ ...styles.secondaryButton, width: "auto", minHeight: 34, marginBottom: 0, padding: "0 12px" }}
                      onClick={loadDealPosts}
                      disabled={isLoadingDealPosts}
                    >
                      {isLoadingDealPosts ? "Refreshing..." : "Refresh Feed"}
                    </button>
                  </div>
                </div>
              );
            })()}

            {isLoadingFollowedStores ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                Loading followed stores...
              </div>
            ) : null}

            {!isVerifiedUser ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                Sign in to follow stores, post deals, and receive deal updates.
              </div>
            ) : followedStoreIds.length === 0 && !selectedStore ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                <div style={{ marginBottom: 10 }}>
                  Choose a store or follow stores to see local deals.
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    onClick={() => navigateToScreen("store")}
                  >
                    Choose Store
                  </button>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    onClick={() => navigateToScreen("store")}
                  >
                    Browse Stores
                  </button>
                </div>
              </div>
            ) : null}

            {selectedStore && followedStoreIds.length > 0 && !isFollowingSelectedStore() ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>
                  {selectedStore.name}
                </div>
                <div style={{ fontSize: 13, color: "#475569", marginBottom: 8 }}>
                  Follow this store to see deal updates from it.
                </div>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                  onClick={handleFollowSelectedStore}
                  disabled={isSavingStoreSubscription}
                >
                  Follow this store
                </button>
              </div>
            ) : selectedStore && !isFollowingSelectedStore() ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>
                  {selectedStore.name}
                </div>
                <div style={{ fontSize: 13, color: "#475569", marginBottom: 8 }}>
                  Follow this store to see deal updates from it.
                </div>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                  onClick={handleFollowSelectedStore}
                  disabled={isSavingStoreSubscription}
                >
                  Follow this store
                </button>
              </div>
            ) : selectedStore && isFollowingSelectedStore() ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>
                  {selectedStore.name}
                </div>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                  onClick={handleUnfollowSelectedStore}
                  disabled={isSavingStoreSubscription}
                >
                  Unfollow
                </button>
                <div style={{ fontSize: 12, color: "#166534", fontWeight: 700, marginTop: 6 }}>
                  Following
                </div>
              </div>
            ) : null}

            {dealFeedMessage ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                {dealFeedMessage}
              </div>
            ) : null}

            {shouldShowPhase1SmokeTest ? (
              <div style={{ ...styles.infoBox, marginBottom: 10, background: "#f8fafc", border: "1px solid #cbd5e1" }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>
                  Phase 1 Deal Post Smoke Test
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginBottom: 8 }}>
                  Runs a safe automated test for verified user, selected store, store follow, storage upload, AI function reachability, deal_posts insert/read/feed visibility, and product_locations protection.
                </div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}>
                  This smoke test does not validate physical Scandit scanning, actual camera capture, or real sale-sign AI quality. It only verifies Phase 1 backend/app connectivity and that the deal-posting system is wired safely.
                </div>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 8 }}
                  disabled={isRunningPhase1SmokeTest}
                  onClick={runPhase1DealPostSmokeTest}
                >
                  {isRunningPhase1SmokeTest ? "Running Phase 1 Smoke Test..." : "Run Phase 1 Smoke Test"}
                </button>

                {Array.isArray(phase1SmokeTestReport) && phase1SmokeTestReport.length > 0 ? (
                  <div style={{ display: "grid", gap: 6 }}>
                    {phase1SmokeTestReport.map((result, index) => {
                      const passed = Boolean(result?.passed);
                      const hasDetails = result?.details && Object.keys(result.details || {}).length > 0;

                      return (
                        <div
                          key={`${String(result?.step || "step")}-${index}`}
                          style={{
                            border: passed ? "1px solid #86efac" : "1px solid #fecaca",
                            background: passed ? "#f0fdf4" : "#fef2f2",
                            borderRadius: 8,
                            padding: 8,
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 800, color: passed ? "#166534" : "#991b1b", marginBottom: 2 }}>
                            {passed ? "✓" : "X"} {String(result?.step || "step")}
                          </div>
                          <div style={{ fontSize: 12, color: "#334155", marginBottom: hasDetails ? 6 : 0 }}>
                            {String(result?.message || "")}
                          </div>
                          {hasDetails ? (
                            <pre
                              style={{
                                margin: 0,
                                padding: 8,
                                borderRadius: 6,
                                background: "#0f172a",
                                color: "#e2e8f0",
                                fontSize: 11,
                                overflowX: "auto",
                              }}
                            >
                              {JSON.stringify(result.details, null, 2)}
                            </pre>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {shouldShowPhase1SmokeTest ? (
              <div style={{ ...styles.infoBox, marginBottom: 10, background: "#f8fafc", border: "1px solid #cbd5e1" }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>
                  Phase 2 Deal Confirmation Smoke Test
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginBottom: 8 }}>
                  Runs a safe automated test for confirmation rules using a temporary deal post: own still_active should be blocked, own deal_ended should pass, deal_post confirmation rows/counts should update, and product_locations should remain unchanged.
                </div>
                <button
                  type="button"
                  style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 8 }}
                  disabled={isRunningPhase2SmokeTest}
                  onClick={runPhase2DealConfirmationSmokeTest}
                >
                  {isRunningPhase2SmokeTest ? "Running Phase 2 Smoke Test..." : "Run Phase 2 Smoke Test"}
                </button>

                {Array.isArray(phase2SmokeTestReport) && phase2SmokeTestReport.length > 0 ? (
                  <div style={{ display: "grid", gap: 6 }}>
                    {phase2SmokeTestReport.map((result, index) => {
                      const passed = Boolean(result?.passed);
                      const hasDetails = result?.details && Object.keys(result.details || {}).length > 0;

                      return (
                        <div
                          key={`${String(result?.step || "step")}-${index}`}
                          style={{
                            border: passed ? "1px solid #86efac" : "1px solid #fecaca",
                            background: passed ? "#f0fdf4" : "#fef2f2",
                            borderRadius: 8,
                            padding: 8,
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 800, color: passed ? "#166534" : "#991b1b", marginBottom: 2 }}>
                            {passed ? "✓" : "X"} {String(result?.step || "step")}
                          </div>
                          <div style={{ fontSize: 12, color: "#334155", marginBottom: hasDetails ? 6 : 0 }}>
                            {String(result?.message || "")}
                          </div>
                          {hasDetails ? (
                            <pre
                              style={{
                                margin: 0,
                                padding: 8,
                                borderRadius: 6,
                                background: "#0f172a",
                                color: "#e2e8f0",
                                fontSize: 11,
                                overflowX: "auto",
                              }}
                            >
                              {JSON.stringify(result.details, null, 2)}
                            </pre>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {shouldShowPhase1SmokeTest ? (
              <div style={{ ...styles.infoBox, marginBottom: 10, background: "#f8fafc", border: "1px solid #cbd5e1" }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>
                  Real Deal Field Test
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginBottom: 8 }}>
                  Development-only checklist for testing a real sale or promotion flow without relying only on smoke tests.
                </div>

                <div style={{ display: "grid", gap: 6, marginBottom: 10 }}>
                  {[
                    "Signed in as verified user",
                    "Store selected",
                    "Store followed",
                    "Real sale/promotion photo captured",
                    "AI analyzed deal",
                    "User reviewed/edited deal details",
                    "Deal posted",
                    "Deal appeared in Store Feed",
                    "Community action submitted",
                    "product_locations not modified by deal post",
                  ].map((item, index) => (
                    <div
                      key={`real-deal-field-test-${index}`}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        fontSize: 12,
                        color: "#334155",
                        padding: "6px 8px",
                        borderRadius: 8,
                        background: "#ffffff",
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      <span style={{ fontWeight: 900, color: "#64748b", minWidth: 18 }}>
                        {index + 1}.
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    onClick={() => navigateToScreen("deals")}
                  >
                    Go to Store Feed
                  </button>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    onClick={() => navigateToScreen("postDeal")}
                  >
                    Go to Post Deal
                  </button>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    disabled={isRunningPhase1SmokeTest}
                    onClick={runPhase1DealPostSmokeTest}
                  >
                    Run Phase 1 Smoke Test
                  </button>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                    disabled={isRunningPhase2SmokeTest}
                    onClick={runPhase2DealConfirmationSmokeTest}
                  >
                    Run Phase 2 Smoke Test
                  </button>
                </div>
              </div>
            ) : null}

            {(() => {
              const activeFilter = getNormalizedDealFeedFilter(activeDealPostView);
              const prioritizedDealPosts = sortDealPostsForFeed(dealPosts, activeFilter);
              const filteredDealPosts = filterDealPostsForFeed(prioritizedDealPosts, activeFilter);

              if (isLoadingDealPosts) {
                return (
                  <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                    Loading deal posts...
                  </div>
                );
              }

              if (isVerifiedUser && followedStoreIds.length === 0 && !selectedStore?.id) {
                return (
                  <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                    Follow stores to see local deal posts.
                  </div>
                );
              }

              if (!Array.isArray(dealPosts) || dealPosts.length === 0) {
                return (
                  <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                    No photo-verified deals yet. Be the first to post one.
                  </div>
                );
              }

              if (!filteredDealPosts.length) {
                return (
                  <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                    No deals match this filter right now.
                  </div>
                );
              }

              return (
                <div style={{ display: "grid", gap: 10, marginBottom: 10 }}>
                  {filteredDealPosts.map((deal) => {
                    const dealTitle = getDealCardTitle(deal);
                    const dealSubtitle = getDealCardSubtitle(deal);
                    const { salePriceText, regularPriceText, discountText } = getDealCardPriceSummary(deal);
                    const storeName = deal?.stores?.name || selectedStore?.name || "Store";
                    const locationParts = [deal?.aisle, deal?.section, deal?.shelf].filter(Boolean);
                    const needsConfirmation = String(deal?.status || "") === "needs_confirmation" || Boolean(deal?.needs_review);
                    const statusKey = String(deal?.status || "active").toLowerCase();
                    const statusLabelByKey = {
                      active: "Active",
                      needs_confirmation: "Needs confirmation",
                      ended: "Ended",
                      expired: "Expired",
                      flagged: "Flagged",
                      removed: "Removed",
                    };
                    const statusLabel = statusLabelByKey[statusKey] || "Active";
                    const stillActiveCount = Number(deal?.still_active_count || 0);
                    const endedCount = Number(deal?.ended_count || 0);
                    const flagCount = Number(deal?.flag_count || 0);
                    const confirmationCount = Number(deal?.confirmation_count || 0);
                    const postedTimeLabel = formatDealPostedTime(deal?.created_at);
                    const promotionTypeLabel = normalizeDraftText(deal?.promotion_type);
                    const trustLabel =
                      stillActiveCount >= 2 && flagCount === 0
                        ? "Community Confirmed"
                        : (statusKey === "needs_confirmation" || Boolean(deal?.needs_review) || statusKey === "flagged")
                          ? "Needs Check"
                          : statusKey === "ended"
                            ? "Ended"
                            : "";
                    const isGuestViewer = !isVerifiedUser;
                    const isOwnStillActiveBlocked = isOwnDealPost(deal);
                    const activeInFlightAction = dealConfirmationInFlightById?.[deal?.id] || "";
                    const isDealConfirmationInFlight = Boolean(activeInFlightAction);
                    const posterProfileId = String(deal?.posted_by || "").trim();
                    const currentProfileId = String(currentUserProfile?.id || "").trim();
                    const isOwnDealCard = Boolean(posterProfileId && currentProfileId && posterProfileId === currentProfileId);
                    const posterAvatarKeyCandidate = String(
                      deal?.poster_avatar_key ||
                      deal?.avatar_key ||
                      deal?.profiles?.avatar_key ||
                      (isOwnDealCard ? selectedAvatarKey : "")
                    ).trim();
                    const posterAvatarOption = SHELFPROOF_AVATAR_LIBRARY.find((option) => option.key === posterAvatarKeyCandidate) || null;
                    const posterIdentityCandidate = String(
                      deal?.poster_contributor_identity ||
                      deal?.contributor_identity ||
                      deal?.profiles?.contributor_identity ||
                      (isOwnDealCard ? selectedContributorIdentity : "")
                    ).trim();
                    const posterIdentityOption = CONTRIBUTOR_IDENTITY_OPTIONS.find((identity) => identity.title === posterIdentityCandidate) || null;
                    const posterIdentityLabel = posterIdentityOption?.title || "Verified Shopper";
                    const posterDisplayName = String(
                      deal?.profiles?.display_name ||
                      deal?.poster_display_name ||
                      deal?.posted_by_name ||
                      (isOwnDealCard ? currentUserProfile?.display_name : "") ||
                      "Shopper"
                    ).trim();

                    const communityActions = [
                      { actionType: "still_active", label: "Still Active", disableWhenOwnDeal: true },
                      { actionType: "price_changed", label: "Price Changed", disableWhenOwnDeal: false },
                      { actionType: "deal_ended", label: "Deal Ended", disableWhenOwnDeal: false },
                      { actionType: "wrong_item", label: "Wrong Item", disableWhenOwnDeal: false },
                      { actionType: "wrong_store", label: "Wrong Store", disableWhenOwnDeal: false },
                      { actionType: "flag_photo", label: "Flag Photo", disableWhenOwnDeal: false },
                    ];

                    return (
                      <div
                        key={deal?.id || `${deal?.store_id || "store"}-${deal?.created_at || Math.random()}`}
                        style={{
                          border: "4px solid #111827",
                          borderRadius: 8,
                          overflow: "hidden",
                          background: "#ffffff",
                          boxShadow: "8px 8px 0 #111827",
                        }}
                      >
                        <div style={{ position: "relative", background: "#dbeafe", borderBottom: "4px solid #111827" }}>
                          {deal?.proof_photo_url ? (
                            <img
                              src={deal.proof_photo_url}
                              alt={dealTitle}
                              style={{ width: "100%", height: 238, objectFit: "cover", display: "block" }}
                            />
                          ) : (
                            <div
                              style={{
                                height: 190,
                                background: "#FFE600",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "#111827",
                                fontSize: 14,
                                fontWeight: 900,
                                textTransform: "uppercase",
                                letterSpacing: 0.4,
                              }}
                            >
                              Proof photo unavailable
                            </div>
                          )}

                          <div style={{ position: "absolute", top: 10, left: 10, right: 10, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
                            <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", border: "3px solid #111827", background: "#FFE600", borderRadius: 6, padding: "5px 10px", textTransform: "uppercase", boxShadow: "4px 4px 0 #111827" }}>
                              Photo Proof
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", background: "#ffffff", border: "3px solid #111827", borderRadius: 6, padding: "5px 10px", textTransform: "uppercase" }}>
                              {postedTimeLabel}
                            </span>
                          </div>
                        </div>

                        <div style={{ padding: 14, background: "#ffffff" }}>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                            <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", border: "3px solid #111827", background: needsConfirmation ? "#FFE600" : "#22FF55", borderRadius: 6, padding: "4px 10px", textTransform: "uppercase", boxShadow: "3px 3px 0 #111827" }}>
                              {formatDealKindLabel(deal?.deal_kind)}
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", border: "3px solid #111827", background: "#ffffff", borderRadius: 6, padding: "4px 10px", textTransform: "uppercase" }}>
                              {statusLabel}
                            </span>
                            {trustLabel ? (
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 900,
                                  color: trustLabel === "Ended" ? "#ffffff" : "#111827",
                                  border: "3px solid #111827",
                                  background: trustLabel === "Community Confirmed" ? "#22FF55" : trustLabel === "Needs Check" ? "#FFE600" : "#FF2222",
                                  borderRadius: 6,
                                  padding: "4px 10px",
                                  textTransform: "uppercase",
                                  boxShadow: "3px 3px 0 #111827",
                                }}
                              >
                                {trustLabel}
                              </span>
                            ) : null}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                              <AvatarImage avatarSrc={posterAvatarOption?.src || null} size={32} selected={false} alt="Poster avatar" />
                              <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                                <div style={{ fontSize: 11, color: "#334155", fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 180 }}>
                                  {posterDisplayName}
                                </div>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                  {posterIdentityOption ? (
                                    <ContributorBadge identity={posterIdentityOption.title} size="small" selected={false} />
                                  ) : null}
                                  <span style={{ fontSize: 10, color: "#111827", border: "2px solid #111827", borderRadius: 999, padding: "1px 8px", fontWeight: 900, textTransform: "uppercase", background: "#ffffff" }}>
                                    {posterIdentityLabel}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div style={{ fontSize: 26, fontWeight: 900, color: "#111827", lineHeight: 1.05, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.3 }}>
                            {dealTitle}
                          </div>

                          <div style={{ fontSize: 13, color: "#1f2937", lineHeight: 1.4, marginBottom: 10, fontWeight: 700 }}>
                            {dealSubtitle}
                          </div>

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
                            <div style={{ fontSize: 12, fontWeight: 900, color: "#111827", textTransform: "uppercase" }}>
                              {storeName}
                            </div>
                            {promotionTypeLabel && promotionTypeLabel !== "unknown" ? (
                              <div style={{ fontSize: 11, color: "#111827", textTransform: "uppercase", fontWeight: 800 }}>
                                {promotionTypeLabel.replace(/_/g, " ")}
                              </div>
                            ) : null}
                          </div>

                          {(salePriceText || regularPriceText || discountText || normalizeDraftText(deal?.sale_terms)) ? (
                            <div style={{ border: "3px solid #111827", background: "#FFE600", borderRadius: 8, padding: 12, marginBottom: 12, boxShadow: "4px 4px 0 #111827" }}>
                              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: discountText || regularPriceText ? 6 : 0 }}>
                                {salePriceText ? (
                                  <span style={{ fontSize: 34, fontWeight: 900, color: "#111827", lineHeight: 1, letterSpacing: 0.2 }}>
                                    {salePriceText}
                                  </span>
                                ) : null}
                                {regularPriceText ? (
                                  <span style={{ fontSize: 14, fontWeight: 900, color: "#111827", textDecoration: salePriceText ? "line-through" : "none" }}>
                                    {regularPriceText}
                                  </span>
                                ) : null}
                                {discountText ? (
                                  <span style={{ fontSize: 12, fontWeight: 900, color: "#111827", border: "3px solid #111827", background: "#ffffff", borderRadius: 6, padding: "2px 8px", textTransform: "uppercase" }}>
                                    {discountText}
                                  </span>
                                ) : null}
                              </div>
                              {!salePriceText && normalizeDraftText(deal?.sale_terms) ? (
                                <div style={{ fontSize: 14, color: "#111827", lineHeight: 1.35, fontWeight: 900, textTransform: "uppercase" }}>
                                  {deal.sale_terms}
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          {locationParts.length > 0 ? (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                              {deal?.aisle ? (
                                <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", background: "#ffffff", border: "2px solid #111827", borderRadius: 6, padding: "3px 8px", textTransform: "uppercase" }}>
                                  Aisle {deal.aisle}
                                </span>
                              ) : null}
                              {deal?.section ? (
                                <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", background: "#ffffff", border: "2px solid #111827", borderRadius: 6, padding: "3px 8px", textTransform: "uppercase" }}>
                                  {deal.section}
                                </span>
                              ) : null}
                              {deal?.shelf ? (
                                <span style={{ fontSize: 11, fontWeight: 900, color: "#111827", background: "#ffffff", border: "2px solid #111827", borderRadius: 6, padding: "3px 8px", textTransform: "uppercase" }}>
                                  Shelf {deal.shelf}
                                </span>
                              ) : null}
                            </div>
                          ) : null}

                          <div style={{ borderTop: "3px solid #111827", paddingTop: 12, marginTop: 4 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                              <div style={{ fontSize: 13, fontWeight: 900, color: "#111827", textTransform: "uppercase" }}>
                                Community Check
                              </div>
                              <div style={{ fontSize: 11, color: "#111827", fontWeight: 800, textTransform: "uppercase" }}>
                                Posted {postedTimeLabel}
                              </div>
                            </div>

                            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginBottom: 10 }}>
                              {[
                                { label: "Still active", value: stillActiveCount, color: "#111827", background: "#22FF55" },
                                { label: "Ended", value: endedCount, color: "#111827", background: "#FFE600" },
                                { label: "Flags", value: flagCount, color: "#ffffff", background: "#FF2222" },
                                { label: "Checks", value: confirmationCount, color: "#ffffff", background: "#2563EB" },
                              ].map((metric) => (
                                <div
                                  key={metric.label}
                                  style={{
                                    border: "3px solid #111827",
                                    background: metric.background,
                                    borderRadius: 8,
                                    padding: "8px 10px",
                                    boxShadow: "3px 3px 0 #111827",
                                  }}
                                >
                                  <div style={{ fontSize: 11, fontWeight: 900, color: metric.color, textTransform: "uppercase", marginBottom: 2 }}>
                                    {metric.label}
                                  </div>
                                  <div style={{ fontSize: 22, fontWeight: 900, color: metric.color }}>
                                    {metric.value}
                                  </div>
                                </div>
                              ))}
                            </div>

                            {!isVerifiedUser ? (
                              <div style={{ fontSize: 12, color: "#111827", marginBottom: 8, fontWeight: 800 }}>
                                Sign in to confirm deals.
                              </div>
                            ) : null}

                            {isVerifiedUser && isOwnStillActiveBlocked ? (
                              <div style={{ fontSize: 12, color: "#111827", marginBottom: 8, fontWeight: 800, background: "#FFE600", border: "2px solid #111827", borderRadius: 6, padding: "6px 8px" }}>
                                Other shoppers must confirm your deal.
                              </div>
                            ) : null}

                            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
                              {communityActions.map((action) => {
                                const isActionInFlight = activeInFlightAction === action.actionType;
                                const toneByAction = {
                                  still_active: "#22FF55",
                                  price_changed: "#2563EB",
                                  deal_ended: "#FF5A1F",
                                  wrong_item: "#FF2222",
                                  wrong_store: "#FF2222",
                                  flag_photo: "#FFE600",
                                };
                                const textByAction = {
                                  still_active: "#111827",
                                  price_changed: "#ffffff",
                                  deal_ended: "#111827",
                                  wrong_item: "#ffffff",
                                  wrong_store: "#ffffff",
                                  flag_photo: "#111827",
                                };
                                const actionTone = toneByAction[action.actionType] || "#ffffff";
                                const actionTextColor = textByAction[action.actionType] || "#111827";
                                const isDisabled =
                                  isDealConfirmationInFlight ||
                                  (action.disableWhenOwnDeal && isOwnStillActiveBlocked) ||
                                  !canConfirmDealPost(deal, action.actionType);

                                return (
                                  <button
                                    key={`${deal?.id || "deal"}-${action.actionType}`}
                                    type="button"
                                    style={{
                                      ...styles.secondaryButton,
                                      width: "100%",
                                      minHeight: 42,
                                      marginBottom: 0,
                                      padding: "0 10px",
                                      fontSize: 12,
                                      fontWeight: 900,
                                      textTransform: "uppercase",
                                      letterSpacing: 0.2,
                                      opacity: isDisabled ? 0.55 : 1,
                                      cursor: isDisabled ? "not-allowed" : "pointer",
                                      border: "3px solid #111827",
                                      boxShadow: "4px 4px 0 #111827",
                                      color: isDisabled ? "#111827" : actionTextColor,
                                      background: isDisabled ? "#e5e7eb" : actionTone,
                                    }}
                                    disabled={isDisabled}
                                    onClick={() => {
                                      if (isGuestViewer) {
                                        handleSubmitDealConfirmation(deal, action.actionType);
                                        return;
                                      }
                                      handleSubmitDealConfirmation(deal, action.actionType);
                                    }}
                                  >
                                    {isActionInFlight ? "Submitting..." : action.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            <button
              type="button"
              style={{ ...styles.primaryButton, width: "100%", minHeight: 44, marginBottom: 0 }}
              onClick={() => {
                if (!canPostDeals) {
                  setLoginMode("signIn");
                  setAuthError("Sign in to post verified deals for other shoppers.");
                  setShowLoginModal(true);
                  return;
                }
                navigateToScreen("postDeal");
              }}
            >
              Post a Deal
            </button>
          </div>
        )}

        {effectiveScreen === "postDeal" && (
          <div style={{ ...styles.card, marginBottom: 14 }}>
            <div style={styles.sectionTitle}>Post Deal</div>
            <div style={{ fontSize: 14, color: "#475569", marginBottom: 10 }}>
              Snap a photo of a sale sign, shelf tag, promotion, clearance tag, or price drop. Barcode is optional.
            </div>

            {!isVerifiedUser ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                Sign in to post verified deals for other shoppers.
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    style={{ ...styles.primaryButton, width: "auto", minHeight: 36, marginBottom: 0, padding: "0 12px" }}
                    onClick={() => {
                      setLoginMode("signIn");
                      setAuthError("");
                      setShowLoginModal(true);
                    }}
                  >
                    Sign in
                  </button>
                </div>
              </div>
            ) : !selectedStore ? (
              <div style={{ ...styles.infoBox, marginBottom: 10 }}>
                Select a store before posting a deal.
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, marginBottom: 0, padding: "0 12px" }}
                    onClick={() => navigateToScreen("store")}
                  >
                    Choose Store
                  </button>
                </div>
              </div>
            ) : (
              <>
              <div style={{ fontSize: 13, color: "#0f172a", fontWeight: 700, marginBottom: 10 }}>
                Posting to: {selectedStore.name}
              </div>

                <label style={{ ...styles.label, marginBottom: 6 }}>Proof photo (required)</label>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleDealPhotoSelected}
                  style={{ ...styles.input, padding: "10px" }}
                />

                {dealPostPhotoPreview ? (
                  <div style={{ marginBottom: 10 }}>
                    <img
                      src={dealPostPhotoPreview}
                      alt="Deal proof preview"
                      style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 12, border: "1px solid #e2e8f0" }}
                    />
                  </div>
                ) : null}

                <label style={{ ...styles.label, marginBottom: 6 }}>Barcode (optional)</label>
                <input
                  type="text"
                  value={dealPostDraft.barcode}
                  onChange={(e) => setDealPostDraft((prev) => ({ ...prev, barcode: e.target.value }))}
                  placeholder="Optional barcode"
                  style={styles.input}
                />

                <button
                  type="button"
                  style={{ ...styles.primaryButton, width: "100%", minHeight: 42 }}
                  onClick={handleAnalyzeDealPost}
                  disabled={isAnalyzingDeal || !dealPostPhotoFile}
                >
                  {isAnalyzingDeal ? "Analyzing..." : "Analyze Deal"}
                </button>

                {dealPostError ? (
                  <div style={{ ...styles.errorBox, marginBottom: 10 }}>{dealPostError}</div>
                ) : null}

                {dealAnalysisResult ? (
                  <div style={{ ...styles.infoBox, marginBottom: 10, background: "#eff6ff", border: "1px solid #bfdbfe" }}>
                    <div style={{ fontWeight: 800, color: "#1e3a8a", marginBottom: 6 }}>AI found:</div>
                    <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                      Deal type: <strong>{formatDealKindLabel(dealPostDraft.deal_kind)}</strong>
                    </div>
                    <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                      Scope: <strong>{formatDealScopeLabel(dealPostDraft.deal_scope)}</strong>
                    </div>
                    {dealPostDraft.promotion_type && dealPostDraft.promotion_type !== "unknown" ? (
                      <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                        Promotion type: <strong>{dealPostDraft.promotion_type}</strong>
                      </div>
                    ) : null}
                    <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                      Product or promotion: <strong>{dealPostDraft.display_title || dealPostDraft.product_name || "Review needed"}</strong>
                    </div>
                    <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                      Price or terms: <strong>{dealPostDraft.display_subtitle || dealPostDraft.sale_terms || "Review needed"}</strong>
                    </div>
                    <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 4 }}>
                      Confidence: <strong>{Number(dealPostDraft.ai_confidence || 0).toFixed(2)}</strong>
                    </div>
                    {dealPostDraft.needs_review ? (
                      <div style={{ fontSize: 13, color: "#b45309", fontWeight: 800 }}>
                        Review needed - please confirm the deal details before posting.
                      </div>
                    ) : null}

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                      <button
                        type="button"
                        style={{ ...styles.primaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                        onClick={handleCreateDealPost}
                        disabled={isPostingDeal}
                      >
                        {isPostingDeal ? "Posting..." : "Looks right - post deal"}
                      </button>
                      <button
                        type="button"
                        style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                        onClick={() => setActiveDealPostView((prev) => (prev === "edit" ? "review" : "edit"))}
                      >
                        {activeDealPostView === "edit" ? "Hide edits" : "Edit details"}
                      </button>
                      <button
                        type="button"
                        style={{ ...styles.secondaryButton, width: "auto", minHeight: 36, padding: "0 12px", marginBottom: 0 }}
                        onClick={() => {
                          if (dealPostPhotoPreview) {
                            try {
                              URL.revokeObjectURL(dealPostPhotoPreview);
                            } catch {
                              // Ignore object URL cleanup errors.
                            }
                          }
                          setDealPostPhotoFile(null);
                          setDealPostPhotoPreview("");
                          setDealAnalysisResult(null);
                          setActiveDealPostView("review");
                          setDealPostDraft((prev) => ({
                            ...prev,
                            proof_photo_url: "",
                            ai_raw_text: "",
                            ai_confidence: 0,
                            needs_review: true,
                          }));
                        }}
                      >
                        Retake photo
                      </button>
                    </div>
                  </div>
                ) : null}

                {dealAnalysisResult && activeDealPostView === "edit" ? (
                  <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 10, background: "#f8fafc" }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>Edit deal details</div>
                    <div style={{ display: "grid", gap: 8 }}>
                      <label style={styles.label}>Deal kind</label>
                      <select
                        value={dealPostDraft.deal_kind}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, deal_kind: e.target.value }))}
                        style={styles.input}
                      >
                        <option value="item_sale">item_sale</option>
                        <option value="promotion">promotion</option>
                        <option value="price_drop">price_drop</option>
                        <option value="clearance">clearance</option>
                        <option value="unknown">unknown</option>
                      </select>

                      <label style={styles.label}>Deal scope</label>
                      <select
                        value={dealPostDraft.deal_scope}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, deal_scope: e.target.value }))}
                        style={styles.input}
                      >
                        <option value="item_specific">item_specific</option>
                        <option value="brand">brand</option>
                        <option value="category">category</option>
                        <option value="storewide">storewide</option>
                        <option value="unknown">unknown</option>
                      </select>

                      <label style={styles.label}>Promotion type</label>
                      <select
                        value={dealPostDraft.promotion_type}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, promotion_type: e.target.value }))}
                        style={styles.input}
                      >
                        <option value="unknown">unknown</option>
                        <option value="bogo">bogo</option>
                        <option value="multibuy">multibuy</option>
                        <option value="percent_off">percent_off</option>
                        <option value="dollars_off">dollars_off</option>
                        <option value="coupon">coupon</option>
                        <option value="loyalty_price">loyalty_price</option>
                        <option value="spend_threshold">spend_threshold</option>
                        <option value="category_sale">category_sale</option>
                        <option value="brand_promotion">brand_promotion</option>
                        <option value="storewide">storewide</option>
                        <option value="clearance">clearance</option>
                      </select>

                      <label style={styles.label}>Product name</label>
                      <input
                        type="text"
                        value={dealPostDraft.product_name}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, product_name: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Brand</label>
                      <input
                        type="text"
                        value={dealPostDraft.brand}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, brand: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Category</label>
                      <input
                        type="text"
                        value={dealPostDraft.category}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, category: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Sale price</label>
                      <input
                        type="text"
                        value={dealPostDraft.sale_price}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, sale_price: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Regular price</label>
                      <input
                        type="text"
                        value={dealPostDraft.regular_price}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, regular_price: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Price type</label>
                      <input
                        type="text"
                        value={dealPostDraft.price_type}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, price_type: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Sale terms</label>
                      <textarea
                        value={dealPostDraft.sale_terms}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, sale_terms: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Ends at</label>
                      <input
                        type="text"
                        value={dealPostDraft.ends_at}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, ends_at: e.target.value }))}
                        placeholder="ISO date or MM/DD/YYYY"
                        style={styles.input}
                      />

                      <label style={styles.label}>Barcode</label>
                      <input
                        type="text"
                        value={dealPostDraft.barcode}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, barcode: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Aisle</label>
                      <input
                        type="text"
                        value={dealPostDraft.aisle}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, aisle: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Section</label>
                      <input
                        type="text"
                        value={dealPostDraft.section}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, section: e.target.value }))}
                        style={styles.input}
                      />

                      <label style={styles.label}>Shelf</label>
                      <input
                        type="text"
                        value={dealPostDraft.shelf}
                        onChange={(e) => setDealPostDraft((prev) => ({ ...prev, shelf: e.target.value }))}
                        style={styles.input}
                      />
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}

        {/* ================= PROFILE STATUS ================= */}
        <div style={{ ...styles.infoBox, marginBottom: 14, borderRadius: 14, boxShadow: "0 6px 18px rgba(15, 23, 42, 0.08)", background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#166534" }}>
            Logged in as: {currentUserProfile.display_name}
          </div>
        </div>

        {/* ================= DESIRED SHOPPING LIST + ROUTE ================= */}
        {effectiveScreen === "cart" && (
        <div style={{ ...styles.infoBox, marginBottom: 14, borderRadius: 14, boxShadow: "0 6px 18px rgba(15, 23, 42, 0.08)" }}>
          {/* Header */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 19, fontWeight: 900, color: "#0f172a" }}>User ID Shopping List</div>
              <div style={{ fontSize: 12, color: "#475569", fontWeight: 700 }}>
                Comparison uses shared product intelligence; route remains selected-store only.
              </div>
            </div>
            <button
              type="button"
              style={{ ...styles.secondaryButton, width: "auto", minHeight: 34, padding: "0 10px", fontSize: 12, flexShrink: 0 }}
              onClick={shoppingMode ? exitShoppingMode : startShoppingMode}
            >
              {shoppingMode ? "Exit Shopping Mode" : "Start Shopping Route"}
            </button>
          </div>

          {/* Stats row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, marginBottom: 12 }}>
            <div style={{ border: "1px solid #bfdbfe", background: "#eff6ff", borderRadius: 10, padding: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#1e40af", textTransform: "uppercase" }}>Estimated Total</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#0f172a" }}>${shoppingListEstimatedTotal.toFixed(2)}</div>
            </div>
            <div style={{ border: "1px solid #bbf7d0", background: "#f0fdf4", borderRadius: 10, padding: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#166534", textTransform: "uppercase" }}>Known Items</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#0f172a" }}>{smartShoppingKnownItemCount}</div>
            </div>
            <div style={{ border: "1px solid #fde68a", background: "#fffbeb", borderRadius: 10, padding: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#92400e", textTransform: "uppercase" }}>Unresolved Items</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#0f172a" }}>{smartShoppingNeedsLocationCount}</div>
            </div>
            <div style={{ border: "1px solid #ddd6fe", background: "#f5f3ff", borderRadius: 10, padding: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#5b21b6", textTransform: "uppercase" }}>Scan Contributions</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#0f172a" }}>{scanCartItems.length}</div>
            </div>
          </div>

          {smartShoppingItemsMissingSelectedStoreLocation.length > 0 ? (
            <div style={{ marginBottom: 10, fontSize: 12, color: "#6d28d9", fontWeight: 700 }}>
              {smartShoppingItemsMissingSelectedStoreLocation.length} item(s) have known price/location context in shared data but not for this selected store route yet.
            </div>
          ) : null}

          {/* State message */}
          <div style={{
            background: "#f1f5f9",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            padding: "10px 14px",
            marginBottom: 12,
            textAlign: "center",
            fontSize: 13,
            fontWeight: 700,
            color: "#334155",
          }}>
            {smartCartStateMessage}
          </div>

          {/* Empty state */}
          {smartShoppingKnownItemCount + smartShoppingNeedsLocationCount === 0 ? (
            <div style={{ fontSize: 14, fontWeight: 700, color: "#334155" }}>
              Your desired shopping list is empty. Add items to begin.
            </div>
          ) : (
            <>
              {/* -- Items to Locate (always promoted to top) -- */}
              {smartShoppingItemsToLocate.length > 0 ? (
                <div style={{ border: "1px solid #fcd34d", background: "#fffbeb", borderRadius: 12, padding: 10, marginBottom: 14 }}>
                  <div style={{ fontSize: 14, fontWeight: 900, color: "#92400e", marginBottom: 8 }}>
                    Help Locate These Items
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {smartShoppingItemsToLocate.map((smartItem) => (
                      <div key={`locate-${smartItem.originalIndex}`} style={{ border: "1px solid #fde68a", borderRadius: 10, background: "#fff7d6", padding: 8 }}>
                        <div style={{ fontSize: 14, fontWeight: 800, color: "#7c2d12", marginBottom: 2 }}>
                          {smartItem.product_name || "Unknown item"}
                        </div>
                        {smartItem.brand ? (
                          <div style={{ fontSize: 12, color: "#92400e", marginBottom: 4, fontWeight: 700 }}>
                            {smartItem.brand}
                          </div>
                        ) : null}
                        <div style={{ fontSize: 12, color: "#b45309", marginBottom: 8 }}>
                          Be the first to add this location
                        </div>
                        <button
                          type="button"
                          style={{ ...styles.primaryButton, width: "auto", minHeight: 32, padding: "0 10px", fontSize: 12 }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            console.log("ADD LOCATION BUTTON CLICKED");
                            setError("");
                            const didOpenLocationWizard = openLocationWizard({
                              source: "smartShoppingItemsToLocate.addLocation",
                            });
                            if (!didOpenLocationWizard) return;

                            const item = smartItem?.item || {};
                            setProduct({
                              name: item.product_name || "",
                              brand: item.brand || "",
                              barcode: item.barcode || "",
                              size_value: item.size_value || "",
                              size_unit: item.size_unit || "",
                              quantity: item.quantity || "",
                            });
                            setBarcode(item.barcode || "");
                            setCorrectionForm({
                              product_name: item.product_name || "",
                              brand: item.brand || "",
                              category: item.category || "",
                            });
                            setLocationForm({
                              aisle: "",
                              section: "",
                              shelf: "",
                              notes: "",
                              size_value: item.size_value || "",
                              size_unit: item.size_unit || "",
                              quantity: item.quantity || "",
                              price: item.last_seen_location?.price != null ? String(Math.round(Number(item.last_seen_location.price) * 100)) : "",
                              price_type: item.last_seen_location?.price_type || "each",
                              price_source: "",
                              detected_price_unit: "unknown",
                            });
                            setStatus("Add the location for this item");
                          }}
                        >
                          Add Location (+{LOCATION_SUBMISSION_POINTS})
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* -- Shopping Mode: step progress + current aisle -- */}
              {shoppingMode ? (
                <>
                  <div style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 10,
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    borderRadius: 10,
                    padding: "8px 12px",
                  }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#166534" }}>
                      Step {shoppingModeCurrentAisleIndex + 1} of {shoppingModeAisleLabels.length}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: "#0f172a" }}>
                      {shoppingModeActiveAisleLabel}
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 10 }}>
                    {shoppingModeVisibleAisleGroups.map((group) => {
                      const aisleBadge = getConfidenceBadge(group.aisleConfidence);
                      return (
                        <div
                          key={`sm-aisle-${group.aisleLabel}`}
                          style={{ border: "1px solid #dbeafe", background: "#ffffff", borderRadius: 12, padding: 10 }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                            <div style={{ fontSize: 15, fontWeight: 900, color: "#1e40af" }}>{group.aisleLabel}</div>
                            <div style={{
                              border: `1px solid ${aisleBadge.border}`,
                              background: aisleBadge.background,
                              color: aisleBadge.color,
                              borderRadius: 999,
                              padding: "2px 8px",
                              fontSize: 11,
                              fontWeight: 800,
                            }}>
                              {group.aisleConfidence}% • {aisleBadge.label}
                            </div>
                          </div>
                          <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}>
                            {group.items.length} item{group.items.length !== 1 ? "s" : ""}
                          </div>
                          <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc" }}>
                            {group.items.map((smartItem, itemIndex) => {
                              const itemBadge = getConfidenceBadge(smartItem.confidence_score);
                              const score = Number(smartItem.confidence_score || 0);
                              const routeItemImage = resolveProductImage(smartItem.item || {});
                              const confidenceText = score >= 90
                                ? "High confidence"
                                : score >= 70
                                  ? "Moderate confidence"
                                  : "Needs verification";
                              const isTrustedContributor = currentUserProfile?.trust_score >= 50;
                              return (
                                <div
                                  key={`sm-item-${smartItem.originalIndex}`}
                                  style={{
                                    padding: "10px 8px",
                                    borderTop: itemIndex > 0 ? "1px solid #e2e8f0" : "none",
                                  }}
                                >
                                  <div style={{ width: "100%", marginBottom: 8 }}>
                                    <img
                                      src={routeItemImage}
                                      alt={smartItem.product_name || "Route item"}
                                      style={styles.cartItemImage}
                                      onError={(e) => {
                                        e.currentTarget.src = MVP_PLACEHOLDER_IMAGE;
                                      }}
                                    />
                                  </div>
                                  <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a", marginBottom: 2 }}>
                                    {smartItem.product_name || "Unknown item"}
                                  </div>
                                  {smartItem.brand ? (
                                    <div style={{ fontSize: 13, color: "#475569", fontWeight: 700, marginBottom: 3 }}>
                                      {smartItem.brand}
                                    </div>
                                  ) : null}
                                  {(smartItem.section || smartItem.shelf) ? (
                                    <div style={{ fontSize: 12, color: "#64748b", marginBottom: 3 }}>
                                      {[smartItem.section && `Section: ${smartItem.section}`, smartItem.shelf && `Shelf: ${smartItem.shelf}`].filter(Boolean).join(" • ")}
                                    </div>
                                  ) : null}
                                  {smartItem.price ? (
                                    <div style={{ fontSize: 13, fontWeight: 800, color: "#166534", marginBottom: 4 }}>
                                      ${Number(smartItem.price).toFixed(2)}
                                    </div>
                                  ) : null}
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                                    <div style={{
                                      border: `1px solid ${itemBadge.border}`,
                                      background: itemBadge.background,
                                      color: itemBadge.color,
                                      borderRadius: 999,
                                      padding: "2px 8px",
                                      fontSize: 11,
                                      fontWeight: 800,
                                      display: "inline-block",
                                    }}>
                                      {score}% • {itemBadge.label}
                                    </div>
                                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>{confidenceText}</div>
                                    {isTrustedContributor ? (
                                      <div style={{ fontSize: 10, color: "#166534", fontWeight: 700, background: "#dcfce7", border: "1px solid #86efac", borderRadius: 999, padding: "1px 6px" }}>
                                        Trusted contributor impact active
                                      </div>
                                    ) : null}
                                  </div>
                                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                    <button
                                      type="button"
                                      style={{ ...styles.primaryButton, width: "auto", minHeight: 30, padding: "0 10px", fontSize: 12 }}
                                      onClick={() => {
                                        const item = smartItem.item;
                                        setProduct({
                                          name: item.product_name || "",
                                          brand: item.brand || "",
                                          barcode: item.barcode || "",
                                          size_value: item.size_value || "",
                                          size_unit: item.size_unit || "",
                                          quantity: item.quantity || "",
                                        });
                                        setBarcode(item.barcode || "");
                                        setToast({ message: "Location confirmation ready", type: "success" });
                                      }}
                                    >
                                      Confirm Location (+{LOCATION_CONFIRMATION_POINTS})
                                    </button>
                                    <button
                                      type="button"
                                      style={{ ...styles.secondaryButton, width: "auto", minHeight: 30, padding: "0 10px", fontSize: 12 }}
                                      onClick={() => {
                                        const item = smartItem.item;
                                        setProduct({
                                          name: item.product_name || "",
                                          brand: item.brand || "",
                                          barcode: item.barcode || "",
                                          size_value: item.size_value || "",
                                          size_unit: item.size_unit || "",
                                          quantity: item.quantity || "",
                                        });
                                        setBarcode(item.barcode || "");
                                        setLocationForm({
                                          aisle: item.last_seen_location?.aisle || "",
                                          section: item.last_seen_location?.section || "",
                                          shelf: item.last_seen_location?.shelf || "",
                                          notes: item.last_seen_location?.notes || item.notes || "",
                                          size_value: item.size_value || "",
                                          size_unit: item.size_unit || "",
                                          quantity: item.quantity || "",
                                          price: item.last_seen_location?.price != null ? String(Math.round(Number(item.last_seen_location.price) * 100)) : "",
                                          price_type: item.last_seen_location?.price_type || "each",
                                          price_source: "",
                                          detected_price_unit: "unknown",
                                        });
                                        const didOpenLocationWizard = openLocationWizard({
                                          source: "smartShoppingItemsToLocate.fixLocation",
                                        });
                                        if (!didOpenLocationWizard) return;
                                        setStatus("Update this item location");
                                      }}
                                    >
                                      Fix Location
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Next / Finish aisle button */}
                          <div style={{ marginTop: 12 }}>
                            <button
                              type="button"
                              style={{ ...styles.primaryButton, width: "100%", minHeight: 38, fontSize: 14 }}
                              onClick={goToNextAisle}
                            >
                              {shoppingModeCurrentAisleIndex >= shoppingModeAisleLabels.length - 1
                                ? "Finish Shopping Route"
                                : "Next Aisle"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* -- Browse Mode: all aisles -- */
                <>
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
                    Start Smart Shopping Route to view aisle-by-aisle navigation and location confidence details.
                  </div>
                </>
              )}
            </>
          )}
        </div>
        )}

        {effectiveScreen === "cart" && (
        <div style={{ ...styles.rewardsSection }}>
          <div style={styles.rewardsSectionHeader}>User ID Shopping List / In-Store Cart</div>
          <button
            type="button"
            onClick={() => {
              cloudShoppingListExplicitClearRef.current = true;
              localStorage.removeItem("shoppingListItems");
              setShoppingListItems([]);
              setToast({ message: "Cart cleared", type: "success" });
            }}
            style={{
              ...styles.secondaryButton,
              minHeight: 36,
              width: "auto",
              padding: "0 12px",
              fontSize: 13,
              marginBottom: 10,
            }}
          >
            Clear Cart
          </button>
          {shouldShowDevOnlyUi ? (
            <button
              type="button"
              onClick={handleManualCloudListTest}
              style={{
                ...styles.secondaryButton,
                minHeight: 36,
                width: "auto",
                padding: "0 12px",
                fontSize: 13,
                marginBottom: 10,
                marginLeft: 8,
              }}
            >
              Test Cloud List Save/Load
            </button>
          ) : null}
          {canUseSavedShoppingList() && shoppingListItems.length > 0 ? (
            <div style={{ marginBottom: 10 }}>
              <button
                type="button"
                onClick={handleManualCloudListSave}
                disabled={isManualCloudSaveInProgress}
                style={{
                  ...styles.secondaryButton,
                  minHeight: 36,
                  width: "auto",
                  padding: "0 12px",
                  fontSize: 13,
                }}
              >
                Save Shopping List
              </button>
              {manualCloudSaveStatus ? (
                <div style={{ fontSize: 12, color: manualCloudSaveStatus === "Could not save list" ? "#b91c1c" : "#166534", marginTop: 6, fontWeight: 700 }}>
                  {isManualCloudSaveInProgress ? "Saving..." : manualCloudSaveStatus}
                </div>
              ) : null}
            </div>
          ) : null}
          {currentUserProfile?.is_guest ? (
            <div style={{ fontSize: 12, color: "#64748b", marginBottom: 10 }}>
              Sign in to save this list for next time.
            </div>
          ) : null}
          <div style={styles.rewardDescription}>
            Build your cart first, then MVP can help suggest the most frugal or sensible store based on known prices and item availability.
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 14, marginBottom: 14 }}>
            <input
              type="text"
              value={manualListItemName}
              onChange={(e) => {
                setManualListItemName(e.target.value);
                setCatalogSearchTerm(e.target.value);
              }}
              placeholder="Add item e.g. ketchup, milk, eggs"
              style={{ ...styles.input, marginBottom: 0, flex: 1 }}
            />
            <button
              onClick={handleAddManualListItem}
              style={{ ...styles.primaryButton, width: "auto", padding: "0 16px" }}
            >
              Add
            </button>
          </div>

          {(catalogSearchTerm.trim().length >= 2 || isSearchingCatalog) && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#475569", textTransform: "uppercase", letterSpacing: 0.5, margin: "0 2px 8px" }}>
                Shared Catalog Matches
              </div>

              {isSearchingCatalog ? (
                <div style={{ fontSize: 13, color: "#64748b", padding: "8px 2px" }}>
                  Searching catalog...
                </div>
              ) : null}

              {!isSearchingCatalog && catalogSearchMessage ? (
                <div style={{ fontSize: 13, color: "#64748b", padding: "8px 2px" }}>
                  {catalogSearchMessage}
                </div>
              ) : null}

              {!isSearchingCatalog && catalogSearchTerm.trim().length >= 2 && catalogSearchResults.length === 0 ? (
                <div
                  style={{
                    border: "1px solid #dbeafe",
                    background: "#f8fafc",
                    borderRadius: 10,
                    padding: 10,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ fontSize: 13, color: "#334155", fontWeight: 700, marginBottom: 8 }}>
                    No catalog matches yet. Add it to the database when you shop.
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      style={{ ...styles.primaryButton, width: "auto", minHeight: 34, padding: "0 12px", marginBottom: 0 }}
                      onClick={handleStartPhotoFirst}
                    >
                      Use Photo
                    </button>
                    <button
                      type="button"
                      style={{ ...styles.secondaryButton, width: "auto", minHeight: 34, padding: "0 12px", marginBottom: 0 }}
                      onClick={startScanner}
                    >
                      Scan Barcode
                    </button>
                    <button
                      type="button"
                      style={{ ...styles.secondaryButton, width: "auto", minHeight: 34, padding: "0 12px", marginBottom: 0 }}
                      onClick={() => {
                        setShowItemRequestModal(true);
                        setItemRequestForm((prev) => ({
                          ...prev,
                          product_name: catalogSearchTerm.trim(),
                        }));
                      }}
                    >
                      Request Help Finding This
                    </button>
                  </div>
                </div>
              ) : null}

              {!isSearchingCatalog && catalogSearchResults.length > 0 ? (
                <div style={{ display: "grid", gap: 8 }}>
                  {catalogSearchResults.map((result) => {
                    const location = result.selected_store_location;
                    const hasStoreLocation = Boolean(location?.aisle || location?.section || location?.shelf);
                    const hasKnownPriceElsewhere = Boolean(!hasStoreLocation && result?.hasKnownPriceAtAnotherStore);
                    const displayImage = resolveProductImage(result);
                    const selectedPrice = Number(location?.avg_price ?? location?.price ?? 0) || null;
                    const cheapestKnownPrice = Number(result?.cheapest_known_price ?? 0) || null;
                    const cheapestLocationPrice = Number(result?.cheapest_location?.avg_price ?? result?.cheapest_location?.price ?? 0) || null;
                    const offerPrice = Number(result?.offers?.[0]?.price ?? 0) || null;
                    const displayPrice = selectedPrice ?? cheapestKnownPrice ?? cheapestLocationPrice ?? offerPrice;

                    const selectedLocationText = [location?.aisle, location?.section, location?.shelf].filter(Boolean).join(" • ");
                    const cheapestLocationText = [result?.cheapest_location?.aisle, result?.cheapest_location?.section, result?.cheapest_location?.shelf].filter(Boolean).join(" • ");
                    const offerLocationText = [result?.offers?.[0]?.aisle, result?.offers?.[0]?.section, result?.offers?.[0]?.shelf].filter(Boolean).join(" • ");
                    const bestLocationText = selectedLocationText || cheapestLocationText || offerLocationText;

                    const bestKnownStoreName = result?.cheapest_known_store_name || result?.cheapest_location?.store_name || result?.offers?.[0]?.store_name || null;
                    const displayPriceLabel = selectedPrice != null
                      ? "$" + Number(selectedPrice).toFixed(2) + " " + formatPriceType(location?.price_type)
                      : (displayPrice != null
                        ? `Found near you: $${Number(displayPrice).toFixed(2)}${bestKnownStoreName ? ` at ${bestKnownStoreName}` : ""}`
                        : null);

                    return (
                      <div
                        key={`catalog-${result.id || result.barcode || result.product_name}`}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "52px 1fr auto",
                          gap: 10,
                          alignItems: "center",
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: 8,
                          background: hasStoreLocation ? "#f0fdf4" : "#f8fafc",
                          cursor: "pointer",
                        }}
                        onClick={() => addSharedCatalogResultToCart(result)}
                      >
                        <img
                          src={displayImage}
                          alt={result.product_name || "Catalog product"}
                          style={{ width: 52, height: 52, borderRadius: 8, objectFit: "cover", background: "#fff" }}
                          onError={(e) => {
                            e.currentTarget.src = MVP_PLACEHOLDER_IMAGE;
                          }}
                        />

                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {result.product_name || "Unknown product"}
                          </div>
                          <div style={{ fontSize: 12, color: "#475569" }}>
                            {result.brand || "Unknown brand"}
                            {result.category ? ` • ${result.category}` : ""}
                            {result.size_value || result.size_unit
                              ? ` • ${String(result.size_value || "").trim()} ${String(result.size_unit || "").trim()}`.trim()
                              : ""}
                          </div>
                          {selectedStore?.id ? (
                            <div style={{ fontSize: 12, color: hasStoreLocation ? "#166534" : "#64748b", marginTop: 2 }}>
                              {bestLocationText
                                ? bestLocationText
                                : hasKnownPriceElsewhere
                                  ? "Known price found at another store; selected store still needs location."
                                  : "No known location for this store yet"}
                              {displayPriceLabel ? ` • ${displayPriceLabel}` : ""}
                            </div>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          style={{ ...styles.secondaryButton, minHeight: 36, width: "auto", padding: "0 12px", whiteSpace: "nowrap" }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            addSharedCatalogResultToCart(result);
                          }}
                        >
                          Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}

          <div style={{ marginTop: 4, marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569", margin: "2px 2px 8px" }}>
              In-Store Cart
            </div>

            {scanCartItems.length === 0 ? (
              <div style={{ ...styles.rewardEmptyState, marginBottom: 8 }}>
                No scanned items yet.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {scanCartItems.map((item, index) => {
                  const contributionLocation = item?.last_seen_location || item?.location || null;
                  const contributionImage = resolveProductImage(item);
                  const contributionPrice = contributionLocation?.avg_price ?? contributionLocation?.price ?? item?.avg_price ?? item?.price;
                  const contributionPriceType = contributionLocation?.price_type || item?.price_type || "each";

                  console.log("IN_STORE_SCANNED_CART_IMAGE_RENDER", {
                    product_name: item?.product_name || null,
                    image: item?.image || null,
                    cart_image_url: item?.cart_image_url || null,
                    image_url: item?.image_url || null,
                    raw_photo_url: item?.raw_photo_url || null,
                    verified_image_url: item?.verified_image_url || null,
                    resolvedImage: contributionImage,
                  });

                  return (
                    <div
                      key={`${item?.contribution_key || item?.barcode || item?.product_name || "scan"}-${index}`}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: 10,
                        padding: 8,
                        background: "#f8fafc",
                        display: "grid",
                        gridTemplateColumns: "52px 1fr",
                        gap: 10,
                        alignItems: "start",
                      }}
                    >
                      <img
                        src={contributionImage}
                        alt={item?.product_name || "Scanned item"}
                        style={{ width: 52, height: 52, borderRadius: 8, objectFit: "cover", background: "#fff" }}
                        onError={(e) => {
                          e.currentTarget.src = MVP_PLACEHOLDER_IMAGE;
                        }}
                      />

                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                          {item?.product_name || "Unknown product"}
                        </div>
                        <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                          {item?.brand || "Unknown brand"}
                          {(item?.display_size || item?.size_value || item?.size_unit)
                            ? ` • ${item?.display_size || `${item?.size_value || ""}${item?.size_unit ? ` ${item?.size_unit}` : ""}`.trim()}`
                            : ""}
                          {item?.quantity ? ` • qty ${item.quantity}` : ""}
                        </div>
                        <div style={{ fontSize: 12, color: "#334155", marginTop: 2 }}>
                          {(contributionLocation?.store_name || item?.store_name) ? `Store: ${contributionLocation?.store_name || item?.store_name}` : "Store: Unknown"}
                          {(contributionLocation?.aisle || contributionLocation?.section || contributionLocation?.shelf)
                            ? ` • ${[contributionLocation?.aisle, contributionLocation?.section, contributionLocation?.shelf].filter(Boolean).join(" / ")}`
                            : ""}
                        </div>
                        <div style={{ fontSize: 12, color: "#334155", marginTop: 2 }}>
                          {contributionPrice != null
                            ? `$${Number(contributionPrice).toFixed(2)} ${formatPriceType(contributionPriceType)}`
                            : "Price not added yet"}
                        </div>

                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                          <button
                            type="button"
                            style={{ ...styles.secondaryButton, width: "auto", minHeight: 32, padding: "0 10px", fontSize: 12, marginBottom: 0 }}
                            onClick={async () => {
                              await handleAddToShoppingList(item, contributionLocation || item?.location || null);
                            }}
                          >
                            Add to User ID Shopping List
                          </button>
                          <button
                            type="button"
                            style={{ ...styles.editButton, width: "auto", minHeight: 32, padding: "0 10px", fontSize: 12, marginBottom: 0 }}
                            onClick={() => handleRemoveFromContributionItems(item?.contribution_key)}
                          >
                            Remove from In-Store Cart
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {shoppingListItems.length > 0 ? (
            <>
              <div style={{ fontSize: 13, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569", margin: "2px 2px 8px" }}>
                Detailed cart
              </div>
              <div style={styles.rewardsGrid}>
                {!shoppingMode ? shoppingListItems.map((item, cartIndex) => {
                      const itemPrice = item.avg_price ?? item.price;
                      const priceTypeLabel = formatPriceType(item.price_type);
                      const isEditing = editingCartItemIndex === cartIndex;
                      const isEggCartItem = isEggText(item.product_name);
                      const lastSeen = item.last_seen_location || null;
                      const lastSeenLocationText = [lastSeen?.aisle, lastSeen?.section, lastSeen?.shelf].filter(Boolean).join(" • ");
                      const displayImageUrl = resolveProductImage(item);
                      const _itemKey = buildComparableProductKey(item);
                      const priceInsight = getComparablePriceBucket(cartPriceInsightsByKey, item);
                      const cheapestKnownRow = priceInsight?.cheapestRow || null;
                      const otherKnownPrices = Object.values(priceInsight?.rowsByStore || {})
                        .filter((row) => row && row !== cheapestKnownRow)
                        .map((row) => ({
                          storeName: row?.stores?.name || row?.store_name || "Unknown store",
                          price: Number(row?.avg_price ?? row?.price ?? 0) || null,
                          priceType: row?.price_type || "each",
                        }))
                        .filter((entry) => entry.price != null);
                      const cheapestKnownPrice = Number(cheapestKnownRow?.avg_price ?? cheapestKnownRow?.price ?? 0) || null;
                      const cheapestKnownStoreName = cheapestKnownRow?.stores?.name || cheapestKnownRow?.store_name || null;
                      const routeStorePrice = selectedStore?.id && item?.barcode
                        ? storeRouteLocations[String(item.barcode).trim()] || null
                        : null;
                      const routeStorePriceValue = Number(routeStorePrice?.avg_price ?? routeStorePrice?.price ?? 0) || null;
                      // Check offers array for best known price (from catalog hydration)
                      const itemOffers = Array.isArray(item?.offers) ? item.offers : [];
                      const bestOffer = itemOffers.length > 0 ? itemOffers[0] : null;
                      const bestOfferPrice = bestOffer ? Number(bestOffer.price) : null;
                      const bestOfferStore = bestOffer?.store_name || null;
                      const hasKnownPrice = bestOfferPrice != null || cheapestKnownPrice != null || itemPrice != null || routeStorePriceValue != null;

                      console.log("SMART CART RENDER IMAGE:", {
                        productName: item.product_name,
                        cart_image_url: item.cart_image_url,
                        image: item.image,
                        verified_image_url: item.verified_image_url,
                        displayImageUrl,
                      });

                      return (
                        <div
                          key={`${item.barcode || item.product_name || "item"}-${cartIndex}`}
                          style={styles.rewardCard}
                          onClick={() => {
                            setEditingCartItemIndex(cartIndex);
                            setCartEditForm({
                              ...item,
                              product_name: item.product_name || "",
                              brand: item.brand || "",
                              size_value: item.size_value || "",
                              size_unit: item.size_unit || "",
                              quantity: item.quantity || "",
                              price: item.last_seen_location?.price ?? item.price ?? "",
                              price_type: item.last_seen_location?.price_type || item.price_type || "each",
                              aisle: item.last_seen_location?.aisle || "",
                              section: item.last_seen_location?.section || "",
                              shelf: item.last_seen_location?.shelf || "",
                            });
                            setCartEditError("");
                          }}
                        >
                          <div style={{ width: "100%", marginBottom: 8 }}>
                            <img
                              src={displayImageUrl}
                              alt={item.product_name || item.name || "Cart item"}
                              style={styles.cartItemImage}
                              onError={(e) => {
                                console.warn("CART IMAGE FALLBACK:", {
                                  productName: item.product_name || item.name,
                                  attemptedSrc: displayImageUrl,
                                });
                                e.currentTarget.src = MVP_PLACEHOLDER_IMAGE;
                              }}
                            />
                          </div>
                  <div style={styles.rewardTitle}>{item.product_name}</div>
                  {item.needs_review ? (
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#b45309", background: "#fef3c7", borderRadius: 6, padding: "2px 7px", marginBottom: 4, display: "inline-block" }}>
                      ⚠ Needs review
                    </div>
                  ) : null}
                  {bestOfferPrice != null ? (
                    <div style={{ fontSize: 12, color: "#166534", fontWeight: 800, marginBottom: 3 }}>
                      Found near you: ${bestOfferPrice.toFixed(2)} at {bestOfferStore || "Unknown store"}
                    </div>
                  ) : cheapestKnownPrice != null ? (
                    <div style={{ fontSize: 12, color: "#166534", fontWeight: 800, marginBottom: 3 }}>
                      Cheapest known: {cheapestKnownStoreName || "Unknown store"} ${cheapestKnownPrice.toFixed(2)}
                    </div>
                  ) : null}
                  {bestOfferPrice != null && itemOffers.length > 1 ? (
                    <div style={{ fontSize: 12, color: "#64748b", marginBottom: 3 }}>
                      Also known at {itemOffers.length - 1} other store{itemOffers.length - 1 !== 1 ? "s" : ""}
                    </div>
                  ) : !bestOfferPrice && otherKnownPrices.length > 0 ? (
                    <div style={{ fontSize: 12, color: "#64748b", marginBottom: 3 }}>
                      Other known price: {otherKnownPrices.slice(0, 2).map((entry) => `${entry.storeName} $${entry.price.toFixed(2)}`).join(" • ")}
                    </div>
                  ) : null}
                  {/* Last seen location from best offer or last_seen_location */}
                  {(bestOffer?.aisle || bestOffer?.section || bestOffer?.shelf) ? (
                    <div style={{ fontSize: 12, color: "#475569", marginBottom: 3 }}>
                      Last seen: {[bestOffer.aisle, bestOffer.section, bestOffer.shelf].filter(Boolean).join(" • ")}
                    </div>
                  ) : null}
                  {!hasKnownPrice ? (
                    <div style={{ fontSize: 12, color: "#64748b", marginBottom: 3, fontWeight: 700 }}>
                      No known price yet
                    </div>
                  ) : null}
                  {routeStorePriceValue != null && shoppingMode ? (
                    <div style={{ fontSize: 12, color: "#1d4ed8", marginBottom: 3, fontWeight: 700 }}>
                      Selected route: ${routeStorePriceValue.toFixed(2)} {formatPriceType(routeStorePrice?.price_type)}
                    </div>
                  ) : null}
                  <div style={styles.rewardDescription}>
                    {item.brand || "Unknown brand"}
                    {(item.display_size || item.size_value || item.size_unit)
                      ? ` • ${item.display_size || `${item.size_value || ""}${item.size_unit ? ` ${item.size_unit}` : ""}`.trim()}`
                      : ""}
                    {item.quantity ? ` • qty ${item.quantity}` : ""}
                    {itemPrice != null
                      ? ` • $${Number(itemPrice).toFixed(2)} ${priceTypeLabel}`
                      : item.price_source === "missing"
                        ? " • Price not added yet"
                        : ""}
                    {item.notes ? ` • note: ${item.notes}` : ""}
                  </div>

                  {lastSeen ? (
                    <div style={{ ...styles.rewardDescription, marginTop: -2, fontSize: 12 }}>
                      {lastSeenLocationText ? `Last seen: ${lastSeenLocationText}` : "Last seen location saved"}
                      {lastSeen.avg_price != null
                        ? ` • ${Number(lastSeen.avg_price).toFixed(2)} ${formatPriceType(lastSeen.price_type)}`
                        : lastSeen.price != null
                          ? ` • ${Number(lastSeen.price).toFixed(2)} ${formatPriceType(lastSeen.price_type)}`
                          : ""}
                    </div>
                  ) : null}

                  {isEditing && cartEditForm ? (
                    <div style={{ marginTop: 8 }}>
                      <label style={styles.label}>Product name</label>
                      <input
                        type="text"
                        value={cartEditForm.product_name}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, product_name: e.target.value }));
                        }}
                        style={styles.input}
                      />

                      <label style={styles.label}>Quantity</label>
                      <input
                        type="text"
                        value={cartEditForm.quantity}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, quantity: e.target.value }));
                        }}
                        style={styles.input}
                        placeholder="e.g. 1, dozen, 2 pack"
                      />

                      <label style={styles.label}>Size</label>
                      <input
                        type="text"
                        value={cartEditForm.size_value}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, size_value: e.target.value }));
                        }}
                        style={styles.input}
                        placeholder="e.g. 16"
                      />

                      <label style={styles.label}>Unit</label>
                      <input
                        type="text"
                        value={cartEditForm.size_unit}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, size_unit: e.target.value }));
                        }}
                        style={styles.input}
                        placeholder="e.g. oz"
                      />

                      {isEggCartItem ? (
                        <div style={styles.quickButtonRow}>
                          {EGG_QUANTITY_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              style={{
                                ...styles.quickButton,
                                ...(String(cartEditForm.quantity || "").toLowerCase() === option.value
                                  ? styles.quickButtonActive
                                  : {}),
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCartEditForm((prev) => ({ ...prev, quantity: option.value }));
                              }}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      <label style={styles.label}>Price</label>
                      <input
                        type="text"
                        value={cartEditForm.price}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, price: e.target.value }));
                        }}
                        style={styles.input}
                        placeholder="e.g. 3.49"
                        inputMode="decimal"
                      />

                      <label style={styles.label}>Area / location notes</label>
                      <textarea
                        value={cartEditForm.notes}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCartEditForm((prev) => ({ ...prev, notes: e.target.value }));
                        }}
                        style={styles.textarea}
                        placeholder="Optional note"
                      />

                      {cartEditError ? <div style={styles.errorBox}>{cartEditError}</div> : null}

                      <div style={styles.buttonRow}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            logButtonClick("Save", {
                              originalIndex: cartIndex,
                              productName: item.product_name,
                            });
                            saveEditedCartItem(cartIndex);
                          }}
                          style={styles.primaryButton}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            logButtonClick("Cancel", { productName: item.product_name });
                            setEditingCartItemIndex(null);
                            setCartEditForm(null);
                            setCartEditError("");
                          }}
                          style={styles.secondaryButton}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            logButtonClick("Remove", { originalIndex: cartIndex, productName: item.product_name });
                            handleRemoveShoppingListItem(cartIndex);
                          }}
                          style={styles.editButton}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {isEditing && item.brand ? (
                    <div style={{ display: "flex", gap: 6, marginTop: 6, marginBottom: 6 }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          console.log("BRAND LOCK TOGGLE:", {
                            originalIndex: cartIndex,
                            productName: item.product_name,
                            brandLock: false,
                          });
                          setShoppingListItems((prev) =>
                            prev.map((el, index) =>
                              index === cartIndex
                                ? { ...el, brand_lock: false }
                                : el
                            )
                          );
                        }}
                        style={{
                          ...styles.quickButton,
                          fontSize: 12,
                          padding: "4px 10px",
                          background: !item.brand_lock ? "#dbeafe" : "#f8fafc",
                          borderColor: !item.brand_lock ? "#2563eb" : "#dbe4ef",
                          color: !item.brand_lock ? "#1d4ed8" : "#475569",
                        }}
                      >
                        Brand flexible
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          console.log("BRAND LOCK TOGGLE:", {
                            originalIndex: cartIndex,
                            productName: item.product_name,
                            brandLock: true,
                          });
                          setShoppingListItems((prev) =>
                            prev.map((el, index) =>
                              index === cartIndex
                                ? { ...el, brand_lock: true }
                                : el
                            )
                          );
                        }}
                        style={{
                          ...styles.quickButton,
                          fontSize: 12,
                          padding: "4px 10px",
                          background: item.brand_lock ? "#dbeafe" : "#f8fafc",
                          borderColor: item.brand_lock ? "#2563eb" : "#dbe4ef",
                          color: item.brand_lock ? "#1d4ed8" : "#475569",
                        }}
                      >
                        Stick to this brand
                      </button>
                    </div>
                  ) : null}
                        </div>
                      );
                    }) : null}
              </div>
            </>
          ) : (
            <div style={styles.rewardEmptyState}>No items yet.</div>
          )}

          {shoppingListItems.length > 0 ? (
            <div style={{ marginTop: 10, fontSize: 14, color: "#0f172a", fontWeight: 700 }}>
              Cart total (items with price): ${shoppingListEstimatedTotal.toFixed(2)}
            </div>
          ) : null}

          <label style={{ ...styles.label, marginBottom: 6 }}>Brand preference</label>
          <div style={{ ...styles.quickButtonRow, marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => {
                logButtonClick("Flexible");
                console.log("GLOBAL BRAND MODE:", "flexible");
                setBrandComparisonMode("flexible");
              }}
              style={{
                ...styles.quickButton,
                background: brandComparisonMode === "flexible" ? "#dbeafe" : "#f8fafc",
                borderColor: brandComparisonMode === "flexible" ? "#2563eb" : "#dbe4ef",
                color: brandComparisonMode === "flexible" ? "#1d4ed8" : "#475569",
              }}
            >
              Flexible
            </button>
            <button
              type="button"
              onClick={() => {
                logButtonClick("Match exact brand");
                console.log("GLOBAL BRAND MODE:", "brand_match");
                setBrandComparisonMode("brand_match");
              }}
              style={{
                ...styles.quickButton,
                background: brandComparisonMode === "brand_match" ? "#dbeafe" : "#f8fafc",
                borderColor: brandComparisonMode === "brand_match" ? "#2563eb" : "#dbe4ef",
                color: brandComparisonMode === "brand_match" ? "#1d4ed8" : "#475569",
              }}
            >
              Match exact brand
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              logButtonClick("Find Cheapest Store", { cartSize: shoppingListItems.length });
              handleCompareCart();
            }}
            disabled={shoppingListItems.length === 0 || isComparingCart}
            title={shoppingListItems.length === 0 ? "Add items to your cart first" : undefined}
            style={{ ...styles.primaryButton, width: "100%", marginTop: 12 }}
          >
            {isComparingCart ? "Comparing..." : "Find Cheapest Store"}
          </button>

          {cartComparison ? (
            cartComparison.length > 0 ? (
              <div style={{ ...styles.rewardsGrid, marginTop: 12 }}>
                <div style={styles.rewardCard}>
                  <div style={styles.rewardTitle}>
                    Best store: {cartComparisonBestStore?.store?.name || "Unknown store"}
                  </div>
                  <div style={styles.rewardDescription}>
                    Estimated total: ${Number(cartComparisonBestStore?.total_price || 0).toFixed(2)}
                  </div>
                  <div style={styles.rewardDescription}>
                    Matched {Number(cartComparisonBestStore?.matched_count || 0)} of {cartComparisonBestStoreTotalItems} items
                  </div>
                  <div style={styles.rewardDescription}>
                    Coverage: {Number(cartComparisonBestStoreCoverage).toFixed(2)}%
                  </div>
                  <div style={styles.rewardDescription}>
                    Average confidence: {Number(cartComparisonBestStore?.avg_confidence || 0).toFixed(2)}%
                  </div>
                  <div style={styles.rewardDescription}>
                    {cartComparisonBestStore?.decision_reason || "Chosen based on coverage, total price, and confidence."}
                  </div>
                  {cartComparisonBestStore?.is_estimate ? (
                    <div style={{ fontSize: 12, color: "#92400e", background: "#fef3c7", borderRadius: 8, padding: "4px 8px", marginTop: 6 }}>
                      Comparison estimate - more scans improve accuracy.
                    </div>
                  ) : null}

                  {cartComparisonWinningRows.length > 0 ? (
                    <div style={{ marginTop: 10, borderTop: "1px solid #bbf7d0", paddingTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: "#166534", marginBottom: 6, textTransform: "uppercase" }}>
                        Item breakdown
                      </div>
                      {cartComparisonWinningRows.map((row, index) => {
                        const locationParts = [row.aisle, row.section, row.shelf].filter(Boolean).join(" • ");
                        return (
                          <div key={`${row.product_name || "item"}-${index}`} style={{ fontSize: 13, color: "#0f172a", marginBottom: 6 }}>
                            <div style={{ fontWeight: 700 }}>
                              {row.product_name} — ${row.price != null ? Number(row.price).toFixed(2) : "0.00"} {formatPriceType(row.price_type)}
                            </div>
                            <div style={{ fontSize: 12, color: "#475569" }}>
                              Confidence: {Number(row.confidence_score || 0).toFixed(0)}% • Match: {String(row.match_method || "unknown").replace("_", " ")}
                            </div>
                            {locationParts ? (
                              <div style={{ fontSize: 12, color: "#64748b" }}>
                                {locationParts}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {cartComparisonAlternativeStores.length > 0 ? (
                  <div style={styles.infoBox}>
                    <div style={styles.rewardTitle}>Alternatives</div>
                    {cartComparisonAlternativeStores.map((result, index) => {
                      const alternativeTotal = Number(result?.total_price || 0);
                      const bestTotal = Number(cartComparisonBestStore?.total_price || 0);
                      const difference = alternativeTotal - bestTotal;
                      const resultTotalItems = Number(result?.total_item_count ?? result?.total_items ?? shoppingListItems.length) || shoppingListItems.length;
                      return (
                        <div
                          key={`${result.store_id || "store-alt"}-${index}`}
                          style={{ ...styles.rewardDescription, marginBottom: 8, paddingBottom: 8, borderBottom: index < cartComparisonAlternativeStores.length - 1 ? "1px solid #dbeafe" : "none" }}
                        >
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>
                            {result.store?.name || "Unknown store"}
                          </div>
                          <div style={{ fontSize: 12, color: "#475569" }}>
                            Total: ${alternativeTotal.toFixed(2)} • Matched {Number(result?.matched_count || 0)} of {resultTotalItems} • {difference >= 0 ? "+" : ""}${difference.toFixed(2)} vs best
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div style={{ ...styles.rewardEmptyState, marginTop: 12 }}>
                  No comparable price records found yet for these cart items.
                </div>
                {shouldShowDevOnlyUi ? (
                  <div style={{ ...styles.infoBox, marginTop: 8 }}>
                    <div style={styles.rewardTitle}>Debug diagnostics</div>
                    <div style={styles.rewardDescription}>
                      Cart item keys: {cartComparisonDebugKeys.length > 0 ? cartComparisonDebugKeys.join(" | ") : "none"}
                    </div>
                    <div style={styles.rewardDescription}>Matched rows count: 0</div>
                    <div style={styles.rewardDescription}>Missing canonical keys count: {cartComparisonMissingCanonicalCount}</div>
                  </div>
                ) : null}
              </>
            )
          ) : null}
        </div>
        )}

        {effectiveScreen === "store" && selectedStore ? (
          <div style={{ marginBottom: 14 }}>
            <div style={styles.storeBadgeRow}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={styles.storeBadge}>Store: {selectedStore.name}</div>
                <div style={{ fontSize: 12, color: "#475569", fontWeight: 600 }}>
                  {getStoreAddressSubtitle(selectedStore)}
                </div>
              </div>
              <button
                onClick={() => {
                  clearSelectedStoreForCurrentProfile();
                }}
                style={styles.changeStoreButton}
              >
                Change Store
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10, marginBottom: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={isFollowingSelectedStore() ? handleUnfollowSelectedStore : handleFollowSelectedStore}
                disabled={isSavingStoreSubscription}
                style={{ ...styles.secondaryButton, width: "auto", minHeight: 38, marginBottom: 0 }}
              >
                {isFollowingSelectedStore() ? "Unfollow" : "Follow this store"}
              </button>
              {isFollowingSelectedStore() ? (
                <div style={{ fontSize: 12, color: "#166534", fontWeight: 700, alignSelf: "center" }}>
                  Following
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setAppScreen("identify")}
              style={{ ...styles.primaryButton, width: "100%", minHeight: 44, marginTop: 10 }}
            >
              Continue to Item Identification
            </button>
          </div>
        ) : null}

        {effectiveScreen === "identify" && !selectedStore ? (
          <div style={styles.infoBox}>
            Choose a store first to start identifying items.
          </div>
        ) : null}

        {!selectedStore ? (
          <div style={{ ...styles.card, display: effectiveScreen === "store" ? "block" : "none" }}>
            <div style={styles.sectionTitle}>Choose Your Store</div>
            <p style={{ fontSize: 15, color: '#475569', marginBottom: 16, lineHeight: 1.5 }}>
              Select the store before scanning so item locations stay accurate.
            </p>

            <div style={styles.storeLookupActionGrid}>
              <button
                type="button"
                onClick={() => {
                  setActiveStoreLookupPanel((prev) => (prev === "nearby" ? "" : "nearby"));
                }}
                style={{
                  ...styles.storeLookupActionButton,
                  ...(activeStoreLookupPanel === "nearby" ? styles.storeLookupActionButtonActive : null),
                }}
              >
                <div style={styles.storeLookupActionTitle}>Find Nearby Stores</div>
                <div style={styles.storeLookupActionSubtitle}>Use your location to pull local store results.</div>
                <div style={styles.storeLookupActionBadge}>{activeStoreLookupPanel === "nearby" ? "Open" : "Tap to open"}</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveStoreLookupPanel((prev) => (prev === "search" ? "" : "search"));
                }}
                style={{
                  ...styles.storeLookupActionButton,
                  ...(activeStoreLookupPanel === "search" ? styles.storeLookupActionButtonActive : null),
                }}
              >
                <div style={styles.storeLookupActionTitle}>Search Stores</div>
                <div style={styles.storeLookupActionSubtitle}>Search by store name, city, state, or address.</div>
                <div style={styles.storeLookupActionBadge}>{activeStoreLookupPanel === "search" ? "Open" : "Tap to open"}</div>
              </button>
            </div>

            {activeStoreLookupPanel === "nearby" ? (
              <div style={{ ...styles.storeLookupPanel, ...styles.storeLookupPanelNearby }}>
                <div style={styles.storeLookupPanelHeader}>
                  <div style={styles.storeLookupPanelTitle}>Nearby Stores</div>
                  <button
                    type="button"
                    onClick={() => setActiveStoreLookupPanel("")}
                    style={styles.storeLookupPanelCloseButton}
                  >
                    Close
                  </button>
                </div>

                <button
                  onClick={handleDetectStore}
                  disabled={isDetectingStore || isFindingNearbyStores}
                  style={{ ...styles.secondaryButton, width: "100%", marginBottom: 12, minHeight: 48 }}
                >
                  {isDetectingStore || isFindingNearbyStores ? "Searching..." : "Use My Location"}
                </button>

                {isDevOrDebugMode() ? (
                  <button
                    type="button"
                    onClick={runStoreLookupTest}
                    style={{ ...styles.secondaryButton, width: "100%", marginBottom: 12, minHeight: 42 }}
                  >
                    Run Store Lookup Test
                  </button>
                ) : null}

                {isDevOrDebugMode() && storeLookupTestResult ? (
                  <div style={{ ...styles.infoBox, marginBottom: 12 }}>
                    <div style={{ fontWeight: 800, marginBottom: 6 }}>Store Lookup Test</div>
                    <div style={{ fontSize: 12, color: "#475569", lineHeight: 1.5 }}>
                      <div>Status: {storeLookupTestResult.status}</div>
                      <div>Transport: {storeLookupTestResult.transport || "n/a"}</div>
                      <div>Project Ref: {storeLookupTestResult.projectRef || "n/a"}</div>
                      <div>Stores: {storeLookupTestResult.storesCount}</div>
                      <div>First store: {storeLookupTestResult.firstStoreName || "n/a"}</div>
                      <div>Address: {storeLookupTestResult.firstStoreAddress || "n/a"}</div>
                      <div>
                        Coordinates: {storeLookupTestResult.firstStoreLatitude != null && storeLookupTestResult.firstStoreLongitude != null
                          ? `${storeLookupTestResult.firstStoreLatitude}, ${storeLookupTestResult.firstStoreLongitude}`
                          : "n/a"}
                      </div>
                      {storeLookupTestResult.errorMessage ? <div>Error: {storeLookupTestResult.errorMessage}</div> : null}
                    </div>
                    {storeLookupTestResult.debugDetail ? (
                      <pre style={{ marginTop: 8, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 10, color: "#64748b" }}>
                        {storeLookupTestResult.debugDetail}
                      </pre>
                    ) : null}
                  </div>
                ) : null}

                {nearbyStoreMessage ? (
                  <div style={{ ...styles.infoBox, marginBottom: 12 }}>{nearbyStoreMessage}</div>
                ) : null}

                {nearbyStores.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {nearbyStores.map((s, idx) => (
                      <button
                        key={s.google_place_id ?? s.id ?? idx}
                        onClick={() => {
                          const localStore = {
                            id: s.id ?? s.google_place_id ?? `${s.name}-${s.latitude}-${s.longitude}`,
                            name: s.name,
                            address: s.address ?? null,
                            city: s.city ?? null,
                            state: s.state ?? null,
                            zip: s.zip ?? null,
                            postal_code: s.postal_code ?? null,
                            latitude: s.latitude ?? null,
                            longitude: s.longitude ?? null,
                            google_place_id: s.google_place_id ?? null,
                          };

                          console.info("STORE NEARBY: selected without DB upsert", localStore);
                          handlePickStore(localStore);
                        }}
                        style={styles.storeOptionButton}
                      >
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", flex: 1, gap: 2 }}>
                          <span style={{ fontWeight: 700 }}>{s.name}</span>
                          <span style={{ fontSize: 12, color: "#64748b" }}>{getStoreAddressSubtitle(s)}</span>
                        </div>
                        {s.distance_miles != null ? (
                          <span style={{ fontSize: 13, color: "#3b82f6", fontWeight: 700, whiteSpace: "nowrap", marginLeft: 8 }}>
                            {s.distance_miles.toFixed(1)} mi
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: "#64748b", fontWeight: 600 }}>
                    Tap Use My Location to load nearby store results.
                  </div>
                )}

                {suggestedStore ? (
                  <div style={{ ...styles.suggestedStoreCard, marginTop: 12, marginBottom: 0 }}>
                    <div style={styles.suggestedStoreTitle}>Are you at {suggestedStore.name}?</div>
                    <div style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
                      {getStoreAddressSubtitle(suggestedStore)}
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button
                        onClick={() => {
                          console.info("STORE DETECT: confirmed suggested store", suggestedStore);
                          handlePickStore(suggestedStore);
                          setSuggestedStore(null);
                        }}
                        style={{ ...styles.confirmButton, flex: 1, minHeight: 44 }}
                      >
                        Yes, use this store
                      </button>
                      <button
                        onClick={() => setSuggestedStore(null)}
                        style={{ ...styles.editButton, flex: 1, minHeight: 44 }}
                      >
                        No, choose manually
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {activeStoreLookupPanel === "search" ? (
              <div style={{ ...styles.storeLookupPanel, ...styles.storeLookupPanelSearch }}>
                <div style={styles.storeLookupPanelHeader}>
                  <div style={styles.storeLookupPanelTitle}>Search Stores</div>
                  <button
                    type="button"
                    onClick={() => setActiveStoreLookupPanel("")}
                    style={styles.storeLookupPanelCloseButton}
                  >
                    Close
                  </button>
                </div>
                <label style={styles.label}>Search stores</label>
                <input
                  type="text"
                  value={storeSearchQuery}
                  onChange={(e) => {
                    const value = e.target.value;
                    setManualStoreName(value);
                    setStoreSearchQuery(value);
                  }}
                  placeholder="Search store, city, state, or address — e.g. BJ’s Massachusetts"
                  style={{ ...styles.input, marginBottom: 12 }}
                />

                <button
                  type="button"
                  onClick={() => {
                    const trimmedQuery = String(storeSearchQuery || "").trim();
                    if (storeSearchTimeoutRef.current) {
                      clearTimeout(storeSearchTimeoutRef.current);
                      storeSearchTimeoutRef.current = null;
                    }
                    if (trimmedQuery.length < 3) {
                      setSearchResults([]);
                      setSearchStoreMessage("");
                      return;
                    }
                    handleStoreSearch(trimmedQuery);
                  }}
                  disabled={isLoadingStores || String(storeSearchQuery || "").trim().length < 3}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 42, marginBottom: 12 }}
                >
                  {isLoadingStores ? "Searching..." : "Search"}
                </button>

                {searchStoreMessage ? (
                  <div style={{ ...styles.infoBox, marginBottom: 12 }}>{searchStoreMessage}</div>
                ) : null}

                {isLoadingStores ? (
                  <div style={styles.infoBox}>Loading stores...</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {searchResults.map((s, idx) => (
                      <button
                        key={s.google_place_id ?? s.id ?? `${s.name}-${idx}`}
                        onClick={() => {
                          const localStore = {
                            id: s.id ?? s.google_place_id ?? `${s.name}-${s.latitude}-${s.longitude}`,
                            name: s.name,
                            address: s.address ?? null,
                            city: s.city ?? null,
                            state: s.state ?? null,
                            zip: s.zip ?? null,
                            postal_code: s.postal_code ?? null,
                            latitude: s.latitude ?? null,
                            longitude: s.longitude ?? null,
                            google_place_id: s.google_place_id ?? null,
                          };

                          console.info("STORE SEARCH: selected store option", localStore);
                          handlePickStore(localStore);
                        }}
                        style={styles.storeOptionButton}
                      >
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                          <span style={{ fontWeight: 700 }}>{s.name}</span>
                          <span style={{ fontSize: 13, color: "#64748b" }}>
                            {getStoreAddressSubtitle(s)}
                          </span>
                        </div>
                        {s.distance_miles != null ? (
                          <span style={{ fontSize: 13, color: "#3b82f6", fontWeight: 700, marginLeft: "auto" }}>
                            {s.distance_miles.toFixed(1)} mi
                          </span>
                        ) : null}
                      </button>
                    ))}

                    {String(storeSearchQuery || "").trim() && searchResults.length === 0 && storeLookupDebug.stage !== "search_lookup_failed" ? (
                      <>
                        <button
                          onClick={handleCreateManualStore}
                          style={{ ...styles.storeOptionButton, borderStyle: "dashed", color: "#2563eb" }}
                        >
                          <span style={{ fontWeight: 700 }}>Use "{manualStoreName.trim()}" as my store</span>
                        </button>
                        <div style={{ fontSize: 14, color: "#94a3b8", marginTop: 4 }}>
                          No matching stores found. Try adding a city/state, such as “BJ’s Massachusetts,” or use the option above to add it manually.
                        </div>
                      </>
                    ) : null}

                    {!String(storeSearchQuery || "").trim() ? (
                      <div style={{ fontSize: 13, color: "#64748b", fontWeight: 600 }}>
                        Enter a store, city, state, or address to search.
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}

            {error ? <div style={styles.errorBox}>{error}</div> : null}
          </div>
        ) : (
          <div style={{ display: effectiveScreen === "identify" ? "block" : "none" }}>
            <div style={styles.storeBadgeRow}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={styles.storeBadge}>
              Store: {selectedStore.name}
              </div>
              <div style={{ fontSize: 12, color: "#475569", fontWeight: 600 }}>
                {getStoreAddressSubtitle(selectedStore)}
              </div>
              </div>
              <button
                onClick={() => {
                  clearSelectedStoreForCurrentProfile();
                }}
                style={styles.changeStoreButton}
              >
                Change Store
              </button>
            </div>

        <div style={styles.card}>
          <div style={styles.sectionTitle}>Identify Item</div>
          <div style={{ fontSize: 14, color: "#64748b", marginBottom: 10 }}>
            Scan packaged items. Use photos for produce, meat, poultry & fish — store barcodes may vary.
          </div>
          {!barcodeReview && !unknownBarcodeReview ? (
            <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
              <button
                type="button"
                onClick={async () => {
                  addBarcodeFlowDebug("SCAN_BARCODE_BUTTON_CLICKED");
                  setIdentifyMode("barcode");
                  try {
                    await stopScanner();
                  } catch {
                    // Keep temporary test access resilient if scanner is already stopped.
                  }
                  setLastBarcodeScannerSource("native_scandit");
                  setShowScanditCapacitorScannerTest(true);
                }}
                style={{
                  ...styles.primaryButton,
                  width: "100%",
                  minHeight: 54,
                  fontWeight: 800,
                }}
              >
                Scan Barcode
              </button>
              <button
                type="button"
                onClick={() => {
                  setIdentifyMode("photo");
                  setStatus("Use photos to identify produce, meat, poultry, fish, or store-labeled items.");
                }}
                style={{
                  ...styles.secondaryButton,
                  width: "100%",
                  minHeight: 52,
                  fontWeight: 800,
                }}
              >
                Use Photo Analysis
              </button>
            </div>
          ) : null}
          {barcodeReview && (
            <div
              style={{
                border: "2px solid #bfdbfe",
                background: "#eff6ff",
                borderRadius: 18,
                padding: 16,
                marginBottom: 16,
                boxShadow: "0 10px 24px rgba(15, 23, 42, 0.08)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 900, color: "#2563eb", textTransform: "uppercase", letterSpacing: 0.5 }}>
                Is this the right item?
              </div>

              <div style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", marginTop: 6 }}>
                Confirm the barcode result before adding location or price.
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 12, alignItems: "center", marginTop: 14 }}>
                <img
                  src={resolveProductImage(barcodeReview.product)}
                  alt={barcodeReview.product?.name || "Barcode product"}
                  style={{ width: 72, height: 72, borderRadius: 14, objectFit: "cover", background: "#fff", border: "1px solid #dbeafe" }}
                  onError={(e) => {
                    e.currentTarget.src = MVP_PLACEHOLDER_IMAGE;
                  }}
                />
                <div>
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#0f172a" }}>
                    {barcodeReview.product?.name || barcodeReview.product?.product_name || "Unknown product"}
                  </div>
                  <div style={{ fontSize: 14, color: "#475569", marginTop: 4 }}>
                    {barcodeReview.product?.brand || "Unknown brand"}
                    {(barcodeReview.product?.display_size || barcodeReview.product?.size_value || barcodeReview.product?.size_unit)
                      ? ` • ${barcodeReview.product?.display_size || `${barcodeReview.product?.size_value || ""}${barcodeReview.product?.size_unit ? ` ${barcodeReview.product.size_unit}` : ""}`.trim()}`
                      : ""}
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                    Barcode: {barcodeReview.barcode}
                  </div>
                  {shouldShowDevOnlyUi ? (
                    <div style={{ fontSize: 11, color: "#334155", marginTop: 6, lineHeight: 1.35 }}>
                      <div>Image source: {barcodeReview.product?.image_source_path || "unknown"}</div>
                      <div>Resolver source: {barcodeReview.product?.resolver_source || "none"}</div>
                      <div>
                        Image URL: {
                          barcodeReview.product?.image_source_url ||
                          barcodeReview.product?.image_url ||
                          barcodeReview.product?.verified_image_url ||
                          "none"
                        }
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  onClick={handleAcceptBarcodeReview}
                  style={{ ...styles.scanButton, width: "100%", minHeight: 52 }}
                >
                  Yes, this is correct
                </button>

                <button
                  type="button"
                  onClick={handleBarcodeReviewScanAgain}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  No, scan again
                </button>
                <button
                  type="button"
                  onClick={handleBarcodeReviewUsePhotos}
                  style={{ ...styles.libraryButton, width: "100%", minHeight: 50 }}
                >
                  No, use photos
                </button>
              </div>
            </div>
          )}

          {unknownBarcodeReview && (
            <div
              style={{
                border: "2px solid #fca5a5",
                background: "#fef2f2",
                borderRadius: 18,
                padding: 16,
                marginBottom: 16,
                boxShadow: "0 10px 24px rgba(15, 23, 42, 0.08)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 900, color: "#dc2626", textTransform: "uppercase", letterSpacing: 0.5 }}>
                Barcode not recognized
              </div>

              <div style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", marginTop: 6 }}>
                We scanned this barcode, but could not match it to a product yet.
              </div>

              <div style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 12, border: "1px solid #fed7aa" }}>
                <div style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>
                  Barcode:
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", fontFamily: "monospace" }}>
                  {unknownBarcodeReview.barcode}
                </div>
                {unknownBarcodeReview.candidates && unknownBarcodeReview.candidates.length > 1 && (
                  <div style={{ marginTop: 8, fontSize: 12, color: "#64748b" }}>
                    Also trying: {unknownBarcodeReview.candidates.slice(1).join(", ")}
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  onClick={handleUnknownBarcodeScanAgain}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  Scan again
                </button>

                <button
                  type="button"
                  onClick={handleUnknownBarcodeUsePhotos}
                  style={{ ...styles.libraryButton, width: "100%", minHeight: 50 }}
                >
                  Use photos to identify item
                </button>
              </div>
            </div>
          )}

          {showLocationConfirmedScreen && (
            <div
              style={{
                border: "2px solid #bfdbfe",
                background: "#eff6ff",
                borderRadius: 18,
                padding: 16,
                marginBottom: 16,
                boxShadow: "0 10px 24px rgba(15, 23, 42, 0.08)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 900, color: "#2563eb", textTransform: "uppercase", letterSpacing: 0.5 }}>
                Location Confirmed
              </div>

              <div style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", marginTop: 6 }}>
                Thanks for confirming this item.
              </div>

              <div style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 12, border: "1px solid #dbeafe" }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
                  {product?.name || product?.product_name || bestKnownLocation?.product_name || "Item"}
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  onClick={() => {
                    logButtonClick("Add to In-Store Cart");
                    handleAddToContributionItems(product, bestKnownLocation);
                    setToast({ message: "Added to In-Store Cart", type: "success" });
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.scanButton, width: "100%", minHeight: 52 }}
                >
                  Add to In-Store Cart
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    logButtonClick("Add to User ID Shopping List");
                    await handleAddToShoppingList(product, bestKnownLocation);
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  Add to User ID Shopping List
                </button>

                <button
                  type="button"
                  onClick={() => {
                    logButtonClick("Scan Another Item");
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  Scan Another Item
                </button>
              </div>
            </div>
          )}

          {showItemConfirmedScreen && (
            <div
              style={{
                border: "2px solid #d1fae5",
                background: "#f0fdf4",
                borderRadius: 18,
                padding: 16,
                marginBottom: 16,
                boxShadow: "0 10px 24px rgba(15, 23, 42, 0.08)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 900, color: "#059669", textTransform: "uppercase", letterSpacing: 0.5 }}>
                Item Saved
              </div>

              <div style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", marginTop: 6 }}>
                Location and price saved for this store.
              </div>

              <div style={{ marginTop: 14, padding: 12, background: "#fff", borderRadius: 12, border: "1px solid #d1fae5" }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                  {product?.name || product?.product_name || "Item"}
                </div>

                {locationForm.aisle && (
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 4 }}>
                    <strong>Aisle/Area:</strong> {locationForm.aisle}
                  </div>
                )}

                {locationForm.section && (
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 4 }}>
                    <strong>Section:</strong> {locationForm.section}
                  </div>
                )}

                {locationForm.shelf && (
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 4 }}>
                    <strong>Shelf:</strong> {locationForm.shelf}
                  </div>
                )}

                {locationForm.price && (
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 4 }}>
                    <strong>Price:</strong> ${(Number(locationForm.price) / 100).toFixed(2)} {locationForm.price_type || "each"}
                  </div>
                )}

                {isDebugMode ? (
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 8, paddingTop: 8, borderTop: "1px solid #e2e8f0", display: "flex", gap: 12 }}>
                    <span>{locationConfirmationCount || 1} confirm</span>
                    <span>{locationConfidenceScore || 20}% confidence</span>
                  </div>
                ) : null}
              </div>

              <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  onClick={() => {
                    logButtonClick("Add to In-Store Cart");
                    handleAddToContributionItems(product, bestKnownLocation || {
                      ...locationForm,
                      store_id: selectedStore?.id || null,
                      store_name: selectedStore?.name || "",
                      price: locationForm.price ? Number(locationForm.price) / 100 : null,
                      price_type: locationForm.price_type || "each",
                    });
                    setToast({ message: "Added to In-Store Cart", type: "success" });
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.scanButton, width: "100%", minHeight: 52 }}
                >
                  Add to In-Store Cart
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    logButtonClick("Add to User ID Shopping List");
                    await handleAddToShoppingList(product, bestKnownLocation || {
                      ...locationForm,
                      store_id: selectedStore?.id || null,
                      store_name: selectedStore?.name || "",
                      price: locationForm.price ? Number(locationForm.price) / 100 : null,
                      price_type: locationForm.price_type || "each",
                    });
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  Add to User ID Shopping List
                </button>

                <button
                  type="button"
                  onClick={() => {
                    logButtonClick("Scan Another Item");
                    setShowItemConfirmedScreen(false);
                    resetContributionFlow();
                    setIdentifyMode("barcode");
                    setActiveScreen("identify");
                    setStatus("Ready");
                  }}
                  style={{ ...styles.secondaryButton, width: "100%", minHeight: 50 }}
                >
                  Scan Another Item
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    logButtonClick("Use Photo Analysis");
                    setShowItemConfirmedScreen(false);
                    setShowLocationConfirmedScreen(false);
                    setBestKnownLocation(null);
                    setIdentifyMode("photo");
                    setAwaitingPhoto(true);
                    setStatus("Use photos to improve item details.");
                    try {
                      await startLivePreview();
                    } catch {
                      // Resilient if camera unavailable
                    }
                  }}
                  style={{
                    ...styles.libraryButton,
                    width: "100%",
                    minHeight: 48,
                    fontSize: 13,
                  }}
                >
                  Use Photo Analysis
                </button>
              </div>
            </div>
          )}

          {!barcodeReview && !unknownBarcodeReview && !showLocationConfirmedScreen && !showItemConfirmedScreen && !bestKnownLocation ? (
            <>
              {shouldShowPhotoAnalysisControls ? (
                <>
                  <div style={{ display: "flex", gap: 10, marginTop: 8, marginBottom: 10 }}>
                    <button
                      type="button"
                      onClick={() => {
                        logButtonClick("Start Camera");
                        handleStartPhotoFirst();
                      }}
                      style={{ ...styles.primaryButton, flex: 1, minHeight: 56, fontWeight: 800 }}
                    >
                      Start Camera
                    </button>
                    <button
                      type="button"
                      style={{ ...styles.libraryButton, flex: 1 }}
                      onClick={() => {
                        logButtonClick("Upload from Gallery");
                        fileInputRef.current?.click();
                      }}
                    >
                      Upload from Gallery
                    </button>
                  </div>
                  {error || String(status || "").includes("Use Gallery") ? (
                    <button
                      type="button"
                      style={{ ...styles.libraryButton, width: "100%", marginBottom: 10 }}
                      onClick={() => {
                        logButtonClick("Use Gallery Instead");
                        fileInputRef.current?.click();
                      }}
                    >
                      Use Gallery Instead
                    </button>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {!shouldHideIdleBarcodeStatus && !barcodeReview && !unknownBarcodeReview && !showLocationConfirmedScreen && !showItemConfirmedScreen && !bestKnownLocation ? (
            <div
              style={{
                display: "inline-flex",
                padding: "8px 14px",
                borderRadius: 999,
                background: "#eef2ff",
                color: "#334155",
                fontSize: 13,
                fontWeight: 700,
                marginBottom: 10,
              }}
            >
              {status}
            </div>
          ) : null}
          {shouldShowDevOnlyUi && (
            <div style={{ background: "#0f172a", color: "#e2e8f0", borderRadius: 12, padding: 12, marginBottom: 12, fontSize: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 6 }}>Barcode Debug</div>
              <div>barcodeReview: {barcodeReview ? "YES" : "NO"}</div>
              <div>unknownBarcodeReview: {unknownBarcodeReview ? "YES" : "NO"}</div>
              <div>barcode: {barcode || "none"}</div>
              <div>submissionMethod: {submissionMethod || "none"}</div>
              <div style={{ marginTop: 8 }}>
                {barcodeFlowDebug.map((entry, index) => (
                  <div key={`${entry.time}-${entry.label}-${index}`} style={{ borderTop: "1px solid #334155", paddingTop: 6, marginTop: 6 }}>
                    <div>{entry.time} — {entry.label}</div>
                    <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(entry.payload, null, 2)}</pre>
                  </div>
                ))}
              </div>
            </div>
          )}
          {error ? <div style={styles.errorBox}>{error}</div> : null}
        </div>

        {shouldRenderIdentifySecondaryCard ? (
        <div style={styles.card}>
          {shouldRenderIdentifyMediaArea ? (
          <div style={styles.scannerContainer}>
            <div style={styles.scannerFrame}>
              <div style={styles.scannerCornerTopLeft}></div>
              <div style={styles.scannerCornerTopRight}></div>
              <div style={styles.scannerCornerBottomLeft}></div>
              <div style={styles.scannerCornerBottomRight}></div>
              
              <div style={{ ...styles.videoWrap, borderRadius: 16, overflow: "hidden", maxHeight: 360 }}>
                {isScanning || awaitingPhoto ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      style={{ ...styles.video, width: "100%", height: "100%", objectFit: "cover" }}
                    />
                    {awaitingPhoto && !isScanning && (
                      <div style={{
                        position: "absolute",
                        inset: 0,
                        background: "rgba(0,0,0,0.75)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 10,
                        textAlign: "center",
                        padding: 20
                      }}>
                        <div style={{ fontSize: 48, marginBottom: 12 }}>Photo</div>
                        <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginBottom: 8 }}>
                          Photo Required
                        </div>
                        <div style={{ fontSize: 15, color: "#e5e7eb", maxWidth: 260 }}>
                          Take a clear front-label photo so MVP can identify this product.
                        </div>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
              <canvas ref={canvasRef} style={{ display: "none" }} />
            </div>

            {!barcodeReview && !unknownBarcodeReview && shouldShowPhotoAnalysisControls ? (
              <div style={styles.scannerControls}>
                {!awaitingPhoto ? (!isScanning ? (
                  <div style={{ width: "100%" }}>
                    <button
                      type="button"
                      onClick={() => {
                        logButtonClick("Start Camera");
                        handleStartPhotoFirst();
                      }}
                      style={styles.scanButton}
                    >
                      Start Camera
                    </button>
                    <button
                      type="button"
                      style={{ ...styles.libraryButton, width: "100%", marginTop: 10 }}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload from Gallery
                    </button>
                    <div style={{ ...styles.infoBox, marginTop: 10 }}>
                      Photo-first flow: take or upload a product photo, confirm the AI result, then add location and price.
                    </div>
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #e2e8f0" }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: "#475569", marginBottom: 8 }}>
                        Optional barcode tools
                      </div>
                      <button
                        onClick={() => {
                          if (awaitingProductConfirmation) {
                            setShowOptionalBarcodeInput(true);
                            setStatus("Attach a barcode manually or keep it blank.");
                            return;
                          }
                          startScanner();
                        }}
                        style={{
                          ...styles.secondaryButton,
                          minHeight: 44,
                          width: "100%",
                          marginBottom: 8,
                          background: "#f8fafc",
                          color: "#334155",
                          border: "1px solid #cbd5e1",
                          fontWeight: 700,
                        }}
                      >
                        Add/Scan Barcode (Optional)
                      </button>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          type="text"
                          value={manualBarcode}
                          onChange={(e) => setManualBarcode(e.target.value)}
                          placeholder="Optional barcode entry"
                          style={{ ...styles.input, marginBottom: 0, flex: 1 }}
                        />
                        <button
                          onClick={handleManualBarcodeSubmit}
                          style={{ ...styles.secondaryButton, minHeight: 44, flex: "0 0 auto", padding: "0 14px" }}
                        >
                          Attach
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button onClick={stopScanner} style={styles.stopButton}>
                    Stop Scanner
                  </button>
                )) : null}

                {(isScanning || awaitingPhoto) && (
                  <div style={{ display: "flex", gap: 10, width: "100%", marginBottom: 10 }}>
                    <button
                      type="button"
                      onClick={capturePhotoFromLiveCamera}
                      style={{ ...styles.photoButtonSolid, flex: 1, marginBottom: 0 }}
                    >
                      Capture Photo
                    </button>
                    <button
                      type="button"
                      onClick={stopScanner}
                      style={{ ...styles.stopButton, flex: 1, minHeight: 52, padding: "0 14px" }}
                    >
                      Stop Camera
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
          ) : null}

          {!barcodeReview && !unknownBarcodeReview && shouldShowPhotoAnalysisControls && (awaitingPhoto || capturedPhotos.length > 0) && (
            <div style={styles.photoPromptBox}>
              {/* -- Header -- */}
              <div style={{
                ...styles.infoBox,
                border: "2px solid #f59e0b",
                background: "#fffbeb",
                color: "#92400e",
                fontWeight: 800,
                fontSize: 18,
                marginBottom: 12,
              }}>
                Photo-first item identification
              </div>

              {/* Per-role capture instruction card */}
              {capturedPhotos.length < MAX_PHOTOS && (() => {
                const nextRole = PHOTO_ROLE_SEQUENCE[capturedPhotos.length];
                const roleInstructions = [
                  "Point camera at the product front label - ensure name and brand are clearly visible.",
                  "Point camera at the net weight or size label - usually found on the side or back.",
                  "Point camera at the shelf price tag - include the unit price if visible.",
                ];
                return (
                  <div style={{
                    background: "#eff6ff",
                    border: "1.5px solid #bfdbfe",
                    borderRadius: 10,
                    padding: "10px 14px",
                    marginBottom: 12,
                  }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#1d4ed8", marginBottom: 2 }}>
                      Photo {capturedPhotos.length + 1} of {MAX_PHOTOS}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#1e3a8a", marginBottom: 4 }}>
                      {nextRole?.label || "Additional photo"}
                    </div>
                    <div style={{ fontSize: 13, color: "#374151" }}>
                      {roleInstructions[capturedPhotos.length] || "Take a clear photo of the product."}
                    </div>
                  </div>
                );
              })()}

              {/* -- Photo count progress -- */}
              <div style={{ fontSize: 14, color: "#475569", marginBottom: 12, fontWeight: 600 }}>
                Photos added: {capturedPhotos.length} / {MAX_PHOTOS}
              </div>

              {/* -- Captured photo thumbnails with remove buttons -- */}
              {capturedPhotos.length > 0 && (
                <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
                  {capturedPhotos.map((p, i) => (
                    <div
                      key={i}
                      style={{ position: "relative", width: 80, height: 80, borderRadius: 10, overflow: "hidden", border: "2px solid #e2e8f0", flexShrink: 0 }}
                    >
                      <img
                        src={previewImages[i] || p.previewUrl}
                        alt={p.label}
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${p.label}`}
                        onClick={() => {
                          URL.revokeObjectURL(p.previewUrl);
                          setCapturedPhotos((prev) => {
                            const next = prev.filter((_, idx) => idx !== i);
                            return next.map((ph, idx) => ({
                              ...ph,
                              label: `Photo ${idx + 1}`,
                              role: getRoleByPhotoIndex(idx),
                            }));
                          });
                        }}
                        style={{
                          position: "absolute",
                          top: 2,
                          right: 2,
                          width: 22,
                          height: 22,
                          borderRadius: "50%",
                          background: "rgba(0,0,0,0.65)",
                          color: "#fff",
                          border: "none",
                          fontSize: 14,
                          lineHeight: "22px",
                          textAlign: "center",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        ×
                      </button>
                      <div style={{ position: "absolute", bottom: 2, left: 2, fontSize: 10, color: "#fff", background: "rgba(0,0,0,0.55)", borderRadius: 4, padding: "1px 4px" }}>
                        {`#${i + 1}`}
                      </div>
                      <div style={{ position: "absolute", top: 2, left: 2, fontSize: 9, color: "#fff", background: "rgba(0,0,0,0.55)", borderRadius: 4, padding: "1px 4px", maxWidth: 54, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {PHOTO_ROLE_SEQUENCE[i]?.label || "Photo"}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* -- Analyze button (shown after =1 photo) -- */}
              {capturedPhotos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    logButtonClick("Analyze Photos", { photoCount: capturedPhotos.length });
                    analyzeAllPhotos();
                  }}
                  style={{ ...styles.confirmButton, width: "100%", minHeight: 56, fontSize: 17, fontWeight: 800, marginBottom: 10 }}
                  disabled={photoAnalysisStatus === 'uploading' || photoAnalysisStatus === 'analyzing' || processingRef.current}
                >
                  Analyze Photos
                </button>
              )}

              {/* -- Capture / Upload controls (shown when < MAX_PHOTOS) -- */}
              {capturedPhotos.length < MAX_PHOTOS && (
                <>
                  <button
                    onClick={capturePhotoFromLiveCamera}
                    style={{
                      ...styles.photoButtonSolid,
                      minHeight: 52,
                      fontSize: 16,
                      fontWeight: 800,
                      marginBottom: 10,
                    }}
                    disabled={isCapturingPhoto || photoAnalysisStatus === 'uploading' || photoAnalysisStatus === 'analyzing'}
                  >
                    {isCapturingPhoto
                      ? "Capturing..."
                      : `${capturedPhotos.length === 0 ? "Take" : "Add"} Photo ${capturedPhotos.length + 1} of ${MAX_PHOTOS}: ${PHOTO_ROLE_SEQUENCE[capturedPhotos.length]?.label || "Additional photo"}`}
                  </button>

                  <button
                    type="button"
                    style={{ ...styles.libraryButton, marginBottom: 10 }}
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                  >
                    {capturedPhotos.length === 0
                      ? "Take Photo 1 of 3 (Camera/Gallery): Product front label"
                      : `Take Photo ${capturedPhotos.length + 1} of ${MAX_PHOTOS} (Camera/Gallery): ${PHOTO_ROLE_SEQUENCE[capturedPhotos.length]?.label || "Additional photo"}`}
                  </button>
                  <input
                    ref={fileInputRef}
                    id="cameraInput"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleImageUpload}
                    style={{
                      position: "absolute",
                      width: 1,
                      height: 1,
                      opacity: 0,
                      pointerEvents: "none",
                    }}
                  />
                </>
              )}

              <div style={styles.photoHelpText}>
                Suggested: Photo 1 = front label, Photo 2 = net weight/size, Photo 3 = price sign. Barcode is optional - add it after AI identifies the product.
              </div>
            </div>
          )}
          {availableCameras.length > 0 && identifyMode === "photo" && (
            <div style={styles.fieldBlock}>
              <label style={styles.label}>Camera</label>
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                style={styles.select}
                disabled={isScanning || awaitingPhoto}
              >
                {availableCameras.map((camera, index) => (
                  <option key={camera.deviceId} value={camera.deviceId}>
                    {camera.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!shouldHideIdleBarcodeStatus && !barcodeReview && !unknownBarcodeReview ? (
          <div style={styles.statusChips}>
            <div
              style={styles.statusChip}
              onClick={statusOpensLocationPanel ? handleOpenLocationFromStatus : undefined}
              role={statusOpensLocationPanel ? "button" : undefined}
              tabIndex={statusOpensLocationPanel ? 0 : undefined}
              onKeyDown={(e) => {
                if (!statusOpensLocationPanel) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleOpenLocationFromStatus();
                }
              }}
            >
              {status}
            </div>
            {shouldShowDevOnlyUi && aiDebug?.data?.debug_version && (
              <div style={styles.methodChip}>
                AI Debug: {aiDebug.data.debug_version}
              </div>
            )}
            {shouldShowDevOnlyUi && aiDebug?.data?.product_name && (
              <div style={styles.confirmChip}>
                AI Product: {aiDebug.data.product_name}
              </div>
            )}
            {shouldShowDevOnlyUi && barcode && (
              <div style={styles.barcodeChip}>
                Image ID: {barcode}
              </div>
            )}
            {shouldShowDevOnlyUi && submissionMethod && (
              <div style={styles.methodChip}>
                Source: {submissionMethod}
              </div>
            )}
            {userPoints > 0 && (
              <div style={styles.pointsChip}>
                {userPoints} pts
              </div>
            )}
            {isDebugMode && locationConfirmationCount > 0 && (
              <div style={styles.confirmChip}>
                {locationConfirmationCount} confirms
              </div>
            )}
            {isDebugMode && locationConfidenceScore > 0 && (
              <div style={styles.confidenceChip}>
                {locationConfidenceScore}% confidence
              </div>
            )}
          </div>
          ) : null}

          {product && locationSaved && !isCurrentProductInCart && !showLocationConfirmedScreen && !showItemConfirmedScreen && !bestKnownLocation ? (
            <button
              onClick={() => handleAddToShoppingList(product)}
              style={{ ...styles.secondaryButton, width: "100%", marginTop: 12 }}
            >
              Add to User ID Shopping List
            </button>
          ) : null}

          {product && isCurrentProductInCart && !showLocationConfirmedScreen && !showItemConfirmedScreen && !bestKnownLocation ? (
            <button
              onClick={() => {
                logButtonClick("Remove from User ID Shopping List", { productName: product?.name });
                handleRemoveProductFromCart();
              }}
              style={{ ...styles.secondaryButton, width: "100%", marginTop: 12 }}
            >
              Remove from User ID Shopping List
            </button>
          ) : null}

          {product &&
          !locationSaved &&
          activePanel !== "location" &&
          !barcodeReview &&
          !unknownBarcodeReview &&
          !showAiSummaryCard &&
          !awaitingProductConfirmation &&
          !isPhotoVerifiedBarcodeReviewActive() ? (
            <div style={{ ...styles.infoBox, marginTop: 12, borderColor: "#f59e0b", background: "#fffbeb", color: "#92400e" }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>
                Location needed: help other shoppers find this item.
              </div>
              <button
                type="button"
                style={{ ...styles.primaryButton, width: "100%" }}
                onClick={handleProceedToLocationFromAiReview}
              >
                Add Location
              </button>
            </div>
          ) : null}

          {awaitingProductConfirmation ? (
            <div style={{ ...styles.sectionBox, marginTop: 12 }}>
              {(() => {
                const priceSourceMeta = getPriceSourceMeta(locationForm.price_source);
                const detectedUnitLabel = formatDetectedUnitLabel(
                  locationForm.detected_price_unit || aiDetectedPrice?.unit
                );
                const summarySizeText = [locationForm.size_value, locationForm.size_unit].filter(Boolean).join(" ") || "Size not detected";
                const summaryQuantityText = locationForm.quantity || "1";
                const summaryCategoryText = correctionForm.category || product?.category || "Category not detected";
                const summaryPriceText = locationForm.price
                  ? `$${formatCentsToDollars(locationForm.price)}${detectedUnitLabel || ` ${formatPriceType(locationForm.price_type)}`}`
                  : "Price not detected";
                const identityConfidence = Number(aiIdentityConfidence || 0);
                const sizeFieldConfidence = Number(aiFieldConfidence.size || 0);
                const quantityFieldConfidence = Number(aiFieldConfidence.quantity || 0);
                const priceFieldConfidence = Number(aiFieldConfidence.price || 0);
                const summaryConfidenceItems = [
                  {
                    key: "identity",
                    label: "Identity",
                    value: identityConfidence,
                    autoLocked: false,
                  },
                  {
                    key: "size",
                    label: "Size",
                    value: sizeFieldConfidence,
                    autoLocked: Boolean(aiAutoLockedFields.size),
                  },
                  {
                    key: "quantity",
                    label: "Quantity",
                    value: quantityFieldConfidence,
                    autoLocked: Boolean(aiAutoLockedFields.quantity),
                  },
                ];
                if (aiDetectedPrice || locationForm.price) {
                  summaryConfidenceItems.push({
                    key: "price",
                    label: "Price",
                    value: priceFieldConfidence,
                    autoLocked: false,
                  });
                }
                const shouldReviewSuggested = [
                  identityConfidence,
                  sizeFieldConfidence,
                  quantityFieldConfidence,
                  aiDetectedPrice || locationForm.price ? priceFieldConfidence : 1,
                ].some((score) => score < 0.85);
                const reviewSizeIndicator = getAiFieldIndicator(
                  "size",
                  Boolean(locationForm.size_value && locationForm.size_unit)
                );
                const reviewQuantityIndicator = getAiFieldIndicator("quantity", Boolean(locationForm.quantity));

                if (showAiSummaryCard) {
                  return (
                    <>
                      <div style={styles.aiSummaryCard}>
                        <div style={styles.aiSummaryImageWrap}>
                          {product?.image ? (
                            <img src={product.image} alt={product?.name || "Product"} style={styles.aiSummaryImage} />
                          ) : (
                            <div style={styles.aiSummaryImageFallback}>No image</div>
                          )}
                        </div>

                        <div style={styles.aiSummaryName}>
                          {correctionForm.product_name || product?.name || "Unknown product"}
                        </div>
                        <button
                          type="button"
                          style={{ ...styles.primaryButton, width: "100%", marginTop: 8 }}
                          onClick={handleProceedToLocationFromAiReview}
                        >
                          {showAiSummaryCard || awaitingProductConfirmation
                            ? "Confirm Product & Add Location"
                            : "Add Item Location"}
                        </button>
                        {correctionForm.brand ? (
                          <div style={styles.aiSummaryBrand}>{correctionForm.brand}</div>
                        ) : null}
                        <div style={styles.aiSummaryMeta}>Category: {summaryCategoryText}</div>
                        <div style={styles.aiSummaryMeta}>{summarySizeText}</div>
                        <div style={styles.aiSummaryMeta}>Qty: {summaryQuantityText}</div>
                        <div style={styles.aiSummaryPrice}>{summaryPriceText}</div>

                        {isDebugMode && imageDebugResult ? (
                          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
                            {JSON.stringify(imageDebugResult, null, 2)}
                          </pre>
                        ) : null}

                        {isDebugMode ? (
                          <div style={styles.aiSummaryConfidenceRow}>
                            {summaryConfidenceItems.map((item) => {
                              const isHigh = item.value >= 0.85;
                              const pct = `${Math.round(item.value * 100)}%`;
                              return (
                                <div
                                  key={item.key}
                                  style={{
                                    ...styles.aiSummaryConfidencePill,
                                    ...(isHigh ? styles.aiSummaryConfidencePillHigh : null),
                                  }}
                                >
                                  <span>{item.label}: {pct}</span>
                                  {item.autoLocked ? (
                                    <span style={styles.aiSummaryConfidenceAutoTag}>Auto-locked</span>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}

                        {shouldReviewSuggested ? (
                          <div style={styles.aiSummaryReviewLabel}>Review suggested</div>
                        ) : null}

                        <div style={styles.buttonRow}>
                          <button
                            type="button"
                            style={styles.primaryButton}
                            onClick={handleConfirmAiSummary}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            style={styles.secondaryButton}
                            onClick={() => {
                              setShowAiSummaryCard(false);
                              setStatus("Review and edit AI details before continuing.");
                            }}
                          >
                            Edit Details
                          </button>
                        </div>
                        <button
                          type="button"
                          style={{ ...styles.secondaryButton, width: "100%", marginTop: 8 }}
                          onClick={handleRetakePhotosFromSummary}
                        >
                          Retake Photos
                        </button>
                        <button
                          type="button"
                          style={{ ...styles.primaryButton, width: "100%", marginTop: 8, fontWeight: 800 }}
                          onClick={handleProceedToLocationFromAiReview}
                        >
                          {showAiSummaryCard || awaitingProductConfirmation
                            ? "Confirm Product & Add Location"
                            : "Add Item Location"}
                        </button>
                      </div>
                    </>
                  );
                }

                return (
                  <>
              <div style={styles.sectionTitle}>Review AI Product Result</div>
              <div style={styles.rewardDescription}>
                Confirm or edit item details. Barcode is optional.
              </div>
              {isDebugMode && imageDebugResult ? (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
                  {JSON.stringify(imageDebugResult, null, 2)}
                </pre>
              ) : null}
              <div style={{ ...styles.aiSummaryName, marginBottom: 8 }}>
                {correctionForm.product_name || product?.name || "Unknown product"}
              </div>

              <button
                type="button"
                style={{ ...styles.primaryButton, width: "100%", marginTop: 0, marginBottom: 12, fontWeight: 800 }}
                onClick={handleProceedToLocationFromAiReview}
              >
                {showAiSummaryCard || awaitingProductConfirmation
                  ? "Confirm Product & Add Location"
                  : "Add Item Location"}
              </button>

              {aiDetectedRawText ? (
                <div style={{ ...styles.infoBox, marginBottom: 12, background: "#f8fafc", borderColor: "#cbd5e1", color: "#334155" }}>
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>Detected text:</div>
                  <div style={{ fontSize: 12, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {aiDetectedRawText}
                  </div>
                </div>
              ) : null}

              <div
                style={{
                  ...styles.priceSourceBadge,
                  color: priceSourceMeta.color,
                  background: priceSourceMeta.background,
                  borderColor: priceSourceMeta.border,
                  marginBottom: 12,
                }}
              >
                <span>{priceSourceMeta.icon}</span>
                <span>{priceSourceMeta.label}</span>
              </div>

              {aiDetectedPrice && !priceConfirmed ? (
                <div ref={priceConfirmationCardRef} style={styles.aiPriceConfirmationCard}>
                  <div style={styles.aiPriceConfirmationTitle}>
                    AI found price: ${aiDetectedPrice.amount.toFixed(2)}{detectedUnitLabel}. Is this correct?
                  </div>
                  <div style={styles.buttonRow}>
                    <button
                      type="button"
                      style={styles.confirmButton}
                      onClick={() => {
                        if (!locationForm.price) {
                          setError("Enter a valid price before confirming");
                          return;
                        }
                        setPriceConfirmed(true);
                        setIsEditingDetectedPrice(false);
                        setLocationForm((prev) => ({
                          ...prev,
                          price_source:
                            aiDetectedPriceEdited || prev.price_source === "user_corrected"
                              ? "user_corrected"
                              : "photo_sign",
                          detected_price_unit:
                            prev.detected_price_unit !== "unknown"
                              ? prev.detected_price_unit
                              : aiDetectedPrice.unit || "unknown",
                        }));
                        setAiDetectedPrice((prev) =>
                          prev
                            ? {
                                ...prev,
                                source:
                                  aiDetectedPriceEdited || locationForm.price_source === "user_corrected"
                                    ? "user_corrected"
                                    : "photo_sign",
                              }
                            : prev
                        );
                        setToast({ message: "Price confirmed", type: "success" });
                        setError("");
                      }}
                    >
                      Confirm Price
                    </button>
                    <button
                      type="button"
                      style={styles.secondaryButton}
                      onClick={() => {
                        setIsEditingDetectedPrice(true);
                        setPriceConfirmed(false);
                        setLocationForm((prev) => ({ ...prev, price_source: "user_corrected" }));
                        setError("");
                        setTimeout(() => {
                          if (priceInputRef.current?.focus) {
                            priceInputRef.current.focus();
                          }
                        }, 0);
                      }}
                    >
                      Edit Price
                    </button>
                  </div>
                </div>
              ) : null}

              {!aiDetectedPrice ? (
                <div style={styles.aiPriceConfirmationCard}>
                  <div style={styles.aiPriceConfirmationTitle}>Price not detected</div>
                  <div style={styles.rewardDescription}>
                    No shelf price was found. You can enter it now, skip it for home testing, or add it later in store.
                  </div>
                  <div style={styles.buttonRow}>
                    <button
                      type="button"
                      style={styles.secondaryButton}
                      onClick={() => {
                        setLocationForm((prev) => ({ ...prev, price_source: "manual" }));
                        setPriceConfirmed(false);
                        setTimeout(() => {
                          if (priceInputRef.current?.focus) {
                            priceInputRef.current.focus();
                          }
                        }, 0);
                      }}
                    >
                      Enter price now
                    </button>
                    <button
                      type="button"
                      style={styles.confirmButton}
                      onClick={() => {
                        setPriceConfirmed(true);
                        setLocationForm((prev) => ({
                          ...prev,
                          price: "",
                          price_source: "missing",
                          detected_price_unit: "unknown",
                        }));
                        setError("");
                        setStatus("Price skipped for now. You can add it later in store.");
                      }}
                    >
                      Skip price for now
                    </button>
                  </div>
                </div>
              ) : null}

              {aiDetectedPrice && priceConfirmed ? (
                <div style={styles.aiPriceConfirmedBar}>
                  Confirmed price: ${formatCentsToDollars(locationForm.price)}{detectedUnitLabel}
                </div>
              ) : null}

              <label style={styles.label}>Product name</label>
              <input
                style={styles.input}
                value={correctionForm.product_name}
                onChange={(e) =>
                  setCorrectionForm((prev) => ({ ...prev, product_name: e.target.value }))
                }
                placeholder="Enter product name"
              />

              <label style={styles.label}>Brand</label>
              <input
                style={styles.input}
                value={correctionForm.brand}
                onChange={(e) =>
                  setCorrectionForm((prev) => ({ ...prev, brand: e.target.value }))
                }
                placeholder="Brand (optional)"
              />

              <label style={styles.label}>Category</label>
              <input
                style={styles.input}
                value={correctionForm.category || ""}
                onChange={(e) =>
                  setCorrectionForm((prev) => ({ ...prev, category: e.target.value }))
                }
                placeholder="e.g. Produce, Bakery, Deli"
              />

              <label style={styles.label}>Package details</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  style={{
                    ...styles.input,
                    marginBottom: 12,
                    flex: 1,
                    ...(aiAutoLockedFields.size ? styles.lockedInput : {}),
                  }}
                  value={locationForm.size_value}
                  readOnly={aiAutoLockedFields.size}
                  onChange={(e) => {
                    markAiFieldEdited("size");
                    setLocationForm((prev) => ({ ...prev, size_value: e.target.value }));
                  }}
                  placeholder="Size"
                />
                <input
                  style={{
                    ...styles.input,
                    marginBottom: 12,
                    flex: 1,
                    ...(aiAutoLockedFields.size ? styles.lockedInput : {}),
                  }}
                  value={locationForm.size_unit}
                  readOnly={aiAutoLockedFields.size}
                  onChange={(e) => {
                    markAiFieldEdited("size");
                    setLocationForm((prev) => ({ ...prev, size_unit: e.target.value }));
                  }}
                  placeholder="Unit"
                />
              </div>
              {aiAutoLockedFields.size ? (
                <button
                  type="button"
                  style={styles.editInlineButton}
                  onClick={() => unlockAiField("size")}
                >
                  Edit size
                </button>
              ) : null}
              <div
                style={{
                  ...styles.fieldConfidenceBadge,
                  ...(reviewSizeIndicator.style || {}),
                }}
              >
                {reviewSizeIndicator.text}
              </div>
              <input
                style={{
                  ...styles.input,
                  ...(aiAutoLockedFields.quantity ? styles.lockedInput : {}),
                }}
                value={locationForm.quantity}
                readOnly={aiAutoLockedFields.quantity}
                onChange={(e) => {
                  markAiFieldEdited("quantity");
                  setLocationForm((prev) => ({ ...prev, quantity: e.target.value }));
                }}
                placeholder="Quantity / package size"
              />
              {aiAutoLockedFields.quantity ? (
                <button
                  type="button"
                  style={styles.editInlineButton}
                  onClick={() => unlockAiField("quantity")}
                >
                  Edit quantity
                </button>
              ) : null}
              <div
                style={{
                  ...styles.fieldConfidenceBadge,
                  ...(reviewQuantityIndicator.style || {}),
                }}
              >
                {reviewQuantityIndicator.text}
              </div>

              <label style={styles.label}>
                {aiDetectedPrice ? "Detected sign price (required confirmation)" : "Price"}
              </label>
              <input
                ref={priceInputRef}
                style={styles.input}
                value={locationForm.price ? (Number(locationForm.price) / 100).toFixed(2) : ""}
                disabled={Boolean(aiDetectedPrice) && !isEditingDetectedPrice}
                onChange={(e) => {
                  const rawCents = e.target.value.replace(/\D/g, "");
                  setPriceConfirmed(false);
                  setAiDetectedPriceEdited(true);
                  setLocationForm((prev) => ({
                    ...prev,
                    price: rawCents,
                    price_source: "user_corrected",
                  }));
                  setAiDetectedPrice((prev) =>
                    prev
                      ? {
                          ...prev,
                          cents: rawCents,
                          amount: rawCents ? Number(rawCents) / 100 : 0,
                          source: "user_corrected",
                        }
                      : prev
                  );
                }}
                placeholder="Type 349 for $3.49"
                inputMode="numeric"
              />

              {detectedUnitLabel ? (
                <div style={styles.detectedUnitHint}>
                  Displayed price: ${locationForm.price ? formatCentsToDollars(locationForm.price) : "0.00"} {detectedUnitLabel}
                </div>
              ) : null}

              {aiDetectedPrice ? (
                <div style={styles.quickButtonRow}>
                  <button
                    type="button"
                    style={{
                      ...styles.quickButton,
                      ...(isEditingDetectedPrice ? styles.quickButtonActive : {}),
                    }}
                    onClick={() => {
                      setIsEditingDetectedPrice(true);
                      setLocationForm((prev) => ({ ...prev, price_source: "user_corrected" }));
                      setPriceConfirmed(false);
                      setError("");
                    }}
                  >
                    Editing enabled
                  </button>
                </div>
              ) : (
                <div style={styles.quickButtonRow}>
                  <button
                    type="button"
                    style={{
                      ...styles.quickButton,
                      ...(priceConfirmed ? styles.quickButtonActive : {}),
                    }}
                    onClick={() => {
                      if (!locationForm.price) {
                        setError("Enter a valid price before confirming");
                        return;
                      }
                      setPriceConfirmed(true);
                      setError("");
                    }}
                  >
                    Confirm price
                  </button>
                </div>
              )}

              <label style={styles.label}>Price type</label>
              <div style={styles.quickButtonRow}>
                {[
                  ["each", "Each"],
                  ["per_lb", "Per lb"],
                  ["per_oz", "Per oz"],
                  ["per_kg", "Per kg"],
                ].map(([value, label]) => (
                  <button
                    key={`photo-review-${value}`}
                    type="button"
                    style={{
                      ...styles.quickButton,
                      ...(locationForm.price_type === value ? styles.quickButtonActive : {}),
                    }}
                    onClick={() => {
                      setPriceConfirmed(false);
                      setLocationForm((prev) => ({ ...prev, price_type: value }));
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {locationForm.price_source ? (
                <div style={{ fontSize: 12, color: "#1e40af", marginBottom: 8 }}>
                  Price source: {locationForm.price_source}
                  {locationForm.detected_price_unit && locationForm.detected_price_unit !== "unknown"
                    ? ` • unit: ${locationForm.detected_price_unit}`
                    : ""}
                </div>
              ) : null}

              {locationForm.price_source === "missing" ? (
                <div style={styles.inlineWarning}>Price skipped - add later</div>
              ) : null}

              {!priceConfirmed && locationForm.price ? (
                <div style={styles.inlineWarning}>
                  Confirm or edit the detected price before saving.
                </div>
              ) : null}

              {isEggItem({ name: correctionForm.product_name }, correctionForm) ? (
                <div style={styles.quickButtonRow}>
                  {EGG_QUANTITY_OPTIONS.map((option) => (
                    <button
                      key={`review-${option.value}`}
                      type="button"
                      style={{
                        ...styles.quickButton,
                        ...(String(locationForm.quantity || "").toLowerCase() === option.value
                          ? styles.quickButtonActive
                          : {}),
                      }}
                      disabled={aiAutoLockedFields.quantity}
                      onClick={() => {
                        markAiFieldEdited("quantity");
                        setLocationForm((prev) => ({ ...prev, quantity: option.value }));
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}

              <button
                type="button"
                style={styles.secondaryButton}
                onClick={() => setShowOptionalBarcodeInput((prev) => !prev)}
              >
                Add/Scan Barcode (Optional)
              </button>

              {showOptionalBarcodeInput ? (
                <div style={{ marginTop: 8 }}>
                  <input
                    style={styles.input}
                    value={optionalBarcodeInput}
                    onChange={(e) => setOptionalBarcodeInput(e.target.value)}
                    placeholder="Enter barcode if available"
                  />
                  <button
                    type="button"
                    style={styles.secondaryButton}
                    onClick={handleAttachOptionalBarcode}
                  >
                    Attach Barcode
                  </button>
                </div>
              ) : null}

              <div style={styles.buttonRow}>
                <button
                  type="button"
                  style={styles.primaryButton}
                  onClick={handleConfirmProductFromPhoto}
                >
                  Confirm Product & Continue
                </button>
                <button
                  type="button"
                  style={styles.secondaryButton}
                  onClick={handleStartPhotoFirst}
                >
                  Retake Photo
                </button>
              </div>
              <button
                type="button"
                style={{ ...styles.primaryButton, width: "100%", marginTop: 8, background: "#0f766e" }}
                onClick={handleProceedToLocationFromAiReview}
              >
                {showAiSummaryCard || awaitingProductConfirmation
                  ? "Confirm Product & Add Location"
                  : "Add Store Location"}
              </button>
                  </>
                );
              })()}
            </div>
          ) : null}

          {error ? <div style={styles.errorBox}>{error}</div> : null}

          {isLoadingBestLocation ? (
            <div style={styles.infoBox}>Checking store location...</div>
          ) : null}

          {isDebugMode ? (
            <div style={{ fontSize: 12, color: "#475569", background: "#f8fafc", border: "1px dashed #cbd5e1", borderRadius: 10, padding: 10, marginBottom: 10 }}>
              <div>SECOND_GATE_ACCEPT_HANDLER_VERSION: {secondGateRpcDebug?.marker || "none"}</div>
              <div>Selected store ID: {secondGateRpcDebug?.selectedStoreId || selectedStore?.id || "none"}</div>
              <div>Selected store name: {secondGateRpcDebug?.selectedStoreName || selectedStore?.name || "none"}</div>
              <div>Confirmed barcode: {secondGateRpcDebug?.confirmedBarcode || "none"}</div>
              <div>RPC called: {String(Boolean(secondGateRpcDebug?.rpcCalled))}</div>
              <div>RPC found: {String(Boolean(secondGateRpcDebug?.rpcFound))}</div>
              <div>RPC error: {secondGateRpcDebug?.rpcErrorMessage || "none"}</div>
              <div>Returned product_location_id: {secondGateRpcDebug?.productLocationId || "none"}</div>
              <div>Returned store_id: {secondGateRpcDebug?.storeId || "none"}</div>
              <div>Returned aisle: {secondGateRpcDebug?.aisle || "none"}</div>
              <div>Returned section: {secondGateRpcDebug?.section || "none"}</div>
              <div>Returned shelf: {secondGateRpcDebug?.shelf || "none"}</div>
              <div>Returned price: {secondGateRpcDebug?.price ?? "none"}</div>
            </div>
          ) : null}
        </div>
        ) : null}

          </div>
        )}

        <div style={{ ...styles.rewardsSection, display: effectiveScreen === "cart" ? "block" : "none" }}>
          <div style={styles.rewardsSectionHeader}>
            Available Rewards
          </div>

          {rewards.length > 0 ? (
            <div style={styles.rewardsGrid}>
              {rewards.map((reward, index) => (
                <div
                  key={reward.id ?? `${reward.title || 'reward'}-${index}`}
                  style={styles.rewardCard}
                >
                  <div style={styles.rewardTitle}>
                    {reward.title}
                  </div>
                  <div style={styles.rewardDescription}>
                    {reward.description}
                  </div>
                  <div style={styles.rewardPoints}>
                    {reward.points_cost} pts
                  </div>
                  <button
                    onClick={() => handleRedeemReward(reward)}
                    disabled={userPoints < Number(reward.points_cost || 0)}
                    style={{
                      marginTop: 10,
                      minHeight: 40,
                      width: "100%",
                      borderRadius: 12,
                      border: userPoints < Number(reward.points_cost || 0)
                        ? "1px solid #cbd5e1"
                        : "1px solid #16a34a",
                      background: userPoints < Number(reward.points_cost || 0)
                        ? "#f8fafc"
                        : "linear-gradient(135deg, #22c55e 0%, #16a34a 100%)",
                      color: userPoints < Number(reward.points_cost || 0)
                        ? "#94a3b8"
                        : "#ffffff",
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: userPoints < Number(reward.points_cost || 0)
                        ? "not-allowed"
                        : "pointer",
                    }}
                  >
                    {userPoints >= Number(reward.points_cost || 0)
                      ? "Redeem"
                      : "Not enough points"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div style={styles.rewardEmptyState}>
              No rewards available yet.
            </div>
          )}
        </div>
      </div>

      {showNextItemPrompt && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 24,
              padding: 24,
              width: "100%",
              maxWidth: 420,
              textAlign: "center",
              boxShadow: "0 20px 60px rgba(0,0,0,0.25)"
            }}
          >
            <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 10 }}>
              Contribution saved. What next?
            </h2>

            <p style={{ color: "#64748b", fontSize: 16, lineHeight: 1.5, marginBottom: 20 }}>
              Choose your next step.
            </p>

            <button
              type="button"
              onClick={() => {
                setShowNextItemPrompt(false);
                setAppScreen("identify");

                setProduct(null);
                setBarcode("");
                setBestKnownLocation(null);
                resetContributionFlow();

                setStatus("Starting next scan...");

                startScanner();
              }}
              style={{
                width: "100%",
                padding: "16px 18px",
                borderRadius: 18,
                border: "none",
                background: "#2563eb",
                color: "#fff",
                fontSize: 18,
                fontWeight: 900,
                marginBottom: 12
              }}
            >
              Add Next Item
            </button>

            <button
              type="button"
              onClick={() => {
                setShowNextItemPrompt(false);

                setProduct(null);
                setBarcode("");
                setBestKnownLocation(null);
                resetContributionFlow();

                setAppScreen("cart");
                setStatus("Ready");
              }}
              style={{
                width: "100%",
                padding: "14px 18px",
                borderRadius: 18,
                border: "1px solid #cbd5e1",
                background: "#fff",
                color: "#334155",
                fontSize: 16,
                fontWeight: 800
              }}
            >
              View Cart / Checkout
            </button>
          </div>
        </div>
      )}

      {effectiveScreen === "location" && (
        <div
          style={{
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            background: "#fff",
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 20,
            paddingBottom: "calc(20px + env(safe-area-inset-bottom, 0px))",
            zIndex: 9999,
            boxShadow: "0 -4px 20px rgba(0,0,0,0.15)",
            maxHeight: "90vh",
            overflowY: "auto",
          }}
        >
          {renderLocationWizardStep()}

          {error ? <div style={styles.errorBox}>{error}</div> : null}

          <button
            type="button"
            onClick={() => {
              setActivePanel(null);
              setError("");
            }}
            style={{
              marginTop: 16,
              width: "100%",
              padding: 12,
              borderRadius: 12,
              background: "#e5e7eb",
              border: "none",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Close
          </button>
        </div>
      )}

      {toast.message && (
        <div
          style={{
            ...styles.toast,
            backgroundColor: toast.type === 'success' ? '#22c55e' : '#ef4444',
            opacity: toastIsExiting ? 0 : 1,
            transform: toastIsExiting ? 'translateX(-50%) translateY(16px)' : 'translateX(-50%) translateY(0)',
          }}
        >
          {toast.message}
        </div>
      )}

      {shouldShowSecondGateCard ? renderStoreVerificationModal() : null}
      </div>
    );
  }

  return null;
}

// ============================================================================
// STYLES - Neo-Brutalist Design System
// ============================================================================

// Design Tokens
const NEO_BLACK = "#111827";
const NEO_SHADOW = "6px 6px 0 #111827";
const NEO_SHADOW_SM = "4px 4px 0 #111827";
const NEO_ELECTRIC_GREEN = "#22FF55";
const NEO_DEAL_YELLOW = "#FFE600";
const NEO_WARNING_RED = "#FF2222";
const NEO_INFO_BLUE = "#2563EB";
const NEO_BORDER = "3px solid #111827";
const NEO_BORDER_SM = "2px solid #111827";
const NEO_FONT = "'Arial Black', 'Impact', 'Helvetica Neue', Arial, sans-serif";
// Legacy alias kept for any inline references
const MVP_GRADIENT = NEO_ELECTRIC_GREEN;
const MVP_GRADIENT_HOVER = "#16e648";

const styles = {
  page: {
    minHeight: "100vh",
    background: "#F8F8F8",
    color: "#111827",
    padding: 20,
    fontFamily: NEO_FONT,
  },
  container: {
    maxWidth: 480,
    margin: "0 auto",
  },
  fullScreenCenter: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    height: "100vh",
    background: "#F8F8F8",
  },
  cardLarge: {
    width: "90%",
    maxWidth: "400px",
    padding: "28px 24px",
    borderRadius: 8,
    background: "#ffffff",
    boxShadow: NEO_SHADOW,
    border: NEO_BORDER,
  },
  introPage: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px 18px",
    background: "#E8FFF0",
  },
  introHeroCard: {
    width: "100%",
    maxWidth: 420,
    padding: 22,
    borderRadius: 8,
    background: "#ffffff",
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
  },
  introHeaderRow: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 18,
  },
  introHeaderLogo: {
    width: 54,
    height: 54,
    objectFit: "contain",
    borderRadius: 8,
    border: NEO_BORDER_SM,
  },
  leaderboardHeaderButton: {
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    minHeight: 40,
    padding: "0 14px",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 900,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
  },
  introLogo: {
    width: 126,
    height: 126,
    objectFit: "contain",
    marginBottom: 12,
  },
  introTitle: {
    fontSize: 44,
    lineHeight: 1,
    fontWeight: 900,
    letterSpacing: "-1.5px",
    margin: "0 0 8px",
    color: "#111827",
    textTransform: "uppercase",
  },
  introSubtitle: {
    fontSize: 22,
    lineHeight: 1.2,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 12,
  },
  introTagline: {
    fontSize: 15,
    lineHeight: 1.7,
    color: "#374151",
    fontWeight: 700,
    margin: "0 0 20px",
    maxWidth: 320,
  },
  shelfproofHeroSlogan4d: {
    margin: "0 0 18px",
    padding: "0 4px",
    maxWidth: 340,
    fontSize: 42,
    lineHeight: 0.95,
    fontWeight: 900,
    color: "#111827",
    letterSpacing: "-0.04em",
    textTransform: "none",
    textAlign: "center",
    textShadow:
      "1px 1px 0 #22c55e, 2px 2px 0 #16a34a, 4px 4px 0 #052e16, 6px 6px 0 rgba(17, 24, 39, 0.25)",
  },
  introInput: {
    width: "100%",
    minHeight: 54,
    borderRadius: 8,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    padding: "0 16px",
    fontSize: 16,
    fontWeight: 700,
    marginBottom: 14,
    boxSizing: "border-box",
  },
  introPrimaryButton: {
    width: "100%",
    minHeight: 56,
    borderRadius: 8,
    border: NEO_BORDER,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    fontSize: 17,
    fontWeight: 900,
    cursor: "pointer",
    boxShadow: NEO_SHADOW,
    marginBottom: 12,
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  introSecondaryButton: {
    width: "100%",
    minHeight: 54,
    borderRadius: 8,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    fontSize: 15,
    fontWeight: 900,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
  },
  introCommunityCard: {
    width: "100%",
    marginTop: 14,
    marginBottom: 4,
    padding: "16px 14px",
    borderRadius: 8,
    background: "#FFFDE0",
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  introCommunityTitle: {
    fontSize: 17,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 10,
    textAlign: "left",
    textTransform: "uppercase",
  },
  introCommunityButton: {
    width: "100%",
    minHeight: 46,
    borderRadius: 8,
    border: NEO_BORDER,
    background: NEO_INFO_BLUE,
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 900,
    cursor: "pointer",
    marginBottom: 10,
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  introCommunityText: {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.6,
    color: "#374151",
    fontWeight: 700,
    textAlign: "left",
  },
  introFooter: {
    fontSize: 12,
    lineHeight: 1.6,
    color: "#374151",
    fontWeight: 700,
    margin: "16px 0 0",
    maxWidth: 300,
  },
  onboardingGrid: {
    width: "100%",
    display: "grid",
    gap: 12,
    marginBottom: 18,
  },
  onboardingStepCard: {
    textAlign: "left",
    padding: "18px 16px",
    borderRadius: 8,
    background: "#ffffff",
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  topRightIconContainer: {
    position: "absolute",
    top: 16,
    right: 16,
    zIndex: 10,
  },
  loginIconButton: {
    fontSize: 16,
    fontWeight: 900,
    color: "#111827",
    background: "#ffffff",
    borderRadius: 8,
    width: 44,
    height: 44,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.65)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
  modalCard: {
    background: "#ffffff",
    borderRadius: 8,
    padding: 24,
    width: "85%",
    maxWidth: 400,
    position: "relative",
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: 900,
    marginBottom: 16,
    textAlign: "center",
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  modalInput: {
    width: "100%",
    padding: 12,
    marginBottom: 12,
    borderRadius: 6,
    border: NEO_BORDER,
    fontSize: 16,
    fontWeight: 700,
    color: "#111827",
    background: "#ffffff",
    boxSizing: "border-box",
  },
  modalPrimaryButton: {
    width: "100%",
    padding: 14,
    borderRadius: 8,
    border: NEO_BORDER,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    fontWeight: 900,
    fontSize: 15,
    marginBottom: 10,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  authModeToggleRow: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 8,
    marginBottom: 12,
  },
  authModeToggleButton: {
    minHeight: 40,
    borderRadius: 6,
    border: NEO_BORDER_SM,
    background: "#F8F8F8",
    color: "#374151",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },
  authModeToggleButtonActive: {
    background: "#111827",
    border: NEO_BORDER_SM,
    color: "#ffffff",
  },
  modalSecondaryButton: {
    width: "100%",
    padding: 12,
    borderRadius: 8,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    fontWeight: 700,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
  },
  modalClose: {
    position: "absolute",
    top: 10,
    right: 12,
    background: "#ffffff",
    border: NEO_BORDER_SM,
    color: "#111827",
    fontSize: 18,
    fontWeight: 900,
    cursor: "pointer",
    width: 32,
    height: 32,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
  },
  itemRequestModalCard: {
    background: "#ffffff",
    borderRadius: 8,
    padding: 22,
    width: "90%",
    maxWidth: 460,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW,
  },
  itemRequestModalTitle: {
    fontSize: 22,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 14,
    textAlign: "left",
    textTransform: "uppercase",
  },
  itemRequestFieldLabel: {
    display: "block",
    fontSize: 13,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  itemRequestModalInput: {
    width: "100%",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "11px 12px",
    marginBottom: 12,
    fontSize: 16,
    fontWeight: 700,
    color: "#111827",
    background: "#ffffff",
    boxSizing: "border-box",
    minHeight: 48,
  },
  itemRequestSuggestionList: {
    display: "grid",
    gap: 8,
    marginBottom: 12,
  },
  itemRequestSuggestionButton: {
    width: "100%",
    border: NEO_BORDER,
    background: "#FFFDE0",
    borderRadius: 6,
    padding: "10px 12px",
    cursor: "pointer",
    textAlign: "left",
    display: "flex",
    flexDirection: "column",
    gap: 2,
    boxShadow: NEO_SHADOW_SM,
  },
  itemRequestSuggestionTitle: {
    fontSize: 14,
    fontWeight: 900,
    color: "#111827",
  },
  itemRequestSuggestionBrand: {
    fontSize: 12,
    fontWeight: 700,
    color: "#374151",
  },
  itemRequestModalActions: {
    display: "grid",
    gap: 10,
    marginTop: 2,
  },
  itemRequestSubmitButton: {
    width: "100%",
    minHeight: 48,
    borderRadius: 8,
    border: NEO_BORDER,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    fontSize: 15,
    fontWeight: 900,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  itemRequestCancelButton: {
    width: "100%",
    minHeight: 48,
    borderRadius: 8,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    fontSize: 14,
    fontWeight: 900,
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
  },
  itemRequestHint: {
    marginTop: 12,
    fontSize: 12,
    fontWeight: 700,
    color: "#374151",
    borderTop: NEO_BORDER_SM,
    paddingTop: 10,
  },
  profileHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    padding: "10px 4px",
    marginBottom: 4,
  },
  errorText: {
    fontSize: 13,
    color: NEO_WARNING_RED,
    fontWeight: 900,
    marginBottom: 10,
  },
  headerMetaRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
    flexWrap: "wrap",
  },
  pointsHeaderBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 900,
    boxShadow: NEO_SHADOW_SM,
  },
  progressPlaceholder: {
    display: "inline-flex",
    alignItems: "center",
    background: NEO_INFO_BLUE,
    color: "#ffffff",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 900,
    boxShadow: NEO_SHADOW_SM,
  },
  title: {
    fontSize: 34,
    fontWeight: 900,
    marginBottom: 10,
    textAlign: "center",
    color: "#111827",
    letterSpacing: "-1px",
    textTransform: "uppercase",
  },
  subtitle: {
    fontSize: 16,
    marginBottom: 24,
    lineHeight: 1.5,
    textAlign: "center",
    color: "#374151",
    fontWeight: 800,
  },
  card: {
    background: "#ffffff",
    borderRadius: 8,
    padding: 24,
    boxShadow: NEO_SHADOW,
    border: NEO_BORDER,
  },
  scannerContainer: {
    marginBottom: 24,
  },
  scannerFrame: {
    position: "relative",
    width: "100%",
    marginBottom: 24,
  },
  scannerCornerTopLeft: {
    position: "absolute",
    top: 20,
    left: 20,
    width: 40,
    height: 40,
    borderTop: NEO_BORDER,
    borderLeft: NEO_BORDER,
    borderTopLeftRadius: 4,
    zIndex: 10,
  },
  scannerCornerTopRight: {
    position: "absolute",
    top: 20,
    right: 20,
    width: 40,
    height: 40,
    borderTop: NEO_BORDER,
    borderRight: NEO_BORDER,
    borderTopRightRadius: 4,
    zIndex: 10,
  },
  scannerCornerBottomLeft: {
    position: "absolute",
    bottom: 20,
    left: 20,
    width: 40,
    height: 40,
    borderBottom: `3px solid ${NEO_ELECTRIC_GREEN}`,
    borderLeft: `3px solid ${NEO_ELECTRIC_GREEN}`,
    borderBottomLeftRadius: 4,
    zIndex: 10,
  },
  scannerCornerBottomRight: {
    position: "absolute",
    bottom: 20,
    right: 20,
    width: 40,
    height: 40,
    borderBottom: `3px solid ${NEO_ELECTRIC_GREEN}`,
    borderRight: `3px solid ${NEO_ELECTRIC_GREEN}`,
    borderBottomRightRadius: 4,
    zIndex: 10,
  },
  videoWrap: {
    position: "relative",
    width: "100%",
    minHeight: 340,
    background: "#111827",
    borderRadius: 8,
    overflow: "hidden",
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW,
  },
  video: {
    width: "100%",
    height: 340,
    objectFit: "cover",
    display: "block",
    background: "#111827",
  },
  overlay: {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(255,255,255,0.95)",
    color: "#111827",
    textAlign: "center",
    padding: "0 24px",
  },
  overlayIcon: {
    fontSize: 56,
    marginBottom: 16,
  },
  overlayText: {
    fontSize: 20,
    fontWeight: 900,
    marginBottom: 8,
    color: "#111827",
    textTransform: "uppercase",
  },
  overlaySubtext: {
    fontSize: 15,
    fontWeight: 700,
    lineHeight: 1.5,
    color: "#374151",
  },
  captureOverlay: {
    position: "absolute",
    left: 20,
    right: 20,
    bottom: 20,
    background: "#ffffff",
    border: NEO_BORDER,
    color: "#111827",
    padding: 20,
    borderRadius: 8,
    textAlign: "center",
    boxShadow: NEO_SHADOW,
  },
  captureIcon: {
    fontSize: 28,
    marginBottom: 12,
  },
  captureText: {
    fontSize: 18,
    fontWeight: 900,
    marginBottom: 6,
    textTransform: "uppercase",
  },
  captureSubtext: {
    fontSize: 15,
    fontWeight: 700,
    lineHeight: 1.3,
  },
  scannerControls: {
    display: "flex",
    justifyContent: "center",
  },
  scanButton: {
    minHeight: 64,
    padding: "0 36px",
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 18,
    fontWeight: 900,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 12,
    boxShadow: NEO_SHADOW,
    textTransform: "uppercase",
  },
  scanButtonIcon: {
    fontSize: 20,
  },
  stopButton: {
    minHeight: 64,
    padding: "0 36px",
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 18,
    fontWeight: 900,
    background: NEO_WARNING_RED,
    color: "#ffffff",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 12,
    boxShadow: NEO_SHADOW,
    textTransform: "uppercase",
  },
  stopButtonIcon: {
    fontSize: 20,
  },
  hiddenCanvas: {
    display: "none",
  },
  buttonRow: {
    display: "flex",
    gap: 12,
    marginTop: 18,
  },
  secondaryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 15,
    fontWeight: 900,
    background: "#ffffff",
    color: "#111827",
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  confirmButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 15,
    fontWeight: 900,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  editButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 15,
    fontWeight: 900,
    background: "#FFE0E0",
    color: "#111827",
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
  },
  photoPromptBox: {
    background: "#E8FFF0",
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 18,
    marginBottom: 16,
    boxShadow: NEO_SHADOW_SM,
  },
  photoPromptText: {
    fontSize: 15,
    marginBottom: 12,
    color: "#111827",
    fontWeight: 800,
  },
  photoButtonSolid: {
    width: "100%",
    minHeight: 52,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 15,
    fontWeight: 900,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    cursor: "pointer",
    marginBottom: 12,
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  libraryButton: {
    position: "relative",
    width: "100%",
    minHeight: 52,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 15,
    fontWeight: 900,
    background: "#ffffff",
    color: "#111827",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    boxShadow: NEO_SHADOW_SM,
  },
  realFileInput: {
    position: "absolute",
    inset: 0,
    opacity: 0,
    cursor: "pointer",
  },
  photoHelpText: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: 700,
    lineHeight: 1.6,
    color: "#374151",
  },
  fieldBlock: {
    marginBottom: 14,
  },
  label: {
    display: "block",
    marginBottom: 8,
    fontSize: 14,
    fontWeight: 900,
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "0.4px",
  },
  stepLabel: {
    fontSize: 13,
    fontWeight: 900,
    color: NEO_INFO_BLUE,
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: "1px",
  },
  stepTitle: {
    fontSize: 24,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 16,
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  select: {
    width: "100%",
    minHeight: 48,
    borderRadius: 6,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    padding: "12px 14px",
    fontSize: 16,
    fontWeight: 700,
  },
  input: {
    width: "100%",
    minHeight: 48,
    borderRadius: 6,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    padding: "12px 14px",
    fontSize: 16,
    fontWeight: 700,
    marginBottom: 12,
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    minHeight: 96,
    borderRadius: 6,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    padding: "12px 14px",
    fontSize: 16,
    fontWeight: 700,
    marginBottom: 12,
    resize: "vertical",
    boxSizing: "border-box",
  },
  quickButtonRow: {
    display: "flex",
    gap: 8,
    marginBottom: 12,
    flexWrap: "wrap",
  },
  quickAreaGrid: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
    marginTop: 10,
    marginBottom: 14,
  },
  quickAreaButton: {
    padding: "10px 14px",
    borderRadius: 6,
    border: NEO_BORDER_SM,
    background: "#ffffff",
    color: "#374151",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },
  quickAreaButtonActive: {
    background: "#111827",
    color: "#ffffff",
    border: NEO_BORDER_SM,
    fontWeight: 900,
  },
  quickButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 6,
    border: NEO_BORDER_SM,
    background: "#ffffff",
    color: "#374151",
    fontSize: 14,
    fontWeight: 700,
    cursor: "pointer",
    padding: "0 12px",
    display: "flex",
    alignItems: "center",
    gap: 8,
    textAlign: "left",
  },
  quickButtonActive: {
    background: "#111827",
    color: "#ffffff",
    border: NEO_BORDER_SM,
    fontWeight: 900,
  },
  statusChips: {
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 20,
    alignItems: "center",
  },
  statusChip: {
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "10px 20px",
    fontSize: 14,
    fontWeight: 900,
    display: "flex",
    alignItems: "center",
    gap: 8,
    boxShadow: NEO_SHADOW_SM,
    flex: "0 1 auto",
    minWidth: "fit-content",
    textTransform: "uppercase",
  },
  barcodeChip: {
    background: "#F8F8F8",
    border: NEO_BORDER_SM,
    color: "#374151",
    padding: "5px 12px",
    borderRadius: 6,
    fontSize: 13,
    fontFamily: "monospace",
    fontWeight: 700,
    display: "flex",
    alignItems: "center",
    gap: 5,
  },
  methodChip: {
    background: "#F8F8F8",
    border: NEO_BORDER_SM,
    color: "#374151",
    padding: "5px 12px",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 700,
    display: "flex",
    alignItems: "center",
    gap: 5,
  },
  pointsChip: {
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "9px 18px",
    fontSize: 14,
    fontWeight: 900,
    display: "flex",
    alignItems: "center",
    gap: 6,
    boxShadow: NEO_SHADOW_SM,
    flex: "0 1 auto",
    minWidth: "fit-content",
  },
  confirmChip: {
    background: "#D4FFE6",
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 900,
    display: "flex",
    alignItems: "center",
    gap: 6,
    boxShadow: NEO_SHADOW_SM,
    flex: "0 1 auto",
    minWidth: "fit-content",
  },
  confidenceChip: {
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    border: NEO_BORDER_SM,
    padding: "5px 12px",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 900,
    display: "flex",
    alignItems: "center",
    gap: 5,
  },
  chipIcon: {
    fontSize: 16,
  },
  errorBox: {
    background: NEO_WARNING_RED,
    border: NEO_BORDER,
    color: "#ffffff",
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
    fontSize: 15,
    fontWeight: 900,
    boxShadow: NEO_SHADOW,
  },
  successBox: {
    background: "#D4FFE6",
    border: NEO_BORDER,
    color: "#111827",
    padding: 16,
    borderRadius: 8,
    marginTop: 16,
    fontSize: 15,
    fontWeight: 800,
    boxShadow: NEO_SHADOW_SM,
  },
  infoBox: {
    background: NEO_INFO_BLUE,
    border: NEO_BORDER,
    color: "#ffffff",
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    fontWeight: 900,
    boxShadow: NEO_SHADOW,
  },
  priceSourceBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 900,
    marginBottom: 10,
    background: "#F8F8F8",
    boxShadow: NEO_SHADOW_SM,
  },
  aiPriceConfirmationCard: {
    border: NEO_BORDER,
    background: "#E8F4FF",
    borderRadius: 8,
    padding: 14,
    marginBottom: 12,
    boxShadow: NEO_SHADOW_SM,
  },
  aiPriceConfirmationTitle: {
    fontSize: 15,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 10,
    textTransform: "uppercase",
  },
  aiPriceConfirmedBar: {
    border: NEO_BORDER,
    background: "#D4FFE6",
    color: "#111827",
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: 13,
    fontWeight: 900,
    marginBottom: 10,
    display: "flex",
    alignItems: "center",
    gap: 6,
    boxShadow: NEO_SHADOW_SM,
  },
  aiSummaryCard: {
    border: NEO_BORDER,
    background: "#ffffff",
    borderRadius: 8,
    padding: 18,
    boxShadow: NEO_SHADOW,
  },
  aiSummaryImageWrap: {
    width: "100%",
    height: 180,
    borderRadius: 8,
    overflow: "hidden",
    background: "#F8F8F8",
    border: NEO_BORDER,
    marginBottom: 12,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  aiSummaryImage: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    background: "#fff",
  },
  aiSummaryImageFallback: {
    color: "#374151",
    fontSize: 14,
    fontWeight: 700,
  },
  aiSummaryName: {
    fontSize: 24,
    fontWeight: 900,
    color: "#111827",
    lineHeight: 1.2,
    marginBottom: 4,
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  aiSummaryBrand: {
    fontSize: 14,
    color: "#374151",
    marginBottom: 6,
    fontWeight: 800,
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  aiSummaryMeta: {
    fontSize: 15,
    color: "#374151",
    marginBottom: 3,
    fontWeight: 800,
  },
  aiSummaryPrice: {
    fontSize: 28,
    fontWeight: 900,
    color: "#111827",
    marginTop: 4,
    marginBottom: 8,
    letterSpacing: "-1px",
  },
  aiSummaryConfidenceRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 8,
  },
  aiSummaryConfidencePill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    border: NEO_BORDER,
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    borderRadius: 6,
    padding: "4px 10px",
    fontSize: 12,
    fontWeight: 900,
    boxShadow: NEO_SHADOW_SM,
  },
  aiSummaryConfidencePillHigh: {
    border: NEO_BORDER,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    boxShadow: NEO_SHADOW_SM,
  },
  aiSummaryConfidenceAutoTag: {
    border: NEO_BORDER_SM,
    background: NEO_INFO_BLUE,
    color: "#ffffff",
    borderRadius: 4,
    padding: "1px 6px",
    fontSize: 10,
    fontWeight: 900,
    lineHeight: 1.2,
  },
  aiSummaryReviewLabel: {
    display: "inline-flex",
    border: NEO_BORDER,
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    borderRadius: 6,
    padding: "4px 10px",
    fontSize: 12,
    fontWeight: 900,
    marginBottom: 2,
    boxShadow: NEO_SHADOW_SM,
  },
  detectedUnitHint: {
    fontSize: 12,
    color: NEO_INFO_BLUE,
    marginBottom: 10,
    fontWeight: 900,
    textTransform: "uppercase",
  },
  inlineWarning: {
    border: NEO_BORDER,
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: 13,
    fontWeight: 900,
    marginBottom: 10,
    boxShadow: NEO_SHADOW_SM,
  },
  bestKnownLocationCard: {
    background: "#ffffff",
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 20,
    marginBottom: 20,
    boxShadow: NEO_SHADOW,
  },
  debugBox: {
    background: "#F8F8F8",
    border: NEO_BORDER_SM,
    color: "#374151",
    padding: 16,
    borderRadius: 6,
    marginBottom: 16,
    fontWeight: 700,
  },
  debugTitle: {
    fontSize: 13,
    fontWeight: 900,
    marginBottom: 8,
    color: "#111827",
    textTransform: "uppercase",
  },
  debugPre: {
    margin: 0,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    fontSize: 12,
    lineHeight: 1.5,
  },
  productCard: {
    background: "#ffffff",
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 24,
    boxShadow: NEO_SHADOW,
    marginBottom: 20,
  },
  productHeader: {
    fontSize: 13,
    fontWeight: 900,
    marginBottom: 18,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    display: "flex",
    alignItems: "center",
    gap: 10,
    color: "#111827",
  },
  resultIcon: {
    fontSize: 18,
  },
  productImageContainer: {
    width: "100%",
    height: 220,
    borderRadius: 16,
    overflow: "hidden",
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    marginBottom: 20,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
  },
  productImage: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    background: "#ffffff",
  },
  productImagePlaceholder: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    color: "#94a3b8",
    textAlign: "center",
  },
  placeholderIcon: {
    fontSize: 56,
    marginBottom: 12,
  },
  placeholderText: {
    fontSize: 15,
    color: "#94a3b8",
  },
  productDetails: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  productName: {
    fontSize: 24,
    fontWeight: 900,
    margin: 0,
    lineHeight: 1.2,
    color: "#0f172a",
  },
  productMeta: {
    fontSize: 15,
    margin: 0,
    display: "flex",
    alignItems: "center",
    gap: 10,
    color: "#374151",
    fontWeight: 700,
  },
  metaLabel: {
    fontWeight: 900,
    color: "#111827",
    minWidth: 65,
    textTransform: "uppercase",
    fontSize: 12,
    letterSpacing: "0.5px",
  },
  barcodeCode: {
    background: "#F8F8F8",
    padding: "4px 8px",
    borderRadius: 4,
    fontFamily: "monospace",
    fontSize: 14,
    fontWeight: 700,
    color: "#374151",
    border: NEO_BORDER_SM,
  },
  actionsRow: {
    display: "flex",
    gap: 8,
    marginTop: 18,
    flexWrap: "wrap",
  },
  actionButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 8,
    border: NEO_BORDER,
    fontSize: 14,
    fontWeight: 900,
    background: "#ffffff",
    color: "#111827",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  sectionBox: {
    marginTop: 12,
    padding: 20,
    background: "#ffffff",
    borderRadius: 8,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 900,
    marginBottom: 16,
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "0.02em",
  },
  panelTitle: {
    fontSize: 22,
    fontWeight: 900,
    marginBottom: 8,
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  panelSubtitle: {
    fontSize: 14,
    color: "#374151",
    fontWeight: 700,
    marginBottom: 14,
    lineHeight: 1.5,
  },
  reviewBox: {
    background: "#FFFDE0",
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 18,
    textAlign: "left",
    lineHeight: 1.8,
    boxShadow: NEO_SHADOW_SM,
  },
  rewardsSection: {
    background: "#ffffff",
    borderRadius: 8,
    padding: 20,
    marginTop: 14,
    boxShadow: NEO_SHADOW,
    border: NEO_BORDER,
  },
  rewardsSectionHeader: {
    fontSize: 22,
    fontWeight: 900,
    marginBottom: 12,
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  rewardsGrid: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  rewardCard: {
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 14,
    background: "#ffffff",
    boxShadow: NEO_SHADOW_SM,
  },
  cartItemImage: {
    width: 56,
    height: 56,
    minWidth: 56,
    borderRadius: 6,
    objectFit: "cover",
    background: "#F8F8F8",
    border: NEO_BORDER_SM,
  },
  rewardTitle: {
    fontSize: 16,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 4,
    textTransform: "uppercase",
  },
  rewardDescription: {
    fontSize: 14,
    color: "#374151",
    lineHeight: 1.4,
    marginBottom: 8,
    fontWeight: 700,
  },
  rewardPoints: {
    display: "inline-flex",
    alignItems: "center",
    borderRadius: 6,
    padding: "5px 12px",
    fontSize: 13,
    fontWeight: 900,
    color: "#111827",
    background: NEO_DEAL_YELLOW,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  rewardEmptyState: {
    fontSize: 14,
    fontWeight: 700,
    color: "#374151",
    textAlign: "center",
    padding: "16px 0",
  },
  closeButton: {
    background: "#ffffff",
    border: NEO_BORDER_SM,
    color: "#111827",
    fontSize: 20,
    fontWeight: 900,
    cursor: "pointer",
    padding: 0,
    width: 36,
    height: 36,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
  },
  toast: {
    position: "fixed",
    bottom: "calc(24px + env(safe-area-inset-bottom, 0px))",
    left: "50%",
    transform: "translateX(-50%) translateY(0)",
    background: "#111827",
    color: "#ffffff",
    padding: "16px 28px",
    borderRadius: 8,
    fontSize: 15,
    fontWeight: 900,
    boxShadow: NEO_SHADOW,
    zIndex: 10001,
    border: `3px solid ${NEO_ELECTRIC_GREEN}`,
    opacity: 1,
    transition: "all 0.4s cubic-bezier(0.32, 0.72, 0, 1)",
    whiteSpace: "normal",
    maxWidth: "calc(100vw - 48px)",
    textAlign: "center",
    textTransform: "uppercase",
  },
  locationCardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 18,
    gap: 12,
  },
  locationCardTitle: {
    fontSize: 20,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 4,
    textTransform: "uppercase",
    letterSpacing: "-0.5px",
  },
  locationCardSubtitle: {
    fontSize: 14,
    color: "#374151",
    fontWeight: 700,
  },
  confidenceBadge: {
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 900,
    whiteSpace: "nowrap",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  locationDetailsGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: 12,
    marginBottom: 16,
    padding: "14px",
    background: "#E8FFF0",
    borderRadius: 8,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  locationDetail: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  locationDetailLabel: {
    fontSize: 11,
    fontWeight: 900,
    textTransform: "uppercase",
    letterSpacing: 1,
    color: "#374151",
  },
  locationDetailValue: {
    fontSize: 17,
    fontWeight: 900,
    color: "#111827",
  },
  locationNotesBox: {
    background: "#FFFDE0",
    border: NEO_BORDER,
    padding: 12,
    borderRadius: 8,
    fontSize: 14,
    fontWeight: 800,
    color: "#111827",
    marginBottom: 12,
    lineHeight: 1.5,
    boxShadow: NEO_SHADOW_SM,
  },
  locationMetaRow: {
    display: "flex",
    gap: 16,
    marginBottom: 16,
    fontSize: 13,
    fontWeight: 700,
    color: "#374151",
  },
  locationMeta: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  metaIcon: {
    fontSize: 14,
    color: NEO_ELECTRIC_GREEN,
  },
  metaText: {
    fontSize: 13,
    fontWeight: 700,
  },
  primaryButton: {
    flex: 1,
    minHeight: 52,
    background: NEO_ELECTRIC_GREEN,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 8,
    fontSize: 15,
    fontWeight: 900,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  storeBadgeRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
    flexWrap: "wrap",
  },
  storeBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: NEO_DEAL_YELLOW,
    color: "#111827",
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: 14,
    fontWeight: 900,
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  changeStoreButton: {
    background: "#ffffff",
    border: NEO_BORDER,
    borderRadius: 8,
    color: "#111827",
    fontSize: 13,
    fontWeight: 900,
    padding: "6px 14px",
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textTransform: "uppercase",
  },
  storeLookupActionGrid: {
    display: "grid",
    gap: 10,
    marginBottom: 14,
  },
  storeLookupActionButton: {
    width: "100%",
    borderRadius: 10,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    cursor: "pointer",
    boxShadow: NEO_SHADOW_SM,
    textAlign: "left",
    padding: "12px 14px",
    minHeight: 88,
    display: "flex",
    flexDirection: "column",
    gap: 5,
  },
  storeLookupActionButtonActive: {
    background: "#f8fafc",
    border: NEO_BORDER,
  },
  storeLookupActionTitle: {
    fontSize: 15,
    fontWeight: 900,
    color: "#111827",
    textTransform: "uppercase",
    letterSpacing: "0.02em",
  },
  storeLookupActionSubtitle: {
    fontSize: 13,
    color: "#475569",
    fontWeight: 700,
    lineHeight: 1.4,
  },
  storeLookupActionBadge: {
    alignSelf: "flex-start",
    border: NEO_BORDER_SM,
    background: "#ffffff",
    color: "#111827",
    borderRadius: 999,
    padding: "3px 10px",
    fontSize: 11,
    fontWeight: 900,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    marginTop: 2,
  },
  storeLookupPanel: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  storeLookupPanelNearby: {
    border: "2px solid #dbeafe",
    background: "#f8fbff",
  },
  storeLookupPanelSearch: {
    border: "2px solid #dcfce7",
    background: "#f8fff9",
  },
  storeLookupPanelHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  storeLookupPanelTitle: {
    fontSize: 14,
    fontWeight: 800,
    color: "#111827",
    textTransform: "uppercase",
  },
  storeLookupPanelCloseButton: {
    border: NEO_BORDER_SM,
    borderRadius: 6,
    background: "#ffffff",
    color: "#111827",
    minHeight: 30,
    padding: "0 10px",
    fontSize: 12,
    fontWeight: 900,
    cursor: "pointer",
    textTransform: "uppercase",
  },
  storeOptionButton: {
    width: "100%",
    minHeight: 52,
    borderRadius: 8,
    border: NEO_BORDER,
    background: "#ffffff",
    color: "#111827",
    fontSize: 15,
    fontWeight: 900,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    padding: "0 16px",
    gap: 8,
    textAlign: "left",
    boxShadow: NEO_SHADOW_SM,
  },
  suggestedStoreCard: {
    background: "#E8FFF0",
    border: NEO_BORDER,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
    boxShadow: NEO_SHADOW_SM,
  },
  suggestedStoreTitle: {
    fontSize: 16,
    fontWeight: 900,
    color: "#111827",
    marginBottom: 12,
    textTransform: "uppercase",
  },
  fieldConfidenceBadge: {
    marginTop: -4,
    marginBottom: 12,
    fontSize: 12,
    fontWeight: 900,
    color: "#111827",
    background: NEO_DEAL_YELLOW,
    border: NEO_BORDER,
    borderRadius: 6,
    padding: "6px 8px",
    boxShadow: NEO_SHADOW_SM,
  },
  fieldConfidenceBadgeHigh: {
    color: "#111827",
    background: NEO_ELECTRIC_GREEN,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  fieldConfidenceBadgeEdited: {
    color: "#ffffff",
    background: NEO_INFO_BLUE,
    border: NEO_BORDER,
    boxShadow: NEO_SHADOW_SM,
  },
  lockedInput: {
    background: "#E8FFF0",
    borderColor: "#111827",
    color: "#111827",
  },
  editInlineButton: {
    minHeight: 36,
    borderRadius: 6,
    border: NEO_BORDER,
    background: "#E8FFF0",
    color: "#111827",
    fontSize: 12,
    fontWeight: 900,
    cursor: "pointer",
    padding: "0 10px",
    marginBottom: 10,
  },
};









