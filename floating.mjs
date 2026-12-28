import {site} from './sites.mjs'
import {composer} from './editor.mjs'
import {localReview} from './local.mjs'
import {skipReason, prepareDraft} from './device.mjs'
import {renderChoices} from './choices.mjs'

const style = `
:host { all:initial;position:fixed!important;bottom:24px!important;right:24px!important;z-index:999999!important;
  color:#1a2e28;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif }
* {box-sizing:border-box}
[hidden] {display:none!important}
button {font:700 13px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;cursor:pointer;
  border-radius:999px;padding:9px 16px;background:white;color:#0b8a6c;border:1.5px solid #e5e3de}
button:hover,button[aria-pressed=true] {background:#e6f7f2;border-color:#15c39a}
button:disabled {opacity:.45;cursor:default}
.badge {width:44px;height:44px;display:flex;align-items:center;justify-content:center;padding:0;
  color:#15c39a;background:white;border-radius:50%;font-size:18px;box-shadow:0 4px 16px rgba(5,55,46,.15)}
.badge.cloud {flex-direction:column;line-height:1}
.badge.cloud::after {content:'Groq';font-size:10px;color:#075e49}
.saved {position:absolute;right:52px;top:3px;white-space:nowrap;color:#05372e;background:#e6f7f2;
  font-weight:700;padding:9px 14px;border-radius:20px;pointer-events:none}
.outcome {padding:10px 12px;border-radius:10px;background:#e6f7f2;color:#05372e;font-size:14px;font-weight:600}
.outcome.filtered {background:#fff3d9;color:#714200}
.hide {position:absolute;right:-6px;top:-6px;background:#1a2e28;color:white;padding:0;width:18px;height:18px;border:none;font-size:10px;opacity:0}
:host(:hover) .hide,.hide:focus {opacity:1;background:#1a2e28}
.card {width:320px;max-width:calc(100vw - 40px);max-height:min(520px,75vh);overflow:hidden;display:flex;
  flex-direction:column;gap:12px;background:white;border:1px solid #e5e3de;border-radius:16px;
  box-shadow:0 12px 32px rgba(5,55,46,.18);padding:16px;overflow-wrap:anywhere}
.card>* {flex-shrink:0}
.card .body {flex:1 1 auto;overflow:auto;overscroll-behavior:contain;min-height:0}
.card .actions {max-height:24vh;overflow:auto}
.row {display:flex;gap:8px;align-items:center;flex-wrap:wrap}
header {justify-content:space-between;color:#05372e;font-weight:700}
header button {padding:6px 10px;color:#0b8a6c}
p {margin:4px 0 8px;color:#6b7280;font-size:12.5px}
pre {margin:0;background:#f4f3f0;border:1px solid #e5e3de;border-radius:10px;padding:11px;max-height:180px;
  overflow:auto;white-space:pre-wrap;font:inherit;font-size:12.5px;user-select:all}
.primary {background:#15c39a;color:white;border:none}
.primary:hover {background:#0b8a6c}
input {accent-color:#0b8a6c}
label {display:block;margin-bottom:6px}
.failure {background:#fbeceb;border-left:4px solid #b42b27;border-radius:8px;color:#761e19;padding:12px;margin-bottom:12px;font-size:14px}
.failure strong {display:block;font-size:16px}
.failure p {color:inherit;font-size:14px;margin-bottom:0}
.loading {display:flex;align-items:center;gap:11px;color:#05372e;font-weight:600;padding:14px 2px}
.loading::before {content:"";width:16px;height:16px;border:2px solid #cbeddf;border-top-color:#0b8a6c;border-radius:50%;animation:spin .85s linear infinite}
@keyframes spin {to {transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce) {.loading::before {animation:none}}
`

