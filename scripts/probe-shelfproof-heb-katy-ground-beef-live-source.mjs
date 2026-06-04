import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexPath = path.join(repoRoot, "supabase", "functions", "discover-local-deals", "index.ts");

const PROBE_URL = "https://www.heb.com/weekly-ad/katy";
const OFFICIAL_HOSTNAMES = new Set(["www.heb.com", "heb.com"]);
const LOCATION_CONTEXT = {
  locationName: "Katy",
  state: "TX",
  radiusMiles: 10,
};
const ITEM_INTENT = "ground_beef";
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CONTENT_LENGTH_BYTES = 350000;
const MAX_PREVIEW_CHARS = 6000;
const MAX_CANDIDATE_PREVIEW = 5;
const MAX_REQUESTS = 2;
const MAX_REDIRECTS = 1;

const GROUND_BEEF_TERMS = ["ground beef", "beef", "hamburger meat", "80/20 beef", "ground chuck"];
const MILK_TERMS = ["milk", "whole milk", "2% milk", "skim milk"];
const WEEKLY_TERMS = ["weekly ad", "weekly flyer", "flyer", "weekly specials", "sale", "save", "valid", "expires"];
const PRIVATE_SURFACE_PATTERN = /(private|account|login|inbox|profile|checkout|receipt|sign\s*in|required\s*login)/i;
const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);
const SUPPORTED_CONTENT_TYPE_PATTERN = /text\/html|text\/plain|application\/xhtml\+xml/i;

function normalizeHostname(hostname) {
  return String(hostname || "").trim().toLowerCase().replace(/^www\./, "");
}

function isAllowedHebHostname(hostname) {
  const normalized = String(hostname || "").trim().toLowerCase();
  return OFFICIAL_HOSTNAMES.has(normalized);
}

