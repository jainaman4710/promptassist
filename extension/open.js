import {reviewDraft} from './review.mjs'
import {access, routes, workerBudget} from './providers.mjs'
import {skipReason} from './device.mjs'

// Reapply the storage boundary on worker startup, including after browser restarts.
const secured = chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
  .then(() => true, () => false)

// Stop all pending reviews on revocation, including any remaining fallback attempts.
const pending = new Set()
function cancelReviews() {
  for (const cancel of pending) cancel()
}
chrome.permissions.onRemoved?.addListener(cancelReviews)
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes.providers) cancelReviews()
})

async function mode(sender) {
  if (sender.frameId !== 0 || !sender.url?.startsWith('https://') || !sender.tab?.id) return false
  const host = new URL(sender.url).hostname
  const [scripts, granted, settings] = await Promise.all([
    chrome.scripting.getRegisteredContentScripts({ids:['pa-' + host]}),
    chrome.permissions.contains({origins:['https://' + host + '/*']}),
    chrome.storage.local.get('providers')
  ])
  if (!granted || scripts.length !== 1) return false
  return await secured && routes(settings.providers).length ? 'cloud' : 'local'
}
chrome.runtime.onMessage.addListener((message,sender,reply) => {
  if (message !== 'enabled') return
  mode(sender).then(reply, () => reply(false))
  return true
})

// One connection per trusted click. Closing the review cancels the pending fetch.
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'review') return
  const controller = new AbortController()
  port.onDisconnect.addListener(() => controller.abort())
  function reply(value) {
    if (controller.signal.aborted) return
    try { port.postMessage(value) } catch { controller.abort() }
  }
  function cancel() {
    reply({error:'Access or settings changed. Check Options before reviewing again.'})
    controller.abort()
  }
  async function review(draft) {
    if (typeof draft !== 'string' || skipReason(draft) || await mode(port.sender) !== 'cloud') return reply({error:'Check site and cloud access in Options.'})
    const {providers} = await chrome.storage.local.get('providers')
    if (!routes(providers).length || !await chrome.permissions.contains(access(providers)) || controller.signal.aborted) return reply({error:'Re-save credentials and check permissions in Options.'})
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(workerBudget)])
    // A quiet port alone does not keep an MV3 worker active. Send status only
    // during this user-requested operation, never the key, draft or partial result.
    const progress = () => reply({stage:'waiting'})
    const timer = setInterval(progress,10000)
    try {
      const result = await reviewDraft(providers,draft,signal,progress)
      reply(result)
    } finally { clearInterval(timer) }
  }
  function receive(draft) {
    port.onMessage.removeListener(receive)
    reply({stage:'accepted'})
    pending.add(cancel)
    review(draft).catch(() => reply({error:'Cloud review interrupted.'})).finally(() => pending.delete(cancel))
  }
  port.onMessage.addListener(receive)
})
