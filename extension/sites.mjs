// Prefer composer-specific hooks over generic editor classes on the same page.
const sites = new Map([
  ['chatgpt.com', ['ChatGPT', '#prompt-textarea, textarea[data-testid="prompt-textarea"]',
    'form[data-chatgpt-composer] [contenteditable], [data-composer-markdown][contenteditable]']],
  ['claude.ai', ['Claude', '[data-testid="chat-input"][contenteditable], [data-testid="chat-input"] [contenteditable]',
    'div.ProseMirror[contenteditable]']],
  ['gemini.google.com', ['Gemini', 'rich-textarea [contenteditable]', 'div.ql-editor[contenteditable]']]
])
export function site(hostname) {
  const [label, ...selectors] = sites.get(hostname) ?? ['General', 'textarea, [contenteditable]']
  function find() {
    for (const selector of selectors) {
      const candidates = [...document.querySelectorAll(selector)]
      if (!candidates.length) continue
      const fields = candidates.filter(field =>
        (field instanceof HTMLTextAreaElement || field.isContentEditable && !field.parentElement?.isContentEditable) &&
        !field.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true],[aria-readonly=true],:disabled,[role=search],[role=searchbox],[autocomplete=current-password],[autocomplete=new-password],[autocomplete=one-time-code]') &&
        !field.readOnly && field.getClientRects().length &&
        field.checkVisibility({visibilityProperty:true,opacityProperty:true}))
      return fields.length === 1 ? fields[0] : null
    }
    return null
  }
  return {label, find}
}
