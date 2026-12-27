// This adapter belongs to one document. Never resolve a different target at apply time.
export function composer(find, conversation, expired) {
  let revision = 0
  function invalidate() {
    revision++
    expired()
  }
  document.addEventListener('input', event => {
    if (event.target === find()) invalidate()
  })
  document.addEventListener('visibilitychange', invalidate)
  window.addEventListener('pagehide', invalidate)
  window.addEventListener('popstate', invalidate)
  window.addEventListener('hashchange', invalidate)
  globalThis.chrome?.tabs?.onActivated?.addListener(invalidate)

  function read(field) {
    return field instanceof HTMLTextAreaElement ? field.value : field.innerText
  }

  function capture() {
    const field = find()
    const chat = conversation()
    if (!field || !chat || document.hidden || !field.isConnected) return null
    return {field, chat, revision, url: location.href, source: read(field)}
  }

  function matches(snapshot) {
    return snapshot && !document.hidden && snapshot.revision === revision &&
      snapshot.url === location.href && snapshot.chat === conversation() &&
      snapshot.field.isConnected && snapshot.field === find() &&
      snapshot.source === read(snapshot.field)
  }

  function write(snapshot, text) {
    if (!matches(snapshot)) return 'expired'
    const {field} = snapshot
    if (field instanceof HTMLTextAreaElement) {
      if (field.readOnly || field.disabled) return 'manual'
      field.value = text
    } else {
      // Flattening formatting, embedded chips or attachments would destroy user content.
      if (!field.isContentEditable || field.childElementCount) return 'manual'
      field.textContent = text
    }
    revision++
    return field === find() && read(field) === text ? 'verified' : 'unverified'
  }

  return {capture, matches, write, invalidate}
}
