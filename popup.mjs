import {routes} from './providers.mjs'
import {site} from './sites.mjs'
const toggle = document.querySelector('#toggle')
const note = document.querySelector('#note')
document.querySelector('#close').onclick = () => window.close()

async function load() {
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
  if (!tab?.url?.startsWith('https://')) return
  const {hostname} = new URL(tab.url)
  if (!hostname || hostname.includes('*') ||
      ['chromewebstore.google.com','api.groq.com','api.cloudflare.com'].includes(hostname)) return
  const pattern = 'https://' + hostname + '/*'
  const id = 'pa-' + hostname
  const [registration] = await chrome.scripting.getRegisteredContentScripts({ids:[id]})
  const enabled = registration && await chrome.permissions.contains({origins:[pattern]})
  document.querySelector('#site').textContent = site(hostname).label + ' · ' + hostname
  note.textContent = enabled ? 'The icon is enabled. Click it to review the current draft only.' :
    'Allow access on every page of this host until disabled. Review reads the selected editor on click. Enable only on trusted sites.'
  toggle.hidden = false
  toggle.textContent = enabled ? 'Disable on this site' : 'Enable on this site'
  toggle.onclick = async () => {
    toggle.disabled = true
    try {
      if (enabled) {
        await chrome.scripting.unregisterContentScripts({ids:[id]})
        await chrome.permissions.remove({origins:[pattern]})
      } else {
        if (!await chrome.permissions.request({origins:[pattern]})) {
          note.textContent = 'Site access declined.'
          return
        }
        if (!registration) await chrome.scripting.registerContentScripts([{
          id, matches:[pattern], js:['launch.js'], runAt:'document_idle', persistAcrossSessions:true
        }])
        await chrome.scripting.executeScript({target:{tabId:tab.id}, files:['launch.js']})
      }
      await load()
      note.textContent = enabled ? 'Disabled. Refresh any open tabs to remove ✧.' : 'Enabled. Refresh other open tabs to show ✧.'
    } catch {
      note.textContent = 'Could not finish setup. Reopen this menu to check access.'
    } finally { toggle.disabled = false }
  }
}
load().catch(() => { note.textContent = 'Site settings unavailable here.' })

document.querySelector('#options').onclick = () => chrome.runtime.openOptionsPage()
async function route() {
  const {providers} = await chrome.storage.local.get('providers')
  document.querySelector('#key-status').textContent = routes(providers).length ?
    'Click ✦ to send this draft to Groq.' + (routes(providers).some(id=>id.startsWith('@cf/')) ? ' Workers AI fallback enabled.' : '') :
    'Save in Options to enable cloud review. ✧ runs basic checks locally.'
}
route().catch(() => { document.querySelector('#key-status').textContent = 'Open Options to check the key.' })
