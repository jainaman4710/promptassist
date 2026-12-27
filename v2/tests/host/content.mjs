// Test-only content script. No host permission or listener in the practice package.
import {composer} from '../../extension/editor.mjs'
import {localReview} from '../../extension/local.mjs'

export function connect(runtime) {
  if (location.origin !== 'http://localhost:8765' || window !== window.top) return
  const unique = selector => {
    const nodes = document.querySelectorAll(selector)
    return nodes.length === 1 ? nodes[0] : null
  }
  const find = () => unique('main[data-chat] form [data-editor]')
  const chat = () => unique('main[data-chat]')?.dataset.chat
  let pending
  const adapter = composer(find, chat, () => { pending = null })
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' ||
      [...record.removedNodes].some(node => node.contains(pending?.snapshot.field ?? null)))) {
      adapter.invalidate()
    }
  })
  observer.observe(document.body, {attributes:true, attributeFilter:['data-chat'], childList:true, subtree:true})
  window.navigation?.addEventListener('navigate', adapter.invalidate)

  runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== runtime.id || sender.url !== runtime.getURL('review.html')) return
    if (message.action === 'review') {
      pending = null
      const snapshot = adapter.capture()
      if (!snapshot) return respond({status:'unavailable'})
      const {edits, notices} = localReview(snapshot.source)
      const id = crypto.randomUUID()
      const edit = edits[0]
      const proposal = edit ? edit.to + snapshot.source.slice(edit.from.length) : snapshot.source
      pending = {snapshot, id, proposal}
      return respond({id, source:snapshot.source, proposal, notices, edits})
    }
    if (!pending || message.id !== pending.id) return respond({status:'expired'})
    const {snapshot, proposal} = pending
    pending = null
    if (message.action !== 'apply' || message.approved !== true || proposal === snapshot.source) {
      return respond({status:'unchanged'})
    }
    const status = adapter.write(snapshot, proposal)
    if (status !== 'verified') return respond({status})
    // Check again after a short rendering delay. Never write a second time.
    snapshot.field.dispatchEvent(new InputEvent('input', {bubbles:true, inputType:'insertReplacementText'}))
    const after = adapter.capture()
    const verified = after?.field === snapshot.field && after.chat === snapshot.chat &&
      after.url === snapshot.url && after.source === proposal
    if (!verified) return respond({status:'unverified'})
    setTimeout(() => {
      respond({status:adapter.matches(after) ? 'verified' : 'unverified'})
    }, 150)
    return true // Keep the response channel open.
  })
}
