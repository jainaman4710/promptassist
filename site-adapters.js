// SITE ADAPTERS — this is the single most fragile file in the project, by design.
// The PRD's own risk register names selector-map maintenance as the highest-likelihood
// technical risk in the whole feature: these UIs change without notice, and there is no
// way to guarantee these selectors are correct beyond testing them live right now.
// Selectors below are a best-effort based on each site's documented DOM patterns — NOT
// verified against the live pages (no browser access from the build environment). v19
// updated ChatGPT's for its September 2026 composer (see the chatgpt.com adapter). Expect
// to need to fix at least one of these after first real test.
//
// If a selector stops working: open the site, right-click the input box, "Inspect",
// and find the actual element — then update findInput() below for that site.
//
// Guarded against double-injection: background.js's sendMessageWithRetry() may inject
// this file a second time into a tab that already has it (recovery path for tabs that
// were open before the extension last reloaded). Re-running a plain `const`/`let` at
// top level a second time throws "already declared" and silently kills the rest of the
// injected script — so everything here lives inside a one-time guard and is attached to
// `window` explicitly, since content scripts from the same extension share one global
// object per page/frame.
if (!window.__promptAssistAdaptersLoaded) {
  window.__promptAssistAdaptersLoaded = true;

  const SITE_ADAPTERS = {
    "chatgpt.com": {
      label: "ChatGPT",
      // September 2026 redesign: the composer is an unlabeled ProseMirror div
      // (contenteditable + role="textbox") inside form[data-chatgpt-composer], and
      // #prompt-textarea no longer exists for accounts on the new layout. Accounts still on
      // the old layout keep #prompt-textarea (a ProseMirror div there too), and that layout
      // also has a HIDDEN empty <textarea> fallback in the DOM — which is why every
      // candidate is checked for real visibility rather than taking the first match.
      // Most specific / newest first, legacy kept as fallbacks.
      findInput() {
        return window.__paFirstVisible([
          'form[data-chatgpt-composer] div.ProseMirror[contenteditable]:not([contenteditable="false"])',
          'form[data-chatgpt-composer] [contenteditable]:not([contenteditable="false"])[role="textbox"]',
          '[data-composer-markdown][contenteditable]:not([contenteditable="false"])[role="textbox"]',
          "#prompt-textarea",
          'form div.ProseMirror[contenteditable]:not([contenteditable="false"])',
          'div.ProseMirror[contenteditable]:not([contenteditable="false"])[role="textbox"]',
          'div[contenteditable]:not([contenteditable="false"])[role="textbox"]',
          'div[contenteditable="true"][data-id]',
          'textarea[data-testid="prompt-textarea"]',
        ]);
      },
      getText(el) {
        return window.__paReadEditorText(el);
      },
      setText(el, text) {
        return window.__paSetEditorText(el, text);
      },
      // An existing conversation is /c/<id>; a new chat is bare /. Project conversations
      // live under /g/<project>/c/<id>, which the old anchored /^\/c\// test missed.
      isFollowUp() {
        return /\/c\/[^/]+/.test(window.location.pathname);
      },
    },

    "gemini.google.com": {
      label: "Gemini",
      findInput() {
        return (
          document.querySelector('div.ql-editor[contenteditable="true"]') ||
          document.querySelector('rich-textarea div[contenteditable="true"]')
        );
      },
      getText(el) {
        return window.__paReadEditorText(el);
      },
      setText(el, text) {
        return window.__paSetEditorText(el, text);
      },
      // LESS CONFIDENT than the other two — confirmed a new chat starts at bare /app, but
      // could not confirm the exact existing-conversation URL shape from first-party
      // sources the way ChatGPT's /c/ and Claude's /chat/ were. Best-effort heuristic:
      // any path segment beyond /app itself means an existing conversation is loaded.
      // Verify against the live site and fix if wrong, same as this file's selectors.
      isFollowUp() {
        const path = window.location.pathname.replace(/\/+$/, "");
        return path !== "/app";
      },
    },

    "claude.ai": {
      label: "Claude",
      findInput() {
        return (
          document.querySelector('div.ProseMirror[contenteditable="true"]') ||
          document.querySelector('div[contenteditable="true"][data-testid="chat-input"]')
        );
      },
      getText(el) {
        return window.__paReadEditorText(el);
      },
      setText(el, text) {
        return window.__paSetEditorText(el, text);
      },
      // Confirmed via Anthropic's own support docs: an existing conversation's URL is
      // /chat/{conversation-id}; a new chat is at /new. Well-verified, not expected to
      // need fixing.
      isFollowUp() {
        return /^\/chat\//.test(window.location.pathname);
      },
    },
  };

  // ---------------------------------------------------------------------------------------
  // EDITOR I/O (v19) — one shared read path and one shared write path for every site.
  //
  // WHY THIS EXISTS (the numbering problem): the old code read with el.innerText and wrote
  // with a single execCommand("insertText") of the whole multi-line string.
  //   - READING: ProseMirror-style editors hold one <p> per line, and innerText puts a blank
  //     line between paragraphs, so every read-then-write round trip doubled the spacing.
  //     innerText also drops the numbers of a real <ol> list entirely (markers are not text).
  //   - WRITING: a multi-line insertText leaves it to the editor to guess how to split lines
  //     into paragraphs/list items, and lines that start with "1." or "-" are exactly where
  //     rich editors are most likely to auto-format or mangle.
  // Reading now walks the DOM block by block and re-emits list numbers; writing sends the
  // text the way a paste would (which editors treat as plain text), VERIFIES what the editor
  // actually ended up with, and only then falls back to line-by-line insertion and finally
  // the old whole-text insertText. Verification is whitespace- and list-marker-insensitive
  // for text content but checks the number of non-blank lines, so dropped, duplicated,
  // merged, or doubled-up ("1. 1. foo") content is caught.
  // ---------------------------------------------------------------------------------------

  window.__paIsVisible = function (el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 20 && rect.height > 10 && style.visibility !== "hidden" && style.display !== "none";
  };

  // First VISIBLE match, trying selectors in the given order. An invalid selector is skipped
  // rather than thrown, so one bad entry can't take the whole list down.
  window.__paFirstVisible = function (selectors) {
    for (const sel of selectors) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch (e) {
        continue;
      }
      for (const node of nodes) {
        if (window.__paIsVisible(node)) return node;
      }
    }
    return null;
  };

  const BLOCK_TAGS = new Set([
    "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "BLOCKQUOTE",
    "LI", "UL", "OL", "SECTION", "ARTICLE", "TABLE", "TR",
  ]);
  const isBlockEl = (n) => n.nodeType === 1 && BLOCK_TAGS.has(n.tagName);

  function inlineText(node) {
    let out = "";
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        out += c.nodeValue;
      } else if (c.nodeType === 1) {
        if (c.tagName === "BR") out += "\n";
        else if (c.classList && c.classList.contains("ProseMirror-separator")) continue;
        else out += inlineText(c);
      }
    }
    return out;
  }

  // Text of a leaf block. A trailing <br> is an editor placeholder (empty line / ProseMirror's
  // trailingBreak), not a real line break, so one trailing "\n" from it is dropped.
  function leafBlockText(el) {
    let t = inlineText(el);
    const last = el.lastChild;
    if (last && last.nodeType === 1 && last.tagName === "BR" && t.endsWith("\n")) t = t.slice(0, -1);
    return t;
  }

  function collectLines(container, lines, indent) {
    let loose = "";
    const flushLoose = () => {
      if (loose.trim() !== "") {
        let t = loose;
        if (t.endsWith("\n")) t = t.slice(0, -1);
        for (const l of t.split("\n")) lines.push(indent + l);
      }
      loose = "";
    };

    for (const c of container.childNodes) {
      if (!isBlockEl(c)) {
        if (c.nodeType === 3) loose += c.nodeValue;
        else if (c.nodeType === 1) loose += c.tagName === "BR" ? "\n" : inlineText(c);
        continue;
      }
      flushLoose();

      if (c.tagName === "UL" || c.tagName === "OL") {
        const ordered = c.tagName === "OL";
        let n = parseInt(c.getAttribute("start") || "1", 10);
        if (!Number.isFinite(n)) n = 1;
        for (const li of c.children) {
          if (li.tagName !== "LI") continue;
          const marker = ordered ? `${n}. ` : "- ";
          const sub = [];
          collectLines(li, sub, "");
          if (sub.length === 0) sub.push("");
          lines.push(indent + marker + sub[0]);
          for (let k = 1; k < sub.length; k++) lines.push(indent + " ".repeat(marker.length) + sub[k]);
          n += 1;
        }
      } else if ([...c.childNodes].some(isBlockEl)) {
        collectLines(c, lines, indent);
      } else {
        for (const l of leafBlockText(c).split("\n")) lines.push(l === "" ? "" : indent + l);
      }
    }
    flushLoose();
  }

  // Reads an editor's text with line breaks as the user sees them and list numbers kept.
  window.__paReadEditorText = function (el) {
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") return el.value;
    const lines = [];
    collectLines(el, lines, "");
    return lines
      .join("\n")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n+$/, "");
  };

  // Sets text into a native textarea via the framework-bypassing native setter, since
  // React-controlled textareas ignore a plain .value = ... assignment.
  window.__paSetTextareaValue = function (el, text) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const paSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Content comparison used to verify a write. Ignores all whitespace and a leading list
  // marker on each line (an editor may legitimately turn "1. x" into a real list item), but
  // still requires the same number of non-blank lines.
  function comparable(t) {
    return t
      .split("\n")
      .map((l) => l.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, ""))
      .join("\n");
  }
  const squash = (t) => comparable(t).replace(/\s+/g, "");
  const nonBlankLineCount = (t) => t.split("\n").filter((l) => l.trim()).length;
  window.__paEditorMatches = function (el, expected) {
    const actual = window.__paReadEditorText(el);
    return squash(actual) === squash(expected) && nonBlankLineCount(actual) === nonBlankLineCount(expected);
  };

  async function selectAllIn(el) {
    el.focus();
    try {
      document.execCommand("selectAll", false, null);
    } catch (e) {}
    const sel = window.getSelection();
    const inside = sel && sel.rangeCount && el.contains(sel.anchorNode) && el.contains(sel.focusNode);
    if (!inside && sel) sel.selectAllChildren(el);
    // Give the editor a moment to sync its own selection state from the DOM selection —
    // ProseMirror reads it on selectionchange, and acting before that replaces the wrong range.
    await paSleep(40);
  }

  // Strategy 1: hand the editor the text exactly as a clipboard paste would. Returns false
  // when the editor didn't take the event (no preventDefault), meaning nothing was inserted.
  async function writeViaPaste(el, text) {
    await selectAllIn(el);
    let ev;
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    } catch (e) {
      return false;
    }
    if (!ev.clipboardData) return false;
    el.dispatchEvent(ev);
    await paSleep(60);
    return ev.defaultPrevented;
  }

  // Strategy 2: clear, then insert one line at a time with an explicit paragraph break
  // between them, so the editor never has to split a multi-line string itself.
  async function writeLineByLine(el, text) {
    await selectAllIn(el);
    document.execCommand("delete", false, null);
    await paSleep(30);
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) document.execCommand("insertParagraph", false, null);
      if (lines[i]) document.execCommand("insertText", false, lines[i]);
    }
    await paSleep(60);
  }

  // Strategy 3: the pre-v19 behavior, kept as the last resort.
  async function writeViaInsertText(el, text) {
    await selectAllIn(el);
    document.execCommand("insertText", false, text);
    await paSleep(60);
  }

  // Writes text into an input field and reports whether the editor ended up holding it.
  // Resolves { ok, method, verified }. verified:false means every strategy ran and the
  // editor still doesn't match — the text is in there in the last form tried, but the
  // caller should tell the user to check it.
  window.__paSetEditorText = async function (el, text) {
    const wanted = String(text).replace(/\r\n?/g, "\n");
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      window.__paSetTextareaValue(el, wanted);
      return { ok: true, method: "native", verified: true };
    }
    const strategies = [
      ["paste", writeViaPaste],
      ["line-by-line", writeLineByLine],
      ["insertText", writeViaInsertText],
    ];
    for (const [method, write] of strategies) {
      let handled;
      try {
        handled = await write(el, wanted);
      } catch (e) {
        handled = false;
      }
      if (handled === false) continue;
      await paSleep(30);
      if (window.__paEditorMatches(el, wanted)) return { ok: true, method, verified: true };
    }
    return { ok: true, method: "insertText", verified: false };
  };

  // Kept so any older caller keeps working.
  window.__paSetContentEditableText = function (el, text) {
    return window.__paSetEditorText(el, text);
  };

  // GENERIC HEURISTIC — used for user-added custom sites, where there's no hand-written
  // selector to verify against. Best-effort guess, deliberately conservative: prefers
  // the currently-focused field if it's a plausible candidate, otherwise the largest
  // visible textarea/contenteditable nearest the bottom of the page (chat inputs are
  // almost always positioned there). A user-supplied CSS selector (set in the options
  // page for that site) always takes priority over this when present.
  function genericFindInput() {
    const candidates = [...document.querySelectorAll("textarea"), ...document.querySelectorAll('[contenteditable="true"]')];
    const visible = candidates.filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 50 && rect.height > 20 && style.visibility !== "hidden" && style.display !== "none";
    });
    if (visible.length === 0) return null;
    if (document.activeElement && visible.includes(document.activeElement)) return document.activeElement;
    visible.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return visible[0];
  }

  function buildGenericAdapter(hostname, customSelector) {
    return {
      label: hostname,
      findInput() {
        if (customSelector) {
          const el = document.querySelector(customSelector);
          if (el) return el;
          // custom selector didn't match anything on this page load — fall through to
          // the heuristic rather than failing outright, since sites change their DOM
        }
        return genericFindInput();
      },
      getText(el) {
        return window.__paReadEditorText(el);
      },
      setText(el, text) {
        return window.__paSetEditorText(el, text);
      },
      // No way to know a custom site's URL scheme for new-vs-existing chats — always
      // false (treat as first message) rather than guess. Deliberate: under-flagging an
      // actual follow-up as new just reproduces today's already-fine full-strictness
      // behavior; over-flagging an actual new chat as a follow-up risks under-auditing a
      // genuinely incomplete first message. Fail toward the proven-safe side.
      isFollowUp() {
        return false;
      },
    };
  }

  // Custom sites are stored async in chrome.storage.local, but getCurrentAdapter() is
  // called synchronously everywhere in this codebase. Fetch once on load into this
  // cache rather than threading async through every call site — the brief gap before
  // this resolves is harmless since the user hasn't started typing yet at page-load time.
  let customSiteConfig = null;
  if (chrome?.storage?.local) {
    chrome.storage.local.get(["customSites"]).then(({ customSites }) => {
      const match = (customSites || []).find((s) => s.hostname === window.location.hostname);
      if (match) customSiteConfig = match;
    }).catch(() => {});
  }

  window.getCurrentAdapter = function () {
    const hostname = window.location.hostname;
    if (SITE_ADAPTERS[hostname]) return SITE_ADAPTERS[hostname];
    if (customSiteConfig && customSiteConfig.hostname === hostname) {
      return buildGenericAdapter(hostname, customSiteConfig.selector);
    }
    return null;
  };
}
