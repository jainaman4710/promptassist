import {access, discover, routes} from './providers.mjs'
const byId = id => document.getElementById(id)
const input = byId('groq-key')
const consent = byId('consent')
const fallback = byId('fallback'), token = byId('token'), account = byId('account')
fallback.onchange = () => { byId('backup').hidden = !fallback.checked }
consent.onchange = () => show(consent.checked ? 'Save to confirm.' :
  'Existing settings remain active until you remove credentials.')
const save = byId('save-btn')
const toggle = byId('toggle-visibility-btn')
const forget = byId('forget')
const status = byId('save-status')
function show(message,error=false) {
  status.textContent = message
  status.className = error ? 'error' : ''
}
function summary(config) {
  const queue = routes(config)
  if (!queue.length) return 'Save again to enable contextual review and a second meaning check.'
  return 'Automatic order · '+queue.join(' → ')+'.'
}
function busy(state) {
  consent.disabled = save.disabled = forget.disabled = input.disabled = fallback.disabled = token.disabled = account.disabled = state
}
function mask() {
  input.type = 'password'
  toggle.textContent = 'Show key'
}
toggle.onclick = () => {
  if (input.type === 'text') return mask()
  input.type = 'text'
  toggle.textContent = 'Hide key'
}
input.oninput = () => show('Unsaved. Save to check this key and enable Groq.')
async function load() {
  busy(true)
  try {
    await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
    const {providers} = await chrome.storage.local.get('providers')
    consent.checked = providers?.cloudConsent === true
    const savedKey = providers?.key
    fallback.checked = Boolean(providers?.token)
    fallback.onchange()
    token.value = providers?.token || ''
    account.value = providers?.account || ''
    input.value = savedKey || ''
    forget.hidden = !savedKey
    show(savedKey ? summary(providers) : 'No saved key. Reviews stay on this device.')
    busy(false)
  } catch { show('Cannot secure key storage. Reload the extension.',true) }
}
save.onclick = async () => {
  if (!consent.checked) return show('Confirm storage and cloud review before saving. Settings unchanged.',true)
  const key = input.value.trim()
  if (!key || /\s/.test(key)) return show('Enter a Groq API key.',true)
  const providers = {key,cloudConsent:true,semanticReview:true}
  if (fallback.checked) {
    providers.account = account.value.trim()
    providers.token = token.value.trim()
    if (!/^[a-f0-9]{32}$/i.test(providers.account) || !/^\S+$/.test(providers.token))
      return show('Enter a 32-digit hexadecimal account ID and a Workers AI token.',true)
  }
  mask()
  busy(true)
  try {
    if (!await chrome.permissions.request(access(providers))) return show('Provider access declined. Settings unchanged.',true)
    show('Checking model catalogs…')
    try { providers.available = await discover(providers) }
    catch (error) {
      const safe = /^(Groq |Workers AI |No supported |Cannot read Workers AI)/.test(error.message)
      return show((safe ? error.message : 'Could not load model catalogs.')+' Settings unchanged.',true)
    }
    await chrome.storage.local.set({providers})
    forget.hidden = false
    show('Saved. '+summary(providers))
  } catch { show('Could not save the key. Check permissions and try again.',true) }
  finally { busy(false) }
}
forget.onclick = async () => {
  busy(true)
  try {
    await chrome.storage.local.remove('providers')
    token.value = account.value = ''
    consent.checked = false
    fallback.checked = false
    fallback.onchange()
    mask()
    input.value = ''
    forget.hidden = true
    show('Key removed. Reviews stay on this device.')
  } catch { show('Could not remove the key.',true) }
  finally { busy(false) }
}
load()