export async function mount(enabled, hostname = location.hostname) {
  const initial = await enabled()
  if (!initial) return
  const {label, find} = site(hostname)
  const host = document.createElement('div')
  const root = host.attachShadow({mode:'closed'})
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(style)
  root.adoptedStyleSheets = [sheet]
  function add(parent, tag, text = '', cls = '') {
    const el = document.createElement(tag)
    el.textContent = text
    el.className = cls
    parent.append(el)
    return el
  }
  function button(parent, text, action, cls) {
    const el = add(parent,'button',text,cls)
    el.type = 'button'
    el.onclick = event => { if (event.isTrusted) action() }
    return el
  }
  let remote = false
  let pressed
  const badge = button(root,'✧',() => {
    const selected = pressed ?? remote
    pressed = undefined
    if (selected === remote) start()
  },'badge')
  badge.onpointerdown = badge.onkeydown = () => { pressed = remote }
  badge.onpointercancel = () => { pressed = undefined }
  function route(mode) {
    remote = mode === 'cloud'
    badge.classList.toggle('cloud',remote)
    badge.textContent = remote ? '✦' : '✧'
    badge.title = (remote ? 'Send draft to Groq (Workers AI if enabled) · ' : 'Review on device · ') + label
    badge.setAttribute('aria-label',badge.title)
  }
  route(initial)
  document.addEventListener('visibilitychange',async () => {
    if (document.hidden) return
    const mode = await enabled()
    if (!mode) { close(); host.remove() }
    else if (card.hidden) route(mode)
  })
  const saved = add(root,'div','','saved')
  saved.setAttribute('role','status')
  saved.hidden = true
  const hide = button(root,'×',() => { close(); host.remove() },'hide')
  hide.title = 'Hide until reload'
  const card = add(root,'section','','card')
  card.hidden = true
  const header = add(card,'header','PromptAssist · ' + label,'row')
  const dismiss = button(header,'Close ×',() => { close(); badge.focus() })
  dismiss.setAttribute('aria-label','Close review')
  dismiss.title = 'Close review (Esc)'
  const body = add(card,'div','','body')
  const actions = add(card,'div','','row actions')
  card.setAttribute('role','region')
  card.setAttribute('aria-label','PromptAssist review')
  document.documentElement.append(host)
  let active
  let generation = 0
  // A boolean per draft surface. No prompt text or answers survive dismissal.
  let asked = false
  function resetDraft() { asked = false; close() }
  window.addEventListener('keydown', event => {
    if (card.hidden || event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    close()
    badge.focus()
  }, true)
  window.addEventListener('pointerdown', event => {
    if (!card.hidden && !event.composedPath().includes(host)) close()
  }, true)
  document.addEventListener('submit', event => {
    const field = find()
    if (field && event.target.contains(field)) resetDraft()
  }, true)
  window.addEventListener('popstate', resetDraft)
  window.addEventListener('hashchange', resetDraft)
  const adapter = composer(find, () => location.href, close)
  window.navigation?.addEventListener('navigate', resetDraft)
  function close() {
    saved.hidden = true
    generation++
    active?.controller.abort()
    active = null
    body.replaceChildren()
    body.scrollTop = 0
    actions.replaceChildren()
    card.hidden = true
    badge.hidden = hide.hidden = false
  }
  async function start() {
    const useCloud = remote
    const snapshot = adapter.capture()
    close()
    card.hidden = false
    badge.hidden = hide.hidden = true
    dismiss.focus({preventScroll:true})
    const request = generation
    const allowed = await enabled()
    if (request !== generation) return
    if (!allowed) { close(); host.remove(); return }
    if ((allowed === 'cloud') !== useCloud) {
      route(allowed)
      add(body,'strong','Review settings changed. Close and click the updated icon to review.')
      return
    }
    if (snapshot && !adapter.matches(snapshot)) return close()
    if (snapshot && !snapshot.source.trim()) asked = false
    if (!snapshot || !snapshot.source.trim()) {
      const hint = {
        ChatGPT:'Use the ChatGPT message box. Close any other open draft.',
        Claude:'Use the Claude chat input. Close other editable documents.',
        Gemini:'Use the Gemini prompt box. Finish typing before reviewing.'
      }[label]
      add(body,'p',hint ?? 'Open one editable draft with text to review.')
      return
    }
    const session = {snapshot, controller:new AbortController()}
    active = session
    const signal = session.controller.signal
    const loading = add(body,'div','Reviewing your draft…','loading')
    loading.setAttribute('role','status')
    let item
    if (useCloud) item = await workerReview(snapshot.source,signal)
    else item = localReview(snapshot.source)
    if (!item || active !== session) return
    if (!adapter.matches(snapshot)) return close()
    body.replaceChildren()
    if (item.failure) {
      const warning = add(body,'div','','failure')
      warning.setAttribute('role','alert')
      add(warning,'strong','Cloud AI' + (item.failure.failed ? ' review failed' : ' review skipped'))
      add(warning,'b','No AI changes.')
      add(warning,'p',item.failure.message)
      if (item.notices[0] === item.failure.message) item.notices.shift()
      body.scrollTop = 0
    }
    const choices = add(body,'div')
    const heading = add(body,'strong',item.failure ? 'Basic edits only' : 'Improved draft')
    const preview = add(body,'pre')
    const note = add(body,'p')
    note.setAttribute('role','status')
    const provider = item.cloud ? 'cloud AI' : 'Basic checks'
    const apply = button(actions,item.failure ? 'Apply basic edits' : 'Apply',commit,'primary')
    item.suppressQuestion = asked
    const {result, askedQuestion, resolved} = renderChoices(choices,snapshot.source,item,(text, decisions, interacted) => {
      const same = text === snapshot.source
      preview.textContent = same ? '' : text
      heading.hidden = preview.hidden = apply.hidden = apply.disabled = same
      note.hidden = !same || Boolean(item.failure)
      const optional = decisions.question || decisions.additions.length
      const filtered = item.changes?.length || item.dismissedFinding || item.clarification?.question
      let message = ''
      note.className = ''
      if (same && !item.failure) {
        note.className = 'outcome'
        if (interacted) message = 'No edits selected. Your draft is unchanged.'
        else if (item.withheld) message = 'No rewrite applied. Your draft is unchanged.'
        else if (optional) message = 'Choose an option above to preview a change, or keep your draft.'
        else if (item.notices?.length || item.clarification?.reason && !item.clarification.question)
          message = 'Check the issue above. Your draft is unchanged.'
        else if (item.missingEdits) {
          note.className += ' filtered'
          message = 'Incomplete review. The model omitted the edit list.'
        } else if (filtered) {
          note.className += ' filtered'
          message = item.changes?.length
            ? 'The model suggested edits, but none passed the extension’s checks. Your draft is unchanged.'
            : 'A follow-up question was filtered out. No edits were suggested.'
        } else message = item.partial ? 'No basic corrections found. AI did not run.' : 'Review complete. No changes suggested.'
      }
      note.textContent = message ? provider + ' · ' + message : ''
    })
    if (askedQuestion) asked = true
    if (item.failure?.failed || item.missingEdits && !askedQuestion) button(actions,'Retry cloud AI',start)
    async function commit() {
      const text = result()
      if (active !== session || text === snapshot.source || text !== preview.textContent || apply.disabled) return
      const controls = [...card.querySelectorAll('input,button')].filter(node => node !== dismiss)
      for (const control of controls) control.disabled = true
      apply.textContent = 'Applying…'
      let status
      try {
        const allowed = await enabled()
        if (active !== session) return
        if (!allowed) return close()
        status = await adapter.replaceDraft(snapshot,text,signal)
      } catch { status = 'unverified' }
      if (active !== session) return
      if (status !== 'verified') {
        const warning = add(body,'div','','failure')
        warning.setAttribute('role','alert')
        add(warning,'strong',status === 'unverified' ? 'Could not verify the edit' : 'Draft not replaced')
        add(warning,'p',({
          formatted:'The editor contains formatting or embedded items. Copy the preview and paste only where needed.',
          expired:'The editor changed. Review the current draft again.',
          manual:'The editor could not accept this replacement. Copy the preview manually.'
        })[status] ?? 'Check the chatbox before pasting. The site may have changed or undone the edit.')
        body.replaceChildren(warning,heading,preview)
        body.scrollTop = 0
        actions.replaceChildren()
        const copy = button(actions,'Copy preview',async () => {
          try {
            await navigator.clipboard.writeText(text)
            copy.textContent = 'Copied'
          } catch { copy.textContent = 'Select the preview and copy manually' }
        },'primary')
        return
      }
      // Applying an explicit resolution ends this choice cycle. Undo may restore it.
      if (resolved()) asked = false
      close()
      const applied = generation
      badge.title = 'Applied to draft' + (remote ? ' · Send next draft to Groq (Workers AI if enabled)' : ' · On-device review')
      if (!remote) badge.textContent = '✓'
      saved.textContent = 'Applied to draft'
      saved.hidden = false
      setTimeout(() => {
        if (applied !== generation) return
        saved.hidden = true
        route(remote ? 'cloud' : 'local')
      },1600)
    }
  }
  return async function restore() {
    const mode = await enabled()
    if (!mode || host.isConnected) return
    close()
    route(mode)
    document.documentElement.append(host)
  }
}

async function workerReview(source,signal) {
  const local = localReview(source)
  const skipped = skipReason(source)
  if (skipped) return {...local,failure:{failed:false,message:skipped}}
  if (signal.aborted) return null
  const reviewed = prepareDraft(source)
  const response = await new Promise(resolve => {
    let port, stage, finished = false
    const startup = 'Could not reach the extension worker. Refresh this chat tab after reloading PromptAssist.'
    const interrupted = 'The review connection closed before a result arrived. Your draft may already have reached the provider. Retry manually.'
    const cancel = () => finish({error:'Review cancelled.'})
    const timer = setTimeout(() => finish({error:'The extension worker did not finish within 20 seconds. No automatic retry.'}),20000)
    function finish(value) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      resolve(value)
      try { port?.disconnect() } catch { /* already disconnected */ }
    }
    try {
      port = chrome.runtime.connect({name:'review'})
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError
        finish({error:stage === 'waiting' ? interrupted : stage ? 'Extension disconnected while checking access. Reopen Options.' : startup})
      })
      signal.addEventListener('abort',cancel,{once:true})
      port.onMessage.addListener(reply => {
        if (finished) return
        if (reply?.stage === 'accepted' || reply?.stage === 'waiting') stage = reply.stage
        else finish(reply ?? {error:interrupted})
      })
      port.postMessage(reviewed)
    } catch { finish({error:startup}) }
  })
  if (response.error) return {...local,failure:{failed:true,message:response.error}}
  if (response.checked) return {...local,...response.checked,reviewed,partial:false,cloud:true}
  return {...local,failure:{failed:true,message:'The worker returned an incomplete review.'}}
}
