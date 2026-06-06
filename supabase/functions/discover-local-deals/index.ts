import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  assertSafeDealIntentContractShape,
  buildCatalogBackedPlannerContractSummary,
  buildSafeEmptyDealIntentSafetyContract,
  normalizeDealIntentCatalogRowForPlannerContract,
} from "./_contracts/dealIntentCatalogPlannerContract.mjs";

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
const DEFAULT_CACHE_TTL_HOURS = 12;
const CACHE_TABLE = "deal_discovery_cache";
const DEAL_DISCOVERY_CACHE_VERSION = "deal_links_near_me_v1";

const DEAL_SEARCH_PROVIDER = "shelfproof_deal_brain";
const GOOGLE_PLACES_API_KEY = (Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim();
const ENABLE_SHELFPROOF_DEAL_BRAIN = false;
const ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY = false;
const ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE = false;
const ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE = false;
const SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED = false;
const SERPAPI_ENABLED = false;
const DEAL_BRAIN_SOURCE_FETCH_ENABLED = true;
const DEAL_BRAIN_SOURCE_FETCH_TIMEOUT_MS = 8000;
const DEAL_BRAIN_SOURCE_FETCH_MAX_ATTEMPTS = 24;
const DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES = 1;
const DEAL_BRAIN_SOURCE_FETCH_RETRY_BACKOFF_MS = 300;
const DEAL_BRAIN_SOURCE_FETCH_MAX_SOURCE_COUNT = 40;
const DEAL_BRAIN_SOURCE_FETCH_MAX_URLS_PER_SOURCE = 12;
const SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_CONTENT_LENGTH_BYTES = 500_000;
const SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_PREVIEW_BYTES = 50_000;
const SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS = 1200;
const DEAL_BRAIN_EMPTY_SHELL_RAW_HTML_MAX_CHARS = 280;
const SHELFPROOF_DEAL_BRAIN_PROBE_OBSERVABILITY_SCHEMA_VERSION = "probe_observability_v1";
const SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_FINGERPRINT_COMPONENTS = [
  "probe_observability_schema_version",
  "total_results",
  "attempted_fetch_count",
  "blocked_count",
  "preview_success_count",
  "fetch_error_count",
  "top_result_source_names",
  "top_result_source_urls",
  "deal_brain_enabled",
  "test_fetch_eligibility_enabled",
  "single_source_fetch_probe_enabled",
];
const SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_FINGERPRINT_VERSION = 1;
const SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_REQUIRED_METADATA_KEYS = [
  "probe_observability_schema_version",
  "probe_summary_fingerprint_version",
  "probe_summary_generated_at",
  "probe_summary_id",
  "probe_summary_label",
  "probe_summary_input_fingerprint_components",
  "dry_run_safe",
  "user_facing_results_enabled",
  "candidate_generation_enabled",
  "ai_extraction_enabled",
  "cache_write_enabled",
  "database_write_enabled",
  "max_probe_count",
] as const;
const configuredCacheTtlHours = Number((Deno.env.get("DEAL_DISCOVERY_CACHE_TTL_HOURS") || "").trim());
const CACHE_TTL_HOURS = Number.isFinite(configuredCacheTtlHours) && configuredCacheTtlHours > 0
  ? configuredCacheTtlHours
  : DEFAULT_CACHE_TTL_HOURS;
const CACHE_TTL_MINUTES = Math.max(1, Math.floor(CACHE_TTL_HOURS * 60));

const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
const supabaseServiceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

const DEAL_KEYWORDS = [
  "deal",
  "deals",
  "coupon",
  "coupons",
  "discount",
  "discounts",
  "promo",
  "promotion",
  "promotions",
  "sale",
  "clearance",
  "markdown",
  "weekly ad",
  "flyer",
  "digital coupon",
  "save",
  "off",
  "bogo",
  "buy one",
  "special",
  "local offer",
  "community savings",
  "military discount",
  "student discount",
  "senior discount",
  "event discount",
];

const SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION = "2026-06-03.first-run-basket.v1";
const SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION = "2026-06-03.first-run-cache-contract.v1";
const SHELFPROOF_FIRST_RUN_CACHE_REVALIDATION_SCHEMA_VERSION = "2026-06-03.first-run-cache-revalidation.v1";
const SHELFPROOF_DISABLED_LIVE_FETCH_PROBE_SCHEMA_VERSION = "2026-06-03.disabled-live-fetch-probe.v1";

const SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG = [
  {
    intent_key: "eggs",
    display_name: "Eggs",
    aliases: ["eggs", "dozen eggs", "large eggs", "18 count eggs"],
    category: "grocery",
    priority: 100,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_dozen",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "milk",
    display_name: "Milk",
    aliases: ["milk", "whole milk", "2% milk", "skim milk"],
    category: "grocery",
    priority: 100,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_gallon",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "bread",
    display_name: "Bread",
    aliases: ["bread", "sandwich bread", "wheat bread", "white bread"],
    category: "grocery",
    priority: 95,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_loaf",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "chicken",
    display_name: "Chicken",
    aliases: ["chicken", "chicken breast", "chicken thighs", "whole chicken"],
    category: "meat_protein",
    priority: 95,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale near {location_name} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "store_meat_deals"],
  },
  {
    intent_key: "ground_beef",
    display_name: "Ground Beef",
    aliases: ["ground beef", "beef", "hamburger meat", "80/20 beef"],
    category: "meat_protein",
    priority: 95,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad near {location_name} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "store_meat_deals"],
  },
  {
    intent_key: "steak",
    display_name: "Steak",
    aliases: ["steak", "sirloin", "ribeye", "strip steak"],
    category: "meat_protein",
    priority: 88,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale near {location_name} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "store_meat_deals"],
  },
  {
    intent_key: "rice",
    display_name: "Rice",
    aliases: ["rice", "white rice", "brown rice", "jasmine rice"],
    category: "grocery",
    priority: 82,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "warehouse"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "pasta",
    display_name: "Pasta",
    aliases: ["pasta", "spaghetti", "penne", "macaroni"],
    category: "grocery",
    priority: 82,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "warehouse"],
    expected_price_unit: "per_box",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "cereal",
    display_name: "Cereal",
    aliases: ["cereal", "breakfast cereal", "family size cereal"],
    category: "grocery",
    priority: 80,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_box",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "oatmeal",
    display_name: "Oatmeal",
    aliases: ["oatmeal", "oats", "rolled oats", "instant oatmeal"],
    category: "grocery",
    priority: 80,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_container",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "fresh_vegetables",
    display_name: "Fresh Vegetables",
    aliases: ["vegetables", "fresh vegetables", "produce vegetables", "salad vegetables"],
    category: "produce",
    priority: 92,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale near {location_name} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "produce_market"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "produce_specials"],
  },
  {
    intent_key: "fresh_fruit",
    display_name: "Fresh Fruit",
    aliases: ["fruit", "fresh fruit", "produce fruit", "seasonal fruit"],
    category: "produce",
    priority: 92,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale near {location_name} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "produce_market"],
    expected_price_unit: "per_lb",
    local_source_hints: ["weekly_ad", "produce_specials"],
  },
  {
    intent_key: "coffee",
    display_name: "Coffee",
    aliases: ["coffee", "ground coffee", "whole bean coffee", "k-cups"],
    category: "grocery",
    priority: 84,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["grocery", "supermarket", "club_store"],
    expected_price_unit: "per_bag",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "diapers",
    display_name: "Diapers",
    aliases: ["diapers", "baby diapers", "size 1 diapers", "size 2 diapers"],
    category: "baby_family",
    priority: 98,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pharmacy", "big_box", "grocery"],
    expected_price_unit: "per_pack",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "baby_wipes",
    display_name: "Baby Wipes",
    aliases: ["baby wipes", "wipes", "unscented baby wipes"],
    category: "baby_family",
    priority: 96,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pharmacy", "big_box", "grocery"],
    expected_price_unit: "per_pack",
    local_source_hints: ["weekly_ad", "store_digital_coupon"],
  },
  {
    intent_key: "laundry_detergent",
    display_name: "Laundry Detergent",
    aliases: ["laundry detergent", "detergent", "liquid detergent", "pods"],
    category: "household",
    priority: 94,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["big_box", "grocery", "warehouse"],
    expected_price_unit: "per_bottle_or_pack",
    local_source_hints: ["weekly_ad", "household_deals"],
  },
  {
    intent_key: "toilet_paper",
    display_name: "Toilet Paper",
    aliases: ["toilet paper", "bath tissue", "tissue rolls"],
    category: "household",
    priority: 94,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["big_box", "grocery", "warehouse"],
    expected_price_unit: "per_pack",
    local_source_hints: ["weekly_ad", "household_deals"],
  },
  {
    intent_key: "paper_towels",
    display_name: "Paper Towels",
    aliases: ["paper towels", "kitchen towels", "towel rolls"],
    category: "household",
    priority: 92,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["big_box", "grocery", "warehouse"],
    expected_price_unit: "per_pack",
    local_source_hints: ["weekly_ad", "household_deals"],
  },
  {
    intent_key: "dish_cleaning",
    display_name: "Dish Cleaning",
    aliases: ["dish soap", "dishwasher detergent", "dish liquid", "dishwasher pods"],
    category: "household",
    priority: 88,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["big_box", "grocery", "warehouse"],
    expected_price_unit: "per_bottle_or_pack",
    local_source_hints: ["weekly_ad", "household_deals"],
  },
  {
    intent_key: "toothpaste",
    display_name: "Toothpaste",
    aliases: ["toothpaste", "cavity toothpaste", "whitening toothpaste"],
    category: "personal_care",
    priority: 90,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pharmacy", "big_box", "grocery"],
    expected_price_unit: "per_tube",
    local_source_hints: ["weekly_ad", "personal_care_deals"],
  },
  {
    intent_key: "body_wash",
    display_name: "Body Wash",
    aliases: ["body wash", "bar soap", "bath soap"],
    category: "personal_care",
    priority: 86,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pharmacy", "big_box", "grocery"],
    expected_price_unit: "per_bottle_or_bar",
    local_source_hints: ["weekly_ad", "personal_care_deals"],
  },
  {
    intent_key: "shampoo_conditioner",
    display_name: "Shampoo and Conditioner",
    aliases: ["shampoo", "conditioner", "shampoo and conditioner"],
    category: "personal_care",
    priority: 86,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pharmacy", "big_box", "grocery"],
    expected_price_unit: "per_bottle",
    local_source_hints: ["weekly_ad", "personal_care_deals"],
  },
  {
    intent_key: "pet_food",
    display_name: "Pet Food",
    aliases: ["pet food", "dog food", "cat food", "dry pet food", "wet pet food"],
    category: "pet_supplies",
    priority: 86,
    query_templates: [
      "discount {alias} in {city} {state_full}",
      "{alias} weekly ad {city} {state_abbr}",
      "{alias} sale {city} {state_abbr}",
      "{alias} deals {location_name} {state_abbr}",
    ],
    negative_terms: ["promo codes", "coupon codes", "free shipping", "nationwide deals", "groupon deals", "retailmenot deals"],
    preferred_store_categories: ["pet_store", "big_box", "grocery"],
    expected_price_unit: "per_bag_or_case",
    local_source_hints: ["weekly_ad", "pet_store_deals"],
  },
];

const DEAL_BRAIN_SOURCE_FETCH_INTENT_KEYS = [
  "eggs",
  "milk",
  "bread",
  "chicken",
  "ground_beef",
  "steak",
  "rice",
  "pasta",
  "cereal",
  "oatmeal",
  "fresh_vegetables",
  "fresh_fruit",
  "coffee",
  "diapers",
  "baby_wipes",
  "laundry_detergent",
  "toilet_paper",
  "paper_towels",
  "dish_cleaning",
  "toothpaste",
  "body_wash",
  "shampoo_conditioner",
  "pet_food",
];

const DEAL_BRAIN_SOURCE_FETCH_FALLBACK_INTENTS: Record<string, { product_name: string; aliases: string[] }> = {
  eggs: { product_name: "Eggs", aliases: ["eggs", "dozen eggs", "large eggs"] },
  milk: { product_name: "Milk", aliases: ["milk", "whole milk", "2% milk"] },
  bread: { product_name: "Bread", aliases: ["bread", "loaf bread", "sandwich bread"] },
  chicken: { product_name: "Chicken", aliases: ["chicken", "chicken breast", "chicken thighs"] },
  ground_beef: { product_name: "Ground Beef", aliases: ["ground beef", "hamburger", "beef chuck"] },
  steak: { product_name: "Steak", aliases: ["steak", "sirloin", "ribeye"] },
  rice: { product_name: "Rice", aliases: ["rice", "jasmine rice", "basmati rice"] },
  pasta: { product_name: "Pasta", aliases: ["pasta", "spaghetti", "penne"] },
  cereal: { product_name: "Cereal", aliases: ["cereal", "breakfast cereal"] },
  oatmeal: { product_name: "Oatmeal", aliases: ["oatmeal", "rolled oats", "instant oats"] },
  fresh_vegetables: { product_name: "Fresh Vegetables", aliases: ["fresh vegetables", "vegetables", "produce"] },
  fresh_fruit: { product_name: "Fresh Fruit", aliases: ["fresh fruit", "fruit", "produce"] },
  coffee: { product_name: "Coffee", aliases: ["coffee", "ground coffee", "k-cups"] },
  diapers: { product_name: "Diapers", aliases: ["diapers", "baby diapers"] },
  baby_wipes: { product_name: "Baby Wipes", aliases: ["baby wipes", "wipes"] },
  laundry_detergent: { product_name: "Laundry Detergent", aliases: ["laundry detergent", "detergent", "tide"] },
  toilet_paper: { product_name: "Toilet Paper", aliases: ["toilet paper", "bath tissue"] },
  paper_towels: { product_name: "Paper Towels", aliases: ["paper towels", "paper towel"] },
  dish_cleaning: { product_name: "Dish Cleaning", aliases: ["dish soap", "dishwashing liquid", "dish cleaning"] },
  toothpaste: { product_name: "Toothpaste", aliases: ["toothpaste"] },
  body_wash: { product_name: "Body Wash", aliases: ["body wash", "soap"] },
  shampoo_conditioner: { product_name: "Shampoo and Conditioner", aliases: ["shampoo", "conditioner", "shampoo and conditioner"] },
  pet_food: { product_name: "Pet Food", aliases: ["pet food", "dog food", "cat food"] },
};

const DEAL_BRAIN_INTENT_MATCH_HINTS: Record<string, { aliases: string[]; category_phrases: string[] }> = {
  eggs: { aliases: ["egg", "dozen", "large egg", "18 count egg"], category_phrases: ["dairy", "breakfast"] },
  milk: { aliases: ["whole milk", "2 percent milk", "skim milk", "half gallon"], category_phrases: ["dairy"] },
  bread: { aliases: ["loaf", "sandwich loaf", "bakery bread"], category_phrases: ["bakery"] },
  chicken: { aliases: ["chicken breast", "chicken thigh", "whole chicken", "poultry"], category_phrases: ["meat"] },
  ground_beef: { aliases: ["hamburger", "minced beef", "80 20 beef", "beef chuck"], category_phrases: ["meat", "beef"] },
  steak: { aliases: ["ribeye", "sirloin", "strip steak", "t bone"], category_phrases: ["meat", "beef"] },
  rice: { aliases: ["white rice", "brown rice", "jasmine rice", "basmati"], category_phrases: ["grain", "pantry"] },
  pasta: { aliases: ["spaghetti", "penne", "macaroni", "noodle"], category_phrases: ["pantry"] },
  cereal: { aliases: ["breakfast cereal", "family size cereal"], category_phrases: ["breakfast"] },
  oatmeal: { aliases: ["oat meal", "rolled oats", "instant oats"], category_phrases: ["breakfast", "grain"] },
  fresh_vegetables: { aliases: ["vegetable", "veggie", "fresh veg"], category_phrases: ["produce"] },
  fresh_fruit: { aliases: ["fruit", "fresh fruit", "seasonal fruit"], category_phrases: ["produce"] },
  coffee: { aliases: ["ground coffee", "whole bean", "k cup", "k cups"], category_phrases: ["beverage"] },
  diapers: { aliases: ["diaper", "baby diaper", "nappy"], category_phrases: ["baby", "baby care"] },
  baby_wipes: { aliases: ["baby wipe", "wipes", "wet wipes"], category_phrases: ["baby", "baby care"] },
  laundry_detergent: { aliases: ["detergent", "laundry soap", "pods", "fabric care"], category_phrases: ["laundry", "cleaning", "household"] },
  toilet_paper: { aliases: ["bath tissue", "tp", "toilet roll"], category_phrases: ["paper", "household"] },
  paper_towels: { aliases: ["paper towel", "kitchen towel"], category_phrases: ["paper", "household"] },
  dish_cleaning: { aliases: ["dish soap", "dishwashing liquid", "dish detergent"], category_phrases: ["cleaning", "household"] },
  toothpaste: { aliases: ["tooth paste", "oral care paste"], category_phrases: ["oral care", "personal care"] },
  body_wash: { aliases: ["bodywash", "shower gel", "bath wash"], category_phrases: ["personal care", "bath"] },
  shampoo_conditioner: { aliases: ["shampoo", "conditioner", "hair care", "2 in 1 shampoo"], category_phrases: ["personal care", "hair care"] },
  pet_food: { aliases: ["dog food", "cat food", "pet kibble", "pet treats"], category_phrases: ["pet supplies", "pet care"] },
};

const DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS = [
  "/weekly-ad",
  "/weeklyads",
  "/weekly-ad.html",
  "/deals",
  "/coupons",
  "/savings",
  "/specials",
  "/weekly-specials",
  "/promotions",
  "/sale",
];

const DEAL_BRAIN_SOURCE_FAMILY_FUTURE_TYPES = [
  "department_store",
  "apparel",
  "pharmacy",
  "home_improvement",
  "electronics",
  "sporting_goods",
  "general_retail",
] as const;

const DEAL_BRAIN_GROCERY_SOURCE_FAMILY_REGISTRY = [
  { family_key: "walmart", display_name: "Walmart", store_name_patterns: ["walmart", "wal-mart"], known_domains: ["walmart.com"], preferred_deal_paths: ["/shop/deals", "/browse/deals", "/cp/grocery/976759"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "supercenter", notes: "major national grocery + general merchandise" },
  { family_key: "target", display_name: "Target", store_name_patterns: ["target", "super target"], known_domains: ["target.com"], preferred_deal_paths: ["/c/weekly-ad/-/N-4sv13", "/c/deals/-/N-55e69", "/c/grocery-deals/-/N-5xt1a"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "supercenter", notes: "major national grocery + general merchandise" },
  { family_key: "costco", display_name: "Costco", store_name_patterns: ["costco", "costco wholesale"], known_domains: ["costco.com"], preferred_deal_paths: ["/warehouse-savings", "/coupon-book", "/hot-buys"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "club_store", notes: "club store" },
  { family_key: "sams_club", display_name: "Sam's Club", store_name_patterns: ["sam's club", "sams club", "sam club"], known_domains: ["samsclub.com"], preferred_deal_paths: ["/content/instant-savings", "/c/instant-savings", "/deals"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "club_store", notes: "club store" },
  { family_key: "kroger", display_name: "Kroger Family", store_name_patterns: ["kroger", "ralphs", "fred meyer", "fredmeyer", "king soopers", "smith's", "smiths", "dillons", "fry's", "qfc", "food 4 less", "pick n save", "metro market", "harris teeter", "mariano's", "city market"], known_domains: ["kroger.com", "ralphs.com", "fredmeyer.com", "kingsoopers.com", "smithsfoodanddrug.com", "dillons.com", "frysfood.com", "qfc.com", "food4less.com", "picknsave.com", "metromarket.net", "harristeeter.com", "marianos.com", "citymarket.com"], preferred_deal_paths: ["/savings/cl/coupons", "/pr/weeklyad", "/savings/cl", "/savings", "/savings/events", "/deals"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "multi-banner Kroger family" },
  { family_key: "albertsons_safeway", display_name: "Albertsons / Safeway Family", store_name_patterns: ["albertsons", "safeway", "vons", "randalls", "jewel", "jewel osco", "acme", "shaw's", "shaws", "tom thumb", "star market", "pavilions", "carrs"], known_domains: ["safeway.com", "albertsons.com", "vons.com", "randalls.com", "jewelosco.com", "acmemarkets.com", "shaws.com", "tomthumb.com", "starmarket.com", "pavilions.com", "carrsqc.com"], preferred_deal_paths: ["/shop/deals", "/foru/coupons-deals", "/weekly-ad", "/weeklyad"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Albertsons Companies banners" },
  { family_key: "heb", display_name: "H-E-B", store_name_patterns: ["h-e-b", "heb", "h e b"], known_domains: ["heb.com"], preferred_deal_paths: ["/weekly-ads", "/weekly-ad", "/savings-and-coupons", "/digital-coupon/coupons", "/savings", "/coupons", "/deals"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Texas regional" },
  { family_key: "publix", display_name: "Publix", store_name_patterns: ["publix"], known_domains: ["publix.com"], preferred_deal_paths: ["/savings/weekly-ad", "/savings/digital-coupons", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Southeast regional" },
  { family_key: "aldi", display_name: "ALDI", store_name_patterns: ["aldi"], known_domains: ["aldi.us"], preferred_deal_paths: ["/weekly-specials", "/weekly-ads", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "discount grocer" },
  { family_key: "lidl", display_name: "Lidl", store_name_patterns: ["lidl"], known_domains: ["lidl.com", "lidl.us"], preferred_deal_paths: ["/weekly-ads", "/offers", "/specials"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "discount grocer" },
  { family_key: "food_lion", display_name: "Food Lion", store_name_patterns: ["food lion"], known_domains: ["foodlion.com"], preferred_deal_paths: ["/weekly-ad", "/savings", "/coupons"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Ahold Delhaize banner" },
  { family_key: "giant", display_name: "Giant", store_name_patterns: ["giant", "giant food", "giant martin", "martin's"], known_domains: ["giantfood.com", "giantfoodstores.com"], preferred_deal_paths: ["/weekly-circular", "/savings", "/coupons"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "multiple Giant banners" },
  { family_key: "stop_and_shop", display_name: "Stop & Shop", store_name_patterns: ["stop & shop", "stop and shop"], known_domains: ["stopandshop.com"], preferred_deal_paths: ["/weekly-circular", "/savings", "/coupons"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Ahold Delhaize banner" },
  { family_key: "wegmans", display_name: "Wegmans", store_name_patterns: ["wegmans"], known_domains: ["wegmans.com"], preferred_deal_paths: ["/meals2go", "/deals", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "regional Northeast" },
  { family_key: "shoprite", display_name: "ShopRite", store_name_patterns: ["shoprite", "shop rite"], known_domains: ["shoprite.com"], preferred_deal_paths: ["/weeklyad", "/deals", "/digital-coupons"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Wakefern cooperative" },
  { family_key: "meijer", display_name: "Meijer", store_name_patterns: ["meijer"], known_domains: ["meijer.com"], preferred_deal_paths: ["/weeklyad", "/mperks", "/deals"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "supercenter", notes: "Midwest supercenter" },
  { family_key: "hyvee", display_name: "Hy-Vee", store_name_patterns: ["hy-vee", "hyvee"], known_domains: ["hy-vee.com"], preferred_deal_paths: ["/deals", "/aisles-online", "/weeklyad"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Midwest regional" },
  { family_key: "winco", display_name: "WinCo", store_name_patterns: ["winco", "winco foods"], known_domains: ["wincofoods.com"], preferred_deal_paths: ["/deals", "/weekly-ad", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "employee-owned regional" },
  { family_key: "save_a_lot", display_name: "Save A Lot", store_name_patterns: ["save a lot", "save-a-lot"], known_domains: ["savealot.com"], preferred_deal_paths: ["/weekly-ad", "/deals", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "discount grocer" },
  { family_key: "piggly_wiggly", display_name: "Piggly Wiggly", store_name_patterns: ["piggly wiggly", "piggly"], known_domains: ["pigglywiggly.com"], preferred_deal_paths: ["/weekly-ad", "/coupons", "/specials"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "franchise/regional banners" },
  { family_key: "raleys", display_name: "Raley's", store_name_patterns: ["raley", "bel air", "nob hill", "food source"], known_domains: ["raleys.com"], preferred_deal_paths: ["/offers", "/weekly-ad", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Raley's family banners" },
  { family_key: "foodland", display_name: "Foodland", store_name_patterns: ["foodland"], known_domains: ["foodland.com"], preferred_deal_paths: ["/weekly-specials", "/deals", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "regional banners" },
  { family_key: "kta", display_name: "KTA", store_name_patterns: ["kta", "kta super stores", "ktasuperstores"], known_domains: ["ktasuperstores.com"], preferred_deal_paths: ["/weekly-ad", "/weekly-specials", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "grocery", notes: "Hawaii local grocer" },
  { family_key: "commissary_deca", display_name: "Commissary / DeCA", store_name_patterns: ["commissary", "deca", "mycommissary", "defense commissary agency"], known_domains: ["commissaries.com", "shopmyexchange.com", "mynavyexchange.com"], preferred_deal_paths: ["/savings/featured-items", "/our-agency/shoppers-guide-to-savings", "/savings"], fallback_deal_paths: DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS, source_type: "commissary", notes: "military commissary network" },
] as const;

const SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP = new Map(
  SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG.map((entry) => [entry.intent_key, entry]),
);

const DEAL_BRAIN_ITEM_INTENT_STUB_KEYWORDS: Array<{
  intent_key: string;
  aliases: string[];
  category: string;
}> = SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG.map((entry) => ({
  intent_key: entry.intent_key,
  aliases: entry.aliases,
  category: entry.category,
}));

const DEAL_BRAIN_ITEM_INTENT_STUB_BROAD_TERMS = [
  "deal",
  "deals",
  "local deals",
  "near me",
  "weekly ad",
  "sale",
  "savings",
  "coupon",
  "discount",
];

const DEAL_BRAIN_ITEM_INTENT_STUB_CATEGORY_TERMS = [
  "grocery",
  "groceries",
  "household",
  "baby",
  "family",
  "personal care",
  "pharmacy",
  "wellness",
  "pet",
  "clothing",
  "shoes",
  "electronics",
  "home",
  "kitchen",
  "tools",
  "home improvement",
  "auto",
  "travel",
  "seasonal",
  "school supplies",
];

type DiscoverLocalDealsRequest = {
  latitude?: unknown;
  longitude?: unknown;
  radiusMiles?: unknown;
  limit?: unknown;
  locationName?: unknown;
  searchTerm?: unknown;
  dealCategories?: unknown;
  forceRefresh?: unknown;
  probeSourceNameHint?: unknown;
  probeSourceDomainHint?: unknown;
  nearbyStores?: unknown;
  nearby_stores?: unknown;
  followedStores?: unknown;
  followed_stores?: unknown;
  localSources?: unknown;
  local_sources?: unknown;
  sourceCandidates?: unknown;
  source_candidates?: unknown;
  stores?: unknown;
};

type ShelfProofDealBrainCandidate = {
  id?: string;
  source_id?: string;
  source_name?: string;
  source_url?: string;
  source_domain?: string | null;
  deal_url?: string;
  intent_key?: string | null;
  preview_text?: string | null;
  store_name?: string;
  brand_name?: string;
  title?: string;
  display_title?: string;
  display_subtitle?: string;
  status?: "needs_confirmation";
  classification?:
    | "likely_deal_candidate"
    | "possible_deal_candidate"
    | "no_product_match"
    | "parser_input_empty"
    | "js_shell_no_extractable_payload"
    | "source_fetch_failed"
    | "source_discovery_failed";
  deal_feed_source?: "app_identified";
  description?: string;
  raw_text?: string;
  deal_summary?: string;
  category?: string;
  sale_price?: string | number | null;
  regular_price?: string | number | null;
  discount_amount?: string | number | null;
  discount_percent?: string | number | null;
  savings_text?: string | null;
  expiration_date?: string | null;
  location_text?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  lat?: number | null;
  lng?: number | null;
  place_id?: string | null;
  deal_type?: string;
  local_relevance_type?: string;
  radius_verified?: boolean;
  distance_miles?: number | null;
  confidence?: number;
  score?: number;
  reject_reason?: string | null;
  metadata?: Record<string, unknown>;
};

type ShelfProofDealBrainCollectorParams = {
  latitude: number;
  longitude: number;
  radiusMiles: number;
  limit: number;
  locationName: string;
  searchTerm: string;
  dealCategories: string[];
  probeSourceNameHint?: string;
  probeSourceDomainHint?: string;
  trustedSources?: DealSourceRegistryRow[];
  trustedSourcePlans?: ShelfProofDealBrainSourcePlan[];
  trustedSourceLocalityEligibilities?: ShelfProofDealBrainSourceLocalityEligibility[];
  rawRequest?: Record<string, unknown>;
  requestedLocality?: RequestedLocalityContext;
};

type DealBrainLocalSourceCandidate = {
  source_name: string;
  store_name: string;
  source_url: string | null;
  deal_url: string | null;
  source_domain: string | null;
  city: string | null;
  state: string | null;
  distance_miles: number | null;
  radius_verified: boolean;
  local_relevance_type: LocalRelevanceType;
  discovery_origin: string;
};

type DealBrainSourceFetchResult = {
  candidates: ShelfProofDealBrainCandidate[];
  diagnostics: Record<string, unknown>;
};

type DealSourceRegistryRow = {
  id: string;
  source_name: string;
  source_url: string;
  source_domain?: string | null;
  brand_name?: string | null;
  store_name?: string | null;
  store_chain?: string | null;
  source_type: string;
  source_scope: string;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  postal_code?: string | null;
  place_id?: string | null;
  store_id?: string | null;
  is_official_source?: boolean | null;
  is_active?: boolean | null;
  crawl_allowed?: boolean | null;
  extraction_mode?: string | null;
  requires_ocr?: boolean | null;
  requires_js?: boolean | null;
  trust_score?: number | null;
  success_count?: number | null;
  failure_count?: number | null;
  last_checked_at?: string | null;
  last_success_at?: string | null;
  last_failure_at?: string | null;
  last_failure_reason?: string | null;
  notes?: string | null;
  metadata?: Record<string, unknown> | null;
};

type ShelfProofDealBrainSourcePlan = {
  source: DealSourceRegistryRow;
  priority: number;
  reasons: string[];
  warnings: string[];
  planned_action: "skip" | "consider" | "preferred";
  locality_match: "city" | "state" | "national" | "online" | "brand_or_chain" | "unknown";
  category_match: "strong" | "weak" | "unknown";
  requires_special_handling: boolean;
  is_commissary_source: boolean;
};

type ShelfProofDealBrainExecutionDecision = {
  plan: ShelfProofDealBrainSourcePlan;
  can_execute_now: boolean;
  execution_mode: "blocked" | "metadata_only" | "html_fetch_later" | "ocr_fetch_later" | "js_required_later" | "manual_review";
  required_verifications: string[];
  block_reasons: string[];
  warnings: string[];
  locality_required: boolean;
  store_context_required: boolean;
  account_or_eligibility_context_required: boolean;
  safe_for_future_fetch: boolean;
  safe_for_user_facing_results: boolean;
};

type ShelfProofDealBrainDryRunFetchIntent = {
  decision: ShelfProofDealBrainExecutionDecision;
  source_name: string;
  source_url: string;
  source_domain?: string | null;
  planned_execution_mode: "metadata_only" | "html_fetch_later" | "ocr_fetch_later" | "js_required_later" | "manual_review" | "blocked";
  priority: number;
  dry_run_only: true;
  would_fetch: boolean;
  would_extract: boolean;
  would_call_ai: boolean;
  would_write_cache: boolean;
  would_return_to_app: boolean;
  verification_gates: string[];
  blocked_by: string[];
  warnings: string[];
  is_commissary_intent: boolean;
  requires_local_store_before_user_facing: boolean;
  safe_for_future_test_fetch: boolean;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainTestFetchEligibility = {
  intent: ShelfProofDealBrainDryRunFetchIntent;
  eligible_for_test_fetch: boolean;
  test_fetch_mode: "not_allowed" | "html_test_only" | "ocr_test_only" | "manual_review_only" | "js_blocked";
  eligibility_reasons: string[];
  ineligibility_reasons: string[];
  required_before_test_fetch: string[];
  safe_test_constraints: string[];
  is_commissary_test_candidate: boolean;
  requires_local_store_context: boolean;
  requires_account_or_eligibility_context: boolean;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainTestFetchResult = {
  eligibility: ShelfProofDealBrainTestFetchEligibility;
  source_name: string;
  source_url: string;
  source_domain?: string | null;
  attempted_fetch: false;
  fetch_allowed: boolean;
  fetch_skipped_reason:
    | "deal_brain_disabled"
    | "test_fetch_eligibility_disabled"
    | "not_eligible_for_test_fetch"
    | "js_required_not_supported_in_skeleton"
    | "manual_review_required"
    | "account_or_eligibility_context_required"
    | "skeleton_no_network_execution"
    | "unknown";
  http_status?: number | null;
  content_type?: string | null;
  content_length?: number | null;
  raw_text_preview?: string | null;
  extracted_text_preview?: string | null;
  candidate_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
  warnings: string[];
  required_verifications: string[];
  metadata: Record<string, unknown>;
};

type ShelfProofDealBrainSingleSourceFetchProbeResult = {
  source_name: string;
  source_url: string;
  source_domain?: string | null;
  probe_enabled: boolean;
  attempted_fetch: boolean;
  fetch_allowed: boolean;
  fetch_blocked_reason: string | null;
  http_status?: number | null;
  ok?: boolean | null;
  content_type?: string | null;
  content_length?: number | null;
  text_preview?: string | null;
  preview_truncated: boolean;
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
  warnings: string[];
  required_verifications: string[];
  metadata: Record<string, unknown>;
  body_read_outcome?:
    | "not_attempted"
    | "blocked_by_size"
    | "blocked_by_type"
    | "stream_unavailable"
    | "preview_success"
    | "fetch_error"
    | "unknown";
  body_bytes_read?: number;
  body_preview_chars?: number;
  response_size_guard_triggered?: boolean;
  content_type_guard_triggered?: boolean;
  stream_reader_available?: boolean;
  probe_duration_ms?: number | null;
};

type ShelfProofDealBrainReadabilityPreview = {
  source_name: string;
  source_url: string;
  readability_checked: boolean;
  has_text_preview: boolean;
  preview_chars: number;
  readability_score: number;
  readability_level: "none" | "low" | "medium" | "high";
  likely_html_shell: boolean;
  likely_js_shell: boolean;
  likely_weekly_ad_source: boolean;
  likely_coupon_source: boolean;
  likely_store_selector_required: boolean;
  likely_account_required: boolean;
  signals: string[];
  warnings: string[];
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainParserStrategyHint = {
  source_name: string;
  source_url: string;
  strategy_checked: boolean;
  recommended_strategy:
    | "none"
    | "html_text_parser"
    | "ocr_parser"
    | "js_render_required"
    | "manual_review"
    | "store_context_required"
    | "account_context_required";
  secondary_strategies: string[];
  parser_readiness: "not_ready" | "needs_review" | "ready_for_preview_parser" | "ready_for_controlled_extraction_later";
  why: string[];
  blockers: string[];
  warnings: string[];
  requires_store_context: boolean;
  requires_account_context: boolean;
  requires_ocr: boolean;
  requires_js_rendering: boolean;
  safe_to_attempt_preview_parser_later: boolean;
  safe_to_extract_user_facing_deals: false;
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainSourceLocalityEligibility = {
  source_identity_key: string;
  source_name: string;
  source_url: string;
  source_domain?: string | null;
  locality_checked: boolean;
  requested_latitude?: number | null;
  requested_longitude?: number | null;
  requested_radius_miles?: number | null;
  source_scope?: string | null;
  source_state?: string | null;
  source_city?: string | null;
  source_place_id?: string | null;
  source_latitude?: number | null;
  source_longitude?: number | null;
  computed_distance_miles?: number | null;
  inside_requested_radius: boolean;
  can_be_considered_nearby: boolean;
  can_be_considered_local: boolean;
  requires_store_location_resolution: boolean;
  requires_redeemable_location_verification: boolean;
  locality_block_reasons: string[];
  locality_warnings: string[];
  safe_for_preview_parser: boolean;
  safe_for_controlled_extraction: boolean;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainParserCapability = {
  source_name: string;
  source_url: string;
  capability_checked: boolean;
  recommended_strategy: string;
  parser_readiness: string;
  capability_level: "not_capable" | "review_required" | "preview_parse_capable" | "controlled_extraction_candidate";
  safe_to_attempt_preview_parser_later: boolean;
  safe_to_attempt_controlled_extraction_later: boolean;
  safe_to_extract_user_facing_deals: false;
  inside_requested_radius: boolean;
  can_be_considered_nearby: boolean;
  requires_redeemable_location_verification: boolean;
  locality_block_reasons: string[];
  required_before_preview_parser: string[];
  required_before_controlled_extraction: string[];
  required_before_user_facing: string[];
  blockers: string[];
  warnings: string[];
  source_verification_summary: {
    locality_required: boolean;
    store_context_required: boolean;
    account_or_eligibility_context_required: boolean;
    safe_for_future_fetch: boolean;
    safe_for_user_facing_results: boolean;
  };
  probe_summary: {
    attempted_fetch: boolean;
    body_read_outcome?: string | null;
    preview_success: boolean;
    preview_chars: number;
  };
  readability_summary: {
    readability_level: string;
    readability_score: number;
    likely_weekly_ad_source: boolean;
    likely_js_shell: boolean;
    likely_store_selector_required: boolean;
    likely_account_required: boolean;
  };
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
};

type ShelfProofDealBrainPreviewParserBlock = {
  source_name: string;
  source_url: string;
  source_identity_key?: string;
  parser_checked: boolean;
  block_index: number;
  block_text: string;
  block_chars: number;
  looks_like_deal_text: boolean;
  signals: string[];
  warnings: string[];
  candidate_confidence: "none" | "low" | "medium";
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_write_cache: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
};

type ShelfProofDealIntentPlanningInput = {
  search_term?: string | null;
  deal_categories?: string[];
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  radius_miles?: number | null;
};

type ShelfProofDealIntentPlan = {
  intent_planning_checked: boolean;
  raw_search_term?: string | null;
  normalized_search_term?: string | null;
  requested_categories: string[];
  detected_intent_terms: string[];
  detected_item_terms: string[];
  detected_category_terms: string[];
  suggested_intent_keys: string[];
  suggested_query_templates: string[];
  intent_confidence: "none" | "low" | "medium" | "high";
  planning_mode: "none" | "broad_query_detected" | "item_intent_detected" | "category_intent_detected";
  warnings: string[];
  candidate_count: 0;
  extracted_deal_count: 0;
  would_call_ai: false;
  would_call_external_search: false;
  would_write_cache: false;
  would_write_database: false;
  would_return_to_app: false;
  safe_for_user_facing_results: false;
};

type DealRecord = {
  id: string;
  display_title: string;
  display_subtitle: string;
  product_name?: string | null;
  store_name: string;
  business_name?: string;
  deal_category?: string;
  deal_type?: string;
  sale_price?: number;
  regular_price?: number;
  discount_amount?: number;
  discount_percent?: number;
  sale_terms?: string;
  expires_at?: string;
  deal_url?: string;
  source_url?: string;
  source_name?: string;
  source_thumbnail_url?: string | null;
  source_image_url?: string | null;
  image_url?: string;
  thumbnail_url?: string;
  proof_photo_url?: string | null;
  local_relevance_type?: LocalRelevanceType;
  radius_verified?: boolean;
  distance_miles?: number | null;
  verified_latitude?: number | null;
  verified_longitude?: number | null;
  verified_place_name?: string | null;
  verified_address?: string | null;
  proximity_label?: string;
  radius_reject_reason?: string | null;
  deal_display_mode?: DealDisplayMode;
  price_confidence?: PriceConfidence;
  found_at: string;
  deal_feed_source: "app_identified" | "deal_link" | "local_deal_link" | "source_link" | "onboarding_deal_link";
  status: "needs_confirmation" | "active";
  source_domain?: string | null;
  location_context?: string | null;
  radius_context?: string | null;
  source_type?: string | null;
  retailer_name?: string | null;
  location_evidence?: string[];
  source_scope?: string | null;
};

type LocalRelevanceType =
  | "local_physical_deal"
  | "local_store_deal"
  | "local_restaurant_deal"
  | "local_service_deal"
  | "local_event_deal"
  | "online_but_locally_usable"
  | "nonlocal_reject";

type DealDisplayMode = "priced_deal" | "view_offer" | "savings_varies";

type PriceConfidence = "high" | "medium" | "low" | "unknown";

type DealClassification = {
  localRelevanceType: LocalRelevanceType;
  reason: string;
  isClearlyNonLocal: boolean;
  isWeakGeneric: boolean;
  isNationallyUsableOnlineDeal: boolean;
};

type RequestedLocalityContext = {
  raw_location_name: string;
  requested_city: string;
  requested_state_name: string;
  requested_state_abbr: string;
  requested_country: string;
  latitude: number;
  longitude: number;
  radius_miles: number;
};

type LocalityClassification = {
  local_relevance_type: LocalRelevanceType;
  reject_reason?: "wrong_state" | "wrong_city" | "generic_directory" | "missing_source_url";
  reason: string;
  isNationallyUsableOnlineDeal: boolean;
  isDirectoryLike: boolean;
  requested_state_abbr: string;
  requested_city: string;
};

type DealQualitySummary = {
  total_candidates: number;
  returned_count: number;
  rejected_wrong_state_count: number;
  rejected_wrong_city_count: number;
  rejected_generic_count: number;
  rejected_out_of_radius_count: number;
  rejected_unverified_distance_count: number;
  returned_radius_verified_count: number;
  returned_online_usable_count: number;
  returned_by_local_relevance_type: Record<string, number>;
  requested_radius_miles: number;
  requested_state_abbr: string;
  requested_city: string;
};

type RadiusVerificationResult = {
  radius_verified: boolean;
  verified_latitude: number | null;
  verified_longitude: number | null;
  verified_place_name: string | null;
  verified_address: string | null;
  distance_miles: number | null;
  radius_reject_reason: string | null;
};

const STATE_NAME_TO_ABBREVIATION: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
};

const STATE_ABBREVIATION_TO_NAME: Record<string, string> = Object.entries(STATE_NAME_TO_ABBREVIATION).reduce(
  (accumulator, [name, abbreviation]) => {
    accumulator[abbreviation] = name;
    return accumulator;
  },
  {} as Record<string, string>,
);

const CITY_STATE_REJECT_MAP: Record<string, string> = {
  chesapeake: "VA",
  "virginia beach": "VA",
  lynnhaven: "VA",
  miami: "FL",
  orlando: "FL",
  tampa: "FL",
  jacksonville: "FL",
  york: "SC",
  columbia: "SC",
  charleston: "SC",
  dallas: "TX",
  houston: "TX",
  austin: "TX",
  "san antonio": "TX",
  "los angeles": "CA",
  "san diego": "CA",
  "las vegas": "NV",
  phoenix: "AZ",
  "new york": "NY",
  chicago: "IL",
  atlanta: "GA",
  seattle: "WA",
  denver: "CO",
};

const STATE_ABBREVIATION_PATTERN = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const CITY_STATE_ABBR_PATTERN = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?:\\s+[A-Z][A-Za-z.'-]+)*)\\s*,?\\s*(${STATE_ABBREVIATION_PATTERN})\\b`, "g");
const ADDRESS_STATE_ABBR_PATTERN = new RegExp(`\\b\\d{1,6}\\s+[A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+){0,6},\\s*[A-Za-z.'-]+(?:\\s+[A-Za-z.'-]+){0,3},\\s*(${STATE_ABBREVIATION_PATTERN})\\b`, "g");
const GENERIC_DIRECTORY_TERMS = /\bdirectory\b|\blisting\b|\blocal listings\b|\bmap\b|\byellow pages\b|\bbusiness listing\b|\bhours\b|\breviews\b/i;
const BROAD_NATIONAL_DEAL_SITES = [
  "retailmenot.com",
  "coupons.com",
  "slickdeals.net",
  "thekrazycouponlady.com",
  "groupon.com",
  "offers.com",
  "dealnews.com",
  "rakuten.com",
  "honey.com",
];
const RUN_LOCALITY_GUARD_SELF_TESTS = (Deno.env.get("DISCOVER_LOCAL_DEALS_LOCALITY_GUARD_SELF_TEST") || "").trim().toLowerCase() === "true";

const NATIONAL_ONLINE_DEAL_TERMS = [
  /\bonline only\b/i,
  /\bonline deal\b/i,
  /\bweb only\b/i,
  /\bship(?:s|ping)? to\b/i,
  /\bnationwide\b/i,
  /\ball stores\b/i,
  /\ball locations\b/i,
  /\bchain[-\s]?wide\b/i,
  /\bstore[-\s]?wide\b/i,
  /\bfree shipping\b/i,
  /\bavailable online\b/i,
  /\bonline purchase\b/i,
];

const RESTAURANT_TERMS = /\brestaurant|dining|takeout|delivery|pizza|burger|cafe|coffee|bistro|eatery|deli|bakery|bar|grill\b/i;
const SERVICE_TERMS = /\bservice|repair|installation|cleaning|salon|spa|hvac|plumbing|auto service|tire|oil change|pet care|laundry\b/i;
const EVENT_TERMS = /\bevent|concert|festival|ticket|admission|show|museum|zoo|aquarium|theme park|class|workshop|tour\b/i;
const STORE_TERMS = /\bweekly ad|flyer|in-store|storewide|retail|grocery|supermarket|market|warehouse|outlet|coupon|sale|clearance|markdown|pickup|local coupon|near me|deal\b/i;
const LOCAL_PHYSICAL_RELEVANCE_TYPES = new Set<LocalRelevanceType>([
  "local_physical_deal",
  "local_store_deal",
  "local_restaurant_deal",
  "local_service_deal",
  "local_event_deal",
]);

const WRONG_LOCALITY_PATTERN = /\bchesapeake\b|\bvirginia\s+beach\b|\blynnhaven\b|\byork\s*,?\s*sc\b|\bmiami\s*,?\s*fl\b|\borlando\s*,?\s*fl\b|\bcolumbia\s*,?\s*sc\b|\bcharleston\s*,?\s*sc\b|\btampa\s*,?\s*fl\b|\bdallas\s*,?\s*tx\b|\bhouston\s*,?\s*tx\b|\baustin\s*,?\s*tx\b|\blos angeles\s*,?\s*ca\b|\bsan diego\s*,?\s*ca\b|\blas vegas\s*,?\s*nv\b|\bphoenix\s*,?\s*az\b/i;

function isLocalPhysicalRelevanceType(value: string): boolean {
  return LOCAL_PHYSICAL_RELEVANCE_TYPES.has(value as LocalRelevanceType);
}

function calculateDistanceMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number | null {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return null;
  }

  const earthRadiusMiles = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return earthRadiusMiles * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractStateAbbrFromAddress(value: string): string {
  const normalized = normalizeText(value);
  if (!normalized) return "";

  for (const match of normalized.matchAll(CITY_STATE_ABBR_PATTERN)) {
    const stateToken = String(match[2] || "").toUpperCase();
    if (STATE_ABBREVIATION_TO_NAME[stateToken]) return stateToken;
  }

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    if (new RegExp(`\\b${escapeRegex(stateName)}\\b`, "i").test(normalized)) {
      return abbr;
    }
  }

  return "";
}

function containsWrongLocalityPattern(text: string, requestedStateAbbr: string): boolean {
  const lower = text.toLowerCase();
  if (!WRONG_LOCALITY_PATTERN.test(lower)) return false;

  if (!requestedStateAbbr) return true;
  const explicitMentions = extractMentionedStateTokens(lower);
  if (explicitMentions.some((token) => token !== requestedStateAbbr)) {
    return true;
  }

  for (const [city, mappedState] of Object.entries(CITY_STATE_REJECT_MAP)) {
    if (mappedState === requestedStateAbbr) continue;
    if (new RegExp(`\\b${escapeRegex(city)}\\b`, "i").test(lower)) {
      return true;
    }
  }

  return false;
}

function buildDealIdentityTokens(
  deal: {
    businessName: string;
    sourceName: string;
    title: string;
    sourceUrl: string;
  },
  requestedContext: RequestedLocalityContext,
): string[] {
  const stopWords = new Set([
    "deal",
    "deals",
    "coupon",
    "coupons",
    "weekly",
    "ad",
    "sale",
    "savings",
    "offer",
    "offers",
    "local",
    "near",
    "best",
    "top",
    "store",
    "market",
    "grocery",
    "restaurant",
    "service",
    "event",
  ]);

  for (const token of String(requestedContext.requested_city || "").toLowerCase().split(/\s+/)) {
    if (token) stopWords.add(token);
  }
  if (requestedContext.requested_state_abbr) {
    stopWords.add(requestedContext.requested_state_abbr.toLowerCase());
  }

  const sourceHost = normalizeText(deal.sourceUrl).toLowerCase();
  const hostPrimaryToken = sourceHost
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/)[0]
    .split(".")
    .filter(Boolean)[0] || "";

  const rawTokens = `${deal.businessName} ${deal.sourceName} ${deal.title} ${hostPrimaryToken}`
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .map((part) => part.trim())
    .filter((part) => part.length >= 4 && !stopWords.has(part));

  return Array.from(new Set(rawTokens)).slice(0, 12);
}

function isLikelyGenericDirectoryWithoutLocalBusinessSignal(text: string, sourceUrl: string): boolean {
  const combined = `${text} ${sourceUrl}`.toLowerCase();
  const isDirectoryLike = GENERIC_DIRECTORY_TERMS.test(combined);
  const hasLocalBusinessSignal = /\bstore\b|\bmarket\b|\boutlet\b|\bgrocery\b|\brestaurant\b|\bcafe\b|\bdeli\b|\bpharmacy\b|\bhardware\b|\bauto\b|\bshop\b/i.test(combined);
  return isDirectoryLike && !hasLocalBusinessSignal;
}

function getTextForClassification(values: Array<string | undefined>): string {
  return values.filter(Boolean).join(" ").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeCityToken(value: string): string {
  return normalizeText(value)
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStateNameOrAbbreviation(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;

  if (STATE_NAME_TO_ABBREVIATION[normalized]) {
    return STATE_NAME_TO_ABBREVIATION[normalized];
  }

  const upper = normalized.toUpperCase();
  if (STATE_ABBREVIATION_TO_NAME[upper]) {
    return upper;
  }

  return undefined;
}

function extractMentionedStates(value: string): string[] {
  const mentioned = new Set<string>();
  const lower = value.toLowerCase();

  for (const [stateName, abbreviation] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const escapedName = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escapedName}\\b`, "i").test(lower)) {
      mentioned.add(abbreviation);
    }
  }

  for (const match of value.matchAll(/\b([A-Z]{2})\b/g)) {
    const abbreviation = normalizeStateNameOrAbbreviation(match[1]);
    if (abbreviation) {
      mentioned.add(abbreviation);
    }
  }

  return Array.from(mentioned);
}

function extractMentionedCities(value: string): string[] {
  const mentioned = new Set<string>();
  const cityPatterns = [
    /(?:^|[\s,;()])(?:in|near|around|at)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)*)/g,
    /([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)*)\s*,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/g,
  ];

  for (const pattern of cityPatterns) {
    for (const match of value.matchAll(pattern)) {
      const city = normalizeText(match[1]).replace(/\s+/g, " ");
      if (city && city.length >= 2) {
        mentioned.add(city);
      }
    }
  }

  return Array.from(mentioned);
}

function buildRequestedLocalityContext(input: {
  locationName: string;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  radiusMiles: number | null | undefined;
}): RequestedLocalityContext {
  const raw_location_name = normalizeText(input.locationName);
  const lower = raw_location_name.toLowerCase();
  const locationParts = raw_location_name
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const requested_city = normalizeCityToken(locationParts[0] || "");
  let requested_state_name = "";
  let requested_state_abbr = "";

  for (const part of locationParts) {
    const normalizedPart = part.toLowerCase();
    const directAbbr = normalizeStateNameOrAbbreviation(part);
    if (directAbbr) {
      requested_state_abbr = directAbbr;
      requested_state_name = STATE_ABBREVIATION_TO_NAME[directAbbr] || "";
      break;
    }

    for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
      if (new RegExp(`\\b${escapeRegex(stateName)}\\b`, "i").test(normalizedPart)) {
        requested_state_name = stateName;
        requested_state_abbr = abbr;
        break;
      }
    }
    if (requested_state_abbr) break;
  }

  return {
    raw_location_name,
    requested_city,
    requested_state_name,
    requested_state_abbr,
    requested_country: /\bunited states\b|\busa\b|\bus\b/i.test(lower) ? "united states" : "",
    latitude: Number.isFinite(input.latitude) ? Number(input.latitude) : 0,
    longitude: Number.isFinite(input.longitude) ? Number(input.longitude) : 0,
    radius_miles: Number.isFinite(input.radiusMiles) ? Number(input.radiusMiles) : DEFAULT_RADIUS_MILES,
  };
}

function extractCityStateMentions(text: string): Array<{ city: string; state: string }> {
  const mentions: Array<{ city: string; state: string }> = [];

  for (const match of text.matchAll(CITY_STATE_ABBR_PATTERN)) {
    mentions.push({ city: normalizeCityToken(match[1] || ""), state: String(match[2] || "").toUpperCase() });
  }

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const pattern = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?:\\s+[A-Z][A-Za-z.'-]+)*)\\s*,?\\s*${escapeRegex(stateName)}\\b`, "ig");
    for (const match of text.matchAll(pattern)) {
      mentions.push({ city: normalizeCityToken(match[1] || ""), state: abbr });
    }
  }

  return mentions;
}

function extractMentionedStateTokens(text: string): string[] {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();

  for (const [stateName, abbr] of Object.entries(STATE_NAME_TO_ABBREVIATION)) {
    const escaped = stateName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) tokens.add(abbr);
  }

  for (const match of text.matchAll(CITY_STATE_ABBR_PATTERN)) {
    tokens.add(String(match[2] || "").toUpperCase());
  }

  for (const match of text.matchAll(ADDRESS_STATE_ABBR_PATTERN)) {
    tokens.add(String(match[1] || "").toUpperCase());
  }

  return Array.from(tokens);
}

function isNationallyUsableKeyword(text: string): boolean {
  return /\bnationwide\b|\bonline\b|\bonline only\b|\ball stores\b|\ball locations\b|\bshipping\b|\bships to\b|\bnational\b|\bvalid online\b/i.test(text);
}

function isGenericDirectoryPage(text: string, sourceUrl: string): boolean {
  const combined = `${text} ${sourceUrl}`.toLowerCase();
  const hasDirectoryTerms = GENERIC_DIRECTORY_TERMS.test(combined);
  const hasDealSpecificSignal = /\bweekly ad\b|\bpromo code\b|\bbuy one\b|\bbogo\b|\bclearance\b|\bexpires\b|\bvalid through\b/i.test(combined);
  return hasDirectoryTerms && !hasDealSpecificSignal;
}

function isBroadNationalDealSite(urlValue: string): boolean {
  try {
    const host = new URL(urlValue).hostname.replace(/^www\./i, "").toLowerCase();
    return BROAD_NATIONAL_DEAL_SITES.some((site) => host === site || host.endsWith(`.${site}`));
  } catch {
    return false;
  }
}

function isLocationSpecificFromUrl(urlValue: string): boolean {
  const lower = normalizeText(urlValue).toLowerCase();
  if (!lower) return false;
  return /\/(?:city|store|stores|location|locations|deals|coupons)\//i.test(lower) || /\b(miami|orlando|tampa|jacksonville|york|columbia|charleston|dallas|houston|austin|san-antonio|los-angeles|san-diego|las-vegas|phoenix|new-york|chicago|atlanta|seattle|denver)\b/i.test(lower);
}

function mentionsKnownBadCityState(text: string, requestedState: string): { city: string; state: string } | null {
  const lower = text.toLowerCase();
  for (const [city, state] of Object.entries(CITY_STATE_REJECT_MAP)) {
    if (state === requestedState) continue;
    const cityPattern = new RegExp(`\\b${escapeRegex(city)}\\b`, "i");
    const stateName = (STATE_ABBREVIATION_TO_NAME[state] || "").toLowerCase();
    const statePattern = new RegExp(`\\b${escapeRegex(state)}\\b|\\b${escapeRegex(stateName)}\\b`, "i");
    if (cityPattern.test(lower) && statePattern.test(lower)) {
      return { city: normalizeCityToken(city), state };
    }
  }
  return null;
}

function classifyDealLocalityStrict(deal: Record<string, unknown>, requestedLocality: RequestedLocalityContext): LocalityClassification {
  const title = normalizeText(deal.display_title || deal.title || deal.product_name || deal.productName);
  const subtitle = normalizeText(deal.display_subtitle || deal.subtitle || deal.sale_terms);
  const saleTerms = normalizeText(deal.sale_terms || deal.display_subtitle || deal.subtitle);
  const businessName = normalizeText(deal.business_name || deal.store_name);
  const storeName = normalizeText(deal.store_name || deal.business_name);
  const sourceName = normalizeText(deal.source_name || deal.business_name || deal.store_name);
  const sourceUrl = normalizeText(deal.source_url || deal.deal_url);
  const dealUrl = normalizeText(deal.deal_url || deal.source_url);
  const combinedText = getTextForClassification([title, subtitle, saleTerms, businessName, storeName, sourceName, sourceUrl, dealUrl]);
  const requestedState = requestedLocality.requested_state_abbr;
  const requestedCity = normalizeCityToken(requestedLocality.requested_city);
  const mentionedStates = extractMentionedStateTokens(combinedText);
  const cityStateMentions = extractCityStateMentions(combinedText);
  const knownBadCityState = mentionsKnownBadCityState(combinedText, requestedState);
  const isNational = isNationallyUsableKeyword(combinedText);
  const isDirectoryLike = isGenericDirectoryPage(combinedText, sourceUrl);
  const sourceIsBroadNational = isBroadNationalDealSite(sourceUrl);
  const locationSpecificByUrl = isLocationSpecificFromUrl(sourceUrl) || isLocationSpecificFromUrl(dealUrl);
  const hasExplicitLocationSignal = cityStateMentions.length > 0 || Boolean(knownBadCityState);

  if (!sourceUrl) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: "missing_source_url",
      reason: "missing_source_url",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (requestedState && mentionedStates.some((state) => state !== requestedState)) {
    if (!(isNational && !hasExplicitLocationSignal && !locationSpecificByUrl)) {
      return {
        local_relevance_type: "nonlocal_reject",
        reject_reason: "wrong_state",
        reason: "wrong_state",
        isNationallyUsableOnlineDeal: false,
        isDirectoryLike,
        requested_state_abbr: requestedState,
        requested_city: requestedCity,
      };
    }
  }

  if (requestedState) {
    const wrongCityWithWrongState = cityStateMentions.find((mention) => {
      if (mention.state === requestedState) return false;
      if (!requestedCity) return true;
      return mention.city !== requestedCity;
    });
    if (wrongCityWithWrongState && !(isNational && !locationSpecificByUrl)) {
      return {
        local_relevance_type: "nonlocal_reject",
        reject_reason: requestedCity && wrongCityWithWrongState.city !== requestedCity ? "wrong_city" : "wrong_state",
        reason: requestedCity && wrongCityWithWrongState.city !== requestedCity ? "wrong_city" : "wrong_state",
        isNationallyUsableOnlineDeal: false,
        isDirectoryLike,
        requested_state_abbr: requestedState,
        requested_city: requestedCity,
      };
    }
  }

  if (knownBadCityState && !(isNational && !locationSpecificByUrl)) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: requestedCity && knownBadCityState.city !== requestedCity ? "wrong_city" : "wrong_state",
      reason: requestedCity && knownBadCityState.city !== requestedCity ? "wrong_city" : "wrong_state",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (isDirectoryLike && !hasExplicitLocationSignal && !(sourceIsBroadNational && !locationSpecificByUrl)) {
    return {
      local_relevance_type: "nonlocal_reject",
      reject_reason: "generic_directory",
      reason: "generic_directory",
      isNationallyUsableOnlineDeal: false,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  if (isNational && !hasExplicitLocationSignal && !locationSpecificByUrl) {
    return {
      local_relevance_type: "online_but_locally_usable",
      reason: "nationally_usable_online_offer",
      isNationallyUsableOnlineDeal: true,
      isDirectoryLike,
      requested_state_abbr: requestedState,
      requested_city: requestedCity,
    };
  }

  return {
    local_relevance_type: /restaurant|dining|takeout|delivery|pizza|burger|cafe|coffee|bistro|eatery|deli|bakery|bar|grill/i.test(combinedText)
      ? "local_restaurant_deal"
      : /service|repair|installation|cleaning|salon|spa|hvac|plumbing|auto service|tire|oil change|pet care|laundry/i.test(combinedText)
        ? "local_service_deal"
        : /event|concert|festival|ticket|admission|show|museum|zoo|aquarium|theme park|class|workshop|tour/i.test(combinedText)
          ? "local_event_deal"
          : /weekly ad|flyer|in-store|storewide|retail|grocery|supermarket|market|warehouse|outlet|coupon|sale|clearance|markdown|pickup|local coupon|near me|deal/i.test(combinedText)
            ? "local_store_deal"
            : "local_physical_deal",
    reason: "local_signal",
    isNationallyUsableOnlineDeal: false,
    isDirectoryLike,
    requested_state_abbr: requestedState,
    requested_city: requestedCity,
  };
}

function runLocalityGuardSelfTests(): void {
  const requestedLocality = buildRequestedLocalityContext({
    locationName: "Kailua-Kona, Hawaii, United States",
    latitude: 19.64,
    longitude: -155.9969,
    radiusMiles: 20,
  });
  const candidates = [
    "Miami, FL Deals, Coupons & Discounts",
    "Bargain City Grocery | York SC",
    "York, SC grocery deals",
    "Florida restaurant coupons",
    "Orlando weekly ad",
  ];

  const results = candidates.map((title) => {
    const classification = classifyDealLocalityStrict(
      {
        display_title: title,
        display_subtitle: title,
        sale_terms: title,
        business_name: "Synthetic",
        store_name: "Synthetic",
        source_name: "Synthetic",
        source_url: "https://example.com/deals",
        deal_url: "https://example.com/deals",
      },
      requestedLocality,
    );
    return {
      title,
      rejected: classification.local_relevance_type === "nonlocal_reject",
      reject_reason: classification.reject_reason || null,
    };
  });

  console.info("DISCOVER_LOCAL_DEALS_SELF_TEST", {
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
    all_rejected: results.every((row) => row.rejected),
    results,
  });
}

function classifyLocalRelevance(input: {
  locationName: string;
  title: string;
  snippet: string;
  sourceName: string;
  sourceUrl: string;
  dealUrl: string;
}): DealClassification {
  const combinedText = getTextForClassification([
    input.title,
    input.snippet,
    input.sourceName,
    input.sourceUrl,
    input.dealUrl,
  ]);
  const requestedLocality = buildRequestedLocalityContext({
    locationName: input.locationName,
    latitude: 0,
    longitude: 0,
    radiusMiles: DEFAULT_RADIUS_MILES,
  });
  const strictClassification = classifyDealLocalityStrict(
    {
      display_title: input.title,
      display_subtitle: input.snippet,
      business_name: input.sourceName,
      source_url: input.sourceUrl,
      deal_url: input.dealUrl,
      sale_terms: input.snippet,
      store_name: input.sourceName,
      source_name: input.sourceName,
    },
    requestedLocality,
  );

  return {
    localRelevanceType: strictClassification.local_relevance_type,
    reason: strictClassification.reason || (isNationallyUsableOnlineDeal(combinedText) ? "nationally_usable_online_offer" : "local_signal"),
    isClearlyNonLocal: strictClassification.local_relevance_type === "nonlocal_reject",
    isWeakGeneric: strictClassification.local_relevance_type === "nonlocal_reject" || strictClassification.isDirectoryLike,
    isNationallyUsableOnlineDeal: strictClassification.isNationallyUsableOnlineDeal,
  };
}

function isNationallyUsableOnlineDeal(value: string): boolean {
  return NATIONAL_ONLINE_DEAL_TERMS.some((pattern) => pattern.test(value));
}

async function verifyDealPlaceWithinRadius(
  deal: Record<string, unknown>,
  requestedContext: RequestedLocalityContext,
): Promise<RadiusVerificationResult> {
  const fallback: RadiusVerificationResult = {
    radius_verified: false,
    verified_latitude: null,
    verified_longitude: null,
    verified_place_name: null,
    verified_address: null,
    distance_miles: null,
    radius_reject_reason: "unverified_distance",
  };

  if (!GOOGLE_PLACES_API_KEY) {
    return { ...fallback, radius_reject_reason: "google_places_unconfigured" };
  }

  if (!Number.isFinite(requestedContext.latitude) || !Number.isFinite(requestedContext.longitude)) {
    return { ...fallback, radius_reject_reason: "missing_request_coordinates" };
  }

  const businessName = normalizeText(deal.business_name || deal.store_name || deal.source_name);
  const sourceName = normalizeText(deal.source_name || deal.store_name || deal.business_name);
  const title = normalizeText(deal.display_title || deal.title || deal.product_name || deal.productName);
  const subtitle = normalizeText(deal.display_subtitle || deal.subtitle || deal.sale_terms);
  const sourceUrl = normalizeText(deal.source_url || deal.deal_url);
  const combinedText = `${title} ${subtitle} ${businessName} ${sourceName} ${sourceUrl}`.trim();
  const requestedState = requestedContext.requested_state_abbr;
  const identityTokens = buildDealIdentityTokens(
    {
      businessName: businessName || "",
      sourceName: sourceName || "",
      title: title || "",
      sourceUrl: sourceUrl || "",
    },
    requestedContext,
  );

  if (!businessName && !sourceName && !title) {
    return { ...fallback, radius_reject_reason: "missing_business_identity" };
  }

  if (containsWrongLocalityPattern(combinedText, requestedState)) {
    return { ...fallback, radius_reject_reason: "wrong_city_or_state_pattern" };
  }

  if (isLikelyGenericDirectoryWithoutLocalBusinessSignal(combinedText, sourceUrl)) {
    return { ...fallback, radius_reject_reason: "generic_directory_unverified" };
  }

  const queryParts = [
    businessName || sourceName || title,
    requestedContext.requested_city,
    requestedContext.requested_state_abbr,
    "deal coupon weekly ad",
  ].filter(Boolean);
  const query = queryParts.join(" ").trim();

  if (!query) {
    return { ...fallback, radius_reject_reason: "empty_place_query" };
  }

  console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_START", {
    deal_id: String(deal.id || "").trim() || null,
    query_preview: truncate(query, 160),
    requested_city: requestedContext.requested_city,
    requested_state_abbr: requestedContext.requested_state_abbr,
    radius_miles: requestedContext.radius_miles,
  });

  try {
    const searchParams = new URLSearchParams({
      query,
      location: `${requestedContext.latitude},${requestedContext.longitude}`,
      region: "us",
      key: GOOGLE_PLACES_API_KEY,
    });

    if (requestedContext.radius_miles <= 31) {
      const radiusMeters = Math.floor(requestedContext.radius_miles * 1609.34);
      searchParams.set("radius", String(Math.max(1600, radiusMeters)));
    }

    const response = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?${searchParams.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "google_places_http_error",
        status: response.status,
      });
      return { ...fallback, radius_reject_reason: "google_places_http_error" };
    }

    const status = normalizeText((payload as Record<string, unknown>)?.status).toUpperCase();
    if (status && status !== "OK" && status !== "ZERO_RESULTS") {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "google_places_status_error",
        google_status: status,
      });
      return { ...fallback, radius_reject_reason: "google_places_status_error" };
    }

    const results = Array.isArray((payload as Record<string, unknown>)?.results)
      ? (payload as Record<string, unknown>).results as Array<Record<string, unknown>>
      : [];

    if (!results.length) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
        deal_id: String(deal.id || "").trim() || null,
        reason: "no_place_match",
      });
      return { ...fallback, radius_reject_reason: "no_place_match" };
    }

    let bestInRadius: RadiusVerificationResult | null = null;
    let sawWrongState = false;
    let sawDistanceOutsideRadius = false;
    let sawPlaceNameMismatch = false;

    for (const result of results.slice(0, 6)) {
      const geometry = (result.geometry || {}) as Record<string, unknown>;
      const location = (geometry.location || {}) as Record<string, unknown>;
      const verifiedLatitude = toFiniteNumber(location.lat);
      const verifiedLongitude = toFiniteNumber(location.lng);
      const formattedAddress = normalizeText(result.formatted_address);
      const placeName = normalizeText(result.name || businessName || sourceName || title);

      const distanceMiles = calculateDistanceMiles(
        requestedContext.latitude,
        requestedContext.longitude,
        Number(verifiedLatitude),
        Number(verifiedLongitude),
      );

      const placeStateAbbr = extractStateAbbrFromAddress(formattedAddress);
      if (requestedState && placeStateAbbr && placeStateAbbr !== requestedState) {
        sawWrongState = true;
        continue;
      }

      if (distanceMiles === null || !Number.isFinite(distanceMiles)) continue;

      if (identityTokens.length > 0) {
        const placeText = `${placeName} ${formattedAddress}`.toLowerCase();
        const overlap = identityTokens.filter((token) => placeText.includes(token));
        if (overlap.length === 0) {
          sawPlaceNameMismatch = true;
          continue;
        }
      }

      if (distanceMiles > requestedContext.radius_miles) {
        sawDistanceOutsideRadius = true;
        continue;
      }

      const candidate: RadiusVerificationResult = {
        radius_verified: true,
        verified_latitude: verifiedLatitude,
        verified_longitude: verifiedLongitude,
        verified_place_name: placeName || null,
        verified_address: formattedAddress || null,
        distance_miles: Number(distanceMiles.toFixed(2)),
        radius_reject_reason: null,
      };

      if (!bestInRadius || Number(candidate.distance_miles || Infinity) < Number(bestInRadius.distance_miles || Infinity)) {
        bestInRadius = candidate;
      }
    }

    if (bestInRadius) {
      console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_SUCCESS", {
        deal_id: String(deal.id || "").trim() || null,
        distance_miles: bestInRadius.distance_miles,
        verified_place_name: bestInRadius.verified_place_name,
      });
      return bestInRadius;
    }

    const rejectReason = sawWrongState
      ? "wrong_state"
      : sawDistanceOutsideRadius
        ? "out_of_radius"
        : sawPlaceNameMismatch
          ? "place_name_mismatch"
        : "unverified_distance";

    console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
      deal_id: String(deal.id || "").trim() || null,
      reason: rejectReason,
    });

    return { ...fallback, radius_reject_reason: rejectReason };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.info("DISCOVER_LOCAL_DEALS_RADIUS_VERIFICATION_FAILED", {
      deal_id: String(deal.id || "").trim() || null,
      reason: "google_places_request_failed",
      message,
    });
    return { ...fallback, radius_reject_reason: "google_places_request_failed" };
  }
}

function cleanPriceFields(deal: DealRecord): {
  deal: DealRecord;
  wasCleaned: boolean;
} {
  let wasCleaned = false;
  const cleanedDeal: DealRecord = { ...deal };

  const salePrice = typeof cleanedDeal.sale_price === "number" && cleanedDeal.sale_price > 0 ? Number(cleanedDeal.sale_price.toFixed(2)) : undefined;
  if (salePrice !== cleanedDeal.sale_price) {
    wasCleaned = true;
  }
  if (salePrice === undefined) {
    delete cleanedDeal.sale_price;
  } else {
    cleanedDeal.sale_price = salePrice;
  }

  const regularPrice = typeof cleanedDeal.regular_price === "number" && cleanedDeal.regular_price > 0 ? Number(cleanedDeal.regular_price.toFixed(2)) : undefined;
  if (regularPrice !== cleanedDeal.regular_price) {
    wasCleaned = true;
  }
  if (regularPrice === undefined) {
    delete cleanedDeal.regular_price;
  } else {
    cleanedDeal.regular_price = regularPrice;
  }

  const discountAmount = typeof cleanedDeal.discount_amount === "number" && cleanedDeal.discount_amount > 0 ? Number(cleanedDeal.discount_amount.toFixed(2)) : undefined;
  if (discountAmount !== cleanedDeal.discount_amount) {
    wasCleaned = true;
  }
  if (discountAmount === undefined) {
    delete cleanedDeal.discount_amount;
  } else {
    cleanedDeal.discount_amount = discountAmount;
  }

  const discountPercent = typeof cleanedDeal.discount_percent === "number" && cleanedDeal.discount_percent > 0 ? Number(cleanedDeal.discount_percent.toFixed(2)) : undefined;
  if (discountPercent !== cleanedDeal.discount_percent) {
    wasCleaned = true;
  }
  if (discountPercent === undefined) {
    delete cleanedDeal.discount_percent;
  } else {
    cleanedDeal.discount_percent = discountPercent;
  }

  if (cleanedDeal.sale_price && cleanedDeal.regular_price) {
    cleanedDeal.price_confidence = "high";
  } else if (cleanedDeal.sale_price || cleanedDeal.regular_price) {
    cleanedDeal.price_confidence = "medium";
  } else if (cleanedDeal.discount_amount || cleanedDeal.discount_percent) {
    cleanedDeal.price_confidence = "low";
  } else {
    cleanedDeal.price_confidence = "unknown";
  }

  return { deal: cleanedDeal, wasCleaned };
}

function buildDealDisplayMode(deal: DealRecord): DealDisplayMode {
  if ((deal.sale_price && deal.sale_price > 0) || (deal.regular_price && deal.regular_price > 0)) {
    return "priced_deal";
  }

  const combinedText = getTextForClassification([
    deal.display_title,
    deal.display_subtitle,
    deal.sale_terms,
    deal.source_name,
    deal.store_name,
    deal.business_name,
  ]);

  if (hasDealLanguage(combinedText)) {
    return "savings_varies";
  }

  return "view_offer";
}

function stripRetailCreativeFields(deal: DealRecord): DealRecord {
  const sourceThumbnailUrl = normalizeSerpUrl(deal.source_thumbnail_url || deal.thumbnail_url);
  const sourceImageUrl = normalizeSerpUrl(deal.source_image_url || deal.image_url);

  return {
    ...deal,
    source_thumbnail_url: sourceThumbnailUrl || undefined,
    source_image_url: sourceImageUrl || undefined,
    proof_photo_url: null,
    image_url: undefined,
    thumbnail_url: undefined,
  };
}

async function finalizeDealRecords(
  deals: DealRecord[],
  input: {
    locationName: string;
    latitude: number;
    longitude: number;
    radiusMiles: number;
  },
  limit: number,
): Promise<{
  deals: DealRecord[];
  summary: DealQualitySummary;
}> {
  console.info("DISCOVER_LOCAL_DEALS_CLASSIFICATION_START", {
    input_location_name: input.locationName,
    input_latitude: input.latitude,
    input_longitude: input.longitude,
    input_radius_miles: input.radiusMiles,
    candidate_count: deals.length,
  });

  const requestedLocality = buildRequestedLocalityContext(input);
  console.info("DISCOVER_LOCAL_DEALS_LOCALITY_CONTEXT", requestedLocality);

  const finalizedDeals: DealRecord[] = [];
  const countsByType: Record<string, number> = {};
  let rejectedWrongStateCount = 0;
  let rejectedWrongCityCount = 0;
  let rejectedGenericDirectoryCount = 0;
  let rejectedOutOfRadiusCount = 0;
  let rejectedUnverifiedDistanceCount = 0;
  let returnedRadiusVerifiedCount = 0;
  let returnedOnlineUsableCount = 0;
  let priceCleanedCount = 0;

  for (const rawDeal of deals) {
    if (finalizedDeals.length >= limit) break;

    const sourceUrl = normalizeSerpUrl(rawDeal.source_url || rawDeal.deal_url);
    const dealUrl = normalizeSerpUrl(rawDeal.deal_url || rawDeal.source_url);
    const title = stripHtml(normalizeText(rawDeal.display_title || rawDeal.product_name || rawDeal.store_name));
    const subtitle = stripHtml(normalizeText(rawDeal.display_subtitle || rawDeal.sale_terms));
    const sourceName = stripHtml(normalizeText(rawDeal.source_name || rawDeal.business_name || rawDeal.store_name));
    const combinedText = `${title} ${subtitle} ${sourceName} ${sourceUrl} ${dealUrl}`.trim();

    if (!sourceUrl || !dealUrl) {
      rejectedGenericDirectoryCount += 1;
      console.info("DISCOVER_LOCAL_DEALS_REJECT_WEAK_GENERIC", {
        id: rawDeal.id,
        reason: "missing_source_url",
        title,
      });
      continue;
    }

    const classification = classifyLocalRelevance({
      locationName: input.locationName,
      title,
      snippet: subtitle,
      sourceName,
      sourceUrl,
      dealUrl,
    });

    if (classification.localRelevanceType === "nonlocal_reject") {
      if (classification.reason === "wrong_state") {
        rejectedWrongStateCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_WRONG_STATE_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      } else if (classification.reason === "wrong_city") {
        rejectedWrongCityCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_WRONG_CITY_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      } else {
        rejectedGenericDirectoryCount += 1;
        console.info("DISCOVER_LOCAL_DEALS_GENERIC_DIRECTORY_REJECT", {
          id: rawDeal.id,
          title,
          source_url: sourceUrl,
        });
      }
      console.info("DISCOVER_LOCAL_DEALS_REJECT_NONLOCAL", {
        id: rawDeal.id,
        reason: classification.reason,
        title,
        source_url: sourceUrl,
      });
      continue;
    }

    console.info("DISCOVER_LOCAL_DEALS_LOCALITY_GUARD_PASSED", {
      id: rawDeal.id,
      title,
      source_url: sourceUrl,
      local_relevance_type: classification.localRelevanceType,
    });

    const cleanedPrices = cleanPriceFields({
      ...rawDeal,
      source_url: sourceUrl,
      deal_url: dealUrl,
      display_title: title || rawDeal.display_title,
      display_subtitle: subtitle || rawDeal.display_subtitle,
      source_name: sourceName || rawDeal.source_name,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: buildDealDisplayMode(rawDeal),
      price_confidence: rawDeal.price_confidence || "unknown",
      proof_photo_url: rawDeal.deal_feed_source === "app_identified" ? null : rawDeal.proof_photo_url || null,
    });

    const priceCleanedDeal = cleanedPrices.deal;
    const normalizedDeal = stripRetailCreativeFields({
      ...priceCleanedDeal,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: buildDealDisplayMode(priceCleanedDeal),
      proof_photo_url: rawDeal.deal_feed_source === "app_identified" ? null : priceCleanedDeal.proof_photo_url || null,
    });

    const isLocalPhysicalDeal = isLocalPhysicalRelevanceType(classification.localRelevanceType);
    const isOnlineLocallyUsable = classification.localRelevanceType === "online_but_locally_usable";

    let radiusVerification: RadiusVerificationResult = {
      radius_verified: false,
      verified_latitude: null,
      verified_longitude: null,
      verified_place_name: null,
      verified_address: null,
      distance_miles: null,
      radius_reject_reason: null,
    };

    let proximityLabel = "";

    if (isLocalPhysicalDeal) {
      radiusVerification = await verifyDealPlaceWithinRadius(
        {
          ...normalizedDeal,
          local_relevance_type: classification.localRelevanceType,
        },
        requestedLocality,
      );

      if (!radiusVerification.radius_verified) {
        const rejectReason = String(radiusVerification.radius_reject_reason || "unverified_distance");
        if (rejectReason === "wrong_state") {
          rejectedWrongStateCount += 1;
        } else if (rejectReason === "wrong_city") {
          rejectedWrongCityCount += 1;
        } else if (rejectReason === "out_of_radius") {
          rejectedOutOfRadiusCount += 1;
          console.info("DISCOVER_LOCAL_DEALS_REJECT_OUT_OF_RADIUS", {
            id: rawDeal.id,
            title,
            source_url: sourceUrl,
            radius_reject_reason: rejectReason,
          });
        } else {
          rejectedUnverifiedDistanceCount += 1;
          console.info("DISCOVER_LOCAL_DEALS_REJECT_UNVERIFIED_DISTANCE", {
            id: rawDeal.id,
            title,
            source_url: sourceUrl,
            radius_reject_reason: rejectReason,
          });
        }
        continue;
      }

      returnedRadiusVerifiedCount += 1;
      proximityLabel = `Within ${Number(radiusVerification.distance_miles || 0).toFixed(1)} mi`;
    } else if (isOnlineLocallyUsable) {
      if (containsWrongLocalityPattern(combinedText, requestedLocality.requested_state_abbr)) {
        rejectedWrongStateCount += 1;
        continue;
      }
      returnedOnlineUsableCount += 1;
      proximityLabel = "Online / usable locally";
    }

    if (cleanedPrices.wasCleaned) {
      priceCleanedCount += 1;
      console.info("DISCOVER_LOCAL_DEALS_PRICE_CLEANED", {
        id: normalizedDeal.id,
        title: normalizedDeal.display_title,
        source_url: normalizedDeal.source_url,
      });
    }

    finalizedDeals.push({
      ...normalizedDeal,
      local_relevance_type: classification.localRelevanceType,
      radius_verified: isLocalPhysicalDeal ? true : false,
      distance_miles: isLocalPhysicalDeal ? radiusVerification.distance_miles : null,
      verified_latitude: isLocalPhysicalDeal ? radiusVerification.verified_latitude : null,
      verified_longitude: isLocalPhysicalDeal ? radiusVerification.verified_longitude : null,
      verified_place_name: isLocalPhysicalDeal ? radiusVerification.verified_place_name : null,
      verified_address: isLocalPhysicalDeal ? radiusVerification.verified_address : null,
      proximity_label: proximityLabel || (isOnlineLocallyUsable ? "Online / usable locally" : ""),
      radius_reject_reason: null,
      deal_display_mode: buildDealDisplayMode(normalizedDeal),
      price_confidence: normalizedDeal.price_confidence || cleanedPrices.deal.price_confidence || "unknown",
      proof_photo_url: null,
      deal_feed_source: "app_identified",
      status: "needs_confirmation",
    });

    countsByType[classification.localRelevanceType] = (countsByType[classification.localRelevanceType] || 0) + 1;
    console.info("DISCOVER_LOCAL_DEALS_CLASSIFIED", {
      id: normalizedDeal.id,
      title: normalizedDeal.display_title,
      source_url: normalizedDeal.source_url,
      local_relevance_type: classification.localRelevanceType,
      deal_display_mode: normalizedDeal.deal_display_mode,
      price_confidence: normalizedDeal.price_confidence,
    });

    if (classification.localRelevanceType === "online_but_locally_usable") {
      console.info("DISCOVER_LOCAL_DEALS_ONLINE_LOCALLY_USABLE", {
        id: normalizedDeal.id,
        title: normalizedDeal.display_title,
        source_url: normalizedDeal.source_url,
      });
    }
  }

  console.info("DISCOVER_LOCAL_DEALS_FINAL_QUALITY_COUNTS", {
    total_candidates: deals.length,
    returned_count: finalizedDeals.length,
    rejected_wrong_state_count: rejectedWrongStateCount,
    rejected_wrong_city_count: rejectedWrongCityCount,
    rejected_generic_count: rejectedGenericDirectoryCount,
    rejected_out_of_radius_count: rejectedOutOfRadiusCount,
    rejected_unverified_distance_count: rejectedUnverifiedDistanceCount,
    returned_radius_verified_count: returnedRadiusVerifiedCount,
    returned_online_usable_count: returnedOnlineUsableCount,
    price_cleaned_count: priceCleanedCount,
    returned_by_local_relevance_type: countsByType,
    requested_radius_miles: requestedLocality.radius_miles,
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
  });

  const summary: DealQualitySummary = {
    total_candidates: deals.length,
    returned_count: finalizedDeals.length,
    rejected_wrong_state_count: rejectedWrongStateCount,
    rejected_wrong_city_count: rejectedWrongCityCount,
    rejected_generic_count: rejectedGenericDirectoryCount,
    rejected_out_of_radius_count: rejectedOutOfRadiusCount,
    rejected_unverified_distance_count: rejectedUnverifiedDistanceCount,
    returned_radius_verified_count: returnedRadiusVerifiedCount,
    returned_online_usable_count: returnedOnlineUsableCount,
    returned_by_local_relevance_type: countsByType,
    requested_radius_miles: requestedLocality.radius_miles,
    requested_state_abbr: requestedLocality.requested_state_abbr,
    requested_city: requestedLocality.requested_city,
  };

  console.info("DISCOVER_LOCAL_DEALS_QUALITY_SUMMARY", summary);
  console.info("DISCOVER_LOCAL_DEALS_RADIUS_QUALITY_SUMMARY", summary);

  return {
    deals: dedupeDeals(finalizedDeals, limit),
    summary,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
}

function successResponse(payload: Record<string, unknown>): Response {
  return jsonResponse({ success: true, ...payload }, 200);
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

function normalizeText(value: unknown): string {
  return String(value || "").trim();
}

function getHostnameFromUrlSafe(url: string | null | undefined): string | null {
  const normalizedUrl = normalizeText(url);
  if (!normalizedUrl) return null;

  try {
    const parsed = new URL(normalizedUrl);
    return normalizeText(parsed.hostname).toLowerCase().replace(/\.+$/g, "") || null;
  } catch {
    return null;
  }
}

function isAllowedDealBrainFetchProbeDomain(url: string | null | undefined): boolean {
  const normalizedUrl = normalizeText(url);
  if (!normalizedUrl) return false;

  try {
    const parsed = new URL(normalizedUrl);
    const protocol = normalizeText(parsed.protocol).toLowerCase();
    if (!protocol || (protocol !== "http:" && protocol !== "https:")) return false;

    const hostname = normalizeText(parsed.hostname).toLowerCase().replace(/\.+$/g, "");
    if (!hostname) return false;
    if (hostname === "localhost") return false;
    if (hostname.endsWith(".local")) return false;
    if (hostname.endsWith(".internal")) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return false;

    return true;
  } catch {
    return false;
  }
}

function normalizeDomainLabel(value: unknown): string {
  return normalizeText(value).toLowerCase().replace(/^www\./, "").replace(/\.+$/g, "");
}

function isDomainFamilyMatch(hostname: string | null | undefined, rootDomain: string | null | undefined): boolean {
  const normalizedHost = normalizeDomainLabel(hostname);
  const normalizedRoot = normalizeDomainLabel(rootDomain);
  if (!normalizedHost || !normalizedRoot) return false;
  return normalizedHost === normalizedRoot || normalizedHost.endsWith(`.${normalizedRoot}`);
}

function incrementCounterMap(map: Record<string, number>, key: string | null | undefined): void {
  const normalizedKey = normalizeText(key);
  if (!normalizedKey) return;
  map[normalizedKey] = (map[normalizedKey] || 0) + 1;
}

function incrementNestedCounterMap(
  map: Record<string, Record<string, number>>,
  key: string | null | undefined,
  nestedKey: string | null | undefined,
): void {
  const normalizedKey = normalizeText(key);
  const normalizedNestedKey = normalizeText(nestedKey);
  if (!normalizedKey || !normalizedNestedKey) return;
  if (!map[normalizedKey]) map[normalizedKey] = {};
  map[normalizedKey][normalizedNestedKey] = (map[normalizedKey][normalizedNestedKey] || 0) + 1;
}

type DealBrainFetchStageOutcome =
  | "connected"
  | "tls"
  | "request_sent"
  | "response_received"
  | "redirect_blocked"
  | "blocked_shell_response"
  | "empty_shell_response"
  | "parsed_visible_text"
  | "parsed_embedded_json"
  | "parsed_json_ld"
  | "parsed_structured_payload"
  | "network_failure"
  | "timeout"
  | "unsupported_content_type";

function incrementDomainPathFailureSummary(
  map: Record<string, Record<string, { failure_status_counts: Record<string, number>; fetch_stage_outcome_counts: Record<string, number> }>>,
  domain: string | null | undefined,
  urlPath: string | null | undefined,
  failureStatus: string | null | undefined,
  fetchStageOutcome: DealBrainFetchStageOutcome,
): void {
  const normalizedDomain = normalizeText(domain) || "unknown_domain";
  const normalizedPath = normalizeText(urlPath) || "/";
  const normalizedFailureStatus = normalizeText(failureStatus);
  const failureLikeOutcomes = [
    "redirect_blocked",
    "blocked_shell_response",
    "empty_shell_response",
    "network_failure",
    "timeout",
    "unsupported_content_type",
  ];
  const isFailureLikeOutcome = failureLikeOutcomes.includes(fetchStageOutcome);
  if (!normalizedFailureStatus && !isFailureLikeOutcome) return;

  if (!map[normalizedDomain]) {
    map[normalizedDomain] = {};
  }
  if (!map[normalizedDomain][normalizedPath]) {
    map[normalizedDomain][normalizedPath] = {
      failure_status_counts: {},
      fetch_stage_outcome_counts: {},
    };
  }

  incrementCounterMap(map[normalizedDomain][normalizedPath].fetch_stage_outcome_counts, fetchStageOutcome);
  incrementCounterMap(map[normalizedDomain][normalizedPath].failure_status_counts, normalizedFailureStatus || "none");
}

function normalizeDealBrainPlannedUrl(url: string | null | undefined): string | null {
  const normalizedUrl = normalizeText(url);
  if (!normalizedUrl) return null;

  try {
    const parsed = new URL(normalizedUrl);
    if (!isAllowedDealBrainFetchProbeDomain(parsed.toString())) return null;

    const protocol = normalizeText(parsed.protocol).toLowerCase();
    const hostname = normalizeDomainLabel(parsed.hostname);
    if (!hostname || (protocol !== "http:" && protocol !== "https:")) return null;

    const pathname = normalizeText(parsed.pathname || "/").replace(/\/+/g, "/");
    const normalizedPath = pathname === "/" ? "/" : pathname.replace(/\/+$/g, "") || "/";
    const search = normalizeText(parsed.search || "");
    return `${protocol}//${hostname}${normalizedPath}${search}`;
  } catch {
    return null;
  }
}

function classifyDealBrainFetchFailureStatus(responseStatus: number | null, error: unknown, context?: string): string {
  const normalizedContext = normalizeText(context).toLowerCase();
  if (normalizedContext.includes("timeout")) return "timeout";
  if (normalizedContext.includes("tls") || normalizedContext.includes("certificate")) return "tls_or_certificate_failure";
  if (normalizedContext.includes("dns") || normalizedContext.includes("network")) return "dns_or_network_failure";
  if (normalizedContext.includes("redirect")) return "redirect_block";
  if (normalizedContext.includes("blocked") || normalizedContext.includes("private")) return "blocked_private_page_response";
  if (normalizedContext.includes("unsupported_content_type")) return "unsupported_content_type";
  if (normalizedContext) return normalizedContext;

  if (Number.isFinite(Number(responseStatus))) {
    const normalizedStatus = Number(responseStatus);
    if (normalizedStatus <= 0) return "blocked_private_page_response";
    return `http_${normalizedStatus}`;
  }

  const message = normalizeText(error instanceof Error ? error.message : String(error)).toLowerCase();
  if (message.includes("timeout") || message.includes("aborted")) return "timeout";
  if (
    message.includes("dns") ||
    message.includes("getaddrinfo") ||
    message.includes("enotfound") ||
    message.includes("network") ||
    message.includes("failed to fetch")
  ) {
    return "dns_or_network_failure";
  }
  if (
    message.includes("tls") ||
    message.includes("ssl") ||
    message.includes("certificate") ||
    message.includes("self-signed")
  ) {
    return "tls_or_certificate_failure";
  }
  if (message.includes("redirect")) return "redirect_block";
  if (message.includes("private") || message.includes("login") || message.includes("access denied")) {
    return "blocked_private_page_response";
  }
  if (message.includes("empty") && message.includes("body")) return "empty_response_body";
  if (message.includes("fetch") || message.includes("typeerror")) return "fetch_exception";
  return "unknown_network_failure";
}

function buildDealBrainFetchHeaders(): Record<string, string> {
  return {
    Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.4",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "User-Agent": "ShelfProofDealBrainFetch/106K (+https://shelfproof.app)",
  };
}

function shouldRetryDealBrainFailureStatus(failureStatus: string): boolean {
  return [
    "timeout",
    "dns_or_network_failure",
    "tls_or_certificate_failure",
    "fetch_exception",
    "unknown_network_failure",
    "empty_response_body",
  ].includes(normalizeText(failureStatus));
}

async function waitForDealBrainRetryBackoff(retryIndex: number): Promise<void> {
  const safeRetryIndex = Math.max(1, Number(retryIndex) || 1);
  const delayMs = DEAL_BRAIN_SOURCE_FETCH_RETRY_BACKOFF_MS * safeRetryIndex;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

function isLikelyBlockedPrivatePageResponse(text: string): boolean {
  const lower = normalizeText(text).toLowerCase();
  if (!lower) return false;
  return /(sign in|login|log in|create account|access denied|forbidden|human verification|captcha|account required|private page)/i
    .test(lower);
}

function isHebOrKrogerDomain(domain: string): boolean {
  const normalized = normalizeDomainLabel(domain);
  return isDomainFamilyMatch(normalized, "heb.com") || isDomainFamilyMatch(normalized, "kroger.com");
}

function hasLikelyBlockedShellMarkers(text: string): boolean {
  const lower = normalizeText(text).toLowerCase();
  if (!lower) return false;
  return /(enable javascript|access denied|forbidden|captcha|bot detection|human verification|request blocked|unauthorized)/i.test(lower);
}

function collectDealBrainJsonStrings(value: unknown, target: string[], depth = 0): void {
  if (depth > 5 || target.length >= 400) return;
  if (typeof value === "string") {
    const normalized = normalizeText(value);
    if (normalized.length >= 3 && normalized.length <= 240 && /[a-zA-Z]/.test(normalized)) {
      target.push(normalized);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 120)) {
      collectDealBrainJsonStrings(item, target, depth + 1);
      if (target.length >= 400) return;
    }
    return;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 160);
    for (const [_key, nestedValue] of entries) {
      collectDealBrainJsonStrings(nestedValue, target, depth + 1);
      if (target.length >= 400) return;
    }
  }
}

function extractJsonLikePayloadCandidates(scriptBody: string): string[] {
  const candidates = new Set<string>();
  const trimmed = normalizeText(scriptBody);
  if (!trimmed) return [];

  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    candidates.add(trimmed);
  }

  const assignmentPatterns = [
    /__NEXT_DATA__\s*=\s*(\{[\s\S]*\})\s*;?/i,
    /__NUXT__\s*=\s*(\{[\s\S]*\})\s*;?/i,
    /__PRELOADED_STATE__\s*=\s*(\{[\s\S]*\})\s*;?/i,
    /window\.__APOLLO_STATE__\s*=\s*(\{[\s\S]*\})\s*;?/i,
  ];

  for (const pattern of assignmentPatterns) {
    const match = scriptBody.match(pattern);
    if (match && normalizeText(match[1])) {
      candidates.add(normalizeText(match[1]));
    }
  }

  return Array.from(candidates).filter((candidate) => candidate.length <= 180_000);
}

function extractJsonLdPayloadText(rawHtml: string): string {
  const collectedText: string[] = [];
  const jsonLdMatches = rawHtml.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const match of jsonLdMatches) {
    const scriptBody = String(match[1] || "");
    if (!scriptBody || scriptBody.length > 220_000) continue;
    const jsonCandidates = extractJsonLikePayloadCandidates(scriptBody);
    for (const candidate of jsonCandidates) {
      try {
        const parsed = JSON.parse(candidate);
        collectDealBrainJsonStrings(parsed, collectedText);
      } catch {
        // Ignore malformed JSON-LD snippets.
      }
      if (collectedText.length >= 400) break;
    }
    if (collectedText.length >= 400) break;
  }

  if (collectedText.length === 0) return "";
  return sanitizeDealBrainProbePreview(collectedText.join(" "), SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS * 3);
}

function extractEmbeddedScriptPayloadText(rawHtml: string, domain: string): string {
  const shouldInspect =
    isHebOrKrogerDomain(domain) ||
    /(__NEXT_DATA__|__NUXT__|__PRELOADED_STATE__|__APOLLO_STATE__|application\/json|hydration|hydrate)/i.test(rawHtml);
  if (!shouldInspect) return "";

  const collectedText: string[] = [];
  const scriptMatches = rawHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
  for (const match of scriptMatches) {
    const scriptAttrs = normalizeText(match[1] || "").toLowerCase();
    if (scriptAttrs.includes("application/ld+json")) continue;
    const scriptBody = String(match[2] || "");
    if (!scriptBody || scriptBody.length > 220_000) continue;
    const jsonCandidates = extractJsonLikePayloadCandidates(scriptBody);
    for (const candidate of jsonCandidates) {
      try {
        const parsed = JSON.parse(candidate);
        collectDealBrainJsonStrings(parsed, collectedText);
      } catch {
        // ignore malformed embedded JSON candidates
      }
      if (collectedText.length >= 400) break;
    }
    if (collectedText.length >= 400) break;
  }

  if (collectedText.length === 0) return "";
  return sanitizeDealBrainProbePreview(collectedText.join(" "), SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS * 3);
}

function getUrlPathSafe(urlValue: string): string {
  try {
    const parsed = new URL(urlValue);
    return normalizeText(parsed.pathname || "/") || "/";
  } catch {
    return "/";
  }
}

function buildDealBrainParserInput(rawBody: string, domain: string): {
  previewText: string;
  rawContentLength: number;
  visibleTextLength: number;
  sanitizedPreviewLength: number;
  emptyPreviewReason: string | null;
  blockedPrivatePageStyle: boolean;
  jsShellPageDetected: boolean;
  blockedShellResponseDetected: boolean;
  emptyShellResponseDetected: boolean;
  extractedScriptTextLength: number;
  extractedJsonLdTextLength: number;
  extractedStructuredPayloadLength: number;
} {
  const rawContentLength = String(rawBody || "").length;
  const visibleText = sanitizeDealBrainProbePreview(rawBody, SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS * 3);
  const visibleTextLength = visibleText.length;
  const extractedScriptText = extractEmbeddedScriptPayloadText(rawBody, domain);
  const extractedJsonLdText = extractJsonLdPayloadText(rawBody);
  const extractedScriptTextLength = extractedScriptText.length;
  const extractedJsonLdTextLength = extractedJsonLdText.length;
  const extractedStructuredPayloadLength = extractedScriptTextLength + extractedJsonLdTextLength;
  const combined = `${visibleText} ${extractedScriptText} ${extractedJsonLdText}`.trim();
  const previewText = sanitizeDealBrainProbePreview(combined, SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS);
  const sanitizedPreviewLength = previewText.length;

  const veryShortHtmlShell =
    rawContentLength > 0 &&
    rawContentLength <= DEAL_BRAIN_EMPTY_SHELL_RAW_HTML_MAX_CHARS &&
    /<(html|head|body|script)\b/i.test(rawBody);
  const jsShellPageDetected =
    visibleTextLength <= 60 &&
    /<script\b/i.test(rawBody) &&
    /(__next|__nuxt|webpack|hydrate|hydration|application\/json|preloaded_state|apollo)/i.test(rawBody);
  const blockedPrivatePageStyle = isLikelyBlockedPrivatePageResponse(`${visibleText} ${extractedScriptText} ${extractedJsonLdText}`);
  const blockedShellResponseDetected =
    sanitizedPreviewLength === 0 &&
    veryShortHtmlShell &&
    (blockedPrivatePageStyle || hasLikelyBlockedShellMarkers(rawBody));
  const emptyShellResponseDetected =
    sanitizedPreviewLength === 0 &&
    veryShortHtmlShell &&
    extractedStructuredPayloadLength === 0 &&
    !blockedShellResponseDetected;

  let emptyPreviewReason: string | null = null;
  if (rawContentLength === 0) {
    emptyPreviewReason = "empty_response_body";
  } else if (blockedShellResponseDetected) {
    emptyPreviewReason = "blocked_shell_response";
  } else if (emptyShellResponseDetected) {
    emptyPreviewReason = "empty_shell_response";
  } else if (blockedPrivatePageStyle && sanitizedPreviewLength === 0) {
    emptyPreviewReason = "blocked_private_page_response";
  } else if (jsShellPageDetected && extractedStructuredPayloadLength === 0 && sanitizedPreviewLength === 0) {
    emptyPreviewReason = "js_shell_without_extractable_payload";
  } else if (sanitizedPreviewLength === 0) {
    emptyPreviewReason = "empty_preview_after_sanitize";
  }

  return {
    previewText,
    rawContentLength,
    visibleTextLength,
    sanitizedPreviewLength,
    emptyPreviewReason,
    blockedPrivatePageStyle,
    jsShellPageDetected,
    blockedShellResponseDetected,
    emptyShellResponseDetected,
    extractedScriptTextLength,
    extractedJsonLdTextLength,
    extractedStructuredPayloadLength,
  };
}

function normalizeDealBrainStoreNameForFamilyMatch(value: unknown): string {
  return normalizeText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function resolveDealBrainSourceFamilyMatch(source: {
  source_name?: string | null;
  store_name?: string | null;
  source_domain?: string | null;
  source_url?: string | null;
  deal_url?: string | null;
}): {
  family_key: string;
  display_name: string;
  source_type: string;
  notes: string | null;
  matched: boolean;
  matched_by: "domain" | "alias" | "none";
  known_domains: string[];
  preferred_deal_paths: string[];
  fallback_deal_paths: string[];
} {
  const sourceName = normalizeDealBrainStoreNameForFamilyMatch(source.source_name);
  const storeName = normalizeDealBrainStoreNameForFamilyMatch(source.store_name);
  const sourceDomain = normalizeDomainLabel(
    source.source_domain || getHostnameFromUrlSafe(source.source_url || source.deal_url),
  );
  for (const family of DEAL_BRAIN_GROCERY_SOURCE_FAMILY_REGISTRY) {
    const domainMatched = family.known_domains.some((knownDomain) =>
      sourceDomain && isDomainFamilyMatch(sourceDomain, knownDomain)
    );
    if (domainMatched) {
      return {
        family_key: family.family_key,
        display_name: family.display_name,
        source_type: family.source_type,
        notes: family.notes || null,
        matched: true,
        matched_by: "domain",
        known_domains: [...family.known_domains],
        preferred_deal_paths: [...family.preferred_deal_paths],
        fallback_deal_paths: [...family.fallback_deal_paths],
      };
    }

    const aliasMatched = family.store_name_patterns.some((pattern) => {
      const normalizedPattern = normalizeDealBrainStoreNameForFamilyMatch(pattern);
      if (!normalizedPattern) return false;
      return sourceName.includes(normalizedPattern) || storeName.includes(normalizedPattern);
    });
    if (aliasMatched) {
      return {
        family_key: family.family_key,
        display_name: family.display_name,
        source_type: family.source_type,
        notes: family.notes || null,
        matched: true,
        matched_by: "alias",
        known_domains: [...family.known_domains],
        preferred_deal_paths: [...family.preferred_deal_paths],
        fallback_deal_paths: [...family.fallback_deal_paths],
      };
    }
  }

  return {
    family_key: "local_independent_or_unknown",
    display_name: "Local Independent / Unknown Grocery",
    source_type: "grocery",
    notes: "unmatched family; attempt only known provided website/origin",
    matched: false,
    matched_by: "none",
    known_domains: [],
    preferred_deal_paths: [],
    fallback_deal_paths: [...DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS],
  };
}

function buildDealBrainPlannedUrlsForSource(source: DealBrainLocalSourceCandidate): {
  sourceFamily: string;
  sourceFamilyDisplayName: string;
  sourceFamilyMatched: boolean;
  sourceType: string;
  familyMatchMethod: "domain" | "alias" | "none";
  hasKnownWebsite: boolean;
  missingWebsite: boolean;
  plannedUrls: string[];
} {
  const knownSourceUrl = normalizeDealBrainPlannedUrl(safeUrlFromUnknown(source.source_url));
  const knownDealUrl = normalizeDealBrainPlannedUrl(safeUrlFromUnknown(source.deal_url));
  const expectedDomain = normalizeDomainLabel(source.source_domain || getHostnameFromUrlSafe(knownSourceUrl || knownDealUrl));
  const familyMatch = resolveDealBrainSourceFamilyMatch({
    source_name: source.source_name,
    store_name: source.store_name,
    source_domain: expectedDomain,
    source_url: knownSourceUrl,
    deal_url: knownDealUrl,
  });

  const seedOrigins: string[] = [];
  const pushSeedOrigin = (value: string | null | undefined) => {
    const normalizedValue = normalizeText(value);
    if (!normalizedValue) return;

    try {
      const parsed = new URL(normalizedValue);
      const originUrl = `${normalizeText(parsed.protocol).toLowerCase()}//${normalizeDomainLabel(parsed.hostname)}`;
      if (!isAllowedDealBrainFetchProbeDomain(originUrl)) return;
      if (seedOrigins.includes(originUrl)) return;
      seedOrigins.push(originUrl);
    } catch {
      // Ignore malformed origin candidates.
    }
  };

  pushSeedOrigin(knownSourceUrl);
  pushSeedOrigin(knownDealUrl);
  if (expectedDomain) {
    pushSeedOrigin(`https://${expectedDomain}`);
  } else if (familyMatch.matched && familyMatch.known_domains.length > 0) {
    pushSeedOrigin(`https://${familyMatch.known_domains[0]}`);
  }

  const plannedUrls: string[] = [];
  const plannedUrlSet = new Set<string>();

  const pushPlannedUrl = (url: string | null | undefined) => {
    const normalized = normalizeDealBrainPlannedUrl(url);
    if (!normalized || plannedUrlSet.has(normalized)) return;
    plannedUrlSet.add(normalized);
    plannedUrls.push(normalized);
  };

  // Explicit request/source URLs always run first.
  pushPlannedUrl(knownSourceUrl);
  pushPlannedUrl(knownDealUrl);

  const familyPaths = familyMatch.preferred_deal_paths;
  for (const origin of seedOrigins) {
    for (const path of familyPaths) {
      pushPlannedUrl(`${origin}${path}`);
    }
  }

  for (const origin of seedOrigins) {
    for (const path of familyMatch.fallback_deal_paths) {
      pushPlannedUrl(`${origin}${path}`);
    }
  }

  for (const origin of seedOrigins) {
    for (const path of DEAL_BRAIN_SOURCE_FETCH_INFERRED_PATHS) {
      pushPlannedUrl(`${origin}${path}`);
    }
  }

  const hasKnownWebsite = Boolean(knownSourceUrl || knownDealUrl || expectedDomain || seedOrigins.length > 0);
  const missingWebsite = !hasKnownWebsite;

  return {
    sourceFamily: familyMatch.family_key,
    sourceFamilyDisplayName: familyMatch.display_name,
    sourceFamilyMatched: familyMatch.matched,
    sourceType: familyMatch.source_type,
    familyMatchMethod: familyMatch.matched_by,
    hasKnownWebsite,
    missingWebsite,
    plannedUrls: plannedUrls.slice(0, DEAL_BRAIN_SOURCE_FETCH_MAX_URLS_PER_SOURCE),
  };
}

function inferDealBrainSourceCandidateFromStoreHint(storeName: string): DealBrainLocalSourceCandidate {
  const normalizedStoreName = normalizeText(storeName);
  const familyMatch = resolveDealBrainSourceFamilyMatch({
    source_name: normalizedStoreName,
    store_name: normalizedStoreName,
    source_domain: null,
    source_url: null,
    deal_url: null,
  });
  const preferredDomain = familyMatch.known_domains.length > 0 ? familyMatch.known_domains[0] : "";
  const inferredSourceUrl = preferredDomain ? safeUrlFromUnknown(`https://${preferredDomain}`) : null;

  return {
    source_name: normalizedStoreName,
    store_name: normalizedStoreName,
    source_url: inferredSourceUrl,
    deal_url: null,
    source_domain: preferredDomain || null,
    city: null,
    state: null,
    distance_miles: null,
    radius_verified: false,
    local_relevance_type: "online_but_locally_usable",
    discovery_origin: familyMatch.matched ? "family_inferred_store_hint" : "store_hint_unmatched",
  };
}

function safeUrlFromUnknown(value: unknown): string | null {
  const normalized = normalizeText(value);
  if (!normalized) return null;
  if (!isAllowedDealBrainFetchProbeDomain(normalized)) return null;
  return normalized;
}

function toObjectRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function sanitizeDealBrainProbePreview(text: string, maxLength = 1200): string {
  const safeMaxLength = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : 1200;
  const strippedBlocks = String(text || "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
    .replace(/<(nav|header|footer|aside|form|button)\b[^<]*(?:(?!<\/\1>)<[^<]*)*<\/\1>/gi, " ");
  const noiseReduced = strippedBlocks
    .replace(/\b(skip to main content|menu close|main navigation|privacy policy|terms of use|cookie preferences)\b/gi, " ");
  const plainText = decodeCommonHtmlEntities(stripHtml(noiseReduced)).replace(/\s+/g, " ").trim();
  if (plainText.length <= safeMaxLength) return plainText;
  return plainText.slice(0, safeMaxLength);
}

function parseContentLengthSafe(value: string | null): number | null {
  const normalizedValue = normalizeText(value);
  if (!normalizedValue) return null;

  const parsed = Number.parseInt(normalizedValue, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < 0) return null;

  return parsed;
}

function isDealBrainFetchProbeAllowedContentType(contentType: string | null): boolean {
  const normalized = normalizeText(contentType).toLowerCase();
  if (!normalized) return false;
  const baseType = normalized.split(";")[0].trim();

  if (baseType === "text/html") return true;
  if (baseType === "text/plain") return true;
  if (baseType === "application/xhtml+xml") return true;

  if (baseType === "application/pdf") return false;
  if (baseType === "application/octet-stream") return false;
  if (baseType.startsWith("image/")) return false;
  if (baseType.startsWith("video/")) return false;
  if (baseType.startsWith("audio/")) return false;

  return false;
}

async function readDealBrainProbeBodyPreviewSafe(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean; bytesRead: number; warning?: string }> {
  const safeMaxBytes = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 50_000;

  if (!response.body || typeof response.body.getReader !== "function") {
    return {
      text: "",
      truncated: false,
      bytesRead: 0,
      warning: "stream_reader_unavailable_body_not_read",
    };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  let truncated = false;

  try {
    while (bytesRead < safeMaxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const remaining = safeMaxBytes - bytesRead;
      if (value.length <= remaining) {
        chunks.push(value);
        bytesRead += value.length;
      } else {
        chunks.push(value.slice(0, remaining));
        bytesRead += remaining;
        truncated = true;
        break;
      }
    }

    if (bytesRead >= safeMaxBytes) {
      truncated = true;
      try {
        await reader.cancel();
      } catch {
        // no-op: cancellation can fail depending on runtime stream state
      }
    }

    const decoder = new TextDecoder();
    let text = "";
    for (const chunk of chunks) {
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();

    return {
      text,
      truncated,
      bytesRead,
    };
  } catch {
    try {
      await reader.cancel();
    } catch {
      // no-op
    }
    return {
      text: "",
      truncated: false,
      bytesRead: 0,
      warning: "stream_read_error",
    };
  }
}

function sanitizeDealCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => normalizeText(item).toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
}

function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return false;
}

function truncate(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_START
const SHELFPROOF_FIRST_RUN_BASKET_BANNED_PRIMARY_QUERY_FRAGMENTS = [
  "deals near me",
  "promo codes",
  "coupon codes",
  "free shipping",
  "nationwide deals",
  "groupon deals",
  "retailmenot deals",
];

function clampInteger(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function normalizePlannerLabel(value) {
  return normalizeText(value).replace(/\s+/g, " ").trim();
}

function toStateTokens(value) {
  const normalized = normalizePlannerLabel(value).toLowerCase();
  if (!normalized) return { state_abbr: "", state_full: "" };

  if (normalized.length === 2) {
    const upper = normalized.toUpperCase();
    return {
      state_abbr: upper,
      state_full: STATE_ABBREVIATION_TO_NAME[upper] || upper,
    };
  }

  const stateAbbr = STATE_NAME_TO_ABBREVIATION[normalized] || "";
  return {
    state_abbr: stateAbbr,
    state_full: stateAbbr ? normalized.replace(/\b\w/g, (c) => c.toUpperCase()) : "",
  };
}

function fillPlannerTemplate(template, values) {
  return template
    .replaceAll("{alias}", values.alias)
    .replaceAll("{city}", values.city)
    .replaceAll("{state_abbr}", values.state_abbr)
    .replaceAll("{state_full}", values.state_full)
    .replaceAll("{location_name}", values.location_name)
    .replaceAll("{radius_miles}", String(values.radius_miles))
    .replace(/\s+/g, " ")
    .trim();
}

function planShelfProofFirstRunBasketQueries(input) {
  const latitude = Number.isFinite(Number(input.latitude)) ? Number(input.latitude) : null;
  const longitude = Number.isFinite(Number(input.longitude)) ? Number(input.longitude) : null;
  const radiusMiles = clampInteger(input.radiusMiles, 10, 1, 100);
  const locationName = normalizePlannerLabel(input.locationName || "") || "[location]";
  const city = normalizePlannerLabel(input.city || "") || locationName;
  const stateTokens = toStateTokens(input.state || "");
  const stateAbbr = stateTokens.state_abbr || "";
  const stateFull = stateTokens.state_full || "";

  const nearbyStores = (Array.isArray(input.nearbyStores) ? input.nearbyStores : [])
    .map((store) => normalizePlannerLabel(store))
    .filter(Boolean)
    .slice(0, 5);

  const intentKeysFilter = new Set(
    (Array.isArray(input.intentKeys) ? input.intentKeys : [])
      .map((key) => normalizePlannerLabel(key).toLowerCase())
      .filter(Boolean),
  );

  const maxQueriesPerIntent = clampInteger(input.maxQueriesPerIntent, 8, 1, 20);
  const maxTotalQueries = clampInteger(input.maxTotalQueries, 160, 1, 400);

  const selectedCatalog = SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG
    .filter((entry) => intentKeysFilter.size === 0 || intentKeysFilter.has(entry.intent_key))
    .slice()
    .sort((a, b) => b.priority - a.priority);

  const plans = [];

  let totalQueryCount = 0;

  for (const entry of selectedCatalog) {
    if (totalQueryCount >= maxTotalQueries) break;

    const aliasesUsed = entry.aliases.slice(0, 3);
    const perIntentQueries = [];
    const anchorAlias = aliasesUsed[0] || entry.display_name.toLowerCase();

    for (const storeName of nearbyStores) {
      if (perIntentQueries.length >= maxQueriesPerIntent || totalQueryCount >= maxTotalQueries) break;
      const storeQueries = [
        `${storeName} ${anchorAlias} weekly ad ${city} ${stateAbbr}`.replace(/\s+/g, " ").trim(),
        `${storeName} ${anchorAlias} sale ${city} ${stateAbbr}`.replace(/\s+/g, " ").trim(),
        `${storeName} ${anchorAlias} deals ${locationName} ${stateAbbr}`.replace(/\s+/g, " ").trim(),
      ];
      for (const storeQuery of storeQueries) {
        if (perIntentQueries.length >= maxQueriesPerIntent || totalQueryCount >= maxTotalQueries) break;
        const lower = storeQuery.toLowerCase();
        if (SHELFPROOF_FIRST_RUN_BASKET_BANNED_PRIMARY_QUERY_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
          continue;
        }
        if (!perIntentQueries.includes(storeQuery)) {
          perIntentQueries.push(storeQuery);
          totalQueryCount += 1;
        }
      }
    }

    for (const alias of aliasesUsed) {
      for (const template of entry.query_templates) {
        if (perIntentQueries.length >= maxQueriesPerIntent || totalQueryCount >= maxTotalQueries) break;
        const query = fillPlannerTemplate(template, {
          alias,
          city,
          state_abbr: stateAbbr,
          state_full: stateFull,
          location_name: locationName,
          radius_miles: radiusMiles,
        });
        if (!query) continue;
        const lower = query.toLowerCase();
        if (SHELFPROOF_FIRST_RUN_BASKET_BANNED_PRIMARY_QUERY_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
          continue;
        }
        if (!perIntentQueries.includes(query)) {
          perIntentQueries.push(query);
          totalQueryCount += 1;
        }
      }
      if (perIntentQueries.length >= maxQueriesPerIntent || totalQueryCount >= maxTotalQueries) break;
    }

    if (perIntentQueries.length === 0) {
      continue;
    }

    plans.push({
      intent_key: entry.intent_key,
      display_name: entry.display_name,
      category: entry.category,
      priority: entry.priority,
      aliases_used: aliasesUsed,
      queries: perIntentQueries,
      negative_terms: entry.negative_terms.slice(),
      preferred_store_categories: entry.preferred_store_categories.slice(),
      why: `item-first local search plan for ${entry.display_name}`,
    });
  }

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    location_context: {
      latitude,
      longitude,
      location_name: locationName,
      city,
      state_abbr: stateAbbr,
      state_full: stateFull,
      nearby_store_count: nearbyStores.length,
    },
    radius_miles: radiusMiles,
    intent_plan_count: plans.length,
    query_count: plans.reduce((sum, plan) => sum + plan.queries.length, 0),
    plans,
  };
}

function buildShelfProofFirstRunBasketDiscoveryPlan(input) {
  const maxIntentCount = clampInteger(input.maxIntentCount, 15, 1, SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG.length);
  const maxQueriesPerIntent = clampInteger(input.maxQueriesPerIntent, 3, 1, 20);
  const maxTotalQueries = clampInteger(input.maxTotalQueries, 90, 1, 400);

  const selectedIntents = SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG
    .slice()
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxIntentCount);

  const selectedIntentKeys = selectedIntents.map((entry) => entry.intent_key);

  const plannerOutput = planShelfProofFirstRunBasketQueries({
    latitude: input.latitude,
    longitude: input.longitude,
    radiusMiles: input.radiusMiles,
    locationName: input.locationName,
    city: input.city,
    state: input.state,
    nearbyStores: input.nearbyStores,
    intentKeys: selectedIntentKeys,
    maxQueriesPerIntent,
    maxTotalQueries,
  });

  const intentMap = new Map(
    selectedIntents.map((entry) => [entry.intent_key, entry]),
  );

  const plans = (Array.isArray(plannerOutput.plans) ? plannerOutput.plans : []).map((plan) => {
    const catalogEntry = intentMap.get(plan.intent_key);
    return {
      ...plan,
      included_reason: catalogEntry
        ? `first_run_core_need_priority_${catalogEntry.priority}`
        : "first_run_core_need_priority_unknown",
      local_source_hints: Array.isArray(catalogEntry?.local_source_hints)
        ? catalogEntry.local_source_hints.slice()
        : [],
    };
  });

  const nearbyStoreNames = (Array.isArray(input.nearbyStores) ? input.nearbyStores : [])
    .map((store) => normalizePlannerLabel(store))
    .filter(Boolean)
    .slice(0, 5);

  const safetyGates = [
    {
      gate_key: "source_url_http_https_required",
      rule: "valid http/https source URL required",
      required: true,
    },
    {
      gate_key: "merchant_store_business_anchor_required",
      rule: "merchant/store/business anchor required",
      required: true,
    },
    {
      gate_key: "item_intent_match_required",
      rule: "item intent match required",
      required: true,
    },
    {
      gate_key: "verified_redeemable_location_required",
      rule: "verified redeemable location required",
      required: true,
    },
    {
      gate_key: "radius_verified_required",
      rule: "radius_verified must be true",
      required: true,
    },
    {
      gate_key: "distance_miles_within_radius_required",
      rule: "distance_miles must be less than or equal to selected radius_miles",
      required: true,
    },
  ];

  const queryList = plans.flatMap((plan) => (Array.isArray(plan.queries) ? plan.queries : []));

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    mode: "diagnostics_only",
    user_facing_results_enabled: false,
    fetch_enabled: false,
    ai_enabled: false,
    cache_write_enabled: false,
    location_context: plannerOutput.location_context,
    radius_miles: plannerOutput.radius_miles,
    selected_intent_count: plans.length,
    query_count: plannerOutput.query_count,
    store_anchor_count: nearbyStoreNames.length,
    plans,
    safety_gates: safetyGates,
    diagnostics: {
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      planning_only: true,
      selected_intent_keys: plans.map((plan) => plan.intent_key),
      nearby_stores_considered: nearbyStoreNames,
      would_search_queries_preview: queryList.slice(0, 30),
      max_intent_count: maxIntentCount,
      max_queries_per_intent: maxQueriesPerIntent,
      max_total_queries: maxTotalQueries,
    },
  };
}

function normalizeShelfProofFirstRunDealCandidateForContract(candidate, context) {
  const normalizedCandidate = (candidate && typeof candidate === "object") ? candidate : {};
  const normalizedContext = (context && typeof context === "object") ? context : {};

  const rejectReasons = [];
  const warnings = [];

  const itemIntentKey = normalizePlannerLabel(normalizedCandidate.item_intent_key || "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  const intentCatalogEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(itemIntentKey) || null;

  const sourceUrlRaw = normalizePlannerLabel(normalizedCandidate.source_url || normalizedCandidate.deal_url || "");
  let sourceUrlValidHttp = false;
  let sourceUrlLooksPrivate = false;

  if (!sourceUrlRaw) {
    rejectReasons.push("missing_source_url");
  } else {
    try {
      const parsed = new URL(sourceUrlRaw);
      const protocol = normalizePlannerLabel(parsed.protocol).toLowerCase();
      sourceUrlValidHttp = protocol === "http:" || protocol === "https:";
      if (!sourceUrlValidHttp) {
        rejectReasons.push("source_url_http_https_required");
      }

      const privatePattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
      const urlText = `${parsed.hostname || ""} ${parsed.pathname || ""} ${parsed.search || ""}`;
      sourceUrlLooksPrivate = privatePattern.test(urlText);
      if (sourceUrlLooksPrivate) {
        rejectReasons.push("source_url_private_or_account_scoped");
      }
    } catch {
      rejectReasons.push("source_url_http_https_required");
    }
  }

  const merchantName = normalizePlannerLabel(
    normalizedCandidate.merchant_name
      || normalizedCandidate.store_name
      || normalizedCandidate.business_name
      || normalizedCandidate.source_name
      || "",
  );

  if (!merchantName) {
    rejectReasons.push("merchant_store_business_anchor_required");
  }

  if (!itemIntentKey || !intentCatalogEntry) {
    rejectReasons.push("item_intent_key_not_in_first_run_catalog");
  }

  const productName = normalizePlannerLabel(normalizedCandidate.product_name || "");
  const rawText = normalizePlannerLabel(normalizedCandidate.raw_text || "");
  const evidenceReason = normalizePlannerLabel(normalizedCandidate.evidence_reason || "");
  const textForIntentMatch = `${productName} ${rawText} ${evidenceReason}`.toLowerCase();

  let hasIntentTextMatch = false;
  if (intentCatalogEntry) {
    const intentAliases = Array.isArray(intentCatalogEntry.aliases)
      ? intentCatalogEntry.aliases.map((alias) => normalizePlannerLabel(alias).toLowerCase()).filter(Boolean)
      : [];
    const intentKeyPhrase = itemIntentKey.replace(/_/g, " ");
    hasIntentTextMatch = intentAliases.some((alias) => textForIntentMatch.includes(alias))
      || textForIntentMatch.includes(itemIntentKey)
      || textForIntentMatch.includes(intentKeyPhrase);
  }

  if (!hasIntentTextMatch) {
    rejectReasons.push("item_intent_match_required");
  }

  const verifiedPlaceName = normalizePlannerLabel(normalizedCandidate.verified_place_name || "");
  const verifiedAddress = normalizePlannerLabel(normalizedCandidate.verified_address || "");
  if (!verifiedPlaceName && !verifiedAddress) {
    rejectReasons.push("verified_redeemable_location_required");
  }

  const verifiedLatitude = (normalizedCandidate.verified_latitude === null
      || normalizedCandidate.verified_latitude === undefined
      || normalizedCandidate.verified_latitude === "")
    ? NaN
    : Number(normalizedCandidate.verified_latitude);
  const verifiedLongitude = (normalizedCandidate.verified_longitude === null
      || normalizedCandidate.verified_longitude === undefined
      || normalizedCandidate.verified_longitude === "")
    ? NaN
    : Number(normalizedCandidate.verified_longitude);
  const hasFiniteCoordinates = Number.isFinite(verifiedLatitude) && Number.isFinite(verifiedLongitude);
  if (!hasFiniteCoordinates) {
    rejectReasons.push("verified_coordinates_required");
  }

  const distanceMiles = (normalizedCandidate.distance_miles === null
      || normalizedCandidate.distance_miles === undefined
      || normalizedCandidate.distance_miles === "")
    ? NaN
    : Number(normalizedCandidate.distance_miles);
  const hasValidDistance = Number.isFinite(distanceMiles) && distanceMiles >= 0;
  if (!hasValidDistance) {
    rejectReasons.push("distance_miles_required");
  }

  const radiusVerified = normalizedCandidate.radius_verified === true;
  if (!radiusVerified) {
    rejectReasons.push("radius_verified_required");
  }

  const selectedRadiusMiles = Number.isFinite(Number(normalizedContext.radius_miles))
    ? Number(normalizedContext.radius_miles)
    : Number.isFinite(Number(normalizedContext.radiusMiles))
      ? Number(normalizedContext.radiusMiles)
      : null;

  if (!Number.isFinite(selectedRadiusMiles)) {
    warnings.push("selected_radius_miles_missing_in_context");
    rejectReasons.push("distance_miles_within_radius_required");
  } else if (hasValidDistance && distanceMiles > Number(selectedRadiusMiles)) {
    rejectReasons.push("distance_miles_within_radius_required");
  }

  if (!normalizePlannerLabel(normalizedCandidate.sale_price || "") && normalizedCandidate.sale_price !== 0) {
    warnings.push("sale_price_missing");
  }
  if (!normalizePlannerLabel(normalizedCandidate.regular_price || "") && normalizedCandidate.regular_price !== 0) {
    warnings.push("regular_price_missing");
  }
  if (!normalizePlannerLabel(normalizedCandidate.expiration_at || "")) {
    warnings.push("expiration_at_missing");
  }

  const displayTitle = productName
    || normalizePlannerLabel(normalizedCandidate.display_title || "")
    || `${merchantName || "Local Merchant"} local deal`;

  let confidenceScore = 0;
  if (sourceUrlValidHttp && !sourceUrlLooksPrivate) confidenceScore += 0.2;
  if (merchantName) confidenceScore += 0.15;
  if (intentCatalogEntry) confidenceScore += 0.2;
  if (hasIntentTextMatch) confidenceScore += 0.15;
  if (verifiedPlaceName || verifiedAddress) confidenceScore += 0.1;
  if (hasFiniteCoordinates) confidenceScore += 0.1;
  if (radiusVerified && hasValidDistance && Number.isFinite(selectedRadiusMiles) && distanceMiles <= Number(selectedRadiusMiles)) {
    confidenceScore += 0.1;
  }

  const uniqueRejectReasons = Array.from(new Set(rejectReasons));
  const uniqueWarnings = Array.from(new Set(warnings));
  const eligibleForPublicOutput = uniqueRejectReasons.length === 0;

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    eligible_for_public_output: eligibleForPublicOutput,
    reject_reasons: uniqueRejectReasons,
    warnings: uniqueWarnings,
    item_intent_key: itemIntentKey || null,
    display_title: displayTitle,
    product_name: productName || null,
    merchant_name: merchantName || null,
    source_name: normalizePlannerLabel(normalizedCandidate.source_name || "") || null,
    source_url: sourceUrlRaw || null,
    sale_price: normalizePlannerLabel(normalizedCandidate.sale_price || "") || null,
    regular_price: normalizePlannerLabel(normalizedCandidate.regular_price || "") || null,
    savings_text: normalizePlannerLabel(normalizedCandidate.savings_text || "") || null,
    sale_terms: normalizePlannerLabel(normalizedCandidate.sale_terms || "") || null,
    expiration_at: normalizePlannerLabel(normalizedCandidate.expiration_at || "") || null,
    verified_place_name: verifiedPlaceName || null,
    verified_address: verifiedAddress || null,
    verified_latitude: hasFiniteCoordinates ? verifiedLatitude : null,
    verified_longitude: hasFiniteCoordinates ? verifiedLongitude : null,
    distance_miles: hasValidDistance ? distanceMiles : null,
    radius_verified: radiusVerified,
    local_relevance_type: normalizePlannerLabel(normalizedCandidate.local_relevance_type || "") || null,
    confidence_score: Number(Math.max(0, Math.min(1, confidenceScore)).toFixed(3)),
    evidence_reason: evidenceReason || null,
  };
}

function evaluateShelfProofAppIdentifiedPublicOutputGate(normalizedCandidate, context) {
  const candidate = (normalizedCandidate && typeof normalizedCandidate === "object") ? normalizedCandidate : {};
  const inputContext = (context && typeof context === "object") ? context : {};

  const warnings = [];

  const feedContext = normalizePlannerLabel(inputContext.feedContext || "public_home") || "public_home";
  const viewerLatitude = Number.isFinite(Number(inputContext.viewerLatitude)) ? Number(inputContext.viewerLatitude) : null;
  const viewerLongitude = Number.isFinite(Number(inputContext.viewerLongitude)) ? Number(inputContext.viewerLongitude) : null;
  const locationName = normalizePlannerLabel(inputContext.locationName || "");

  const contextRadiusMiles = Number.isFinite(Number(inputContext.radiusMiles))
    ? Number(inputContext.radiusMiles)
    : Number.isFinite(Number(inputContext.radius_miles))
      ? Number(inputContext.radius_miles)
      : null;

  const nowIso = (() => {
    const nowValue = inputContext.now;
    if (typeof nowValue === "string" && nowValue.trim()) {
      const parsed = new Date(nowValue);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
      warnings.push("context_now_invalid_iso_string");
    }
    return new Date(0).toISOString();
  })();

  const itemIntentKey = normalizePlannerLabel(candidate.item_intent_key || "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  const intentEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(itemIntentKey) || null;

  const sourceUrl = normalizePlannerLabel(candidate.source_url || "");
  let sourceUrlHttpOk = false;
  let sourceUrlPrivatePath = false;
  if (sourceUrl) {
    try {
      const parsed = new URL(sourceUrl);
      const protocol = normalizePlannerLabel(parsed.protocol).toLowerCase();
      sourceUrlHttpOk = protocol === "http:" || protocol === "https:";
      const privatePattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
      const urlText = `${parsed.hostname || ""} ${parsed.pathname || ""} ${parsed.search || ""}`;
      sourceUrlPrivatePath = privatePattern.test(urlText);
    } catch {
      sourceUrlHttpOk = false;
    }
  }

  const merchantAnchor = normalizePlannerLabel(candidate.merchant_name || "");

  const productName = normalizePlannerLabel(candidate.product_name || "");
  const displayTitle = normalizePlannerLabel(candidate.display_title || "");
  const evidenceReason = normalizePlannerLabel(candidate.evidence_reason || "");
  const intentText = `${productName} ${displayTitle} ${evidenceReason}`.toLowerCase();

  const intentAliases = Array.isArray(intentEntry?.aliases)
    ? intentEntry.aliases.map((alias) => normalizePlannerLabel(alias).toLowerCase()).filter(Boolean)
    : [];
  const intentKeyPhrase = itemIntentKey.replace(/_/g, " ");
  const intentTextMatch = intentAliases.some((alias) => intentText.includes(alias))
    || Boolean(itemIntentKey && intentText.includes(itemIntentKey))
    || Boolean(intentKeyPhrase && intentText.includes(intentKeyPhrase));

  const hasVerifiedPlaceOrAddress = Boolean(
    normalizePlannerLabel(candidate.verified_place_name || "")
      || normalizePlannerLabel(candidate.verified_address || ""),
  );

  const gateLatitude = (candidate.verified_latitude === null
      || candidate.verified_latitude === undefined
      || candidate.verified_latitude === "")
    ? NaN
    : Number(candidate.verified_latitude);
  const gateLongitude = (candidate.verified_longitude === null
      || candidate.verified_longitude === undefined
      || candidate.verified_longitude === "")
    ? NaN
    : Number(candidate.verified_longitude);
  const hasFiniteCoordinates = Number.isFinite(gateLatitude)
    && Number.isFinite(gateLongitude);
  const distanceMiles = Number(candidate.distance_miles);
  const distanceFiniteAndNonNegative = Number.isFinite(distanceMiles) && distanceMiles >= 0;
  const radiusVerified = candidate.radius_verified === true;
  const withinSelectedRadius = Number.isFinite(contextRadiusMiles)
    && distanceFiniteAndNonNegative
    && distanceMiles <= Number(contextRadiusMiles);

  const localRelevanceType = normalizePlannerLabel(candidate.local_relevance_type || "").toLowerCase();
  const localUsefulnessTypes = new Set([
    "in_radius_verified",
    "nearby_verified",
    "local_verified",
    "store_local_verified",
    "local_redeemable_verified",
    "online_but_locally_usable",
    "local_radius_only",
  ]);
  const localUsefulnessPass = localUsefulnessTypes.has(localRelevanceType)
    || localRelevanceType.includes("in_radius")
    || localRelevanceType.includes("local_verified")
    || localRelevanceType.includes("nearby_verified");

  const normalizedEligibilityPass = candidate.eligible_for_public_output === true;

  const gateResults = [
    {
      gate_key: "normalized_candidate_eligible_required",
      required: true,
      passed: normalizedEligibilityPass,
      reason: normalizedEligibilityPass ? "ok" : "normalized_candidate_not_eligible",
    },
    {
      gate_key: "source_url_http_https_required",
      required: true,
      passed: sourceUrlHttpOk,
      reason: sourceUrlHttpOk ? "ok" : "invalid_or_missing_source_url",
    },
    {
      gate_key: "source_url_not_private_required",
      required: true,
      passed: sourceUrlHttpOk && !sourceUrlPrivatePath,
      reason: sourceUrlHttpOk && !sourceUrlPrivatePath ? "ok" : "source_url_private_or_account_scoped",
    },
    {
      gate_key: "merchant_store_business_anchor_required",
      required: true,
      passed: Boolean(merchantAnchor),
      reason: merchantAnchor ? "ok" : "merchant_anchor_missing",
    },
    {
      gate_key: "known_item_intent_required",
      required: true,
      passed: Boolean(itemIntentKey && intentEntry),
      reason: itemIntentKey && intentEntry ? "ok" : "unknown_item_intent_key",
    },
    {
      gate_key: "item_intent_match_required",
      required: true,
      passed: intentTextMatch,
      reason: intentTextMatch ? "ok" : "item_intent_text_mismatch",
    },
    {
      gate_key: "verified_redeemable_location_required",
      required: true,
      passed: hasVerifiedPlaceOrAddress,
      reason: hasVerifiedPlaceOrAddress ? "ok" : "verified_place_or_address_missing",
    },
    {
      gate_key: "verified_coordinates_required",
      required: true,
      passed: hasFiniteCoordinates,
      reason: hasFiniteCoordinates ? "ok" : "verified_coordinates_missing",
    },
    {
      gate_key: "distance_miles_required",
      required: true,
      passed: distanceFiniteAndNonNegative,
      reason: distanceFiniteAndNonNegative ? "ok" : "distance_miles_invalid",
    },
    {
      gate_key: "radius_verified_required",
      required: true,
      passed: radiusVerified,
      reason: radiusVerified ? "ok" : "radius_not_verified",
    },
    {
      gate_key: "distance_miles_within_radius_required",
      required: true,
      passed: withinSelectedRadius,
      reason: withinSelectedRadius ? "ok" : "outside_selected_radius",
    },
    {
      gate_key: "local_usefulness_required",
      required: true,
      passed: localUsefulnessPass,
      reason: localUsefulnessPass ? "ok" : "local_usefulness_not_confirmed",
    },
  ];

  if (!Number.isFinite(contextRadiusMiles)) {
    warnings.push("selected_radius_missing_from_context");
  }
  if (!Number.isFinite(viewerLatitude) || !Number.isFinite(viewerLongitude)) {
    warnings.push("viewer_coordinates_not_provided");
  }
  if (!locationName) {
    warnings.push("location_name_not_provided");
  }

  const rejectReasons = gateResults
    .filter((gate) => gate.required && !gate.passed)
    .map((gate) => gate.gate_key);

  const eligibleForPublicOutput = rejectReasons.length === 0;

  const safePublicCandidate = eligibleForPublicOutput
    ? {
      schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
      item_intent_key: itemIntentKey || null,
      display_title: displayTitle || productName || null,
      product_name: productName || null,
      merchant_name: merchantAnchor || null,
      source_name: normalizePlannerLabel(candidate.source_name || "") || null,
      source_url: sourceUrl || null,
      sale_price: normalizePlannerLabel(candidate.sale_price || "") || null,
      regular_price: normalizePlannerLabel(candidate.regular_price || "") || null,
      savings_text: normalizePlannerLabel(candidate.savings_text || "") || null,
      sale_terms: normalizePlannerLabel(candidate.sale_terms || "") || null,
      expiration_at: normalizePlannerLabel(candidate.expiration_at || "") || null,
      verified_place_name: normalizePlannerLabel(candidate.verified_place_name || "") || null,
      verified_address: normalizePlannerLabel(candidate.verified_address || "") || null,
      verified_latitude: gateLatitude,
      verified_longitude: gateLongitude,
      distance_miles: distanceMiles,
      radius_verified: radiusVerified,
      local_relevance_type: localRelevanceType || null,
      confidence_score: Number.isFinite(Number(candidate.confidence_score))
        ? Number(candidate.confidence_score)
        : 0,
      evidence_reason: evidenceReason || null,
    }
    : null;

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    eligible_for_public_output: eligibleForPublicOutput,
    public_output_enabled: false,
    reject_reasons: rejectReasons,
    warnings: Array.from(new Set(warnings)),
    gate_results: gateResults,
    safe_public_candidate: safePublicCandidate,
    diagnostics: {
      feed_context: feedContext,
      selected_radius_miles: Number.isFinite(contextRadiusMiles) ? Number(contextRadiusMiles) : null,
      now_iso: nowIso,
      viewer_latitude: viewerLatitude,
      viewer_longitude: viewerLongitude,
      location_name: locationName || null,
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      gate_count: gateResults.length,
      pass_count: gateResults.filter((gate) => gate.passed).length,
      fail_count: gateResults.filter((gate) => !gate.passed).length,
    },
  };
}

function parseShelfProofSourceFixtureForFirstRunCandidates(sourceFixture, context) {
  const fixture = (sourceFixture && typeof sourceFixture === "object") ? sourceFixture : {};
  const inputContext = (context && typeof context === "object") ? context : {};

  const parserRejectReasons = [];
  const parserWarnings = [];
  const parsedCandidates = [];

  const parserName = "shelfproof_source_fixture_parser_v1";
  const rawSourceType = normalizePlannerLabel(fixture.source_type || "").toLowerCase();
  const sourceTypeMap = {
    official_weekly_ad_text: "official_weekly_ad",
    official_store_page_text: "official_store_page",
    local_grocery_promo_text: "official_store_page",
    retailer_search_result_text: "retailer_search_result_text",
    weekly_ad_item_block: "official_weekly_ad",
    blocked_coupon_roundup_text: "blocked_generic_coupon_page",
    blocked_directory_listing_text: "blocked_directory_listing_text",
    blocked_private_account_text: "blocked_private_or_account_page",
    blocked_nonlocal_text: "blocked_nonlocal_result",
  };
  const normalizedSourceType = sourceTypeMap[rawSourceType] || rawSourceType || "retailer_search_result_text";

  const sourceName = normalizePlannerLabel(fixture.source_name || "");
  const sourceUrl = normalizePlannerLabel(fixture.source_url || "");
  const sourceDomain = normalizePlannerLabel(fixture.source_domain || "").toLowerCase();
  const title = normalizePlannerLabel(fixture.title || "");
  const snippet = normalizePlannerLabel(fixture.snippet || "");
  const pageText = normalizePlannerLabel(fixture.page_text || "");
  const merchantName = normalizePlannerLabel(fixture.merchant_name || fixture.store_name || fixture.business_name || sourceName || "");
  const storeName = normalizePlannerLabel(fixture.store_name || "");
  const businessName = normalizePlannerLabel(fixture.business_name || "");

  const sourceCity = normalizePlannerLabel(fixture.city || "");
  const sourceState = normalizePlannerLabel(fixture.state || "");
  const contextCity = normalizePlannerLabel(inputContext.city || inputContext.viewerCity || "");
  const contextState = normalizePlannerLabel(inputContext.state || inputContext.viewerState || "");

  const verifiedPlaceName = normalizePlannerLabel(fixture.verified_place_name || "");
  const verifiedAddress = normalizePlannerLabel(fixture.verified_address || "");
  const verifiedLatitude = Number.isFinite(Number(fixture.verified_latitude)) ? Number(fixture.verified_latitude) : null;
  const verifiedLongitude = Number.isFinite(Number(fixture.verified_longitude)) ? Number(fixture.verified_longitude) : null;
  const distanceMiles = Number.isFinite(Number(fixture.distance_miles)) ? Number(fixture.distance_miles) : null;
  const radiusVerified = fixture.radius_verified === true;

  const fixtureSalePrice = normalizePlannerLabel(fixture.sale_price || "") || null;
  const fixtureRegularPrice = normalizePlannerLabel(fixture.regular_price || "") || null;
  const fixtureSavingsText = normalizePlannerLabel(fixture.savings_text || "") || null;
  const fixtureSaleTerms = normalizePlannerLabel(fixture.sale_terms || "") || null;
  const fixtureExpirationAt = normalizePlannerLabel(fixture.expiration_at || "") || null;

  const knownItemIntents = Array.isArray(fixture.known_item_intents)
    ? fixture.known_item_intents
      .map((key) => normalizePlannerLabel(key).toLowerCase().replace(/\s+/g, "_"))
      .filter(Boolean)
    : [];

  const extractionConfidenceRaw = Number(fixture.extraction_confidence);
  const extractionConfidence = Number.isFinite(extractionConfidenceRaw)
    ? Math.max(0, Math.min(1, extractionConfidenceRaw))
    : 0.7;

  const combinedText = [
    sourceName,
    sourceDomain,
    sourceUrl,
    merchantName,
    storeName,
    businessName,
    title,
    snippet,
    pageText,
    sourceCity,
    sourceState,
  ].filter(Boolean).join(" ").toLowerCase();

  const privatePattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
  const grouponPattern = /\bgroupon\b|groupon\.com/i;
  const genericCouponPattern = /(retailmenot\.com|coupons\.com|slickdeals\.net|thekrazycouponlady\.com)/i;
  const promoRoundupPattern = /\b(coupon[\s-]*code|coupon[\s-]*codes|promo[\s-]*code|promo[\s-]*codes|promo[\s-]*codes?[\s-]*roundup|coupon[\s-]*codes?[\s-]*roundup|discount[\s-]*code|discount[\s-]*codes)\b/i;
  const directoryPattern = /\bdirectory\b|\blisting\b|\blocal listings\b|\bmap\b|\byellow pages\b|\bbusiness listing\b|\bhours\b|\breviews\b/i;

  if (!sourceUrl) {
    parserRejectReasons.push("parser_missing_source_url");
  }

  if (!title && !snippet && !pageText) {
    parserRejectReasons.push("parser_missing_source_text");
  }

  if (rawSourceType === "blocked_coupon_roundup_text" || genericCouponPattern.test(combinedText) || promoRoundupPattern.test(combinedText)) {
    parserRejectReasons.push("parser_generic_coupon_roundup");
  }
  if (grouponPattern.test(combinedText)) {
    parserRejectReasons.push("parser_groupon_style_source");
  }
  if (rawSourceType === "blocked_directory_listing_text" || directoryPattern.test(combinedText)) {
    parserRejectReasons.push("parser_directory_listing");
  }
  if (rawSourceType === "blocked_private_account_text" || privatePattern.test(combinedText)) {
    parserRejectReasons.push("parser_private_or_account_source");
  }

  const cityMismatch = Boolean(contextCity && sourceCity && contextCity.toLowerCase() !== sourceCity.toLowerCase());
  const stateMismatch = Boolean(contextState && sourceState && contextState.toLowerCase() !== sourceState.toLowerCase());
  if (rawSourceType === "blocked_nonlocal_text" || cityMismatch || stateMismatch) {
    parserRejectReasons.push("parser_nonlocal_source");
  }

  if (extractionConfidence < 0.45) {
    parserRejectReasons.push("parser_low_confidence");
  }

  const hasLocationContext = Boolean(
    sourceCity
      || sourceState
      || verifiedPlaceName
      || verifiedAddress
      || (Number.isFinite(verifiedLatitude) && Number.isFinite(verifiedLongitude)),
  );
  if (!hasLocationContext) {
    parserRejectReasons.push("parser_missing_location_context");
  }

  const salePriceMatch = fixtureSalePrice || ((title + " " + snippet + " " + pageText).match(/\$\s?\d{1,4}(?:\.\d{2})?/) || [null])[0];
  const savingsMatch = fixtureSavingsText || ((title + " " + snippet + " " + pageText).match(/\b(save\s*\$?\s?\d{1,4}(?:\.\d{2})?|\d{1,2}%\s*off)\b/i) || [null])[0];
  const termsMatch = fixtureSaleTerms || ((title + " " + snippet + " " + pageText).match(/\b(valid\s+(?:through|until)[^.\n]*|while\s+supplies\s+last|limited\s+time)\b/i) || [null])[0];
  const expirationMatch = fixtureExpirationAt || ((title + " " + snippet + " " + pageText).match(/\b(20\d{2}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/20\d{2})\b/) || [null])[0];

  const detectedIntentKeys = [];
  const knownIntentSet = new Set(knownItemIntents);
  for (const item of SHELFPROOF_FIRST_RUN_BASKET_INTENT_CATALOG) {
    const intentKey = normalizePlannerLabel(item.intent_key || "").toLowerCase().replace(/\s+/g, "_");
    if (!intentKey) continue;
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.map((alias) => normalizePlannerLabel(alias).toLowerCase()).filter(Boolean)
      : [];
    const intentPhrase = intentKey.replace(/_/g, " ");
    const matched = knownIntentSet.has(intentKey)
      || combinedText.includes(intentPhrase)
      || combinedText.includes(intentKey)
      || aliases.some((alias) => combinedText.includes(alias));
    if (matched) detectedIntentKeys.push(intentKey);
  }

  if (detectedIntentKeys.length === 0) {
    parserRejectReasons.push("parser_no_item_intent_match");
  }

  const uniqueRejectReasons = Array.from(new Set(parserRejectReasons));
  const safeToEmitCandidates = uniqueRejectReasons.length === 0;
  if (!safeToEmitCandidates) {
    parserWarnings.push("parser_candidates_suppressed_due_to_rejections");
  }

  if (safeToEmitCandidates) {
    const uniqueIntents = Array.from(new Set(detectedIntentKeys)).slice(0, 3);
    for (const intentKey of uniqueIntents) {
      const intentEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(intentKey) || null;
      const defaultIntentLabel = normalizePlannerLabel(intentEntry?.display_name || intentKey.replace(/_/g, " "));
      const itemText = normalizePlannerLabel(fixture.item_text || defaultIntentLabel || "") || null;
      const productName = normalizePlannerLabel(fixture.product_name || title || itemText || snippet || pageText || defaultIntentLabel || "") || null;

      parsedCandidates.push({
        source_type: normalizedSourceType,
        source_name: sourceName || null,
        source_url: sourceUrl || null,
        source_domain: sourceDomain || null,
        title: title || productName || itemText || null,
        snippet: snippet || null,
        page_text: pageText || null,
        item_intent_key: intentKey,
        item_text: itemText,
        product_name: productName,
        merchant_name: merchantName || null,
        store_name: storeName || null,
        business_name: businessName || null,
        city: sourceCity || contextCity || null,
        state: sourceState || contextState || null,
        verified_place_name: verifiedPlaceName || null,
        verified_address: verifiedAddress || null,
        verified_latitude: Number.isFinite(verifiedLatitude) ? verifiedLatitude : null,
        verified_longitude: Number.isFinite(verifiedLongitude) ? verifiedLongitude : null,
        distance_miles: Number.isFinite(distanceMiles) ? distanceMiles : null,
        radius_verified: radiusVerified,
        sale_price: normalizePlannerLabel(salePriceMatch || "") || null,
        regular_price: fixtureRegularPrice,
        savings_text: normalizePlannerLabel(savingsMatch || "") || null,
        sale_terms: normalizePlannerLabel(termsMatch || "") || null,
        expiration_at: normalizePlannerLabel(expirationMatch || "") || null,
        extraction_confidence: extractionConfidence,
        evidence_reason: normalizePlannerLabel(fixture.evidence_reason || `parser_fixture_${rawSourceType || "unknown"}`) || null,
      });
    }
  }

  if (parsedCandidates.length === 0) {
    uniqueRejectReasons.push("parser_no_candidate_blocks_found");
  }

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    parser_name: parserName,
    source_type: normalizedSourceType,
    source_name: sourceName || null,
    source_url: sourceUrl || null,
    parsed_candidate_count: parsedCandidates.length,
    parsed_candidates: parsedCandidates,
    parser_reject_reasons: Array.from(new Set(uniqueRejectReasons)),
    parser_warnings: Array.from(new Set(parserWarnings)),
    diagnostics: {
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      extraction_confidence: extractionConfidence,
      detected_item_intent_count: detectedIntentKeys.length,
      has_location_context: hasLocationContext,
      context_city: contextCity || null,
      context_state: contextState || null,
      source_city: sourceCity || null,
      source_state: sourceState || null,
      reject_reason_count: Array.from(new Set(uniqueRejectReasons)).length,
    },
  };
}

function adaptShelfProofSourceFixtureToFirstRunCandidate(sourceFixture, context) {
  const fixture = (sourceFixture && typeof sourceFixture === "object") ? sourceFixture : {};
  const inputContext = (context && typeof context === "object") ? context : {};

  const adapterRejectReasons = [];
  const adapterWarnings = [];

  const sourceType = normalizePlannerLabel(fixture.source_type || "").toLowerCase();
  const sourceName = normalizePlannerLabel(fixture.source_name || "");
  const sourceUrl = normalizePlannerLabel(fixture.source_url || "");
  const sourceDomain = normalizePlannerLabel(fixture.source_domain || "").toLowerCase();
  const title = normalizePlannerLabel(fixture.title || "");
  const snippet = normalizePlannerLabel(fixture.snippet || "");
  const pageText = normalizePlannerLabel(fixture.page_text || "");
  const itemIntentKey = normalizePlannerLabel(fixture.item_intent_key || "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  const itemText = normalizePlannerLabel(fixture.item_text || "");
  const merchantName = normalizePlannerLabel(
    fixture.merchant_name || fixture.store_name || fixture.business_name || sourceName || "",
  );
  const storeName = normalizePlannerLabel(fixture.store_name || "");
  const businessName = normalizePlannerLabel(fixture.business_name || "");
  const sourceCity = normalizePlannerLabel(fixture.city || "");
  const sourceState = normalizePlannerLabel(fixture.state || "");
  const sourceText = [
    sourceType,
    sourceName,
    sourceDomain,
    sourceUrl,
    title,
    snippet,
    pageText,
    itemText,
    merchantName,
    storeName,
    businessName,
    sourceCity,
    sourceState,
  ].filter(Boolean).join(" ").toLowerCase();

  const viewerCity = normalizePlannerLabel(inputContext.city || inputContext.viewerCity || "");
  const viewerState = normalizePlannerLabel(inputContext.state || inputContext.viewerState || "");
  const viewerStateAbbr = normalizePlannerLabel(inputContext.viewerStateAbbr || inputContext.state_abbr || "").toUpperCase();
  const viewerLocation = [viewerCity, viewerState || viewerStateAbbr].filter(Boolean).join(" ").trim().toLowerCase();
  const viewerRadiusMiles = Number.isFinite(Number(inputContext.radiusMiles))
    ? Number(inputContext.radiusMiles)
    : Number.isFinite(Number(inputContext.radius_miles))
      ? Number(inputContext.radius_miles)
      : null;

  const extractionConfidenceRaw = Number(fixture.extraction_confidence);
  const extractionConfidence = Number.isFinite(extractionConfidenceRaw)
    ? Math.max(0, Math.min(1, extractionConfidenceRaw))
    : 0;

  const candidateLatitude = (fixture.verified_latitude === null
      || fixture.verified_latitude === undefined
      || fixture.verified_latitude === "")
    ? NaN
    : Number(fixture.verified_latitude);
  const candidateLongitude = (fixture.verified_longitude === null
      || fixture.verified_longitude === undefined
      || fixture.verified_longitude === "")
    ? NaN
    : Number(fixture.verified_longitude);
  const hasVerifiedCoordinates = Number.isFinite(candidateLatitude) && Number.isFinite(candidateLongitude);
  const hasVerifiedPlaceOrAddress = Boolean(
    normalizePlannerLabel(fixture.verified_place_name || "")
      || normalizePlannerLabel(fixture.verified_address || ""),
  );

  const distanceMiles = (fixture.distance_miles === null
      || fixture.distance_miles === undefined
      || fixture.distance_miles === "")
    ? NaN
    : Number(fixture.distance_miles);
  const hasDistanceMiles = Number.isFinite(distanceMiles) && distanceMiles >= 0;
  const radiusVerified = fixture.radius_verified === true;
  const withinViewerRadius = Number.isFinite(viewerRadiusMiles) && hasDistanceMiles && distanceMiles <= Number(viewerRadiusMiles);

  const intentEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(itemIntentKey) || null;
  const intentAliases = Array.isArray(intentEntry?.aliases)
    ? intentEntry.aliases.map((alias) => normalizePlannerLabel(alias).toLowerCase()).filter(Boolean)
    : [];
  const intentKeyPhrase = itemIntentKey.replace(/_/g, " ");
  const candidateText = [title, snippet, pageText, itemText, sourceName, merchantName, storeName, businessName].filter(Boolean).join(" ").toLowerCase();
  const intentTextMatch = Boolean(intentEntry) && (
    intentAliases.some((alias) => candidateText.includes(alias))
      || candidateText.includes(itemIntentKey)
      || candidateText.includes(intentKeyPhrase)
  );

  const privateUrlPattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
  const couponDomainPattern = /(retailmenot\.com|coupons\.com|slickdeals\.net|thekrazycouponlady\.com)/i;
  const grouponDomainPattern = /groupon\.com/i;
  const genericCouponTextPattern = /\b(coupon\s*code|coupon\s*codes|promo\s*code|promo\s*codes|promo\s*codes? roundup|coupon\s*codes? roundup|discount\s*code|discount\s*codes)\b/i;
  const nationalOnlyTextPattern = /\b(nationwide|online only|available online|free shipping|ships? to|ship(?:s|ping)? to|web only|chain[-\s]?wide|store[-\s]?wide|all stores|all locations)\b/i;
  const directoryPattern = /\bdirectory\b|\blisting\b|\blocal listings\b|\bmap\b|\byellow pages\b|\bbusiness listing\b|\bhours\b|\breviews\b/i;
  const dealSignalPattern = /\b(weekly ad|sale|deals?|clearance|bogo|buy one|get one|expires?|valid through|limited time)\b/i;

  if (!sourceUrl) {
    adapterRejectReasons.push("missing_source_url_blocked");
  } else {
    try {
      const parsed = new URL(sourceUrl);
      const protocol = normalizePlannerLabel(parsed.protocol).toLowerCase();
      const normalizedUrlText = `${parsed.hostname || ""} ${parsed.pathname || ""} ${parsed.search || ""}`.toLowerCase();
      const hostText = normalizePlannerLabel(parsed.hostname || "").toLowerCase();
      if (protocol !== "http:" && protocol !== "https:") {
        adapterRejectReasons.push("private_or_account_url_blocked");
      }
      if (privateUrlPattern.test(normalizedUrlText)) {
        adapterRejectReasons.push("private_or_account_url_blocked");
      }
      if (sourceType === "blocked_private_or_account_page") {
        adapterRejectReasons.push("private_or_account_url_blocked");
      }
      if (grouponDomainPattern.test(hostText) || grouponDomainPattern.test(sourceText)) {
        adapterRejectReasons.push("groupon_style_source_blocked");
      }
      if (couponDomainPattern.test(hostText) || couponDomainPattern.test(sourceText) || sourceType === "blocked_generic_coupon_page") {
        adapterRejectReasons.push("generic_coupon_source_blocked");
      }
      if (genericCouponTextPattern.test(sourceText)) {
        adapterRejectReasons.push("promo_code_roundup_blocked");
      }
      if (nationalOnlyTextPattern.test(sourceText) || sourceType === "blocked_nonlocal_result") {
        adapterRejectReasons.push("national_only_source_blocked");
      }
      if (directoryPattern.test(sourceText) && !dealSignalPattern.test(sourceText)) {
        adapterRejectReasons.push("directory_listing_blocked");
      }
    } catch {
      adapterRejectReasons.push("private_or_account_url_blocked");
    }
  }

  if (sourceCity || sourceState) {
    const cityMismatch = Boolean(viewerCity && sourceCity && viewerCity.toLowerCase() !== sourceCity.toLowerCase());
    const stateMismatch = Boolean(
      (viewerState && sourceState && viewerState.toLowerCase() !== sourceState.toLowerCase())
        || (viewerStateAbbr && sourceState && viewerStateAbbr !== sourceState.toUpperCase()),
    );
    if ((viewerCity || viewerState || viewerStateAbbr) && (cityMismatch || stateMismatch)) {
      adapterRejectReasons.push("nonlocal_source_blocked");
    }
  }

  if (sourceType === "blocked_nonlocal_result") {
    adapterRejectReasons.push("nonlocal_source_blocked");
  }

  if (!hasVerifiedPlaceOrAddress) {
    adapterRejectReasons.push("missing_verified_location_blocked");
  }
  if (!hasVerifiedCoordinates) {
    adapterRejectReasons.push("missing_verified_coordinates_blocked");
  }
  if (!hasDistanceMiles) {
    adapterRejectReasons.push("missing_distance_miles_blocked");
  }
  if (!radiusVerified) {
    adapterRejectReasons.push("radius_not_verified_blocked");
  }
  if (Number.isFinite(viewerRadiusMiles) && hasDistanceMiles && !withinViewerRadius) {
    adapterRejectReasons.push("out_of_radius_blocked");
  }
  if (!Number.isFinite(viewerRadiusMiles)) {
    adapterWarnings.push("viewer_radius_missing_from_context");
  }
  if (!viewerCity && !viewerState && !viewerStateAbbr) {
    adapterWarnings.push("viewer_location_missing_from_context");
  }
  if (!intentEntry) {
    adapterWarnings.push("unknown_item_intent_key");
  }
  if (!intentTextMatch && intentEntry) {
    adapterWarnings.push("item_text_match_not_confirmed");
  }
  if (!sourceUrl) {
    adapterWarnings.push("source_url_missing");
  }
  if (!title && !itemText) {
    adapterWarnings.push("title_or_item_text_missing");
  }

  if (extractionConfidence < 0.45) {
    adapterRejectReasons.push("low_extraction_confidence");
  }

  const adapterEligibleForNormalization = adapterRejectReasons.length === 0;
  const safeLocalRelevanceType = adapterEligibleForNormalization
    ? "online_but_locally_usable"
    : (sourceType === "blocked_nonlocal_result" || adapterRejectReasons.includes("nonlocal_source_blocked")
      ? "needs_location_review"
      : "online_but_locally_usable");

  const productName = title || itemText || snippet || pageText || sourceName || merchantName || "";
  const salePrice = normalizePlannerLabel(fixture.sale_price || "") || null;
  const regularPrice = normalizePlannerLabel(fixture.regular_price || "") || null;
  const savingsText = normalizePlannerLabel(fixture.savings_text || "") || null;
  const saleTerms = normalizePlannerLabel(fixture.sale_terms || "") || null;
  const expirationAt = normalizePlannerLabel(fixture.expiration_at || "") || null;
  const dealUrl = normalizePlannerLabel(fixture.deal_url || sourceUrl || "") || null;
  const evidenceReason = normalizePlannerLabel(
    fixture.evidence_reason
      || (sourceType ? `source_type_${sourceType}` : "")
      || (intentEntry ? `item_intent_${itemIntentKey}` : ""),
  ) || null;
  const rawText = [title, snippet, pageText, itemText].filter(Boolean).join(" \n").trim() || null;

  let adapterConfidenceScore = extractionConfidence;
  if (sourceUrl && !adapterRejectReasons.includes("private_or_account_url_blocked")) adapterConfidenceScore += 0.05;
  if (merchantName) adapterConfidenceScore += 0.05;
  if (intentEntry) adapterConfidenceScore += 0.05;
  if (hasVerifiedCoordinates) adapterConfidenceScore += 0.1;
  if (radiusVerified) adapterConfidenceScore += 0.05;
  if (withinViewerRadius) adapterConfidenceScore += 0.1;
  adapterConfidenceScore = Number(Math.max(0, Math.min(1, adapterConfidenceScore)).toFixed(3));

  const normalizedCandidate = {
    item_intent_key: itemIntentKey || null,
    product_name: productName || null,
    merchant_name: merchantName || null,
    store_name: storeName || null,
    business_name: businessName || null,
    source_name: sourceName || null,
    source_url: sourceUrl || null,
    deal_url: dealUrl,
    sale_price: salePrice,
    regular_price: regularPrice,
    savings_text: savingsText,
    sale_terms: saleTerms,
    expiration_at: expirationAt,
    verified_place_name: normalizePlannerLabel(fixture.verified_place_name || "") || null,
    verified_address: normalizePlannerLabel(fixture.verified_address || "") || null,
    verified_latitude: hasVerifiedCoordinates ? candidateLatitude : null,
    verified_longitude: hasVerifiedCoordinates ? candidateLongitude : null,
    distance_miles: hasDistanceMiles ? distanceMiles : null,
    radius_verified: radiusVerified,
    local_relevance_type: safeLocalRelevanceType,
    raw_text: rawText,
    evidence_reason: evidenceReason,
    adapter_reject_reasons: Array.from(new Set(adapterRejectReasons)),
    adapter_warnings: Array.from(new Set(adapterWarnings)),
    adapter_confidence_score: adapterConfidenceScore,
    source_type: sourceType || null,
  };

  return normalizedCandidate;
}

function collectShelfProofFirstRunCandidatesDiagnosticsOnly(input) {
  const normalizedInput = (input && typeof input === "object") ? input : {};
  const latitude = Number.isFinite(Number(normalizedInput.latitude)) ? Number(normalizedInput.latitude) : null;
  const longitude = Number.isFinite(Number(normalizedInput.longitude)) ? Number(normalizedInput.longitude) : null;
  const radiusMiles = Number.isFinite(Number(normalizedInput.radiusMiles))
    ? Number(normalizedInput.radiusMiles)
    : Number.isFinite(Number(normalizedInput.radius_miles))
      ? Number(normalizedInput.radius_miles)
      : null;
  const locationName = normalizePlannerLabel(normalizedInput.locationName || "");
  const city = normalizePlannerLabel(normalizedInput.city || "");
  const state = normalizePlannerLabel(normalizedInput.state || "");
  const nearbyStores = Array.isArray(normalizedInput.nearbyStores)
    ? normalizedInput.nearbyStores.map((store) => normalizePlannerLabel(store)).filter(Boolean).slice(0, 5)
    : [];
  const intentKeys = Array.isArray(normalizedInput.intentKeys)
    ? normalizedInput.intentKeys.map((key) => normalizePlannerLabel(key).toLowerCase().replace(/\s+/g, "_")).filter(Boolean)
    : [];
  const maxIntentCount = Number.isFinite(Number(normalizedInput.maxIntentCount))
    ? Number(normalizedInput.maxIntentCount)
    : undefined;
  const maxQueriesPerIntent = Number.isFinite(Number(normalizedInput.maxQueriesPerIntent))
    ? Number(normalizedInput.maxQueriesPerIntent)
    : undefined;
  const maxTotalQueries = Number.isFinite(Number(normalizedInput.maxTotalQueries))
    ? Number(normalizedInput.maxTotalQueries)
    : undefined;
  const sourceFixtures = Array.isArray(normalizedInput.sourceFixtures) ? normalizedInput.sourceFixtures : [];

  const orchestrationSummary = buildShelfProofFirstRunBasketDiscoveryPlan({
    latitude,
    longitude,
    radiusMiles,
    locationName,
    city,
    state,
    nearbyStores,
    intentKeys,
    maxIntentCount,
    maxQueriesPerIntent,
    maxTotalQueries,
  });

  const diagnosticsContext = {
    latitude,
    longitude,
    radiusMiles,
    locationName,
    city,
    state,
    viewerLatitude: latitude,
    viewerLongitude: longitude,
    viewerCity: city,
    viewerState: state,
    feedContext: "public_home",
    now: normalizedInput.now,
  };

  const createPlainMap = () => Object.create(null);

  /** @type {Record<string, { planned: boolean; adapted_count: number; normalization_pass_count: number; output_gate_pass_count: number }>} */
  const itemIntentCoverage = createPlainMap();
  /** @type {Record<string, { merchant_name: string | null; source_name: string | null; source_url: string | null; adapted_count: number; normalization_pass_count: number; output_gate_pass_count: number }>} */
  const merchantSourceCoverage = createPlainMap();
  /** @type {Record<string, number>} */
  const rejectReasonCounts = createPlainMap();
  /** @type {Record<string, number>} */
  const warningCounts = createPlainMap();
  /** @type {Record<string, number>} */
  const successByItemIntent = createPlainMap();
  /** @type {Record<string, number>} */
  const successByMerchantSource = createPlainMap();
  const safePublicCandidatesPreview = [];

  let adaptedCandidateCount = 0;
  let normalizationEligibleCount = 0;
  let outputGatePassCount = 0;
  let adapterRejectionCount = 0;
  let normalizationRejectionCount = 0;
  let outputGateRejectionCount = 0;

  const plannedIntentKeys = Array.isArray(orchestrationSummary.plans)
    ? orchestrationSummary.plans.map((plan) => plan.intent_key).filter(Boolean)
    : [];
  const plannedQueryCount = Number.isFinite(Number(orchestrationSummary.query_count))
    ? Number(orchestrationSummary.query_count)
    : 0;

  const incrementCount = (bucket, key, amount = 1) => {
    if (!key) return;
    bucket[key] = (bucket[key] || 0) + amount;
  };

  const readCount = (bucket, key) => {
    if (!bucket || !key) return 0;
    const value = bucket[key];
    return Number.isFinite(Number(value)) ? Number(value) : 0;
  };

  const incrementAll = (bucket, values) => {
    for (const value of Array.isArray(values) ? values : []) {
      incrementCount(bucket, value);
    }
  };

  for (let index = 0; index < sourceFixtures.length; index += 1) {
    const fixture = sourceFixtures[index];
    const adapted = adaptShelfProofSourceFixtureToFirstRunCandidate(fixture, diagnosticsContext);
    adaptedCandidateCount += 1;

    incrementAll(rejectReasonCounts, adapted.adapter_reject_reasons);
    incrementAll(warningCounts, adapted.adapter_warnings);
    if (Array.isArray(adapted.adapter_reject_reasons) && adapted.adapter_reject_reasons.length > 0) {
      adapterRejectionCount += 1;
    }

    const normalizedCandidate = normalizeShelfProofFirstRunDealCandidateForContract(adapted, diagnosticsContext);
    incrementAll(rejectReasonCounts, normalizedCandidate.reject_reasons);
    incrementAll(warningCounts, normalizedCandidate.warnings);
    if (normalizedCandidate.eligible_for_public_output) {
      normalizationEligibleCount += 1;
    } else {
      normalizationRejectionCount += 1;
    }

    const gateResult = evaluateShelfProofAppIdentifiedPublicOutputGate(normalizedCandidate, diagnosticsContext);
    incrementAll(rejectReasonCounts, gateResult.reject_reasons);
    incrementAll(warningCounts, gateResult.warnings);
    if (gateResult.eligible_for_public_output) {
      outputGatePassCount += 1;
      const itemKey = normalizePlannerLabel(gateResult.safe_public_candidate?.item_intent_key || normalizedCandidate.item_intent_key || "").toLowerCase().replace(/\s+/g, "_");
      const merchantKey = normalizePlannerLabel(gateResult.safe_public_candidate?.merchant_name || normalizedCandidate.merchant_name || "")
        .toLowerCase();
      const sourceKey = normalizePlannerLabel(gateResult.safe_public_candidate?.source_name || normalizedCandidate.source_name || normalizedCandidate.source_url || "")
        .toLowerCase();
      incrementCount(successByItemIntent, itemKey);
      incrementCount(successByMerchantSource, merchantKey || sourceKey || "unknown_source");
      safePublicCandidatesPreview.push({
        contract_only_preview: true,
        fixture_index: index,
        item_intent_key: itemKey || null,
        merchant_name: gateResult.safe_public_candidate?.merchant_name || normalizedCandidate.merchant_name || null,
        source_name: gateResult.safe_public_candidate?.source_name || normalizedCandidate.source_name || null,
        source_url: gateResult.safe_public_candidate?.source_url || normalizedCandidate.source_url || null,
        safe_public_candidate: gateResult.safe_public_candidate,
      });
    } else {
      outputGateRejectionCount += 1;
    }

    const coverageKey = normalizePlannerLabel(normalizedCandidate.item_intent_key || adapted.item_intent_key || "").toLowerCase().replace(/\s+/g, "_");
    if (coverageKey) {
      if (!itemIntentCoverage[coverageKey]) {
        itemIntentCoverage[coverageKey] = {
          planned: plannedIntentKeys.includes(coverageKey),
          adapted_count: 0,
          normalization_pass_count: 0,
          output_gate_pass_count: 0,
        };
      }
      itemIntentCoverage[coverageKey].adapted_count += 1;
      if (normalizedCandidate.eligible_for_public_output) {
        itemIntentCoverage[coverageKey].normalization_pass_count += 1;
      }
      if (gateResult.eligible_for_public_output) {
        itemIntentCoverage[coverageKey].output_gate_pass_count += 1;
      }
    }

    const merchantCoverageKey = normalizePlannerLabel(normalizedCandidate.merchant_name || adapted.merchant_name || normalizedCandidate.source_name || adapted.source_name || "").toLowerCase();
    const sourceCoverageKey = normalizePlannerLabel(normalizedCandidate.source_name || adapted.source_name || normalizedCandidate.source_url || adapted.source_url || "").toLowerCase();
    const merchantSourceKey = `${merchantCoverageKey || "unknown_merchant"} | ${sourceCoverageKey || "unknown_source"}`;
    if (!merchantSourceCoverage[merchantSourceKey]) {
      merchantSourceCoverage[merchantSourceKey] = {
        merchant_name: normalizedCandidate.merchant_name || adapted.merchant_name || null,
        source_name: normalizedCandidate.source_name || adapted.source_name || null,
        source_url: normalizedCandidate.source_url || adapted.source_url || null,
        adapted_count: 0,
        normalization_pass_count: 0,
        output_gate_pass_count: 0,
      };
    }
    merchantSourceCoverage[merchantSourceKey].adapted_count += 1;
    if (normalizedCandidate.eligible_for_public_output) {
      merchantSourceCoverage[merchantSourceKey].normalization_pass_count += 1;
    }
    if (gateResult.eligible_for_public_output) {
      merchantSourceCoverage[merchantSourceKey].output_gate_pass_count += 1;
    }
  }

  const sourceUrlRejectionCount = readCount(rejectReasonCounts, "missing_source_url_blocked")
    + readCount(rejectReasonCounts, "private_or_account_url_blocked");
  const genericPromoRejectionCount = readCount(rejectReasonCounts, "generic_coupon_source_blocked")
    + readCount(rejectReasonCounts, "promo_code_roundup_blocked")
    + readCount(rejectReasonCounts, "groupon_style_source_blocked");
  const lowConfidenceRejectionCount = readCount(rejectReasonCounts, "low_extraction_confidence");
  const nonlocalRejectionCount = readCount(rejectReasonCounts, "nonlocal_source_blocked")
    + readCount(rejectReasonCounts, "national_only_source_blocked");
  const missingLocationRejectionCount = readCount(rejectReasonCounts, "missing_verified_location_blocked")
    + readCount(rejectReasonCounts, "verified_redeemable_location_required");
  const outOfRadiusRejectionCount = readCount(rejectReasonCounts, "out_of_radius_blocked")
    + readCount(rejectReasonCounts, "distance_miles_within_radius_required");
  const unknownItemIntentRejectionCount = readCount(rejectReasonCounts, "unknown_item_intent_key")
    + readCount(rejectReasonCounts, "item_intent_key_not_in_first_run_catalog");

  const sortedRejectReasons = Object.entries(rejectReasonCounts)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 10)
    .map(([reason, count]) => ({ reason, count }));

  const failureSignals = [];
  if (sourceFixtures.length === 0) failureSignals.push("no_fixtures");
  if (sourceUrlRejectionCount > 0) failureSignals.push("url_quality");
  if (genericPromoRejectionCount > 0) failureSignals.push("source_quality");
  if (lowConfidenceRejectionCount > 0) failureSignals.push("source_quality");
  if (nonlocalRejectionCount > 0 || outOfRadiusRejectionCount > 0) failureSignals.push("locality");
  if (missingLocationRejectionCount > 0) failureSignals.push("location_radius_proof");
  if (unknownItemIntentRejectionCount > 0) failureSignals.push("item_mismatch");
  if (outputGatePassCount > 0) failureSignals.push("some_passes_diagnostics_only");

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    mode: "diagnostics_only",
    user_facing_results_enabled: false,
    fetch_enabled: false,
    ai_enabled: false,
    cache_write_enabled: false,
    public_output_enabled: false,
    location_context: orchestrationSummary.location_context,
    radius_miles: orchestrationSummary.radius_miles,
    orchestration_summary: orchestrationSummary,
    source_fixture_count: sourceFixtures.length,
    adapted_candidate_count: adaptedCandidateCount,
    normalization_eligible_count: normalizationEligibleCount,
    output_gate_pass_count: outputGatePassCount,
    public_card_count: 0,
    safe_public_candidates_preview: safePublicCandidatesPreview,
    reject_reason_counts: rejectReasonCounts,
    warning_counts: warningCounts,
    item_intent_coverage: {
      planned_intent_keys: plannedIntentKeys,
      pass_by_item_intent: successByItemIntent,
      coverage_by_item_intent: itemIntentCoverage,
    },
    store_anchor_coverage: {
      nearby_stores_considered: nearbyStores,
      pass_by_merchant_source: successByMerchantSource,
      coverage_by_merchant_source: merchantSourceCoverage,
    },
    diagnostics: {
      total_fixtures_considered: sourceFixtures.length,
      adapted_candidates: adaptedCandidateCount,
      adapter_rejections: adapterRejectionCount,
      normalization_rejections: normalizationRejectionCount,
      output_gate_rejections: outputGateRejectionCount,
      source_url_rejections: sourceUrlRejectionCount,
      generic_promo_rejections: genericPromoRejectionCount,
      low_confidence_rejections: lowConfidenceRejectionCount,
      nonlocal_rejections: nonlocalRejectionCount,
      missing_location_rejections: missingLocationRejectionCount,
      out_of_radius_rejections: outOfRadiusRejectionCount,
      unknown_item_intent_rejections: unknownItemIntentRejectionCount,
      item_intents_planned: plannedIntentKeys,
      query_count_planned: plannedQueryCount,
      source_fixtures_considered: sourceFixtures.map((fixture, index) => ({
        index,
        source_type: normalizePlannerLabel(fixture?.source_type || "") || null,
        source_name: normalizePlannerLabel(fixture?.source_name || "") || null,
      })),
      top_reject_reasons: sortedRejectReasons,
      failure_reason_summary: failureSignals.length > 0 ? Array.from(new Set(failureSignals)) : ["contract-only-diagnostics"],
      no_fetch_attempted: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      public_runtime_unchanged: true,
    },
    safety_gates: [
      {
        gate_key: "public_output_disabled",
        required: true,
        required_value: false,
      },
      {
        gate_key: "no_fetch_no_ai_no_cache",
        required: true,
        required_value: true,
      },
      {
        gate_key: "local_radius_proof_required",
        required: true,
        required_value: true,
      },
      {
        gate_key: "source_quality_gate_required",
        required: true,
        required_value: true,
      },
    ],
  };
}

function hashShelfProofContractValue(value) {
  const input = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function roundShelfProofContractNumber(value, decimals) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const factor = 10 ** decimals;
  return Math.round(numeric * factor) / factor;
}

function normalizeShelfProofContractIntentKeys(value) {
  const input = Array.isArray(value) ? value : [];
  return Array.from(new Set(
    input
      .map((entry) => normalizePlannerLabel(entry).toLowerCase().replace(/\s+/g, "_"))
      .filter(Boolean),
  )).sort();
}

function buildShelfProofFirstRunCacheKeyForContract(input) {
  const normalizedInput = (input && typeof input === "object") ? input : {};
  const locationContext = (normalizedInput.location_context && typeof normalizedInput.location_context === "object")
    ? normalizedInput.location_context
    : {};

  const stateTokens = toStateTokens(
    normalizedInput.state
      || normalizedInput.state_abbr
      || locationContext.state
      || locationContext.state_abbr
      || "",
  );

  const intentKeys = normalizeShelfProofContractIntentKeys(
    normalizedInput.item_intent_keys
      || normalizedInput.selected_item_intent_keys
      || normalizedInput.intentKeys
      || locationContext.item_intent_keys,
  );

  const sourceParserMode = normalizePlannerLabel(
    normalizedInput.source_parser_mode
      || normalizedInput.source_mode
      || normalizedInput.parser_mode
      || "source_fixture_contract",
  ).toLowerCase();

  const dealBrainMode = normalizePlannerLabel(
    normalizedInput.deal_brain_mode
      || normalizedInput.mode
      || "diagnostics_only",
  ).toLowerCase();

  const diagnosticsModeMarker = normalizePlannerLabel(
    normalizedInput.diagnostics_mode_marker
      || `${dealBrainMode}:contract_only`,
  ).toLowerCase();

  const fingerprint = {
    cache_contract_version: SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION,
    parser_schema_version: normalizePlannerLabel(
      normalizedInput.parser_schema_version || SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    ),
    latitude: roundShelfProofContractNumber(
      normalizedInput.latitude ?? locationContext.latitude,
      3,
    ),
    longitude: roundShelfProofContractNumber(
      normalizedInput.longitude ?? locationContext.longitude,
      3,
    ),
    radius_miles: roundShelfProofContractNumber(
      normalizedInput.radius_miles ?? normalizedInput.radiusMiles ?? locationContext.radius_miles,
      1,
    ),
    location_name: normalizePlannerLabel(
      normalizedInput.location_name
        || normalizedInput.locationName
        || locationContext.location_name
        || "",
    ).toLowerCase(),
    city: normalizePlannerLabel(normalizedInput.city || locationContext.city || "").toLowerCase(),
    state_abbr: (stateTokens.state_abbr || "").toLowerCase(),
    state_full: (stateTokens.state_full || "").toLowerCase(),
    item_intent_keys: intentKeys,
    source_parser_mode: sourceParserMode,
    deal_brain_mode: dealBrainMode,
    diagnostics_mode_marker: diagnosticsModeMarker,
  };

  const fingerprintText = JSON.stringify(fingerprint);
  return `shelfproof_first_run:${SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION}:${hashShelfProofContractValue(fingerprintText)}`;
}

function revalidateShelfProofCachedCandidatesForContract(
  cachePayload,
  context,
) {
  const payload = (cachePayload && typeof cachePayload === "object") ? cachePayload : {};
  const inputContext = (context && typeof context === "object") ? context : {};
  const warnings = [];
  const rejectReasonCounts = {};

  const incrementRejectReason = (reason) => {
    if (!reason) return;
    rejectReasonCounts[reason] = (rejectReasonCounts[reason] || 0) + 1;
  };

  const toNormalizedStateAbbr = (value) => {
    const stateTokens = toStateTokens(value || "");
    return normalizePlannerLabel(stateTokens.state_abbr || "").toUpperCase();
  };

  const payloadCacheVersion = normalizePlannerLabel(payload.cache_version || "");
  const payloadSchemaVersion = normalizePlannerLabel(payload.schema_version || "");
  const payloadGeneratedAt = normalizePlannerLabel(payload.generated_at || "");

  const payloadRadiusMiles = Number(payload.radius_miles);
  const contextRadiusMiles = Number(inputContext.radius_miles ?? inputContext.radiusMiles);
  const normalizedContextRadiusMiles = Number.isFinite(contextRadiusMiles) && contextRadiusMiles > 0
    ? Number(contextRadiusMiles)
    : null;

  const payloadLocation = (payload.location_context && typeof payload.location_context === "object")
    ? payload.location_context
    : {};
  const contextLocation = (inputContext.location_context && typeof inputContext.location_context === "object")
    ? inputContext.location_context
    : {};

  const payloadLocationName = normalizePlannerLabel(payloadLocation.location_name || payloadLocation.locationName || "");
  const contextLocationName = normalizePlannerLabel(
    inputContext.location_name
      || inputContext.locationName
      || contextLocation.location_name
      || contextLocation.locationName
      || "",
  );

  const payloadCity = normalizePlannerLabel(payloadLocation.city || "");
  const contextCity = normalizePlannerLabel(
    inputContext.city
      || contextLocation.city
      || "",
  );

  const payloadStateAbbr = toNormalizedStateAbbr(
    payloadLocation.state_abbr || payloadLocation.state || payloadLocation.state_full || "",
  );
  const contextStateAbbr = toNormalizedStateAbbr(
    inputContext.state_abbr
      || inputContext.state
      || contextLocation.state_abbr
      || contextLocation.state
      || "",
  );

  const payloadLatitude = Number(payloadLocation.latitude);
  const payloadLongitude = Number(payloadLocation.longitude);
  const contextLatitude = Number(
    inputContext.latitude
      ?? inputContext.viewerLatitude
      ?? contextLocation.latitude,
  );
  const contextLongitude = Number(
    inputContext.longitude
      ?? inputContext.viewerLongitude
      ?? contextLocation.longitude,
  );

  const payloadIntentKeys = normalizeShelfProofContractIntentKeys(payload.item_intent_keys);
  const requestedIntentKeys = normalizeShelfProofContractIntentKeys(
    inputContext.item_intent_keys
      || inputContext.intentKeys
      || payload.item_intent_keys,
  );

  const cacheVersionMatch = payloadCacheVersion === SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION;
  if (!cacheVersionMatch) warnings.push("cache_contract_version_mismatch");

  const parserSchemaMatch = payloadSchemaVersion === SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION;
  if (!parserSchemaMatch) warnings.push("parser_schema_version_mismatch");

  const radiusComparable = Number.isFinite(payloadRadiusMiles) && payloadRadiusMiles > 0
    && Number.isFinite(normalizedContextRadiusMiles) && Number(normalizedContextRadiusMiles) > 0;
  if (!radiusComparable) warnings.push("radius_context_incomplete");

  const radiusCompatible = radiusComparable
    ? Number(normalizedContextRadiusMiles) <= Number(payloadRadiusMiles)
    : false;
  if (!radiusCompatible) warnings.push("radius_not_equal_or_narrower_than_cached");

  const locationNameCompatible = !payloadLocationName || !contextLocationName
    || payloadLocationName.toLowerCase() === contextLocationName.toLowerCase();
  const cityCompatible = !payloadCity || !contextCity || payloadCity.toLowerCase() === contextCity.toLowerCase();
  const stateCompatible = !payloadStateAbbr || !contextStateAbbr || payloadStateAbbr === contextStateAbbr;

  const coordinatesComparable = Number.isFinite(payloadLatitude)
    && Number.isFinite(payloadLongitude)
    && Number.isFinite(contextLatitude)
    && Number.isFinite(contextLongitude);
  const coordinateDeltaCompatible = coordinatesComparable
    ? Math.abs(payloadLatitude - contextLatitude) <= 0.3
      && Math.abs(payloadLongitude - contextLongitude) <= 0.3
    : true;

  const locationCompatible = locationNameCompatible
    && cityCompatible
    && stateCompatible
    && coordinateDeltaCompatible;
  if (!locationCompatible) warnings.push("viewer_location_context_incompatible");

  if (requestedIntentKeys.length === 0) {
    warnings.push("requested_item_intent_keys_missing");
  }

  const cachedCandidates = Array.isArray(payload.cached_candidates)
    ? payload.cached_candidates
    : [];
  const safePublicCandidatesPreview = [];

  let revalidatedCandidateCount = 0;
  let rejectedCachedCandidateCount = 0;

  const contextRadiusForChecks = Number.isFinite(normalizedContextRadiusMiles)
    ? Number(normalizedContextRadiusMiles)
    : Number(payloadRadiusMiles);

  for (const rawCandidate of cachedCandidates) {
    const candidate = (rawCandidate && typeof rawCandidate === "object") ? rawCandidate : {};
    const candidateRejectReasons = [];

    if (!cacheVersionMatch) candidateRejectReasons.push("cache_contract_version_mismatch");
    if (!parserSchemaMatch) candidateRejectReasons.push("parser_schema_version_mismatch");
    if (!radiusCompatible) candidateRejectReasons.push("radius_not_equal_or_narrower_than_cached");
    if (!locationCompatible) candidateRejectReasons.push("viewer_location_context_incompatible");

    const itemIntentKey = normalizePlannerLabel(candidate.item_intent_key || "")
      .toLowerCase()
      .replace(/\s+/g, "_");
    const intentEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(itemIntentKey) || null;

    if (!itemIntentKey || !intentEntry) {
      candidateRejectReasons.push("unknown_item_intent_key");
    }
    if (requestedIntentKeys.length > 0 && !requestedIntentKeys.includes(itemIntentKey)) {
      candidateRejectReasons.push("item_intent_not_requested");
    }

    const sourceUrl = normalizePlannerLabel(candidate.source_url || candidate.deal_url || "");
    let sourceUrlProtocolValid = false;
    let sourceUrlPrivateOrAccount = false;
    if (!sourceUrl) {
      candidateRejectReasons.push("missing_source_url");
    } else {
      try {
        const parsed = new URL(sourceUrl);
        const protocol = normalizePlannerLabel(parsed.protocol).toLowerCase();
        sourceUrlProtocolValid = protocol === "http:" || protocol === "https:";
        if (!sourceUrlProtocolValid) {
          candidateRejectReasons.push("source_url_http_https_required");
        }
        const privatePattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
        const urlText = `${parsed.hostname || ""} ${parsed.pathname || ""} ${parsed.search || ""}`;
        sourceUrlPrivateOrAccount = privatePattern.test(urlText);
        if (sourceUrlPrivateOrAccount) {
          candidateRejectReasons.push("source_url_private_or_account_scoped");
        }
      } catch {
        candidateRejectReasons.push("source_url_http_https_required");
      }
    }

    const merchantAnchor = normalizePlannerLabel(
      candidate.merchant_name
        || candidate.store_name
        || candidate.business_name
        || candidate.source_name
        || "",
    );
    if (!merchantAnchor) {
      candidateRejectReasons.push("merchant_store_business_anchor_required");
    }

    const intentText = [
      normalizePlannerLabel(candidate.item_text || ""),
      normalizePlannerLabel(candidate.product_name || ""),
      normalizePlannerLabel(candidate.display_title || ""),
      normalizePlannerLabel(candidate.raw_text || ""),
      normalizePlannerLabel(candidate.evidence_reason || ""),
    ].filter(Boolean).join(" ").toLowerCase();
    const intentAliases = Array.isArray(intentEntry?.aliases)
      ? intentEntry.aliases.map((alias) => normalizePlannerLabel(alias).toLowerCase()).filter(Boolean)
      : [];
    const intentKeyPhrase = itemIntentKey.replace(/_/g, " ");
    const intentTextMatch = Boolean(intentEntry) && (
      intentAliases.some((alias) => intentText.includes(alias))
      || intentText.includes(itemIntentKey)
      || intentText.includes(intentKeyPhrase)
    );
    if (!intentTextMatch) {
      candidateRejectReasons.push("item_intent_match_required");
    }

    const hasVerifiedLocation = Boolean(
      normalizePlannerLabel(candidate.verified_place_name || "")
      || normalizePlannerLabel(candidate.verified_address || ""),
    );
    if (!hasVerifiedLocation) {
      candidateRejectReasons.push("verified_redeemable_location_required");
    }

    const verifiedLatitude = Number(candidate.verified_latitude);
    const verifiedLongitude = Number(candidate.verified_longitude);
    if (!Number.isFinite(verifiedLatitude) || !Number.isFinite(verifiedLongitude)) {
      candidateRejectReasons.push("verified_coordinates_required");
    }

    const distanceMiles = Number(candidate.distance_miles);
    if (!Number.isFinite(distanceMiles) || distanceMiles < 0) {
      candidateRejectReasons.push("distance_miles_required");
    }
    if (candidate.radius_verified !== true) {
      candidateRejectReasons.push("radius_verified_required");
    }
    if (!Number.isFinite(contextRadiusForChecks) || (Number.isFinite(distanceMiles) && distanceMiles > Number(contextRadiusForChecks))) {
      candidateRejectReasons.push("distance_miles_within_radius_required");
    }

    const normalizationResult = normalizeShelfProofFirstRunDealCandidateForContract(candidate, {
      radius_miles: contextRadiusForChecks,
    });
    if (!normalizationResult.eligible_for_public_output) {
      for (const reason of Array.isArray(normalizationResult.reject_reasons) ? normalizationResult.reject_reasons : []) {
        candidateRejectReasons.push(reason);
      }
    }

    const gateResult = evaluateShelfProofAppIdentifiedPublicOutputGate(normalizationResult, {
      radiusMiles: contextRadiusForChecks,
      locationName: contextLocationName || payloadLocationName,
      city: contextCity || payloadCity,
      state: contextStateAbbr || payloadStateAbbr,
      viewerLatitude: Number.isFinite(contextLatitude) ? contextLatitude : payloadLatitude,
      viewerLongitude: Number.isFinite(contextLongitude) ? contextLongitude : payloadLongitude,
      feedContext: "public_home",
      now: normalizePlannerLabel(inputContext.now || payloadGeneratedAt || "1970-01-01T00:00:00.000Z"),
    });
    if (!gateResult.eligible_for_public_output) {
      for (const reason of Array.isArray(gateResult.reject_reasons) ? gateResult.reject_reasons : []) {
        candidateRejectReasons.push(reason);
      }
    }

    const uniqueRejectReasons = Array.from(new Set(candidateRejectReasons));
    if (uniqueRejectReasons.length > 0) {
      rejectedCachedCandidateCount += 1;
      for (const reason of uniqueRejectReasons) {
        incrementRejectReason(reason);
      }
      continue;
    }

    revalidatedCandidateCount += 1;
    safePublicCandidatesPreview.push({
      contract_only_preview: true,
      item_intent_key: itemIntentKey || null,
      merchant_name: merchantAnchor || null,
      source_url: sourceUrl || null,
      distance_miles: Number.isFinite(distanceMiles) ? Number(distanceMiles) : null,
      radius_verified: candidate.radius_verified === true,
    });
  }

  const cacheEligibleForReuse = cacheVersionMatch
    && parserSchemaMatch
    && radiusCompatible
    && locationCompatible
    && revalidatedCandidateCount > 0;

  const diagnostics = {
    cache_contract_version_expected: SHELFPROOF_FIRST_RUN_CACHE_CONTRACT_VERSION,
    cache_contract_version_actual: payloadCacheVersion || null,
    parser_schema_version_expected: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    parser_schema_version_actual: payloadSchemaVersion || null,
    cache_version_match: cacheVersionMatch,
    parser_schema_match: parserSchemaMatch,
    payload_radius_miles: Number.isFinite(payloadRadiusMiles) ? Number(payloadRadiusMiles) : null,
    context_radius_miles: Number.isFinite(normalizedContextRadiusMiles) ? Number(normalizedContextRadiusMiles) : null,
    radius_compatible_equal_or_narrower: radiusCompatible,
    location_compatible: locationCompatible,
    requested_item_intent_keys: requestedIntentKeys,
    cached_item_intent_keys: payloadIntentKeys,
    cached_candidate_count: cachedCandidates.length,
    generated_at: payloadGeneratedAt || null,
    no_fetch_attempted: true,
    no_ai_called: true,
    no_cache_read: true,
    no_cache_write: true,
    no_public_cards_returned: true,
  };

  return {
    schema_version: SHELFPROOF_FIRST_RUN_CACHE_REVALIDATION_SCHEMA_VERSION,
    cache_eligible_for_reuse: cacheEligibleForReuse,
    public_output_enabled: false,
    cache_read_enabled: false,
    cache_write_enabled: false,
    revalidated_candidate_count: revalidatedCandidateCount,
    rejected_cached_candidate_count: rejectedCachedCandidateCount,
    reject_reason_counts: rejectReasonCounts,
    warnings: Array.from(new Set(warnings)),
    diagnostics,
    safe_public_candidates_preview: safePublicCandidatesPreview,
  };
}

function evaluateShelfProofLiveFetchProbeEligibilityForContract(input) {
  const normalizedInput = (input && typeof input === "object") ? input : {};
  const blockReasons = [];
  const warnings = [];
  const requiredBeforeFetch = [];

  const addBlockReason = (reason) => {
    if (!reason) return;
    blockReasons.push(reason);
    requiredBeforeFetch.push(reason);
  };

  const normalizeBoolean = (value) => value === true;
  const sourceUrl = normalizePlannerLabel(normalizedInput.source_url || "");
  const sourceDomainInput = normalizePlannerLabel(normalizedInput.source_domain || "").toLowerCase();
  const sourceType = normalizePlannerLabel(normalizedInput.source_type || "").toLowerCase();
  const intentKey = normalizePlannerLabel(normalizedInput.intent_key || "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  const expectedParserType = normalizePlannerLabel(normalizedInput.expected_parser_type || "").toLowerCase();
  const merchantAnchor = normalizePlannerLabel(
    normalizedInput.merchant_name
      || normalizedInput.store_name
      || normalizedInput.business_name
      || "",
  );

  const locationName = normalizePlannerLabel(normalizedInput.locationName || normalizedInput.location_name || "");
  const city = normalizePlannerLabel(normalizedInput.city || "");
  const state = normalizePlannerLabel(normalizedInput.state || normalizedInput.state_abbr || "");

  const latitude = Number(normalizedInput.latitude);
  const longitude = Number(normalizedInput.longitude);
  const radiusMiles = Number(normalizedInput.radiusMiles ?? normalizedInput.radius_miles);

  const requiresJs = normalizeBoolean(normalizedInput.requires_js);
  const requiresOcr = normalizeBoolean(normalizedInput.requires_ocr);
  const requiresLogin = normalizeBoolean(normalizedInput.requires_login);
  const requiresAccount = normalizeBoolean(normalizedInput.requires_account);
  const isOfficialSource = normalizeBoolean(normalizedInput.is_official_source);
  const sourceConfidenceRaw = Number(normalizedInput.source_confidence);
  const sourceConfidence = Number.isFinite(sourceConfidenceRaw)
    ? Math.max(0, Math.min(1, sourceConfidenceRaw))
    : 0;

  const supportsJsFetchProbe = false;
  const supportsOcrFetchProbe = false;

  let sourceUrlProtocolValid = false;
  let sourceUrlPrivateOrAccountScoped = false;
  let resolvedHost = "";

  if (!sourceUrl) {
    addBlockReason("missing_source_url");
  } else {
    try {
      const parsed = new URL(sourceUrl);
      const protocol = normalizePlannerLabel(parsed.protocol).toLowerCase();
      sourceUrlProtocolValid = protocol === "http:" || protocol === "https:";
      resolvedHost = normalizePlannerLabel(parsed.hostname || "").toLowerCase();
      if (!sourceUrlProtocolValid) {
        addBlockReason("source_url_http_https_required");
      }

      const privatePathPattern = /\b(email|inbox|account|login|log-in|signin|sign-in|receipt|profile|checkout)\b/i;
      const privateUrlText = `${parsed.hostname || ""} ${parsed.pathname || ""} ${parsed.search || ""}`;
      sourceUrlPrivateOrAccountScoped = privatePathPattern.test(privateUrlText);
      if (sourceUrlPrivateOrAccountScoped) {
        addBlockReason("source_url_private_or_account_scoped");
      }
    } catch {
      addBlockReason("source_url_http_https_required");
    }
  }

  const sourceText = [
    sourceUrl,
    sourceDomainInput,
    resolvedHost,
    sourceType,
    merchantAnchor,
  ].filter(Boolean).join(" ").toLowerCase();

  const grouponPattern = /\bgroupon\b|groupon\.com/i;
  const genericCouponPattern = /(retailmenot\.com|coupons\.com|slickdeals\.net|thekrazycouponlady\.com)/i;
  const promoRoundupPattern = /\b(coupon\s*code|coupon\s*codes|promo\s*code|promo\s*codes|promo\s*codes? roundup|coupon\s*codes? roundup|discount\s*code|discount\s*codes)\b/i;
  const nationalOnlyPattern = /\b(nationwide|national|online only|available online|free shipping|ships? to|ship(?:s|ping)? to|web only|chain[-\s]?wide|all stores|all locations)\b/i;

  if (grouponPattern.test(sourceText)) {
    addBlockReason("groupon_style_source_blocked");
  }
  if (genericCouponPattern.test(sourceText)) {
    addBlockReason("generic_coupon_source_blocked");
  }
  if (promoRoundupPattern.test(sourceText)) {
    addBlockReason("promo_code_roundup_blocked");
  }
  if (sourceType.includes("promo_code_roundup") || sourceType.includes("coupon_roundup")) {
    addBlockReason("promo_code_roundup_blocked");
  }
  if (nationalOnlyPattern.test(sourceText)) {
    addBlockReason("national_or_free_shipping_only_source_blocked");
  }

  const knownIntent = Boolean(intentKey && SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.has(intentKey));
  if (!knownIntent) {
    addBlockReason("unknown_item_intent_key");
  }

  const hasLocationContext = Boolean(locationName || city || state)
    && Number.isFinite(latitude)
    && Number.isFinite(longitude);
  if (!hasLocationContext) {
    addBlockReason("location_context_required");
  }

  const hasValidRadius = Number.isFinite(radiusMiles) && radiusMiles > 0;
  if (!hasValidRadius) {
    addBlockReason("radius_miles_required");
  }

  if (!merchantAnchor) {
    addBlockReason("merchant_store_business_anchor_required");
  }

  const parserTypeKnown = Boolean(expectedParserType)
    && expectedParserType !== "unknown"
    && expectedParserType !== "unsupported";
  if (!parserTypeKnown) {
    addBlockReason("expected_parser_type_required");
  }

  if (requiresLogin || requiresAccount) {
    addBlockReason("source_requires_login_or_account");
  }

  if (!isOfficialSource && sourceConfidence < 0.75) {
    addBlockReason("source_trust_below_threshold");
  }

  if (requiresJs && !supportsJsFetchProbe) {
    warnings.push("source_requires_js_execution");
    addBlockReason("source_requires_js_not_supported");
  }
  if (requiresOcr && !supportsOcrFetchProbe) {
    warnings.push("source_requires_ocr_processing");
    addBlockReason("source_requires_ocr_not_supported");
  }

  const uniqueBlockReasons = Array.from(new Set(blockReasons));
  const uniqueWarnings = Array.from(new Set(warnings));
  const uniqueRequiredBeforeFetch = Array.from(new Set(requiredBeforeFetch));

  return {
    schema_version: SHELFPROOF_DISABLED_LIVE_FETCH_PROBE_SCHEMA_VERSION,
    probe_enabled: ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE,
    fetch_allowed: false,
    would_fetch: false,
    would_call_ai: false,
    would_write_cache: false,
    would_return_public_cards: false,
    eligible_for_future_probe: uniqueBlockReasons.length === 0,
    block_reasons: uniqueBlockReasons,
    warnings: uniqueWarnings,
    required_before_fetch: uniqueRequiredBeforeFetch,
    diagnostics: {
      source_url: sourceUrl || null,
      source_domain: sourceDomainInput || resolvedHost || null,
      source_type: sourceType || null,
      intent_key: intentKey || null,
      expected_parser_type: expectedParserType || null,
      location_name: locationName || null,
      city: city || null,
      state: state || null,
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      radius_miles: hasValidRadius ? radiusMiles : null,
      merchant_anchor: merchantAnchor || null,
      is_official_source: isOfficialSource,
      source_confidence: sourceConfidence,
      source_url_protocol_valid: sourceUrlProtocolValid,
      source_url_private_or_account_scoped: sourceUrlPrivateOrAccountScoped,
      parser_type_known: parserTypeKnown,
      known_item_intent: knownIntent,
      has_location_context: hasLocationContext,
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cache_write: true,
      no_public_cards_returned: true,
    },
  };
}

function buildShelfProofDisabledLiveFetchProbePlanForContract(input) {
  const normalizedInput = (input && typeof input === "object") ? input : {};
  const eligibility = evaluateShelfProofLiveFetchProbeEligibilityForContract(normalizedInput);

  const sourcePlan = {
    source_url: normalizePlannerLabel(normalizedInput.source_url || "") || null,
    source_domain: normalizePlannerLabel(normalizedInput.source_domain || "") || null,
    source_type: normalizePlannerLabel(normalizedInput.source_type || "") || null,
    merchant_name: normalizePlannerLabel(normalizedInput.merchant_name || "") || null,
    store_name: normalizePlannerLabel(normalizedInput.store_name || "") || null,
    intent_key: normalizePlannerLabel(normalizedInput.intent_key || "").toLowerCase().replace(/\s+/g, "_") || null,
    expected_parser_type: normalizePlannerLabel(normalizedInput.expected_parser_type || "") || null,
    location_name: normalizePlannerLabel(normalizedInput.locationName || normalizedInput.location_name || "") || null,
    city: normalizePlannerLabel(normalizedInput.city || "") || null,
    state: normalizePlannerLabel(normalizedInput.state || normalizedInput.state_abbr || "") || null,
    radius_miles: Number.isFinite(Number(normalizedInput.radiusMiles ?? normalizedInput.radius_miles))
      ? Number(normalizedInput.radiusMiles ?? normalizedInput.radius_miles)
      : null,
    planning_note: "disabled_contract_only_no_fetch_executed",
  };

  return {
    schema_version: SHELFPROOF_DISABLED_LIVE_FETCH_PROBE_SCHEMA_VERSION,
    mode: "disabled_live_fetch_probe_plan",
    probe_enabled: ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE,
    fetch_attempted: false,
    network_called: false,
    ai_called: false,
    cache_read_enabled: false,
    cache_write_enabled: false,
    public_output_enabled: false,
    source_plan: sourcePlan,
    eligibility,
    safety_gates: [
      {
        gate_key: "probe_flag_hard_false",
        required: true,
        passed: ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE === false,
      },
      {
        gate_key: "fetch_attempted_must_remain_false",
        required: true,
        passed: true,
      },
      {
        gate_key: "network_called_must_remain_false",
        required: true,
        passed: true,
      },
      {
        gate_key: "public_output_must_remain_disabled",
        required: true,
        passed: true,
      },
      {
        gate_key: "cache_read_write_must_remain_disabled",
        required: true,
        passed: true,
      },
    ],
    diagnostics: {
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cache_read: true,
      no_cache_write: true,
      no_public_cards_returned: true,
      contract_only_plan: true,
      eligible_for_future_probe: eligibility.eligible_for_future_probe,
      block_reason_count: Array.isArray(eligibility.block_reasons) ? eligibility.block_reasons.length : 0,
      warning_count: Array.isArray(eligibility.warnings) ? eligibility.warnings.length : 0,
    },
  };
}

function classifyShelfProofSourceReadabilityForContract(sourcePreview, context) {
  const preview = (sourcePreview && typeof sourcePreview === "object") ? sourcePreview : {};
  const inputContext = (context && typeof context === "object") ? context : {};

  const sourceUrl = normalizePlannerLabel(preview.source_url || preview.final_url || "") || null;
  const sourceDomain = normalizePlannerLabel(preview.source_domain || "").toLowerCase() || null;
  const sourceName = normalizePlannerLabel(preview.source_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(preview.source_type || "").toLowerCase();
  const finalUrl = normalizePlannerLabel(preview.final_url || preview.source_url || "") || null;

  const itemIntentKey = normalizePlannerLabel(
    preview.item_intent_key
      || inputContext.item_intent_key
      || "",
  ).toLowerCase().replace(/\s+/g, "_");

  const locationName = normalizePlannerLabel(preview.locationName || preview.location_name || inputContext.locationName || inputContext.location_name || "");
  const city = normalizePlannerLabel(preview.city || inputContext.city || "");
  const state = normalizePlannerLabel(preview.state || inputContext.state || "");
  const radiusMiles = Number.isFinite(Number(preview.radiusMiles ?? preview.radius_miles ?? inputContext.radiusMiles ?? inputContext.radius_miles))
    ? Number(preview.radiusMiles ?? preview.radius_miles ?? inputContext.radiusMiles ?? inputContext.radius_miles)
    : null;

  const httpStatus = Number.isFinite(Number(preview.http_status)) ? Number(preview.http_status) : null;
  const contentType = normalizePlannerLabel(preview.content_type || "").toLowerCase();
  const contentLength = Number.isFinite(Number(preview.content_length)) ? Number(preview.content_length) : null;
  const redirected = preview.redirected === true;
  const redirectCount = Number.isFinite(Number(preview.redirect_count)) ? Number(preview.redirect_count) : 0;

  const rawHtmlPreview = String(preview.raw_html_preview || "");
  const previewText = String(preview.preview_text || "");
  const htmlText = rawHtmlPreview
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  const combinedText = normalizePlannerLabel(`${previewText} ${htmlText}`).toLowerCase();
  const combinedHtmlLower = rawHtmlPreview.toLowerCase();

  const intentEntry = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(itemIntentKey) || null;
  const itemTerms = Array.from(new Set(
    [
      ...(Array.isArray(intentEntry?.aliases) ? intentEntry.aliases : []),
      itemIntentKey ? itemIntentKey.replace(/_/g, " ") : "",
      "eggs",
      "ground beef",
      "milk",
    ]
      .map((term) => normalizePlannerLabel(term).toLowerCase())
      .filter(Boolean),
  ));

  const weeklyTerms = [
    "weekly ad",
    "weekly savings",
    "weekly flyer",
    "weekly specials",
    "sale",
    "save",
    "valid",
    "expires",
    "circular",
    "flyer",
  ];

  const locationTerms = Array.from(new Set(
    [locationName, city, state]
      .map((term) => normalizePlannerLabel(term).toLowerCase())
      .filter(Boolean),
  ));

  const matchedItemTerms = itemTerms.filter((term) => combinedText.includes(term));
  const matchedWeeklyTerms = weeklyTerms.filter((term) => combinedText.includes(term));
  const matchedLocationTerms = locationTerms.filter((term) => combinedText.includes(term));

  const hasItemTerms = matchedItemTerms.length > 0;
  const hasWeeklyAdTerms = matchedWeeklyTerms.length > 0;
  const hasLocationTerms = matchedLocationTerms.length > 0;

  const scriptTagCount = (rawHtmlPreview.match(/<script\b/gi) || []).length;
  const iframeTagCount = (rawHtmlPreview.match(/<iframe\b/gi) || []).length;
  const textLength = combinedText.length;
  const htmlLength = rawHtmlPreview.length;

  const shortText = textLength > 0 && textLength < 160;
  const tinyContent = Number.isFinite(contentLength) && contentLength > 0 && contentLength <= 350;
  const likelyJsShellSignals = [
    /enable\s+javascript/i.test(combinedText),
    /id\s*=\s*["'](?:root|app|__next)["']/i.test(rawHtmlPreview),
    /__next_data__|__nuxt__|data-reactroot|hydrate|hydration|bootstrap/i.test(combinedHtmlLower),
    scriptTagCount >= 2 && textLength < 260,
    shortText && scriptTagCount >= 1,
  ];

  const likelyStoreSelectorSignals = [
    /choose\s+your\s+store|select\s+a\s+store|set\s+your\s+store/i.test(combinedText),
    /pickup\s+location|delivery\s+address|enter\s+zip|zip\s*code/i.test(combinedText),
    /store\s+selector|weekly\s+ad\s+depends\s+on\s+store/i.test(combinedText),
  ];

  const likelyLoginSignals = [
    /sign\s*in|log\s*in|account\s+required|access\s+denied|forbidden/i.test(combinedText),
    /profile|checkout|receipt|inbox|private/i.test(combinedText),
  ];

  const likelyPdfOrImageSignals = [
    /application\/pdf|image\//i.test(contentType),
    /\bpdf\b|image-only\s+flyer|circular\s+image|weekly\s+ad\s+image|flyer\s+viewer/i.test(combinedText),
  ];

  const likelyIframeSignals = [
    iframeTagCount > 0,
    /\biframe\b|embedded\s+ad|ad\s+viewer/i.test(combinedText),
  ];

  const likelyApiBackedSignals = [
    /__next_data__|graphql|\/api\/|rest\b|apollo|endpoint/i.test(combinedHtmlLower),
    /application\/json/i.test(contentType),
    /api\s+route|json\s+bootstrap|fetch\(/i.test(combinedHtmlLower),
  ];

  const likelyRedirectOrInterstitialSignals = [
    redirected,
    redirectCount > 0,
    /redirecting|interstitial|please\s+wait|continue\s+to\s+site/i.test(combinedText),
  ];

  const likelyPrivateOrBlocked = (Number.isFinite(httpStatus) && Number(httpStatus) >= 400)
    || likelyLoginSignals.some(Boolean)
    || /not\s+found|404|private/i.test(combinedText);

  const likelyLoginOrAccountRequired = likelyLoginSignals.some(Boolean);
  const likelyStoreSelectorRequired = likelyStoreSelectorSignals.some(Boolean);
  const likelyJsShell = likelyJsShellSignals.some(Boolean);
  const likelyPdfOrImageAd = likelyPdfOrImageSignals.some(Boolean);
  const likelyIframeEmbeddedAd = likelyIframeSignals.some(Boolean);
  const likelyApiBacked = likelyApiBackedSignals.some(Boolean);
  const likelyRedirectOrInterstitial = likelyRedirectOrInterstitialSignals.some(Boolean);

  const likelyStaticHtml = !likelyPrivateOrBlocked
    && !likelyLoginOrAccountRequired
    && !likelyStoreSelectorRequired
    && !likelyPdfOrImageAd
    && !likelyIframeEmbeddedAd
    && textLength >= 80
    && hasItemTerms
    && hasWeeklyAdTerms;

  const blockerReasons = [];
  const warnings = [];

  if (likelyPrivateOrBlocked) blockerReasons.push("blocked_or_private_surface_detected");
  if (likelyLoginOrAccountRequired) blockerReasons.push("login_or_account_required");
  if (likelyStoreSelectorRequired) blockerReasons.push("store_selector_required");
  if (likelyRedirectOrInterstitial) blockerReasons.push("redirect_or_interstitial_surface");
  if (likelyPdfOrImageAd) blockerReasons.push("pdf_or_image_flyer_surface");
  if (likelyIframeEmbeddedAd) blockerReasons.push("iframe_embedded_surface");
  if (likelyJsShell) blockerReasons.push("js_shell_surface");
  if (!hasItemTerms) warnings.push("item_terms_not_found");
  if (!hasWeeklyAdTerms) warnings.push("weekly_ad_terms_not_found");
  if (!hasLocationTerms) warnings.push("location_terms_not_found");
  if (tinyContent) warnings.push("content_length_tiny_shell_like");
  if (shortText) warnings.push("preview_text_short");
  if (!Number.isFinite(httpStatus)) warnings.push("http_status_missing");

  let readabilityClass = "unknown_unusable";
  if (likelyPrivateOrBlocked) {
    readabilityClass = "blocked_or_private";
  } else if (likelyLoginOrAccountRequired) {
    readabilityClass = "login_or_account_required";
  } else if (likelyStoreSelectorRequired) {
    readabilityClass = "store_selector_required";
  } else if (likelyRedirectOrInterstitial) {
    readabilityClass = "redirect_or_interstitial";
  } else if (likelyPdfOrImageAd) {
    readabilityClass = "pdf_or_image_ad";
  } else if (likelyIframeEmbeddedAd) {
    readabilityClass = "iframe_embedded_ad";
  } else if (likelyStaticHtml) {
    readabilityClass = "static_readable_html";
  } else if (likelyApiBacked) {
    readabilityClass = "api_backed_candidate";
  } else if (likelyJsShell) {
    readabilityClass = tinyContent || shortText ? "thin_html_shell" : "js_app_shell";
  }

  const readabilityScoreRaw = (() => {
    if (readabilityClass === "static_readable_html") return 0.9;
    if (readabilityClass === "api_backed_candidate") return 0.35;
    if (readabilityClass === "iframe_embedded_ad") return 0.25;
    if (readabilityClass === "pdf_or_image_ad") return 0.2;
    if (readabilityClass === "store_selector_required") return 0.15;
    if (readabilityClass === "thin_html_shell" || readabilityClass === "js_app_shell") return 0.1;
    return 0.05;
  })();

  const recommendedNextAction = (() => {
    if (readabilityClass === "static_readable_html") return "attempt_parser_fixture";
    if (readabilityClass === "store_selector_required") return "needs_store_selector_strategy";
    if (readabilityClass === "login_or_account_required") return "needs_login_or_account_exclusion";
    if (readabilityClass === "pdf_or_image_ad") return "needs_pdf_or_ocr_strategy";
    if (readabilityClass === "iframe_embedded_ad") return "needs_iframe_source_resolution";
    if (readabilityClass === "api_backed_candidate") return "needs_api_endpoint_research";
    if (readabilityClass === "thin_html_shell" || readabilityClass === "js_app_shell") {
      return likelyStoreSelectorRequired ? "needs_store_selector_strategy" : "needs_js_render_strategy";
    }
    if (readabilityClass === "blocked_or_private" || readabilityClass === "redirect_or_interstitial") {
      return "do_not_probe_again_simple_get";
    }
    return "manual_source_url_confirmation_required";
  })();

  const safeForParserAttempt = readabilityClass === "static_readable_html";
  const safeForSimpleGetProbeAgain = readabilityClass === "static_readable_html";

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    readability_class: readabilityClass,
    readability_score: Number(Math.max(0, Math.min(1, readabilityScoreRaw)).toFixed(3)),
    likely_static_html: likelyStaticHtml,
    likely_js_shell: likelyJsShell,
    likely_store_selector_required: likelyStoreSelectorRequired,
    likely_login_or_account_required: likelyLoginOrAccountRequired,
    likely_private_or_blocked: likelyPrivateOrBlocked,
    likely_iframe_or_embedded_ad: likelyIframeEmbeddedAd,
    likely_pdf_or_image_ad: likelyPdfOrImageAd,
    likely_api_backed: likelyApiBacked,
    likely_redirect_or_interstitial: likelyRedirectOrInterstitial,
    has_item_terms: hasItemTerms,
    matched_item_terms: matchedItemTerms,
    has_weekly_ad_terms: hasWeeklyAdTerms,
    matched_weekly_terms: matchedWeeklyTerms,
    has_location_terms: hasLocationTerms,
    matched_location_terms: matchedLocationTerms,
    blocker_reasons: Array.from(new Set(blockerReasons)),
    warnings: Array.from(new Set(warnings)),
    recommended_next_action: recommendedNextAction,
    safe_for_simple_get_probe_again: safeForSimpleGetProbeAgain,
    safe_for_parser_attempt: safeForParserAttempt,
    safe_for_public_output: false,
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      item_intent_key: itemIntentKey || null,
      final_url: finalUrl,
      redirected,
      redirect_count: redirectCount,
      http_status: Number.isFinite(httpStatus) ? httpStatus : null,
      content_type: contentType || null,
      content_length: Number.isFinite(contentLength) ? contentLength : null,
      text_length: textLength,
      html_length: htmlLength,
      script_tag_count: scriptTagCount,
      iframe_tag_count: iframeTagCount,
      radius_miles: radiusMiles,
      location_name: locationName || null,
      city: city || null,
      state: state || null,
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      diagnostics_only: true,
    },
  };
}

function classifyShelfProofSourceRegistryStrategyForContract(sourceInput, readabilityResult) {
  const input = (sourceInput && typeof sourceInput === "object") ? sourceInput : {};
  const readability = (readabilityResult && typeof readabilityResult === "object") ? readabilityResult : {};

  const sourceUrl = normalizePlannerLabel(input.source_url || readability.source_url || "") || null;
  const sourceDomain = normalizePlannerLabel(input.source_domain || readability.source_domain || "").toLowerCase() || null;
  const sourceName = normalizePlannerLabel(input.source_name || "").toLowerCase();
  const merchantName = normalizePlannerLabel(input.merchant_name || "").toLowerCase();
  const storeName = normalizePlannerLabel(input.store_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(input.source_type || "").toLowerCase();
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_");

  const locationName = normalizePlannerLabel(input.locationName || input.location_name || "");
  const city = normalizePlannerLabel(input.city || "");
  const state = normalizePlannerLabel(input.state || "");
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;

  const readabilityClass = normalizePlannerLabel(
    input.readability_class
      || readability.readability_class
      || "unknown_unusable",
  ).toLowerCase();
  const readabilityScore = Number.isFinite(Number(input.readability_score ?? readability.readability_score))
    ? Number(input.readability_score ?? readability.readability_score)
    : 0;

  const likelyStaticHtml = input.likely_static_html === true || readability.likely_static_html === true;
  const likelyJsShell = input.likely_js_shell === true || readability.likely_js_shell === true;
  const likelyStoreSelectorRequired = input.likely_store_selector_required === true || readability.likely_store_selector_required === true;
  const likelyLoginOrAccountRequired = input.likely_login_or_account_required === true || readability.likely_login_or_account_required === true;
  const likelyPrivateOrBlocked = input.likely_private_or_blocked === true || readability.likely_private_or_blocked === true;
  const likelyIframeOrEmbeddedAd = input.likely_iframe_or_embedded_ad === true || readability.likely_iframe_or_embedded_ad === true;
  const likelyPdfOrImageAd = input.likely_pdf_or_image_ad === true || readability.likely_pdf_or_image_ad === true;
  const likelyApiBacked = input.likely_api_backed === true || readability.likely_api_backed === true;
  const likelyRedirectOrInterstitial = input.likely_redirect_or_interstitial === true || readability.likely_redirect_or_interstitial === true;

  const readabilityRecommendedAction = normalizePlannerLabel(
    input.recommended_next_action
      || readability.recommended_next_action
      || "",
  ).toLowerCase();

  const resolvedSourceFamily = (() => {
    const explicitFamily = normalizePlannerLabel(input.source_family || "").toLowerCase();
    if (["kta", "market_basket", "heb", "safeway", "unknown"].includes(explicitFamily)) {
      return explicitFamily;
    }

    const sourceText = `${sourceDomain || ""} ${sourceName} ${merchantName} ${storeName}`;
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const blockReasons = [];
  const warnings = [];
  const requiredBeforeNextProbe = [];

  let registryClassification = "registry_unknown";
  let recommendedStrategy = "manual_source_url_confirmation_required";
  let parserStrategy = "parser_blocked";
  let sourceStrategy = "manual_source_url_confirmation_required";
  let sourceStatus = "needs_strategy";
  let allowedForSimpleGetProbe = false;
  let allowedForParserAttempt = false;
  let allowedForLiveProbeLater = false;

  let requiresJsStrategy = false;
  let requiresStoreSelectorStrategy = false;
  let requiresApiEndpointResearch = false;
  let requiresPdfOrOcrStrategy = false;
  let requiresIframeResolution = false;
  let requiresManualUrlConfirmation = false;
  let shouldExcludeSource = false;

  if (!sourceUrl && !sourceDomain) {
    warnings.push("source_identity_missing");
    requiresManualUrlConfirmation = true;
    requiredBeforeNextProbe.push("confirm_official_source_url_and_domain");
  }

  if (!itemIntentKey) {
    warnings.push("item_intent_key_missing");
  }
  if (!locationName && !city && !state) {
    warnings.push("location_context_missing");
    requiredBeforeNextProbe.push("confirm_location_context_before_probe");
  }
  if (!Number.isFinite(radiusMiles)) {
    warnings.push("radius_miles_missing");
  }

  if (readabilityClass === "static_readable_html" && likelyStaticHtml) {
    registryClassification = "registry_static_readable";
    recommendedStrategy = "attempt_static_parser";
    parserStrategy = "attempt_static_parser";
    sourceStrategy = "attempt_static_parser";
    sourceStatus = "parser_candidate";
    allowedForSimpleGetProbe = true;
    allowedForParserAttempt = true;
    allowedForLiveProbeLater = true;
  } else if (readabilityClass === "store_selector_required" || likelyStoreSelectorRequired) {
    registryClassification = "registry_store_selector_gated";
    recommendedStrategy = "store_selector_strategy_required";
    parserStrategy = "parser_blocked";
    sourceStrategy = "store_selector_strategy_required";
    sourceStatus = "needs_store_context";
    requiresStoreSelectorStrategy = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = true;
    requiredBeforeNextProbe.push("define_store_selection_cookie_and_location_context_contract");
  } else if (readabilityClass === "api_backed_candidate" || likelyApiBacked || readabilityRecommendedAction === "needs_api_endpoint_research") {
    registryClassification = "registry_api_backed_candidate";
    recommendedStrategy = "api_endpoint_research_required";
    parserStrategy = "parser_blocked";
    sourceStrategy = "api_endpoint_research_required";
    sourceStatus = "needs_api_discovery";
    requiresApiEndpointResearch = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = true;
    requiredBeforeNextProbe.push("define_api_endpoint_discovery_contract");
  } else if (readabilityClass === "pdf_or_image_ad" || likelyPdfOrImageAd) {
    registryClassification = "registry_pdf_or_image_surface";
    recommendedStrategy = "pdf_or_ocr_strategy_required";
    parserStrategy = "parser_blocked";
    sourceStrategy = "pdf_or_ocr_strategy_required";
    sourceStatus = "needs_pdf_or_ocr";
    requiresPdfOrOcrStrategy = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = true;
    requiredBeforeNextProbe.push("define_pdf_or_ocr_processing_contract");
  } else if (readabilityClass === "iframe_embedded_ad" || likelyIframeOrEmbeddedAd) {
    registryClassification = "registry_iframe_embedded_surface";
    recommendedStrategy = "iframe_resolution_required";
    parserStrategy = "parser_blocked";
    sourceStrategy = "iframe_resolution_required";
    sourceStatus = "needs_iframe_resolution";
    requiresIframeResolution = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = true;
    requiredBeforeNextProbe.push("resolve_embedded_iframe_source_url_before_probe");
  } else if (
    readabilityClass === "blocked_or_private"
    || readabilityClass === "login_or_account_required"
    || likelyPrivateOrBlocked
    || likelyLoginOrAccountRequired
    || readabilityRecommendedAction === "do_not_probe_again_simple_get"
  ) {
    registryClassification = "registry_blocked_or_private";
    recommendedStrategy = readabilityClass === "blocked_or_private"
      ? "do_not_probe_again_simple_get"
      : "exclude_blocked_or_private";
    parserStrategy = "parser_blocked";
    sourceStrategy = recommendedStrategy;
    sourceStatus = "excluded";
    shouldExcludeSource = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = false;
    blockReasons.push("blocked_or_private_source_surface");
    requiredBeforeNextProbe.push("exclude_source_from_simple_get_probe_queue");
  } else if (
    readabilityClass === "thin_html_shell"
    || readabilityClass === "js_app_shell"
    || likelyJsShell
    || readabilityRecommendedAction === "needs_js_render_strategy"
  ) {
    registryClassification = "registry_js_shell_surface";
    const preferStoreSelector = resolvedSourceFamily === "safeway"
      || likelyStoreSelectorRequired
      || readabilityRecommendedAction === "needs_store_selector_strategy";
    recommendedStrategy = preferStoreSelector
      ? "store_selector_strategy_required"
      : "js_render_strategy_required";
    parserStrategy = "parser_blocked";
    sourceStrategy = recommendedStrategy;
    sourceStatus = "needs_render_strategy";
    requiresJsStrategy = !preferStoreSelector;
    requiresStoreSelectorStrategy = preferStoreSelector;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = true;
    requiredBeforeNextProbe.push("define_js_render_or_store_selector_contract_before_probe");
  } else if (readabilityClass === "redirect_or_interstitial" || likelyRedirectOrInterstitial) {
    registryClassification = "registry_redirect_or_interstitial";
    recommendedStrategy = "do_not_probe_again_simple_get";
    parserStrategy = "parser_blocked";
    sourceStrategy = "do_not_probe_again_simple_get";
    sourceStatus = "excluded";
    shouldExcludeSource = true;
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = false;
    blockReasons.push("redirect_or_interstitial_source_surface");
    requiredBeforeNextProbe.push("exclude_interstitial_source_from_probe_queue");
  } else {
    registryClassification = "registry_unknown_unusable";
    recommendedStrategy = resolvedSourceFamily === "unknown"
      ? "manual_source_url_confirmation_required"
      : "exclude_unusable_unknown";
    parserStrategy = "parser_blocked";
    sourceStrategy = recommendedStrategy;
    sourceStatus = resolvedSourceFamily === "unknown" ? "needs_confirmation" : "excluded";
    requiresManualUrlConfirmation = resolvedSourceFamily === "unknown";
    shouldExcludeSource = resolvedSourceFamily !== "unknown";
    allowedForSimpleGetProbe = false;
    allowedForParserAttempt = false;
    allowedForLiveProbeLater = resolvedSourceFamily === "unknown";
    if (resolvedSourceFamily === "unknown") {
      requiredBeforeNextProbe.push("confirm_official_source_url_and_family_mapping");
    } else {
      blockReasons.push("unusable_source_after_readability_classification");
    }
  }

  if (resolvedSourceFamily === "kta" && (readabilityClass === "blocked_or_private" || readabilityClass === "redirect_or_interstitial")) {
    blockReasons.push("kta_blocked_or_private_live_probe_pattern");
  }
  if (resolvedSourceFamily === "market_basket" && readabilityClass === "blocked_or_private") {
    blockReasons.push("market_basket_blocked_or_private_live_probe_pattern");
  }
  if (resolvedSourceFamily === "heb" && (readabilityClass === "thin_html_shell" || readabilityClass === "js_app_shell")) {
    warnings.push("heb_shell_pattern_requires_render_or_store_strategy");
  }
  if (resolvedSourceFamily === "safeway" && (readabilityClass === "store_selector_required" || readabilityClass === "js_app_shell")) {
    requiresStoreSelectorStrategy = true;
    requiresJsStrategy = false;
    if (recommendedStrategy !== "store_selector_strategy_required") {
      recommendedStrategy = "store_selector_strategy_required";
      sourceStrategy = "store_selector_strategy_required";
    }
  }

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_family: resolvedSourceFamily,
    source_domain: sourceDomain,
    source_url: sourceUrl,
    registry_classification: registryClassification,
    recommended_strategy: recommendedStrategy,
    parser_strategy: parserStrategy,
    source_strategy: sourceStrategy,
    source_status: sourceStatus,
    allowed_for_simple_get_probe: allowedForSimpleGetProbe,
    allowed_for_parser_attempt: allowedForParserAttempt,
    allowed_for_live_probe_later: allowedForLiveProbeLater,
    requires_js_strategy: requiresJsStrategy,
    requires_store_selector_strategy: requiresStoreSelectorStrategy,
    requires_api_endpoint_research: requiresApiEndpointResearch,
    requires_pdf_or_ocr_strategy: requiresPdfOrOcrStrategy,
    requires_iframe_resolution: requiresIframeResolution,
    requires_manual_url_confirmation: requiresManualUrlConfirmation,
    should_exclude_source: shouldExcludeSource,
    block_reasons: Array.from(new Set(blockReasons)),
    warnings: Array.from(new Set(warnings)),
    required_before_next_probe: Array.from(new Set(requiredBeforeNextProbe)),
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      merchant_name: merchantName || null,
      store_name: storeName || null,
      item_intent_key: itemIntentKey || null,
      location_name: locationName || null,
      city: city || null,
      state: state || null,
      radius_miles: Number.isFinite(radiusMiles) ? radiusMiles : null,
      readability_class: readabilityClass || null,
      readability_score: Number.isFinite(readabilityScore) ? Number(readabilityScore) : null,
      readability_recommended_next_action: readabilityRecommendedAction || null,
      likely_static_html: likelyStaticHtml,
      likely_js_shell: likelyJsShell,
      likely_store_selector_required: likelyStoreSelectorRequired,
      likely_login_or_account_required: likelyLoginOrAccountRequired,
      likely_private_or_blocked: likelyPrivateOrBlocked,
      likely_iframe_or_embedded_ad: likelyIframeOrEmbeddedAd,
      likely_pdf_or_image_ad: likelyPdfOrImageAd,
      likely_api_backed: likelyApiBacked,
      likely_redirect_or_interstitial: likelyRedirectOrInterstitial,
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      diagnostics_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_ai: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function buildShelfProofJsStoreSelectorStrategyForContract(sourceInput, registryResult, readabilityResult) {
  const input = (sourceInput && typeof sourceInput === "object") ? sourceInput : {};
  const registry = (registryResult && typeof registryResult === "object") ? registryResult : {};
  const readability = (readabilityResult && typeof readabilityResult === "object") ? readabilityResult : {};

  const sourceUrl = normalizePlannerLabel(input.source_url || registry.source_url || readability.source_url || "") || null;
  const sourceDomain = normalizePlannerLabel(input.source_domain || registry.source_domain || readability.source_domain || "").toLowerCase() || null;
  const sourceName = normalizePlannerLabel(input.source_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(input.source_type || "").toLowerCase();
  const merchantName = normalizePlannerLabel(input.merchant_name || "").toLowerCase();
  const storeName = normalizePlannerLabel(input.store_name || "").toLowerCase();
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_");
  const locationName = normalizePlannerLabel(input.locationName || input.location_name || "");
  const city = normalizePlannerLabel(input.city || "");
  const state = normalizePlannerLabel(input.state || "");
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;

  const readabilityClass = normalizePlannerLabel(
    input.readability_class
      || readability.readability_class
      || registry.readability_class
      || "unknown_unusable",
  ).toLowerCase();

  const registryClassification = normalizePlannerLabel(
    input.registry_classification
      || registry.registry_classification
      || "registry_unknown",
  ).toLowerCase();

  const recommendedStrategy = normalizePlannerLabel(
    input.recommended_strategy
      || registry.recommended_strategy
      || readability.recommended_strategy
      || "",
  ).toLowerCase();

  const likelyJsShell = input.likely_js_shell === true || readability.likely_js_shell === true;
  const likelyStoreSelectorRequired = input.likely_store_selector_required === true || readability.likely_store_selector_required === true;
  const likelyApiBacked = input.likely_api_backed === true || readability.likely_api_backed === true;
  const likelyLoginOrAccountRequired = input.likely_login_or_account_required === true || readability.likely_login_or_account_required === true;
  const likelyPrivateOrBlocked = input.likely_private_or_blocked === true || readability.likely_private_or_blocked === true;
  const likelyIframeOrEmbeddedAd = input.likely_iframe_or_embedded_ad === true || readability.likely_iframe_or_embedded_ad === true;
  const likelyPdfOrImageAd = input.likely_pdf_or_image_ad === true || readability.likely_pdf_or_image_ad === true;

  const inputBlockReasons = [
    ...(Array.isArray(input.block_reasons) ? input.block_reasons : []),
    ...(Array.isArray(registry.block_reasons) ? registry.block_reasons : []),
    ...(Array.isArray(readability.blocker_reasons) ? readability.blocker_reasons : []),
  ]
    .map((value) => normalizePlannerLabel(value).toLowerCase())
    .filter(Boolean);

  const inputWarnings = [
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...(Array.isArray(registry.warnings) ? registry.warnings : []),
    ...(Array.isArray(readability.warnings) ? readability.warnings : []),
  ]
    .map((value) => normalizePlannerLabel(value).toLowerCase())
    .filter(Boolean);

  const priorRequirements = [
    ...(Array.isArray(input.required_before_next_probe) ? input.required_before_next_probe : []),
    ...(Array.isArray(registry.required_before_next_probe) ? registry.required_before_next_probe : []),
  ]
    .map((value) => normalizePlannerLabel(value).toLowerCase())
    .filter(Boolean);

  const resolvedSourceFamily = (() => {
    const explicitFamily = normalizePlannerLabel(input.source_family || registry.source_family || "").toLowerCase();
    if (["kta", "market_basket", "heb", "safeway", "unknown"].includes(explicitFamily)) {
      return explicitFamily;
    }
    const sourceText = `${sourceDomain || ""} ${sourceName} ${merchantName} ${storeName}`;
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const hasStoreContext = Boolean(storeName || locationName || city || state);
  const hasLocationContext = Boolean(locationName || (city && state));
  const hasIdentityContext = Boolean(sourceUrl || sourceDomain);

  const requiredStoreContext = [];
  const requiredLocationContext = [];
  const requiredCookieOrSessionContext = [];
  const requiredUserConsentOrManualReview = [];
  const missingPrerequisites = [];
  const blockReasons = Array.from(new Set(inputBlockReasons));
  const warnings = Array.from(new Set(inputWarnings));

  let strategyMode = "unknown_strategy_not_ready";
  let strategyStatus = "planning_required";
  let recommendedNextAction = "manual_source_confirmation_required";

  let jsStrategyRequired = false;
  let storeSelectorStrategyRequired = false;
  let apiEndpointResearchRequired = false;
  let manualSourceConfirmationRequired = false;
  let sourceShouldBeExcluded = false;

  let allowedForFutureJsRenderProbe = false;
  let allowedForFutureStoreSelectorProbe = false;
  let allowedForFutureApiDiscovery = false;
  let allowedForSimpleGetRetry = false;
  let allowedForStaticParser = false;

  const markManualRequired = () => {
    manualSourceConfirmationRequired = true;
    requiredUserConsentOrManualReview.push("confirm_official_source_url_and_source_family");
    if (!hasIdentityContext) {
      missingPrerequisites.push("official_source_url_or_domain_missing");
    }
  };

  if (
    readabilityClass === "blocked_or_private"
    || readabilityClass === "login_or_account_required"
    || likelyPrivateOrBlocked
    || likelyLoginOrAccountRequired
    || recommendedStrategy === "exclude_blocked_or_private"
    || recommendedStrategy === "do_not_probe_again_simple_get"
  ) {
    strategyMode = "exclude_private_or_blocked_source";
    strategyStatus = "blocked";
    recommendedNextAction = "exclude_source_from_future_probe_plans";
    sourceShouldBeExcluded = true;
    manualSourceConfirmationRequired = false;
    blockReasons.push("private_or_blocked_source_not_eligible_for_strategy_design");
    requiredUserConsentOrManualReview.push("manual_policy_review_before_any_reconsideration");
  } else if (readabilityClass === "static_readable_html" || recommendedStrategy === "attempt_static_parser") {
    strategyMode = "static_parser_already_preferred";
    strategyStatus = "ready_for_static_parser_contract";
    recommendedNextAction = "keep_static_parser_path";
    allowedForStaticParser = true;
    allowedForSimpleGetRetry = true;
  } else if (readabilityClass === "api_backed_candidate" || likelyApiBacked || recommendedStrategy === "api_endpoint_research_required") {
    strategyMode = "api_endpoint_research_required";
    strategyStatus = "prerequisites_pending";
    recommendedNextAction = "design_api_endpoint_research_contract_only";
    apiEndpointResearchRequired = true;
    allowedForFutureApiDiscovery = true;
    requiredCookieOrSessionContext.push("define_api_auth_cookie_or_session_policy");
    requiredUserConsentOrManualReview.push("manual_review_required_before_api_discovery");
    if (!hasIdentityContext) {
      missingPrerequisites.push("official_source_url_or_domain_missing");
    }
    if (!hasLocationContext) {
      requiredLocationContext.push("city_and_state_or_location_name_required");
      missingPrerequisites.push("location_context_missing");
    }
  } else if (
    readabilityClass === "store_selector_required"
    || recommendedStrategy === "store_selector_strategy_required"
    || likelyStoreSelectorRequired
  ) {
    strategyMode = "store_selector_strategy_design_required";
    strategyStatus = "prerequisites_pending";
    recommendedNextAction = "design_store_selector_context_contract_only";
    storeSelectorStrategyRequired = true;
    requiredStoreContext.push("store_identifier_or_store_slug_required");
    requiredStoreContext.push("store_selection_flow_contract_required");
    requiredLocationContext.push("location_context_required_for_store_selection");
    requiredCookieOrSessionContext.push("define_store_cookie_or_session_contract");
    requiredUserConsentOrManualReview.push("manual_review_required_before_store_selector_probe");
    if (!hasStoreContext) {
      missingPrerequisites.push("store_context_missing");
    }
    if (!hasLocationContext) {
      missingPrerequisites.push("location_context_missing");
    }
    if (!hasIdentityContext) {
      missingPrerequisites.push("official_source_url_or_domain_missing");
    }
  } else if (
    readabilityClass === "thin_html_shell"
    || readabilityClass === "js_app_shell"
    || likelyJsShell
    || recommendedStrategy === "js_render_strategy_required"
  ) {
    const needsStoreSelector = resolvedSourceFamily === "safeway" || likelyStoreSelectorRequired;
    strategyMode = needsStoreSelector
      ? "js_and_store_selector_strategy_required"
      : "js_render_strategy_design_required";
    strategyStatus = "prerequisites_pending";
    recommendedNextAction = needsStoreSelector
      ? "design_js_and_store_selector_contract_only"
      : "design_js_render_contract_only";
    jsStrategyRequired = true;
    requiredCookieOrSessionContext.push("define_render_session_cookie_contract");
    requiredUserConsentOrManualReview.push("manual_review_required_before_js_render_probe");
    if (needsStoreSelector) {
      storeSelectorStrategyRequired = true;
      requiredStoreContext.push("store_identifier_or_store_slug_required");
      requiredLocationContext.push("location_context_required_for_store_selection");
      requiredCookieOrSessionContext.push("define_store_selection_cookie_or_session_contract");
    }
    if (!hasIdentityContext) {
      missingPrerequisites.push("official_source_url_or_domain_missing");
    }
    if (!hasLocationContext && (needsStoreSelector || resolvedSourceFamily === "heb")) {
      missingPrerequisites.push("location_context_missing");
    }
  } else if (readabilityClass === "unknown_unusable") {
    if (likelyStoreSelectorRequired || likelyJsShell) {
      strategyMode = "manual_source_confirmation_required";
      strategyStatus = "awaiting_confirmation";
      recommendedNextAction = "confirm_source_then_design_js_store_selector_contract";
      markManualRequired();
      if (likelyJsShell) jsStrategyRequired = true;
      if (likelyStoreSelectorRequired) storeSelectorStrategyRequired = true;
      requiredUserConsentOrManualReview.push("unknown_source_requires_manual_confirmation_first");
    } else {
      strategyMode = "unknown_strategy_not_ready";
      strategyStatus = "not_ready";
      recommendedNextAction = "manual_source_confirmation_required";
      markManualRequired();
    }
  } else if (likelyIframeOrEmbeddedAd || likelyPdfOrImageAd) {
    strategyMode = "manual_source_confirmation_required";
    strategyStatus = "awaiting_confirmation";
    recommendedNextAction = "manual_review_for_non_js_non_store_selector_surface";
    markManualRequired();
    warnings.push("surface_is_iframe_or_pdf_image_not_js_store_selector");
  } else {
    strategyMode = "manual_source_confirmation_required";
    strategyStatus = "awaiting_confirmation";
    recommendedNextAction = "manual_source_confirmation_required";
    markManualRequired();
  }

  if (resolvedSourceFamily === "heb" && (strategyMode === "js_render_strategy_design_required" || strategyMode === "js_and_store_selector_strategy_required")) {
    warnings.push("heb_shell_pattern_requires_js_or_store_context_design");
  }
  if (resolvedSourceFamily === "safeway" && (strategyMode === "store_selector_strategy_design_required" || strategyMode === "js_and_store_selector_strategy_required")) {
    warnings.push("safeway_store_selector_pattern_requires_store_context_design");
  }
  if (resolvedSourceFamily === "kta" && strategyMode === "exclude_private_or_blocked_source") {
    blockReasons.push("kta_blocked_private_pattern_excluded");
  }
  if (resolvedSourceFamily === "market_basket" && strategyMode === "exclude_private_or_blocked_source") {
    blockReasons.push("market_basket_blocked_private_pattern_excluded");
  }

  const mergedMissingPrerequisites = Array.from(new Set([
    ...missingPrerequisites,
    ...priorRequirements.filter((item) => /missing|required|confirm|define|context/.test(item)),
  ]));

  const prerequisitesMet = mergedMissingPrerequisites.length === 0 && sourceShouldBeExcluded === false;

  if (jsStrategyRequired && prerequisitesMet && !sourceShouldBeExcluded) {
    allowedForFutureJsRenderProbe = true;
  }
  if (storeSelectorStrategyRequired && prerequisitesMet && !sourceShouldBeExcluded) {
    allowedForFutureStoreSelectorProbe = true;
  }
  if (apiEndpointResearchRequired && prerequisitesMet && !sourceShouldBeExcluded) {
    allowedForFutureApiDiscovery = true;
  }

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_family: resolvedSourceFamily,
    source_domain: sourceDomain,
    source_url: sourceUrl,
    strategy_mode: strategyMode,
    strategy_status: strategyStatus,
    recommended_next_action: recommendedNextAction,
    js_strategy_required: jsStrategyRequired,
    store_selector_strategy_required: storeSelectorStrategyRequired,
    api_endpoint_research_required: apiEndpointResearchRequired,
    manual_source_confirmation_required: manualSourceConfirmationRequired,
    source_should_be_excluded: sourceShouldBeExcluded,
    prerequisites_met: prerequisitesMet,
    missing_prerequisites: mergedMissingPrerequisites,
    allowed_for_future_js_render_probe: allowedForFutureJsRenderProbe,
    allowed_for_future_store_selector_probe: allowedForFutureStoreSelectorProbe,
    allowed_for_future_api_discovery: allowedForFutureApiDiscovery,
    allowed_for_simple_get_retry: allowedForSimpleGetRetry,
    allowed_for_static_parser: allowedForStaticParser,
    required_store_context: Array.from(new Set(requiredStoreContext)),
    required_location_context: Array.from(new Set(requiredLocationContext)),
    required_cookie_or_session_context: Array.from(new Set(requiredCookieOrSessionContext)),
    required_user_consent_or_manual_review: Array.from(new Set(requiredUserConsentOrManualReview)),
    block_reasons: Array.from(new Set(blockReasons)),
    warnings: Array.from(new Set(warnings)),
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      merchant_name: merchantName || null,
      store_name: storeName || null,
      item_intent_key: itemIntentKey || null,
      location_name: locationName || null,
      city: city || null,
      state: state || null,
      radius_miles: Number.isFinite(radiusMiles) ? radiusMiles : null,
      readability_class: readabilityClass || null,
      registry_classification: registryClassification || null,
      recommended_strategy: recommendedStrategy || null,
      likely_js_shell: likelyJsShell,
      likely_store_selector_required: likelyStoreSelectorRequired,
      likely_api_backed: likelyApiBacked,
      likely_login_or_account_required: likelyLoginOrAccountRequired,
      likely_private_or_blocked: likelyPrivateOrBlocked,
      likely_iframe_or_embedded_ad: likelyIframeOrEmbeddedAd,
      likely_pdf_or_image_ad: likelyPdfOrImageAd,
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_render_js: false,
    would_call_ai: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function buildShelfProofStoreSelectorPrerequisiteModelForContract(sourceInput, strategyResult, readabilityResult) {
  const input = (sourceInput && typeof sourceInput === "object") ? sourceInput : {};
  const strategy = (strategyResult && typeof strategyResult === "object") ? strategyResult : {};
  const readability = (readabilityResult && typeof readabilityResult === "object") ? readabilityResult : {};

  const sourceUrl = normalizePlannerLabel(input.source_url || strategy.source_url || readability.source_url || "") || null;
  const sourceDomain = normalizePlannerLabel(input.source_domain || strategy.source_domain || readability.source_domain || "").toLowerCase() || null;
  const sourceName = normalizePlannerLabel(input.source_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(input.source_type || "").toLowerCase();
  const merchantName = normalizePlannerLabel(input.merchant_name || "").toLowerCase();
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_");

  const storeId = normalizePlannerLabel(input.store_id || "") || null;
  const storeName = normalizePlannerLabel(input.store_name || "") || null;
  const storeAddress = normalizePlannerLabel(input.store_address || "") || null;

  const city = normalizePlannerLabel(input.city || "") || null;
  const state = normalizePlannerLabel(input.state || "") || null;
  const latitude = Number.isFinite(Number(input.latitude)) ? Number(input.latitude) : null;
  const longitude = Number.isFinite(Number(input.longitude)) ? Number(input.longitude) : null;
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;

  const readabilityClass = normalizePlannerLabel(
    input.readability_class
      || readability.readability_class
      || strategy.readability_class
      || "unknown_unusable",
  ).toLowerCase();

  const registryClassification = normalizePlannerLabel(
    input.registry_classification
      || strategy.registry_classification
      || "registry_unknown",
  ).toLowerCase();

  const strategyMode = normalizePlannerLabel(
    input.strategy_mode
      || strategy.strategy_mode
      || "unknown_strategy_not_ready",
  ).toLowerCase();

  const recommendedNextAction = normalizePlannerLabel(
    input.recommended_next_action
      || strategy.recommended_next_action
      || readability.recommended_next_action
      || "manual_source_confirmation_required",
  ).toLowerCase();

  const likelyStoreSelectorRequired = input.likely_store_selector_required === true || readability.likely_store_selector_required === true;
  const likelyJsShell = input.likely_js_shell === true || readability.likely_js_shell === true;
  const likelyApiBacked = input.likely_api_backed === true || readability.likely_api_backed === true;

  const requiresStoreSelectorStrategy = input.requires_store_selector_strategy === true || strategy.store_selector_strategy_required === true;
  const requiresJsStrategy = input.requires_js_strategy === true || strategy.js_strategy_required === true;
  const requiresApiEndpointResearch = input.requires_api_endpoint_research === true || strategy.api_endpoint_research_required === true;

  const inputBlockReasons = [
    ...(Array.isArray(input.block_reasons) ? input.block_reasons : []),
    ...(Array.isArray(strategy.block_reasons) ? strategy.block_reasons : []),
    ...(Array.isArray(readability.blocker_reasons) ? readability.blocker_reasons : []),
  ]
    .map((value) => normalizePlannerLabel(value).toLowerCase())
    .filter(Boolean);

  const inputWarnings = [
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...(Array.isArray(strategy.warnings) ? strategy.warnings : []),
    ...(Array.isArray(readability.warnings) ? readability.warnings : []),
  ]
    .map((value) => normalizePlannerLabel(value).toLowerCase())
    .filter(Boolean);

  const resolvedSourceFamily = (() => {
    const explicitFamily = normalizePlannerLabel(input.source_family || strategy.source_family || "").toLowerCase();
    if (["kta", "market_basket", "heb", "safeway", "unknown"].includes(explicitFamily)) {
      return explicitFamily;
    }
    const sourceText = `${sourceDomain || ""} ${sourceName || ""} ${merchantName || ""} ${storeName || ""}`;
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const missingPrerequisites = [];
  const satisfiedPrerequisites = [];
  const requiredStoreContext = [];
  const requiredLocationContext = [];
  const requiredSessionContext = [];
  const requiredManualConfirmation = [];
  const requiredBeforeFutureProbe = [];
  const blockReasons = Array.from(new Set(inputBlockReasons));
  const warnings = Array.from(new Set(inputWarnings));

  let prerequisiteModelType = "unknown_prerequisite_state";
  let prerequisiteStatus = "planning_required";

  let allowedForFutureStoreSelectorProbe = false;
  let allowedForFutureJsRenderProbe = false;
  let allowedForFutureApiDiscovery = false;
  let allowedForSimpleGetRetry = false;
  let allowedForStaticParser = false;
  let sourceShouldBeExcluded = false;

  const hasStoreContext = Boolean(storeId && storeName && storeAddress);
  const hasLocationContext = Boolean(city && state && Number.isFinite(latitude) && Number.isFinite(longitude));
  const hasRadiusContext = Number.isFinite(radiusMiles) && Number(radiusMiles) > 0;
  const hasIdentityContext = Boolean(sourceUrl || sourceDomain);
  const hasStoreSelectionConfirmation = input.selected_store_confirmed === true;
  const hasSessionStrategyDeclared = input.cookie_session_strategy_declared === true || input.session_strategy_declared === true;

  const addStoreRequirement = (key, satisfied) => {
    requiredStoreContext.push(key);
    if (satisfied) {
      satisfiedPrerequisites.push(key);
    } else {
      missingPrerequisites.push(key);
    }
  };

  const addLocationRequirement = (key, satisfied) => {
    requiredLocationContext.push(key);
    if (satisfied) {
      satisfiedPrerequisites.push(key);
    } else {
      missingPrerequisites.push(key);
    }
  };

  const addSessionRequirement = (key, satisfied) => {
    requiredSessionContext.push(key);
    if (satisfied) {
      satisfiedPrerequisites.push(key);
    } else {
      missingPrerequisites.push(key);
    }
  };

  const addManualRequirement = (key, satisfied) => {
    requiredManualConfirmation.push(key);
    if (satisfied) {
      satisfiedPrerequisites.push(key);
    } else {
      missingPrerequisites.push(key);
    }
  };

  if (
    readabilityClass === "blocked_or_private"
    || readabilityClass === "login_or_account_required"
    || strategyMode === "exclude_private_or_blocked_source"
  ) {
    prerequisiteModelType = "excluded_blocked_private_source";
    prerequisiteStatus = "excluded";
    sourceShouldBeExcluded = true;
    blockReasons.push("source_blocked_or_private_excluded_from_probe_paths");
    requiredBeforeFutureProbe.push("keep_source_excluded_from_store_selector_and_js_probe_queues");
  } else if (readabilityClass === "static_readable_html" || strategyMode === "static_parser_already_preferred") {
    prerequisiteModelType = "static_parser_no_store_selector_required";
    prerequisiteStatus = "complete_but_store_selector_not_required";
    allowedForSimpleGetRetry = true;
    allowedForStaticParser = true;
    satisfiedPrerequisites.push("static_readable_source_confirmed");
  } else if (
    readabilityClass === "api_backed_candidate"
    || strategyMode === "api_endpoint_research_required"
    || likelyApiBacked
    || requiresApiEndpointResearch
  ) {
    prerequisiteModelType = "api_discovery_prerequisites_required";
    prerequisiteStatus = "prerequisites_pending";
    addSessionRequirement("session_strategy_declared_for_api_discovery", hasSessionStrategyDeclared);
    addLocationRequirement("city_and_state_present", Boolean(city && state));
    addLocationRequirement("latitude_longitude_present", Boolean(Number.isFinite(latitude) && Number.isFinite(longitude)));
    addLocationRequirement("radius_miles_present", hasRadiusContext);
    if (!hasIdentityContext) {
      addManualRequirement("manual_source_confirmation_required", false);
    }
    requiredBeforeFutureProbe.push("define_api_contract_without_live_calls");
  } else if (
    readabilityClass === "store_selector_required"
    || strategyMode === "store_selector_strategy_design_required"
    || strategyMode === "js_and_store_selector_strategy_required"
    || likelyStoreSelectorRequired
    || requiresStoreSelectorStrategy
  ) {
    prerequisiteModelType = "store_selector_prerequisites_required";
    prerequisiteStatus = "prerequisites_pending";
    addStoreRequirement("store_id_present", Boolean(storeId));
    addStoreRequirement("store_name_present", Boolean(storeName));
    addStoreRequirement("store_address_present", Boolean(storeAddress));
    addLocationRequirement("city_and_state_present", Boolean(city && state));
    addLocationRequirement("latitude_longitude_present", Boolean(Number.isFinite(latitude) && Number.isFinite(longitude)));
    addLocationRequirement("radius_miles_present", hasRadiusContext);
    addSessionRequirement("session_strategy_declared", hasSessionStrategyDeclared);
    addSessionRequirement("selected_store_confirmed", hasStoreSelectionConfirmation);
    if (!hasIdentityContext) {
      addManualRequirement("manual_source_confirmation_required", false);
    }
    requiredBeforeFutureProbe.push("design_store_selector_probe_contract_without_execution");
  } else if (
    readabilityClass === "thin_html_shell"
    || readabilityClass === "js_app_shell"
    || strategyMode === "js_render_strategy_design_required"
    || likelyJsShell
    || requiresJsStrategy
  ) {
    prerequisiteModelType = "js_shell_prerequisites_required";
    prerequisiteStatus = "prerequisites_pending";
    addStoreRequirement("store_id_present", Boolean(storeId));
    addLocationRequirement("city_and_state_present", Boolean(city && state));
    addLocationRequirement("radius_miles_present", hasRadiusContext);
    addSessionRequirement("session_strategy_declared", hasSessionStrategyDeclared);
    if (resolvedSourceFamily === "heb") {
      addSessionRequirement("selected_store_confirmed", hasStoreSelectionConfirmation);
    }
    if (!hasIdentityContext) {
      addManualRequirement("manual_source_confirmation_required", false);
    }
    requiredBeforeFutureProbe.push("design_js_shell_probe_contract_without_execution");
  } else if (readabilityClass === "unknown_unusable" || strategyMode === "manual_source_confirmation_required" || strategyMode === "unknown_strategy_not_ready") {
    prerequisiteModelType = "manual_confirmation_required";
    prerequisiteStatus = "awaiting_manual_confirmation";
    addManualRequirement("manual_source_confirmation_required", hasIdentityContext);
    requiredBeforeFutureProbe.push("confirm_source_identity_before_any_strategy_probe");
  } else {
    prerequisiteModelType = "unknown_prerequisite_state";
    prerequisiteStatus = "planning_required";
    addManualRequirement("manual_source_confirmation_required", hasIdentityContext);
    requiredBeforeFutureProbe.push("resolve_source_classification_before_future_probe");
  }

  const uniqueMissingPrerequisites = Array.from(new Set(missingPrerequisites));
  const uniqueSatisfiedPrerequisites = Array.from(new Set(satisfiedPrerequisites));

  const prerequisitesComplete = uniqueMissingPrerequisites.length === 0 && sourceShouldBeExcluded === false;

  if (prerequisitesComplete && prerequisiteModelType === "store_selector_prerequisites_required") {
    prerequisiteModelType = "store_context_complete_probe_still_disabled";
    prerequisiteStatus = "complete_contract_only";
    allowedForFutureStoreSelectorProbe = true;
  }
  if (prerequisitesComplete && prerequisiteModelType === "js_shell_prerequisites_required") {
    allowedForFutureJsRenderProbe = true;
  }
  if (prerequisitesComplete && prerequisiteModelType === "api_discovery_prerequisites_required") {
    allowedForFutureApiDiscovery = true;
  }

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_family: resolvedSourceFamily,
    source_domain: sourceDomain,
    source_url: sourceUrl,
    prerequisite_model_type: prerequisiteModelType,
    prerequisite_status: prerequisiteStatus,
    prerequisites_complete: prerequisitesComplete,
    missing_prerequisites: uniqueMissingPrerequisites,
    satisfied_prerequisites: uniqueSatisfiedPrerequisites,
    required_store_context: Array.from(new Set(requiredStoreContext)),
    required_location_context: Array.from(new Set(requiredLocationContext)),
    required_session_context: Array.from(new Set(requiredSessionContext)),
    required_manual_confirmation: Array.from(new Set(requiredManualConfirmation)),
    required_before_future_probe: Array.from(new Set(requiredBeforeFutureProbe)),
    allowed_for_future_store_selector_probe: allowedForFutureStoreSelectorProbe,
    allowed_for_future_js_render_probe: allowedForFutureJsRenderProbe,
    allowed_for_future_api_discovery: allowedForFutureApiDiscovery,
    allowed_for_simple_get_retry: allowedForSimpleGetRetry,
    allowed_for_static_parser: allowedForStaticParser,
    source_should_be_excluded: sourceShouldBeExcluded,
    block_reasons: Array.from(new Set(blockReasons)),
    warnings: Array.from(new Set(warnings)),
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      merchant_name: merchantName || null,
      item_intent_key: itemIntentKey || null,
      store_id: storeId,
      store_name: storeName,
      store_address: storeAddress,
      city,
      state,
      latitude,
      longitude,
      radius_miles: radiusMiles,
      readability_class: readabilityClass || null,
      registry_classification: registryClassification || null,
      strategy_mode: strategyMode || null,
      recommended_next_action: recommendedNextAction || null,
      likely_store_selector_required: likelyStoreSelectorRequired,
      likely_js_shell: likelyJsShell,
      likely_api_backed: likelyApiBacked,
      requires_store_selector_strategy: requiresStoreSelectorStrategy,
      requires_js_strategy: requiresJsStrategy,
      requires_api_endpoint_research: requiresApiEndpointResearch,
      no_fetch_attempted: true,
      no_network_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_render_js: false,
    would_set_cookies: false,
    would_call_ai: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function buildShelfProofApiEndpointDiscoveryPlanForContract(sourceInput, readabilityResult, registryResult, prerequisiteResult) {
  const input = (sourceInput && typeof sourceInput === "object") ? sourceInput : {};
  const readability = (readabilityResult && typeof readabilityResult === "object") ? readabilityResult : {};
  const registry = (registryResult && typeof registryResult === "object") ? registryResult : {};
  const prerequisite = (prerequisiteResult && typeof prerequisiteResult === "object") ? prerequisiteResult : {};

  const sourceUrl = normalizePlannerLabel(input.source_url || registry.source_url || readability.source_url || prerequisite.source_url || "") || null;
  const sourceDomain = normalizePlannerLabel(input.source_domain || registry.source_domain || readability.source_domain || prerequisite.source_domain || "").toLowerCase() || null;
  const sourceName = normalizePlannerLabel(input.source_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(input.source_type || "").toLowerCase();
  const sourceFamily = (() => {
    const explicit = normalizePlannerLabel(input.source_family || registry.source_family || prerequisite.source_family || "").toLowerCase();
    if (["kta", "market_basket", "heb", "safeway", "unknown"].includes(explicit)) return explicit;
    const sourceText = `${sourceDomain || ""} ${sourceName || ""}`;
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const merchantName = normalizePlannerLabel(input.merchant_name || "").toLowerCase();
  const storeName = normalizePlannerLabel(input.store_name || "") || null;
  const storeId = normalizePlannerLabel(input.store_id || "") || null;
  const storeAddress = normalizePlannerLabel(input.store_address || "") || null;
  const city = normalizePlannerLabel(input.city || "") || null;
  const state = normalizePlannerLabel(input.state || "") || null;
  const latitude = Number.isFinite(Number(input.latitude)) ? Number(input.latitude) : null;
  const longitude = Number.isFinite(Number(input.longitude)) ? Number(input.longitude) : null;
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_") || null;

  const readabilityClass = normalizePlannerLabel(
    input.readability_class
      || readability.readability_class
      || prerequisite.diagnostics?.readability_class
      || "unknown_unusable",
  ).toLowerCase();
  const registryClassification = normalizePlannerLabel(
    input.registry_classification
      || registry.registry_classification
      || prerequisite.diagnostics?.registry_classification
      || "registry_unknown",
  ).toLowerCase();
  const recommendedStrategy = normalizePlannerLabel(
    input.recommended_strategy
      || registry.recommended_strategy
      || prerequisite.diagnostics?.recommended_strategy
      || "",
  ).toLowerCase();
  const strategyMode = normalizePlannerLabel(
    input.strategy_mode
      || prerequisite.diagnostics?.strategy_mode
      || "unknown_strategy_not_ready",
  ).toLowerCase();
  const prerequisiteModelType = normalizePlannerLabel(
    input.prerequisite_model_type
      || prerequisite.prerequisite_model_type
      || "unknown_prerequisite_state",
  ).toLowerCase();
  const prerequisitesComplete = input.prerequisites_complete === true || prerequisite.prerequisites_complete === true;

  const likelyApiBacked = input.likely_api_backed === true || readability.likely_api_backed === true;
  const likelyJsShell = input.likely_js_shell === true || readability.likely_js_shell === true;
  const likelyStoreSelectorRequired = input.likely_store_selector_required === true || readability.likely_store_selector_required === true;
  const likelyPrivateOrBlocked = input.likely_private_or_blocked === true || readability.likely_private_or_blocked === true;
  const likelyIframeOrEmbeddedAd = input.likely_iframe_or_embedded_ad === true || readability.likely_iframe_or_embedded_ad === true;
  const likelyPdfOrImageAd = input.likely_pdf_or_image_ad === true || readability.likely_pdf_or_image_ad === true;

  const previewText = String(input.preview_text || "");
  const rawHtmlPreview = String(input.raw_html_preview || "");
  const contentTypeFromReadability = normalizePlannerLabel(readability?.diagnostics?.content_type || "").toLowerCase();
  const combinedText = `${previewText} ${rawHtmlPreview} ${contentTypeFromReadability}`.toLowerCase();

  const blockReasons = Array.from(new Set([
    ...(Array.isArray(input.block_reasons) ? input.block_reasons : []),
    ...(Array.isArray(registry.block_reasons) ? registry.block_reasons : []),
    ...(Array.isArray(prerequisite.block_reasons) ? prerequisite.block_reasons : []),
    ...(Array.isArray(readability.blocker_reasons) ? readability.blocker_reasons : []),
  ].map((value) => normalizePlannerLabel(value).toLowerCase()).filter(Boolean)));

  const warnings = Array.from(new Set([
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...(Array.isArray(registry.warnings) ? registry.warnings : []),
    ...(Array.isArray(prerequisite.warnings) ? prerequisite.warnings : []),
    ...(Array.isArray(readability.warnings) ? readability.warnings : []),
  ].map((value) => normalizePlannerLabel(value).toLowerCase()).filter(Boolean)));

  const hintPatterns = [
    { key: "/api/", pattern: /\/api\//i },
    { key: "/graphql", pattern: /\/graphql/i },
    { key: "/weekly-ad/api", pattern: /\/weekly-ad\/api/i },
    { key: "/weeklyad/api", pattern: /\/weeklyad\/api/i },
    { key: "/api/weekly-ad", pattern: /\/api\/weekly-ad/i },
    { key: "/api/circular", pattern: /\/api\/circular/i },
    { key: "/api/offers", pattern: /\/api\/offers/i },
    { key: "/api/deals", pattern: /\/api\/deals/i },
    { key: "graphql", pattern: /\bgraphql\b/i },
    { key: "__next_data__", pattern: /__next_data__/i },
    { key: "window.__apollo_state__", pattern: /window\.__apollo_state__/i },
    { key: "application/json", pattern: /application\/json/i },
    { key: "data-endpoint", pattern: /data-endpoint/i },
    { key: "endpoint", pattern: /\bendpoint\b/i },
    { key: "offers", pattern: /\boffers\b/i },
    { key: "weeklyad", pattern: /["']weeklyad["']|\bweeklyad\s*[:=]/i },
    { key: "storeid", pattern: /\bstoreid\b|store_id/i },
    { key: "postalcode", pattern: /\bpostalcode\b|postal_code|zip\s*code/i },
  ];

  const candidateEndpointHints = Array.from(new Set(
    hintPatterns
      .filter((entry) => entry.pattern.test(combinedText))
      .map((entry) => entry.key),
  ));

  const allowedEndpointTypes = [];
  if (candidateEndpointHints.some((hint) => /graphql|apollo/i.test(hint))) {
    allowedEndpointTypes.push("graphql_query");
  }
  if (candidateEndpointHints.some((hint) => /weekly[-_\s]?ad|weeklyad|circular/i.test(hint))) {
    allowedEndpointTypes.push("weekly_ad_json", "circular_api");
  }
  if (candidateEndpointHints.some((hint) => /offers|deals/i.test(hint))) {
    allowedEndpointTypes.push("offers_json", "store_offers_api");
  }
  if (candidateEndpointHints.length > 0 && allowedEndpointTypes.length === 0) {
    allowedEndpointTypes.push("unknown_json_endpoint");
  }

  const blockedEndpointTypes = [];
  if (likelyPrivateOrBlocked || readabilityClass === "blocked_or_private" || readabilityClass === "login_or_account_required") {
    blockedEndpointTypes.push("all_endpoint_types_blocked_private_or_auth");
  }
  if (likelyPdfOrImageAd) {
    blockedEndpointTypes.push("pdf_or_image_surface_not_api_primary");
  }
  if (likelyIframeOrEmbeddedAd && candidateEndpointHints.length === 0) {
    blockedEndpointTypes.push("iframe_surface_requires_resolution_before_api_mapping");
  }

  const hasStoreContext = Boolean(storeId && storeName && storeAddress);
  const hasLocationContext = Boolean(city && state && Number.isFinite(latitude) && Number.isFinite(longitude) && Number.isFinite(radiusMiles));
  const hasSessionContext = Array.isArray(prerequisite.required_session_context)
    ? prerequisite.required_session_context.length > 0
      ? Array.isArray(prerequisite.missing_prerequisites) ? !prerequisite.missing_prerequisites.some((item) => /session|cookie|selected_store/.test(String(item || ""))) : false
      : false
    : false;

  const requiresStoreContext = likelyStoreSelectorRequired
    || /store_selector/.test(strategyMode)
    || /store_selector/.test(prerequisiteModelType)
    || /store_context/.test(prerequisiteModelType)
    || (sourceFamily === "heb" && likelyJsShell);
  const requiresLocationContext = requiresStoreContext || likelyJsShell || /location/.test(recommendedStrategy);
  const requiresSessionContext = requiresStoreContext || likelyApiBacked || /api_discovery/.test(prerequisiteModelType);
  const requiresManualConfirmation = !sourceUrl || !sourceDomain || sourceFamily === "unknown";

  const missingPrerequisites = [];
  if (requiresStoreContext && !hasStoreContext) missingPrerequisites.push("store_context_incomplete");
  if (requiresLocationContext && !hasLocationContext) missingPrerequisites.push("location_context_incomplete");
  if (requiresSessionContext && !hasSessionContext) missingPrerequisites.push("session_context_strategy_incomplete");
  if (requiresManualConfirmation) missingPrerequisites.push("manual_source_confirmation_required");

  const requiredEndpointMetadata = Array.from(new Set([
    "source_url",
    "source_domain",
    "source_family",
    "item_intent_key",
    "city",
    "state",
    "radius_miles",
    "store_id",
    "store_name",
    "store_address",
    "candidate_endpoint_hints",
  ]));

  const requiredBeforeEndpointDiscovery = Array.from(new Set([
    ...(Array.isArray(prerequisite.required_before_future_probe) ? prerequisite.required_before_future_probe : []),
    ...(requiresStoreContext ? ["complete_store_context_contract"] : []),
    ...(requiresLocationContext ? ["complete_location_context_contract"] : []),
    ...(requiresSessionContext ? ["declare_session_cookie_strategy_contract"] : []),
    ...(requiresManualConfirmation ? ["manual_source_confirmation_before_endpoint_discovery"] : []),
    "endpoint_discovery_contract_only_no_network_execution",
  ].map((value) => normalizePlannerLabel(value).toLowerCase()).filter(Boolean)));

  let apiDiscoveryMode = "unknown_api_discovery_state";
  let apiDiscoveryStatus = "planning_required";
  let sourceShouldBeExcluded = false;

  const isApiCandidate = likelyApiBacked
    || readabilityClass === "api_backed_candidate"
    || registryClassification === "registry_api_backed_candidate"
    || recommendedStrategy === "api_endpoint_research_required"
    || strategyMode === "api_endpoint_research_required"
    || candidateEndpointHints.length > 0;

  if (likelyPrivateOrBlocked || readabilityClass === "blocked_or_private" || readabilityClass === "login_or_account_required") {
    apiDiscoveryMode = "exclude_private_or_blocked_source";
    apiDiscoveryStatus = "excluded";
    sourceShouldBeExcluded = true;
  } else if (readabilityClass === "static_readable_html" || recommendedStrategy === "attempt_static_parser") {
    apiDiscoveryMode = "not_api_backed_static_parser_preferred";
    apiDiscoveryStatus = "not_needed";
  } else if (!isApiCandidate && (likelyPdfOrImageAd || likelyIframeOrEmbeddedAd)) {
    apiDiscoveryMode = "not_api_discovery_candidate";
    apiDiscoveryStatus = "not_candidate";
  } else if (!isApiCandidate) {
    apiDiscoveryMode = "not_api_discovery_candidate";
    apiDiscoveryStatus = "not_candidate";
  } else if (requiresManualConfirmation) {
    apiDiscoveryMode = "manual_confirmation_required_before_api_discovery";
    apiDiscoveryStatus = "prerequisites_pending";
  } else if ((requiresStoreContext && !hasStoreContext) || (requiresLocationContext && !hasLocationContext)) {
    apiDiscoveryMode = "store_context_required_before_api_discovery";
    apiDiscoveryStatus = "prerequisites_pending";
  } else if (!prerequisitesComplete || (requiresSessionContext && !hasSessionContext)) {
    apiDiscoveryMode = "api_discovery_prerequisites_required";
    apiDiscoveryStatus = "prerequisites_pending";
  } else if (candidateEndpointHints.length > 0) {
    apiDiscoveryMode = "api_endpoint_hints_detected";
    apiDiscoveryStatus = "ready_later_disabled_now";
  } else {
    apiDiscoveryMode = "api_discovery_ready_later_but_disabled";
    apiDiscoveryStatus = "ready_later_disabled_now";
  }

  const endpointDiscoveryAllowedLater = !sourceShouldBeExcluded
    && [
      "api_endpoint_hints_detected",
      "api_discovery_ready_later_but_disabled",
    ].includes(apiDiscoveryMode);

  const requestMethodAllowedLater = Array.from(new Set([
    ...(allowedEndpointTypes.includes("graphql_query") ? ["POST"] : []),
    ...(allowedEndpointTypes.some((type) => /json|api|offers|weekly_ad|circular|unknown_json_endpoint/.test(type)) ? ["GET"] : []),
  ]));

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_family: sourceFamily,
    source_domain: sourceDomain,
    source_url: sourceUrl,
    api_discovery_mode: apiDiscoveryMode,
    api_discovery_status: apiDiscoveryStatus,
    endpoint_discovery_allowed_later: endpointDiscoveryAllowedLater,
    endpoint_discovery_allowed_now: false,
    candidate_endpoint_hints: candidateEndpointHints,
    required_endpoint_metadata: requiredEndpointMetadata,
    required_before_endpoint_discovery: requiredBeforeEndpointDiscovery,
    missing_prerequisites: Array.from(new Set(missingPrerequisites)),
    allowed_endpoint_types: Array.from(new Set(allowedEndpointTypes)),
    blocked_endpoint_types: Array.from(new Set(blockedEndpointTypes)),
    request_method_allowed_later: requestMethodAllowedLater,
    requires_store_context: requiresStoreContext,
    requires_location_context: requiresLocationContext,
    requires_session_context: requiresSessionContext,
    requires_manual_confirmation: requiresManualConfirmation,
    source_should_be_excluded: sourceShouldBeExcluded,
    block_reasons: blockReasons,
    warnings: warnings,
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      merchant_name: merchantName || null,
      store_name: storeName,
      store_id: storeId,
      store_address: storeAddress,
      city,
      state,
      latitude,
      longitude,
      radius_miles: radiusMiles,
      item_intent_key: itemIntentKey,
      readability_class: readabilityClass || null,
      registry_classification: registryClassification || null,
      recommended_strategy: recommendedStrategy || null,
      strategy_mode: strategyMode || null,
      prerequisite_model_type: prerequisiteModelType || null,
      prerequisites_complete: prerequisitesComplete,
      likely_api_backed: likelyApiBacked,
      likely_js_shell: likelyJsShell,
      likely_store_selector_required: likelyStoreSelectorRequired,
      likely_private_or_blocked: likelyPrivateOrBlocked,
      likely_iframe_or_embedded_ad: likelyIframeOrEmbeddedAd,
      likely_pdf_or_image_ad: likelyPdfOrImageAd,
      candidate_endpoint_hint_count: candidateEndpointHints.length,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function confirmShelfProofManualSourceUrlForContract(sourceInput, context) {
  const input = (sourceInput && typeof sourceInput === "object") ? sourceInput : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const supportedFamilies = ["kta", "market_basket", "heb", "safeway", "unknown"];
  const officialDomains = {
    kta: ["ktasuperstores.com"],
    market_basket: ["marketbasket.com"],
    heb: ["heb.com"],
    safeway: ["safeway.com", "local.safeway.com"],
  };
  const officialDomainList = Array.from(new Set(Object.values(officialDomains).flat()));

  const sourceUrlRaw = normalizePlannerLabel(input.source_url || "");
  const sourceDomainInput = normalizePlannerLabel(input.source_domain || "").toLowerCase();
  const sourceName = normalizePlannerLabel(input.source_name || "").toLowerCase();
  const sourceType = normalizePlannerLabel(input.source_type || "").toLowerCase();
  const merchantName = normalizePlannerLabel(input.merchant_name || "").toLowerCase();
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_") || null;
  const storeName = normalizePlannerLabel(input.store_name || "") || null;
  const storeId = normalizePlannerLabel(input.store_id || "") || null;
  const storeAddress = normalizePlannerLabel(input.store_address || "") || null;
  const city = normalizePlannerLabel(input.city || "") || null;
  const state = normalizePlannerLabel(input.state || "") || null;
  const latitude = Number.isFinite(Number(input.latitude)) ? Number(input.latitude) : null;
  const longitude = Number.isFinite(Number(input.longitude)) ? Number(input.longitude) : null;
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;
  const submittedByUserId = normalizePlannerLabel(input.submitted_by_user_id || "") || null;
  const submittedAt = normalizePlannerLabel(input.submitted_at || "") || null;
  const confirmationMethod = normalizePlannerLabel(input.confirmation_method || "").toLowerCase() || null;
  const manualConfirmationStatusInput = normalizePlannerLabel(input.manual_confirmation_status || "").toLowerCase() || null;
  const notes = normalizePlannerLabel(input.notes || "") || null;
  const expectedSourcePurpose = normalizePlannerLabel(input.expected_source_purpose || "").toLowerCase() || null;

  const contextWarnings = Array.isArray(ctx.warnings) ? ctx.warnings : [];
  const priorLiveProbeFailed = ctx.prior_live_probe_failed === true
    || contextWarnings.some((warning) => /prior_probe_failed|blocked_or_private|forbidden|404/.test(String(warning || "").toLowerCase()));

  const resolvedSourceFamily = (() => {
    const explicit = normalizePlannerLabel(input.source_family || "").toLowerCase();
    if (supportedFamilies.includes(explicit)) return explicit;
    const sourceText = `${sourceDomainInput} ${sourceName} ${merchantName}`;
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const pathFromFallback = (() => {
    const normalized = sourceUrlRaw.toLowerCase();
    const withoutOrigin = normalized.replace(/^https?:\/\/[^/]+/i, "");
    return withoutOrigin.startsWith("/") ? withoutOrigin : `/${withoutOrigin}`;
  })();

  let parsedHostname = "";
  let parsedPathname = "";
  let parsedProtocol = "";
  let malformedUrl = false;
  if (sourceUrlRaw) {
    try {
      const parsed = new URL(sourceUrlRaw);
      parsedHostname = normalizePlannerLabel(parsed.hostname || "").toLowerCase();
      parsedPathname = normalizePlannerLabel(parsed.pathname || "").toLowerCase() || "/";
      parsedProtocol = normalizePlannerLabel(parsed.protocol || "").toLowerCase();
      if (!["https:", "http:"].includes(parsedProtocol)) malformedUrl = true;
    } catch {
      malformedUrl = true;
    }
  }

  const normalizedDomain = (sourceDomainInput || parsedHostname || "").replace(/^www\./, "");
  const pathname = parsedPathname || pathFromFallback;
  const pathSegments = pathname.split("/").filter(Boolean);
  const lastPathSegment = pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] : "";

  const explicitFamilyUnsupported = (() => {
    const explicit = normalizePlannerLabel(input.source_family || "").toLowerCase();
    return Boolean(explicit) && !supportedFamilies.includes(explicit);
  })();

  const isSupportedFamily = supportedFamilies.includes(resolvedSourceFamily);
  const officialDomainsForFamily = officialDomains[resolvedSourceFamily] || [];
  const isOfficialDomain = officialDomainList.some((domain) => normalizedDomain === domain || normalizedDomain.endsWith(`.${domain}`));
  const isFamilyDomainMatch = officialDomainsForFamily.length > 0
    ? officialDomainsForFamily.some((domain) => normalizedDomain === domain || normalizedDomain.endsWith(`.${domain}`))
    : isOfficialDomain;

  const privateOrAccountPattern = /\b(login|sign-?in|account|profile|checkout|receipt|inbox|cart|order-history|orders|my-account|myaccount|auth)\b/i;
  const isLikelyPrivateOrAccountUrl = privateOrAccountPattern.test(`${pathname} ${sourceUrlRaw}`);

  const weeklyRootPattern = /\/(weekly-ad|weeklyad|weekly-savings)\/?$/i;
  const isLikelyWeeklyAdUrl = /\/(weekly-ad|weeklyad|weekly-savings|circular)\b/i.test(pathname) || /weekly\s*ad|weekly\s*savings/i.test(sourceType);
  const isLikelyStoreSelectorUrl = /\b(local\.|store|stores|location|locations|select-store|my-store)\b/i.test(`${normalizedDomain} ${pathname}`)
    || ((resolvedSourceFamily === "heb" || resolvedSourceFamily === "safeway") && isLikelyWeeklyAdUrl && pathSegments.length >= 2);

  const knownSyntheticPaths = [
    "/weekly-ad/brockton-eggs",
    "/weekly-savings/kailua-kona-eggs",
    "/deals/katy-ground-beef",
    "/deals/houston-eggs",
    "/weekly-ad/alexandria-detergent",
  ];
  const lowerKnownSynthetic = new Set(knownSyntheticPaths);
  const itemWordPattern = /\b(eggs?|ground-beef|beef|detergent|laundry-detergent|milk|chicken|pork|produce|fruit|vegetable)s?\b/i;
  const localityWordPattern = /\b(katy|houston|brockton|kailua-kona|alexandria|va|tx|ma|hi)\b/i;
  const isSlugStyleSegment = /^[a-z0-9]+(?:-[a-z0-9]+){1,}$/i.test(lastPathSegment);
  const isLikelyLocalityItemSlug = isSlugStyleSegment && itemWordPattern.test(lastPathSegment) && localityWordPattern.test(lastPathSegment);
  const hasWeeklyItemSuffix = /\/(weekly-ad|weeklyad|weekly-savings)\/[a-z0-9-]+$/i.test(pathname) && itemWordPattern.test(lastPathSegment);
  const isLikelyItemSpecificFakeUrl = (/\/deals\//i.test(pathname) && itemWordPattern.test(pathname))
    || isLikelyLocalityItemSlug
    || hasWeeklyItemSuffix;
  const isLikelySyntheticFixtureUrl = lowerKnownSynthetic.has(pathname)
    || (/\/deals\/[a-z0-9-]+$/i.test(pathname) && isLikelyItemSpecificFakeUrl)
    || (/\/(weekly-ad|weeklyad|weekly-savings)\/[a-z0-9-]+$/i.test(pathname) && isLikelyLocalityItemSlug);

  const hasRequiredLocalityContext = Boolean(city && state && Number.isFinite(latitude) && Number.isFinite(longitude) && Number.isFinite(radiusMiles));
  const hasRequiredStoreContext = Boolean(storeId && storeName && storeAddress);
  const requiresStoreContext = isLikelyStoreSelectorUrl || resolvedSourceFamily === "heb" || resolvedSourceFamily === "safeway";
  const requiresLocationContext = requiresStoreContext || /local\./.test(normalizedDomain);
  const requiresSourceFamilyMapping = resolvedSourceFamily === "unknown";

  let sourceUrlClassification = "unknown_url_shape";
  if (!sourceUrlRaw) {
    sourceUrlClassification = "missing_url";
  } else if (malformedUrl) {
    sourceUrlClassification = "malformed_url";
  } else if (!isOfficialDomain || !isFamilyDomainMatch) {
    sourceUrlClassification = "unsupported_domain";
  } else if (isLikelyPrivateOrAccountUrl) {
    sourceUrlClassification = "private_or_account_url";
  } else if (isLikelySyntheticFixtureUrl) {
    sourceUrlClassification = "synthetic_item_specific_fixture";
  } else if (/\/api\//i.test(pathname) || /graphql/i.test(pathname)) {
    sourceUrlClassification = "official_api_hint_page";
  } else if (/^local\.safeway\.com$/.test(normalizedDomain)) {
    sourceUrlClassification = "local_store_page";
  } else if (weeklyRootPattern.test(pathname)) {
    sourceUrlClassification = "official_weekly_ad_root";
  } else if (isLikelyStoreSelectorUrl) {
    sourceUrlClassification = "official_store_page";
  }

  const blockReasons = [];
  const warnings = [];
  const requiredBeforeUse = [];

  if (explicitFamilyUnsupported) blockReasons.push("explicit_source_family_not_supported");
  if (!sourceUrlRaw) blockReasons.push("missing_source_url");
  if (sourceUrlRaw && malformedUrl) blockReasons.push("malformed_source_url");
  if (sourceUrlRaw && (!isOfficialDomain || !isFamilyDomainMatch)) blockReasons.push("unsupported_domain_or_family_domain_mismatch");
  if (isLikelyPrivateOrAccountUrl) blockReasons.push("private_or_account_url_not_allowed");
  if (isLikelySyntheticFixtureUrl) blockReasons.push("synthetic_fixture_url_not_allowed");
  if (requiresStoreContext && !hasRequiredStoreContext) blockReasons.push("missing_store_context");
  if (requiresLocationContext && !hasRequiredLocalityContext) blockReasons.push("missing_locality_context");

  if (requiresSourceFamilyMapping) warnings.push("source_family_mapping_required");
  if (isLikelyItemSpecificFakeUrl && !isLikelySyntheticFixtureUrl) warnings.push("item_specific_url_requires_manual_review");
  if (resolvedSourceFamily === "kta" && priorLiveProbeFailed) warnings.push("kta_prior_probe_failure_signal_present");
  if (!submittedByUserId) warnings.push("submitted_by_user_id_missing");
  if (!submittedAt) warnings.push("submitted_at_missing");

  if (requiresStoreContext && !hasRequiredStoreContext) requiredBeforeUse.push("complete_store_context_contract");
  if (requiresLocationContext && !hasRequiredLocalityContext) requiredBeforeUse.push("complete_location_context_contract");
  if (requiresSourceFamilyMapping) requiredBeforeUse.push("map_source_family_to_supported_registry");
  if (warnings.includes("item_specific_url_requires_manual_review")) requiredBeforeUse.push("manual_source_url_pattern_review");
  if (warnings.includes("kta_prior_probe_failure_signal_present")) requiredBeforeUse.push("kta_source_requires_manual_confirmation_before_future_probe");
  requiredBeforeUse.push("manual_source_url_contract_only_no_network_execution");

  let confirmationStatus = "unknown_confirmation_state";
  if (!sourceUrlRaw) {
    confirmationStatus = "rejected_missing_source_url";
  } else if (malformedUrl) {
    confirmationStatus = "rejected_malformed_url";
  } else if (explicitFamilyUnsupported) {
    confirmationStatus = "rejected_blocked_source_family";
  } else if (!isOfficialDomain || !isFamilyDomainMatch) {
    confirmationStatus = "rejected_unsupported_domain";
  } else if (isLikelyPrivateOrAccountUrl) {
    confirmationStatus = "rejected_private_or_account_url";
  } else if (isLikelySyntheticFixtureUrl) {
    confirmationStatus = "rejected_synthetic_fixture_url";
  } else if ((requiresStoreContext && !hasRequiredStoreContext) || (requiresLocationContext && !hasRequiredLocalityContext)) {
    confirmationStatus = "rejected_missing_locality_context";
  } else if (manualConfirmationStatusInput === "confirmed_for_future_diagnostics") {
    confirmationStatus = "confirmed_for_future_diagnostics";
  } else if (
    requiresSourceFamilyMapping
    || warnings.includes("item_specific_url_requires_manual_review")
    || warnings.includes("kta_prior_probe_failure_signal_present")
    || manualConfirmationStatusInput === "requires_manual_review"
    || confirmationMethod === "manual_pending"
  ) {
    confirmationStatus = "requires_manual_review";
  } else {
    confirmationStatus = "confirmed_for_future_diagnostics";
  }

  const requiresManualReview = confirmationStatus === "requires_manual_review";
  const isPolicyAllowedUrl = [
    "confirmed_for_future_diagnostics",
    "requires_manual_review",
  ].includes(confirmationStatus);

  const allowFuture = confirmationStatus === "confirmed_for_future_diagnostics";

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    source_url: sourceUrlRaw || null,
    source_domain: normalizedDomain || null,
    source_family: resolvedSourceFamily,
    confirmation_status: confirmationStatus,
    source_url_classification: sourceUrlClassification,
    is_official_domain: isOfficialDomain,
    is_supported_family: isSupportedFamily,
    is_policy_allowed_url: isPolicyAllowedUrl,
    is_likely_synthetic_fixture_url: isLikelySyntheticFixtureUrl,
    is_likely_private_or_account_url: isLikelyPrivateOrAccountUrl,
    is_likely_store_selector_url: isLikelyStoreSelectorUrl,
    is_likely_weekly_ad_url: isLikelyWeeklyAdUrl,
    is_likely_item_specific_fake_url: isLikelyItemSpecificFakeUrl,
    has_required_locality_context: hasRequiredLocalityContext,
    has_required_store_context: hasRequiredStoreContext,
    allowed_for_future_readability_probe: allowFuture,
    allowed_for_future_registry_classification: allowFuture,
    allowed_for_future_parser_attempt: allowFuture && !requiresStoreContext,
    allowed_for_future_api_discovery_planning: allowFuture,
    requires_manual_review: requiresManualReview,
    requires_store_context: requiresStoreContext,
    requires_location_context: requiresLocationContext,
    requires_source_family_mapping: requiresSourceFamilyMapping,
    block_reasons: Array.from(new Set(blockReasons)),
    warnings: Array.from(new Set(warnings)),
    required_before_use: Array.from(new Set(requiredBeforeUse)),
    diagnostics: {
      source_name: sourceName || null,
      source_type: sourceType || null,
      merchant_name: merchantName || null,
      store_name: storeName,
      store_id: storeId,
      store_address: storeAddress,
      city,
      state,
      latitude,
      longitude,
      radius_miles: radiusMiles,
      item_intent_key: itemIntentKey,
      submitted_by_user_id: submittedByUserId,
      submitted_at: submittedAt,
      confirmation_method: confirmationMethod,
      manual_confirmation_status_input: manualConfirmationStatusInput,
      expected_source_purpose: expectedSourcePurpose,
      notes,
      prior_live_probe_failed_signal: priorLiveProbeFailed,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function triageShelfProofUserSubmittedSourceUrlForContract(submissionInput, manualConfirmationResult, context) {
  const input = (submissionInput && typeof submissionInput === "object") ? submissionInput : {};
  const manual = (manualConfirmationResult && typeof manualConfirmationResult === "object") ? manualConfirmationResult : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const sourceUrlRaw = normalizePlannerLabel(input.submitted_source_url || manual.source_url || "");
  const sourceName = normalizePlannerLabel(input.submitted_source_name || "") || null;
  const sourceType = normalizePlannerLabel(input.submitted_source_type || "").toLowerCase() || null;
  const merchantName = normalizePlannerLabel(input.merchant_name || "") || null;
  const storeName = normalizePlannerLabel(input.store_name || "") || null;
  const storeId = normalizePlannerLabel(input.store_id || "") || null;
  const storeAddress = normalizePlannerLabel(input.store_address || "") || null;
  const city = normalizePlannerLabel(input.city || "") || null;
  const state = normalizePlannerLabel(input.state || "") || null;
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;
  const latitude = Number.isFinite(Number(input.latitude)) ? Number(input.latitude) : null;
  const longitude = Number.isFinite(Number(input.longitude)) ? Number(input.longitude) : null;
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_") || null;
  const expectedSourcePurpose = normalizePlannerLabel(input.expected_source_purpose || "").toLowerCase() || null;
  const submittedByUserId = normalizePlannerLabel(input.submitted_by_user_id || "") || null;
  const submittedAt = normalizePlannerLabel(input.submitted_at || "") || null;
  const submitterTrustLevel = normalizePlannerLabel(input.submitter_trust_level || "unknown").toLowerCase();
  const previousAcceptedCount = Number.isFinite(Number(input.submitter_previous_accepted_count))
    ? Math.max(0, Number(input.submitter_previous_accepted_count))
    : 0;
  const previousRejectedCount = Number.isFinite(Number(input.submitter_previous_rejected_count))
    ? Math.max(0, Number(input.submitter_previous_rejected_count))
    : 0;
  const recentSubmissionCount = Number.isFinite(Number(input.submitter_recent_submission_count))
    ? Math.max(0, Number(input.submitter_recent_submission_count))
    : 0;

  const supportedFamilies = ["kta", "market_basket", "heb", "safeway", "unknown"];
  const officialDomains = ["ktasuperstores.com", "marketbasket.com", "heb.com", "safeway.com", "local.safeway.com"];

  let malformedOrMissingUrl = false;
  let parsedHostname = "";
  let parsedPathname = "";
  if (!sourceUrlRaw) {
    malformedOrMissingUrl = true;
  } else {
    try {
      const parsed = new URL(sourceUrlRaw);
      parsedHostname = normalizePlannerLabel(parsed.hostname || "").toLowerCase().replace(/^www\./, "");
      parsedPathname = normalizePlannerLabel(parsed.pathname || "").toLowerCase() || "/";
      if (!["http:", "https:"].includes(normalizePlannerLabel(parsed.protocol || "").toLowerCase())) {
        malformedOrMissingUrl = true;
      }
    } catch {
      malformedOrMissingUrl = true;
    }
  }

  const sourceDomain = normalizePlannerLabel(input.source_domain || manual.source_domain || parsedHostname || "").toLowerCase().replace(/^www\./, "") || null;
  const sourcePath = parsedPathname || "";

  const sourceFamily = (() => {
    const explicit = normalizePlannerLabel(input.submitted_source_family || manual.source_family || "").toLowerCase();
    if (supportedFamilies.includes(explicit)) return explicit;
    const sourceText = `${sourceDomain || ""} ${sourceName || ""} ${merchantName || ""}`.toLowerCase();
    if (/\bkta\b|ktasuperstores/.test(sourceText)) return "kta";
    if (/market\s*basket|marketbasket/.test(sourceText)) return "market_basket";
    if (/\bheb\b|h-e-b/.test(sourceText)) return "heb";
    if (/safeway/.test(sourceText)) return "safeway";
    return "unknown";
  })();

  const manualConfirmationStatus = normalizePlannerLabel(
    input.manual_confirmation_status || manual.confirmation_status || "unknown_confirmation_state",
  ).toLowerCase();
  const sourceUrlClassification = normalizePlannerLabel(
    input.source_url_classification || manual.source_url_classification || "unknown_url_shape",
  ).toLowerCase();
  const manualBlockReasons = Array.isArray(manual.block_reasons) ? manual.block_reasons : [];
  const manualWarnings = Array.isArray(manual.warnings) ? manual.warnings : [];

  const isOfficialDomain = input.is_official_domain === true || manual.is_official_domain === true
    || (sourceDomain ? officialDomains.some((domain) => sourceDomain === domain || sourceDomain.endsWith(`.${domain}`)) : false);
  const isSupportedFamily = input.is_supported_family === true || manual.is_supported_family === true || supportedFamilies.includes(sourceFamily);
  const isPolicyAllowedUrl = input.is_policy_allowed_url === true || manual.is_policy_allowed_url === true;
  const isLikelySyntheticFixtureUrl = input.is_likely_synthetic_fixture_url === true || manual.is_likely_synthetic_fixture_url === true;
  const isLikelyPrivateOrAccountUrl = input.is_likely_private_or_account_url === true
    || manual.is_likely_private_or_account_url === true
    || /\b(login|sign-?in|account|profile|checkout|receipt|inbox|cart|order-history|orders|my-account|myaccount|auth)\b/i.test(`${sourcePath} ${sourceUrlRaw}`);

  const hasRequiredLocalityContext = input.has_required_locality_context === true
    || manual.has_required_locality_context === true
    || Boolean(city && state && Number.isFinite(radiusMiles));
  const hasRequiredStoreContext = input.has_required_store_context === true
    || manual.has_required_store_context === true
    || Boolean(storeName && (storeId || storeAddress));

  const localityNeedsItemIntent = /item|deal|offers/.test(expectedSourcePurpose || "") || /\/deals\//.test(sourcePath || "");
  const localityContextComplete = hasRequiredLocalityContext
    && Boolean(storeName || merchantName)
    && (!localityNeedsItemIntent || Boolean(itemIntentKey));

  const unsupportedOrSpamDomain = sourceDomain
    ? /coupon|coupons|promo|dealz|cashback|rebate/.test(sourceDomain) && !isOfficialDomain
    : false;
  const suspiciousNotes = /free\s*money|promo\s*code|login\s*required|gift\s*card|instant\s*cash/i.test(
    `${normalizePlannerLabel(input.user_notes || "")} ${Array.isArray(ctx.notes) ? ctx.notes.join(" ") : ""}`,
  );

  const submissionTotalHistory = previousAcceptedCount + previousRejectedCount;
  const highPriorRejectionRatio = submissionTotalHistory >= 4 && (previousRejectedCount / submissionTotalHistory) >= 0.75;
  const tooManyRecentSubmissions = recentSubmissionCount >= 12;
  const lowTrustSubmitter = ["low", "unknown", "untrusted", "new"].includes(submitterTrustLevel);

  const requiresStoreContext = sourceFamily === "heb" || sourceFamily === "safeway" || /local\.|store|weeklyad\//.test(`${sourceDomain || ""} ${sourcePath || ""}`);
  const requiresLocalityContext = requiresStoreContext || sourceFamily !== "unknown";
  const requiresSourceFamilyMapping = sourceFamily === "unknown";

  const warnings = Array.from(new Set([
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...manualWarnings,
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const abuseSignals = {
    too_many_recent_submissions: tooManyRecentSubmissions,
    high_prior_rejection_ratio: highPriorRejectionRatio,
    low_trust_submitter: lowTrustSubmitter,
    unsupported_or_spam_domain: unsupportedOrSpamDomain,
    suspicious_notes_pattern: suspiciousNotes,
  };

  const localitySignals = {
    has_required_locality_context: hasRequiredLocalityContext,
    has_required_store_context: hasRequiredStoreContext,
    locality_context_complete: localityContextComplete,
    requires_store_context: requiresStoreContext,
    requires_locality_context: requiresLocalityContext,
    missing_item_intent_for_item_purpose: localityNeedsItemIntent && !itemIntentKey,
  };

  const trustSignals = {
    submitter_trust_level: submitterTrustLevel,
    submitter_previous_accepted_count: previousAcceptedCount,
    submitter_previous_rejected_count: previousRejectedCount,
    submitter_recent_submission_count: recentSubmissionCount,
    high_prior_rejection_ratio: highPriorRejectionRatio,
    low_trust_submitter: lowTrustSubmitter,
  };

  const rejectionReasons = [];
  const requiredBeforeQueue = [];

  if (malformedOrMissingUrl) rejectionReasons.push("malformed_or_missing_url");
  if (isLikelyPrivateOrAccountUrl) rejectionReasons.push("private_or_account_url");
  if (!isOfficialDomain || unsupportedOrSpamDomain) rejectionReasons.push("unsupported_domain");
  if (isLikelySyntheticFixtureUrl) rejectionReasons.push("synthetic_fixture_url");
  if (!isSupportedFamily) rejectionReasons.push("unsupported_source_family");
  if ((requiresStoreContext && !hasRequiredStoreContext) || (requiresLocalityContext && !localityContextComplete)) {
    rejectionReasons.push("missing_locality_or_store_context");
  }
  if (/^rejected_/.test(manualConfirmationStatus) || manualConfirmationStatus === "unknown_confirmation_state") {
    rejectionReasons.push("manual_confirmation_failed");
  }
  if ((tooManyRecentSubmissions && highPriorRejectionRatio) || suspiciousNotes) {
    rejectionReasons.push("spam_or_abuse_risk");
  }
  if (!isPolicyAllowedUrl && !/^rejected_/.test(manualConfirmationStatus)) {
    warnings.push("manual_policy_allowance_not_confirmed");
  }

  if (requiresSourceFamilyMapping) requiredBeforeQueue.push("map_source_family_to_supported_registry");
  if (requiresStoreContext && !hasRequiredStoreContext) requiredBeforeQueue.push("complete_store_context_contract");
  if (requiresLocalityContext && !localityContextComplete) requiredBeforeQueue.push("complete_locality_context_contract");
  if (lowTrustSubmitter || highPriorRejectionRatio || tooManyRecentSubmissions) requiredBeforeQueue.push("submitter_trust_review_required");
  requiredBeforeQueue.push("user_submitted_source_contract_only_no_network_execution");

  let submissionStatus = "unknown_submission_state";
  let triageDecision = "queue_for_manual_review";

  if (rejectionReasons.includes("malformed_or_missing_url")) {
    submissionStatus = "rejected_malformed_or_missing_url";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("private_or_account_url")) {
    submissionStatus = "rejected_private_or_account_url";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("unsupported_domain")) {
    submissionStatus = "rejected_unsupported_domain";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("synthetic_fixture_url")) {
    submissionStatus = "rejected_synthetic_fixture_url";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("manual_confirmation_failed")) {
    submissionStatus = "rejected_manual_confirmation_failed";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("spam_or_abuse_risk") && (tooManyRecentSubmissions || highPriorRejectionRatio)) {
    submissionStatus = "rejected_spam_or_abuse_risk";
    triageDecision = "reject_submission";
  } else if (rejectionReasons.includes("missing_locality_or_store_context")) {
    if (requiresStoreContext && !hasRequiredStoreContext) {
      submissionStatus = "requires_manual_review";
      triageDecision = "hold_for_store_context";
    } else {
      submissionStatus = "rejected_missing_locality_context";
      triageDecision = "hold_for_locality_context";
    }
  } else if (requiresSourceFamilyMapping) {
    submissionStatus = "requires_manual_review";
    triageDecision = "hold_for_source_family_mapping";
  } else if (lowTrustSubmitter || highPriorRejectionRatio || tooManyRecentSubmissions || suspiciousNotes) {
    submissionStatus = "requires_manual_review";
    triageDecision = "hold_for_trust_review";
  } else if (manualConfirmationStatus === "requires_manual_review") {
    submissionStatus = "requires_manual_review";
    triageDecision = "queue_for_manual_review";
  } else if (manualConfirmationStatus === "confirmed_for_future_diagnostics" && isPolicyAllowedUrl && isOfficialDomain) {
    submissionStatus = "accepted_for_future_diagnostics_queue";
    triageDecision = "queue_for_future_readability_probe";
  }

  const acceptedForFutureDiagnosticsQueue = submissionStatus === "accepted_for_future_diagnostics_queue";
  const requiresManualReview = submissionStatus === "requires_manual_review";
  const rejectedSubmission = /^rejected_/.test(submissionStatus);

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    submitted_source_url: sourceUrlRaw || null,
    source_family: sourceFamily,
    source_domain: sourceDomain,
    submission_status: submissionStatus,
    triage_decision: triageDecision,
    accepted_for_future_diagnostics_queue: acceptedForFutureDiagnosticsQueue,
    requires_manual_review: requiresManualReview,
    rejected_submission: rejectedSubmission,
    rejection_reasons: Array.from(new Set(rejectionReasons)),
    warnings: Array.from(new Set(warnings)),
    abuse_signals: abuseSignals,
    locality_signals: localitySignals,
    trust_signals: trustSignals,
    required_before_queue: Array.from(new Set(requiredBeforeQueue)),
    allowed_for_future_readability_probe: acceptedForFutureDiagnosticsQueue,
    allowed_for_future_registry_classification: acceptedForFutureDiagnosticsQueue,
    allowed_for_future_parser_attempt: acceptedForFutureDiagnosticsQueue && !requiresStoreContext,
    allowed_for_future_api_discovery_planning: acceptedForFutureDiagnosticsQueue,
    allowed_for_public_output: false,
    diagnostics: {
      submitted_source_name: sourceName,
      submitted_source_type: sourceType,
      submitted_by_user_id: submittedByUserId,
      submitted_at: submittedAt,
      merchant_name: merchantName,
      store_name: storeName,
      store_id: storeId,
      store_address: storeAddress,
      city,
      state,
      latitude,
      longitude,
      radius_miles: radiusMiles,
      item_intent_key: itemIntentKey,
      expected_source_purpose: expectedSourcePurpose,
      manual_confirmation_status: manualConfirmationStatus,
      source_url_classification: sourceUrlClassification,
      is_policy_allowed_url: isPolicyAllowedUrl,
      manual_block_reasons: Array.from(new Set(manualBlockReasons.map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean))),
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function moderateShelfProofSubmittedSourceForContract(submissionInput, triageResult, manualConfirmationResult, context) {
  const input = (submissionInput && typeof submissionInput === "object") ? submissionInput : {};
  const triage = (triageResult && typeof triageResult === "object") ? triageResult : {};
  const manual = (manualConfirmationResult && typeof manualConfirmationResult === "object") ? manualConfirmationResult : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const submittedSourceUrl = normalizePlannerLabel(input.submitted_source_url || triage.submitted_source_url || manual.source_url || "");
  const sourceDomainInput = normalizePlannerLabel(input.source_domain || triage.source_domain || manual.source_domain || "").toLowerCase().replace(/^www\./, "");
  const sourceFamily = normalizePlannerLabel(input.source_family || input.submitted_source_family || triage.source_family || manual.source_family || "unknown").toLowerCase() || "unknown";
  const submittedByUserId = normalizePlannerLabel(input.submitted_by_user_id || "") || null;
  const submittedAt = normalizePlannerLabel(input.submitted_at || "") || null;
  const submitterTrustLevel = normalizePlannerLabel(input.submitter_trust_level || "unknown").toLowerCase();
  const submitterAccountAgeDays = Number.isFinite(Number(input.submitter_account_age_days))
    ? Math.max(0, Number(input.submitter_account_age_days))
    : null;
  const previousAcceptedCount = Number.isFinite(Number(input.submitter_previous_accepted_count))
    ? Math.max(0, Number(input.submitter_previous_accepted_count))
    : 0;
  const previousRejectedCount = Number.isFinite(Number(input.submitter_previous_rejected_count))
    ? Math.max(0, Number(input.submitter_previous_rejected_count))
    : 0;
  const recentSubmissionCount = Number.isFinite(Number(input.submitter_recent_submission_count))
    ? Math.max(0, Number(input.submitter_recent_submission_count))
    : 0;
  const recentRejectedCount = Number.isFinite(Number(input.submitter_recent_rejected_count))
    ? Math.max(0, Number(input.submitter_recent_rejected_count))
    : 0;
  const recentDuplicateCount = Number.isFinite(Number(input.submitter_recent_duplicate_count))
    ? Math.max(0, Number(input.submitter_recent_duplicate_count))
    : 0;
  const recentSpamFlagCount = Number.isFinite(Number(input.submitter_recent_spam_flag_count))
    ? Math.max(0, Number(input.submitter_recent_spam_flag_count))
    : 0;
  const duplicateForUrl = Number.isFinite(Number(input.duplicate_submission_count_for_url))
    ? Math.max(0, Number(input.duplicate_submission_count_for_url))
    : 0;
  const duplicateForUser = Number.isFinite(Number(input.duplicate_submission_count_for_user))
    ? Math.max(0, Number(input.duplicate_submission_count_for_user))
    : 0;

  const userNotes = normalizePlannerLabel(input.user_notes || "");
  const sourceSubmissionStatus = normalizePlannerLabel(input.source_submission_status || triage.submission_status || "unknown_submission_state").toLowerCase();
  const triageDecision = normalizePlannerLabel(input.triage_decision || triage.triage_decision || "queue_for_manual_review").toLowerCase();
  const manualConfirmationStatus = normalizePlannerLabel(input.manual_confirmation_status || manual.confirmation_status || triage.diagnostics?.manual_confirmation_status || "unknown_confirmation_state").toLowerCase();
  const sourceUrlClassification = normalizePlannerLabel(input.source_url_classification || manual.source_url_classification || triage.diagnostics?.source_url_classification || "unknown_url_shape").toLowerCase();

  const parsedDomain = (() => {
    if (!submittedSourceUrl) return "";
    try {
      const parsed = new URL(submittedSourceUrl);
      return normalizePlannerLabel(parsed.hostname || "").toLowerCase().replace(/^www\./, "");
    } catch {
      return "";
    }
  })();

  const sourceDomain = sourceDomainInput || parsedDomain || null;
  const malformedOrMissingSource = !submittedSourceUrl || !sourceDomain || sourceUrlClassification === "malformed_url" || sourceUrlClassification === "missing_url";

  const familyDomains = {
    kta: ["ktasuperstores.com"],
    market_basket: ["marketbasket.com"],
    heb: ["heb.com"],
    safeway: ["safeway.com", "local.safeway.com"],
  };
  const officialDomainList = Array.from(new Set(Object.values(familyDomains).flat()));

  const isOfficialDomain = input.is_official_domain === true
    || manual.is_official_domain === true
    || triage?.diagnostics?.is_official_domain === true
    || (sourceDomain ? officialDomainList.some((domain) => sourceDomain === domain || sourceDomain.endsWith(`.${domain}`)) : false);
  const isSupportedFamily = input.is_supported_family === true
    || manual.is_supported_family === true
    || ["kta", "market_basket", "heb", "safeway", "unknown"].includes(sourceFamily);
  const isPolicyAllowedUrl = input.is_policy_allowed_url === true
    || manual.is_policy_allowed_url === true
    || triage?.diagnostics?.is_policy_allowed_url === true;
  const isLikelySyntheticFixtureUrl = input.is_likely_synthetic_fixture_url === true
    || manual.is_likely_synthetic_fixture_url === true
    || /synthetic/.test(sourceUrlClassification)
    || /synthetic_fixture/.test(sourceSubmissionStatus);
  const isLikelyPrivateOrAccountUrl = input.is_likely_private_or_account_url === true
    || manual.is_likely_private_or_account_url === true
    || /private_or_account/.test(sourceUrlClassification)
    || /private_or_account/.test(sourceSubmissionStatus)
    || /\b(login|sign-?in|account|profile|checkout|receipt|inbox|cart|order-history|orders|my-account|myaccount|auth)\b/i.test(submittedSourceUrl);

  const hasRequiredLocalityContext = input.has_required_locality_context === true
    || manual.has_required_locality_context === true
    || triage?.locality_signals?.has_required_locality_context === true;
  const hasRequiredStoreContext = input.has_required_store_context === true
    || manual.has_required_store_context === true
    || triage?.locality_signals?.has_required_store_context === true;

  const blockReasons = Array.from(new Set([
    ...(Array.isArray(input.block_reasons) ? input.block_reasons : []),
    ...(Array.isArray(manual.block_reasons) ? manual.block_reasons : []),
    ...(Array.isArray(triage.rejection_reasons) ? triage.rejection_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const warnings = Array.from(new Set([
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...(Array.isArray(manual.warnings) ? manual.warnings : []),
    ...(Array.isArray(triage.warnings) ? triage.warnings : []),
    ...(Array.isArray(ctx.warnings) ? ctx.warnings : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const sourceFamilyDomainMismatch = (() => {
    if (!sourceDomain) return false;
    if (!familyDomains[sourceFamily]) return false;
    return !familyDomains[sourceFamily].some((domain) => sourceDomain === domain || sourceDomain.endsWith(`.${domain}`));
  })();

  const suspiciousNotesPattern = /free\s*money|promo\s*code|login\s*required|click\s*my\s*link|referral|guaranteed\s*discount/i;
  const suspiciousNotes = suspiciousNotesPattern.test(`${userNotes} ${warnings.join(" ")}`);
  const unsupportedSpamDomain = sourceDomain ? /coupon|coupons|promo|dealz|cashback|rebate|referral/.test(sourceDomain) && !isOfficialDomain : false;

  const totalHistory = previousAcceptedCount + previousRejectedCount;
  const overallRejectionRatio = totalHistory > 0 ? (previousRejectedCount / totalHistory) : 0;
  const highOverallRejectionRatio = totalHistory >= 4 && overallRejectionRatio >= 0.75;

  const tooManyRecentSubmissions = recentSubmissionCount >= 12;
  const highRecentRejectedCount = recentRejectedCount >= 6;
  const repeatedDuplicateSubmissions = duplicateForUrl >= 4 || duplicateForUser >= 4 || recentDuplicateCount >= 4;
  const repeatedSpamFlags = recentSpamFlagCount >= 2;
  const lowTrustSubmitter = ["low", "new", "unknown", "untrusted"].includes(submitterTrustLevel);

  const incompatibleLocalityDuplicates = duplicateForUrl >= 3 && warnings.some((warning) => /locality|store_context|store/.test(warning));

  const policySignals = {
    malformed_or_missing_source: malformedOrMissingSource,
    private_or_account_source: isLikelyPrivateOrAccountUrl,
    synthetic_fixture_source: isLikelySyntheticFixtureUrl,
    unsupported_or_spam_domain: unsupportedSpamDomain,
    source_family_domain_mismatch: sourceFamilyDomainMismatch,
    manual_confirmation_failed: /^rejected_/.test(manualConfirmationStatus) || manualConfirmationStatus === "unknown_confirmation_state",
    triage_rejected: /^rejected_/.test(sourceSubmissionStatus),
    policy_not_allowed_url: !isPolicyAllowedUrl,
  };

  const abuseSignals = {
    too_many_recent_submissions: tooManyRecentSubmissions,
    high_recent_rejected_count: highRecentRejectedCount,
    high_overall_rejection_ratio: highOverallRejectionRatio,
    repeated_spam_flags: repeatedSpamFlags,
    suspicious_notes_pattern: suspiciousNotes,
  };

  const duplicateSignals = {
    duplicate_submission_count_for_url: duplicateForUrl,
    duplicate_submission_count_for_user: duplicateForUser,
    submitter_recent_duplicate_count: recentDuplicateCount,
    repeated_duplicate_submissions: repeatedDuplicateSubmissions,
    incompatible_locality_duplicate_pattern: incompatibleLocalityDuplicates,
  };

  const trustSignals = {
    submitter_trust_level: submitterTrustLevel,
    submitter_account_age_days: submitterAccountAgeDays,
    submitter_previous_accepted_count: previousAcceptedCount,
    submitter_previous_rejected_count: previousRejectedCount,
    submitter_recent_submission_count: recentSubmissionCount,
    submitter_recent_rejected_count: recentRejectedCount,
    submitter_recent_spam_flag_count: recentSpamFlagCount,
    low_trust_submitter: lowTrustSubmitter,
    high_overall_rejection_ratio: highOverallRejectionRatio,
  };

  const localitySignals = {
    has_required_locality_context: hasRequiredLocalityContext,
    has_required_store_context: hasRequiredStoreContext,
    locality_context_missing_for_local_source: (sourceFamily === "heb" || sourceFamily === "safeway") && (!hasRequiredLocalityContext || !hasRequiredStoreContext),
  };

  const escalationReasons = [];
  const rejectionReasons = [];
  const requiredBeforeQueueAdmission = [];

  if (malformedOrMissingSource) rejectionReasons.push("malformed_or_missing_source");
  if (isLikelyPrivateOrAccountUrl) rejectionReasons.push("private_or_account_source");
  if (unsupportedSpamDomain) rejectionReasons.push("unsupported_or_spam_domain");
  if (isLikelySyntheticFixtureUrl) rejectionReasons.push("synthetic_fixture_source");
  if (sourceFamilyDomainMismatch) rejectionReasons.push("source_family_domain_mismatch");
  if (policySignals.manual_confirmation_failed) rejectionReasons.push("manual_confirmation_failed");
  if (policySignals.triage_rejected) rejectionReasons.push("triage_rejected_submission");

  if (suspiciousNotes) escalationReasons.push("suspicious_notes_pattern_detected");
  if (tooManyRecentSubmissions) escalationReasons.push("high_submission_volume_detected");
  if (highRecentRejectedCount || highOverallRejectionRatio) escalationReasons.push("high_rejection_pattern_detected");
  if (repeatedDuplicateSubmissions || incompatibleLocalityDuplicates) escalationReasons.push("duplicate_submission_pattern_detected");
  if (repeatedSpamFlags) escalationReasons.push("repeat_spam_flag_pattern_detected");

  if (localitySignals.locality_context_missing_for_local_source) requiredBeforeQueueAdmission.push("complete_locality_and_store_context_contract");
  if (sourceFamilyDomainMismatch) requiredBeforeQueueAdmission.push("resolve_source_family_domain_mapping");
  if (repeatedDuplicateSubmissions) requiredBeforeQueueAdmission.push("complete_duplicate_submission_review");
  if (lowTrustSubmitter || highOverallRejectionRatio || highRecentRejectedCount) requiredBeforeQueueAdmission.push("complete_submitter_trust_review");
  if (policySignals.manual_confirmation_failed) requiredBeforeQueueAdmission.push("manual_confirmation_must_be_confirmed_or_reviewed");
  requiredBeforeQueueAdmission.push("moderation_contract_only_no_network_execution");

  let moderationStatus = "unknown_moderation_state";
  let moderationDecision = "hold_manual_review";

  if (malformedOrMissingSource) {
    moderationStatus = "rejected_malformed_or_missing_source";
    moderationDecision = "reject_submission";
  } else if (isLikelyPrivateOrAccountUrl) {
    moderationStatus = "rejected_private_or_account_source";
    moderationDecision = "reject_submission";
  } else if (unsupportedSpamDomain || sourceFamilyDomainMismatch || !isOfficialDomain || !isSupportedFamily) {
    moderationStatus = "rejected_policy_blocked_source";
    moderationDecision = "reject_submission";
  } else if (isLikelySyntheticFixtureUrl && /^rejected_/.test(sourceSubmissionStatus)) {
    moderationStatus = "rejected_policy_blocked_source";
    moderationDecision = "reject_submission";
  } else if ((repeatedSpamFlags || suspiciousNotes) && (highRecentRejectedCount || highOverallRejectionRatio || lowTrustSubmitter)) {
    moderationStatus = "rejected_abuse_or_spam_risk";
    moderationDecision = "reject_submission";
  } else if (repeatedDuplicateSubmissions || incompatibleLocalityDuplicates) {
    moderationStatus = "hold_for_duplicate_review";
    moderationDecision = "hold_duplicate_review";
  } else if (lowTrustSubmitter || highRecentRejectedCount || highOverallRejectionRatio || tooManyRecentSubmissions) {
    moderationStatus = "hold_for_trust_review";
    moderationDecision = "hold_trust_review";
  } else if (
    manualConfirmationStatus === "requires_manual_review"
    || sourceSubmissionStatus === "requires_manual_review"
    || triageDecision === "queue_for_manual_review"
    || triageDecision === "hold_for_store_context"
    || triageDecision === "hold_for_locality_context"
  ) {
    moderationStatus = "hold_for_manual_review";
    moderationDecision = "hold_manual_review";
  } else if (
    manualConfirmationStatus === "confirmed_for_future_diagnostics"
    && sourceSubmissionStatus === "accepted_for_future_diagnostics_queue"
    && isPolicyAllowedUrl
    && !localitySignals.locality_context_missing_for_local_source
  ) {
    moderationStatus = "allowed_for_queue_admission";
    moderationDecision = "allow_queue_admission";
  }

  if (escalationReasons.length > 0 && moderationDecision !== "reject_submission") {
    moderationDecision = "escalate_reviewer_attention";
  }

  const allowedToContinueToQueue = moderationStatus === "allowed_for_queue_admission";
  const requiresManualReview = moderationStatus === "hold_for_manual_review";
  const requiresTrustReview = moderationStatus === "hold_for_trust_review";
  const requiresDuplicateReview = moderationStatus === "hold_for_duplicate_review";
  const rejectedForAbuseOrPolicy = moderationStatus.startsWith("rejected_");

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    submitted_source_url: submittedSourceUrl || null,
    source_domain: sourceDomain,
    source_family: sourceFamily,
    moderation_status: moderationStatus,
    moderation_decision: moderationDecision,
    allowed_to_continue_to_queue: allowedToContinueToQueue,
    requires_manual_review: requiresManualReview,
    requires_trust_review: requiresTrustReview,
    requires_duplicate_review: requiresDuplicateReview,
    rejected_for_abuse_or_policy: rejectedForAbuseOrPolicy,
    abuse_signals: abuseSignals,
    duplicate_signals: duplicateSignals,
    trust_signals: trustSignals,
    policy_signals: policySignals,
    locality_signals: localitySignals,
    escalation_reasons: Array.from(new Set(escalationReasons)),
    rejection_reasons: Array.from(new Set(rejectionReasons)),
    warnings: Array.from(new Set(warnings)),
    required_before_queue_admission: Array.from(new Set(requiredBeforeQueueAdmission)),
    diagnostics: {
      source_submission_status: sourceSubmissionStatus,
      triage_decision: triageDecision,
      manual_confirmation_status: manualConfirmationStatus,
      source_url_classification: sourceUrlClassification,
      submitted_by_user_id: submittedByUserId,
      submitted_at: submittedAt,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
  };
}

function planShelfProofVerifiedSourceQueueForContract(submissionInput, triageResult, moderationResult, manualConfirmationResult, context) {
  const input = (submissionInput && typeof submissionInput === "object") ? submissionInput : {};
  const triage = (triageResult && typeof triageResult === "object") ? triageResult : {};
  const moderation = (moderationResult && typeof moderationResult === "object") ? moderationResult : {};
  const manual = (manualConfirmationResult && typeof manualConfirmationResult === "object") ? manualConfirmationResult : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const submittedSourceUrl = normalizePlannerLabel(
    input.submitted_source_url || triage.submitted_source_url || moderation.submitted_source_url || manual.source_url || ""
  );
  const sourceDomain = normalizePlannerLabel(
    input.source_domain || triage.source_domain || moderation.source_domain || manual.source_domain || ""
  ).toLowerCase().replace(/^www\./, "") || null;
  const sourceFamily = normalizePlannerLabel(
    input.source_family || triage.source_family || moderation.source_family || manual.source_family || "unknown"
  ).toLowerCase() || "unknown";

  const submittedByUserId = normalizePlannerLabel(input.submitted_by_user_id || "") || null;
  const submittedAt = normalizePlannerLabel(input.submitted_at || "") || null;
  const city = normalizePlannerLabel(input.city || "") || null;
  const state = normalizePlannerLabel(input.state || "") || null;
  const storeName = normalizePlannerLabel(input.store_name || "") || null;
  const merchantName = normalizePlannerLabel(input.merchant_name || "") || null;
  const itemIntentKey = normalizePlannerLabel(input.item_intent_key || "").toLowerCase().replace(/\s+/g, "_") || null;
  const radiusMiles = Number.isFinite(Number(input.radiusMiles ?? input.radius_miles))
    ? Number(input.radiusMiles ?? input.radius_miles)
    : null;

  const sourceSubmissionStatus = normalizePlannerLabel(
    input.source_submission_status || triage.submission_status || moderation.diagnostics?.source_submission_status || "unknown_submission_state"
  ).toLowerCase();
  const triageDecision = normalizePlannerLabel(
    input.triage_decision || triage.triage_decision || moderation.diagnostics?.triage_decision || "queue_for_manual_review"
  ).toLowerCase();
  const moderationStatus = normalizePlannerLabel(
    input.moderation_status || moderation.moderation_status || "unknown_moderation_state"
  ).toLowerCase();
  const moderationDecision = normalizePlannerLabel(
    input.moderation_decision || moderation.moderation_decision || "no_queue_action"
  ).toLowerCase();
  const manualConfirmationStatus = normalizePlannerLabel(
    input.manual_confirmation_status || manual.confirmation_status || moderation.diagnostics?.manual_confirmation_status || triage.diagnostics?.manual_confirmation_status || "unknown_confirmation_state"
  ).toLowerCase();
  const sourceUrlClassification = normalizePlannerLabel(
    input.source_url_classification || manual.source_url_classification || moderation.diagnostics?.source_url_classification || triage.diagnostics?.source_url_classification || "unknown_url_shape"
  ).toLowerCase();

  const isOfficialDomain = input.is_official_domain === true
    || manual.is_official_domain === true
    || moderation.policy_signals?.source_family_domain_mismatch === false
    || triage.diagnostics?.is_official_domain === true;
  const isSupportedFamily = input.is_supported_family === true
    || manual.is_supported_family === true
    || ["kta", "market_basket", "heb", "safeway", "unknown"].includes(sourceFamily);
  const isPolicyAllowedUrl = input.is_policy_allowed_url === true
    || manual.is_policy_allowed_url === true
    || triage.diagnostics?.is_policy_allowed_url === true
    || moderation.policy_signals?.policy_not_allowed_url === false;
  const hasRequiredLocalityContext = input.has_required_locality_context === true
    || manual.has_required_locality_context === true
    || triage.locality_signals?.has_required_locality_context === true
    || moderation.locality_signals?.has_required_locality_context === true;
  const hasRequiredStoreContext = input.has_required_store_context === true
    || manual.has_required_store_context === true
    || triage.locality_signals?.has_required_store_context === true
    || moderation.locality_signals?.has_required_store_context === true;

  const allowedToContinueToQueue = input.allowed_to_continue_to_queue === true || moderation.allowed_to_continue_to_queue === true;
  const acceptedForFutureDiagnosticsQueue = input.accepted_for_future_diagnostics_queue === true || triage.accepted_for_future_diagnostics_queue === true;
  const requiresManualReview = input.requires_manual_review === true
    || moderation.requires_manual_review === true
    || triage.requires_manual_review === true;
  const requiresTrustReview = input.requires_trust_review === true || moderation.requires_trust_review === true;
  const requiresDuplicateReview = input.requires_duplicate_review === true || moderation.requires_duplicate_review === true;
  const rejectedSubmission = input.rejected_submission === true || triage.rejected_submission === true;
  const rejectedForAbuseOrPolicy = input.rejected_for_abuse_or_policy === true || moderation.rejected_for_abuse_or_policy === true;

  const rejectionReasons = Array.from(new Set([
    ...(Array.isArray(input.rejection_reasons) ? input.rejection_reasons : []),
    ...(Array.isArray(triage.rejection_reasons) ? triage.rejection_reasons : []),
    ...(Array.isArray(moderation.rejection_reasons) ? moderation.rejection_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const escalationReasons = Array.from(new Set([
    ...(Array.isArray(input.escalation_reasons) ? input.escalation_reasons : []),
    ...(Array.isArray(moderation.escalation_reasons) ? moderation.escalation_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const warnings = Array.from(new Set([
    ...(Array.isArray(input.warnings) ? input.warnings : []),
    ...(Array.isArray(triage.warnings) ? triage.warnings : []),
    ...(Array.isArray(moderation.warnings) ? moderation.warnings : []),
    ...(Array.isArray(ctx.warnings) ? ctx.warnings : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const duplicateSignals = {
    ...(moderation.duplicate_signals && typeof moderation.duplicate_signals === "object" ? moderation.duplicate_signals : {}),
    ...(input.duplicate_signals && typeof input.duplicate_signals === "object" ? input.duplicate_signals : {}),
  };
  const abuseSignals = {
    ...(moderation.abuse_signals && typeof moderation.abuse_signals === "object" ? moderation.abuse_signals : {}),
    ...(input.abuse_signals && typeof input.abuse_signals === "object" ? input.abuse_signals : {}),
  };
  const trustSignals = {
    ...(moderation.trust_signals && typeof moderation.trust_signals === "object" ? moderation.trust_signals : {}),
    ...(input.trust_signals && typeof input.trust_signals === "object" ? input.trust_signals : {}),
  };
  const localitySignals = {
    ...(moderation.locality_signals && typeof moderation.locality_signals === "object" ? moderation.locality_signals : {}),
    ...(triage.locality_signals && typeof triage.locality_signals === "object" ? triage.locality_signals : {}),
    ...(input.locality_signals && typeof input.locality_signals === "object" ? input.locality_signals : {}),
  };

  const hasEscalationSignal = escalationReasons.length > 0 || moderationDecision === "escalate_reviewer_attention";
  const hasRejectionSignal = rejectedSubmission
    || rejectedForAbuseOrPolicy
    || rejectionReasons.length > 0
    || moderationStatus.startsWith("rejected_")
    || sourceSubmissionStatus.startsWith("rejected_")
    || triageDecision === "reject_submission"
    || manualConfirmationStatus.startsWith("rejected_")
    || sourceUrlClassification === "missing_url"
    || sourceUrlClassification === "malformed_url";

  const hasDuplicateHoldSignal = requiresDuplicateReview
    || moderationStatus === "hold_for_duplicate_review"
    || moderationDecision === "hold_duplicate_review";
  const hasTrustHoldSignal = requiresTrustReview
    || moderationStatus === "hold_for_trust_review"
    || moderationDecision === "hold_trust_review"
    || triageDecision === "hold_for_trust_review";
  const hasManualHoldSignal = requiresManualReview
    || moderationStatus === "hold_for_manual_review"
    || moderationDecision === "hold_manual_review"
    || triageDecision === "queue_for_manual_review"
    || triageDecision === "hold_for_store_context"
    || triageDecision === "hold_for_locality_context"
    || triageDecision === "hold_for_source_family_mapping"
    || manualConfirmationStatus === "requires_manual_review";

  const hasQueueAllowSignal = allowedToContinueToQueue
    || acceptedForFutureDiagnosticsQueue
    || moderationStatus === "allowed_for_queue_admission"
    || moderationDecision === "allow_queue_admission";

  const queueReasons = [];
  const holdReasons = [];
  const requiredBeforeQueueEntry = [];
  const requiredReviewerActions = [];

  if (hasQueueAllowSignal) queueReasons.push("moderation_allows_queue_admission");
  if (acceptedForFutureDiagnosticsQueue) queueReasons.push("triage_marked_future_diagnostics_queue");
  if (isOfficialDomain) queueReasons.push("official_domain_confirmed");
  if (isSupportedFamily) queueReasons.push("supported_source_family_confirmed");
  if (isPolicyAllowedUrl) queueReasons.push("policy_allowed_url_confirmed");

  if (hasManualHoldSignal) holdReasons.push("manual_review_required_before_queue_entry");
  if (hasTrustHoldSignal) holdReasons.push("trust_review_required_before_queue_entry");
  if (hasDuplicateHoldSignal) holdReasons.push("duplicate_review_required_before_queue_entry");
  if (!hasRequiredLocalityContext) holdReasons.push("locality_context_missing_for_queue_entry");
  if (!hasRequiredStoreContext) holdReasons.push("store_context_missing_for_queue_entry");

  if (!hasRequiredLocalityContext) requiredBeforeQueueEntry.push("complete_locality_context_contract");
  if (!hasRequiredStoreContext) requiredBeforeQueueEntry.push("complete_store_context_contract");
  if (!isPolicyAllowedUrl) requiredBeforeQueueEntry.push("confirm_policy_allowance_before_queue_entry");
  if (hasManualHoldSignal) requiredBeforeQueueEntry.push("complete_manual_review_before_queue_entry");
  if (hasTrustHoldSignal) requiredBeforeQueueEntry.push("complete_trust_review_before_queue_entry");
  if (hasDuplicateHoldSignal) requiredBeforeQueueEntry.push("complete_duplicate_review_before_queue_entry");
  requiredBeforeQueueEntry.push("queue_contract_only_no_network_execution");

  if (hasEscalationSignal) requiredReviewerActions.push("review_escalation_reasons_before_any_queue_transition");
  if (hasManualHoldSignal) requiredReviewerActions.push("perform_manual_source_review");
  if (hasTrustHoldSignal) requiredReviewerActions.push("perform_submitter_trust_review");
  if (hasDuplicateHoldSignal) requiredReviewerActions.push("perform_duplicate_source_review");
  if (hasRejectionSignal) requiredReviewerActions.push("confirm_rejection_reason_classification");

  let queueStatus = "unknown_queue_state";
  let queueDecision = "no_queue_action";
  let queuePriority = "unknown";

  if (hasRejectionSignal) {
    queueStatus = "rejected_from_queue";
    queueDecision = "reject_queue_entry";
    queuePriority = "blocked";
  } else if (hasDuplicateHoldSignal) {
    queueStatus = "held_for_duplicate_review";
    queueDecision = "hold_duplicate_review";
    queuePriority = "review_high";
  } else if (hasTrustHoldSignal) {
    queueStatus = "held_for_trust_review";
    queueDecision = "hold_trust_review";
    queuePriority = "review_high";
  } else if (hasManualHoldSignal) {
    queueStatus = "held_for_manual_review";
    queueDecision = "hold_manual_review";
    queuePriority = "review";
  } else if (hasQueueAllowSignal && isPolicyAllowedUrl) {
    queueStatus = "queued_for_future_diagnostics";
    queueDecision = "enqueue_future_diagnostics";
    queuePriority = "normal";
  }

  if (hasEscalationSignal && !hasRejectionSignal) {
    queueStatus = "escalated_for_reviewer_attention";
    queueDecision = "escalate_reviewer_attention";
    queuePriority = "review_urgent";
  }

  const queueEligible = queueStatus === "queued_for_future_diagnostics";
  const shouldEnqueueForFutureDiagnostics = queueDecision === "enqueue_future_diagnostics";
  const shouldHoldForManualReview = queueDecision === "hold_manual_review";
  const shouldHoldForTrustReview = queueDecision === "hold_trust_review";
  const shouldHoldForDuplicateReview = queueDecision === "hold_duplicate_review";
  const shouldRejectFromQueue = queueDecision === "reject_queue_entry";
  const shouldEscalateReviewerAttention = queueDecision === "escalate_reviewer_attention";

  const auditEventsToRecordLater = Array.from(new Set([
    `queue_status:${queueStatus}`,
    `queue_decision:${queueDecision}`,
    `moderation_status:${moderationStatus || "unknown_moderation_state"}`,
    `triage_decision:${triageDecision || "unknown_triage_decision"}`,
    ...(shouldEscalateReviewerAttention ? ["queue_escalation_event"] : []),
    ...(shouldRejectFromQueue ? ["queue_rejection_event"] : []),
    ...(shouldHoldForManualReview ? ["queue_manual_hold_event"] : []),
    ...(shouldHoldForTrustReview ? ["queue_trust_hold_event"] : []),
    ...(shouldHoldForDuplicateReview ? ["queue_duplicate_hold_event"] : []),
    ...(shouldEnqueueForFutureDiagnostics ? ["queue_future_diagnostics_event"] : []),
    "queue_planning_only_no_persistence_event",
  ]));

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    submitted_source_url: submittedSourceUrl || null,
    source_domain: sourceDomain,
    source_family: sourceFamily,
    queue_status: queueStatus,
    queue_decision: queueDecision,
    queue_eligible: queueEligible,
    should_enqueue_for_future_diagnostics: shouldEnqueueForFutureDiagnostics,
    should_hold_for_manual_review: shouldHoldForManualReview,
    should_hold_for_trust_review: shouldHoldForTrustReview,
    should_hold_for_duplicate_review: shouldHoldForDuplicateReview,
    should_reject_from_queue: shouldRejectFromQueue,
    should_escalate_reviewer_attention: shouldEscalateReviewerAttention,
    queue_priority: queuePriority,
    queue_reasons: Array.from(new Set(queueReasons)),
    hold_reasons: Array.from(new Set(holdReasons)),
    rejection_reasons: Array.from(new Set(rejectionReasons)),
    escalation_reasons: Array.from(new Set(escalationReasons)),
    required_before_queue_entry: Array.from(new Set(requiredBeforeQueueEntry)),
    required_reviewer_actions: Array.from(new Set(requiredReviewerActions)),
    audit_events_to_record_later: auditEventsToRecordLater,
    duplicate_signals: duplicateSignals,
    abuse_signals: abuseSignals,
    trust_signals: trustSignals,
    locality_signals: localitySignals,
    warnings: warnings,
    diagnostics: {
      source_submission_status: sourceSubmissionStatus,
      triage_decision: triageDecision,
      moderation_status: moderationStatus,
      moderation_decision: moderationDecision,
      manual_confirmation_status: manualConfirmationStatus,
      source_url_classification: sourceUrlClassification,
      submitted_by_user_id: submittedByUserId,
      submitted_at: submittedAt,
      city,
      state,
      store_name: storeName,
      merchant_name: merchantName,
      item_intent_key: itemIntentKey,
      radius_miles: radiusMiles,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_public_cards_returned: true,
      no_queue_persist_attempted: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
    would_persist_queue_entry: false,
  };
}

function planShelfProofReviewerWorkflowStatusForContract(queueInput, moderationResult, manualConfirmationResult, context) {
  const input = (queueInput && typeof queueInput === "object") ? queueInput : {};
  const moderation = (moderationResult && typeof moderationResult === "object") ? moderationResult : {};
  const manual = (manualConfirmationResult && typeof manualConfirmationResult === "object") ? manualConfirmationResult : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const submittedSourceUrl = normalizePlannerLabel(input.submitted_source_url || moderation.submitted_source_url || manual.source_url || "");
  const sourceDomain = normalizePlannerLabel(input.source_domain || moderation.source_domain || manual.source_domain || "").toLowerCase().replace(/^www\./, "") || null;
  const sourceFamily = normalizePlannerLabel(input.source_family || moderation.source_family || manual.source_family || "unknown").toLowerCase() || "unknown";

  const currentQueueStatus = normalizePlannerLabel(input.queue_status || moderation.queue_status || "unknown_queue_state").toLowerCase();
  const currentQueueDecision = normalizePlannerLabel(input.queue_decision || moderation.queue_decision || "no_queue_action").toLowerCase();
  const queueEligible = input.queue_eligible === true || moderation.queue_eligible === true;
  const shouldEnqueueForFutureDiagnostics = input.should_enqueue_for_future_diagnostics === true || moderation.should_enqueue_for_future_diagnostics === true;
  const shouldHoldForManualReview = input.should_hold_for_manual_review === true || moderation.should_hold_for_manual_review === true;
  const shouldHoldForTrustReview = input.should_hold_for_trust_review === true || moderation.should_hold_for_trust_review === true;
  const shouldHoldForDuplicateReview = input.should_hold_for_duplicate_review === true || moderation.should_hold_for_duplicate_review === true;
  const shouldRejectFromQueue = input.should_reject_from_queue === true || moderation.should_reject_from_queue === true;
  const shouldEscalateReviewerAttention = input.should_escalate_reviewer_attention === true || moderation.should_escalate_reviewer_attention === true;

  const queueReasons = Array.from(new Set([
    ...(Array.isArray(input.queue_reasons) ? input.queue_reasons : []),
    ...(Array.isArray(moderation.queue_reasons) ? moderation.queue_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const holdReasons = Array.from(new Set([
    ...(Array.isArray(input.hold_reasons) ? input.hold_reasons : []),
    ...(Array.isArray(moderation.hold_reasons) ? moderation.hold_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const rejectionReasons = Array.from(new Set([
    ...(Array.isArray(input.rejection_reasons) ? input.rejection_reasons : []),
    ...(Array.isArray(moderation.rejection_reasons) ? moderation.rejection_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const escalationReasons = Array.from(new Set([
    ...(Array.isArray(input.escalation_reasons) ? input.escalation_reasons : []),
    ...(Array.isArray(moderation.escalation_reasons) ? moderation.escalation_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const reviewerRole = normalizePlannerLabel(input.reviewer_role || "").toLowerCase();
  const reviewerAction = normalizePlannerLabel(input.reviewer_action || "").toLowerCase();
  const reviewerNotes = normalizePlannerLabel(input.reviewer_notes || "");
  const reviewerConfidence = normalizePlannerLabel(input.reviewer_confidence || "").toLowerCase();
  const requestedStatusTransition = normalizePlannerLabel(input.requested_status_transition || "").toLowerCase();
  const duplicateResolution = normalizePlannerLabel(input.duplicate_resolution || "").toLowerCase();
  const trustReviewOutcome = normalizePlannerLabel(input.trust_review_outcome || "").toLowerCase();
  const manualReviewOutcome = normalizePlannerLabel(input.manual_review_outcome || "").toLowerCase();
  const sourceFreshnessReviewOutcome = normalizePlannerLabel(input.source_freshness_review_outcome || "").toLowerCase();

  const allowedReviewerActions = [];
  const requiredReviewerActions = Array.from(new Set([
    ...(Array.isArray(input.required_reviewer_actions) ? input.required_reviewer_actions : []),
    ...(Array.isArray(moderation.required_reviewer_actions) ? moderation.required_reviewer_actions : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const requiredBeforeStatusTransition = Array.from(new Set([
    ...(Array.isArray(input.required_before_queue_entry) ? input.required_before_queue_entry : []),
    ...(Array.isArray(moderation.required_before_queue_entry) ? moderation.required_before_queue_entry : []),
    ...(Array.isArray(input.audit_events_to_record_later) ? input.audit_events_to_record_later : []),
    ...(Array.isArray(moderation.audit_events_to_record_later) ? moderation.audit_events_to_record_later : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const hasValidReviewerRole = ["reviewer", "moderator", "lead_reviewer", "admin", "owner"].includes(reviewerRole);
  const notesRequiredForApprovalOrRejection = ["hold_for_manual_review", "hold_for_trust_review", "hold_for_duplicate_review", "review_rejected", "reviewer_escalation_pending", "unknown_review_state"].includes(currentQueueStatus);
  const confidenceRequired = ["hold_for_trust_review", "review_rejected", "reviewer_escalation_pending", "unknown_review_state"].includes(currentQueueStatus);
  const duplicateResolutionRequired = currentQueueStatus === "held_for_duplicate_review";
  const trustReviewRequired = currentQueueStatus === "held_for_trust_review";
  const manualReviewRequired = currentQueueStatus === "held_for_manual_review" || currentQueueStatus === "unknown_queue_state";
  const escalationRequired = currentQueueStatus === "escalated_for_reviewer_attention";

  const currentStatusIsTerminal = currentQueueStatus === "rejected_from_queue" || currentQueueStatus === "review_rejected";
  const statusTransitionAllowed = requestedStatusTransition === ""
    ? false
    : [
      "approve_for_future_diagnostics",
      "reject_source_submission",
      "hold_for_more_context",
      "escalate_to_reviewer",
      "resolve_duplicate",
      "trust_review_required",
      "manual_review_required",
    ].includes(requestedStatusTransition) && !currentStatusIsTerminal;

  const reviewerActionValid = (() => {
    if (!reviewerAction) return false;
    if (requestedStatusTransition && reviewerAction !== requestedStatusTransition) return false;
    if (["approve_for_future_diagnostics", "reject_source_submission"].includes(reviewerAction) && notesRequiredForApprovalOrRejection && !reviewerNotes) return false;
    if (confidenceRequired && !reviewerConfidence) return false;
    if (duplicateResolutionRequired && !duplicateResolution) return false;
    if (reviewerAction === "approve_for_future_diagnostics" && !["reviewer", "moderator", "lead_reviewer", "admin", "owner"].includes(reviewerRole)) return false;
    if (reviewerAction === "reject_source_submission" && !["reviewer", "moderator", "lead_reviewer", "admin", "owner"].includes(reviewerRole)) return false;
    return true;
  })();

  if (currentQueueStatus === "queued_for_future_diagnostics") {
    allowedReviewerActions.push("approve_for_future_diagnostics", "hold_for_more_context", "escalate_to_reviewer");
  } else if (currentQueueStatus === "held_for_manual_review") {
    allowedReviewerActions.push("approve_for_future_diagnostics", "reject_source_submission", "hold_for_more_context", "escalate_to_reviewer");
  } else if (currentQueueStatus === "held_for_trust_review") {
    allowedReviewerActions.push("approve_for_future_diagnostics", "reject_source_submission", "hold_for_more_context", "escalate_to_reviewer", "trust_review_required");
  } else if (currentQueueStatus === "held_for_duplicate_review") {
    allowedReviewerActions.push("resolve_duplicate", "reject_source_submission", "hold_for_more_context");
  } else if (currentQueueStatus === "rejected_from_queue") {
    allowedReviewerActions.push("escalate_to_reviewer");
  } else if (currentQueueStatus === "escalated_for_reviewer_attention") {
    allowedReviewerActions.push("approve_for_future_diagnostics", "reject_source_submission", "hold_for_more_context");
  } else {
    allowedReviewerActions.push("manual_review_required");
  }

  let reviewerWorkflowStatus = "unknown_review_state";
  let reviewerDecision = "unknown_review_decision";
  let nextQueueStatus = currentQueueStatus;

  if (currentQueueStatus === "queued_for_future_diagnostics") {
    reviewerWorkflowStatus = "review_not_required";
    reviewerDecision = "no_review_action_required";
  } else if (currentQueueStatus === "held_for_manual_review") {
    reviewerWorkflowStatus = "manual_review_pending";
    reviewerDecision = "manual_review_required";
  } else if (currentQueueStatus === "held_for_trust_review") {
    reviewerWorkflowStatus = "trust_review_pending";
    reviewerDecision = "trust_review_required";
  } else if (currentQueueStatus === "held_for_duplicate_review") {
    reviewerWorkflowStatus = "duplicate_review_pending";
    reviewerDecision = "resolve_duplicate";
  } else if (currentQueueStatus === "rejected_from_queue") {
    reviewerWorkflowStatus = "review_rejected";
    reviewerDecision = hasValidReviewerRole && reviewerActionValid ? reviewerAction : "no_review_action_required";
  } else if (currentQueueStatus === "escalated_for_reviewer_attention") {
    reviewerWorkflowStatus = "reviewer_escalation_pending";
    reviewerDecision = "escalate_to_reviewer";
  }

  if (reviewerActionValid) {
    if (reviewerAction === "approve_for_future_diagnostics" && hasValidReviewerRole) {
      reviewerWorkflowStatus = "review_approved_for_future_diagnostics";
      reviewerDecision = "approve_for_future_diagnostics";
      nextQueueStatus = "queued_for_future_diagnostics";
    } else if (reviewerAction === "reject_source_submission" && hasValidReviewerRole) {
      reviewerWorkflowStatus = "review_rejected";
      reviewerDecision = "reject_source_submission";
      nextQueueStatus = "rejected_from_queue";
    } else if (reviewerAction === "hold_for_more_context") {
      reviewerWorkflowStatus = "review_returned_for_more_context";
      reviewerDecision = "hold_for_more_context";
      nextQueueStatus = currentQueueStatus;
    } else if (reviewerAction === "escalate_to_reviewer") {
      reviewerWorkflowStatus = "reviewer_escalation_pending";
      reviewerDecision = "escalate_to_reviewer";
      nextQueueStatus = "escalated_for_reviewer_attention";
    } else if (reviewerAction === "resolve_duplicate" && duplicateResolutionRequired) {
      reviewerWorkflowStatus = "review_approved_for_future_diagnostics";
      reviewerDecision = "resolve_duplicate";
      nextQueueStatus = "queued_for_future_diagnostics";
    } else if (reviewerAction === "trust_review_required") {
      reviewerWorkflowStatus = "trust_review_pending";
      reviewerDecision = "trust_review_required";
    } else if (reviewerAction === "manual_review_required") {
      reviewerWorkflowStatus = "manual_review_pending";
      reviewerDecision = "manual_review_required";
    }
  }

  if (currentQueueStatus === "unknown_queue_state" && !reviewerActionValid) {
    reviewerWorkflowStatus = "unknown_review_state";
    reviewerDecision = "unknown_review_decision";
  }

  const statusTransitionAllowedFinal = reviewerActionValid && hasValidReviewerRole && reviewerDecision !== "no_review_action_required";
  const reviewerNotesRequired = notesRequiredForApprovalOrRejection || reviewerAction === "hold_for_more_context" || reviewerAction === "escalate_to_reviewer";
  const reviewerConfidenceRequired = confidenceRequired || reviewerAction === "approve_for_future_diagnostics" || reviewerAction === "reject_source_submission";

  const auditEventsToRecordLater = Array.from(new Set([
    ...(Array.isArray(input.audit_events_to_record_later) ? input.audit_events_to_record_later : []),
    ...(Array.isArray(moderation.audit_events_to_record_later) ? moderation.audit_events_to_record_later : []),
    `reviewer_workflow_status:${reviewerWorkflowStatus}`,
    `reviewer_decision:${reviewerDecision}`,
    `current_queue_status:${currentQueueStatus}`,
    `next_queue_status:${nextQueueStatus}`,
    ...(reviewerActionValid ? ["reviewer_action_valid"] : ["reviewer_action_invalid"]),
    "reviewer_workflow_only_no_persistence_event",
  ]));

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    submitted_source_url: submittedSourceUrl || null,
    source_domain: sourceDomain,
    source_family: sourceFamily,
    reviewer_workflow_status: reviewerWorkflowStatus,
    reviewer_decision: reviewerDecision,
    status_transition_allowed: statusTransitionAllowedFinal,
    current_queue_status: currentQueueStatus,
    next_queue_status: nextQueueStatus,
    allowed_reviewer_actions: Array.from(new Set(allowedReviewerActions)),
    required_reviewer_actions: Array.from(new Set(requiredReviewerActions)),
    reviewer_action_valid: reviewerActionValid,
    reviewer_notes_required: reviewerNotesRequired,
    reviewer_confidence_required: reviewerConfidenceRequired,
    duplicate_resolution_required: duplicateResolutionRequired,
    trust_review_required: trustReviewRequired,
    manual_review_required: manualReviewRequired,
    escalation_required: escalationRequired,
    rejection_reasons: rejectionReasons,
    hold_reasons: holdReasons,
    escalation_reasons: escalationReasons,
    audit_events_to_record_later: auditEventsToRecordLater,
    required_before_status_transition: Array.from(new Set([
      ...(Array.isArray(input.required_before_status_transition) ? input.required_before_status_transition : []),
      ...(Array.isArray(moderation.required_before_status_transition) ? moderation.required_before_status_transition : []),
      ...(reviewerNotesRequired ? ["reviewer_notes_required"] : []),
      ...(reviewerConfidenceRequired ? ["reviewer_confidence_required"] : []),
      ...(duplicateResolutionRequired ? ["duplicate_resolution_required"] : []),
      ...(manualReviewRequired ? ["manual_review_required"] : []),
      ...(trustReviewRequired ? ["trust_review_required"] : []),
      ...(escalationRequired ? ["escalation_required"] : []),
      "reviewer_workflow_only_no_persistence_execution",
    ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean))),
    diagnostics: {
      reviewer_id: normalizePlannerLabel(input.reviewer_id || null) || null,
      reviewer_role: reviewerRole || null,
      reviewer_action: reviewerAction || null,
      reviewer_notes: reviewerNotes || null,
      reviewer_confidence: reviewerConfidence || null,
      requested_status_transition: requestedStatusTransition || null,
      duplicate_resolution: duplicateResolution || null,
      trust_review_outcome: trustReviewOutcome || null,
      manual_review_outcome: manualReviewOutcome || null,
      source_freshness_review_outcome: sourceFreshnessReviewOutcome || null,
      city: normalizePlannerLabel(input.city || "") || null,
      state: normalizePlannerLabel(input.state || "") || null,
      store_name: normalizePlannerLabel(input.store_name || "") || null,
      merchant_name: normalizePlannerLabel(input.merchant_name || "") || null,
      item_intent_key: normalizePlannerLabel(input.item_intent_key || "") || null,
      radius_miles: Number.isFinite(Number(input.radiusMiles)) ? Number(input.radiusMiles) : Number.isFinite(Number(input.radius_miles)) ? Number(input.radius_miles) : null,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_review_persist_attempted: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_persist_review_action: false,
    would_return_public_cards: false,
    no_review_persist_attempted: true,
  };
}

function buildShelfProofReviewerAuditTrailEventForContract(queueInput, reviewerWorkflowResult, context) {
  const input = (queueInput && typeof queueInput === "object") ? queueInput : {};
  const workflow = (reviewerWorkflowResult && typeof reviewerWorkflowResult === "object") ? reviewerWorkflowResult : {};
  const ctx = (context && typeof context === "object") ? context : {};

  const submittedSourceUrl = normalizePlannerLabel(
    input.submitted_source_url || workflow.submitted_source_url || "",
  ) || null;
  const sourceDomain = normalizePlannerLabel(
    input.source_domain || workflow.source_domain || "",
  ).toLowerCase().replace(/^www\./, "") || null;
  const sourceFamily = normalizePlannerLabel(
    input.source_family || workflow.source_family || "unknown",
  ).toLowerCase() || "unknown";

  const reviewerWorkflowStatus = normalizePlannerLabel(
    workflow.reviewer_workflow_status || input.reviewer_workflow_status || "unknown_review_state",
  ).toLowerCase();
  const reviewerDecision = normalizePlannerLabel(
    workflow.reviewer_decision || input.reviewer_decision || "unknown_review_decision",
  ).toLowerCase();
  const reviewerAction = normalizePlannerLabel(
    input.reviewer_action || workflow.reviewer_action || "",
  ).toLowerCase();
  const reviewerRole = normalizePlannerLabel(
    input.reviewer_role || workflow.reviewer_role || "",
  ).toLowerCase();
  const reviewerId = normalizePlannerLabel(
    input.reviewer_id || workflow.reviewer_id || "",
  ) || null;
  const reviewerNotes = normalizePlannerLabel(
    input.reviewer_notes || workflow.reviewer_notes || "",
  );
  const reviewerConfidence = normalizePlannerLabel(
    input.reviewer_confidence || workflow.reviewer_confidence || "",
  ).toLowerCase();
  const duplicateResolution = normalizePlannerLabel(
    input.duplicate_resolution || workflow.duplicate_resolution || "",
  );
  const trustReviewOutcome = normalizePlannerLabel(
    input.trust_review_outcome || workflow.trust_review_outcome || "",
  );
  const manualReviewOutcome = normalizePlannerLabel(
    input.manual_review_outcome || workflow.manual_review_outcome || "",
  );
  const sourceFreshnessReviewOutcome = normalizePlannerLabel(
    input.source_freshness_review_outcome || workflow.source_freshness_review_outcome || "",
  );

  const currentQueueStatus = normalizePlannerLabel(
    workflow.current_queue_status || input.current_queue_status || input.queue_status || "unknown_queue_state",
  ).toLowerCase();
  const nextQueueStatus = normalizePlannerLabel(
    workflow.next_queue_status || input.next_queue_status || currentQueueStatus,
  ).toLowerCase();
  const queueDecision = normalizePlannerLabel(
    input.queue_decision || workflow.queue_decision || "no_queue_action",
  ).toLowerCase();

  const statusTransitionAllowed = workflow.status_transition_allowed === true || input.status_transition_allowed === true;
  const reviewerActionValid = workflow.reviewer_action_valid === true || input.reviewer_action_valid === true;

  const rejectionReasons = Array.from(new Set([
    ...(Array.isArray(input.rejection_reasons) ? input.rejection_reasons : []),
    ...(Array.isArray(workflow.rejection_reasons) ? workflow.rejection_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const holdReasons = Array.from(new Set([
    ...(Array.isArray(input.hold_reasons) ? input.hold_reasons : []),
    ...(Array.isArray(workflow.hold_reasons) ? workflow.hold_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const escalationReasons = Array.from(new Set([
    ...(Array.isArray(input.escalation_reasons) ? input.escalation_reasons : []),
    ...(Array.isArray(workflow.escalation_reasons) ? workflow.escalation_reasons : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const requiredBeforeStatusTransition = Array.from(new Set([
    ...(Array.isArray(input.required_before_status_transition) ? input.required_before_status_transition : []),
    ...(Array.isArray(workflow.required_before_status_transition) ? workflow.required_before_status_transition : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const priorAuditTrail = Array.from(new Set([
    ...(Array.isArray(input.audit_events_to_record_later) ? input.audit_events_to_record_later : []),
    ...(Array.isArray(workflow.audit_events_to_record_later) ? workflow.audit_events_to_record_later : []),
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  let auditEventType = "source_review_unknown_event";
  if (reviewerDecision === "approve_for_future_diagnostics") {
    auditEventType = "source_review_approved";
  } else if (reviewerDecision === "reject_source_submission") {
    auditEventType = "source_review_rejected";
  } else if (reviewerDecision === "escalate_to_reviewer") {
    auditEventType = "source_review_escalated";
  } else if (reviewerDecision === "hold_for_more_context") {
    auditEventType = "source_review_returned_for_context";
  } else if (reviewerDecision === "resolve_duplicate") {
    auditEventType = "source_duplicate_resolved";
  } else if (reviewerDecision === "trust_review_required" || trustReviewOutcome) {
    auditEventType = "source_trust_review_resolved";
  } else if (reviewerDecision === "manual_review_required" || manualReviewOutcome) {
    auditEventType = "source_manual_review_resolved";
  } else if (reviewerDecision === "no_review_action_required" || reviewerWorkflowStatus === "review_not_required") {
    auditEventType = "source_review_no_action";
  }

  const reviewerIdRequired = auditEventType !== "source_review_no_action";
  const reviewerRoleRequired = auditEventType !== "source_review_no_action";
  const reviewerNotesRequired = [
    "source_review_approved",
    "source_review_rejected",
    "source_review_escalated",
    "source_review_returned_for_context",
    "source_duplicate_resolved",
  ].includes(auditEventType);
  const reviewerConfidenceRequired = [
    "source_review_approved",
    "source_review_rejected",
    "source_review_escalated",
    "source_trust_review_resolved",
    "source_manual_review_resolved",
  ].includes(auditEventType);

  const missingAuditFields = [];
  if (reviewerIdRequired && !reviewerId) missingAuditFields.push("reviewer_id");
  if (reviewerRoleRequired && !reviewerRole) missingAuditFields.push("reviewer_role");
  if (reviewerNotesRequired && !reviewerNotes) missingAuditFields.push("reviewer_notes");
  if (reviewerConfidenceRequired && !reviewerConfidence) missingAuditFields.push("reviewer_confidence");
  if (auditEventType === "source_duplicate_resolved" && !duplicateResolution) missingAuditFields.push("duplicate_resolution");
  if (auditEventType === "source_trust_review_resolved" && !trustReviewOutcome) missingAuditFields.push("trust_review_outcome");
  if (auditEventType === "source_manual_review_resolved" && !manualReviewOutcome) missingAuditFields.push("manual_review_outcome");
  if (auditEventType === "source_review_returned_for_context" && requiredBeforeStatusTransition.length === 0) {
    missingAuditFields.push("required_before_status_transition");
  }

  let auditEventStatus = "audit_unknown_state";
  if (auditEventType === "source_review_no_action") {
    auditEventStatus = "audit_no_action_required";
  } else if (auditEventType === "source_review_unknown_event") {
    auditEventStatus = "audit_unknown_state";
  } else if (!reviewerActionValid) {
    auditEventStatus = "audit_blocked_invalid_reviewer_action";
  } else if (!statusTransitionAllowed) {
    auditEventStatus = "audit_blocked_transition_not_allowed";
  } else if (missingAuditFields.length > 0) {
    auditEventStatus = "audit_missing_required_fields";
  } else {
    auditEventStatus = "audit_ready_later_but_not_persisted";
  }

  const auditEventAllowedLater = auditEventStatus === "audit_ready_later_but_not_persisted";

  const immutableEventFields = [
    "submitted_source_url",
    "source_domain",
    "source_family",
    "audit_event_type",
    "audit_event_status",
    "current_queue_status",
    "next_queue_status",
    "reviewer_workflow_status",
    "reviewer_decision",
    "reviewer_id",
    "reviewer_role",
    "reviewer_action",
    "reviewer_notes",
    "reviewer_confidence",
    "status_transition_allowed",
    "reviewer_action_valid",
    "rejection_reasons",
    "hold_reasons",
    "escalation_reasons",
    "required_before_status_transition",
  ];

  const auditReasons = Array.from(new Set([
    `audit_event_type:${auditEventType}`,
    `audit_event_status:${auditEventStatus}`,
    `queue_status:${currentQueueStatus}`,
    `next_queue_status:${nextQueueStatus}`,
    `queue_decision:${queueDecision || "no_queue_action"}`,
    ...(sourceFreshnessReviewOutcome ? [`source_freshness_review_outcome:${sourceFreshnessReviewOutcome.toLowerCase()}`] : []),
    ...priorAuditTrail,
  ].map((entry) => normalizePlannerLabel(entry).toLowerCase()).filter(Boolean)));

  const warnings = Array.from(new Set([
    ...(auditEventStatus === "audit_unknown_state" ? ["audit_unknown_state_requires_manual_confirmation"] : []),
    ...(auditEventStatus === "audit_blocked_transition_not_allowed" ? ["audit_transition_blocked_not_allowed"] : []),
    ...(auditEventStatus === "audit_blocked_invalid_reviewer_action" ? ["audit_invalid_reviewer_action"] : []),
    ...(missingAuditFields.length > 0 ? [`audit_missing_fields:${missingAuditFields.join(",")}`] : []),
    "audit_trail_planning_only_no_persistence",
  ]));

  return {
    schema_version: SHELFPROOF_FIRST_RUN_BASKET_SCHEMA_VERSION,
    submitted_source_url: submittedSourceUrl,
    source_domain: sourceDomain,
    source_family: sourceFamily,
    audit_event_type: auditEventType,
    audit_event_status: auditEventStatus,
    audit_event_allowed_later: auditEventAllowedLater,
    audit_event_persisted: false,
    current_queue_status: currentQueueStatus,
    next_queue_status: nextQueueStatus,
    reviewer_workflow_status: reviewerWorkflowStatus,
    reviewer_decision: reviewerDecision,
    reviewer_id_required: reviewerIdRequired,
    reviewer_role_required: reviewerRoleRequired,
    reviewer_notes_required: reviewerNotesRequired,
    reviewer_confidence_required: reviewerConfidenceRequired,
    reviewer_action_valid: reviewerActionValid,
    status_transition_allowed: statusTransitionAllowed,
    immutable_event_fields: immutableEventFields,
    missing_audit_fields: missingAuditFields,
    audit_reasons: auditReasons,
    rejection_reasons: rejectionReasons,
    hold_reasons: holdReasons,
    escalation_reasons: escalationReasons,
    warnings,
    diagnostics: {
      reviewer_id: reviewerId,
      reviewer_role: reviewerRole || null,
      reviewer_action: reviewerAction || null,
      reviewer_notes: reviewerNotes || null,
      reviewer_confidence: reviewerConfidence || null,
      duplicate_resolution: duplicateResolution || null,
      trust_review_outcome: trustReviewOutcome || null,
      manual_review_outcome: manualReviewOutcome || null,
      source_freshness_review_outcome: sourceFreshnessReviewOutcome || null,
      city: normalizePlannerLabel(input.city || workflow.city || ctx.city || "") || null,
      state: normalizePlannerLabel(input.state || workflow.state || ctx.state || "") || null,
      store_name: normalizePlannerLabel(input.store_name || workflow.store_name || ctx.store_name || "") || null,
      merchant_name: normalizePlannerLabel(input.merchant_name || workflow.merchant_name || ctx.merchant_name || "") || null,
      item_intent_key: normalizePlannerLabel(input.item_intent_key || workflow.item_intent_key || ctx.item_intent_key || "") || null,
      radius_miles: Number.isFinite(Number(input.radiusMiles))
        ? Number(input.radiusMiles)
        : Number.isFinite(Number(input.radius_miles))
          ? Number(input.radius_miles)
          : Number.isFinite(Number(ctx.radiusMiles))
            ? Number(ctx.radiusMiles)
            : null,
      no_fetch_attempted: true,
      no_network_called: true,
      no_api_called: true,
      no_ai_called: true,
      no_cookie_set: true,
      no_cache_write: true,
      no_database_write: true,
      no_audit_persist_attempted: true,
      no_public_cards_returned: true,
      planning_only: true,
    },
    safe_for_public_output: false,
    would_fetch: false,
    would_call_api: false,
    would_call_ai: false,
    would_set_cookies: false,
    would_write_cache: false,
    would_write_database: false,
    would_persist_audit_event: false,
    would_return_public_cards: false,
  };
}
// SHELFPROOF_FIRST_RUN_BASKET_PLANNER_END

function planDealBrainItemIntentStub(
  input: ShelfProofDealIntentPlanningInput,
): ShelfProofDealIntentPlan {
  const rawSearchTerm = normalizeText(input.search_term || "");
  const normalizedSearchTerm = rawSearchTerm.toLowerCase();
  const requestedCategories = (Array.isArray(input.deal_categories) ? input.deal_categories : [])
    .map((item) => normalizeText(item).toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
  const locationLabel = normalizeText(input.location_name || "") || "[location]";

  const detectedItemTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_KEYWORDS
      .filter((entry) => entry.aliases.some((alias) => normalizedSearchTerm.includes(alias.toLowerCase())))
      .map((entry) => entry.intent_key),
  ));

  const detectedCategoryTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_CATEGORY_TERMS
      .filter((term) => normalizedSearchTerm.includes(term))
      .concat(requestedCategories),
  ));

  const detectedBroadIntentTerms = Array.from(new Set(
    DEAL_BRAIN_ITEM_INTENT_STUB_BROAD_TERMS
      .filter((term) => normalizedSearchTerm.includes(term)),
  ));

  const suggestedIntentKeys = detectedItemTerms.slice(0, 8);
  const suggestedQueryTemplates: string[] = [];

  for (const intentKey of suggestedIntentKeys.slice(0, 4)) {
    const phrase = intentKey.replace(/_/g, " ");
    suggestedQueryTemplates.push(`${phrase} deals near ${locationLabel}`);
    suggestedQueryTemplates.push(`${phrase} weekly ad ${locationLabel}`);
    suggestedQueryTemplates.push(`${phrase} sale ${locationLabel}`);
  }

  if (suggestedQueryTemplates.length === 0) {
    for (const categoryTerm of detectedCategoryTerms.slice(0, 3)) {
      suggestedQueryTemplates.push(`${categoryTerm} deals near ${locationLabel}`);
      suggestedQueryTemplates.push(`${categoryTerm} weekly ad ${locationLabel}`);
    }
  }

  const dedupedQueryTemplates = Array.from(new Set(suggestedQueryTemplates)).slice(0, 12);

  let planningMode: ShelfProofDealIntentPlan["planning_mode"] = "none";
  let intentConfidence: ShelfProofDealIntentPlan["intent_confidence"] = "none";
  const warnings: string[] = [];

  if (detectedItemTerms.length > 0) {
    planningMode = "item_intent_detected";
    intentConfidence = detectedItemTerms.length > 1 ? "high" : "medium";
  } else if (detectedCategoryTerms.length > 0 || requestedCategories.length > 0) {
    planningMode = "category_intent_detected";
    intentConfidence = normalizedSearchTerm ? "medium" : "low";
    warnings.push("category_query_should_expand_to_item_intents");
  } else if (normalizedSearchTerm || detectedBroadIntentTerms.length > 0) {
    planningMode = "broad_query_detected";
    intentConfidence = "low";
    warnings.push("broad_query_needs_item_focus");
  } else {
    warnings.push("no_search_or_category_intent_detected");
  }

  if (planningMode !== "item_intent_detected" && !detectedBroadIntentTerms.includes("near me") && normalizedSearchTerm.includes("near me")) {
    detectedBroadIntentTerms.push("near me");
  }

  const detectedIntentTerms = Array.from(new Set([
    ...detectedBroadIntentTerms,
    ...detectedItemTerms,
    ...detectedCategoryTerms,
  ])).slice(0, 20);

  return {
    intent_planning_checked: true,
    raw_search_term: rawSearchTerm || null,
    normalized_search_term: normalizedSearchTerm || null,
    requested_categories: requestedCategories,
    detected_intent_terms: detectedIntentTerms,
    detected_item_terms: detectedItemTerms,
    detected_category_terms: detectedCategoryTerms,
    suggested_intent_keys: suggestedIntentKeys,
    suggested_query_templates: dedupedQueryTemplates,
    intent_confidence: intentConfidence,
    planning_mode: planningMode,
    warnings: Array.from(new Set(warnings)),
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

function summarizeDealBrainItemIntentPlan(
  plan: ShelfProofDealIntentPlan,
): Record<string, unknown> {
  const safePlan: ShelfProofDealIntentPlan = plan || {
    intent_planning_checked: false,
    planning_mode: "none",
    intent_confidence: "none",
    requested_categories: [],
    detected_intent_terms: [],
    detected_item_terms: [],
    detected_category_terms: [],
    suggested_intent_keys: [],
    suggested_query_templates: [],
    warnings: [],
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_call_external_search: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };

  return {
    intent_planning_checked: safePlan.intent_planning_checked,
    planning_mode: safePlan.planning_mode,
    intent_confidence: safePlan.intent_confidence,
    requested_categories: safePlan.requested_categories,
    detected_item_terms: safePlan.detected_item_terms,
    suggested_intent_keys: safePlan.suggested_intent_keys,
    suggested_query_template_count: Array.isArray(safePlan.suggested_query_templates)
      ? safePlan.suggested_query_templates.length
      : 0,
    warnings: safePlan.warnings,
    candidate_count: safePlan.candidate_count,
    extracted_deal_count: safePlan.extracted_deal_count,
    would_call_ai: safePlan.would_call_ai,
    would_call_external_search: safePlan.would_call_external_search,
    would_write_cache: safePlan.would_write_cache,
    would_write_database: safePlan.would_write_database,
    would_return_to_app: safePlan.would_return_to_app,
    safe_for_user_facing_results: safePlan.safe_for_user_facing_results,
  };
}

function buildDisabledDealIntentHelperIntegrationPreview(
  input: ShelfProofDealIntentPlanningInput,
): Record<string, unknown> | null {
  if (SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED !== true) {
    return null;
  }

  const normalizedRow = normalizeDealIntentCatalogRowForPlannerContract({
    intent_key: normalizeText(input.search_term || "") || "disabled_helper_preview",
    display_name: normalizeText(input.search_term || "") || "Disabled Helper Preview",
    category: "runtime_guarded_dry_run",
    subcategory: "contract_preview",
    search_terms: [normalizeText(input.search_term || "") || "disabled helper preview"],
    metadata: {
      source: "disabled_runtime_preview_only",
      runtime_enabled: false,
      dry_run_only: true,
      no_app_payload_change: true,
      no_db_write: true,
      no_cache_write: true,
      no_ai_call: true,
      no_external_search_call: true,
      no_user_facing_deals: true,
      no_purchase_or_redemption_behavior: true,
    },
  });

  const helperSummary = buildCatalogBackedPlannerContractSummary(normalizedRow);
  const safeEmptySafety = buildSafeEmptyDealIntentSafetyContract();
  const helperPreview = {
    ...helperSummary,
    runtime_enabled: false,
    dry_run_only: true,
    would_call_ai: false,
    would_call_external_search: false,
    would_connect_supabase: false,
    would_write_database: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
    would_change_app_payload: false,
    would_execute_purchase_or_redemption: false,
    safety: {
      ...safeEmptySafety,
      runtime_enabled: false,
      dry_run_only: true,
      would_call_ai: false,
      would_call_external_search: false,
      would_write_cache: false,
      would_write_database: false,
      would_return_user_facing_deals: false,
      would_execute_purchase_or_redemption: false,
    },
  };

  assertSafeDealIntentContractShape(helperPreview);
  return helperPreview;
}

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash +=
      (hash << 1) +
      (hash << 4) +
      (hash << 7) +
      (hash << 8) +
      (hash << 24);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function stripHtml(input: string): string {
  return input
    .replace(/<\s*br\s*\/?>/gi, " ")
    .replace(/<\s*\/p\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeCommonHtmlEntities(input: string): string {
  const entityMap: Record<string, string> = {
    nbsp: " ",
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    "#39": "'",
    "#x27": "'",
    "#x2f": "/",
  };

  return String(input || "")
    .replace(/&([a-zA-Z0-9#]+);/g, (_match, token) => {
      const key = String(token || "").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(entityMap, key)) {
        return entityMap[key];
      }

      if (/^#\d+$/.test(key)) {
        const codePoint = Number.parseInt(key.slice(1), 10);
        if (Number.isFinite(codePoint) && codePoint > 0) {
          return String.fromCharCode(codePoint);
        }
      }

      if (/^#x[0-9a-f]+$/.test(key)) {
        const codePoint = Number.parseInt(key.slice(2), 16);
        if (Number.isFinite(codePoint) && codePoint > 0) {
          return String.fromCharCode(codePoint);
        }
      }

      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function deriveBusinessNameFromUrl(urlValue: string): string {
  try {
    const url = new URL(urlValue);
    const host = url.hostname.replace(/^www\./i, "");
    const parts = host.split(".").filter(Boolean);
    if (parts.length === 0) return "Local Deal";
    return parts[0]
      .split(/[-_]/g)
      .filter(Boolean)
      .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
      .join(" ") || "Local Deal";
  } catch {
    return "Local Deal";
  }
}

function parsePriceCandidates(text: string): number[] {
  const matches = [...text.matchAll(/\$\s?([0-9]+(?:\.[0-9]{1,2})?)/g)];
  const values = matches
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value > 0);
  return Array.from(new Set(values)).slice(0, 3);
}

function parseDiscountPercent(text: string): number | undefined {
  const match = text.match(/(\d{1,2})\s?%\s?(off|discount|save)/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value >= 100) return undefined;
  return value;
}

function parseDiscountAmount(text: string): number | undefined {
  const match = text.match(/save\s+\$\s?([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function parseExpiry(text: string): string | undefined {
  const match = text.match(
    /(expires?|valid\s+through|ends?)\s*(on|by|:)?\s*([A-Za-z]{3,9}\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i,
  );
  if (!match) return undefined;
  const parsed = Date.parse(match[3]);
  if (!Number.isFinite(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function inferDealCategory(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/\bgrocery|supermarket|produce|meat|dairy|food\b/.test(lower)) return "grocery";
  if (/\brestaurant|dining|takeout|pizza|burger|cafe\b/.test(lower)) return "restaurant";
  if (/\bservice|cleaning|repair|auto service|salon|spa\b/.test(lower)) return "local_service";
  if (/\bactivity|museum|zoo|theme park|family|event\b/.test(lower)) return "family_activity";
  if (/\bclearance|markdown|closeout\b/.test(lower)) return "clearance";
  if (/\bweekly ad|flyer\b/.test(lower)) return "weekly_ad";
  if (/\bcoupon|promo code|digital coupon\b/.test(lower)) return "coupon";
  return "local_promotion";
}

function inferDealType(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes("bogo") || lower.includes("buy one")) return "bogo";
  if (/%\s*off/.test(lower)) return "percent_off";
  if (lower.includes("save $") || lower.includes("$ off")) return "dollars_off";
  if (lower.includes("coupon")) return "coupon";
  if (lower.includes("clearance") || lower.includes("markdown")) return "clearance";
  if (lower.includes("weekly ad") || lower.includes("flyer")) return "weekly_ad";
  return "promotion";
}

function hasDealLanguage(text: string): boolean {
  const lower = text.toLowerCase();
  return DEAL_KEYWORDS.some((keyword) => lower.includes(keyword));
}

function extractDealLanguageTerms(text: string): string[] {
  const lower = normalizeText(text).toLowerCase();
  if (!lower) return [];
  return DEAL_KEYWORDS.filter((keyword) => keyword && lower.includes(keyword));
}

function expandDealBrainAliasVariants(value: string): string[] {
  const normalized = normalizeText(value).toLowerCase();
  if (!normalized) return [];

  const variants = new Set<string>();
  variants.add(normalized);

  const compact = normalized.replace(/[-_/]+/g, " ").replace(/\s+/g, "").trim();
  if (compact) variants.add(compact);

  const words = normalized.replace(/[-_/]+/g, " ").split(/\s+/g).filter(Boolean);
  if (words.length > 0) {
    variants.add(words.join(" "));
    variants.add(words.join(""));
  }

  if (normalized.endsWith("s") && normalized.length > 3) {
    variants.add(normalized.slice(0, -1));
  } else {
    variants.add(`${normalized}s`);
  }

  if (normalized.includes(" and ")) {
    variants.add(normalized.replace(/\s+and\s+/g, " & "));
    variants.add(normalized.replace(/\s+and\s+/g, " "));
  }

  if (normalized.includes("&")) {
    variants.add(normalized.replace(/\s*&\s*/g, " and "));
  }

  return Array.from(variants).filter(Boolean);
}

function buildDealBrainIntentAliases(intentKey: string, seedAliases: string[]): string[] {
  const hint = DEAL_BRAIN_INTENT_MATCH_HINTS[intentKey] || { aliases: [], category_phrases: [] };
  const allSeeds = [
    ...seedAliases,
    ...hint.aliases,
    ...hint.category_phrases,
  ];

  const expanded = new Set<string>();
  for (const seed of allSeeds) {
    for (const variant of expandDealBrainAliasVariants(seed)) {
      expanded.add(variant);
    }
  }

  return Array.from(expanded).filter(Boolean);
}

function parseSaleAndRegularPrice(text: string): {
  salePrice?: number;
  regularPrice?: number;
  discountAmount?: number;
} {
  const values = parsePriceCandidates(text);
  if (values.length === 0) return {};

  const salePrice = values[0];
  const regularPrice = values.length > 1 && values[1] > salePrice ? values[1] : undefined;
  const discountAmount = regularPrice && regularPrice > salePrice
    ? Number((regularPrice - salePrice).toFixed(2))
    : undefined;

  return {
    salePrice,
    regularPrice,
    discountAmount,
  };
}

function normalizeSerpUrl(value: unknown): string | undefined {
  const urlValue = normalizeText(value);
  if (!urlValue) return undefined;
  if (!/^https?:\/\//i.test(urlValue)) return undefined;
  return urlValue;
}

function dedupeDeals(deals: DealRecord[], limit: number): DealRecord[] {
  const seen = new Set<string>();
  const deduped: DealRecord[] = [];

  for (const deal of deals) {
    if (deduped.length >= limit) break;
    const key = `${deal.source_url || ""}|${deal.display_title}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(deal);
  }

  return deduped;
}

function buildBroadLocalDealQuery(input: {
  locationName: string;
  searchTerm: string;
  dealCategories: string[];
  latitude: number;
  longitude: number;
}): string {
  const { locationName, searchTerm, dealCategories, latitude, longitude } = input;
  const categoryHint = dealCategories.length > 0
    ? `${dealCategories.join(" ")} `
    : "grocery retail restaurant local service family activity event ";

  const locationHint = locationName
    ? `near ${locationName}`
    : `near ${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;

  if (searchTerm) {
    return `${searchTerm} deals coupons discounts promotions ${locationHint}`;
  }

  return `${categoryHint}deals coupons discounts clearance markdown weekly ad flyer digital coupons local promotions community savings ${locationHint}`;
}

function buildCacheKey(input: {
  latitude: number;
  longitude: number;
  radiusMiles: number;
  locationName: string;
  searchTerm: string;
  dealCategories: string[];
}): string {
  const fingerprint = JSON.stringify({
    version: DEAL_DISCOVERY_CACHE_VERSION,
    latitude: Number(input.latitude.toFixed(3)),
    longitude: Number(input.longitude.toFixed(3)),
    radiusMiles: Number(input.radiusMiles.toFixed(1)),
    locationName: input.locationName.toLowerCase(),
    searchTerm: input.searchTerm.toLowerCase(),
    dealCategories: input.dealCategories,
  });
  return `discover_local_deals:${DEAL_DISCOVERY_CACHE_VERSION}:${hashString(fingerprint)}`;
}

async function readDealsCache(cacheKey: string): Promise<DealRecord[] | null> {
  if (!supabase) return null;

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_START", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
  });

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from(CACHE_TABLE)
    .select("deals, expires_at")
    .eq("cache_key", cacheKey)
    .eq("provider", DEAL_SEARCH_PROVIDER)
    .gt("expires_at", nowIso)
    .maybeSingle();

  if (error) {
    console.error("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_ERROR", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      error: error.message,
    });
    return null;
  }

  if (!data) {
    console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_MISS", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      reason: "not_found_or_expired",
    });
    return null;
  }

  const rawDeals = data?.deals;
  if (!Array.isArray(rawDeals)) {
    console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_MISS", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      reason: "invalid_deals_payload",
    });
    return null;
  }

  const deals = rawDeals
    .filter((item) => item && typeof item === "object")
    .map((item) => item as DealRecord);

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_READ_HIT", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
    expires_at: data.expires_at,
  });

  return deals;
}

async function writeDealsCache(
  cacheKey: string,
  input: {
    latitude: number;
    longitude: number;
    radiusMiles: number;
    locationName: string;
    searchTerm: string;
    dealCategories: string[];
    requestQuery: string;
    limit: number;
  },
  deals: DealRecord[],
): Promise<void> {
  if (!supabase) return;

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_START", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
  });

  const expiresAt = new Date(Date.now() + CACHE_TTL_MINUTES * 60 * 1000).toISOString();

  const { error } = await supabase
    .from(CACHE_TABLE)
    .upsert(
      {
        cache_key: cacheKey,
        provider: DEAL_SEARCH_PROVIDER,
        latitude: input.latitude,
        longitude: input.longitude,
        radius_miles: input.radiusMiles,
        location_label: input.locationName || null,
        deals,
        search_metadata: {
          request_query: input.requestQuery,
          search_term: input.searchTerm,
          deal_categories: input.dealCategories,
          limit: input.limit,
          cache_ttl_minutes: CACHE_TTL_MINUTES,
        },
        expires_at: expiresAt,
      },
      { onConflict: "cache_key" },
    );

  if (error) {
    console.error("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_ERROR", {
      cache_key: cacheKey,
      provider: DEAL_SEARCH_PROVIDER,
      error: error.message,
    });
    return;
  }

  console.info("DISCOVER_LOCAL_DEALS_CACHE_DB_WRITE_SUCCESS", {
    cache_key: cacheKey,
    provider: DEAL_SEARCH_PROVIDER,
    deal_count: deals.length,
    expires_at: expiresAt,
  });
}

async function collectShelfProofDealBrainCandidates(
  params: ShelfProofDealBrainCollectorParams,
): Promise<DealBrainSourceFetchResult> {
  const selectedIntents = DEAL_BRAIN_SOURCE_FETCH_INTENT_KEYS
    .map((intentKey) => {
      const fromCatalog = SHELFPROOF_FIRST_RUN_BASKET_INTENT_LOOKUP.get(intentKey) || null;
      const fallback = DEAL_BRAIN_SOURCE_FETCH_FALLBACK_INTENTS[intentKey] || null;
      const aliases = Array.from(new Set([
        normalizeText(fromCatalog?.display_name || fallback?.product_name || intentKey),
        ...(Array.isArray(fromCatalog?.aliases) ? fromCatalog?.aliases : []),
        ...(Array.isArray(fallback?.aliases) ? fallback.aliases : []),
      ].map((value) => normalizeText(value).toLowerCase()).filter(Boolean)));

      const enhancedAliases = buildDealBrainIntentAliases(intentKey, aliases);

      if (enhancedAliases.length === 0) return null;

      return {
        intent_key: normalizeText(fromCatalog?.intent_key || intentKey),
        product_name: normalizeText(fromCatalog?.display_name || fallback?.product_name || intentKey.replace(/_/g, " ")),
        aliases: enhancedAliases,
      };
    })
    .filter((intent): intent is { intent_key: string; product_name: string; aliases: string[] } => Boolean(intent));

  console.info("SERPAPI_DISABLED_CONFIRMED", {
    serpapi_enabled: SERPAPI_ENABLED,
    legacy_provider_disabled: SERPAPI_ENABLED !== true,
    provider: DEAL_SEARCH_PROVIDER,
  });

  console.info("DEAL_BRAIN_SOURCE_FETCH_START", {
    deal_brain_source_fetch_enabled: DEAL_BRAIN_SOURCE_FETCH_ENABLED,
    latitude: params.latitude,
    longitude: params.longitude,
    radius_miles: params.radiusMiles,
    location_name: normalizeText(params.locationName) || null,
    selected_intent_count: selectedIntents.length,
    selected_intent_keys: selectedIntents.map((intent) => intent.intent_key),
    trusted_source_count: Array.isArray(params.trustedSources) ? params.trustedSources.length : 0,
  });

  const requestRecord = params.rawRequest || {};
  const requestSourceArrays = [
    "localSources",
    "local_sources",
    "sourceCandidates",
    "source_candidates",
    "stores",
    "nearbyStores",
    "nearby_stores",
    "followedStores",
    "followed_stores",
  ];
  const storeHintKeys = [
    "stores",
    "nearbyStores",
    "nearby_stores",
    "followedStores",
    "followed_stores",
  ];

  console.info("DEAL_BRAIN_LOCAL_SOURCE_DISCOVERY_START", {
    trusted_source_count: Array.isArray(params.trustedSources) ? params.trustedSources.length : 0,
    request_source_keys: requestSourceArrays,
  });

  const discoveredSources: DealBrainLocalSourceCandidate[] = [];
  const sourceKeySet = new Set<string>();
  const storeNameHints = new Set<string>();
  let requestHintCount = 0;

  const pushDiscoveredSource = (candidate: DealBrainLocalSourceCandidate) => {
    const sourceName = normalizeText(candidate.source_name || candidate.store_name || "").toLowerCase();
    const sourceDomain = normalizeDomainLabel(candidate.source_domain || getHostnameFromUrlSafe(candidate.source_url || candidate.deal_url || ""));
    const sourceUrl = normalizeText(candidate.source_url || candidate.deal_url || "").toLowerCase();
    const key = `${sourceName}|${sourceDomain}|${sourceUrl}`;
    if (!sourceName && !sourceDomain && !sourceUrl) return;
    if (sourceKeySet.has(key)) return;
    sourceKeySet.add(key);
    discoveredSources.push(candidate);
  };

  for (const source of Array.isArray(params.trustedSources) ? params.trustedSources : []) {
    const sourceUrl = safeUrlFromUnknown(source.source_url);
    const sourceDomain = normalizeDomainLabel(source.source_domain || getHostnameFromUrlSafe(sourceUrl));
    const sourceName = normalizeText(source.source_name || source.store_name || source.brand_name || source.store_chain || "Local store");

    const localRelevanceType = normalizeText(source.source_scope).toLowerCase() === "specific_store"
      ? "local_store_deal"
      : "online_but_locally_usable";

    pushDiscoveredSource({
      source_name: sourceName,
      store_name: normalizeText(source.store_name || sourceName || "Store"),
      source_url: sourceUrl,
      deal_url: null,
      source_domain: sourceDomain || null,
      city: normalizeText(source.city || "") || null,
      state: normalizeText(source.state || "") || null,
      distance_miles: null,
      radius_verified: false,
      local_relevance_type: localRelevanceType as LocalRelevanceType,
      discovery_origin: "trusted_source_registry",
    });
  }

  for (const key of requestSourceArrays) {
    const rawArray = requestRecord[key];
    if (!Array.isArray(rawArray)) continue;
    requestHintCount += rawArray.length;

    for (const row of rawArray) {
      if (typeof row === "string") {
        const sourceName = normalizeText(row);
        if (!sourceName) continue;
        if (storeHintKeys.includes(key)) {
          storeNameHints.add(sourceName);
        }
        pushDiscoveredSource({
          source_name: sourceName,
          store_name: sourceName,
          source_url: null,
          deal_url: null,
          source_domain: null,
          city: null,
          state: null,
          distance_miles: null,
          radius_verified: false,
          local_relevance_type: "online_but_locally_usable",
          discovery_origin: `request:${key}`,
        });
        continue;
      }

      const rowRecord = toObjectRecord(row);
      if (!rowRecord) continue;

      const sourceName = normalizeText(
        rowRecord.source_name || rowRecord.store_name || rowRecord.merchant_name || rowRecord.business_name || rowRecord.name,
      );
      const storeName = normalizeText(rowRecord.store_name || sourceName);
      const sourceUrl = safeUrlFromUnknown(rowRecord.source_url || rowRecord.website_url || rowRecord.store_url || rowRecord.url);
      const dealUrl = safeUrlFromUnknown(rowRecord.deal_url || rowRecord.weekly_ad_url || rowRecord.promo_url || rowRecord.promotions_url || rowRecord.coupons_url);
      const sourceDomain = normalizeDomainLabel(
        rowRecord.source_domain || rowRecord.domain || getHostnameFromUrlSafe(sourceUrl || dealUrl),
      );
      const distanceMiles = toFiniteNumber(rowRecord.distance_miles || rowRecord.distanceMiles || rowRecord.distance);
      const radiusVerified = rowRecord.radius_verified === true || (distanceMiles !== null && distanceMiles <= params.radiusMiles);

      if (!sourceName && !sourceDomain && !sourceUrl && !dealUrl) continue;

      if (storeHintKeys.includes(key)) {
        if (storeName) storeNameHints.add(storeName);
        else if (sourceName) storeNameHints.add(sourceName);
      }

      pushDiscoveredSource({
        source_name: sourceName || normalizeText(sourceDomain || "Local store"),
        store_name: normalizeText(storeName || sourceName || sourceDomain || "Store"),
        source_url: sourceUrl,
        deal_url: dealUrl,
        source_domain: sourceDomain || null,
        city: normalizeText(rowRecord.city || "") || null,
        state: normalizeText(rowRecord.state || "") || null,
        distance_miles: distanceMiles,
        radius_verified: radiusVerified,
        local_relevance_type: radiusVerified ? "local_store_deal" : "online_but_locally_usable",
        discovery_origin: `request:${key}`,
      });
    }
  }

  for (const storeNameHint of storeNameHints) {
    const inferredCandidate = inferDealBrainSourceCandidateFromStoreHint(storeNameHint);
    pushDiscoveredSource(inferredCandidate);
  }

  const normalizedLocationName = normalizeText(params.locationName);
  const locationContextLabel = normalizedLocationName || `${params.latitude.toFixed(3)}, ${params.longitude.toFixed(3)}`;
  const hasExplicitLocationContext = Boolean(
    normalizedLocationName ||
      (Number.isFinite(params.latitude) && Number.isFinite(params.longitude) && Number.isFinite(params.radiusMiles) && params.radiusMiles > 0),
  );
  const hasRequestSourceHints = requestHintCount > 0;

  const prioritizedDiscoveredSources = [...discoveredSources]
    .sort((left, right) => {
      const leftIsRequest = left.discovery_origin.startsWith("request:");
      const rightIsRequest = right.discovery_origin.startsWith("request:");

      if (hasRequestSourceHints && leftIsRequest !== rightIsRequest) {
        return leftIsRequest ? -1 : 1;
      }

      const leftHasExplicitUrl = Boolean(left.source_url || left.deal_url);
      const rightHasExplicitUrl = Boolean(right.source_url || right.deal_url);
      if (leftHasExplicitUrl !== rightHasExplicitUrl) {
        return leftHasExplicitUrl ? -1 : 1;
      }

      const leftIsLocal = left.local_relevance_type === "local_store_deal";
      const rightIsLocal = right.local_relevance_type === "local_store_deal";
      if (leftIsLocal !== rightIsLocal) {
        return leftIsLocal ? -1 : 1;
      }

      return 0;
    })
    .slice(0, DEAL_BRAIN_SOURCE_FETCH_MAX_SOURCE_COUNT);

  console.info("DEAL_BRAIN_LOCAL_SOURCE_DISCOVERY_RESULT", {
    discovered_source_count: prioritizedDiscoveredSources.length,
    discovered_source_total_count: discoveredSources.length,
    has_explicit_location_context: hasExplicitLocationContext,
    request_priority_enabled: hasRequestSourceHints,
    request_hint_count: requestHintCount,
    store_hint_count: storeNameHints.size,
    source_names: prioritizedDiscoveredSources.map((source) => source.source_name).filter(Boolean).slice(0, 20),
  });

  const candidates: ShelfProofDealBrainCandidate[] = [];
  const summary = {
    discovered_source_count: prioritizedDiscoveredSources.length,
    discovered_source_total_count: discoveredSources.length,
    attempted_fetch_count: 0,
    blocked_count: 0,
    success_count: 0,
    no_match_count: 0,
    source_fetch_failed_count: 0,
    source_discovery_failed_count: 0,
    no_product_match_count: 0,
    deal_language_not_found_count: 0,
    locality_radius_rejected_count: 0,
    rejected_by_domain_mismatch_count: 0,
  };

  const attemptedUrlCountByDomain: Record<string, number> = {};
  const successfulUrlCountByDomain: Record<string, number> = {};
  const noMatchCountByDomain: Record<string, number> = {};
  const failureByDomain: Record<string, number> = {};
  const failureByStatus: Record<string, number> = {};
  const sourceFamilyCounts: Record<string, number> = {};
  const plannedUrlCountByFamily: Record<string, number> = {};
  const attemptedUrlCountByFamily: Record<string, number> = {};
  const successfulUrlCountByFamily: Record<string, number> = {};
  const noMatchCountByFamily: Record<string, number> = {};
  const failureByFamily: Record<string, number> = {};
  const unknownStoreCandidates = new Set<string>();
  const missingWebsiteSourceCandidates = new Set<string>();
  let sourceFamilyMatchCount = 0;
  let sourceFamilyUnmatchedCount = 0;
  const productMatchCountByIntent: Record<string, number> = {};
  const productNoMatchCountByIntent: Record<string, number> = {};
  const matchedTermsByIntent = new Map<string, Set<string>>();
  let dealLanguageMatchCount = 0;
  const dealLanguageTermsFoundSet = new Set<string>();
  const previewTextLengthByDomain: Record<string, number> = {};
  const fetchPreviewAvailableByDomain: Record<string, number> = {};
  const rawContentLengthByDomain: Record<string, number> = {};
  const visibleTextLengthByDomain: Record<string, number> = {};
  const sanitizedPreviewLengthByDomain: Record<string, number> = {};
  const emptyPreviewReasonByDomain: Record<string, Record<string, number>> = {};
  const fetchStageOutcomeByDomain: Record<string, Record<string, number>> = {};
  const parserEmptyCountByDomain: Record<string, number> = {};
  const jsShellCountByDomain: Record<string, number> = {};
  const structuredPayloadFoundByDomain: Record<string, number> = {};
  const structuredPayloadEmptyByDomain: Record<string, number> = {};
  const domainPathFailureSummary: Record<string, Record<string, {
    failure_status_counts: Record<string, number>;
    fetch_stage_outcome_counts: Record<string, number>;
  }>> = {};
  const parserInputQualitySamples: Array<{
    domain: string;
    url_path: string;
    raw_content_length: number;
    visible_text_length: number;
    sanitized_preview_length: number;
    empty_preview_reason: string | null;
    fetch_stage_outcome: DealBrainFetchStageOutcome;
    extracted_script_text_length: number;
    extracted_json_ld_text_length: number;
    extracted_structured_payload_length: number;
    content_type: string | null;
    status_code: number | null;
  }> = [];
  let retryAttemptCount = 0;
  const globallyAttemptedUrlSet = new Set<string>();
  const recordFetchStageOutcome = (
    domain: string | null | undefined,
    urlPath: string | null | undefined,
    outcome: DealBrainFetchStageOutcome,
    failureStatus?: string | null,
  ) => {
    const domainKey = normalizeText(domain) || "unknown_domain";
    incrementNestedCounterMap(fetchStageOutcomeByDomain, domainKey, outcome);
    incrementDomainPathFailureSummary(
      domainPathFailureSummary,
      domainKey,
      urlPath,
      failureStatus || null,
      outcome,
    );
  };

  if (prioritizedDiscoveredSources.length === 0) {
    return {
      candidates,
      diagnostics: {
        ...summary,
        no_nearby_source_candidates: true,
        no_source_urls_discovered: true,
      },
    };
  }

  for (const source of prioritizedDiscoveredSources) {
    if (summary.attempted_fetch_count >= DEAL_BRAIN_SOURCE_FETCH_MAX_ATTEMPTS) break;

    if (Number.isFinite(Number(source.distance_miles)) && Number(source.distance_miles) > params.radiusMiles) {
      summary.locality_radius_rejected_count += 1;
      candidates.push({
        id: `app-deal-${hashString(`${source.source_name}|radius_rejected`)}`,
        intent_key: null,
        product_name: null,
        display_title: `${source.source_name} excluded by radius`,
        display_subtitle: `Source distance exceeded ${params.radiusMiles.toFixed(1)} miles`,
        source_name: source.source_name,
        store_name: source.store_name,
        source_url: source.source_url || source.deal_url || undefined,
        deal_url: source.deal_url || source.source_url || undefined,
        source_domain: source.source_domain || null,
        local_relevance_type: "nonlocal_reject",
        radius_verified: false,
        distance_miles: source.distance_miles,
        status: "needs_confirmation",
        classification: "source_discovery_failed",
        deal_feed_source: "app_identified",
        confidence: 0,
        score: 0,
        reject_reason: "locality_radius_rejected",
        preview_text: null,
        metadata: {
          discovery_origin: source.discovery_origin,
          location_context: locationContextLabel,
        },
      });
      continue;
    }

    const plannedSource = buildDealBrainPlannedUrlsForSource(source);
    incrementCounterMap(sourceFamilyCounts, plannedSource.sourceFamily);
    if (plannedSource.sourceFamilyMatched) {
      sourceFamilyMatchCount += 1;
    } else {
      sourceFamilyUnmatchedCount += 1;
      if (normalizeText(source.store_name || source.source_name)) {
        unknownStoreCandidates.add(normalizeText(source.store_name || source.source_name));
      }
    }

    const expectedDomain = normalizeDomainLabel(
      source.source_domain || getHostnameFromUrlSafe(source.source_url || source.deal_url),
    );
    const plannedUrls = plannedSource.plannedUrls.filter((plannedUrl) => {
      const dedupeKey = normalizeDealBrainPlannedUrl(plannedUrl);
      if (!dedupeKey || globallyAttemptedUrlSet.has(dedupeKey)) return false;
      globallyAttemptedUrlSet.add(dedupeKey);
      return true;
    });
    for (const _plannedUrl of plannedUrls) {
      incrementCounterMap(plannedUrlCountByFamily, plannedSource.sourceFamily);
    }

    console.info("DEAL_BRAIN_SOURCE_URL_PLAN", {
      source_name: source.source_name,
      source_domain: expectedDomain || null,
      source_family: plannedSource.sourceFamily,
      source_family_display_name: plannedSource.sourceFamilyDisplayName,
      source_family_matched: plannedSource.sourceFamilyMatched,
      source_type: plannedSource.sourceType,
      source_family_match_method: plannedSource.familyMatchMethod,
      planned_url_count: plannedUrls.length,
      planned_urls: plannedUrls.slice(0, 12),
      discovery_origin: source.discovery_origin,
    });

    if (plannedUrls.length === 0) {
      summary.source_discovery_failed_count += 1;
      if (plannedSource.missingWebsite) {
        missingWebsiteSourceCandidates.add(normalizeText(source.store_name || source.source_name));
      }

      const sourceDiscoveryRejectReason = plannedSource.missingWebsite
        ? "source_discovery_failed_missing_website"
        : "source_discovery_failed";
      candidates.push({
        id: `app-deal-${hashString(`${source.source_name}|source_discovery_failed`)}`,
        intent_key: null,
        product_name: null,
        display_title: `${source.source_name} source discovery failed`,
        display_subtitle: plannedSource.missingWebsite
          ? "Missing website/source URL for source discovery"
          : "No website or deal URL available to build source fetch plan",
        source_name: source.source_name,
        store_name: source.store_name,
        source_url: undefined,
        deal_url: undefined,
        source_domain: source.source_domain || null,
        local_relevance_type: source.local_relevance_type,
        radius_verified: source.radius_verified,
        distance_miles: source.distance_miles,
        status: "needs_confirmation",
        classification: "source_discovery_failed",
        deal_feed_source: "app_identified",
        confidence: 0,
        score: 0,
        reject_reason: sourceDiscoveryRejectReason,
        preview_text: null,
        metadata: {
          source_family: plannedSource.sourceFamily,
          source_family_display_name: plannedSource.sourceFamilyDisplayName,
          source_family_matched: plannedSource.sourceFamilyMatched,
          discovery_origin: source.discovery_origin,
          location_context: locationContextLabel,
        },
      });
      continue;
    }

    let sourceSucceeded = false;

    for (const plannedUrl of plannedUrls) {
      if (summary.attempted_fetch_count >= DEAL_BRAIN_SOURCE_FETCH_MAX_ATTEMPTS) break;
      summary.attempted_fetch_count += 1;

      const plannedDomain = normalizeDomainLabel(getHostnameFromUrlSafe(plannedUrl));
      const plannedPath = getUrlPathSafe(plannedUrl);
      incrementCounterMap(attemptedUrlCountByDomain, plannedDomain || "unknown_domain");
      incrementCounterMap(attemptedUrlCountByFamily, plannedSource.sourceFamily);
      recordFetchStageOutcome(plannedDomain || "unknown_domain", plannedPath, "connected", null);
      if (!isAllowedDealBrainFetchProbeDomain(plannedUrl)) {
        summary.blocked_count += 1;
        recordFetchStageOutcome(
          plannedDomain || "unknown_domain",
          plannedPath,
          "network_failure",
          "unsafe_or_nonpublic_url",
        );
        console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
          source_name: source.source_name,
          source_url: plannedUrl,
          source_domain: plannedDomain || null,
          reason: "unsafe_or_nonpublic_url",
        });
        continue;
      }

      if (expectedDomain && !isDomainFamilyMatch(plannedDomain, expectedDomain)) {
        summary.blocked_count += 1;
        summary.rejected_by_domain_mismatch_count += 1;
        recordFetchStageOutcome(
          plannedDomain || "unknown_domain",
          plannedPath,
          "redirect_blocked",
          "source_domain_mismatch",
        );
        console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
          source_name: source.source_name,
          source_url: plannedUrl,
          source_domain: plannedDomain || null,
          expected_domain: expectedDomain,
          reason: "source_domain_mismatch",
        });
        continue;
      }

      console.info("DEAL_BRAIN_SOURCE_FETCH_ATTEMPT", {
        source_name: source.source_name,
        source_url: plannedUrl,
        source_domain: plannedDomain || null,
        expected_domain: expectedDomain || null,
      });

      for (let retryIndex = 0; retryIndex <= DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES; retryIndex += 1) {
        const controller = new AbortController();
        const timeoutHandle = setTimeout(
          () => controller.abort("deal_brain_source_fetch_timeout"),
          DEAL_BRAIN_SOURCE_FETCH_TIMEOUT_MS,
        );
        let fetchStageOutcome: DealBrainFetchStageOutcome = "request_sent";
        recordFetchStageOutcome(plannedDomain || "unknown_domain", plannedPath, fetchStageOutcome, null);

        try {
          const response = await fetch(plannedUrl, {
            method: "GET",
            redirect: "follow",
            signal: controller.signal,
            credentials: "omit",
            headers: buildDealBrainFetchHeaders(),
          });

          const finalUrl = normalizeText(response.url || plannedUrl);
          const finalDomain = normalizeDomainLabel(getHostnameFromUrlSafe(finalUrl));
          const contentType = response.headers.get("content-type");
          const contentLength = parseContentLengthSafe(response.headers.get("content-length"));
          const previewDomainKey = finalDomain || plannedDomain || "unknown_domain";
          const urlPath = getUrlPathSafe(finalUrl || plannedUrl);
          fetchStageOutcome = "response_received";
          recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, null);
          fetchStageOutcome = "tls";
          recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, null);

          if (!isAllowedDealBrainFetchProbeDomain(finalUrl)) {
            summary.blocked_count += 1;
            incrementCounterMap(failureByStatus, "redirect_block");
            incrementCounterMap(failureByDomain, previewDomainKey);
            fetchStageOutcome = "redirect_blocked";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, "redirect_block");
            console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              reason: "redirected_to_unsafe_or_nonpublic_url",
              http_status: response.status,
            });
            break;
          }

          if (expectedDomain && !isDomainFamilyMatch(finalDomain, expectedDomain)) {
            summary.blocked_count += 1;
            summary.rejected_by_domain_mismatch_count += 1;
            incrementCounterMap(failureByStatus, "redirect_block");
            incrementCounterMap(failureByDomain, previewDomainKey);
            fetchStageOutcome = "redirect_blocked";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, "redirect_block");
            console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              expected_domain: expectedDomain,
              reason: "redirected_to_unrelated_domain",
              http_status: response.status,
            });
            break;
          }

          if (
            contentLength !== null &&
            contentLength > SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_CONTENT_LENGTH_BYTES
          ) {
            summary.blocked_count += 1;
            incrementCounterMap(failureByDomain, previewDomainKey);
            incrementCounterMap(failureByStatus, "content_length_exceeds_limit");
            fetchStageOutcome = "unsupported_content_type";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, "content_length_exceeds_limit");
            console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              reason: "content_length_exceeds_limit",
              content_length: contentLength,
              max_content_length_bytes: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_CONTENT_LENGTH_BYTES,
            });
            break;
          }

          if (!isDealBrainFetchProbeAllowedContentType(contentType)) {
            summary.blocked_count += 1;
            incrementCounterMap(failureByDomain, previewDomainKey);
            incrementCounterMap(failureByStatus, "unsupported_content_type");
            fetchStageOutcome = "unsupported_content_type";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, "unsupported_content_type");
            console.info("DEAL_BRAIN_SOURCE_FETCH_BLOCKED", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              reason: "unsupported_content_type",
              content_type: contentType,
            });
            break;
          }

          if (!response.ok) {
            const transientHttpStatuses = [408, 425, 429, 500, 502, 503, 504];
            const shouldRetry =
              retryIndex < DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES &&
              transientHttpStatuses.includes(Number(response.status));

            if (shouldRetry) {
              retryAttemptCount += 1;
              await waitForDealBrainRetryBackoff(retryIndex + 1);
              continue;
            }

            const failureStatus = classifyDealBrainFetchFailureStatus(
              response.status,
              null,
              response.type === "opaque" ? "blocked_private_response" : "",
            );
            summary.source_fetch_failed_count += 1;
            incrementCounterMap(failureByDomain, previewDomainKey);
            incrementCounterMap(failureByStatus, failureStatus);
            incrementCounterMap(failureByFamily, plannedSource.sourceFamily);
            fetchStageOutcome = "network_failure";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, failureStatus);
            console.info("DEAL_BRAIN_SOURCE_FETCH_ERROR", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              reason: "http_error",
              http_status: response.status,
              failure_status: failureStatus,
            });

            candidates.push({
              id: `app-deal-${hashString(`${finalUrl}|source_fetch_failed`)}`,
              intent_key: null,
              product_name: null,
              display_title: `${source.source_name} source fetch failed`,
              display_subtitle: `HTTP ${response.status} while fetching source page`,
              source_name: source.source_name,
              store_name: source.store_name,
              source_url: finalUrl,
              deal_url: finalUrl,
              source_domain: finalDomain || null,
              local_relevance_type: source.local_relevance_type,
              radius_verified: source.radius_verified,
              distance_miles: source.distance_miles,
              status: "needs_confirmation",
              classification: "source_fetch_failed",
              deal_feed_source: "app_identified",
              confidence: 0,
              score: 0,
              reject_reason: failureStatus || "source_fetch_failed",
              preview_text: null,
              metadata: {
                http_status: response.status,
                fetch_stage_outcome: fetchStageOutcome,
                failure_status: failureStatus,
                url_path: urlPath,
                source_family: plannedSource.sourceFamily,
                discovery_origin: source.discovery_origin,
              },
            });
            break;
          }

          const bodyPreview = await readDealBrainProbeBodyPreviewSafe(
            response,
            SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_PREVIEW_BYTES,
          );

          const parserInput = buildDealBrainParserInput(normalizeText(bodyPreview.text || ""), previewDomainKey);

          rawContentLengthByDomain[previewDomainKey] = Math.max(
            rawContentLengthByDomain[previewDomainKey] || 0,
            parserInput.rawContentLength,
          );
          visibleTextLengthByDomain[previewDomainKey] = Math.max(
            visibleTextLengthByDomain[previewDomainKey] || 0,
            parserInput.visibleTextLength,
          );
          sanitizedPreviewLengthByDomain[previewDomainKey] = Math.max(
            sanitizedPreviewLengthByDomain[previewDomainKey] || 0,
            parserInput.sanitizedPreviewLength,
          );

          if (parserInput.extractedStructuredPayloadLength > 0) {
            incrementCounterMap(structuredPayloadFoundByDomain, previewDomainKey);
          } else {
            incrementCounterMap(structuredPayloadEmptyByDomain, previewDomainKey);
          }

          if (parserInput.emptyPreviewReason) {
            incrementCounterMap(parserEmptyCountByDomain, previewDomainKey);
          }

          if (parserInput.jsShellPageDetected && parserInput.extractedStructuredPayloadLength === 0) {
            incrementCounterMap(jsShellCountByDomain, previewDomainKey);
          }

          if (parserInput.emptyPreviewReason) {
            incrementNestedCounterMap(emptyPreviewReasonByDomain, previewDomainKey, parserInput.emptyPreviewReason);
            const parserFailureStatus = classifyDealBrainFetchFailureStatus(null, null, parserInput.emptyPreviewReason);
            incrementCounterMap(failureByStatus, parserFailureStatus);

            if (parserInput.blockedShellResponseDetected) {
              fetchStageOutcome = "blocked_shell_response";
            } else if (parserInput.emptyShellResponseDetected) {
              fetchStageOutcome = "empty_shell_response";
            } else if (parserInput.emptyPreviewReason === "empty_response_body") {
              fetchStageOutcome = "empty_shell_response";
            } else {
              fetchStageOutcome = "parsed_visible_text";
            }
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, parserFailureStatus);
          } else if (parserInput.extractedStructuredPayloadLength > 0) {
            fetchStageOutcome = "parsed_structured_payload";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, null);
          } else {
            fetchStageOutcome = "parsed_visible_text";
            recordFetchStageOutcome(previewDomainKey, urlPath, fetchStageOutcome, null);
          }

          if (parserInput.extractedScriptTextLength > 0) {
            recordFetchStageOutcome(previewDomainKey, urlPath, "parsed_embedded_json", null);
          }
          if (parserInput.extractedJsonLdTextLength > 0) {
            recordFetchStageOutcome(previewDomainKey, urlPath, "parsed_json_ld", null);
          }

          parserInputQualitySamples.push({
            domain: previewDomainKey,
            url_path: urlPath,
            raw_content_length: parserInput.rawContentLength,
            visible_text_length: parserInput.visibleTextLength,
            sanitized_preview_length: parserInput.sanitizedPreviewLength,
            empty_preview_reason: parserInput.emptyPreviewReason,
            fetch_stage_outcome: fetchStageOutcome,
            extracted_script_text_length: parserInput.extractedScriptTextLength,
            extracted_json_ld_text_length: parserInput.extractedJsonLdTextLength,
            extracted_structured_payload_length: parserInput.extractedStructuredPayloadLength,
            content_type: normalizeText(contentType) || null,
            status_code: Number.isFinite(Number(response.status)) ? Number(response.status) : null,
          });
          if (parserInputQualitySamples.length > 80) {
            parserInputQualitySamples.shift();
          }

          if (
            parserInput.emptyPreviewReason === "empty_response_body" &&
            retryIndex < DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES
          ) {
            retryAttemptCount += 1;
            await waitForDealBrainRetryBackoff(retryIndex + 1);
            continue;
          }

          const previewText = parserInput.previewText;
          const previewLower = previewText.toLowerCase();
          const hasDealTerms = hasDealLanguage(previewLower);
          const dealLanguageTermsFound = extractDealLanguageTerms(previewLower);
          previewTextLengthByDomain[previewDomainKey] = previewText.length;
          if (previewText.length > 0) {
            incrementCounterMap(fetchPreviewAvailableByDomain, previewDomainKey);
          }
          if (dealLanguageTermsFound.length > 0) {
            dealLanguageMatchCount += 1;
            for (const term of dealLanguageTermsFound) {
              dealLanguageTermsFoundSet.add(term);
            }
          }

          if (!hasDealTerms) {
            summary.deal_language_not_found_count += 1;
          }

          const matchedIntents = selectedIntents
            .map((intent) => {
              const matchedTerms = intent.aliases.filter((term) => term && previewLower.includes(term));
              if (matchedTerms.length === 0) return null;
              return { intent, matchedTerms };
            })
            .filter((item): item is { intent: { intent_key: string; product_name: string; aliases: string[] }; matchedTerms: string[] } => Boolean(item));

          const matchedIntentKeys = new Set(matchedIntents.map((item) => item.intent.intent_key));
          for (const selectedIntent of selectedIntents) {
            if (matchedIntentKeys.has(selectedIntent.intent_key)) continue;
            incrementCounterMap(productNoMatchCountByIntent, selectedIntent.intent_key);
          }

          for (const item of matchedIntents) {
            incrementCounterMap(productMatchCountByIntent, item.intent.intent_key);
            if (!matchedTermsByIntent.has(item.intent.intent_key)) {
              matchedTermsByIntent.set(item.intent.intent_key, new Set<string>());
            }
            const termSet = matchedTermsByIntent.get(item.intent.intent_key);
            if (termSet) {
              for (const term of item.matchedTerms) {
                termSet.add(term);
              }
            }
          }

          if (matchedIntents.length === 0) {
            const noMatchReason = parserInput.emptyPreviewReason ||
              (hasDealTerms ? "no_selected_intent_match" : "deal_language_not_found");
            const parserInputIsEmpty = parserInput.sanitizedPreviewLength === 0;
            const parserInputClassification =
              parserInput.jsShellPageDetected && parserInput.extractedStructuredPayloadLength === 0
                ? "js_shell_no_extractable_payload"
                : "parser_input_empty";
            const candidateClassification = parserInputIsEmpty
              ? parserInputClassification
              : "no_product_match";

            if (candidateClassification === "no_product_match") {
              summary.no_match_count += 1;
              summary.no_product_match_count += 1;
              incrementCounterMap(noMatchCountByDomain, previewDomainKey);
              incrementCounterMap(noMatchCountByFamily, plannedSource.sourceFamily);
            } else {
              summary.source_fetch_failed_count += 1;
              incrementCounterMap(failureByDomain, previewDomainKey);
              incrementCounterMap(failureByFamily, plannedSource.sourceFamily);
              incrementCounterMap(failureByStatus, noMatchReason || "parser_input_empty");
              incrementDomainPathFailureSummary(
                domainPathFailureSummary,
                previewDomainKey,
                urlPath,
                noMatchReason || "parser_input_empty",
                fetchStageOutcome,
              );
            }

            if (parserInput.blockedPrivatePageStyle) {
              incrementCounterMap(failureByStatus, "blocked_private_page_response");
            }

            console.info("DEAL_BRAIN_SOURCE_FETCH_NO_MATCH", {
              source_name: source.source_name,
              source_url: plannedUrl,
              final_url: finalUrl,
              source_domain: finalDomain || null,
              has_deal_terms: hasDealTerms,
              matched_intent_count: 0,
              reject_reason: noMatchReason,
              classification: candidateClassification,
              parser_input_quality: {
                raw_content_length: parserInput.rawContentLength,
                visible_text_length: parserInput.visibleTextLength,
                sanitized_preview_length: parserInput.sanitizedPreviewLength,
                empty_preview_reason: parserInput.emptyPreviewReason,
                js_shell_detected: parserInput.jsShellPageDetected,
              },
            });

            candidates.push({
              id: `app-deal-${hashString(`${finalUrl}|${candidateClassification}`)}`,
              intent_key: null,
              product_name: null,
              display_title: candidateClassification === "no_product_match"
                ? `${source.source_name} has no selected product match`
                : `${source.source_name} parser input unavailable`,
              display_subtitle: candidateClassification === "no_product_match"
                ? (hasDealTerms
                  ? "Deal language found but selected basket products were not matched"
                  : "No selected basket product terms or deal language found")
                : `Parser input empty (${noMatchReason || "parser_input_empty"})`,
              source_name: source.source_name,
              store_name: source.store_name,
              source_url: finalUrl,
              deal_url: finalUrl,
              source_domain: finalDomain || null,
              local_relevance_type: source.local_relevance_type,
              radius_verified: source.radius_verified,
              distance_miles: source.distance_miles,
              status: "needs_confirmation",
              classification: candidateClassification,
              deal_feed_source: "app_identified",
              confidence: 0,
              score: 0,
              reject_reason: noMatchReason,
              preview_text: truncate(previewText, 500),
              metadata: {
                has_deal_language: hasDealTerms,
                matched_intent_count: 0,
                source_family: plannedSource.sourceFamily,
                discovery_origin: source.discovery_origin,
                parser_input_quality: {
                  raw_content_length: parserInput.rawContentLength,
                  visible_text_length: parserInput.visibleTextLength,
                  sanitized_preview_length: parserInput.sanitizedPreviewLength,
                  empty_preview_reason: parserInput.emptyPreviewReason,
                  domain: previewDomainKey,
                  url_path: urlPath,
                  content_type: normalizeText(contentType) || null,
                  status_code: Number(response.status),
                  fetch_stage_outcome: fetchStageOutcome,
                  extracted_script_text_length: parserInput.extractedScriptTextLength,
                  extracted_json_ld_text_length: parserInput.extractedJsonLdTextLength,
                  extracted_structured_payload_length: parserInput.extractedStructuredPayloadLength,
                },
              },
            });
            break;
          }

          const topMatches = matchedIntents
            .sort((a, b) => b.matchedTerms.length - a.matchedTerms.length)
            .slice(0, 3);

          for (const [matchIndex, match] of topMatches.entries()) {
            const likely = hasDealTerms;
            const confidenceBase = likely ? 0.78 : 0.64;
            const confidence = Number(Math.max(0.1, Math.min(0.99, confidenceBase + (match.matchedTerms.length * 0.03))).toFixed(3));
            const score = Number((confidence * 100).toFixed(1));
            const candidateStatus = likely ? "likely_deal_candidate" : "possible_deal_candidate";

            candidates.push({
              id: `app-deal-${hashString(`${finalUrl}|${match.intent.intent_key}|${candidateStatus}|${matchIndex}`)}`,
              intent_key: match.intent.intent_key,
              product_name: match.intent.product_name,
              display_title: `${match.intent.product_name} at ${source.source_name}`,
              display_subtitle: truncate(previewText || `${match.intent.product_name} mention found from ${source.source_name}`, 180),
              title: `${match.intent.product_name} at ${source.source_name}`,
              source_name: source.source_name,
              store_name: source.store_name,
              source_url: finalUrl,
              deal_url: finalUrl,
              source_domain: finalDomain || expectedDomain || null,
              local_relevance_type: source.local_relevance_type,
              radius_verified: source.radius_verified,
              distance_miles: source.distance_miles,
              status: "needs_confirmation",
              classification: candidateStatus,
              deal_feed_source: "app_identified",
              confidence,
              score,
              reject_reason: hasDealTerms ? null : "deal_language_not_found",
              preview_text: truncate(previewText, 500),
              metadata: {
                classification: candidateStatus,
                matched_intent_key: match.intent.intent_key,
                matched_terms: match.matchedTerms,
                has_deal_language: hasDealTerms,
                content_length_bytes: bodyPreview.bytesRead,
                preview_truncated: bodyPreview.truncated,
                source_domain: finalDomain || null,
                location_context: locationContextLabel,
                radius_miles: params.radiusMiles,
                fetch_timeout_ms: DEAL_BRAIN_SOURCE_FETCH_TIMEOUT_MS,
                ai_extraction_enabled: false,
                database_write_enabled: false,
                public_verified_output_enabled: false,
                source_family: plannedSource.sourceFamily,
                source_family_display_name: plannedSource.sourceFamilyDisplayName,
                source_family_match_method: plannedSource.familyMatchMethod,
                source_type: plannedSource.sourceType,
                discovery_origin: source.discovery_origin,
                parser_input_quality: {
                  raw_content_length: parserInput.rawContentLength,
                  visible_text_length: parserInput.visibleTextLength,
                  sanitized_preview_length: parserInput.sanitizedPreviewLength,
                  empty_preview_reason: parserInput.emptyPreviewReason,
                  domain: previewDomainKey,
                  url_path: urlPath,
                  content_type: normalizeText(contentType) || null,
                  status_code: Number(response.status),
                },
              },
            });
          }

          sourceSucceeded = true;
          summary.success_count += 1;
          incrementCounterMap(successfulUrlCountByDomain, previewDomainKey);
          incrementCounterMap(successfulUrlCountByFamily, plannedSource.sourceFamily);
          console.info("DEAL_BRAIN_SOURCE_FETCH_SUCCESS", {
            source_name: source.source_name,
            source_url: plannedUrl,
            final_url: finalUrl,
            source_domain: finalDomain || null,
            has_deal_terms: hasDealTerms,
            matched_intent_count: topMatches.length,
            candidate_count_total: candidates.length,
          });
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const failureStatus = classifyDealBrainFetchFailureStatus(null, error);
          const normalizedMessage = normalizeText(message).toLowerCase();
          const fetchExceptionStage: DealBrainFetchStageOutcome = failureStatus === "timeout" || normalizedMessage.includes("timeout")
            ? "timeout"
            : (failureStatus === "tls_or_certificate_failure" ? "tls" : "network_failure");
          const shouldRetry =
            retryIndex < DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES &&
            shouldRetryDealBrainFailureStatus(failureStatus);

          if (shouldRetry) {
            retryAttemptCount += 1;
            await waitForDealBrainRetryBackoff(retryIndex + 1);
            continue;
          }

          summary.source_fetch_failed_count += 1;
          incrementCounterMap(failureByDomain, plannedDomain || "unknown_domain");
          incrementCounterMap(failureByStatus, failureStatus);
          incrementCounterMap(failureByFamily, plannedSource.sourceFamily);
          recordFetchStageOutcome(plannedDomain || "unknown_domain", plannedPath, fetchExceptionStage, failureStatus);
          console.info("DEAL_BRAIN_SOURCE_FETCH_ERROR", {
            source_name: source.source_name,
            source_url: plannedUrl,
            reason: "request_failed",
            failure_status: failureStatus,
            error: message,
          });

          candidates.push({
            id: `app-deal-${hashString(`${plannedUrl}|source_fetch_failed|${failureStatus}`)}`,
            intent_key: null,
            product_name: null,
            display_title: `${source.source_name} source fetch failed`,
            display_subtitle: `Fetch failed (${failureStatus}) while requesting source page`,
            source_name: source.source_name,
            store_name: source.store_name,
            source_url: plannedUrl,
            deal_url: plannedUrl,
            source_domain: plannedDomain || null,
            local_relevance_type: source.local_relevance_type,
            radius_verified: source.radius_verified,
            distance_miles: source.distance_miles,
            status: "needs_confirmation",
            classification: "source_fetch_failed",
            deal_feed_source: "app_identified",
            confidence: 0,
            score: 0,
            reject_reason: failureStatus || "source_fetch_failed",
            preview_text: null,
            metadata: {
              failure_status: failureStatus,
              fetch_stage_outcome: fetchExceptionStage,
              url_path: plannedPath,
              source_family: plannedSource.sourceFamily,
              discovery_origin: source.discovery_origin,
            },
          });
          break;
        } finally {
          clearTimeout(timeoutHandle);
        }
      }

      if (sourceSucceeded) {
        break;
      }
    }

    if (!sourceSucceeded && plannedUrls.length > 0) {
      // We keep trying other sources; per-source failure details are captured above.
    }
  }

  const diagnostics = {
    ...summary,
    selected_intent_count: selectedIntents.length,
    selected_intent_keys: selectedIntents.map((intent) => intent.intent_key),
    request_sources_optional_hints: true,
    request_source_hints_present: hasRequestSourceHints,
    request_source_hint_count: requestHintCount,
    no_nearby_source_candidates: summary.discovered_source_count === 0,
    no_source_urls_discovered: summary.source_discovery_failed_count >= summary.discovered_source_count && summary.discovered_source_count > 0,
    source_fetch_failed: summary.source_fetch_failed_count > 0,
    no_basket_product_terms_found: summary.no_product_match_count > 0,
    deal_language_not_found: summary.deal_language_not_found_count > 0,
    locality_radius_rejected: summary.locality_radius_rejected_count > 0,
    attempted_url_count_by_domain: attemptedUrlCountByDomain,
    successful_url_count_by_domain: successfulUrlCountByDomain,
    no_match_count_by_domain: noMatchCountByDomain,
    source_family_match_count: sourceFamilyMatchCount,
    source_family_unmatched_count: sourceFamilyUnmatchedCount,
    source_family_counts: sourceFamilyCounts,
    unknown_store_candidates: Array.from(unknownStoreCandidates).slice(0, 50),
    missing_website_source_candidates: Array.from(missingWebsiteSourceCandidates).slice(0, 50),
    planned_url_count_by_family: plannedUrlCountByFamily,
    attempted_url_count_by_family: attemptedUrlCountByFamily,
    successful_url_count_by_family: successfulUrlCountByFamily,
    no_match_count_by_family: noMatchCountByFamily,
    failure_by_family: failureByFamily,
    failure_by_domain: failureByDomain,
    failure_by_status: failureByStatus,
    product_match_count_by_intent: productMatchCountByIntent,
    product_no_match_count_by_intent: productNoMatchCountByIntent,
    matched_terms_by_intent: Array.from(matchedTermsByIntent.entries()).reduce((acc, [intentKey, termSet]) => {
      acc[intentKey] = Array.from(termSet).sort();
      return acc;
    }, {} as Record<string, string[]>),
    deal_language_match_count: dealLanguageMatchCount,
    deal_language_terms_found: Array.from(dealLanguageTermsFoundSet).sort(),
    preview_text_length_by_domain: previewTextLengthByDomain,
    fetch_preview_available_by_domain: fetchPreviewAvailableByDomain,
    raw_content_length_by_domain: rawContentLengthByDomain,
    visible_text_length_by_domain: visibleTextLengthByDomain,
    sanitized_preview_length_by_domain: sanitizedPreviewLengthByDomain,
    empty_preview_reason_by_domain: emptyPreviewReasonByDomain,
    fetch_stage_outcome_by_domain: fetchStageOutcomeByDomain,
    parser_empty_count_by_domain: parserEmptyCountByDomain,
    js_shell_count_by_domain: jsShellCountByDomain,
    structured_payload_found_by_domain: structuredPayloadFoundByDomain,
    structured_payload_empty_by_domain: structuredPayloadEmptyByDomain,
    domain_path_failure_summary: domainPathFailureSummary,
    parser_input_quality_samples: parserInputQualitySamples,
    retry_attempt_count: retryAttemptCount,
    max_source_count: DEAL_BRAIN_SOURCE_FETCH_MAX_SOURCE_COUNT,
    max_url_attempts: DEAL_BRAIN_SOURCE_FETCH_MAX_ATTEMPTS,
    max_retries_per_url: DEAL_BRAIN_SOURCE_FETCH_MAX_RETRIES,
    fetch_timeout_ms: DEAL_BRAIN_SOURCE_FETCH_TIMEOUT_MS,
    max_content_length_bytes: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_CONTENT_LENGTH_BYTES,
  };

  console.info("DEAL_BRAIN_SOURCE_FETCH_SUMMARY", {
    ...diagnostics,
    candidate_count: candidates.length,
  });

  return {
    candidates: candidates.slice(0, Math.max(1, params.limit * 4)),
    diagnostics,
  };
}

function isCommissaryDealSource(source: DealSourceRegistryRow): boolean {
  const commissaryPattern = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i;

  const metadata = source.metadata && typeof source.metadata === "object"
    ? source.metadata
    : null;
  const priorityDomainRaw = metadata
    ? normalizeText((metadata as Record<string, unknown>).priority_domain)
    : "";
  const priorityDomain = priorityDomainRaw.toLowerCase();

  const candidateFields = [
    source.source_name,
    source.brand_name,
    source.store_name,
    source.store_chain,
  ]
    .map((value) => normalizeText(value).toLowerCase())
    .filter(Boolean);

  const hasFieldMatch = candidateFields.some((value) => commissaryPattern.test(value));
  const hasDomainMatch = normalizeText(source.source_domain).toLowerCase().includes("commissaries.com");
  const hasPriorityDomainMatch = priorityDomain === "military_commissary";

  return hasFieldMatch || hasDomainMatch || hasPriorityDomainMatch;
}

function isCommissaryRelevantCategory(category?: string | null, query?: string | null): boolean {
  const categoryText = normalizeText(category).toLowerCase();
  const queryText = normalizeText(query).toLowerCase();
  const combined = `${categoryText} ${queryText}`.trim();

  if (!combined) {
    return true;
  }

  const commissaryRelevantTerms = [
    "all",
    "broad",
    "general",
    "grocery",
    "groceries",
    "food",
    "essentials",
    "household",
    "military",
    "commissary",
    "deca",
    "savings",
    "weekly ad",
    "coupons",
    "local deals",
  ];

  return commissaryRelevantTerms.some((term) => combined.includes(term));
}

function calculateDealBrainDistanceMiles(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const result = calculateDistanceMiles(lat1, lng1, lat2, lng2);
  if (!Number.isFinite(Number(result))) return Number.NaN;
  return Number(result);
}

function createDealBrainSourceIdentityKey(source: DealSourceRegistryRow): string {
  const sourceId = normalizeText(source.id);
  if (sourceId) return sourceId;
  const sourceUrl = normalizeText(source.source_url).toLowerCase();
  if (sourceUrl) return sourceUrl;
  return normalizeText(source.source_name).toLowerCase();
}

function getDealBrainSourceNumericValue(
  source: DealSourceRegistryRow,
  directKeys: string[],
  metadataKeys: string[],
): number | null {
  const sourceRecord = source as unknown as Record<string, unknown>;
  for (const key of directKeys) {
    const value = toFiniteNumber(sourceRecord[key]);
    if (value !== null) return value;
  }

  const metadata = source.metadata && typeof source.metadata === "object"
    ? source.metadata as Record<string, unknown>
    : null;
  if (!metadata) return null;

  for (const key of metadataKeys) {
    const value = toFiniteNumber(metadata[key]);
    if (value !== null) return value;
  }

  return null;
}

function evaluateDealBrainSourceLocalityEligibility(
  source: DealSourceRegistryRow,
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainSourceLocalityEligibility {
  const sourceName = normalizeText(source.source_name);
  const sourceUrl = normalizeText(source.source_url);
  const sourceDomain = normalizeText(source.source_domain) || getHostnameFromUrlSafe(sourceUrl) || null;
  const sourceScope = normalizeText(source.source_scope).toLowerCase();
  const sourceState = normalizeStateNameOrAbbreviation(normalizeText(source.state)) || null;
  const sourceCity = normalizeText(source.city) || null;
  const sourcePlaceId = normalizeText(source.place_id) || null;
  const sourceIdentityKey = createDealBrainSourceIdentityKey(source);
  const requestedLocality = buildRequestedLocalityContext({
    locationName: params.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMiles: params.radiusMiles,
  });
  const requestedLatitude = Number.isFinite(params.latitude) ? Number(params.latitude) : null;
  const requestedLongitude = Number.isFinite(params.longitude) ? Number(params.longitude) : null;
  const requestedRadiusMiles = Number.isFinite(params.radiusMiles) ? Math.max(0, Number(params.radiusMiles)) : null;
  const requestedState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr) || "";

  const sourceLatitude = getDealBrainSourceNumericValue(
    source,
    ["latitude", "lat", "store_latitude", "verified_latitude"],
    ["latitude", "lat", "store_latitude", "verified_latitude"],
  );
  const sourceLongitude = getDealBrainSourceNumericValue(
    source,
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"],
    ["longitude", "lng", "lon", "store_longitude", "verified_longitude"],
  );

  const localityBlockReasons: string[] = [];
  const localityWarnings: string[] = [];

  let computedDistanceMiles: number | null = null;
  let insideRequestedRadius = false;
  let canBeConsideredNearby = false;
  let canBeConsideredLocal = false;
  let requiresStoreLocationResolution = false;
  let requiresRedeemableLocationVerification = false;

  const hasRequestedCoordinates = requestedLatitude !== null && requestedLongitude !== null && requestedRadiusMiles !== null;
  const hasSourceCoordinates = sourceLatitude !== null && sourceLongitude !== null;
  const isCommissarySource = isCommissaryDealSource(source);
  const sourceNameLower = sourceName.toLowerCase();
  const sourceDomainLower = normalizeText(sourceDomain).toLowerCase();
  const isKtaSource = sourceNameLower.includes("kta") || sourceDomainLower.includes("ktasuperstores.com");
  const isOnlineScope = sourceScope === "online";

  if (hasRequestedCoordinates && hasSourceCoordinates) {
    const distance = calculateDealBrainDistanceMiles(
      Number(requestedLatitude),
      Number(requestedLongitude),
      Number(sourceLatitude),
      Number(sourceLongitude),
    );
    if (Number.isFinite(distance)) {
      computedDistanceMiles = Number(distance.toFixed(2));
      if (distance <= Number(requestedRadiusMiles)) {
        insideRequestedRadius = true;
        canBeConsideredNearby = true;
        canBeConsideredLocal = true;
      } else {
        localityBlockReasons.push("source_outside_requested_radius");
        requiresRedeemableLocationVerification = true;
      }
    } else {
      localityBlockReasons.push("unable_to_compute_source_distance");
      requiresStoreLocationResolution = true;
      requiresRedeemableLocationVerification = true;
    }
  } else {
    if (!hasRequestedCoordinates) {
      localityWarnings.push("missing_request_coordinates_for_locality_gate");
    }

    if (["state", "city", "specific_store", "brand_or_chain"].includes(sourceScope)) {
      localityBlockReasons.push("source_coordinates_missing_for_locality_scope");
      requiresStoreLocationResolution = true;
      requiresRedeemableLocationVerification = true;
    }

    if (sourceScope === "national") {
      localityWarnings.push("national_source_not_nearby_without_redeemable_location");
      requiresRedeemableLocationVerification = true;
    }

    if (sourceScope === "online") {
      localityWarnings.push("online_scope_not_nearby_by_default");
    }
  }

  if (sourceScope === "state" && requestedState && sourceState && sourceState !== requestedState) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    localityBlockReasons.push("source_state_mismatch_requested_state");
    requiresRedeemableLocationVerification = true;
  }

  if (sourceScope === "state" && requestedState && sourceState && sourceState === requestedState && !insideRequestedRadius) {
    localityWarnings.push("state_match_without_radius_verification");
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
  }

  if (isKtaSource && !insideRequestedRadius) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
    localityBlockReasons.push("kta_requires_redeemable_location_inside_radius");
    localityWarnings.push("kta_not_nearby_without_verified_redeemable_location");
  }

  if (isCommissarySource && !insideRequestedRadius) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
    requiresStoreLocationResolution = true;
    requiresRedeemableLocationVerification = true;
    localityWarnings.push("commissary_requires_local_store_selection_or_verification");
  }

  if (isOnlineScope) {
    canBeConsideredNearby = false;
    canBeConsideredLocal = false;
  }

  return {
    source_identity_key: sourceIdentityKey,
    source_name: sourceName,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    locality_checked: true,
    requested_latitude: requestedLatitude,
    requested_longitude: requestedLongitude,
    requested_radius_miles: requestedRadiusMiles,
    source_scope: sourceScope || null,
    source_state: sourceState,
    source_city: sourceCity,
    source_place_id: sourcePlaceId,
    source_latitude: sourceLatitude,
    source_longitude: sourceLongitude,
    computed_distance_miles: computedDistanceMiles,
    inside_requested_radius: insideRequestedRadius,
    can_be_considered_nearby: canBeConsideredNearby,
    can_be_considered_local: canBeConsideredLocal,
    requires_store_location_resolution: requiresStoreLocationResolution,
    requires_redeemable_location_verification: requiresRedeemableLocationVerification,
    locality_block_reasons: Array.from(new Set(localityBlockReasons)),
    locality_warnings: Array.from(new Set(localityWarnings)),
    safe_for_preview_parser: true,
    safe_for_controlled_extraction: canBeConsideredLocal && insideRequestedRadius && !requiresRedeemableLocationVerification,
    safe_for_user_facing_results: false,
  };
}

function evaluateDealBrainSourceLocalityEligibilities(
  sources: DealSourceRegistryRow[],
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainSourceLocalityEligibility[] {
  const safeSources = Array.isArray(sources) ? sources : [];
  return safeSources.map((source) => evaluateDealBrainSourceLocalityEligibility(source, params));
}

function summarizeDealBrainSourceLocalityEligibilities(
  eligibilities: ShelfProofDealBrainSourceLocalityEligibility[],
): Record<string, unknown> {
  const safeEligibilities = Array.isArray(eligibilities) ? eligibilities : [];
  const insideRadiusCount = safeEligibilities.filter((item) => item.inside_requested_radius).length;
  const outsideRadiusCount = safeEligibilities.filter((item) =>
    item.computed_distance_miles !== null && !item.inside_requested_radius
  ).length;
  const unresolvedLocationCount = safeEligibilities.filter((item) => item.computed_distance_miles === null).length;
  const requiresStoreLocationResolutionCount = safeEligibilities.filter((item) => item.requires_store_location_resolution).length;
  const requiresRedeemableLocationVerificationCount = safeEligibilities.filter((item) =>
    item.requires_redeemable_location_verification
  ).length;
  const canBeConsideredNearbyCount = safeEligibilities.filter((item) => item.can_be_considered_nearby).length;
  const canBeConsideredLocalCount = safeEligibilities.filter((item) => item.can_be_considered_local).length;
  const ktaSourceCount = safeEligibilities.filter((item) => item.source_name.toLowerCase().includes("kta")).length;
  const ktaNearbyCount = safeEligibilities.filter((item) =>
    item.source_name.toLowerCase().includes("kta") && item.can_be_considered_nearby
  ).length;
  const commissarySourceCount = safeEligibilities.filter((item) =>
    item.source_name.toLowerCase().includes("deca") || item.source_domain?.includes("commissaries.com")
  ).length;
  const commissaryRequiresStoreVerificationCount = safeEligibilities.filter((item) =>
    (item.source_name.toLowerCase().includes("deca") || item.source_domain?.includes("commissaries.com")) &&
    item.requires_store_location_resolution
  ).length;
  const topSources = safeEligibilities.slice(0, 10).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    source_scope: item.source_scope,
    source_state: item.source_state,
    computed_distance_miles: item.computed_distance_miles,
    inside_requested_radius: item.inside_requested_radius,
    can_be_considered_nearby: item.can_be_considered_nearby,
    requires_redeemable_location_verification: item.requires_redeemable_location_verification,
    locality_block_reasons: item.locality_block_reasons,
    locality_warnings: item.locality_warnings,
  }));

  return {
    total_sources_checked: safeEligibilities.length,
    inside_radius_count: insideRadiusCount,
    outside_radius_count: outsideRadiusCount,
    unresolved_location_count: unresolvedLocationCount,
    requires_store_location_resolution_count: requiresStoreLocationResolutionCount,
    requires_redeemable_location_verification_count: requiresRedeemableLocationVerificationCount,
    can_be_considered_nearby_count: canBeConsideredNearbyCount,
    can_be_considered_local_count: canBeConsideredLocalCount,
    kta_source_count: ktaSourceCount,
    kta_nearby_count: ktaNearbyCount,
    commissary_source_count: commissarySourceCount,
    commissary_requires_store_verification_count: commissaryRequiresStoreVerificationCount,
    top_sources: topSources,
  };
}

function selectDealBrainLocalityEligibilitiesForSources(
  sources: DealSourceRegistryRow[],
  eligibilities: ShelfProofDealBrainSourceLocalityEligibility[],
): ShelfProofDealBrainSourceLocalityEligibility[] {
  const safeSources = Array.isArray(sources) ? sources : [];
  const safeEligibilities = Array.isArray(eligibilities) ? eligibilities : [];
  if (safeSources.length === 0 || safeEligibilities.length === 0) {
    return [];
  }

  const sourceIdentityKeys = new Set(safeSources.map((source) => createDealBrainSourceIdentityKey(source)));
  return safeEligibilities.filter((item) => sourceIdentityKeys.has(item.source_identity_key));
}

function filterDealBrainSourcesByLocalityForPlanning(
  trustedSources: DealSourceRegistryRow[],
  localityEligibilities: ShelfProofDealBrainSourceLocalityEligibility[],
  _params: ShelfProofDealBrainCollectorParams,
): {
  eligibleSources: DealSourceRegistryRow[];
  blockedSources: Array<{
    source_name: string;
    source_url: string;
    source_scope?: string | null;
    source_state?: string | null;
    reason: string[];
    can_be_considered_nearby: boolean;
    requires_redeemable_location_verification: boolean;
  }>;
} {
  const safeSources = Array.isArray(trustedSources) ? trustedSources : [];
  const safeEligibilities = Array.isArray(localityEligibilities) ? localityEligibilities : [];

  const localityEligibilityByKey = new Map<string, ShelfProofDealBrainSourceLocalityEligibility>();
  for (const item of safeEligibilities) {
    localityEligibilityByKey.set(item.source_identity_key, item);
  }

  const eligibleSources: DealSourceRegistryRow[] = [];
  const blockedSources: Array<{
    source_name: string;
    source_url: string;
    source_scope?: string | null;
    source_state?: string | null;
    reason: string[];
    can_be_considered_nearby: boolean;
    requires_redeemable_location_verification: boolean;
  }> = [];

  for (const source of safeSources) {
    const sourceIdentityKey = createDealBrainSourceIdentityKey(source);
    const localityEligibility = localityEligibilityByKey.get(sourceIdentityKey) || null;
    const sourceScope = normalizeText(source.source_scope).toLowerCase();
    const sourceName = normalizeText(source.source_name);
    const sourceUrl = normalizeText(source.source_url);
    const sourceState = normalizeStateNameOrAbbreviation(normalizeText(source.state)) || null;
    const isCommissarySource = isCommissaryDealSource(source);
    const isKtaSource = sourceName.toLowerCase().includes("kta") || sourceUrl.toLowerCase().includes("ktasuperstores.com");
    const isNationalOrOnlineScope = sourceScope === "national" || sourceScope === "online";
    const isLocalScope = ["state", "city", "specific_store", "brand_or_chain"].includes(sourceScope);

    const hasVerifiedInRadiusLocation = Boolean(
      localityEligibility &&
      localityEligibility.inside_requested_radius &&
      localityEligibility.can_be_considered_local &&
      !localityEligibility.requires_redeemable_location_verification &&
      !localityEligibility.requires_store_location_resolution,
    );

    if (hasVerifiedInRadiusLocation) {
      eligibleSources.push(source);
      continue;
    }

    const blockReasons = new Set<string>();

    if (!localityEligibility) {
      blockReasons.add("missing_locality_eligibility");
    } else {
      for (const reason of localityEligibility.locality_block_reasons) {
        blockReasons.add(reason);
      }

      if (localityEligibility.requires_redeemable_location_verification) {
        blockReasons.add("requires_redeemable_location_verification");
      }

      if (localityEligibility.requires_store_location_resolution) {
        blockReasons.add("requires_store_location_resolution");
      }

      if (isNationalOrOnlineScope) {
        blockReasons.add("blocked_national_without_redeemable_location");
        blockReasons.add("non_nearby_scope_excluded_from_local_planning");
      }

      if (isLocalScope && !localityEligibility.inside_requested_radius) {
        blockReasons.add("blocked_state_without_in_radius_location");
      }

      if (isCommissarySource && !localityEligibility.inside_requested_radius) {
        blockReasons.add("blocked_commissary_without_local_store");
      }

      if (isKtaSource && !localityEligibility.inside_requested_radius) {
        blockReasons.add("blocked_kta_without_in_radius_redeemable_location");
      }
    }

    blockedSources.push({
      source_name: sourceName,
      source_url: sourceUrl,
      source_scope: sourceScope || null,
      source_state: sourceState,
      reason: Array.from(blockReasons),
      can_be_considered_nearby: localityEligibility?.can_be_considered_nearby ?? false,
      requires_redeemable_location_verification:
        localityEligibility?.requires_redeemable_location_verification ?? true,
    });
  }

  return {
    eligibleSources,
    blockedSources,
  };
}

function summarizeDealBrainLocalityFirstFilter(
  trustedSources: DealSourceRegistryRow[],
  blockedSources: Array<{
    source_name: string;
    source_url: string;
    source_scope?: string | null;
    source_state?: string | null;
    reason: string[];
    can_be_considered_nearby: boolean;
    requires_redeemable_location_verification: boolean;
  }>,
  eligibleSources: DealSourceRegistryRow[],
): Record<string, unknown> {
  const safeTrustedSources = Array.isArray(trustedSources) ? trustedSources : [];
  const safeBlockedSources = Array.isArray(blockedSources) ? blockedSources : [];
  const safeEligibleSources = Array.isArray(eligibleSources) ? eligibleSources : [];

  const blockedKtaCount = safeBlockedSources.filter((item) =>
    item.source_name.toLowerCase().includes("kta") || item.source_url.toLowerCase().includes("ktasuperstores.com")
  ).length;
  const blockedNationalWithoutRedeemableLocationCount = safeBlockedSources.filter((item) =>
    item.reason.includes("blocked_national_without_redeemable_location")
  ).length;
  const blockedStateWithoutInRadiusLocationCount = safeBlockedSources.filter((item) =>
    item.reason.includes("blocked_state_without_in_radius_location")
  ).length;
  const blockedCommissaryWithoutLocalStoreCount = safeBlockedSources.filter((item) =>
    item.reason.includes("blocked_commissary_without_local_store")
  ).length;
  const topBlockedSources = safeBlockedSources.slice(0, 10).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    source_scope: item.source_scope || null,
    source_state: item.source_state || null,
    can_be_considered_nearby: item.can_be_considered_nearby,
    requires_redeemable_location_verification: item.requires_redeemable_location_verification,
    reasons: item.reason,
  }));

  return {
    total_sources_loaded: safeTrustedSources.length,
    locality_eligible_source_count: safeEligibleSources.length,
    locality_blocked_source_count: safeBlockedSources.length,
    blocked_kta_count: blockedKtaCount,
    blocked_national_without_redeemable_location_count: blockedNationalWithoutRedeemableLocationCount,
    blocked_state_without_in_radius_location_count: blockedStateWithoutInRadiusLocationCount,
    blocked_commissary_without_local_store_count: blockedCommissaryWithoutLocalStoreCount,
    top_blocked_sources: topBlockedSources,
  };
}

function planTrustedDealSourcesForDealBrain(
  trustedSources: DealSourceRegistryRow[],
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainSourcePlan[] {
  if (!Array.isArray(trustedSources) || trustedSources.length === 0) {
    return [];
  }

  const requestedLocality = buildRequestedLocalityContext({
    locationName: params.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMiles: params.radiusMiles,
  });

  const requestedCountry = requestedLocality.requested_country ? "US" : "US";
  const requestedState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr || "") || "";
  const requestedCity = normalizeText(requestedLocality.requested_city).toLowerCase();
  const categoryContext = normalizeText(params.dealCategories.join(" "));
  const queryContext = normalizeText(`${params.searchTerm} ${params.locationName}`);
  const commissaryRelevant = isCommissaryRelevantCategory(categoryContext, queryContext);
  const contextText = `${categoryContext} ${queryContext}`.toLowerCase();
  const hasCommissaryContextSignal = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i
    .test(contextText);
  const localityEligibilityMap = new Map<string, ShelfProofDealBrainSourceLocalityEligibility>();
  const safeLocalityEligibilities = Array.isArray(params.trustedSourceLocalityEligibilities)
    ? params.trustedSourceLocalityEligibilities
    : [];
  for (const item of safeLocalityEligibilities) {
    localityEligibilityMap.set(item.source_identity_key, item);
  }

  const weightedPlans = trustedSources.map((source, index) => {
    const reasons: string[] = [];
    const warnings: string[] = [];
    const isActive = source.is_active !== false;
    const crawlAllowed = source.crawl_allowed !== false;
    const isOfficial = source.is_official_source === true;
    const scope = normalizeText(source.source_scope).toLowerCase();
    const sourceType = normalizeText(source.source_type).toLowerCase();
    const sourceCountry = normalizeText(source.country).toUpperCase();
    const sourceState = normalizeStateNameOrAbbreviation(normalizeText(source.state)) || "";
    const sourceCity = normalizeText(source.city).toLowerCase();
    const sourceTrust = Number.isFinite(Number(source.trust_score)) ? Number(source.trust_score) : 0;
    const sourceSuccessCount = Number.isFinite(Number(source.success_count)) ? Number(source.success_count) : 0;
    const sourceFailureCount = Number.isFinite(Number(source.failure_count)) ? Number(source.failure_count) : 0;
    const isCommissary = isCommissaryDealSource(source);
    const localityEligibility = localityEligibilityMap.get(createDealBrainSourceIdentityKey(source));

    let priority = sourceTrust * 100;
    let localityMatch: ShelfProofDealBrainSourcePlan["locality_match"] = "unknown";

    if (isOfficial) {
      priority += 20;
      reasons.push("official_source");
    }

    if (scope === "city") {
      localityMatch = "city";
      if (requestedCity && sourceCity && requestedCity === sourceCity) {
        priority += 22;
        reasons.push("city_scope_match");
      }
    } else if (scope === "state") {
      localityMatch = "state";
      if (requestedState && sourceState && requestedState === sourceState) {
        priority += 20;
        reasons.push("state_scope_match");
      }
    } else if (scope === "national") {
      localityMatch = "national";
      if (!sourceCountry || sourceCountry === requestedCountry) {
        priority += 10;
        reasons.push("national_scope_match");
      }
    } else if (scope === "online") {
      localityMatch = "online";
      priority += 6;
      reasons.push("online_scope_consideration");
    } else if (scope === "brand_or_chain") {
      localityMatch = "brand_or_chain";
      if (normalizeText(source.brand_name) || normalizeText(source.store_chain)) {
        priority += 8;
        reasons.push("brand_or_chain_context_available");
      }
    } else if (scope === "specific_store") {
      localityMatch = "brand_or_chain";
      if (normalizeText(source.store_name) || normalizeText(source.store_chain)) {
        priority += 12;
        reasons.push("specific_store_context_available");
      }
    }

    if (["weekly_ad", "warehouse_savings", "promotion_page", "sale_page", "coupon_page", "restaurant_specials"].includes(sourceType)) {
      priority += 8;
      reasons.push("preferred_source_type");
    }

    if (sourceSuccessCount > 0) {
      priority += Math.min(10, sourceSuccessCount);
      reasons.push("historical_success_signal");
    }

    if (isCommissary) {
      priority += 35;
      reasons.push("commissary_priority_source");

      const metadata = source.metadata && typeof source.metadata === "object"
        ? source.metadata
        : null;
      const priorityDomain = metadata
        ? normalizeText((metadata as Record<string, unknown>).priority_domain).toLowerCase()
        : "";

      if (priorityDomain === "military_commissary") {
        priority += 12;
        reasons.push("military_commissary_registry_match");
      }

      if (commissaryRelevant) {
        priority += 25;
        reasons.push("commissary_relevant_category");
      }

      if (hasCommissaryContextSignal) {
        priority += 20;
        reasons.push("commissary_context_signal");
      }

      reasons.push("requires_local_commissary_store_verification");
    }

    if (localityEligibility) {
      if (localityEligibility.can_be_considered_local) {
        priority += 14;
        reasons.push("locality_eligibility_passed");
      } else {
        priority -= 18;
        reasons.push("locality_eligibility_requires_redeemable_location_verification");
      }

      if (localityEligibility.requires_redeemable_location_verification) {
        warnings.push("source_not_verified_inside_requested_radius");
      }
      if (localityEligibility.requires_store_location_resolution) {
        warnings.push("store_location_resolution_required_before_local_promotion");
      }
      if (!localityEligibility.inside_requested_radius && localityEligibility.computed_distance_miles !== null) {
        warnings.push("source_computed_outside_requested_radius");
      }
    }

    if (source.requires_js) {
      warnings.push("requires_js_rendering");
    }

    if (source.requires_ocr) {
      warnings.push("requires_ocr_processing");
    }

    if (scope === "national") {
      warnings.push("national_source_requires_local_verification");
    }

    if (scope === "online") {
      warnings.push("online_source_requires_local_verification");
    }

    if (sourceTrust < 0.6) {
      warnings.push("low_trust_score");
    }

    if (sourceFailureCount > sourceSuccessCount) {
      warnings.push("failure_rate_exceeds_success");
    }

    if (isCommissary) {
      warnings.push("commissary_store_or_account_context_required");
    }

    let categoryMatch: ShelfProofDealBrainSourcePlan["category_match"] = "unknown";
    if (isCommissary && commissaryRelevant) {
      categoryMatch = "strong";
    } else if (["weekly_ad", "warehouse_savings", "promotion_page", "sale_page", "coupon_page", "restaurant_specials"].includes(sourceType)) {
      categoryMatch = "weak";
    }

    let plannedAction: ShelfProofDealBrainSourcePlan["planned_action"] = "consider";
    if (!isActive || !crawlAllowed) {
      plannedAction = "skip";
      reasons.push("inactive_or_crawl_disallowed");
      priority = -100;
    } else if (
      isCommissary && (commissaryRelevant || hasCommissaryContextSignal)
    ) {
      plannedAction = localityEligibility?.can_be_considered_local ? "preferred" : "consider";
      if (!localityEligibility?.can_be_considered_local) {
        reasons.push("commissary_requires_resolved_local_store_before_preferred");
      }
    } else if (
      isOfficial &&
      (localityMatch === "city" || localityMatch === "state" || priority >= 120) &&
      (localityEligibility?.can_be_considered_local ?? false)
    ) {
      plannedAction = "preferred";
    } else if (
      isOfficial &&
      (localityMatch === "city" || localityMatch === "state") &&
      localityEligibility &&
      !localityEligibility.can_be_considered_local
    ) {
      reasons.push("local_scope_requires_radius_verified_redeemable_location");
    }

    const requiresSpecialHandling = Boolean(
      source.requires_js ||
      source.requires_ocr ||
      isCommissary ||
      scope === "national" ||
      scope === "online",
    );

    const plan: ShelfProofDealBrainSourcePlan = {
      source,
      priority,
      reasons,
      warnings,
      planned_action: plannedAction,
      locality_match: localityMatch,
      category_match: categoryMatch,
      requires_special_handling: requiresSpecialHandling,
      is_commissary_source: isCommissary,
    };

    return {
      plan,
      index,
    };
  });

  return weightedPlans
    .sort((a, b) => {
      if (b.plan.priority !== a.plan.priority) return b.plan.priority - a.plan.priority;
      const aName = normalizeText(a.plan.source.source_name).toLowerCase();
      const bName = normalizeText(b.plan.source.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);
      return a.index - b.index;
    })
    .map((entry) => entry.plan);
}

function summarizeDealBrainSourcePlans(
  plans: ShelfProofDealBrainSourcePlan[],
  localityEligibilities?: ShelfProofDealBrainSourceLocalityEligibility[],
): Record<string, unknown> {
  const safePlans = Array.isArray(plans) ? plans : [];
  const safeLocalities = Array.isArray(localityEligibilities) ? localityEligibilities : [];
  const preferredCount = safePlans.filter((plan) => plan.planned_action === "preferred").length;
  const considerCount = safePlans.filter((plan) => plan.planned_action === "consider").length;
  const skipCount = safePlans.filter((plan) => plan.planned_action === "skip").length;
  const commissarySourceCount = safePlans.filter((plan) => plan.is_commissary_source).length;
  const commissaryPreferredCount = safePlans.filter((plan) => plan.is_commissary_source && plan.planned_action === "preferred")
    .length;
  const requiresJsCount = safePlans.filter((plan) => Boolean(plan.source.requires_js)).length;
  const requiresOcrCount = safePlans.filter((plan) => Boolean(plan.source.requires_ocr)).length;
  const nationalCount = safePlans.filter((plan) => normalizeText(plan.source.source_scope).toLowerCase() === "national").length;
  const stateCount = safePlans.filter((plan) => normalizeText(plan.source.source_scope).toLowerCase() === "state").length;
  const cityCount = safePlans.filter((plan) => normalizeText(plan.source.source_scope).toLowerCase() === "city").length;
  const onlineCount = safePlans.filter((plan) => normalizeText(plan.source.source_scope).toLowerCase() === "online").length;
  const nearbyEligibleCount = safeLocalities.filter((item) => item.can_be_considered_nearby).length;
  const localEligibleCount = safeLocalities.filter((item) => item.can_be_considered_local).length;
  const localityVerificationRequiredCount = safeLocalities.filter((item) => item.requires_redeemable_location_verification)
    .length;

  const sourceTypeCounts = safePlans.reduce<Record<string, number>>((acc, plan) => {
    const sourceType = normalizeText(plan.source.source_type).toLowerCase() || "unknown";
    acc[sourceType] = (acc[sourceType] || 0) + 1;
    return acc;
  }, {});

  const topSources = safePlans.slice(0, 10).map((plan) => ({
    source_name: plan.source.source_name,
    priority: plan.priority,
    planned_action: plan.planned_action,
    is_commissary_source: plan.is_commissary_source,
    warnings: plan.warnings,
  }));

  return {
    total_sources: safePlans.length,
    preferred_count: preferredCount,
    consider_count: considerCount,
    skip_count: skipCount,
    commissary_source_count: commissarySourceCount,
    commissary_preferred_count: commissaryPreferredCount,
    requires_js_count: requiresJsCount,
    requires_ocr_count: requiresOcrCount,
    national_count: nationalCount,
    state_count: stateCount,
    city_count: cityCount,
    online_count: onlineCount,
    nearby_eligible_count: nearbyEligibleCount,
    local_eligible_count: localEligibleCount,
    locality_verification_required_count: localityVerificationRequiredCount,
    source_type_counts: sourceTypeCounts,
    top_sources: topSources,
  };
}

function evaluateDealBrainSourceExecutionGuard(
  plan: ShelfProofDealBrainSourcePlan,
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainExecutionDecision {
  const source = plan.source;
  const requiredVerifications: string[] = [];
  const blockReasons: string[] = [];
  const warnings = [...plan.warnings];
  const isActive = source.is_active !== false;
  const crawlAllowed = source.crawl_allowed !== false;
  const hasSourceUrl = Boolean(normalizeText(source.source_url));
  const isOfficial = source.is_official_source === true;
  const scope = normalizeText(source.source_scope).toLowerCase();
  const sourceType = normalizeText(source.source_type).toLowerCase();
  const extractionMode = normalizeText(source.extraction_mode || "html").toLowerCase();
  const trustScore = Number.isFinite(Number(source.trust_score)) ? Number(source.trust_score) : 0;
  const successCount = Number.isFinite(Number(source.success_count)) ? Number(source.success_count) : 0;
  const failureCount = Number.isFinite(Number(source.failure_count)) ? Number(source.failure_count) : 0;
  const notes = normalizeText(source.notes).toLowerCase();
  const sourceUrl = normalizeText(source.source_url).toLowerCase();
  const sourceName = normalizeText(source.source_name).toLowerCase();
  const isCommissary = plan.is_commissary_source;
  const localityEligibilityMap = new Map<string, ShelfProofDealBrainSourceLocalityEligibility>();
  const safeLocalityEligibilities = Array.isArray(params.trustedSourceLocalityEligibilities)
    ? params.trustedSourceLocalityEligibilities
    : [];
  for (const item of safeLocalityEligibilities) {
    localityEligibilityMap.set(item.source_identity_key, item);
  }
  const localityEligibility = localityEligibilityMap.get(createDealBrainSourceIdentityKey(source)) || null;

  const supportedScopes = ["national", "state", "city", "online", "brand_or_chain", "specific_store"];
  const supportedSourceTypes = [
    "weekly_ad",
    "coupon_page",
    "sale_page",
    "clearance_page",
    "local_ad",
    "warehouse_savings",
    "restaurant_specials",
    "promotion_page",
    "retailer_homepage",
    "other",
  ];
  const supportedExtractionModes = ["html", "text", "pdf", "image", "ocr", "manual", "unknown"];

  if (!isActive) {
    blockReasons.push("inactive_source");
  }
  if (!crawlAllowed) {
    blockReasons.push("crawl_disallowed");
  }
  if (!hasSourceUrl) {
    blockReasons.push("missing_source_url");
  }
  if (plan.planned_action === "skip") {
    blockReasons.push("planner_marked_skip");
  }
  if (!supportedScopes.includes(scope)) {
    blockReasons.push("unsupported_source_scope");
  }
  if (!supportedSourceTypes.includes(sourceType)) {
    blockReasons.push("unsupported_source_type");
  }
  if (!supportedExtractionModes.includes(extractionMode)) {
    blockReasons.push("unsupported_extraction_mode");
  }
  if (trustScore < 0.4 && !isOfficial) {
    blockReasons.push("trust_too_low_and_not_official");
  }

  const mentionsLocationVerification =
    /(location|selected store|local applicability|participating stores|pickup|delivery|warehouse|store context|location-specific|selected commissary)/i
      .test(notes);
  const localityRequired =
    ["national", "state", "city", "online"].includes(scope) ||
    isCommissary ||
    mentionsLocationVerification;
  if (localityRequired) {
    requiredVerifications.push("locality_verification_required");
  }

  const contextText = `${normalizeText(params.locationName)} ${normalizeText(params.searchTerm)} ${normalizeText(params.dealCategories.join(" "))}`
    .toLowerCase();
  const hasCommissaryContextSignal = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i
    .test(contextText);

  const mentionsStoreContext =
    /(selected store|commissary store|warehouse|pickup|delivery|location-specific pricing|store locator|my-store)/i.test(notes) ||
    /(my-store|store-locator|shop\.commissaries\.com\/)/i.test(sourceUrl);
  const storeContextRequired =
    isCommissary ||
    scope === "specific_store" ||
    (scope === "national" && Boolean(normalizeText(source.brand_name) || normalizeText(source.store_chain))) ||
    (Boolean(source.requires_js) && (isCommissary || hasCommissaryContextSignal)) ||
    mentionsStoreContext;
  if (storeContextRequired) {
    requiredVerifications.push("store_context_required");
  }

  const mentionsAccountEligibility = /(coupon|rewards|account|eligibility|membership|login|card)/i.test(notes);
  const isDecaCouponOrRewards =
    sourceName.includes("deca digital coupons") ||
    sourceName.includes("deca rewards card") ||
    sourceType === "coupon_page";
  const hasCommissaryCouponPath =
    sourceUrl.includes("shop.commissaries.com") &&
    (sourceUrl.includes("coupon") || sourceUrl.includes("digital-coupons") || sourceUrl.includes("shop"));
  const isCostcoWarehouseSavings =
    sourceName.includes("costco warehouse savings") ||
    sourceType === "warehouse_savings";
  const accountOrEligibilityContextRequired =
    isDecaCouponOrRewards ||
    mentionsAccountEligibility ||
    hasCommissaryCouponPath ||
    isCostcoWarehouseSavings;
  if (accountOrEligibilityContextRequired) {
    requiredVerifications.push("account_or_eligibility_context_required");
  }

  if (isCommissary) {
    requiredVerifications.push("commissary_requires_local_store_selection");
    requiredVerifications.push("deca_source_requires_local_applicability_verification");
    warnings.push("commissary_source_requires_store_context_before_user_visible_results");
  }
  if (isCommissary && accountOrEligibilityContextRequired) {
    requiredVerifications.push("deca_coupon_or_rewards_requires_eligibility_context");
  }

  if (localityEligibility) {
    if (!localityEligibility.can_be_considered_nearby) {
      warnings.push("source_not_eligible_as_nearby_without_location_resolution");
    }
    if (localityEligibility.requires_redeemable_location_verification) {
      requiredVerifications.push("redeemable_location_verification_required");
      requiredVerifications.push("source_location_must_be_inside_selected_radius");
      warnings.push("source_not_verified_inside_requested_radius");
    }
    if (localityEligibility.requires_store_location_resolution) {
      requiredVerifications.push("store_location_resolution_required");
    }
  }

  if (Boolean(source.requires_js)) {
    warnings.push("requires_js_execution_path");
  }
  if (Boolean(source.requires_ocr)) {
    warnings.push("requires_ocr_execution_path");
  }
  if (scope === "national") {
    warnings.push("national_source_requires_local_applicability_check");
  }
  if (scope === "online") {
    warnings.push("online_scope_not_local_without_verification");
  }
  if (failureCount > successCount) {
    warnings.push("historical_failures_exceed_successes");
  }

  const isBlocked = blockReasons.length > 0;
  const trustAcceptableOrOfficial = trustScore >= 0.6 || isOfficial;
  const safeForFutureFetch =
    !isBlocked &&
    isActive &&
    crawlAllowed &&
    hasSourceUrl &&
    plan.planned_action !== "skip" &&
    trustAcceptableOrOfficial &&
    supportedExtractionModes.includes(extractionMode);

  let executionMode: ShelfProofDealBrainExecutionDecision["execution_mode"] = "blocked";
  if (!isBlocked) {
    if (sourceType === "retailer_homepage" || sourceType === "other") {
      executionMode = "metadata_only";
    } else if (Boolean(source.requires_js)) {
      executionMode = "js_required_later";
    } else if (Boolean(source.requires_ocr) && !Boolean(source.requires_js)) {
      executionMode = "ocr_fetch_later";
    } else if (extractionMode === "html" || extractionMode === "text") {
      executionMode = "html_fetch_later";
    } else {
      executionMode = "manual_review";
    }

    if (!safeForFutureFetch) {
      executionMode = "manual_review";
    }
  }

  return {
    plan,
    can_execute_now: false,
    execution_mode: executionMode,
    required_verifications: Array.from(new Set(requiredVerifications)),
    block_reasons: Array.from(new Set(blockReasons)),
    warnings: Array.from(new Set(warnings)),
    locality_required: localityRequired,
    store_context_required: storeContextRequired,
    account_or_eligibility_context_required: accountOrEligibilityContextRequired,
    safe_for_future_fetch: safeForFutureFetch,
    safe_for_user_facing_results: false,
  };
}

function evaluateDealBrainSourceExecutionGuards(
  plans: ShelfProofDealBrainSourcePlan[],
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainExecutionDecision[] {
  const safePlans = Array.isArray(plans) ? plans : [];
  const commissaryRelevant = isCommissaryRelevantCategory(
    normalizeText(params.dealCategories.join(" ")),
    normalizeText(`${params.searchTerm} ${params.locationName}`),
  );

  return safePlans
    .map((plan, index) => ({
      decision: evaluateDealBrainSourceExecutionGuard(plan, params),
      index,
    }))
    .sort((a, b) => {
      const aSafe = a.decision.safe_for_future_fetch ? 1 : 0;
      const bSafe = b.decision.safe_for_future_fetch ? 1 : 0;
      if (bSafe !== aSafe) return bSafe - aSafe;

      const aCommissary = a.decision.plan.is_commissary_source ? 1 : 0;
      const bCommissary = b.decision.plan.is_commissary_source ? 1 : 0;
      if (commissaryRelevant && bCommissary !== aCommissary) return bCommissary - aCommissary;

      if (b.decision.plan.priority !== a.decision.plan.priority) {
        return b.decision.plan.priority - a.decision.plan.priority;
      }

      return a.index - b.index;
    })
    .map((entry) => entry.decision);
}

function summarizeDealBrainExecutionDecisions(
  decisions: ShelfProofDealBrainExecutionDecision[],
  localityEligibilities?: ShelfProofDealBrainSourceLocalityEligibility[],
): Record<string, unknown> {
  const safeDecisions = Array.isArray(decisions) ? decisions : [];
  const safeLocalities = Array.isArray(localityEligibilities) ? localityEligibilities : [];
  const safeForFutureFetchCount = safeDecisions.filter((decision) => decision.safe_for_future_fetch).length;
  const blockedCount = safeDecisions.filter((decision) => decision.execution_mode === "blocked").length;
  const manualReviewCount = safeDecisions.filter((decision) => decision.execution_mode === "manual_review").length;
  const jsRequiredCount = safeDecisions.filter((decision) => decision.execution_mode === "js_required_later").length;
  const ocrRequiredCount = safeDecisions.filter((decision) => decision.execution_mode === "ocr_fetch_later").length;
  const localityRequiredCount = safeDecisions.filter((decision) => decision.locality_required).length;
  const storeContextRequiredCount = safeDecisions.filter((decision) => decision.store_context_required).length;
  const accountOrEligibilityContextRequiredCount = safeDecisions.filter((decision) => decision.account_or_eligibility_context_required)
    .length;
  const commissaryDecisionCount = safeDecisions.filter((decision) => decision.plan.is_commissary_source).length;
  const commissaryStoreContextRequiredCount = safeDecisions.filter((decision) =>
    decision.plan.is_commissary_source && decision.store_context_required
  ).length;
  const safeForUserFacingResultsCount = safeDecisions.filter((decision) => decision.safe_for_user_facing_results).length;
  const insideRadiusCount = safeLocalities.filter((item) => item.inside_requested_radius).length;
  const unresolvedLocalityCount = safeLocalities.filter((item) => item.computed_distance_miles === null).length;
  const localityVerificationRequiredCount = safeLocalities.filter((item) => item.requires_redeemable_location_verification)
    .length;

  const topDecisions = safeDecisions.slice(0, 10).map((decision) => ({
    source_name: decision.plan.source.source_name,
    planned_action: decision.plan.planned_action,
    can_execute_now: decision.can_execute_now,
    execution_mode: decision.execution_mode,
    safe_for_future_fetch: decision.safe_for_future_fetch,
    safe_for_user_facing_results: decision.safe_for_user_facing_results,
    required_verifications: decision.required_verifications,
    block_reasons: decision.block_reasons,
    warnings: decision.warnings,
  }));

  return {
    total_decisions: safeDecisions.length,
    safe_for_future_fetch_count: safeForFutureFetchCount,
    blocked_count: blockedCount,
    manual_review_count: manualReviewCount,
    js_required_count: jsRequiredCount,
    ocr_required_count: ocrRequiredCount,
    locality_required_count: localityRequiredCount,
    store_context_required_count: storeContextRequiredCount,
    account_or_eligibility_context_required_count: accountOrEligibilityContextRequiredCount,
    commissary_decision_count: commissaryDecisionCount,
    commissary_store_context_required_count: commissaryStoreContextRequiredCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    inside_radius_count: insideRadiusCount,
    unresolved_locality_count: unresolvedLocalityCount,
    locality_verification_required_count: localityVerificationRequiredCount,
    top_decisions: topDecisions,
  };
}

function createDealBrainDryRunFetchIntent(
  decision: ShelfProofDealBrainExecutionDecision,
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainDryRunFetchIntent {
  const source = decision.plan.source;
  const sourceUrl = normalizeText(source.source_url);
  const scope = normalizeText(source.source_scope).toLowerCase();
  const isCommissaryIntent = decision.plan.is_commissary_source;
  const requiresLocalStoreBeforeUserFacing =
    decision.locality_required ||
    decision.store_context_required ||
    isCommissaryIntent ||
    ["national", "state", "city", "online"].includes(scope);

  const contextText = `${normalizeText(params.searchTerm)} ${normalizeText(params.locationName)} ${normalizeText(params.dealCategories.join(" "))}`
    .toLowerCase();
  const hasCommissaryContext = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i
    .test(contextText);

  const safeForFutureTestFetch =
    decision.safe_for_future_fetch &&
    decision.can_execute_now &&
    decision.execution_mode !== "blocked" &&
    Boolean(sourceUrl) &&
    decision.plan.planned_action !== "skip";

  const mergedVerificationGates = Array.from(new Set([
    ...decision.required_verifications,
    ...(hasCommissaryContext && isCommissaryIntent ? ["commissary_context_present"] : []),
  ]));

  return {
    decision,
    source_name: source.source_name,
    source_url: sourceUrl,
    source_domain: source.source_domain || null,
    planned_execution_mode: decision.execution_mode,
    priority: decision.plan.priority,
    dry_run_only: true,
    would_fetch: false,
    would_extract: false,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    verification_gates: mergedVerificationGates,
    blocked_by: [...decision.block_reasons],
    warnings: [...decision.warnings],
    is_commissary_intent: isCommissaryIntent,
    requires_local_store_before_user_facing: requiresLocalStoreBeforeUserFacing,
    safe_for_future_test_fetch: safeForFutureTestFetch,
    safe_for_user_facing_results: false,
  };
}

function createDealBrainDryRunFetchIntents(
  decisions: ShelfProofDealBrainExecutionDecision[],
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainDryRunFetchIntent[] {
  const safeDecisions = Array.isArray(decisions) ? decisions : [];
  const commissaryRelevant = isCommissaryRelevantCategory(
    normalizeText(params.dealCategories.join(" ")),
    normalizeText(`${params.searchTerm} ${params.locationName}`),
  );

  return safeDecisions
    .map((decision, index) => ({
      intent: createDealBrainDryRunFetchIntent(decision, params),
      index,
    }))
    .sort((a, b) => {
      const aSafe = a.intent.safe_for_future_test_fetch ? 1 : 0;
      const bSafe = b.intent.safe_for_future_test_fetch ? 1 : 0;
      if (bSafe !== aSafe) return bSafe - aSafe;

      const aCommissary = a.intent.is_commissary_intent ? 1 : 0;
      const bCommissary = b.intent.is_commissary_intent ? 1 : 0;
      if (commissaryRelevant && bCommissary !== aCommissary) return bCommissary - aCommissary;

      if (b.intent.priority !== a.intent.priority) return b.intent.priority - a.intent.priority;

      const aName = normalizeText(a.intent.source_name).toLowerCase();
      const bName = normalizeText(b.intent.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);

      return a.index - b.index;
    })
    .map((entry) => entry.intent);
}

function summarizeDealBrainDryRunFetchIntents(
  intents: ShelfProofDealBrainDryRunFetchIntent[],
): Record<string, unknown> {
  const safeIntents = Array.isArray(intents) ? intents : [];
  const safeForFutureTestFetchCount = safeIntents.filter((intent) => intent.safe_for_future_test_fetch).length;
  const blockedCount = safeIntents.filter((intent) => intent.planned_execution_mode === "blocked").length;
  const metadataOnlyCount = safeIntents.filter((intent) => intent.planned_execution_mode === "metadata_only").length;
  const htmlFetchLaterCount = safeIntents.filter((intent) => intent.planned_execution_mode === "html_fetch_later").length;
  const ocrFetchLaterCount = safeIntents.filter((intent) => intent.planned_execution_mode === "ocr_fetch_later").length;
  const jsRequiredLaterCount = safeIntents.filter((intent) => intent.planned_execution_mode === "js_required_later").length;
  const manualReviewCount = safeIntents.filter((intent) => intent.planned_execution_mode === "manual_review").length;
  const commissaryIntentCount = safeIntents.filter((intent) => intent.is_commissary_intent).length;
  const commissaryRequiresLocalStoreCount = safeIntents.filter((intent) =>
    intent.is_commissary_intent && intent.requires_local_store_before_user_facing
  ).length;
  const wouldFetchCount = safeIntents.filter((intent) => intent.would_fetch).length;
  const wouldExtractCount = safeIntents.filter((intent) => intent.would_extract).length;
  const wouldCallAiCount = safeIntents.filter((intent) => intent.would_call_ai).length;
  const wouldWriteCacheCount = safeIntents.filter((intent) => intent.would_write_cache).length;
  const wouldReturnToAppCount = safeIntents.filter((intent) => intent.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeIntents.filter((intent) => intent.safe_for_user_facing_results).length;

  const topIntents = safeIntents.slice(0, 10).map((intent) => ({
    source_name: intent.source_name,
    planned_execution_mode: intent.planned_execution_mode,
    priority: intent.priority,
    safe_for_future_test_fetch: intent.safe_for_future_test_fetch,
    is_commissary_intent: intent.is_commissary_intent,
    requires_local_store_before_user_facing: intent.requires_local_store_before_user_facing,
    verification_gates: intent.verification_gates,
    blocked_by: intent.blocked_by,
    warnings: intent.warnings,
  }));

  return {
    total_intents: safeIntents.length,
    safe_for_future_test_fetch_count: safeForFutureTestFetchCount,
    blocked_count: blockedCount,
    metadata_only_count: metadataOnlyCount,
    html_fetch_later_count: htmlFetchLaterCount,
    ocr_fetch_later_count: ocrFetchLaterCount,
    js_required_later_count: jsRequiredLaterCount,
    manual_review_count: manualReviewCount,
    commissary_intent_count: commissaryIntentCount,
    commissary_requires_local_store_count: commissaryRequiresLocalStoreCount,
    would_fetch_count: wouldFetchCount,
    would_extract_count: wouldExtractCount,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_intents: topIntents,
  };
}

function evaluateDealBrainTestFetchEligibility(
  intent: ShelfProofDealBrainDryRunFetchIntent,
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainTestFetchEligibility {
  const source = intent.decision.plan.source;
  const scope = normalizeText(source.source_scope).toLowerCase();
  const sourceName = normalizeText(source.source_name).toLowerCase();
  const sourceUrl = normalizeText(source.source_url).toLowerCase();
  const notes = normalizeText(source.notes).toLowerCase();
  const isOfficial = source.is_official_source === true;
  const isActive = source.is_active !== false;
  const crawlAllowed = source.crawl_allowed !== false;
  const hasSourceUrl = Boolean(normalizeText(source.source_url));
  const hasHardBlock = intent.blocked_by.length > 0 || intent.decision.plan.planned_action === "skip" ||
    intent.planned_execution_mode === "blocked";
  const requiresJs = Boolean(source.requires_js) || intent.planned_execution_mode === "js_required_later";
  const hasCouponRewardsAccountSignal =
    /(coupon|coupons|rewards|account|eligibility|membership|login|card)/i.test(notes) ||
    sourceName.includes("deca digital coupons") ||
    sourceName.includes("deca rewards card") ||
    sourceUrl.includes("digital-coupons") ||
    (sourceUrl.includes("shop.commissaries.com") && (sourceUrl.includes("shop") || sourceUrl.includes("coupon"))) ||
    sourceName.includes("costco warehouse savings");

  const isCommissaryCandidate = intent.is_commissary_intent;
  const requiresLocalStoreContext =
    intent.requires_local_store_before_user_facing ||
    intent.decision.locality_required ||
    intent.decision.store_context_required ||
    isCommissaryCandidate ||
    ["national", "state", "city", "online"].includes(scope);
  const requiresAccountOrEligibilityContext =
    intent.decision.account_or_eligibility_context_required ||
    hasCouponRewardsAccountSignal;

  const eligibilityReasons: string[] = [];
  const ineligibilityReasons: string[] = [];
  const requiredBeforeTestFetch: string[] = [];
  const safeTestConstraints: string[] = [
    "dry_run_only_no_network_calls",
    "no_ai_or_external_provider_calls",
    "no_cache_writes",
    "no_app_return",
    "no_user_facing_results",
  ];

  const hasContextSignal = /(commissary|deca|defense commissary agency|mycommissary|military commissary)/i
    .test(`${normalizeText(params.searchTerm)} ${normalizeText(params.locationName)} ${normalizeText(params.dealCategories.join(" "))}`);
  if (isCommissaryCandidate && hasContextSignal) {
    eligibilityReasons.push("commissary_context_detected");
  }

  if (requiresLocalStoreContext) {
    requiredBeforeTestFetch.push("local_store_context_required");
  }
  if (requiresAccountOrEligibilityContext) {
    requiredBeforeTestFetch.push("account_or_eligibility_context_required");
  }
  if (isCommissaryCandidate) {
    requiredBeforeTestFetch.push("commissary_store_selection_required");
    requiredBeforeTestFetch.push("deca_local_applicability_verification_required");
    safeTestConstraints.push("commissary_never_user_facing_without_local_verification");
  }

  const baseCandidate =
    intent.safe_for_future_test_fetch ||
    (isOfficial && isActive && crawlAllowed && hasSourceUrl && !hasHardBlock);

  let eligibleForTestFetch = false;
  let testFetchMode: ShelfProofDealBrainTestFetchEligibility["test_fetch_mode"] = "not_allowed";

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY) {
    ineligibilityReasons.push("test_fetch_eligibility_flag_disabled");
  } else if (!baseCandidate) {
    ineligibilityReasons.push("base_test_candidate_requirements_not_met");
  } else if (!isOfficial) {
    ineligibilityReasons.push("source_not_official");
  } else if (!hasSourceUrl) {
    ineligibilityReasons.push("missing_source_url");
  } else if (intent.decision.plan.planned_action === "skip") {
    ineligibilityReasons.push("planned_action_skip");
  } else if (hasHardBlock) {
    ineligibilityReasons.push("hard_block_present");
  } else if (requiresJs) {
    ineligibilityReasons.push("requires_js_not_supported_for_test_fetch");
    testFetchMode = "js_blocked";
  } else if (requiresAccountOrEligibilityContext) {
    ineligibilityReasons.push("requires_account_or_eligibility_context");
    testFetchMode = "manual_review_only";
  } else if (!["html", "text", "ocr", "image", "manual", "unknown", "pdf", ""].includes(
    normalizeText(source.extraction_mode).toLowerCase(),
  )) {
    ineligibilityReasons.push("unsupported_extraction_mode");
  } else {
    eligibleForTestFetch = true;
    eligibilityReasons.push("official_source_test_candidate");
    eligibilityReasons.push("dry_run_guard_requirements_met");
    if (intent.planned_execution_mode === "ocr_fetch_later" || Boolean(source.requires_ocr)) {
      testFetchMode = "ocr_test_only";
      eligibilityReasons.push("ocr_test_path_supported");
    } else {
      testFetchMode = "html_test_only";
      eligibilityReasons.push("html_test_path_supported");
    }
  }

  if (!eligibleForTestFetch && testFetchMode === "not_allowed") {
    if (requiresAccountOrEligibilityContext) {
      testFetchMode = "manual_review_only";
    }
    if (requiresJs) {
      testFetchMode = "js_blocked";
    }
  }

  return {
    intent,
    eligible_for_test_fetch: eligibleForTestFetch,
    test_fetch_mode: testFetchMode,
    eligibility_reasons: Array.from(new Set(eligibilityReasons)),
    ineligibility_reasons: Array.from(new Set(ineligibilityReasons)),
    required_before_test_fetch: Array.from(new Set(requiredBeforeTestFetch)),
    safe_test_constraints: Array.from(new Set(safeTestConstraints)),
    is_commissary_test_candidate: isCommissaryCandidate,
    requires_local_store_context: requiresLocalStoreContext,
    requires_account_or_eligibility_context: requiresAccountOrEligibilityContext,
    safe_for_user_facing_results: false,
  };
}

function evaluateDealBrainTestFetchEligibilities(
  intents: ShelfProofDealBrainDryRunFetchIntent[],
  params: ShelfProofDealBrainCollectorParams,
): ShelfProofDealBrainTestFetchEligibility[] {
  const safeIntents = Array.isArray(intents) ? intents : [];

  return safeIntents
    .map((intent, index) => ({
      eligibility: evaluateDealBrainTestFetchEligibility(intent, params),
      index,
    }))
    .sort((a, b) => {
      const aEligible = a.eligibility.eligible_for_test_fetch ? 1 : 0;
      const bEligible = b.eligibility.eligible_for_test_fetch ? 1 : 0;
      if (bEligible !== aEligible) return bEligible - aEligible;

      const aCommissary = a.eligibility.is_commissary_test_candidate ? 1 : 0;
      const bCommissary = b.eligibility.is_commissary_test_candidate ? 1 : 0;
      if (bCommissary !== aCommissary) return bCommissary - aCommissary;

      if (b.eligibility.intent.priority !== a.eligibility.intent.priority) {
        return b.eligibility.intent.priority - a.eligibility.intent.priority;
      }

      const aName = normalizeText(a.eligibility.intent.source_name).toLowerCase();
      const bName = normalizeText(b.eligibility.intent.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);

      return a.index - b.index;
    })
    .map((entry) => entry.eligibility);
}

function summarizeDealBrainTestFetchEligibilities(
  eligibilities: ShelfProofDealBrainTestFetchEligibility[],
): Record<string, unknown> {
  const safeEligibilities = Array.isArray(eligibilities) ? eligibilities : [];
  const eligibleForTestFetchCount = safeEligibilities.filter((item) => item.eligible_for_test_fetch).length;
  const notAllowedCount = safeEligibilities.filter((item) => item.test_fetch_mode === "not_allowed").length;
  const htmlTestOnlyCount = safeEligibilities.filter((item) => item.test_fetch_mode === "html_test_only").length;
  const ocrTestOnlyCount = safeEligibilities.filter((item) => item.test_fetch_mode === "ocr_test_only").length;
  const manualReviewOnlyCount = safeEligibilities.filter((item) => item.test_fetch_mode === "manual_review_only").length;
  const jsBlockedCount = safeEligibilities.filter((item) => item.test_fetch_mode === "js_blocked").length;
  const commissaryTestCandidateCount = safeEligibilities.filter((item) => item.is_commissary_test_candidate).length;
  const commissaryEligibleCount = safeEligibilities.filter((item) =>
    item.is_commissary_test_candidate && item.eligible_for_test_fetch
  ).length;
  const requiresLocalStoreContextCount = safeEligibilities.filter((item) => item.requires_local_store_context).length;
  const requiresAccountOrEligibilityContextCount = safeEligibilities.filter((item) =>
    item.requires_account_or_eligibility_context
  ).length;
  const safeForUserFacingResultsCount = safeEligibilities.filter((item) => item.safe_for_user_facing_results).length;

  const topEligibilities = safeEligibilities.slice(0, 10).map((item) => ({
    source_name: item.intent.source_name,
    test_fetch_mode: item.test_fetch_mode,
    eligible_for_test_fetch: item.eligible_for_test_fetch,
    is_commissary_test_candidate: item.is_commissary_test_candidate,
    requires_local_store_context: item.requires_local_store_context,
    requires_account_or_eligibility_context: item.requires_account_or_eligibility_context,
    eligibility_reasons: item.eligibility_reasons,
    ineligibility_reasons: item.ineligibility_reasons,
    required_before_test_fetch: item.required_before_test_fetch,
    safe_test_constraints: item.safe_test_constraints,
  }));

  return {
    total_eligibilities: safeEligibilities.length,
    eligible_for_test_fetch_count: eligibleForTestFetchCount,
    not_allowed_count: notAllowedCount,
    html_test_only_count: htmlTestOnlyCount,
    ocr_test_only_count: ocrTestOnlyCount,
    manual_review_only_count: manualReviewOnlyCount,
    js_blocked_count: jsBlockedCount,
    commissary_test_candidate_count: commissaryTestCandidateCount,
    commissary_eligible_count: commissaryEligibleCount,
    requires_local_store_context_count: requiresLocalStoreContextCount,
    requires_account_or_eligibility_context_count: requiresAccountOrEligibilityContextCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_eligibilities: topEligibilities,
  };
}

async function executeDealBrainTestFetchSkeleton(
  eligibility: ShelfProofDealBrainTestFetchEligibility,
  params: ShelfProofDealBrainCollectorParams,
): Promise<ShelfProofDealBrainTestFetchResult> {
  const source = eligibility.intent.decision.plan.source;
  const sourceName = normalizeText(eligibility.intent.source_name || source.source_name);
  const sourceUrl = normalizeText(eligibility.intent.source_url || source.source_url);
  const sourceDomain = normalizeText(eligibility.intent.source_domain || source.source_domain || null) || null;
  const sourceNameLower = sourceName.toLowerCase();
  const sourceUrlLower = sourceUrl.toLowerCase();
  const isCommissary = eligibility.is_commissary_test_candidate;
  const isDeCaDigitalCoupons =
    sourceNameLower.includes("deca digital coupons") || sourceUrlLower.includes("digital-coupons");
  const isDeCaRewardsCard =
    sourceNameLower.includes("deca rewards card") || sourceUrlLower.includes("rewards-card") ||
    sourceUrlLower.includes("rewards");

  const warnings: string[] = [];
  const requiredVerifications = [
    ...eligibility.required_before_test_fetch,
  ];

  if (isCommissary) {
    requiredVerifications.push("local_commissary_store_required_before_user_facing");
    requiredVerifications.push("deca_local_applicability_required");
  }

  if (eligibility.requires_local_store_context) {
    requiredVerifications.push("local_store_context_required_before_user_facing");
  }

  if (eligibility.requires_account_or_eligibility_context) {
    requiredVerifications.push("account_or_eligibility_context_required");
  }

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN) {
    return {
      eligibility,
      source_name: sourceName,
      source_url: sourceUrl,
      source_domain: sourceDomain,
      attempted_fetch: false,
      fetch_allowed: false,
      fetch_skipped_reason: "deal_brain_disabled",
      http_status: null,
      content_type: null,
      content_length: null,
      raw_text_preview: null,
      extracted_text_preview: null,
      candidate_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
      warnings: Array.from(new Set(warnings)),
      required_verifications: Array.from(new Set(requiredVerifications)),
      metadata: {
        skeleton_version: "step_10b",
        test_fetch_mode: eligibility.test_fetch_mode,
        is_commissary_test_candidate: isCommissary,
        location_name: normalizeText(params.locationName),
      },
    };
  }

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY) {
    warnings.push("test_fetch_eligibility_flag_disabled");
    return {
      eligibility,
      source_name: sourceName,
      source_url: sourceUrl,
      source_domain: sourceDomain,
      attempted_fetch: false,
      fetch_allowed: false,
      fetch_skipped_reason: "test_fetch_eligibility_disabled",
      http_status: null,
      content_type: null,
      content_length: null,
      raw_text_preview: null,
      extracted_text_preview: null,
      candidate_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
      warnings: Array.from(new Set(warnings)),
      required_verifications: Array.from(new Set(requiredVerifications)),
      metadata: {
        skeleton_version: "step_10b",
        test_fetch_mode: eligibility.test_fetch_mode,
        is_commissary_test_candidate: isCommissary,
        location_name: normalizeText(params.locationName),
      },
    };
  }

  const fetchAllowed =
    eligibility.eligible_for_test_fetch === true &&
    ["html_test_only", "ocr_test_only"].includes(eligibility.test_fetch_mode) &&
    Boolean(sourceUrl) &&
    eligibility.safe_for_user_facing_results === false;

  let fetchSkippedReason: ShelfProofDealBrainTestFetchResult["fetch_skipped_reason"] = "unknown";
  if (isDeCaDigitalCoupons || isDeCaRewardsCard || eligibility.requires_account_or_eligibility_context) {
    fetchSkippedReason = "account_or_eligibility_context_required";
  } else if (eligibility.test_fetch_mode === "manual_review_only") {
    fetchSkippedReason = "manual_review_required";
  } else if (eligibility.test_fetch_mode === "js_blocked") {
    fetchSkippedReason = "js_required_not_supported_in_skeleton";
  } else if (!eligibility.eligible_for_test_fetch) {
    fetchSkippedReason = "not_eligible_for_test_fetch";
  } else if (fetchAllowed) {
    fetchSkippedReason = "skeleton_no_network_execution";
  }

  if (fetchAllowed) {
    warnings.push("fetch_allowed_but_network_execution_disabled_in_step_10b");
  }

  if (isCommissary) {
    warnings.push("commissary_verification_required_before_any_user_facing_output");
  }

  return {
    eligibility,
    source_name: sourceName,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    attempted_fetch: false,
    fetch_allowed: fetchAllowed,
    fetch_skipped_reason: fetchSkippedReason,
    http_status: null,
    content_type: null,
    content_length: null,
    raw_text_preview: null,
    extracted_text_preview: null,
    candidate_count: 0,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
    warnings: Array.from(new Set(warnings)),
    required_verifications: Array.from(new Set(requiredVerifications)),
    metadata: {
      skeleton_version: "step_10b",
      test_fetch_mode: eligibility.test_fetch_mode,
      is_commissary_test_candidate: isCommissary,
      eligibility_reasons: eligibility.eligibility_reasons,
      ineligibility_reasons: eligibility.ineligibility_reasons,
      location_name: normalizeText(params.locationName),
    },
  };
}

async function executeDealBrainTestFetchSkeletons(
  eligibilities: ShelfProofDealBrainTestFetchEligibility[],
  params: ShelfProofDealBrainCollectorParams,
): Promise<ShelfProofDealBrainTestFetchResult[]> {
  const safeEligibilities = Array.isArray(eligibilities) ? eligibilities : [];
  const maxSkeletons = 5;
  const prioritizedEligibilities = safeEligibilities
    .slice()
    .sort((a, b) => {
      const aEligible = a.eligible_for_test_fetch ? 1 : 0;
      const bEligible = b.eligible_for_test_fetch ? 1 : 0;
      if (bEligible !== aEligible) return bEligible - aEligible;

      const aCommissary = a.is_commissary_test_candidate ? 1 : 0;
      const bCommissary = b.is_commissary_test_candidate ? 1 : 0;
      if (bCommissary !== aCommissary) return bCommissary - aCommissary;

      if (b.intent.priority !== a.intent.priority) return b.intent.priority - a.intent.priority;

      const aName = normalizeText(a.intent.source_name).toLowerCase();
      const bName = normalizeText(b.intent.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);

      return 0;
    })
    .slice(0, maxSkeletons);

  const results: ShelfProofDealBrainTestFetchResult[] = [];
  for (const eligibility of prioritizedEligibilities) {
    const result = await executeDealBrainTestFetchSkeleton(eligibility, params);
    results.push(result);
  }

  return results;
}

function summarizeDealBrainTestFetchSkeletonResults(
  results: ShelfProofDealBrainTestFetchResult[],
): Record<string, unknown> {
  const safeResults = Array.isArray(results) ? results : [];
  const attemptedFetchCount = safeResults.filter((item) => item.attempted_fetch).length;
  const fetchAllowedCount = safeResults.filter((item) => item.fetch_allowed).length;
  const candidateCountTotal = safeResults.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const wouldCallAiCount = safeResults.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safeResults.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safeResults.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeResults.filter((item) => item.safe_for_user_facing_results).length;
  const commissaryResultCount = safeResults.filter((item) => item.eligibility.is_commissary_test_candidate).length;
  const manualReviewRequiredCount = safeResults.filter((item) => item.fetch_skipped_reason === "manual_review_required")
    .length;
  const accountOrEligibilityContextRequiredCount = safeResults.filter((item) =>
    item.fetch_skipped_reason === "account_or_eligibility_context_required"
  ).length;

  const skipReasonCounts = safeResults.reduce<Record<string, number>>((acc, item) => {
    const key = normalizeText(item.fetch_skipped_reason) || "unknown";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const topResults = safeResults.slice(0, 10).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    fetch_allowed: item.fetch_allowed,
    attempted_fetch: item.attempted_fetch,
    fetch_skipped_reason: item.fetch_skipped_reason,
    candidate_count: item.candidate_count,
    safe_for_user_facing_results: item.safe_for_user_facing_results,
    warnings: item.warnings,
    required_verifications: item.required_verifications,
  }));

  return {
    total_results: safeResults.length,
    attempted_fetch_count: attemptedFetchCount,
    fetch_allowed_count: fetchAllowedCount,
    candidate_count_total: candidateCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    commissary_result_count: commissaryResultCount,
    manual_review_required_count: manualReviewRequiredCount,
    account_or_eligibility_context_required_count: accountOrEligibilityContextRequiredCount,
    skip_reason_counts: skipReasonCounts,
    top_results: topResults,
  };
}

async function executeDealBrainSingleSourceFetchProbe(
  eligibility: ShelfProofDealBrainTestFetchEligibility,
  params: ShelfProofDealBrainCollectorParams,
): Promise<ShelfProofDealBrainSingleSourceFetchProbeResult> {
  const source = eligibility.intent.decision.plan.source;
  const sourceName = normalizeText(eligibility.intent.source_name || source.source_name);
  const sourceUrl = normalizeText(eligibility.intent.source_url || source.source_url);
  const sourceDomain = getHostnameFromUrlSafe(sourceUrl) ||
    normalizeText(eligibility.intent.source_domain || source.source_domain || null) || null;
  const sourceNameLower = sourceName.toLowerCase();
  const sourceUrlLower = sourceUrl.toLowerCase();
  const isCommissary = eligibility.is_commissary_test_candidate;
  const isDeCaDigitalCoupons =
    sourceNameLower.includes("deca digital coupons") || sourceUrlLower.includes("digital-coupons");
  const isDeCaRewardsCard =
    sourceNameLower.includes("deca rewards card") || sourceUrlLower.includes("rewards-card") ||
    sourceUrlLower.includes("rewards");

  const warnings: string[] = [];
  const requiredVerifications = [
    ...eligibility.required_before_test_fetch,
  ];

  if (isCommissary) {
    requiredVerifications.push("local_commissary_store_required_before_user_facing");
    requiredVerifications.push("deca_local_applicability_required");
    warnings.push("commissary_probe_not_user_facing_without_local_verification");
  }

  if (eligibility.requires_local_store_context) {
    requiredVerifications.push("local_store_context_required_before_user_facing");
  }

  if (eligibility.requires_account_or_eligibility_context) {
    requiredVerifications.push("account_or_eligibility_context_required");
  }

  const baseResult: ShelfProofDealBrainSingleSourceFetchProbeResult = {
    source_name: sourceName,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    probe_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE,
    attempted_fetch: false,
    fetch_allowed: false,
    fetch_blocked_reason: "unknown",
    http_status: null,
    ok: null,
    content_type: null,
    content_length: null,
    text_preview: null,
    preview_truncated: false,
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
    warnings: Array.from(new Set(warnings)),
    required_verifications: Array.from(new Set(requiredVerifications)),
    body_read_outcome: "not_attempted",
    body_bytes_read: 0,
    body_preview_chars: 0,
    response_size_guard_triggered: false,
    content_type_guard_triggered: false,
    stream_reader_available: false,
    probe_duration_ms: null,
    metadata: {
      probe_version: "step_10c",
      location_name: normalizeText(params.locationName),
      search_term: normalizeText(params.searchTerm),
      test_fetch_mode: eligibility.test_fetch_mode,
      is_commissary_probe: isCommissary,
    },
  };

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN) {
    return {
      ...baseResult,
      fetch_blocked_reason: "deal_brain_disabled",
    };
  }

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY) {
    return {
      ...baseResult,
      fetch_blocked_reason: "test_fetch_eligibility_disabled",
    };
  }

  if (!ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE) {
    return {
      ...baseResult,
      fetch_blocked_reason: "single_source_fetch_probe_disabled",
    };
  }

  if (!eligibility.eligible_for_test_fetch) {
    return {
      ...baseResult,
      fetch_blocked_reason: "not_eligible_for_test_fetch",
    };
  }

  if (!["html_test_only", "ocr_test_only"].includes(eligibility.test_fetch_mode)) {
    return {
      ...baseResult,
      fetch_blocked_reason: "unsupported_test_fetch_mode",
    };
  }

  if (!sourceUrl) {
    return {
      ...baseResult,
      fetch_blocked_reason: "missing_source_url",
    };
  }

  if (!isAllowedDealBrainFetchProbeDomain(sourceUrl)) {
    return {
      ...baseResult,
      fetch_blocked_reason: "domain_not_allowlisted",
    };
  }

  if (eligibility.test_fetch_mode === "js_blocked") {
    return {
      ...baseResult,
      fetch_blocked_reason: "js_required_not_supported",
    };
  }

  if (eligibility.test_fetch_mode === "manual_review_only") {
    return {
      ...baseResult,
      fetch_blocked_reason: "manual_review_required",
    };
  }

  if (isDeCaDigitalCoupons || isDeCaRewardsCard || eligibility.requires_account_or_eligibility_context) {
    return {
      ...baseResult,
      fetch_blocked_reason: "account_or_eligibility_context_required",
    };
  }

  if (eligibility.safe_for_user_facing_results !== false) {
    return {
      ...baseResult,
      fetch_blocked_reason: "user_facing_safety_gate_violation",
    };
  }

  const timeoutMs = 8000;
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);
  const probeAttemptStartedAt = Date.now();

  try {
    const response = await fetch(sourceUrl, {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        "User-Agent": "ShelfProofDealBrainProbe/0.1",
      },
      signal: controller.signal,
      credentials: "omit",
    });

    const contentTypeHeader = response.headers.get("content-type");
    const contentType = normalizeText(contentTypeHeader || "") || null;
    const contentLength = parseContentLengthSafe(response.headers.get("content-length"));
    const streamReaderAvailable = Boolean(response.body && typeof response.body.getReader === "function");
    const probeDurationMs = Date.now() - probeAttemptStartedAt;

    if (
      contentLength !== null &&
      contentLength > SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_CONTENT_LENGTH_BYTES
    ) {
      return {
        ...baseResult,
        attempted_fetch: true,
        fetch_allowed: true,
        fetch_blocked_reason: "content_length_exceeds_probe_limit",
        http_status: Number(response.status),
        ok: response.ok,
        content_type: contentType,
        content_length: contentLength,
        text_preview: null,
        preview_truncated: false,
        body_read_outcome: "blocked_by_size",
        body_bytes_read: 0,
        body_preview_chars: 0,
        response_size_guard_triggered: true,
        content_type_guard_triggered: false,
        stream_reader_available: streamReaderAvailable,
        probe_duration_ms: probeDurationMs,
        warnings: Array.from(new Set([
          ...baseResult.warnings,
          "probe_body_not_read_due_to_content_length_limit",
        ])),
        metadata: {
          ...baseResult.metadata,
          probe_timeout_ms: timeoutMs,
          probe_domain_allowlisted: true,
        },
      };
    }

    const isAllowedContentType = isDealBrainFetchProbeAllowedContentType(contentTypeHeader);
    if (contentType && !isAllowedContentType) {
      return {
        ...baseResult,
        attempted_fetch: true,
        fetch_allowed: true,
        fetch_blocked_reason: "content_type_not_allowed_for_probe",
        http_status: Number(response.status),
        ok: response.ok,
        content_type: contentType,
        content_length: contentLength,
        text_preview: null,
        preview_truncated: false,
        body_read_outcome: "blocked_by_type",
        body_bytes_read: 0,
        body_preview_chars: 0,
        response_size_guard_triggered: false,
        content_type_guard_triggered: true,
        stream_reader_available: streamReaderAvailable,
        probe_duration_ms: probeDurationMs,
        warnings: Array.from(new Set([
          ...baseResult.warnings,
          "probe_body_not_read_due_to_content_type_gate",
        ])),
        metadata: {
          ...baseResult.metadata,
          probe_timeout_ms: timeoutMs,
          probe_domain_allowlisted: true,
        },
      };
    }

    const warningsWithContentType = contentType
      ? baseResult.warnings
      : Array.from(new Set([...baseResult.warnings, "missing_content_type"]));

    const bodyPreviewResult = await readDealBrainProbeBodyPreviewSafe(
      response,
      SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_PREVIEW_BYTES,
    );

    if (bodyPreviewResult.warning === "stream_reader_unavailable_body_not_read") {
      return {
        ...baseResult,
        attempted_fetch: true,
        fetch_allowed: true,
        fetch_blocked_reason: "stream_reader_unavailable_body_not_read",
        http_status: Number(response.status),
        ok: response.ok,
        content_type: contentType,
        content_length: contentLength,
        text_preview: null,
        preview_truncated: false,
        body_read_outcome: "stream_unavailable",
        body_bytes_read: 0,
        body_preview_chars: 0,
        response_size_guard_triggered: false,
        content_type_guard_triggered: false,
        stream_reader_available: false,
        probe_duration_ms: probeDurationMs,
        warnings: Array.from(new Set([
          ...warningsWithContentType,
          "stream_reader_unavailable_body_not_read",
        ])),
        metadata: {
          ...baseResult.metadata,
          probe_timeout_ms: timeoutMs,
          probe_domain_allowlisted: true,
          probe_bytes_read: 0,
          probe_max_preview_bytes: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_PREVIEW_BYTES,
          probe_preview_chars: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS,
        },
      };
    }

    const previewForLimitCheck = sanitizeDealBrainProbePreview(
      bodyPreviewResult.text,
      SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS + 1,
    );
    const previewTruncated =
      bodyPreviewResult.truncated ||
      previewForLimitCheck.length > SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS;
    const textPreview = previewForLimitCheck.slice(0, SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS) || null;
    const previewChars = textPreview ? textPreview.length : 0;

    const mergedWarnings = Array.from(new Set([
      ...warningsWithContentType,
      ...(bodyPreviewResult.warning ? [bodyPreviewResult.warning] : []),
    ]));

    return {
      ...baseResult,
      attempted_fetch: true,
      fetch_allowed: true,
      fetch_blocked_reason: null,
      http_status: Number(response.status),
      ok: response.ok,
      content_type: contentType,
      content_length: contentLength,
      text_preview: textPreview,
      preview_truncated: previewTruncated,
      body_read_outcome: "preview_success",
      body_bytes_read: Number(bodyPreviewResult.bytesRead || 0),
      body_preview_chars: previewChars,
      response_size_guard_triggered: false,
      content_type_guard_triggered: false,
      stream_reader_available: true,
      probe_duration_ms: probeDurationMs,
      warnings: mergedWarnings,
      metadata: {
        ...baseResult.metadata,
        probe_timeout_ms: timeoutMs,
        probe_domain_allowlisted: true,
        probe_bytes_read: bodyPreviewResult.bytesRead,
        probe_max_preview_bytes: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_MAX_PREVIEW_BYTES,
        probe_preview_chars: SHELFPROOF_DEAL_BRAIN_FETCH_PROBE_PREVIEW_CHARS,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error || "unknown_probe_error");
    const probeDurationMs = Date.now() - probeAttemptStartedAt;
    return {
      ...baseResult,
      fetch_allowed: true,
      fetch_blocked_reason: "probe_fetch_error",
      body_read_outcome: "fetch_error",
      body_bytes_read: 0,
      body_preview_chars: 0,
      response_size_guard_triggered: false,
      content_type_guard_triggered: false,
      stream_reader_available: false,
      probe_duration_ms: probeDurationMs,
      warnings: Array.from(new Set([...baseResult.warnings, `probe_fetch_error:${truncate(message, 160)}`])),
      metadata: {
        ...baseResult.metadata,
        probe_timeout_ms: timeoutMs,
        probe_domain_allowlisted: true,
      },
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function executeDealBrainSingleSourceFetchProbes(
  eligibilities: ShelfProofDealBrainTestFetchEligibility[],
  params: ShelfProofDealBrainCollectorParams,
): Promise<ShelfProofDealBrainSingleSourceFetchProbeResult[]> {
  const safeEligibilities = Array.isArray(eligibilities) ? eligibilities : [];
  if (safeEligibilities.length === 0) return [];

  const probeSelectorEnabled =
    ENABLE_SHELFPROOF_DEAL_BRAIN &&
    ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY &&
    ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE;
  const probeSourceNameHint = probeSelectorEnabled ? normalizeText(params.probeSourceNameHint).toLowerCase() : "";
  const probeSourceDomainHint = probeSelectorEnabled ? normalizeText(params.probeSourceDomainHint).toLowerCase() : "";

  const scoredEligibilities = safeEligibilities
    .map((eligibility, index) => {
      const source = eligibility.intent.decision.plan.source;
      const sourceName = normalizeText(eligibility.intent.source_name || source.source_name).toLowerCase();
      const sourceUrl = normalizeText(eligibility.intent.source_url || source.source_url);
      const sourceDomain = getHostnameFromUrlSafe(sourceUrl) || normalizeText(source.source_domain).toLowerCase();
      const hasAllowedDomain = isAllowedDealBrainFetchProbeDomain(sourceUrl);
      const isAllowedMode = ["html_test_only", "ocr_test_only"].includes(eligibility.test_fetch_mode);
      const isJsBlocked = eligibility.test_fetch_mode === "js_blocked";
      const isManualReview = eligibility.test_fetch_mode === "manual_review_only";
      const requiresAccountContext = eligibility.requires_account_or_eligibility_context;
      const isOfficial = source.is_official_source === true;
      const matchesSourceNameHint = probeSourceNameHint ? sourceName.includes(probeSourceNameHint) : false;
      const matchesSourceDomainHint = probeSourceDomainHint
        ? sourceDomain.includes(probeSourceDomainHint) || sourceUrl.toLowerCase().includes(probeSourceDomainHint)
        : false;

      const probeScore =
        (eligibility.eligible_for_test_fetch ? 1000 : 0) +
        (isOfficial ? 120 : 0) +
        (isAllowedMode ? 100 : 0) +
        (hasAllowedDomain ? 80 : 0) +
        (eligibility.is_commissary_test_candidate ? 20 : 0) +
        (!isJsBlocked ? 15 : -60) +
        (!isManualReview ? 10 : -60) +
        (!requiresAccountContext ? 10 : -80) +
        (matchesSourceNameHint ? 5000 : 0) +
        (matchesSourceDomainHint ? 5000 : 0) +
        Number(eligibility.intent.priority || 0);

      return {
        eligibility,
        index,
        probeScore,
        matchesSourceNameHint,
        matchesSourceDomainHint,
      };
    })
    .sort((a, b) => {
      if (b.probeScore !== a.probeScore) return b.probeScore - a.probeScore;
      const aName = normalizeText(a.eligibility.intent.source_name).toLowerCase();
      const bName = normalizeText(b.eligibility.intent.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);
      return a.index - b.index;
    });

  const hintMatchedEligibilities = scoredEligibilities.filter((entry) =>
    entry.matchesSourceNameHint || entry.matchesSourceDomainHint
  );

  const selectionPool = hintMatchedEligibilities.length > 0 ? hintMatchedEligibilities : scoredEligibilities;
  const bestEligibleForFetch = selectionPool.find((entry) => entry.eligibility.eligible_for_test_fetch);
  const selected = bestEligibleForFetch ?? selectionPool[0];
  if (!selected) return [];

  const result = await executeDealBrainSingleSourceFetchProbe(selected.eligibility, params);
  return [result];
}

function createDealBrainProbeSummaryId(input: string): string {
  try {
    const normalizedInput = normalizeText(input);
    if (!normalizedInput) return "probe_summary_00000000";
    return `probe_summary_${hashString(normalizedInput).slice(0, 8)}`;
  } catch {
    return "probe_summary_00000000";
  }
}

function analyzeDealBrainReadabilityPreview(
  probeResult: ShelfProofDealBrainSingleSourceFetchProbeResult,
): ShelfProofDealBrainReadabilityPreview {
  const sourceName = normalizeText(probeResult.source_name);
  const sourceUrl = normalizeText(probeResult.source_url);
  const previewText = normalizeText(probeResult.text_preview);
  const previewLower = previewText.toLowerCase();
  const sourceHint = `${sourceName} ${sourceUrl}`.toLowerCase();
  const signals: string[] = [];
  const warnings = Array.isArray(probeResult.warnings) ? [...probeResult.warnings] : [];
  const previewChars = previewText.length;
  const hasTextPreview = previewChars > 0;

  let readabilityScore = 0;
  let likelyHtmlShell = false;
  let likelyJsShell = false;
  let likelyWeeklyAdSource = false;
  let likelyCouponSource = false;
  let likelyStoreSelectorRequired = false;
  let likelyAccountRequired = false;

  if (!hasTextPreview) {
    warnings.push("missing_text_preview");
    return {
      source_name: sourceName,
      source_url: sourceUrl,
      readability_checked: false,
      has_text_preview: false,
      preview_chars: 0,
      readability_score: 0,
      readability_level: "none",
      likely_html_shell: false,
      likely_js_shell: false,
      likely_weekly_ad_source: false,
      likely_coupon_source: false,
      likely_store_selector_required: false,
      likely_account_required: false,
      signals: [],
      warnings: Array.from(new Set(warnings)),
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    };
  }

  readabilityScore += 5;
  signals.push("text_preview_present");

  if (previewChars >= 120) {
    readabilityScore += 10;
    signals.push("preview_length_substantial");
  } else if (previewChars >= 40) {
    readabilityScore += 4;
    signals.push("preview_length_minimal");
  } else {
    warnings.push("preview_too_short_for_confident_readability");
  }

  const dealTermMatches = ["weekly ad", "savings", "coupon", "sale", "special", "promotion", "flyer", "offer"]
    .filter((term) => previewLower.includes(term));
  if (dealTermMatches.length > 0) {
    readabilityScore += Math.min(18, dealTermMatches.length * 4);
    signals.push(`deal_terms:${Array.from(new Set(dealTermMatches)).join("|")}`);
  }

  const normalPageWordMatches = [
    "shop",
    "store",
    "browse",
    "departments",
    "featured",
    "local",
    "ad",
  ].filter((term) => previewLower.includes(term));
  if (normalPageWordMatches.length > 0) {
    readabilityScore += Math.min(15, normalPageWordMatches.length * 3);
    signals.push(`page_words:${Array.from(new Set(normalPageWordMatches)).join("|")}`);
  }

  const htmlShellTerms = ["<html", "<body", "doctype html", "meta charset", "href="];
  const jsShellTerms = [
    "enable javascript",
    "javascript required",
    "loading",
    "app shell",
    "webpack",
    "hydration",
    "__next",
    "chunk",
    "script",
  ];
  const storeSelectorTerms = ["select store", "choose store", "store locator", "pickup", "delivery", "location"];
  const accountTerms = ["sign in", "login", "log in", "rewards", "card", "account", "member", "eligible"];

  const matchedHtmlShellTerms = htmlShellTerms.filter((term) => previewLower.includes(term));
  const matchedJsShellTerms = jsShellTerms.filter((term) => previewLower.includes(term));
  const matchedStoreSelectorTerms = storeSelectorTerms.filter((term) => previewLower.includes(term));
  const matchedAccountTerms = accountTerms.filter((term) => previewLower.includes(term));

  if (matchedHtmlShellTerms.length >= 2 && previewChars < 120) {
    likelyHtmlShell = true;
    readabilityScore = Math.max(0, readabilityScore - 10);
    warnings.push("html_shell_like_preview");
    signals.push(`html_shell_terms:${matchedHtmlShellTerms.join("|")}`);
  }

  if (matchedJsShellTerms.length > 0) {
    likelyJsShell = true;
    readabilityScore = Math.max(0, readabilityScore - 14);
    warnings.push("js_shell_like_preview");
    signals.push(`js_shell_terms:${matchedJsShellTerms.join("|")}`);
  }

  if (matchedStoreSelectorTerms.length > 0) {
    likelyStoreSelectorRequired = true;
    signals.push(`store_selector_terms:${matchedStoreSelectorTerms.join("|")}`);
  }

  if (matchedAccountTerms.length > 0) {
    likelyAccountRequired = true;
    signals.push(`account_terms:${matchedAccountTerms.join("|")}`);
  }

  if (sourceHint.includes("weekly ad") || sourceHint.includes("circular") || sourceHint.includes("flyer")) {
    likelyWeeklyAdSource = true;
    readabilityScore += 10;
    signals.push("source_looks_like_weekly_ad");
  }

  if (sourceHint.includes("coupon") || previewLower.includes("coupon") || previewLower.includes("digital coupon")) {
    likelyCouponSource = true;
    readabilityScore += 5;
    signals.push("coupon_language_present");
  }

  const readabilityLevel: ShelfProofDealBrainReadabilityPreview["readability_level"] = readabilityScore >= 35
    ? "high"
    : readabilityScore >= 20
    ? "medium"
    : readabilityScore > 0
    ? "low"
    : "none";

  if (readabilityLevel === "low" && !likelyJsShell && dealTermMatches.length === 0) {
    warnings.push("limited_deal_language_detected");
  }

  return {
    source_name: sourceName,
    source_url: sourceUrl,
    readability_checked: true,
    has_text_preview: true,
    preview_chars: previewChars,
    readability_score: Math.max(0, Math.min(100, readabilityScore)),
    readability_level: readabilityLevel,
    likely_html_shell: likelyHtmlShell,
    likely_js_shell: likelyJsShell,
    likely_weekly_ad_source: likelyWeeklyAdSource,
    likely_coupon_source: likelyCouponSource,
    likely_store_selector_required: likelyStoreSelectorRequired,
    likely_account_required: likelyAccountRequired,
    signals: Array.from(new Set(signals)),
    warnings: Array.from(new Set(warnings)),
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

function analyzeDealBrainReadabilityPreviews(
  probeResults: ShelfProofDealBrainSingleSourceFetchProbeResult[],
): ShelfProofDealBrainReadabilityPreview[] {
  const safeProbeResults = Array.isArray(probeResults) ? probeResults : [];
  return safeProbeResults.map((probeResult) => analyzeDealBrainReadabilityPreview(probeResult));
}

function summarizeDealBrainReadabilityPreviews(
  previews: ShelfProofDealBrainReadabilityPreview[],
): Record<string, unknown> {
  const safePreviews = Array.isArray(previews) ? previews : [];
  const readabilityCheckedCount = safePreviews.filter((item) => item.readability_checked).length;
  const highCount = safePreviews.filter((item) => item.readability_level === "high").length;
  const mediumCount = safePreviews.filter((item) => item.readability_level === "medium").length;
  const lowCount = safePreviews.filter((item) => item.readability_level === "low").length;
  const noneCount = safePreviews.filter((item) => item.readability_level === "none").length;
  const likelyHtmlShellCount = safePreviews.filter((item) => item.likely_html_shell).length;
  const likelyJsShellCount = safePreviews.filter((item) => item.likely_js_shell).length;
  const likelyWeeklyAdSourceCount = safePreviews.filter((item) => item.likely_weekly_ad_source).length;
  const likelyCouponSourceCount = safePreviews.filter((item) => item.likely_coupon_source).length;
  const likelyStoreSelectorRequiredCount = safePreviews.filter((item) => item.likely_store_selector_required).length;
  const likelyAccountRequiredCount = safePreviews.filter((item) => item.likely_account_required).length;
  const candidateCountTotal = safePreviews.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const extractedDealCountTotal = safePreviews.reduce((sum, item) => sum + Number(item.extracted_deal_count || 0), 0);
  const wouldCallAiCount = safePreviews.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safePreviews.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safePreviews.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safePreviews.filter((item) => item.safe_for_user_facing_results).length;
  const topPreviews = safePreviews.slice(0, 5).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    readability_score: item.readability_score,
    readability_level: item.readability_level,
    preview_chars: item.preview_chars,
    likely_weekly_ad_source: item.likely_weekly_ad_source,
    likely_store_selector_required: item.likely_store_selector_required,
    likely_account_required: item.likely_account_required,
    likely_js_shell: item.likely_js_shell,
    signals: item.signals,
    warnings: item.warnings,
    candidate_count: item.candidate_count,
    extracted_deal_count: item.extracted_deal_count,
    safe_for_user_facing_results: item.safe_for_user_facing_results,
  }));

  return {
    total_previews: safePreviews.length,
    readability_checked_count: readabilityCheckedCount,
    high_count: highCount,
    medium_count: mediumCount,
    low_count: lowCount,
    none_count: noneCount,
    likely_html_shell_count: likelyHtmlShellCount,
    likely_js_shell_count: likelyJsShellCount,
    likely_weekly_ad_source_count: likelyWeeklyAdSourceCount,
    likely_coupon_source_count: likelyCouponSourceCount,
    likely_store_selector_required_count: likelyStoreSelectorRequiredCount,
    likely_account_required_count: likelyAccountRequiredCount,
    candidate_count_total: candidateCountTotal,
    extracted_deal_count_total: extractedDealCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_previews: topPreviews,
  };
}

function createDealBrainParserStrategyHint(
  readability: ShelfProofDealBrainReadabilityPreview,
): ShelfProofDealBrainParserStrategyHint {
  const sourceName = normalizeText(readability.source_name);
  const sourceUrl = normalizeText(readability.source_url);
  const why: string[] = [];
  const blockers: string[] = [];
  const warnings = Array.isArray(readability.warnings) ? [...readability.warnings] : [];
  const secondaryStrategies = new Set<string>();
  const hasPreview = readability.readability_checked && readability.has_text_preview && readability.preview_chars > 0;
  const hasMediumOrHighReadability = readability.readability_level === "high" || readability.readability_level === "medium";
  const likelyWeeklyAdButWeakText =
    readability.likely_weekly_ad_source &&
    (readability.readability_level === "low" || readability.readability_level === "medium") &&
    !readability.likely_js_shell &&
    !readability.likely_store_selector_required &&
    !readability.likely_account_required;

  let recommendedStrategy: ShelfProofDealBrainParserStrategyHint["recommended_strategy"] = "none";
  let parserReadiness: ShelfProofDealBrainParserStrategyHint["parser_readiness"] = "not_ready";
  let requiresStoreContext = false;
  let requiresAccountContext = false;
  let requiresOcr = false;
  let requiresJsRendering = false;
  let safeToAttemptPreviewParserLater = false;

  if (!hasPreview || readability.readability_level === "none") {
    blockers.push("missing_or_non_parseable_text_preview");
    why.push("readability_preview_not_sufficient_for_parser_planning");
  } else {
    why.push(`readability_level:${readability.readability_level}`);
    why.push(`readability_score:${readability.readability_score}`);
  }

  if (readability.likely_js_shell) {
    recommendedStrategy = "js_render_required";
    parserReadiness = "needs_review";
    requiresJsRendering = true;
    blockers.push("js_rendering_required_before_preview_parser");
    why.push("readability_preview_indicates_js_shell");
    secondaryStrategies.add("manual_review");
  }

  if (readability.likely_account_required) {
    recommendedStrategy = "account_context_required";
    parserReadiness = "needs_review";
    requiresAccountContext = true;
    blockers.push("account_or_eligibility_context_required_before_parser");
    why.push("readability_preview_indicates_account_requirement");
    secondaryStrategies.add("manual_review");
  }

  if (readability.likely_store_selector_required) {
    recommendedStrategy = "store_context_required";
    parserReadiness = "needs_review";
    requiresStoreContext = true;
    blockers.push("store_context_required_before_parser");
    why.push("readability_preview_indicates_store_selection_requirement");
    secondaryStrategies.add("manual_review");
  }

  if (
    recommendedStrategy === "none" &&
    likelyWeeklyAdButWeakText
  ) {
    recommendedStrategy = "ocr_parser";
    parserReadiness = "needs_review";
    requiresOcr = true;
    why.push("weekly_ad_source_with_partial_text_suggests_ocr_followup");
    secondaryStrategies.add("manual_review");
    secondaryStrategies.add("html_text_parser");
  }

  if (
    recommendedStrategy === "none" &&
    hasMediumOrHighReadability &&
    readability.likely_weekly_ad_source &&
    !readability.likely_js_shell &&
    !readability.likely_store_selector_required &&
    !readability.likely_account_required
  ) {
    recommendedStrategy = "html_text_parser";
    parserReadiness = "ready_for_preview_parser";
    safeToAttemptPreviewParserLater = true;
    why.push("weekly_ad_source_has_readable_preview_text");
  }

  if (
    recommendedStrategy === "none" &&
    hasMediumOrHighReadability &&
    !readability.likely_js_shell &&
    !readability.likely_store_selector_required &&
    !readability.likely_account_required
  ) {
    recommendedStrategy = "html_text_parser";
    parserReadiness = "ready_for_preview_parser";
    safeToAttemptPreviewParserLater = true;
    why.push("readable_preview_supports_non_user_facing_parser_trial_later");
  }

  if (recommendedStrategy === "none" && hasPreview) {
    recommendedStrategy = "manual_review";
    parserReadiness = "needs_review";
    why.push("preview_present_but_strategy_not_confident_enough_for_parser_hint");
  }

  if (parserReadiness === "ready_for_preview_parser") {
    secondaryStrategies.add("manual_review");
  }

  return {
    source_name: sourceName,
    source_url: sourceUrl,
    strategy_checked: hasPreview,
    recommended_strategy: recommendedStrategy,
    secondary_strategies: Array.from(secondaryStrategies),
    parser_readiness: parserReadiness,
    why: Array.from(new Set(why)),
    blockers: Array.from(new Set(blockers)),
    warnings: Array.from(new Set(warnings)),
    requires_store_context: requiresStoreContext,
    requires_account_context: requiresAccountContext,
    requires_ocr: requiresOcr,
    requires_js_rendering: requiresJsRendering,
    safe_to_attempt_preview_parser_later: safeToAttemptPreviewParserLater,
    safe_to_extract_user_facing_deals: false,
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

function createDealBrainParserStrategyHints(
  previews: ShelfProofDealBrainReadabilityPreview[],
): ShelfProofDealBrainParserStrategyHint[] {
  const safePreviews = Array.isArray(previews) ? previews : [];
  return safePreviews.map((preview) => createDealBrainParserStrategyHint(preview));
}

function summarizeDealBrainParserStrategyHints(
  hints: ShelfProofDealBrainParserStrategyHint[],
): Record<string, unknown> {
  const safeHints = Array.isArray(hints) ? hints : [];
  const readyForPreviewParserCount = safeHints.filter((item) => item.parser_readiness === "ready_for_preview_parser").length;
  const readyForControlledExtractionLaterCount = safeHints.filter((item) => item.parser_readiness === "ready_for_controlled_extraction_later").length;
  const needsReviewCount = safeHints.filter((item) => item.parser_readiness === "needs_review").length;
  const notReadyCount = safeHints.filter((item) => item.parser_readiness === "not_ready").length;
  const htmlTextParserCount = safeHints.filter((item) => item.recommended_strategy === "html_text_parser").length;
  const ocrParserCount = safeHints.filter((item) => item.recommended_strategy === "ocr_parser").length;
  const jsRenderRequiredCount = safeHints.filter((item) => item.recommended_strategy === "js_render_required").length;
  const manualReviewCount = safeHints.filter((item) => item.recommended_strategy === "manual_review").length;
  const storeContextRequiredCount = safeHints.filter((item) => item.recommended_strategy === "store_context_required").length;
  const accountContextRequiredCount = safeHints.filter((item) => item.recommended_strategy === "account_context_required").length;
  const safeToAttemptPreviewParserLaterCount = safeHints.filter((item) => item.safe_to_attempt_preview_parser_later).length;
  const safeToExtractUserFacingDealsCount = safeHints.filter((item) => item.safe_to_extract_user_facing_deals).length;
  const candidateCountTotal = safeHints.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const extractedDealCountTotal = safeHints.reduce((sum, item) => sum + Number(item.extracted_deal_count || 0), 0);
  const wouldCallAiCount = safeHints.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safeHints.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safeHints.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeHints.filter((item) => item.safe_for_user_facing_results).length;
  const topHints = safeHints.slice(0, 5).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    recommended_strategy: item.recommended_strategy,
    parser_readiness: item.parser_readiness,
    safe_to_attempt_preview_parser_later: item.safe_to_attempt_preview_parser_later,
    safe_to_extract_user_facing_deals: item.safe_to_extract_user_facing_deals,
    requires_store_context: item.requires_store_context,
    requires_account_context: item.requires_account_context,
    requires_ocr: item.requires_ocr,
    requires_js_rendering: item.requires_js_rendering,
    why: item.why,
    blockers: item.blockers,
    warnings: item.warnings,
    candidate_count: item.candidate_count,
    extracted_deal_count: item.extracted_deal_count,
    safe_for_user_facing_results: item.safe_for_user_facing_results,
  }));

  return {
    total_hints: safeHints.length,
    ready_for_preview_parser_count: readyForPreviewParserCount,
    ready_for_controlled_extraction_later_count: readyForControlledExtractionLaterCount,
    needs_review_count: needsReviewCount,
    not_ready_count: notReadyCount,
    html_text_parser_count: htmlTextParserCount,
    ocr_parser_count: ocrParserCount,
    js_render_required_count: jsRenderRequiredCount,
    manual_review_count: manualReviewCount,
    store_context_required_count: storeContextRequiredCount,
    account_context_required_count: accountContextRequiredCount,
    safe_to_attempt_preview_parser_later_count: safeToAttemptPreviewParserLaterCount,
    safe_to_extract_user_facing_deals_count: safeToExtractUserFacingDealsCount,
    candidate_count_total: candidateCountTotal,
    extracted_deal_count_total: extractedDealCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_hints: topHints,
  };
}

function createDealBrainParserCapability(
  hint: ShelfProofDealBrainParserStrategyHint,
  readability: ShelfProofDealBrainReadabilityPreview,
  probeResult: ShelfProofDealBrainSingleSourceFetchProbeResult,
  decision?: ShelfProofDealBrainExecutionDecision | null,
  localityEligibility?: ShelfProofDealBrainSourceLocalityEligibility | null,
): ShelfProofDealBrainParserCapability {
  const sourceName = normalizeText(hint.source_name || readability.source_name || probeResult.source_name);
  const sourceUrl = normalizeText(hint.source_url || readability.source_url || probeResult.source_url);
  const previewSuccess = probeResult.body_read_outcome === "preview_success" && Number(probeResult.body_preview_chars || 0) > 0;
  const hasPreview = readability.has_text_preview && readability.readability_checked && readability.preview_chars > 0;
  const hasReadablePreview = hasPreview && readability.readability_level !== "none";
  const requiresStoreContext =
    hint.requires_store_context ||
    readability.likely_store_selector_required ||
    Boolean(decision?.store_context_required);
  const requiresAccountContext =
    hint.requires_account_context ||
    readability.likely_account_required ||
    Boolean(decision?.account_or_eligibility_context_required);
  const requiresJsRendering = hint.requires_js_rendering || readability.likely_js_shell;
  const decisionLocalityRequired = Boolean(decision?.locality_required);

  const blockers = new Set<string>(Array.isArray(hint.blockers) ? hint.blockers : []);
  const warnings = new Set<string>([
    ...(Array.isArray(hint.warnings) ? hint.warnings : []),
    ...(Array.isArray(readability.warnings) ? readability.warnings : []),
    ...(Array.isArray(probeResult.warnings) ? probeResult.warnings : []),
    ...(Array.isArray(decision?.warnings) ? decision?.warnings || [] : []),
  ]);

  const requiredBeforePreviewParser = new Set<string>();
  const requiredBeforeControlledExtraction = new Set<string>();
  const requiredBeforeUserFacing = new Set<string>([
    "human_review_required_before_user_facing",
    "locality_and_store_verification_required",
    "quality_and_safety_validation_required",
  ]);

  if (!previewSuccess) {
    requiredBeforePreviewParser.add("preview_success_required");
  }
  if (!hasReadablePreview) {
    requiredBeforePreviewParser.add("readable_preview_required");
    blockers.add("readability_not_sufficient_for_preview_parser");
  }
  if (requiresJsRendering) {
    requiredBeforePreviewParser.add("js_rendering_path_required");
    requiredBeforeControlledExtraction.add("js_rendering_path_required");
    blockers.add("js_rendering_required_before_parser");
  }
  if (requiresStoreContext) {
    requiredBeforePreviewParser.add("store_context_required");
    requiredBeforeControlledExtraction.add("store_context_required");
  }
  if (requiresAccountContext) {
    requiredBeforePreviewParser.add("account_or_eligibility_context_required");
    requiredBeforeControlledExtraction.add("account_or_eligibility_context_required");
    blockers.add("account_context_required_before_parser");
  }

  if (!hint.safe_to_attempt_preview_parser_later) {
    requiredBeforeControlledExtraction.add("preview_parser_safety_gate_required");
  }
  if (!previewSuccess) {
    requiredBeforeControlledExtraction.add("stable_probe_preview_required");
  }
  if (!Boolean(decision?.safe_for_future_fetch)) {
    requiredBeforeControlledExtraction.add("future_fetch_safety_gate_required");
  }
  if (decisionLocalityRequired) {
    requiredBeforeControlledExtraction.add("locality_verification_required");
  }

  const sourceScope = normalizeText(decision?.plan.source.source_scope).toLowerCase();
  const explicitlyOnlineNationallyUsable = sourceScope === "online";
  const insideRequestedRadius = Boolean(localityEligibility?.inside_requested_radius);
  const canBeConsideredNearby = Boolean(localityEligibility?.can_be_considered_nearby);
  const requiresRedeemableLocationVerification = Boolean(localityEligibility?.requires_redeemable_location_verification);
  const localityBlockReasons = Array.isArray(localityEligibility?.locality_block_reasons)
    ? localityEligibility?.locality_block_reasons || []
    : [];

  if (!insideRequestedRadius && !explicitlyOnlineNationallyUsable) {
    requiredBeforeControlledExtraction.add("source_location_must_be_inside_selected_radius");
    requiredBeforeControlledExtraction.add("redeemable_location_verification_required");
    warnings.add("source_not_verified_inside_requested_radius");
  }

  if (requiresRedeemableLocationVerification) {
    requiredBeforeControlledExtraction.add("redeemable_location_verification_required");
    requiredBeforeControlledExtraction.add("source_location_must_be_inside_selected_radius");
    warnings.add("source_not_verified_inside_requested_radius");
  }

  const safeToAttemptPreviewParserLater =
    hint.safe_to_attempt_preview_parser_later &&
    previewSuccess &&
    hasReadablePreview;

  const safeToAttemptControlledExtractionLater =
    safeToAttemptPreviewParserLater &&
    blockers.size === 0 &&
    !requiresAccountContext &&
    !requiresJsRendering &&
    !decisionLocalityRequired &&
    (
      (insideRequestedRadius && !requiresRedeemableLocationVerification) ||
      explicitlyOnlineNationallyUsable
    );

  let capabilityLevel: ShelfProofDealBrainParserCapability["capability_level"] = "not_capable";
  if (!hasReadablePreview || readability.readability_level === "none") {
    capabilityLevel = "not_capable";
  } else if (safeToAttemptControlledExtractionLater) {
    capabilityLevel = "controlled_extraction_candidate";
  } else if (safeToAttemptPreviewParserLater) {
    capabilityLevel = "preview_parse_capable";
  } else {
    capabilityLevel = "review_required";
  }

  if (capabilityLevel !== "controlled_extraction_candidate") {
    warnings.add("controlled_extraction_requires_additional_validation");
  }

  return {
    source_name: sourceName,
    source_url: sourceUrl,
    capability_checked: hasPreview,
    recommended_strategy: hint.recommended_strategy,
    parser_readiness: hint.parser_readiness,
    capability_level: capabilityLevel,
    safe_to_attempt_preview_parser_later: safeToAttemptPreviewParserLater,
    safe_to_attempt_controlled_extraction_later: safeToAttemptControlledExtractionLater,
    safe_to_extract_user_facing_deals: false,
    inside_requested_radius: insideRequestedRadius,
    can_be_considered_nearby: canBeConsideredNearby,
    requires_redeemable_location_verification: requiresRedeemableLocationVerification,
    locality_block_reasons: localityBlockReasons,
    required_before_preview_parser: Array.from(requiredBeforePreviewParser),
    required_before_controlled_extraction: Array.from(requiredBeforeControlledExtraction),
    required_before_user_facing: Array.from(requiredBeforeUserFacing),
    blockers: Array.from(blockers),
    warnings: Array.from(warnings),
    source_verification_summary: {
      locality_required: decisionLocalityRequired,
      store_context_required: Boolean(decision?.store_context_required),
      account_or_eligibility_context_required: Boolean(decision?.account_or_eligibility_context_required),
      safe_for_future_fetch: Boolean(decision?.safe_for_future_fetch),
      safe_for_user_facing_results: Boolean(decision?.safe_for_user_facing_results),
    },
    probe_summary: {
      attempted_fetch: Boolean(probeResult.attempted_fetch),
      body_read_outcome: probeResult.body_read_outcome || null,
      preview_success: previewSuccess,
      preview_chars: Number(probeResult.body_preview_chars || readability.preview_chars || 0),
    },
    readability_summary: {
      readability_level: readability.readability_level,
      readability_score: Number(readability.readability_score || 0),
      likely_weekly_ad_source: Boolean(readability.likely_weekly_ad_source),
      likely_js_shell: Boolean(readability.likely_js_shell),
      likely_store_selector_required: Boolean(readability.likely_store_selector_required),
      likely_account_required: Boolean(readability.likely_account_required),
    },
    candidate_count: 0,
    extracted_deal_count: 0,
    would_call_ai: false,
    would_write_cache: false,
    would_return_to_app: false,
    safe_for_user_facing_results: false,
  };
}

function createDealBrainParserCapabilities(
  hints: ShelfProofDealBrainParserStrategyHint[],
  readabilities: ShelfProofDealBrainReadabilityPreview[],
  probeResults: ShelfProofDealBrainSingleSourceFetchProbeResult[],
  decisions: ShelfProofDealBrainExecutionDecision[],
  localityEligibilities: ShelfProofDealBrainSourceLocalityEligibility[],
): ShelfProofDealBrainParserCapability[] {
  const safeHints = Array.isArray(hints) ? hints : [];
  const safeReadabilities = Array.isArray(readabilities) ? readabilities : [];
  const safeProbeResults = Array.isArray(probeResults) ? probeResults : [];
  const safeDecisions = Array.isArray(decisions) ? decisions : [];
  const safeLocalityEligibilities = Array.isArray(localityEligibilities) ? localityEligibilities : [];

  const keyBySource = (sourceName: string, sourceUrl: string) => {
    const normalizedName = normalizeText(sourceName).toLowerCase();
    const normalizedUrl = normalizeText(sourceUrl).toLowerCase();
    return normalizedUrl || normalizedName;
  };

  const readabilityByKey = new Map<string, ShelfProofDealBrainReadabilityPreview>();
  for (const item of safeReadabilities) {
    readabilityByKey.set(keyBySource(item.source_name, item.source_url), item);
  }

  const probeByKey = new Map<string, ShelfProofDealBrainSingleSourceFetchProbeResult>();
  for (const item of safeProbeResults) {
    probeByKey.set(keyBySource(item.source_name, item.source_url), item);
  }

  const decisionByKey = new Map<string, ShelfProofDealBrainExecutionDecision>();
  for (const item of safeDecisions) {
    decisionByKey.set(
      keyBySource(item.plan.source.source_name || "", item.plan.source.source_url || ""),
      item,
    );
  }

  const localityByKey = new Map<string, ShelfProofDealBrainSourceLocalityEligibility>();
  for (const item of safeLocalityEligibilities) {
    localityByKey.set(
      keyBySource(item.source_name || "", item.source_url || ""),
      item,
    );
    localityByKey.set(item.source_identity_key, item);
  }

  return safeHints.map((hint) => {
    const key = keyBySource(hint.source_name, hint.source_url);
    const readability = readabilityByKey.get(key) || {
      source_name: hint.source_name,
      source_url: hint.source_url,
      readability_checked: false,
      has_text_preview: false,
      preview_chars: 0,
      readability_score: 0,
      readability_level: "none" as const,
      likely_html_shell: false,
      likely_js_shell: false,
      likely_weekly_ad_source: false,
      likely_coupon_source: false,
      likely_store_selector_required: false,
      likely_account_required: false,
      signals: [],
      warnings: [],
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    };
    const probeResult = probeByKey.get(key) || {
      source_name: hint.source_name,
      source_url: hint.source_url,
      source_domain: null,
      probe_enabled: false,
      attempted_fetch: false,
      fetch_allowed: false,
      fetch_blocked_reason: "missing_probe_result",
      http_status: null,
      ok: null,
      content_type: null,
      content_length: null,
      text_preview: null,
      preview_truncated: false,
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
      warnings: ["probe_result_missing_for_capability_matrix"],
      required_verifications: [],
      metadata: {},
      body_read_outcome: "not_attempted" as const,
      body_bytes_read: 0,
      body_preview_chars: 0,
      response_size_guard_triggered: false,
      content_type_guard_triggered: false,
      stream_reader_available: false,
      probe_duration_ms: null,
    };
    const decision = decisionByKey.get(key) || null;
    const localityEligibility =
      localityByKey.get(key) ||
      localityByKey.get(createDealBrainSourceIdentityKey(decision?.plan.source || {
        id: "",
        source_name: hint.source_name,
        source_url: hint.source_url,
        source_type: "other",
        source_scope: "unknown",
      } as DealSourceRegistryRow)) ||
      null;
    return createDealBrainParserCapability(hint, readability, probeResult, decision, localityEligibility);
  });
}

function summarizeDealBrainParserCapabilities(
  capabilities: ShelfProofDealBrainParserCapability[],
): Record<string, unknown> {
  const safeCapabilities = Array.isArray(capabilities) ? capabilities : [];
  const previewParseCapableCount = safeCapabilities.filter((item) => item.capability_level === "preview_parse_capable").length;
  const controlledExtractionCandidateCount = safeCapabilities.filter((item) =>
    item.capability_level === "controlled_extraction_candidate"
  ).length;
  const reviewRequiredCount = safeCapabilities.filter((item) => item.capability_level === "review_required").length;
  const notCapableCount = safeCapabilities.filter((item) => item.capability_level === "not_capable").length;
  const safeToAttemptPreviewParserLaterCount = safeCapabilities.filter((item) => item.safe_to_attempt_preview_parser_later).length;
  const safeToAttemptControlledExtractionLaterCount = safeCapabilities.filter((item) =>
    item.safe_to_attempt_controlled_extraction_later
  ).length;
  const safeToExtractUserFacingDealsCount = safeCapabilities.filter((item) => item.safe_to_extract_user_facing_deals).length;
  const localityRequiredCount = safeCapabilities.filter((item) => item.source_verification_summary.locality_required).length;
  const storeContextRequiredCount = safeCapabilities.filter((item) => item.source_verification_summary.store_context_required)
    .length;
  const accountOrEligibilityContextRequiredCount = safeCapabilities.filter((item) =>
    item.source_verification_summary.account_or_eligibility_context_required
  ).length;
  const previewSuccessCount = safeCapabilities.filter((item) => item.probe_summary.preview_success).length;
  const candidateCountTotal = safeCapabilities.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const extractedDealCountTotal = safeCapabilities.reduce((sum, item) => sum + Number(item.extracted_deal_count || 0), 0);
  const wouldCallAiCount = safeCapabilities.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safeCapabilities.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safeCapabilities.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeCapabilities.filter((item) => item.safe_for_user_facing_results).length;
  const topCapabilities = safeCapabilities.slice(0, 5).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    recommended_strategy: item.recommended_strategy,
    parser_readiness: item.parser_readiness,
    capability_level: item.capability_level,
    safe_to_attempt_preview_parser_later: item.safe_to_attempt_preview_parser_later,
    safe_to_attempt_controlled_extraction_later: item.safe_to_attempt_controlled_extraction_later,
    safe_to_extract_user_facing_deals: item.safe_to_extract_user_facing_deals,
    inside_requested_radius: item.inside_requested_radius,
    can_be_considered_nearby: item.can_be_considered_nearby,
    requires_redeemable_location_verification: item.requires_redeemable_location_verification,
    locality_block_reasons: item.locality_block_reasons,
    required_before_preview_parser: item.required_before_preview_parser,
    required_before_controlled_extraction: item.required_before_controlled_extraction,
    required_before_user_facing: item.required_before_user_facing,
    blockers: item.blockers,
    warnings: item.warnings,
    candidate_count: item.candidate_count,
    extracted_deal_count: item.extracted_deal_count,
    safe_for_user_facing_results: item.safe_for_user_facing_results,
  }));

  return {
    total_capabilities: safeCapabilities.length,
    preview_parse_capable_count: previewParseCapableCount,
    controlled_extraction_candidate_count: controlledExtractionCandidateCount,
    review_required_count: reviewRequiredCount,
    not_capable_count: notCapableCount,
    safe_to_attempt_preview_parser_later_count: safeToAttemptPreviewParserLaterCount,
    safe_to_attempt_controlled_extraction_later_count: safeToAttemptControlledExtractionLaterCount,
    safe_to_extract_user_facing_deals_count: safeToExtractUserFacingDealsCount,
    locality_required_count: localityRequiredCount,
    store_context_required_count: storeContextRequiredCount,
    account_or_eligibility_context_required_count: accountOrEligibilityContextRequiredCount,
    preview_success_count: previewSuccessCount,
    candidate_count_total: candidateCountTotal,
    extracted_deal_count_total: extractedDealCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_capabilities: topCapabilities,
  };
}

const DEAL_BRAIN_PREVIEW_PARSER_KEYWORDS = [
  "weekly ad",
  "sale",
  "savings",
  "coupon",
  "special",
  "promotion",
  "offer",
  "featured",
  "valid",
  "save",
] as const;

function splitDealBrainPreviewTextIntoBlocks(textPreview: string): string[] {
  const normalizedPreview = normalizeText(textPreview);
  if (!normalizedPreview) return [];

  const paragraphChunks = normalizedPreview
    .split(/\n{2,}/)
    .map((item) => normalizeText(item))
    .filter(Boolean);

  const sentenceLikeChunks = paragraphChunks.length > 0
    ? paragraphChunks.flatMap((item) =>
      item
        .split(/(?<=[.!?])\s+|[\n•·]+/)
        .map((part) => normalizeText(part))
        .filter(Boolean)
    )
    : normalizedPreview
      .split(/(?<=[.!?])\s+|[\n•·]+/)
      .map((item) => normalizeText(item))
      .filter(Boolean);

  return sentenceLikeChunks
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 20)
    .slice(0, 80);
}

function parseDealBrainPreviewTextBlocks(
  probeResult: ShelfProofDealBrainSingleSourceFetchProbeResult,
  capability: ShelfProofDealBrainParserCapability,
): ShelfProofDealBrainPreviewParserBlock[] {
  const sourceName = normalizeText(capability?.source_name || probeResult?.source_name);
  const sourceUrl = normalizeText(capability?.source_url || probeResult?.source_url);
  const sourceIdentityKey = createDealBrainSourceIdentityKey({
    id: "",
    source_name: sourceName,
    source_url: sourceUrl,
    source_type: "other",
    source_scope: "unknown",
  } as DealSourceRegistryRow);

  if (!capability?.safe_to_attempt_preview_parser_later) {
    return [];
  }

  const textPreview = normalizeText(probeResult?.text_preview || "");
  if (!textPreview) {
    return [{
      source_name: sourceName,
      source_url: sourceUrl,
      source_identity_key: sourceIdentityKey,
      parser_checked: false,
      block_index: 0,
      block_text: "",
      block_chars: 0,
      looks_like_deal_text: false,
      signals: [],
      warnings: ["missing_text_preview_for_preview_parser"],
      candidate_confidence: "none",
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    }];
  }

  const blocks = splitDealBrainPreviewTextIntoBlocks(textPreview);
  if (blocks.length === 0) {
    return [{
      source_name: sourceName,
      source_url: sourceUrl,
      source_identity_key: sourceIdentityKey,
      parser_checked: false,
      block_index: 0,
      block_text: "",
      block_chars: 0,
      looks_like_deal_text: false,
      signals: [],
      warnings: ["preview_parser_no_text_blocks_detected"],
      candidate_confidence: "none",
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    }];
  }

  return blocks.map((blockText, index) => {
    const blockTextLower = blockText.toLowerCase();
    const matchedKeywords = DEAL_BRAIN_PREVIEW_PARSER_KEYWORDS
      .filter((keyword) => blockTextLower.includes(keyword))
      .map((keyword) => `deal_signal:${keyword}`);
    const looksLikeDealText = matchedKeywords.length > 0;
    const candidateConfidence: ShelfProofDealBrainPreviewParserBlock["candidate_confidence"] =
      matchedKeywords.length >= 2 ? "medium" : matchedKeywords.length === 1 ? "low" : "none";

    return {
      source_name: sourceName,
      source_url: sourceUrl,
      source_identity_key: sourceIdentityKey,
      parser_checked: true,
      block_index: index,
      block_text: blockText,
      block_chars: blockText.length,
      looks_like_deal_text: looksLikeDealText,
      signals: matchedKeywords,
      warnings: [],
      candidate_confidence: candidateConfidence,
      candidate_count: 0,
      extracted_deal_count: 0,
      would_call_ai: false,
      would_write_cache: false,
      would_return_to_app: false,
      safe_for_user_facing_results: false,
    };
  });
}

function parseDealBrainPreviewTextBlocksForCapabilities(
  probeResults: ShelfProofDealBrainSingleSourceFetchProbeResult[],
  capabilities: ShelfProofDealBrainParserCapability[],
): ShelfProofDealBrainPreviewParserBlock[] {
  const safeProbeResults = Array.isArray(probeResults) ? probeResults : [];
  const safeCapabilities = Array.isArray(capabilities) ? capabilities : [];

  const capabilityByIdentityKey = new Map<string, ShelfProofDealBrainParserCapability>();
  const capabilityByUrl = new Map<string, ShelfProofDealBrainParserCapability>();
  const capabilityByName = new Map<string, ShelfProofDealBrainParserCapability>();

  for (const capability of safeCapabilities) {
    const sourceName = normalizeText(capability.source_name);
    const sourceUrl = normalizeText(capability.source_url);
    const sourceIdentityKey = createDealBrainSourceIdentityKey({
      id: "",
      source_name: sourceName,
      source_url: sourceUrl,
      source_type: "other",
      source_scope: "unknown",
    } as DealSourceRegistryRow);
    capabilityByIdentityKey.set(sourceIdentityKey, capability);
    if (sourceUrl) capabilityByUrl.set(sourceUrl.toLowerCase(), capability);
    if (sourceName) capabilityByName.set(sourceName.toLowerCase(), capability);
  }

  const parsedBlocks: ShelfProofDealBrainPreviewParserBlock[] = [];

  for (const probeResult of safeProbeResults) {
    const probeSourceName = normalizeText(probeResult.source_name);
    const probeSourceUrl = normalizeText(probeResult.source_url);
    const probeIdentityKey = createDealBrainSourceIdentityKey({
      id: "",
      source_name: probeSourceName,
      source_url: probeSourceUrl,
      source_type: "other",
      source_scope: "unknown",
    } as DealSourceRegistryRow);

    const capability =
      capabilityByIdentityKey.get(probeIdentityKey) ||
      capabilityByUrl.get(probeSourceUrl.toLowerCase()) ||
      capabilityByName.get(probeSourceName.toLowerCase());

    if (!capability) continue;

    parsedBlocks.push(...parseDealBrainPreviewTextBlocks(probeResult, capability));
  }

  return parsedBlocks;
}

function summarizeDealBrainPreviewParserBlocks(
  blocks: ShelfProofDealBrainPreviewParserBlock[],
): Record<string, unknown> {
  const safeBlocks = Array.isArray(blocks) ? blocks : [];
  const parserCheckedCount = safeBlocks.filter((item) => item.parser_checked).length;
  const possibleCandidateBlockCount = safeBlocks.filter((item) => item.looks_like_deal_text).length;
  const lowConfidenceCount = safeBlocks.filter((item) => item.candidate_confidence === "low").length;
  const mediumConfidenceCount = safeBlocks.filter((item) => item.candidate_confidence === "medium").length;
  const noConfidenceCount = safeBlocks.filter((item) => item.candidate_confidence === "none").length;
  const candidateCountTotal = safeBlocks.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const extractedDealCountTotal = safeBlocks.reduce((sum, item) => sum + Number(item.extracted_deal_count || 0), 0);
  const wouldCallAiCount = safeBlocks.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safeBlocks.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safeBlocks.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeBlocks.filter((item) => item.safe_for_user_facing_results).length;
  const topBlocks = safeBlocks
    .filter((item) => item.looks_like_deal_text || item.candidate_confidence !== "none")
    .slice(0, 5)
    .map((item) => ({
      source_name: item.source_name,
      source_url: item.source_url,
      block_index: item.block_index,
      block_chars: item.block_chars,
      looks_like_deal_text: item.looks_like_deal_text,
      candidate_confidence: item.candidate_confidence,
      signals: item.signals,
      warnings: item.warnings,
      block_text: truncate(item.block_text, 240),
      candidate_count: item.candidate_count,
      extracted_deal_count: item.extracted_deal_count,
      safe_for_user_facing_results: item.safe_for_user_facing_results,
    }));

  return {
    total_blocks: safeBlocks.length,
    parser_checked_count: parserCheckedCount,
    possible_candidate_block_count: possibleCandidateBlockCount,
    low_confidence_count: lowConfidenceCount,
    medium_confidence_count: mediumConfidenceCount,
    no_confidence_count: noConfidenceCount,
    candidate_count_total: candidateCountTotal,
    extracted_deal_count_total: extractedDealCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    top_blocks: topBlocks,
  };
}

function summarizeDealBrainSingleSourceFetchProbeResults(
  results: ShelfProofDealBrainSingleSourceFetchProbeResult[],
): Record<string, unknown> {
  const safeResults = Array.isArray(results) ? results : [];
  const attemptedFetchCount = safeResults.filter((item) => item.attempted_fetch).length;
  const fetchAllowedCount = safeResults.filter((item) => item.fetch_allowed).length;
  const successfulFetchCount = safeResults.filter((item) => item.attempted_fetch && item.ok === true).length;
  const blockedCount = safeResults.filter((item) => Boolean(item.fetch_blocked_reason)).length;
  const candidateCountTotal = safeResults.reduce((sum, item) => sum + Number(item.candidate_count || 0), 0);
  const extractedDealCountTotal = safeResults.reduce((sum, item) => sum + Number(item.extracted_deal_count || 0), 0);
  const wouldCallAiCount = safeResults.filter((item) => item.would_call_ai).length;
  const wouldWriteCacheCount = safeResults.filter((item) => item.would_write_cache).length;
  const wouldReturnToAppCount = safeResults.filter((item) => item.would_return_to_app).length;
  const safeForUserFacingResultsCount = safeResults.filter((item) => item.safe_for_user_facing_results).length;
  const commissaryProbeCount = safeResults.filter((item) =>
    item.required_verifications.includes("local_commissary_store_required_before_user_facing")
  ).length;
  const bodyReadOutcomeCounts = safeResults.reduce<Record<string, number>>((acc, item) => {
    const key = normalizeText(item.body_read_outcome) || "unknown";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const blockedBySizeCount = safeResults.filter((item) => item.body_read_outcome === "blocked_by_size").length;
  const blockedByTypeCount = safeResults.filter((item) => item.body_read_outcome === "blocked_by_type").length;
  const streamUnavailableCount = safeResults.filter((item) => item.body_read_outcome === "stream_unavailable").length;
  const previewSuccessCount = safeResults.filter((item) => item.body_read_outcome === "preview_success").length;
  const fetchErrorCount = safeResults.filter((item) => item.body_read_outcome === "fetch_error").length;
  const totalBodyBytesRead = safeResults.reduce((sum, item) => sum + Number(item.body_bytes_read || 0), 0);
  const maxBodyBytesRead = safeResults.reduce((max, item) => Math.max(max, Number(item.body_bytes_read || 0)), 0);
  const totalBodyPreviewChars = safeResults.reduce((sum, item) => sum + Number(item.body_preview_chars || 0), 0);
  const maxBodyPreviewChars = safeResults.reduce((max, item) => Math.max(max, Number(item.body_preview_chars || 0)), 0);
  const probeDurations = safeResults
    .map((item) => item.probe_duration_ms)
    .filter((value): value is number => Number.isFinite(Number(value)) && Number(value) >= 0)
    .map((value) => Number(value));
  const averageProbeDurationMs = probeDurations.length > 0
    ? Number((probeDurations.reduce((sum, value) => sum + value, 0) / probeDurations.length).toFixed(2))
    : null;

  const skipReasonCounts = safeResults.reduce<Record<string, number>>((acc, item) => {
    const key = normalizeText(item.fetch_blocked_reason) || "none";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const topResults = safeResults.slice(0, 5).map((item) => ({
    source_name: item.source_name,
    source_url: item.source_url,
    attempted_fetch: item.attempted_fetch,
    fetch_allowed: item.fetch_allowed,
    fetch_blocked_reason: item.fetch_blocked_reason,
    body_read_outcome: item.body_read_outcome,
    body_bytes_read: item.body_bytes_read,
    body_preview_chars: item.body_preview_chars,
    response_size_guard_triggered: item.response_size_guard_triggered,
    content_type_guard_triggered: item.content_type_guard_triggered,
    stream_reader_available: item.stream_reader_available,
    probe_duration_ms: item.probe_duration_ms,
    candidate_count: item.candidate_count,
    extracted_deal_count: item.extracted_deal_count,
    safe_for_user_facing_results: item.safe_for_user_facing_results,
  }));

  const probeSummaryGeneratedAt = new Date().toISOString();
  const stableSummaryInput = JSON.stringify({
    probe_observability_schema_version: SHELFPROOF_DEAL_BRAIN_PROBE_OBSERVABILITY_SCHEMA_VERSION,
    total_results: safeResults.length,
    attempted_fetch_count: attemptedFetchCount,
    blocked_count: blockedCount,
    preview_success_count: previewSuccessCount,
    fetch_error_count: fetchErrorCount,
    top_result_source_names: topResults.map((item) => item.source_name),
    top_result_source_urls: topResults.map((item) => item.source_url),
    deal_brain_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN,
    test_fetch_eligibility_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY,
    single_source_fetch_probe_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE,
  });
  const probeSummaryId = createDealBrainProbeSummaryId(stableSummaryInput);

  return {
    total_results: safeResults.length,
    attempted_fetch_count: attemptedFetchCount,
    fetch_allowed_count: fetchAllowedCount,
    successful_fetch_count: successfulFetchCount,
    blocked_count: blockedCount,
    candidate_count_total: candidateCountTotal,
    extracted_deal_count_total: extractedDealCountTotal,
    would_call_ai_count: wouldCallAiCount,
    would_write_cache_count: wouldWriteCacheCount,
    would_return_to_app_count: wouldReturnToAppCount,
    safe_for_user_facing_results_count: safeForUserFacingResultsCount,
    commissary_probe_count: commissaryProbeCount,
    body_read_outcome_counts: bodyReadOutcomeCounts,
    blocked_by_size_count: blockedBySizeCount,
    blocked_by_type_count: blockedByTypeCount,
    stream_unavailable_count: streamUnavailableCount,
    preview_success_count: previewSuccessCount,
    fetch_error_count: fetchErrorCount,
    total_body_bytes_read: totalBodyBytesRead,
    max_body_bytes_read: maxBodyBytesRead,
    total_body_preview_chars: totalBodyPreviewChars,
    max_body_preview_chars: maxBodyPreviewChars,
    average_probe_duration_ms: averageProbeDurationMs,
    skip_reason_counts: skipReasonCounts,
    top_results: topResults,
    metadata: {
      probe_observability_schema_version: SHELFPROOF_DEAL_BRAIN_PROBE_OBSERVABILITY_SCHEMA_VERSION,
      probe_summary_generated_at: probeSummaryGeneratedAt,
      probe_summary_id: probeSummaryId,
      probe_summary_label: "single_source_fetch_probe",
      probe_summary_fingerprint_version: SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_FINGERPRINT_VERSION,
      probe_summary_input_fingerprint_components: SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_FINGERPRINT_COMPONENTS,
      probe_summary_contract: {
        required_metadata_keys: SHELFPROOF_DEAL_BRAIN_PROBE_SUMMARY_REQUIRED_METADATA_KEYS,
        required_flags_keys: [
          "deal_brain_enabled",
          "test_fetch_eligibility_enabled",
          "single_source_fetch_probe_enabled",
        ],
        required_top_result_keys: [
          "source_name",
          "attempted_fetch",
          "fetch_allowed",
          "fetch_blocked_reason",
          "body_read_outcome",
          "candidate_count",
          "extracted_deal_count",
          "safe_for_user_facing_results",
        ],
      },
      dry_run_safe: true,
      user_facing_results_enabled: false,
      candidate_generation_enabled: false,
      ai_extraction_enabled: false,
      cache_write_enabled: false,
      database_write_enabled: false,
      max_probe_count: 1,
    },
    flags: {
      deal_brain_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN,
      test_fetch_eligibility_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY,
      single_source_fetch_probe_enabled: ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE,
    },
  };
}

async function loadTrustedDealSourcesForDealBrain(
  params: ShelfProofDealBrainCollectorParams,
): Promise<DealSourceRegistryRow[]> {
  if (!supabase) {
    console.warn("SHELFPROOF_DEAL_BRAIN_SOURCE_REGISTRY_UNAVAILABLE", {
      reason: "missing_supabase_service_role_client",
      has_supabase_url: Boolean(supabaseUrl),
      has_service_role_key: Boolean(supabaseServiceRoleKey),
    });
    return [];
  }

  const requestedLocality = buildRequestedLocalityContext({
    locationName: params.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMiles: params.radiusMiles,
  });

  const preferredCountry = requestedLocality.requested_country ? "US" : "US";
  const preferredState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr || "") || "";
  const preferredCity = normalizeText(requestedLocality.requested_city || "").toLowerCase();
  const allowedScopes = ["national", "state", "city", "brand_or_chain", "specific_store", "online"];
  const maxRows = 50;
  const selectColumns = [
    "id",
    "source_name",
    "source_url",
    "source_domain",
    "brand_name",
    "store_name",
    "store_chain",
    "source_type",
    "source_scope",
    "country",
    "state",
    "city",
    "postal_code",
    "place_id",
    "store_id",
    "is_official_source",
    "is_active",
    "crawl_allowed",
    "extraction_mode",
    "requires_ocr",
    "requires_js",
    "trust_score",
    "success_count",
    "failure_count",
    "last_checked_at",
    "last_success_at",
    "last_failure_at",
    "last_failure_reason",
    "notes",
    "metadata",
  ].join(",");

  try {
    const { data, error } = await supabase
      .from("deal_source_registry")
      .select(selectColumns)
      .eq("is_active", true)
      .eq("crawl_allowed", true)
      .in("source_scope", allowedScopes)
      .order("is_official_source", { ascending: false, nullsFirst: false })
      .order("trust_score", { ascending: false, nullsFirst: false })
      .order("success_count", { ascending: false, nullsFirst: false })
      .order("source_name", { ascending: true })
      .limit(maxRows);

    if (error) {
      console.error("SHELFPROOF_DEAL_BRAIN_SOURCE_REGISTRY_LOAD_ERROR", {
        message: error.message,
      });
      return [];
    }

    const rows = Array.isArray(data) ? data as DealSourceRegistryRow[] : [];
    const scoredRows = rows
      .map((row, index) => {
        const rowCountry = normalizeText(String(row.country || "")).toUpperCase();
        const rowState = normalizeStateNameOrAbbreviation(String(row.state || "")) || "";
        const rowCity = normalizeText(String(row.city || "")).toLowerCase();
        const localityScore =
          (rowCountry && rowCountry === preferredCountry ? 2 : 0) +
          (preferredState && rowState === preferredState ? 2 : 0) +
          (preferredCity && rowCity === preferredCity ? 1 : 0);

        return {
          row,
          index,
          localityScore,
          officialScore: row.is_official_source ? 1 : 0,
          trustScore: Number.isFinite(Number(row.trust_score)) ? Number(row.trust_score) : 0,
          successScore: Number.isFinite(Number(row.success_count)) ? Number(row.success_count) : 0,
          sourceName: normalizeText(row.source_name || "").toLowerCase(),
        };
      })
      .sort((a, b) => {
        if (b.localityScore !== a.localityScore) return b.localityScore - a.localityScore;
        if (b.officialScore !== a.officialScore) return b.officialScore - a.officialScore;
        if (b.trustScore !== a.trustScore) return b.trustScore - a.trustScore;
        if (b.successScore !== a.successScore) return b.successScore - a.successScore;
        if (a.sourceName !== b.sourceName) return a.sourceName.localeCompare(b.sourceName);
        return a.index - b.index;
      })
      .map((entry) => entry.row)
      .slice(0, maxRows);

    return scoredRows;
  } catch (error) {
    console.error("SHELFPROOF_DEAL_BRAIN_SOURCE_REGISTRY_LOAD_ERROR", {
      message: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

function buildDealLinkPageLabel(sourceUrl: string, sourceType: string): string {
  const normalizedUrl = normalizeText(sourceUrl).toLowerCase();
  const normalizedSourceType = normalizeText(sourceType).toLowerCase();

  if (/weekly[-_\s]?ad|weeklyad|weekly[-_\s]?specials/.test(normalizedUrl) || normalizedSourceType === "weekly_ad") {
    return "weekly ad";
  }

  if (/digital[-_\s]?coupon|coupon|coupons/.test(normalizedUrl) || normalizedSourceType === "coupon_page") {
    return "coupons";
  }

  if (/savings|save|discount|deals/.test(normalizedUrl) || normalizedSourceType === "sale_page") {
    return "deals";
  }

  if (/sale|clearance|promotion|promo/.test(normalizedUrl) || normalizedSourceType === "promotion_page") {
    return "savings";
  }

  if (/store|locations?|locator/.test(normalizedUrl)) {
    return "local store";
  }

  if (normalizedSourceType === "warehouse_savings") {
    return "warehouse savings";
  }

  if (normalizedSourceType === "retailer_homepage") {
    return "retailer page";
  }

  return "retailer deal page";
}

function buildDealLinkRetailerName(source: DealSourceRegistryRow): string {
  return normalizeText(source.store_name || source.brand_name || source.source_name) || "Local retailer";
}

const DEAL_LINK_FLAT_ITEM_INTENTS = [
  { key: "eggs", label: "eggs", terms: ["egg", "eggs"] },
  { key: "milk", label: "milk", terms: ["milk", "whole milk", "2% milk"] },
  { key: "bread", label: "bread", terms: ["bread", "loaf", "bakery"] },
  { key: "chicken", label: "chicken", terms: ["chicken", "poultry"] },
  { key: "ground_beef", label: "ground beef", terms: ["ground beef", "beef", "hamburger"] },
  { key: "cereal", label: "cereal", terms: ["cereal", "breakfast cereal"] },
  { key: "rice", label: "rice", terms: ["rice", "jasmine rice", "basmati"] },
  { key: "produce", label: "produce", terms: ["produce", "fruit", "vegetable", "fresh"] },
  { key: "cheese", label: "cheese", terms: ["cheese", "dairy"] },
  { key: "coffee", label: "coffee", terms: ["coffee", "k-cup", "k cup"] },
  { key: "bottled_water", label: "bottled water", terms: ["bottled water", "water"] },
  { key: "toilet_paper", label: "toilet paper", terms: ["toilet paper", "bath tissue", "tp"] },
  { key: "paper_towels", label: "paper towels", terms: ["paper towels", "paper towel"] },
  { key: "laundry_detergent", label: "laundry detergent", terms: ["laundry detergent", "detergent", "pods"] },
  { key: "dish_soap", label: "dish soap", terms: ["dish soap", "dish detergent", "dishwashing"] },
  { key: "diapers", label: "diapers", terms: ["diaper", "diapers", "baby diaper"] },
  { key: "toothpaste", label: "toothpaste", terms: ["toothpaste", "oral care"] },
  { key: "shampoo", label: "shampoo", terms: ["shampoo", "conditioner", "hair care"] },
  { key: "snacks", label: "snacks", terms: ["snack", "snacks", "chips", "crackers"] },
  { key: "pet_food", label: "pet food", terms: ["pet food", "dog food", "cat food"] },
] as const;

const DEAL_LINK_TARGET_RETAILER_FAMILY_KEYS = [
  "walmart",
  "heb",
  "kroger",
  "target",
  "costco",
  "aldi",
  "walgreens",
  "cvs",
  "dollar_general",
  "sams_club",
];

function buildDealLinkSeedSourcesForRequestedArea(requestedLocality: RequestedLocalityContext): DealSourceRegistryRow[] {
  const requestedState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr || "") || "";
  const requestedCity = normalizeText(requestedLocality.requested_city || "");

  const registryRows = DEAL_BRAIN_GROCERY_SOURCE_FAMILY_REGISTRY
    .filter((family) => DEAL_LINK_TARGET_RETAILER_FAMILY_KEYS.includes(family.family_key))
    .map((family, index) => {
      const domain = normalizeText(family.known_domains?.[0] || "").toLowerCase();
      if (!domain) return null;

      const preferredPath = normalizeText(family.preferred_deal_paths?.[0] || family.fallback_deal_paths?.[0] || "/deals");
      const normalizedPath = preferredPath.startsWith("/") ? preferredPath : `/${preferredPath}`;
      const sourceUrl = `https://${domain}${normalizedPath}`;
      if (!isAllowedDealBrainFetchProbeDomain(sourceUrl)) return null;

      const sourceType = /weekly[-_\s]?ad/i.test(normalizedPath)
        ? "weekly_ad"
        : /coupon/i.test(normalizedPath)
          ? "coupon_page"
          : /savings|deal|sale|promo|offer/i.test(normalizedPath)
            ? "store_savings_page"
            : "retailer_deal_page";

      return {
        id: `deal-link-seed-${family.family_key}-${index}`,
        source_name: `${family.display_name} Deals`,
        source_url: sourceUrl,
        source_domain: domain,
        brand_name: family.display_name,
        store_name: family.display_name,
        store_chain: family.display_name,
        source_type: sourceType,
        source_scope: "brand_or_chain",
        country: "US",
        state: requestedState || null,
        city: requestedCity || null,
        is_official_source: true,
        is_active: true,
        crawl_allowed: true,
        trust_score: 0,
        notes: "seeded_nearby_retailer_context",
        metadata: {
          deal_link_seeded: true,
          seed_family_key: family.family_key,
        },
      } as DealSourceRegistryRow;
    })
    .filter((row): row is DealSourceRegistryRow => Boolean(row));

  return registryRows;
}

function inferDealLinkIntentLabels(source: DealSourceRegistryRow, sourceUrl: string, sourcePageLabel: string): string[] {
  const haystack = [
    normalizeText(source.source_name),
    normalizeText(source.store_name),
    normalizeText(source.brand_name),
    normalizeText(source.source_type),
    normalizeText(source.notes),
    normalizeText(sourcePageLabel),
    normalizeText(sourceUrl),
  ].join(" ").toLowerCase();

  const explicitMatches = DEAL_LINK_FLAT_ITEM_INTENTS
    .filter((intent) => intent.terms.some((term) => haystack.includes(term.toLowerCase())))
    .map((intent) => intent.label);

  if (explicitMatches.length > 0) {
    return Array.from(new Set(explicitMatches));
  }

  const isGeneralSavingsPage = /weekly[-_\s]?ad|coupon|savings|deal|sale|promotion|offer|special/i.test(
    `${normalizeText(source.source_type)} ${normalizeText(sourceUrl)} ${normalizeText(sourcePageLabel)}`,
  );

  if (!isGeneralSavingsPage) {
    return [];
  }

  const fallbackIndex = Math.abs(hashString(`${source.id}|${source.source_name}|${sourceUrl}`)) % DEAL_LINK_FLAT_ITEM_INTENTS.length;
  return [DEAL_LINK_FLAT_ITEM_INTENTS[fallbackIndex].label];
}

function buildDealLinkLocationEvidenceText(args: {
  requestedLocality: RequestedLocalityContext;
  source: DealSourceRegistryRow;
  localityEligibility: ShelfProofDealBrainSourceLocalityEligibility;
  radiusVerification: RadiusVerificationResult | null;
}): {
  location_context: string;
  radius_context: string | null;
  location_evidence: string[];
} {
  const locationEvidence: string[] = [];
  const retailerName = buildDealLinkRetailerName(args.source);
  const requestedLocationLabel = normalizeText(args.requestedLocality.raw_location_name)
    || [args.requestedLocality.requested_city, args.requestedLocality.requested_state_abbr].filter(Boolean).join(", ")
    || "near you";
  const registryCity = normalizeText(args.source.city);
  const registryState = normalizeStateNameOrAbbreviation(normalizeText(args.source.state)) || normalizeText(args.source.state);

  if (args.source.source_scope) {
    locationEvidence.push(`registry scope: ${args.source.source_scope}`);
  }

  if (registryCity || registryState) {
    locationEvidence.push(`registry locality: ${[registryCity, registryState].filter(Boolean).join(", ")}`.trim());
  }

  if (args.source.place_id) {
    locationEvidence.push("registry place id available");
  }

  if (args.source.store_id) {
    locationEvidence.push("registry store id available");
  }

  if (args.localityEligibility.can_be_considered_local) {
    locationEvidence.push("locality eligibility passed");
  } else if (args.localityEligibility.can_be_considered_nearby) {
    locationEvidence.push("locality eligibility nearby");
  }

  let locationContext = `${requestedLocationLabel} · ${retailerName}`;
  let radiusContext: string | null = null;

  if (args.radiusVerification?.radius_verified === true) {
    const verifiedPlaceName = normalizeText(args.radiusVerification.verified_place_name);
    const verifiedAddress = normalizeText(args.radiusVerification.verified_address);
    if (verifiedPlaceName) {
      locationEvidence.push(`google places store: ${verifiedPlaceName}`);
    }
    if (verifiedAddress) {
      locationEvidence.push(`google places address: ${verifiedAddress}`);
    }
    if (Number.isFinite(Number(args.radiusVerification.distance_miles))) {
      const distanceMiles = Number(args.radiusVerification.distance_miles);
      radiusContext = `${distanceMiles.toFixed(1)} mi away`;
      locationEvidence.push(`within radius: ${distanceMiles.toFixed(1)} mi away`);
    }
    locationContext = `${requestedLocationLabel} · ${verifiedPlaceName || retailerName}`;
  } else {
    if (registryCity || registryState) {
      radiusContext = `registry area: ${[registryCity, registryState].filter(Boolean).join(", ")}`;
    } else {
      radiusContext = "within selected radius";
    }
  }

  return {
    location_context: locationContext,
    radius_context: radiusContext,
    location_evidence: Array.from(new Set(locationEvidence)),
  };
}

async function collectDealLinksNearMeCards(
  trustedSources: DealSourceRegistryRow[],
  params: ShelfProofDealBrainCollectorParams,
): Promise<{ cards: DealRecord[]; diagnostics: Record<string, unknown> }> {
  const requestedLocality = buildRequestedLocalityContext({
    locationName: params.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    radiusMiles: params.radiusMiles,
  });
  const seededSources = buildDealLinkSeedSourcesForRequestedArea(requestedLocality);
  const safeTrustedSources = Array.isArray(trustedSources) ? trustedSources : [];
  const mergedSources: DealSourceRegistryRow[] = [];
  const mergedSourceKeys = new Set<string>();
  for (const source of [...safeTrustedSources, ...seededSources]) {
    const key = `${normalizeText(source.id)}|${normalizeText(source.source_url)}|${normalizeText(source.source_name)}`;
    if (mergedSourceKeys.has(key)) continue;
    mergedSourceKeys.add(key);
    mergedSources.push(source);
  }

  if (mergedSources.length === 0) {
    return {
      cards: [],
      diagnostics: {
        item_intents_total: DEAL_LINK_FLAT_ITEM_INTENTS.length,
        item_intents_searched: DEAL_LINK_FLAT_ITEM_INTENTS.map((intent) => intent.label),
        item_intents: DEAL_LINK_FLAT_ITEM_INTENTS.map((intent) => intent.label),
        source_count: 0,
        candidate_sources_seen: 0,
        eligible_source_count: 0,
        accepted_source_level_card_count: 0,
        rejected_sources_no_local_signal: 0,
        rejected_sources_nonlocal_registry: 0,
        rejected_sources_generic_online_only: 0,
        rejected_sources_missing_clickable_url: 0,
        rejected_sources_missing_source_domain: 0,
        rejected_sources_radius_or_state_mismatch: 0,
        accepted_google_places_nearby_store: 0,
        accepted_registry_locality: 0,
        accepted_city_zip_area_match: 0,
        rejected_cards_count: 0,
        final_returned_count: 0,
        rejected_source_samples: [],
      },
    };
  }

  const diagnostics = {
    item_intents_total: DEAL_LINK_FLAT_ITEM_INTENTS.length,
    item_intents_searched: DEAL_LINK_FLAT_ITEM_INTENTS.map((intent) => intent.label),
    item_intents: DEAL_LINK_FLAT_ITEM_INTENTS.map((intent) => intent.label),
    source_count: safeTrustedSources.length,
    seeded_source_count: seededSources.length,
    candidate_sources_seen: mergedSources.length,
    eligible_source_count: 0,
    accepted_source_level_card_count: 0,
    rejected_sources_no_local_signal: 0,
    rejected_sources_nonlocal_registry: 0,
    rejected_sources_generic_online_only: 0,
    rejected_sources_missing_clickable_url: 0,
    rejected_sources_missing_source_domain: 0,
    rejected_sources_radius_or_state_mismatch: 0,
    accepted_google_places_nearby_store: 0,
    accepted_registry_locality: 0,
    accepted_city_zip_area_match: 0,
    rejected_cards_count: 0,
    final_returned_count: 0,
    rejected_source_samples: [] as Array<{
      item_intent: string;
      source_name: string;
      source_domain: string | null;
      reason: string;
    }>,
    requested_location_name: requestedLocality.raw_location_name || null,
    requested_state_abbr: requestedLocality.requested_state_abbr || null,
    requested_city: requestedLocality.requested_city || null,
    radius_miles: requestedLocality.radius_miles,
  };

  const addRejectedSample = (itemIntent: string, source: DealSourceRegistryRow, sourceDomain: string | null, reason: string) => {
    if (diagnostics.rejected_source_samples.length >= 12) return;
    diagnostics.rejected_source_samples.push({
      item_intent: itemIntent,
      source_name: normalizeText(source.source_name) || "Unknown source",
      source_domain: sourceDomain,
      reason,
    });
  };

  const radiusVerificationCache = new Map<string, RadiusVerificationResult>();
  const scoredSources = mergedSources
    .map((source, index) => {
      const localityEligibility = evaluateDealBrainSourceLocalityEligibility(source, params);
      const sourceScope = normalizeText(source.source_scope).toLowerCase();
      const sourceUrl = normalizeText(source.source_url);
      const sourceDomain = normalizeText(source.source_domain) || getHostnameFromUrlSafe(sourceUrl) || null;
      const registryState = normalizeStateNameOrAbbreviation(normalizeText(source.state)) || "";
      const registryCity = normalizeText(source.city).toLowerCase();
      const requestedState = normalizeStateNameOrAbbreviation(requestedLocality.requested_state_abbr || "") || "";
      const requestedCity = normalizeText(requestedLocality.requested_city).toLowerCase();
      const registryStateMatch = Boolean(requestedState && registryState && requestedState === registryState);
      const registryCityMatch = Boolean(requestedCity && registryCity && requestedCity === registryCity);
      const registryLocalMatch = registryCityMatch || registryStateMatch || Boolean(source.place_id || source.store_id || source.city || source.state);
      const isSeededSource = source.metadata?.deal_link_seeded === true;
      const sourceHasLocalSignal = Boolean(
        localityEligibility.can_be_considered_local ||
        localityEligibility.can_be_considered_nearby ||
        registryLocalMatch ||
        isSeededSource,
      );

      return {
        source,
        index,
        sourceUrl,
        sourceDomain,
        sourceScope,
        requestedState,
        registryState,
        registryCityMatch,
        registryStateMatch,
        isSeededSource,
        localityEligibility,
        sourceHasLocalSignal,
        registryLocalMatch,
      };
    })
    .filter((entry) => {
      if (!entry.sourceUrl || !/^https?:\/\//i.test(entry.sourceUrl)) {
        diagnostics.rejected_sources_missing_clickable_url += 1;
        diagnostics.rejected_cards_count += 1;
        addRejectedSample("none", entry.source, entry.sourceDomain, "missing_clickable_url");
        return false;
      }
      if (!isAllowedDealBrainFetchProbeDomain(entry.sourceUrl)) {
        diagnostics.rejected_sources_missing_clickable_url += 1;
        diagnostics.rejected_cards_count += 1;
        addRejectedSample("none", entry.source, entry.sourceDomain, "blocked_domain");
        return false;
      }
      if (!entry.sourceDomain) {
        diagnostics.rejected_sources_missing_source_domain += 1;
        diagnostics.rejected_cards_count += 1;
        addRejectedSample("none", entry.source, null, "missing_source_domain");
        return false;
      }
      if (!entry.sourceHasLocalSignal) {
        diagnostics.rejected_sources_no_local_signal += 1;
        diagnostics.rejected_cards_count += 1;
        addRejectedSample("none", entry.source, entry.sourceDomain, "no_local_signal");
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.localityEligibility.can_be_considered_local !== a.localityEligibility.can_be_considered_local) {
        return Number(b.localityEligibility.can_be_considered_local) - Number(a.localityEligibility.can_be_considered_local);
      }
      if (b.localityEligibility.can_be_considered_nearby !== a.localityEligibility.can_be_considered_nearby) {
        return Number(b.localityEligibility.can_be_considered_nearby) - Number(a.localityEligibility.can_be_considered_nearby);
      }

      const aTrust = Number.isFinite(Number(a.source.trust_score)) ? Number(a.source.trust_score) : 0;
      const bTrust = Number.isFinite(Number(b.source.trust_score)) ? Number(b.source.trust_score) : 0;
      if (bTrust !== aTrust) return bTrust - aTrust;

      const aOfficial = a.source.is_official_source === true ? 1 : 0;
      const bOfficial = b.source.is_official_source === true ? 1 : 0;
      if (bOfficial !== aOfficial) return bOfficial - aOfficial;

      const aName = normalizeText(a.source.source_name).toLowerCase();
      const bName = normalizeText(b.source.source_name).toLowerCase();
      if (aName !== bName) return aName.localeCompare(bName);

      return a.index - b.index;
    })
    .slice(0, Math.max(12, Math.min(36, (params.limit || 20) * 2)));

  diagnostics.eligible_source_count = scoredSources.length;

  const cards: DealRecord[] = [];
  const cardCountByRetailer = new Map<string, number>();
  const requestedCityToken = normalizeText(requestedLocality.requested_city).toLowerCase();
  const requestedZip = (normalizeText(requestedLocality.raw_location_name).match(/\b\d{5}\b/) || [""])[0].trim();

  for (const entry of scoredSources) {
    const sourceStateMismatch = Boolean(
      entry.requestedState &&
      entry.registryState &&
      entry.requestedState !== entry.registryState,
    );

    if (sourceStateMismatch) {
      diagnostics.rejected_sources_nonlocal_registry += 1;
      diagnostics.rejected_cards_count += 1;
      addRejectedSample("none", entry.source, entry.sourceDomain, "nonlocal_registry_state_mismatch");
      continue;
    }

    const plannedSource = {
      source_name: entry.source.source_name,
      store_name: entry.source.store_name || entry.source.brand_name || entry.source.source_name,
      source_url: entry.source.source_url,
      deal_url: entry.source.source_url,
      source_domain: entry.source.source_domain || getHostnameFromUrlSafe(entry.source.source_url),
    };
    const plannedUrls = buildDealBrainPlannedUrlsForSource(plannedSource).plannedUrls;
    const sourceVariants = Array.from(new Set([entry.source.source_url, ...plannedUrls]))
      .filter((value): value is string => Boolean(value) && isAllowedDealBrainFetchProbeDomain(value));
    const maxVariants = entry.localityEligibility.can_be_considered_local || entry.localityEligibility.can_be_considered_nearby
      ? 3
      : 1;

    const verificationCacheKey = createDealBrainSourceIdentityKey(entry.source);
    let radiusVerification = radiusVerificationCache.get(verificationCacheKey) || null;
    if (!radiusVerification && (entry.localityEligibility.can_be_considered_local || entry.registryLocalMatch || entry.isSeededSource)) {
      radiusVerification = await verifyDealPlaceWithinRadius(
        {
          id: entry.source.id,
          display_title: entry.source.source_name,
          display_subtitle: [entry.source.store_name, entry.source.brand_name, entry.source.notes]
            .map((value) => normalizeText(value))
            .filter(Boolean)
            .join(" · "),
          business_name: entry.source.brand_name || entry.source.store_chain || entry.source.store_name || entry.source.source_name,
          store_name: entry.source.store_name || entry.source.source_name,
          source_name: entry.source.source_name,
          source_url: entry.source.source_url,
          deal_url: entry.source.source_url,
          sale_terms: normalizeText(entry.source.notes || entry.source.source_type),
        },
        requestedLocality,
      );
      radiusVerificationCache.set(verificationCacheKey, radiusVerification);
    }

    const hasRadiusEvidence = Boolean(
      radiusVerification?.radius_verified === true
      || entry.localityEligibility.can_be_considered_local
      || entry.localityEligibility.can_be_considered_nearby,
    );
    const hasRegistryEvidence = Boolean(entry.registryCityMatch || entry.registryStateMatch || entry.registryLocalMatch);
    const isGenericOnlineOnly = entry.sourceScope === "online" && !hasRadiusEvidence && !hasRegistryEvidence;
    const radiusOrStateMismatch = Boolean(
      radiusVerification &&
      radiusVerification.radius_verified === false &&
      normalizeText(radiusVerification.radius_reject_reason),
    );

    if (isGenericOnlineOnly) {
      diagnostics.rejected_sources_generic_online_only += 1;
      diagnostics.rejected_cards_count += 1;
      addRejectedSample("none", entry.source, entry.sourceDomain, "generic_online_only");
      continue;
    }

    if (radiusOrStateMismatch && !hasRegistryEvidence) {
      diagnostics.rejected_sources_radius_or_state_mismatch += 1;
      diagnostics.rejected_cards_count += 1;
      addRejectedSample("none", entry.source, entry.sourceDomain, "radius_or_state_mismatch");
      continue;
    }

    if (!hasRadiusEvidence && !hasRegistryEvidence) {
      diagnostics.rejected_sources_no_local_signal += 1;
      diagnostics.rejected_cards_count += 1;
      addRejectedSample("none", entry.source, entry.sourceDomain, "missing_location_evidence");
      continue;
    }

    if (radiusVerification?.radius_verified === true) {
      diagnostics.accepted_google_places_nearby_store += 1;
    }
    if (hasRegistryEvidence) {
      diagnostics.accepted_registry_locality += 1;
    }

    const urlAreaText = `${entry.sourceUrl} ${normalizeText(entry.source.notes)}`.toLowerCase();
    const hasCityZipAreaMatch = Boolean(
      (requestedCityToken && urlAreaText.includes(requestedCityToken))
      || (requestedZip && urlAreaText.includes(requestedZip)),
    );
    if (hasCityZipAreaMatch) {
      diagnostics.accepted_city_zip_area_match += 1;
    }

    const evidence = buildDealLinkLocationEvidenceText({
      requestedLocality,
      source: entry.source,
      localityEligibility: entry.localityEligibility,
      radiusVerification,
    });
    if (radiusVerification?.radius_verified === true) {
      evidence.location_evidence.push("accepted: google places nearby store");
    }
    if (hasRegistryEvidence) {
      evidence.location_evidence.push("accepted: registry locality match");
    }
    if (hasCityZipAreaMatch) {
      evidence.location_evidence.push("accepted: city/zip area signal");
    }

    const retailerName = buildDealLinkRetailerName(entry.source);
    const retailerKey = retailerName.toLowerCase();
    const retailerCount = cardCountByRetailer.get(retailerKey) || 0;
    if (retailerCount >= 3) {
      continue;
    }

    const titleBase = retailerName;
    const sourceDomain = entry.source.source_domain || getHostnameFromUrlSafe(entry.source.source_url);
    const pageLabel = buildDealLinkPageLabel(entry.source.source_url, entry.source.source_type);
    const matchedIntentLabels = inferDealLinkIntentLabels(entry.source, entry.source.source_url, pageLabel);
    if (matchedIntentLabels.length === 0) {
      diagnostics.rejected_sources_no_local_signal += 1;
      diagnostics.rejected_cards_count += 1;
      addRejectedSample("none", entry.source, sourceDomain, "no_item_intent_association");
      continue;
    }
    const intentLabel = matchedIntentLabels[0];

    const descriptionBase = [
      pageLabel,
      `intent: ${intentLabel}`,
      evidence.location_context,
      evidence.radius_context,
    ].filter(Boolean).join(" · ");

    for (const [variantIndex, url] of sourceVariants.slice(0, maxVariants).entries()) {
      const variantLabel = buildDealLinkPageLabel(url, entry.source.source_type);
      const resolvedTitle = truncate(`${intentLabel} deals near me · ${titleBase}`.trim(), 140);
      const resolvedSnippet = truncate(
        variantIndex === 0 ? descriptionBase : `${variantLabel} · ${descriptionBase}`,
        180,
      );
      const sourceHash = hashString(`${entry.source.id}|${url}|${requestedLocality.raw_location_name}|${variantLabel}`);
      const distanceMiles = radiusVerification?.radius_verified === true && Number.isFinite(Number(radiusVerification.distance_miles))
        ? Number(radiusVerification.distance_miles)
        : Number.isFinite(Number(entry.localityEligibility.computed_distance_miles))
          ? Number(entry.localityEligibility.computed_distance_miles)
          : null;

      cards.push({
        id: `deal-link-${sourceHash}`,
        display_title: resolvedTitle,
        display_subtitle: resolvedSnippet,
        product_name: resolvedTitle,
        store_name: retailerName,
        business_name: retailerName,
        deal_category: "deal_link",
        deal_type: "link",
        sale_terms: resolvedSnippet,
        deal_url: url,
        source_url: url,
        source_name: entry.source.source_name,
        source_domain: sourceDomain,
        source_thumbnail_url: null,
        source_image_url: null,
        image_url: undefined,
        thumbnail_url: undefined,
        found_at: new Date().toISOString(),
        local_relevance_type: "online_but_locally_usable",
        radius_verified: Boolean(radiusVerification?.radius_verified || entry.localityEligibility.can_be_considered_local || entry.registryLocalMatch),
        distance_miles: distanceMiles,
        verified_latitude: radiusVerification?.verified_latitude ?? null,
        verified_longitude: radiusVerification?.verified_longitude ?? null,
        verified_place_name: radiusVerification?.verified_place_name ?? entry.source.store_name ?? entry.source.source_name,
        verified_address: (radiusVerification?.verified_address ?? [entry.source.city, entry.source.state].filter(Boolean).join(", ")) || null,
        proximity_label: Number.isFinite(distanceMiles as number) ? `${Number(distanceMiles).toFixed(1)} mi away` : evidence.radius_context || undefined,
        radius_reject_reason: null,
        deal_display_mode: "view_offer",
        price_confidence: "unknown",
        retailer_name: retailerName,
        location_context: evidence.location_context,
        radius_context: evidence.radius_context,
        source_type: entry.source.source_type,
        source_scope: entry.source.source_scope,
        location_evidence: evidence.location_evidence,
        source_link_kind: variantLabel,
        deal_feed_source: "deal_link",
        status: "active",
        proof_photo_url: null,
      } as DealRecord);

      diagnostics.accepted_source_level_card_count += 1;
      cardCountByRetailer.set(retailerKey, (cardCountByRetailer.get(retailerKey) || 0) + 1);
      if ((cardCountByRetailer.get(retailerKey) || 0) >= 3) {
        break;
      }
    }
  }

  const dedupedCards = dedupeDeals(cards, params.limit || DEFAULT_LIMIT);
  diagnostics.final_returned_count = dedupedCards.length;

  return {
    cards: dedupedCards,
    diagnostics,
  };
}

function normalizeShelfProofDealBrainCandidateToDealRecord(
  candidate: ShelfProofDealBrainCandidate,
  context: ShelfProofDealBrainCollectorParams,
): DealRecord | null {
  const sourceUrl = normalizeText(candidate.source_url || candidate.deal_url);
  if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) {
    return null;
  }

  const sourceName = normalizeText(candidate.source_name || candidate.store_name || deriveBusinessNameFromUrl(sourceUrl));
  const storeName = normalizeText(candidate.store_name || sourceName || deriveBusinessNameFromUrl(sourceUrl));
  const displayTitle = normalizeText(candidate.display_title || candidate.title || candidate.product_name || "Local deal candidate");
  const displaySubtitle = normalizeText(candidate.display_subtitle || candidate.deal_summary || candidate.description || "Deal candidate from trusted source fetch");
  const foundAt = new Date().toISOString();
  const confidenceScore = Number.isFinite(Number(candidate.confidence))
    ? Number(candidate.confidence)
    : Number.isFinite(Number(candidate.score))
      ? Math.max(0, Math.min(1, Number(candidate.score) / 100))
      : 0.55;

  const localRelevanceType = normalizeText(candidate.local_relevance_type || "online_but_locally_usable");
  const radiusVerified = candidate.radius_verified === true;
  const distanceMiles = Number.isFinite(Number(candidate.distance_miles))
    ? Number(candidate.distance_miles)
    : null;

  return {
    id: normalizeText(candidate.source_id || candidate.id || `app-deal-${hashString(`${sourceUrl}|${displayTitle}`)}`),
    display_title: truncate(displayTitle, 140),
    display_subtitle: truncate(displaySubtitle, 180),
    product_name: truncate(normalizeText(candidate.product_name || displayTitle), 120),
    store_name: truncate(storeName || "Store", 80),
    business_name: truncate(normalizeText(candidate.store_name || sourceName || storeName || "Store"), 80),
    deal_category: inferDealCategory(`${displayTitle} ${displaySubtitle}`),
    deal_type: inferDealType(`${displayTitle} ${displaySubtitle}`),
    sale_price: Number.isFinite(Number(candidate.sale_price)) ? Number(candidate.sale_price) : undefined,
    regular_price: Number.isFinite(Number(candidate.regular_price)) ? Number(candidate.regular_price) : undefined,
    discount_amount: Number.isFinite(Number(candidate.discount_amount)) ? Number(candidate.discount_amount) : undefined,
    discount_percent: Number.isFinite(Number(candidate.discount_percent)) ? Number(candidate.discount_percent) : undefined,
    sale_terms: truncate(normalizeText(candidate.deal_summary || candidate.savings_text || displaySubtitle), 220),
    expires_at: normalizeText(candidate.expiration_date || "") || undefined,
    deal_url: sourceUrl,
    source_url: sourceUrl,
    source_name: sourceName || deriveBusinessNameFromUrl(sourceUrl),
    source_thumbnail_url: normalizeSerpUrl(candidate.metadata?.thumbnail_url),
    source_image_url: normalizeSerpUrl(candidate.metadata?.image_url),
    image_url: undefined,
    thumbnail_url: undefined,
    found_at: foundAt,
    local_relevance_type: localRelevanceType || "online_but_locally_usable",
    deal_visibility_type: "online_but_locally_usable",
    radius_verified: radiusVerified,
    distance_miles: distanceMiles,
    verified_latitude: Number.isFinite(Number(candidate.lat)) ? Number(candidate.lat) : null,
    verified_longitude: Number.isFinite(Number(candidate.lng)) ? Number(candidate.lng) : null,
    verified_place_name: normalizeText(candidate.store_name || "") || null,
    verified_address: normalizeText(candidate.location_text || "") || null,
    proximity_label: Number.isFinite(Number(distanceMiles)) ? `${Number(distanceMiles).toFixed(1)} mi away` : null,
    radius_reject_reason: normalizeText(candidate.reject_reason || "") || null,
    price_confidence: confidenceScore >= 0.75 ? "high" : confidenceScore >= 0.5 ? "medium" : "low",
    metadata: {
      source_fetch_mode: "shelfproof_deal_brain_dynamic_local_source_fetch",
      confidence: Number(confidenceScore.toFixed(3)),
      score: Number((Number.isFinite(Number(candidate.score)) ? Number(candidate.score) : confidenceScore * 100).toFixed(1)),
      intent_key: normalizeText(candidate.intent_key || "") || null,
      source_fetch_status: normalizeText(candidate.classification || "") || null,
      preview_text: normalizeText(candidate.preview_text || "") || null,
      reject_reason: normalizeText(candidate.reject_reason || "") || null,
      selected_product_intents: DEAL_BRAIN_SOURCE_FETCH_INTENT_KEYS,
      location_name: normalizeText(context.locationName || "") || null,
      radius_miles: Number(context.radiusMiles),
      database_write_enabled: false,
      public_verified_output_enabled: false,
      ai_extraction_enabled: false,
    },
    deal_feed_source: "app_identified",
    status: "needs_confirmation",
    proof_photo_url: null,
    created_at: foundAt,
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  const startTimeMs = Date.now();
  const responseFlags = {
    serpapi_enabled: SERPAPI_ENABLED,
    database_write_enabled: false,
    public_verified_output_enabled: false,
    ai_extraction_enabled: false,
    deal_brain_source_fetch_enabled: DEAL_BRAIN_SOURCE_FETCH_ENABLED,
  };
  console.info("DISCOVER_LOCAL_DEALS_START", {
    method: req.method,
  });

  try {
    if (req.method !== "POST") {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Use POST with latitude, longitude, and radiusMiles.",
          deals: [],
          ...responseFlags,
        },
        405,
      );
    }

    let body: DiscoverLocalDealsRequest = {};
    try {
      body = (await req.json()) as DiscoverLocalDealsRequest;
    } catch {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message: "Request body must be valid JSON.",
          deals: [],
          ...responseFlags,
        },
        400,
      );
    }

    const latitude = toFiniteNumber(body.latitude);
    const longitude = toFiniteNumber(body.longitude);
    const radiusMilesRaw = toFiniteNumber(body.radiusMiles);
    const radiusMiles = radiusMilesRaw ?? DEFAULT_RADIUS_MILES;
    const limit = parsePositiveInt(body.limit, DEFAULT_LIMIT);
    const locationName = normalizeText(body.locationName);
    const searchTerm = normalizeText(body.searchTerm);
    const dealCategories = sanitizeDealCategories(body.dealCategories);
    const forceRefresh = toBoolean(body.forceRefresh);
    const probeSourceNameHint = normalizeText(body.probeSourceNameHint);
    const probeSourceDomainHint = normalizeText(body.probeSourceDomainHint);
    const requestedLocality = buildRequestedLocalityContext({
      locationName,
      latitude,
      longitude,
      radiusMiles,
    });

    const hasValidLatitude = latitude !== null && latitude >= -90 && latitude <= 90;
    const hasValidLongitude = longitude !== null && longitude >= -180 && longitude <= 180;
    const hasValidRadius = Number.isFinite(radiusMiles) && radiusMiles >= MIN_RADIUS_MILES && radiusMiles <= MAX_RADIUS_MILES;

    if (!hasValidLatitude || !hasValidLongitude || !hasValidRadius) {
      return jsonResponse(
        {
          success: false,
          source: "discover-local-deals",
          message:
            "Invalid input. latitude must be -90..90, longitude must be -180..180, and radiusMiles must be 1..100.",
          deals: [],
          ...responseFlags,
        },
        400,
      );
    }

    console.info("DISCOVER_LOCAL_DEALS_INPUT_VALID", {
      latitude,
      longitude,
      radiusMiles,
      limit,
      has_location_name: Boolean(locationName),
      has_search_term: Boolean(searchTerm),
      deal_categories_count: dealCategories.length,
      force_refresh: forceRefresh,
      has_probe_source_name_hint: Boolean(probeSourceNameHint),
      has_probe_source_domain_hint: Boolean(probeSourceDomainHint),
    });

    console.info("DISCOVER_LOCAL_DEALS_PROVIDER_SELECTED", {
      provider: DEAL_SEARCH_PROVIDER,
      cache_enabled: Boolean(supabase),
    });
    console.info("DISCOVER_LOCAL_DEALS_CACHE_VERSION", {
      cache_version: DEAL_DISCOVERY_CACHE_VERSION,
    });
    console.info("DISCOVER_LOCAL_DEALS_LOCALITY_CONTEXT", requestedLocality);

    if (RUN_LOCALITY_GUARD_SELF_TESTS) {
      runLocalityGuardSelfTests();
    }

    const cacheKey = buildCacheKey({
      latitude,
      longitude,
      radiusMiles,
      locationName,
      searchTerm,
      dealCategories,
    });

    console.info("DISCOVER_LOCAL_DEALS_CACHE_CHECK", {
      cache_key: cacheKey,
      force_refresh: forceRefresh,
    });

    console.info("DISCOVER_LOCAL_DEALS_CACHE_MISS", {
      cache_key: cacheKey,
      reason: forceRefresh ? "force_refresh" : "no_cached_results",
    });

    if (DEAL_BRAIN_SOURCE_FETCH_ENABLED) {
      const dealBrainContext: ShelfProofDealBrainCollectorParams = {
        latitude,
        longitude,
        radiusMiles,
        limit,
        locationName,
        searchTerm,
        dealCategories,
        probeSourceNameHint,
        probeSourceDomainHint,
      };

      const itemIntentPlan = planDealBrainItemIntentStub({
        search_term: searchTerm || null,
        deal_categories: dealCategories,
        location_name: locationName || null,
        latitude,
        longitude,
        radius_miles: radiusMiles,
      });

      console.info(
        "SHELFPROOF_DEAL_BRAIN_ITEM_INTENT_PLAN_SUMMARY",
        summarizeDealBrainItemIntentPlan(itemIntentPlan),
      );

      if (SHELFPROOF_DEAL_INTENT_HELPER_INTEGRATION_ENABLED === true) {
        const disabledDealIntentHelperPreview = buildDisabledDealIntentHelperIntegrationPreview({
          search_term: searchTerm || null,
          deal_categories: dealCategories,
          location_name: locationName || null,
          latitude,
          longitude,
          radius_miles: radiusMiles,
        });
        void disabledDealIntentHelperPreview;
      }

      const trustedSources = await loadTrustedDealSourcesForDealBrain(dealBrainContext);
      const dealLinksResult = await collectDealLinksNearMeCards(trustedSources, {
        ...dealBrainContext,
        trustedSources,
        trustedSourcePlans: [],
        rawRequest: body as unknown as Record<string, unknown>,
        requestedLocality,
      });

      const dedupedDeals = dedupeDeals(dealLinksResult.cards, limit);

      console.info("DEAL_LINKS_NEAR_ME_SUMMARY", {
        source_registry_count: trustedSources.length,
        returned_cards: dedupedDeals.length,
        card_diagnostics: dealLinksResult.diagnostics,
        database_write_enabled: false,
        public_verified_output_enabled: false,
        ai_extraction_enabled: false,
      });

      return successResponse({
        source: "shelfproof_deal_brain",
        latitude,
        longitude,
        radiusMiles,
        location_name: locationName || null,
        provider: DEAL_SEARCH_PROVIDER,
        cached: false,
        deals: dedupedDeals,
        results: dedupedDeals,
        deal_link_cards: dedupedDeals,
        deal_link_diagnostics: dealLinksResult.diagnostics,
        quality_summary: {
          total_candidates: dedupedDeals.length,
          returned_count: dedupedDeals.length,
          rejected_by_normalization_count: 0,
          diagnostics: dealLinksResult.diagnostics,
        },
        candidate_count: dedupedDeals.length,
        extracted_deal_count: dedupedDeals.length,
        safe_for_user_facing_results: true,
        legacy_provider_disabled: true,
        ...responseFlags,
      });
    }

    return successResponse({
      source: "shelfproof_deal_brain",
      latitude,
      longitude,
      radiusMiles,
      deals: [],
      results: [],
      quality_summary: {
        total_candidates: 0,
        returned_count: 0,
      },
      provider: DEAL_SEARCH_PROVIDER,
      cached: false,
      legacy_provider_disabled: true,
      candidate_count: 0,
      extracted_deal_count: 0,
      safe_for_user_facing_results: false,
      ...responseFlags,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("DISCOVER_LOCAL_DEALS_ERROR", {
      message: errorMessage,
      latency_ms: Date.now() - startTimeMs,
    });

    return successResponse({
      source: "discover-local-deals",
      message: "Unable to discover local deals right now.",
      deals: [],
      provider: DEAL_SEARCH_PROVIDER,
      cached: false,
      degraded: true,
      error_message: errorMessage,
      ...responseFlags,
    });
  }
});
