# PromptAssist by NPC (v19)

A Chrome extension that takes a rough draft prompt and turns it into a structured, improved one. It audits the draft, fills gaps, checks its own work and fixes spelling and grammar. It works in a side panel and as a small floating icon on ChatGPT, Gemini and Claude.

Everything runs in your browser. There is no backend. The only network calls go straight from the extension to the Gemini API with your own key.

---

## 1. Requirements

- Google Chrome (or a Chromium browser with Manifest V3 and Side Panel support)
- A free Gemini API key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey)

---

## 2. Installation

1. Unzip `promptassist_extension_v19.zip` into a folder. Keep that folder; Chrome loads the extension from it.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder (the one that contains `manifest.json`).
5. "PromptAssist by NPC" should now appear. Pin it from the puzzle-piece menu so the toolbar icon is easy to reach.
6. In the extension's details, check that **Site access** is allowed for `chatgpt.com`, `gemini.google.com` and `claude.ai`. Chrome sometimes asks for this per site.

If you ever change the files, use **Remove** and then **Load unpacked** again rather than the reload button. Chrome doesn't always pick up permission changes on a plain reload.

---

## 3. Add your Gemini API key (required)

The extension does nothing until a key is saved. Without one, the side panel shows "Missing API key" and the Enhance button is disabled.

**Where to put it: the extension's Options page.**

1. Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). It starts with `AIza…`.
2. Open the Options page in either of these ways:
   - Go to `chrome://extensions`, find PromptAssist, click **Details**, then **Extension options**.
   - Or right-click the PromptAssist toolbar icon and choose **Options**.
3. Paste the key into the **Gemini API key** field.
4. Click **Save**. You'll see "Saved." Use **Show key** / **Hide key** to check what you pasted.

Notes on the key:

- It is stored in `chrome.storage.local` in your browser profile only. It does not sync across devices or profiles, so enter it again on each one.
- It is stored unencrypted, so use a personal key and don't use this on a shared browser profile.
- It is sent only to `generativelanguage.googleapis.com`, in a request header (not in the URL).
- If you see a 400, 401 or 403 error, the key is wrong or restricted. Re-paste it.

---

## 4. How to use it

There are three ways to run it. All use the same pipeline.

### A. Side panel (works anywhere)

1. Click the PromptAssist toolbar icon to open the side panel.
2. Paste or type your rough draft into **Draft prompt**.
3. Click **Enhance**. A progress list shows each step as it runs.
4. Review the **Enhanced prompt**. It is an editable box, so you can tweak it.
5. Open **Recap — what changed** to see a plain-language summary of the changes.
6. Click **Copy**, or **Send to page** (see below), or **Start over** to go back.

Other buttons: **Clear** empties the draft box.

When the active tab is ChatGPT, Gemini, Claude or one of your custom sites, the panel shows a green "Connected" bar and two extra buttons:

- **Read from page** copies whatever is in that site's chat box into the Draft box.
- **Send to page** writes the enhanced prompt into the chat box. It does not press send. If the page's editor changed the layout, the button reads "Sent (check layout)", so look over the text before you send.

### B. On-page floating icon (ChatGPT, Gemini, Claude)

1. Open one of the three sites and type your draft in the chat box.
2. Click the **✧** icon that sits in the bottom-right corner of the page.
3. A loading card shows progress, then a review card appears with the enhanced prompt (editable) and the recap.
4. Choose:
   - **Apply to page** writes the (possibly edited) text into the chat box.
   - **Try again** re-reads the original draft and runs the whole thing again.
   - **Dismiss** or **✕** closes the card.
5. Click the small **✕** on the icon to hide it for the current page. It comes back on the next page load.

If the icon doesn't show, an ad or annoyance blocker may be hiding it. The toolbar icon's tooltip will tell you, and the side panel still works.

### C. Keyboard shortcut

Press **Ctrl + Shift + E** (**Command + Shift + E** on Mac) on a supported page. This runs the same flow as clicking the on-page icon, with no extra confirmation step. The toolbar badge shows what's happening:

| Badge | Meaning |
|---|---|
| 👁 | The shortcut was received |
| … | Running |
| ! | Something went wrong (see the on-page message) |

If the badge never appears, another app or Chrome's own settings may be using the shortcut. You can change it at `chrome://extensions/shortcuts`.

---

## 5. Features

### Enhancement pipeline

Each run makes several Gemini calls in this order:

1. **Audit.** Checks the draft for the four building blocks of a good prompt: instruction, context, input data and output format. It marks each as present, weak or missing. It also notes the task type, complexity and your intent. If it detects a follow-up message in an ongoing chat, it adapts to that.
2. **Structural enhancement.** Fills the gaps the audit found. It only adds things such as a role, explicit structure or a "don't guess" permission when the audit flagged that they were needed. If the draft is one disorganised block, it reorganises it. It may use line breaks, bullets, numbering and XML-style tags like `<task>` and `<context>`.
3. **Reasoning step (only if flagged).** Adds step-by-step reasoning framing when the task needs it.
4. **Example step (only if flagged).** Adds an example when the task would benefit from one.
5. **Self-critique.** The model checks its own result against the audit and corrects it. It can do up to 2 check-and-fix passes. If a concern remains afterwards, you'll see a warning: "Self-critique flagged a remaining concern… worth a careful read before using it."
6. **Spelling and grammar.** Runs last. It makes mechanical fixes only (spelling, punctuation, capitalisation, agreement), and never rewords or touches pasted code or data. If the result changes the line count, tags, `[placeholders]` or length by more than 15%, it is discarded and the earlier version is kept.