function isOfficialHebUrl(urlValue) {
  try {
    const parsed = new URL(urlValue);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }
    return isAllowedHebHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function getSourceDomain(urlValue) {
  try {
    return normalizeHostname(new URL(urlValue).hostname);
  } catch {
    return normalizeHostname("");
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
    const hasBeefTerm = GROUND_BEEF_TERMS.some((term) => lower.includes(term));
    const hasMilkTerm = MILK_TERMS.some((term) => lower.includes(term));
    const hasWeeklyTerm = WEEKLY_TERMS.some((term) => lower.includes(term));
    return hasBeefTerm || hasMilkTerm || hasWeeklyTerm;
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

async function fetchManual(url, summary) {
  if (summary.request_count >= MAX_REQUESTS) {
    throw new Error("request_limit_exceeded");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    summary.attempted_fetch = true;
    summary.request_count += 1;
    return await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      credentials: "omit",
      headers: {
        Accept: "text/html,text/plain;q=0.9,*/*;q=0.5",
        "User-Agent": "ShelfProof-HEB-Katy-GroundBeef-LocalDiagnosticsProbe/1.0",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function readTextWithinLimit(response, maxBytes) {
  if (!response.body) {
    return { text: "", bytes: 0, exceeded: false };
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let exceeded = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    const chunk = value || new Uint8Array();
    total += chunk.byteLength;
    if (total > maxBytes) {
      exceeded = true;
      break;
    }
    chunks.push(chunk);
  }

  try {
    await reader.cancel();
  } catch {
    // Reader cancel best-effort only.
  }

  if (exceeded) {
    return { text: "", bytes: total, exceeded: true };
  }

  const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  return { text: buffer.toString("utf8"), bytes: total, exceeded: false };
}

async function main() {
  const summary = {
    source_url: PROBE_URL,
    initial_url: PROBE_URL,
    final_url: PROBE_URL,
    source_domain: getSourceDomain(PROBE_URL),
    location_context: LOCATION_CONTEXT,
    item_intent: ITEM_INTENT,
    request_count: 0,
    attempted_fetch: false,
    http_status: null,
    final_http_status: null,
    content_type: null,
    redirected: false,
    redirect_count: 0,
    redirect_chain: [],
    blocked_reason: null,
    content_length: null,
    preview_chars: 0,
    contains_ground_beef_terms: false,
    matched_ground_beef_terms: [],
    contains_milk_terms: false,
    matched_milk_terms: [],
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
  };

  try {
    if (!isOfficialHebUrl(PROBE_URL)) {
      summary.blocked_reason = "non_official_or_invalid_source_url";
      summary.safety_notes.push("Probe URL must be official H-E-B http/https domain.");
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

    try {
      runPreflight();
    } catch (error) {
      summary.blocked_reason = "preflight_failed";
      summary.safety_notes.push("Mandatory preflight failed; no network request was attempted.");
      summary.error = String(error?.message || error);
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }
    summary.safety_notes.push("Preflight safety checklist passed immediately before fetch attempt.");

    let response = await fetchManual(PROBE_URL, summary);
    summary.http_status = Number(response.status);
    summary.final_http_status = Number(response.status);
    summary.content_type = response.headers.get("content-type") || null;
    summary.final_url = response.url || PROBE_URL;

    const firstLocationHeader = response.headers.get("location");
    const firstIsRedirect = REDIRECT_STATUSES.has(Number(response.status));
    if (firstIsRedirect) {
      summary.redirected = true;
      if (!firstLocationHeader) {
        summary.blocked_reason = "redirect_without_location_header";
        summary.safety_notes.push("Redirect response missing location header.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      let redirectTarget;
      try {
        redirectTarget = new URL(firstLocationHeader, PROBE_URL).toString();
      } catch {
        summary.blocked_reason = "redirect_location_invalid";
        summary.safety_notes.push("Redirect location header could not be resolved.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      const redirectUrl = new URL(redirectTarget);
      if (!["http:", "https:"].includes(redirectUrl.protocol)) {
        summary.blocked_reason = "redirect_protocol_unsupported";
        summary.safety_notes.push("Redirect protocol must be http/https.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      if (!isAllowedHebHostname(redirectUrl.hostname)) {
        summary.blocked_reason = "redirected_to_non_heb_domain";
        summary.safety_notes.push("Redirect target is outside official H-E-B domain family.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      if (summary.redirect_count + 1 > MAX_REDIRECTS) {
        summary.blocked_reason = "redirect_limit_exceeded";
        summary.safety_notes.push("Redirect count would exceed configured limit.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      summary.redirect_count += 1;
      summary.redirect_chain.push({
        from: PROBE_URL,
        to: redirectTarget,
        status: summary.http_status,
      });

      if (summary.request_count + 1 > MAX_REQUESTS) {
        summary.blocked_reason = "request_limit_exceeded";
        summary.safety_notes.push("Following redirect would exceed request safety limit.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }

      response = await fetchManual(redirectTarget, summary);
      summary.final_url = response.url || redirectTarget;
      summary.final_http_status = Number(response.status);
      summary.content_type = response.headers.get("content-type") || null;

      if (REDIRECT_STATUSES.has(Number(response.status))) {
        summary.blocked_reason = "additional_redirect_blocked";
        summary.safety_notes.push("Second redirect blocked to enforce one-redirect maximum.");
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
        process.exit(1);
      }
    }

    if (!isOfficialHebUrl(summary.final_url || PROBE_URL)) {
      summary.blocked_reason = "response_url_non_heb_domain";
      summary.safety_notes.push("Final response URL is not an official H-E-B domain.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const supportedType = SUPPORTED_CONTENT_TYPE_PATTERN.test(summary.content_type || "");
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

    const boundedBody = await readTextWithinLimit(response, MAX_CONTENT_LENGTH_BYTES);
    summary.content_length = boundedBody.bytes;
    if (boundedBody.exceeded) {
      summary.blocked_reason = "content_size_exceeds_limit";
      summary.safety_notes.push("Fetched content exceeds diagnostics safety limit.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const bodyText = boundedBody.text;
    if (PRIVATE_SURFACE_PATTERN.test(bodyText)) {
      summary.blocked_reason = "appears_private_or_login_required";
      summary.safety_notes.push("Response appears account/private scoped; probe stopped.");
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      process.exit(1);
    }

    const text = stripHtmlToText(bodyText);
    const preview = text.slice(0, MAX_PREVIEW_CHARS);
    summary.preview_chars = preview.length;

    const matchedGroundBeefTerms = findMatchedTerms(text, GROUND_BEEF_TERMS);
    const matchedMilkTerms = findMatchedTerms(text, MILK_TERMS);
    const matchedWeeklyTerms = findMatchedTerms(text, WEEKLY_TERMS);

    summary.contains_ground_beef_terms = matchedGroundBeefTerms.length > 0;
    summary.matched_ground_beef_terms = matchedGroundBeefTerms;
    summary.contains_milk_terms = matchedMilkTerms.length > 0;
    summary.matched_milk_terms = matchedMilkTerms;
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
      initial_url: PROBE_URL,
      final_url: PROBE_URL,
      source_domain: getSourceDomain(PROBE_URL),
      location_context: LOCATION_CONTEXT,
      item_intent: ITEM_INTENT,
      request_count: 0,
      attempted_fetch: false,
      http_status: null,
      final_http_status: null,
      content_type: null,
      redirected: false,
      redirect_count: 0,
      redirect_chain: [],
      content_length: null,
      preview_chars: 0,
      contains_ground_beef_terms: false,
      matched_ground_beef_terms: [],
      contains_milk_terms: false,
      matched_milk_terms: [],
      contains_weekly_ad_terms: false,
      matched_weekly_terms: [],
      parser_candidate_count: 0,
      candidate_preview_count: 0,
      safety_notes: ["Probe aborted due to network or runtime error before diagnostics completion."],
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
