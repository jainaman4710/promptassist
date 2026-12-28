// Legacy simulated on-device regression cases. No browser model in the preview.
import {schema,skipReason,instructionsFor,prepareDraft,validate} from '../extension/device.mjs'
import {localReview} from '../extension/local.mjs'

const english = [{type:'text', languages:['en']}]
const options = {expectedInputs:english, expectedOutputs:english}
export async function availability(api) {
  try { return await api.availability(options) } catch { return 'unavailable' }
}

// Only the separate, explicit setup button can initiate a model download.
export async function prepare(progress, api) {
  const model = await api.create({...options, monitor(monitor) {
    monitor.addEventListener('downloadprogress', event => progress(Math.round(event.loaded * 100)))
  }})
  model.destroy()
}

export async function deviceReview(source, {signal, site, trace = () => {}, api, timeout = 45000}) {
  const local = localReview(source)
  function incomplete(message, failed = true) {
    local.failure = {message, failed}
    local.notices.unshift(message)
    return local
  }
  if (signal.aborted) return null
  const skip = skipReason(source)
  if (skip) return incomplete(skip, false)
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal.addEventListener('abort', stop, {once:true})
  const timer = setTimeout(stop, timeout)
  let model
  const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(Error())))
  async function infer() {
    if (await availability(api) !== 'available') return incomplete('Chrome AI is not ready on this device.')
    controller.signal.throwIfAborted()
    model = await api.create({...options, signal:controller.signal,
      initialPrompts:[{role:'system',content:instructionsFor(site)}]})
    if (controller.signal.aborted) { model.destroy(); return null }
    trace("Chrome model ready · starting prompt")
    const reviewed = prepareDraft(source,trace)
    const raw = await model.prompt(JSON.stringify({draft:reviewed}), {
      signal:controller.signal, responseConstraint:schema
    })
    trace("Chrome model returned text")
    let checked
    try { checked = validate(raw, reviewed, trace) }
    catch { return incomplete('Chrome returned a response that failed validation. Try again or use basic checks.') }
    return {...local, ...checked, reviewed, partial:false, device:true}
  }
  try {
    return await Promise.race([infer(), aborted])
  } catch (error) {
    if (signal.aborted) return null
    if (controller.signal.aborted) return incomplete('Chrome AI timed out. Try again.')
    if (error?.name === 'QuotaExceededError') return incomplete('Chrome reported a capacity limit. Try a shorter draft.')
    if (error?.name === 'NotSupportedError') return incomplete('This version of Chrome does not support the requested AI features.')
    return incomplete('Chrome could not complete the AI request. Check model availability in the toolbar.')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    model?.destroy()
  }
}