The result and a plain-language recap are shown for you to review. **Nothing is ever applied automatically.**

### Supported sites

- **Built in:** ChatGPT (`chatgpt.com`), Gemini (`gemini.google.com`), Claude (`claude.ai`)
- **Custom sites:** any other AI tool, added from Options (see below)

### Custom sites

Use this if you want PromptAssist on another AI tool, such as `poe.com`.

1. Open **Options** and find **Custom sites**.
2. Type the domain (for example `poe.com`) and click **Add site**.
3. Chrome shows its own permission prompt for that exact site. Click **Allow**.
4. The site works right away, with no extension reload needed.
5. Optional: if the icon grabs the wrong box, enter a **CSS selector override** for that site's input field in the row that appeared. Without one, the extension guesses the largest visible text field near the bottom of the page or the focused field.
6. **Remove** deletes the site and revokes its permission.

### Reliability features

- **Model fallback.** The primary model is `gemini-3.5-flash-lite`. If it is unavailable (404, a rate limit that persists after a retry, or a 5xx error), the extension switches to `gemini-3.1-flash-lite` with the same key. The primary is skipped for 2 minutes after a failure. Bad-key errors do not trigger the fallback.
- **Automatic retries** with backoff on rate-limit (429) responses.
- **Verified writing.** When it inserts text into a chat box, it reads the text back to check that numbering and line breaks survived. If it can't verify, it tells you to check the layout.
- **Recovery injection.** If a tab was already open before you reloaded the extension, the shortcut injects what it needs on the fly. If the page still can't be reached, refresh the tab.

---

## 6. Privacy

- Your draft is sent to Gemini only when you run an enhancement (side panel Enhance, the on-page icon, or the shortcut).
- On supported pages, the extension reads the chat box as you type so it can show its icon. Nothing is sent anywhere at that point.
- It writes into the chat box only when you click **Apply to page** or **Send to page**.
- Nothing else is collected, logged or transmitted.
- The Gemini API key is stored locally and unencrypted (see section 3).

---

## 7. Troubleshooting

| Problem | What to do |
|---|---|
| "Missing API key" and Enhance is greyed out | Save your Gemini key on the Options page (section 3) |
| Request failed (400/401/403) | The key is invalid or restricted. Create a new one and save it again |
| Rate limit or quota reached on both models | You've hit Gemini's free-tier limits. Wait a few minutes and try again |
| On-page icon missing | Refresh the tab. Check Site access in `chrome://extensions`. Try disabling an ad or annoyance blocker for that site. Or use the side panel |
| "Could not find the input field" | The site's layout may have changed. For a custom site, add a CSS selector override in Options |
| Numbering or line breaks look wrong after Apply | Check the text before sending. Use **Copy** and paste manually if needed |
| Shortcut does nothing | Check `chrome://extensions/shortcuts` for a conflict, or use the icon instead |
| Model-not-found (404) errors | Gemini retires model names occasionally. Update the model IDs at the top of `gemini.js` |

---

## 8. Known limitations

- v19 has been tested with simulated Gemini responses and editors, not yet against the live ChatGPT, Gemini and Claude pages. If numbering looks wrong or ChatGPT's input isn't found, those are the first things to re-check.
- The grammar check can reject legitimate fixes on very short prompts because of its 15% length limit (for example `dont do it` → `Don't do it.`).
- There is no cancel button once a run has started.
- Custom sites rely on a best-guess selector unless you provide one.
- Each run makes several Gemini calls (up to about 7), which counts against your free-tier quota.

---

## 9. File overview

| File | Purpose |
|---|---|
| `manifest.json` | Permissions, shortcut, content scripts |
| `background.js` | Service worker: shortcut handling and pipeline orchestration for the on-page flow |
| `content-script.js` | Bridges the page's input box and the extension |
| `site-adapters.js` | Per-site logic to find, read and write the chat box |
| `floating-ui.js` | The on-page icon, loading card and review card |
| `sidepanel.html` / `sidepanel.js` | Side panel UI |
| `options.html` / `options.js` | API key and custom sites |
| `pipeline.js` | The enhancement steps |
| `gemini.js` | Gemini API wrapper and model fallback |
| `schemas.js`, `vendor/zod.bundle.js` | Response validation |
| `shared.js` | Retry helper |
| `styles.css` | Styling |
| `DOCUMENTATION.md`, `update.md`, `IMPLEMENTATION_PLAN.md` | Developer notes (parts of `DOCUMENTATION.md` predate v19 and still mention Groq, which is no longer used) |
