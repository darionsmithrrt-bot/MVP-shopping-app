import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");

const PROBE_URL = "https://www.ktasuperstores.com/weekly-savings";
const OFFICIAL_DOMAIN = "ktasuperstores.com";
const LOCATION_CONTEXT = {
  locationName: "Kailua-Kona",
  state: "HI",
  island: "Big Island",
  radiusMiles: 50,
};
const ITEM_INTENT = "eggs";
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CONTENT_LENGTH_BYTES = 350000;
const MAX_PREVIEW_CHARS = 6000;
const MAX_CANDIDATE_PREVIEW = 5;

const EGG_TERMS = ["eggs", "dozen eggs", "large eggs", "18 count eggs"];
const WEEKLY_TERMS = ["weekly ad", "weekly savings", "sale", "save", "valid", "expires"];

function normalizeHostname(hostname) {
  return String(hostname || "").trim().toLowerCase().replace(/^www\./, "");
}

function isOfficialKtaUrl(urlValue) {
  try {
    const parsed = new URL(urlValue);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    const host = normalizeHostname(parsed.hostname);
    return host === OFFICIAL_DOMAIN;
  } catch {
    return false;
  }
}

function stripHtmlToText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function findMatchedTerms(text, terms) {
  const lower = text.toLowerCase();
  return terms.filter((term) => lower.includes(term.toLowerCase()));
}

