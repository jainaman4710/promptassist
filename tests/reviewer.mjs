import {examples} from './examples.mjs'
import {localReview} from '../extension/local.mjs'

// A reviewer can identify issues, never supply wording, approvals or editor commands.
const scripts = new Map(examples.map(example => [
  example.source, example.issue ? [example.issue] : (example.edits ?? []).map(edit => edit.issue)
]))

function decode(raw, requestId, allowed) {
  if (typeof raw !== 'string' || raw.length > 1024) return null
  let reply
  try { reply = JSON.parse(raw) } catch { return null }
  if (!reply || Object.keys(reply).length !== 2 || reply.requestId !== requestId ||
      !Array.isArray(reply.issues) || reply.issues.length > allowed.length ||
      new Set(reply.issues).size !== reply.issues.length ||
      !reply.issues.every(code => allowed.includes(code))) return null
  return reply.issues
}

function scripted({source, requestId}) {
  return JSON.stringify({requestId, issues: scripts.get(source)})
}

function partial(source, warning) {
  const item = localReview(source)
  if (warning) item.notices.unshift(warning + ' Only local checks ran to completion.')
  return item
}

export async function reviewDraft(source, {respond = scripted, signal, timeout = 5000} = {}) {
  const allowed = scripts.get(source)
  if (signal?.aborted) return null
  if (!allowed) return partial(source)
  const requestId = crypto.randomUUID()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel, {once:true})
  const timer = setTimeout(cancel, timeout)
  try {
    const stopped = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error('Stopped')), {once:true})
    })
    const raw = await Promise.race([stopped, respond({source, requestId, signal:controller.signal})])
    if (signal?.aborted) return null
    const issues = decode(raw, requestId, allowed)
    if (!issues) return partial(source, 'Reviewer response rejected.')
    const example = examples.find(item => item.source === source)
    if (example.answers && issues.length) return example
    // Keep the original order even if the reviewer changes it.
    const edits = example.edits?.filter(edit => issues.includes(edit.issue))
    return {source, edits: edits?.length ? edits : undefined}
  } catch (error) {
    if (signal?.aborted) return null
    const message = controller.signal.aborted ? 'Review timed out.' :
      error?.status === 429 ? 'Review quota reached.' : 'Reviewer unavailable.'
    return partial(source, message)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
