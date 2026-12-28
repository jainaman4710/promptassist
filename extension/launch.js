// Registration and immediate injection can race. Reuse one card per document.
if (globalThis.promptAssistRestore) {
  globalThis.promptAssistRestore()
} else if (!globalThis.promptAssistStarting) {
  globalThis.promptAssistStarting = true
  import(chrome.runtime.getURL('floating.mjs')).then(async ({mount}) => {
    globalThis.promptAssistRestore = await mount(() => chrome.runtime.sendMessage('enabled').catch(() => false))
  }).catch(() => {}).finally(() => { globalThis.promptAssistStarting = false })
}