function buildCandidateLines(text) {
  const lines = text
    .split(/\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.filter((line) => {
    const lower = line.toLowerCase();
    const hasEggTerm = EGG_TERMS.some((term) => lower.includes(term));
    const hasWeeklyTerm = WEEKLY_TERMS.some((term) => lower.includes(term));
    return hasEggTerm || hasWeeklyTerm;
  });
}

function verifyRuntimeFlags(indexText) {
  const required = [
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_TEST_FETCH_ELIGIBILITY\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_DEAL_BRAIN_SINGLE_SOURCE_FETCH_PROBE\s*=\s*false\s*;/,
    /const\s+ENABLE_SHELFPROOF_FIRST_RUN_LIVE_FETCH_PROBE\s*=\s*false\s*;/,
  ];
  return required.every((pattern) => pattern.test(indexText));
}

function runPreflight() {
  execSync("npm.cmd run test:shelfproof-live-network-preflight-safety", {
    cwd: repoRoot,
    stdio: "inherit",
  });
}

async function main() {
  const summary = {
    source_url: PROBE_URL,
    source_domain: OFFICIAL_DOMAIN,
    location_context: LOCATION_CONTEXT,
    item_intent: ITEM_INTENT,
    attempted_fetch: false,
    http_status: null,
    content_type: null,
    final_url: null,
    redirected: false,
    redirect_count: 0,
    blocked_reason: null,
    content_length: null,
    preview_chars: 0,
    contains_egg_terms: false,
    matched_terms: [],
    contains_weekly_ad_terms: false,
    matched_weekly_terms: [],
    parser_candidate_count: 0,
    candidate_preview_count: 0,
    candidate_preview: [],
    safety_notes: [],
    would_call_ai: false,
    would_write_cache: false,
    would_write_database: false,
    would_return_public_cards: false,
    public_output_enabled: false,
    request_count: 0,
  };

  try {
    if (!isOfficialKtaUrl(PROBE_URL)) {
      summary.blocked_reason = "non_official_or_invalid_source_url";
      summary.safety_notes.push("Probe URL must be official KTA http/https domain.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    if (!fs.existsSync(indexPath)) {
      summary.blocked_reason = "index_ts_not_found";
      summary.safety_notes.push("Runtime file missing; refusing probe.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const indexText = fs.readFileSync(indexPath, "utf8");
    if (!verifyRuntimeFlags(indexText)) {
      summary.blocked_reason = "runtime_flags_not_hard_false";
      summary.safety_notes.push("One or more required runtime flags are not hard false.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    runPreflight();
    summary.safety_notes.push("Preflight safety checklist passed immediately before fetch attempt.");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    summary.attempted_fetch = true;
    summary.request_count += 1;

    const response = await fetch(PROBE_URL, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      credentials: "omit",
      headers: {
        Accept: "text/html,text/plain;q=0.9,*/*;q=0.5",
        "User-Agent": "ShelfProof-KTA-Eggs-LocalDiagnosticsProbe/1.0",
      },
    });

    clearTimeout(timeout);

    summary.http_status = Number(response.status);
    summary.content_type = response.headers.get("content-type") || null;
    summary.final_url = response.url || PROBE_URL;

    const locationHeader = response.headers.get("location");
    const isRedirectStatus = response.status >= 300 && response.status < 400;
    if (isRedirectStatus) {
      summary.redirected = true;
      summary.redirect_count = 1;
      if (!locationHeader) {
        summary.blocked_reason = "redirect_without_location_header";
        summary.safety_notes.push("Redirect response missing location header.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      const redirectTarget = new URL(locationHeader, PROBE_URL).toString();
      summary.final_url = redirectTarget;
      if (!isOfficialKtaUrl(redirectTarget)) {
        summary.blocked_reason = "redirected_to_non_kta_domain";
        summary.safety_notes.push("Redirect target is outside official KTA domain.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      summary.blocked_reason = "redirect_not_followed_single_request_limit";
      summary.safety_notes.push("Single-request rule enforced; redirect not followed.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      return;
    }

    if (!isOfficialKtaUrl(summary.final_url || PROBE_URL)) {
      summary.blocked_reason = "response_url_non_kta_domain";
      summary.safety_notes.push("Final response URL is not an official KTA domain.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const supportedType = /text\/html|text\/plain|application\/xhtml\+xml/i.test(summary.content_type || "");
    if (!supportedType) {
      summary.blocked_reason = "unsupported_content_type";
      summary.safety_notes.push("Content type is not suitable for diagnostics parsing.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const contentLengthHeader = response.headers.get("content-length");
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > 0) {
      summary.content_length = declaredLength;
      if (declaredLength > MAX_CONTENT_LENGTH_BYTES) {
        summary.blocked_reason = "content_length_exceeds_limit";
        summary.safety_notes.push("Declared content length exceeds diagnostics safety limit.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }
    }

    const bodyText = await response.text();
    const bodyBytes = Buffer.byteLength(bodyText, "utf8");
    summary.content_length = bodyBytes;
    if (bodyBytes > MAX_CONTENT_LENGTH_BYTES) {
      summary.blocked_reason = "content_size_exceeds_limit";
      summary.safety_notes.push("Fetched content exceeds diagnostics safety limit.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const lowered = bodyText.toLowerCase();
    if (/(account|login|inbox|profile|checkout|receipt|sign\s*in|required\s*login)/i.test(lowered)) {
      summary.blocked_reason = "appears_private_or_login_required";
      summary.safety_notes.push("Response appears account/private scoped; probe stopped.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const text = stripHtmlToText(bodyText);
    const preview = text.slice(0, MAX_PREVIEW_CHARS);
    summary.preview_chars = preview.length;

    const matchedEggTerms = findMatchedTerms(text, EGG_TERMS);
    const matchedWeeklyTerms = findMatchedTerms(text, WEEKLY_TERMS);

    summary.contains_egg_terms = matchedEggTerms.length > 0;
    summary.matched_terms = matchedEggTerms;
    summary.contains_weekly_ad_terms = matchedWeeklyTerms.length > 0;
    summary.matched_weekly_terms = matchedWeeklyTerms;

    const candidateLines = buildCandidateLines(text);
    summary.parser_candidate_count = candidateLines.length;
    summary.candidate_preview_count = Math.min(candidateLines.length, MAX_CANDIDATE_PREVIEW);
    summary.candidate_preview = candidateLines.slice(0, MAX_CANDIDATE_PREVIEW);

    summary.safety_notes.push("Diagnostics-only probe completed with no writes and no runtime activation.");

    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } catch (error) {
    const message = String(error?.message || error);
    const blocked = {
      source_url: PROBE_URL,
      source_domain: OFFICIAL_DOMAIN,
      location_context: LOCATION_CONTEXT,
      item_intent: ITEM_INTENT,
      attempted_fetch: true,
      blocked_reason: "network_or_probe_error",
      error: message,
      would_call_ai: false,
      would_write_cache: false,
      would_write_database: false,
      would_return_public_cards: false,
      public_output_enabled: false,
    };
    process.stdout.write(`${JSON.stringify(blocked, null, 2)}\n`);
    process.exit(1);
  }
}

await main();
