# Privacy and permissions

Applies to the source in this branch, PromptAssist 2.0.0.23. Older versions can behave differently.

## Who receives what?

| Action | Data flow |
|---|---|
| Enable a site | Chrome remembers the HTTPS hostname permission and a content-script registration across sessions. The script runs on top-level pages of that host, watches editor and navigation events to invalidate stale reviews and shows a button. |
| Click ✧ | The extension reads the current editor and checks the draft locally. It keeps temporary draft and preview state in memory while reviewing and rechecks the editor before writing. |
| Save cloud settings | The selected providers receive authenticated catalogue requests and normal network metadata such as IP address. No draft is included. |
| Click ✦ or Retry cloud AI | The extension can send the entire locally checked draft with review instructions directly to Groq and, if separately enabled and needed, Cloudflare Workers AI. A meaning check includes the candidate rewrite and checked draft. Credentials authenticate requests to their respective providers. |
| Apply or Copy preview | Apply writes to the website editor. The site can observe, save or process changes before Send. Copy preview writes to your system clipboard, which may have its own history or sync. PromptAssist never reads your clipboard or clicks Send. |

PromptAssist operates without a developer backend, analytics, tracking pixels or error reporting. It does not create a draft history, scrape past messages or store suggestions, choices or model replies in extension storage. The entire selected field can include pasted history, personal information or secrets. There is no reliable automatic redaction. Only use text you are allowed to share. Closing cancels pending work but cannot recall transmitted data.

Provider retention, billing and processing depend on your account and terms. Review [Groq data handling](https://console.groq.com/docs/your-data) and [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) before enabling cloud review. A model listing does not guarantee free usage or availability.

## Browser access and local records

- **activeTab** identifies the active site when you open the toolbar menu. **scripting** registers and injects the review interface on enabled hosts.
- The optional HTTPS wildcard lets you select a hostname. The popup requests one host at a time, covering all paths and ports on that HTTPS host. Provider API access is requested in Options. Chrome may describe these grants as access to read and change site data. Avoid granting all-sites access. Some packaged script modules are web-accessible to support loading the interface, which may make the extension detectable.
- **storage** saves provider keys, the optional account ID and token, recognised models and consent settings in Chrome local extension storage. These are unencrypted and restricted by the extension to trusted extension contexts. Use a personal profile. The extension does not use Chrome sync storage.

## Turn access off

1. Choose **Disable on this site** from the toolbar. Refresh existing tabs to unload the interface.
2. Choose **Remove credentials** in Options to delete the saved V2 provider settings. Changing a checkbox alone does not update a saved configuration. Removing local credentials does not revoke tokens at the provider.
3. Check **Chrome → Extensions → PromptAssist → Details → Site access** for remaining grants, including after a failed setup. Remove unwanted access or uninstall the extension. Clear older installations separately. Revoke any unneeded credentials in their provider dashboards.

For problem reports use invented examples. Keep real prompts, screenshots containing personal data, keys and network logs out of public issues.
