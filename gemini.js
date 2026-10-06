// Thin wrapper around the Gemini API. Two call variants:
//   callGeminiJSON          - constrained to a strict JSON schema (audit, structural, cot, fewshot)
//   callGeminiJSONFreeform  - JSON mode only, no schema (self-critique — see its own comment below)
//
// MODELS: primary gemini-3.5-flash-lite, with gemini-3.1-flash-lite used ONLY when the
// primary is not working. Both go through the same generativelanguage.googleapis.com
// endpoint and the same API key. 3.5-flash-lite is what self_critique_prompt_v3_gemini.md,
// fewshot_enhance_prompt_v3_gemini.md, and cot_enhance_prompt_v1.md were actually validated
// against ("Gemini flash-lite cascade" in the harness). Model IDs checked against
// https://ai.google.dev/gemini-api/docs/models on 2026-10-06; Gemini retires models on
// short notice, so re-verify there if either starts 404ing.
const GEMINI_PRIMARY_MODEL = "gemini-3.5-flash-lite";
const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models/";
const geminiUrl = (model) => `${GEMINI_BASE_URL}${model}:generateContent`;

// "Not working" means the MODEL is unavailable: 404 (retired/unknown model), 429 (quota or
// rate limit still hit after retries — free-tier quota is tracked per model), or any 5xx
// (overloaded/unavailable). Everything else deliberately does NOT trigger the fallback:
// 400/401/403 are about the request or the key and would fail identically on the other
// model, and malformed-JSON / schema-validation failures are response-quality problems,
// not availability problems.
function isModelUnavailableStatus(status) {
  return status === 404 || status === 429 || (status >= 500 && status <= 599);
}

// After the primary fails, skip it for a short while so the remaining calls in the same
// pipeline run (up to ~7) don't each wait through the primary's retries before falling
// back. The primary is tried again first once this window passes.
const PRIMARY_COOLDOWN_MS = 2 * 60 * 1000;
let primaryUnavailableUntil = 0;

/**
 * POSTs a generateContent body to the primary model, falling back to the fallback model
 * only if the primary is unavailable (see isModelUnavailableStatus). Returns parsed JSON.
 */
async function geminiGenerate(apiKey, body) {
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey, // header, not ?key= query param — keeps the key out of URLs (Network tab, history, referrers)
    },
    body: JSON.stringify(body),
  };

  if (Date.now() >= primaryUnavailableUntil) {
    try {
      // Only one 429 retry on the primary — a second model is available, so waiting
      // through the full backoff here would just delay the fallback.
      const res = await fetchWithRetry(geminiUrl(GEMINI_PRIMARY_MODEL), options, 1);
      if (res.status !== 429) return await res.json();
    } catch (err) {
      if (!(err && isModelUnavailableStatus(err.status))) throw err;
    }
    primaryUnavailableUntil = Date.now() + PRIMARY_COOLDOWN_MS;
    console.warn(`[PromptAssist] ${GEMINI_PRIMARY_MODEL} unavailable — falling back to ${GEMINI_FALLBACK_MODEL}.`);
  }

  const res = await fetchWithRetry(geminiUrl(GEMINI_FALLBACK_MODEL), options);
  if (!res.ok) {
    // fetchWithRetry hands back an exhausted 429 instead of throwing.
    throw new Error(`Request failed (${res.status}): rate limit or quota reached on both ${GEMINI_PRIMARY_MODEL} and ${GEMINI_FALLBACK_MODEL}.`);
  }
  return await res.json();
}

/**
 * Pulls the text out of a Gemini response, or throws an error that actually says WHY
 * it's missing instead of a generic message. A 200 OK with no usable content usually
 * means one of: the prompt was blocked before generation started (promptFeedback.
 * blockReason), a candidate was produced but cut short before any content
 * (candidates[0].finishReason — content can be entirely absent in some of these cases,
 * not just short), or something else, in which case the raw response is surfaced so
 * it's actually diagnosable rather than guessed at.
 */
function extractTextOrThrow(data) {
  const promptFeedback = data?.promptFeedback;
  if (promptFeedback?.blockReason) {
    throw new Error(
      `Gemini blocked the prompt before generating anything (blockReason=${promptFeedback.blockReason}). ` +
      `Full promptFeedback: ${JSON.stringify(promptFeedback)}`
    );
  }

  const candidates = data?.candidates;
  if (!candidates || candidates.length === 0) {
    throw new Error(`Gemini returned zero candidates. Full response: ${JSON.stringify(data).slice(0, 500)}`);
  }

  const candidate = candidates[0];
  if (!candidate.content) {
    throw new Error(
      `Gemini's candidate had no content at all (finishReason=${candidate.finishReason}). ` +
      `This usually means a safety or recitation block on the OUTPUT, not the input — full candidate: ${JSON.stringify(candidate)}`
    );
  }

  const text = candidate.content.parts?.[0]?.text;
  if (!text) {
    throw new Error(
      `Gemini's candidate had content but no usable text part (finishReason=${candidate.finishReason}). ` +
      `Full candidate: ${JSON.stringify(candidate)}`
    );
  }
  return text;
}

/**
 * Calls Gemini with a system instruction + user content, constrained to a JSON schema.
 * @param {string} apiKey
 * @param {string} systemInstruction
 * @param {string} userContent
 * @param {object} responseSchema - Gemini's OpenAPI-subset schema object
 * @returns {Promise<object>} parsed JSON matching responseSchema
 */
async function callGeminiJSON(apiKey, systemInstruction, userContent, responseSchema) {
  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: userContent }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
      temperature: 0.2,
    },
  };

  const data = await geminiGenerate(apiKey, body);
  const text = extractTextOrThrow(data);

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Gemini response was not valid JSON: ${text.slice(0, 200)}`);
  }
}

/**
 * Same as callGeminiJSON, but WITHOUT a responseSchema — JSON mode only.
 *
 * Needed specifically for self_critique_prompt_v3_gemini.md, whose checklist fields are
 * genuinely mixed-type per its own spec (each technique's value is the JSON boolean
 * true/false OR the string "not_flagged" — three possible values, two different JSON
 * types). Gemini's schema system requires one fixed type per field, so forcing this into
 * a strict schema would mean either dropping the three-state distinction or stringifying
 * the booleans — a real behavior change from what was actually tested, not a cosmetic
 * one. This prompt was validated via manual/spreadsheet JSON output, not strict schema
 * enforcement, so freeform mode reproduces the conditions it was actually tested under.
 * The prompt's own text fully specifies the required JSON shape, which is why this is
 * safe without a schema — the schema was never doing the real enforcement work here.
 */
async function callGeminiJSONFreeform(apiKey, systemInstruction, userContent) {
  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: userContent }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  };

  const data = await geminiGenerate(apiKey, body);
  const text = extractTextOrThrow(data);

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Gemini response was not valid JSON: ${text.slice(0, 200)}`);
  }
}
