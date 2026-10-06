# PromptAssist — Update (v19)

Changes since v18. Full detail is in the v19 section of `DOCUMENTATION.md`.

## What changed

1. **Critique retry cap: 1 → 2.** A failed self-critique check gets one more correct-and-recheck
   pass, and an invalid critique response now gets a real retry. At most 2 critique calls per run.
   (`pipeline.js` default and the value passed in `background.js`.)

2. **Numbering / list formatting fix** (`site-adapters.js`, `content-script.js`, `floating-ui.js`,
   `sidepanel.js`).
   - Reading the input box now walks the DOM block by block instead of using `innerText`, so
     blank lines are no longer doubled and real lists keep their `1.` / `2.` / `-` markers.
   - Writing now tries a synthetic text paste first, then line-by-line insertion, then the old
     whole-text insert. After each attempt the box is read back and checked; if nothing
     verifies, the UI says to check the layout instead of reporting success.
   - `setText` is now async, and callers were updated.

3. **Grammar check moved to the last step and removed from the recap.** Order is now
   audit → structural → (reasoning) → (example) → critique → grammar. Because grammar now sees
   the enhanced prompt, its output is discarded if it changes the line count, the XML-style
   tags, the `[bracketed placeholders]`, or moves the length by more than 15%
   (`grammarOutputIsSafe` in `pipeline.js`). Audit, structural and critique now see the draft
   exactly as typed.

4. **ChatGPT composer update (September 2026 layout).** The new composer is a ProseMirror
   `div[contenteditable][role="textbox"]` inside `form[data-chatgpt-composer]`, with no
   `#prompt-textarea`. The adapter checks the new selectors first, keeps the legacy ones, only
   accepts a visible element, and recognizes project conversations (`/g/<project>/c/<id>`) as
   follow-ups.

5. **Model fallback** (`gemini.js`). Primary `gemini-3.5-flash-lite`; fallback
   `gemini-3.1-flash-lite`, same endpoint and API key. The fallback is used only when the
   primary is unavailable (404, a 429 that persists after one retry, or any 5xx). Bad
   key / bad request (400/401/403) and malformed or invalid responses do not trigger it. After
   a primary failure it is skipped for 2 minutes.

6. **Manifest.** Extension name is now "PromptAssist by NPC". (`version` stays `0.1.0`; Chrome
   requires the field.)

## Not verified live

Tested with mocked Gemini responses and simulated editors only (51 checks, all passing). Not
yet tried in Chrome against the real ChatGPT, Gemini or Claude pages. If numbering still looks
wrong after loading v19, or ChatGPT's input isn't found, those are the first two things to
re-check.

## Known limitations

- The grammar guard rejects the whole grammar result, not part of it. Very short prompts can
  fail the 15% length check on legitimate fixes (for example `dont do it` → `Don't do it.`).
- A few sentences in the grammar and critique prompt texts ("runs FIRST", "already been through
  a mechanical grammar pass") are now stale. The prompts were not edited.
