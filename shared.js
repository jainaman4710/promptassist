/**
 * Fetch with exponential backoff retry on 429 (rate limit) responses.
 * PRD requirement: retry with exponential backoff on 429s for both providers.
 * Used by gemini.js — load this script first.
 */
async function fetchWithRetry(url, options, maxRetries = 3) {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, options);
    if (res.status !== 429 || attempt >= maxRetries) {
      if (!res.ok && res.status !== 429) {
        const errText = await res.text().catch(() => "");
        const err = new Error(`Request failed (${res.status}): ${errText.slice(0, 200)}`);
        err.status = res.status; // lets callers (gemini.js model fallback) tell "model unavailable" from "bad key"
        throw err;
      }
      return res;
    }
    const delayMs = 500 * Math.pow(2, attempt);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    attempt += 1;
  }
}
