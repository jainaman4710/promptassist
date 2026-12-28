# PromptAssist

Review a draft where you write it. PromptAssist checks English wording, flags conflicting instructions and previews changes before you apply them. You decide when to send.

PromptAssist is under active development.

[Privacy and permissions](PRIVACY.md) · [Previous version](https://github.com/jainaman4710/promptassist/tree/old)

## Try it locally

1. Download and extract this branch or clone the repository. Disable any previous copy. For a clean start use a separate Chrome profile.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the extracted or cloned folder that contains `manifest.json`, `README.md` and `PRIVACY.md`.
3. Visit a trusted HTTPS site. Open PromptAssist in the Chrome toolbar, choose **Enable on this site** and confirm access. Refresh any already-open tabs.
4. Type “Pleese explain this.” in the message box and click **✧**. Check the preview, then choose **Apply** or dismiss it with Escape. Try Undo before sending.

No account or key is needed for local checks. The extension recognises ChatGPT, Claude and Gemini editors. On other enabled sites it looks for a single eligible text area or editable region. A site can change its editor or present an unexpected field. Only enable sites you trust and check the field before clicking. Embedded frames and complex formatting may prevent editing.

## What changes?

Basic corrections are grouped. Equivalent wording can be reversed. When two interpretations would change the answer, the review can offer one question. Optional additions start off. A clear request can stay unchanged. If the editor changes during review, start again. If a write fails, inspect the editor before copying the preview manually.

## Optional cloud review

In **Options**, enter your own Groq API key. For optional Workers AI fallback, also enable the checkbox and enter a Cloudflare account ID and scoped Workers AI token. Read the disclosure, confirm consent and select **Save and enable cloud review**. Save queries model catalogues without sending a draft. Older settings require fresh confirmation. Failed saves leave any previous settings active.

**✦ Groq** and **Retry cloud AI** authorise a cloud review of the current draft on any enabled site. Local checks run first. Eligible drafts go to available Groq models in order, Qwen 3.8 27B then GPT-OSS 20B. Only selected availability errors can advance to another model, including separately enabled Cloudflare Workers AI GPT-OSS 20B. A proposed rewrite must pass local checks and a separate meaning check at the same provider. Up to four requests share 20 seconds. Gemini is supported as a website only.

Cloud reviewers can make mistakes. Inspect names, figures, conditions and meaning. Avoid sensitive material. Providers may charge for requests and retain data. Keys are saved unencrypted in this browser profile. Choose **Remove credentials** to return to local review. See [privacy and removal details](PRIVACY.md).
