import {instructionsFor} from './device.mjs'

const groq = 'https://api.groq.com/openai/v1'
const cloudflare = 'https://api.cloudflare.com/client/v4/accounts/'
export const models = ['qwen/qwen3.8-27b','openai/gpt-oss-20b','@cf/openai/gpt-oss-20b']
export const workerBudget = 20000
const isCF = id => id.startsWith('@cf/')
export const access = config => ({
  origins:(config?.token ? [groq,cloudflare] : [groq]).map(url=>new URL(url).origin+'/*')
})
const validAccount = config => /^[a-f0-9]{32}$/i.test(config.account) && Boolean(config.token)
export function routes(config,pinned) {
  if (config?.cloudConsent !== true || !config.semanticReview || !config.key || !Array.isArray(config.available)) return []
  return (pinned ? models.filter(id=>id===pinned) : models)
    .filter(id=>config.available.includes(id) && (!isCF(id) || validAccount(config)))
}

function optionsFor(key,signal) {
  return {credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal,
    headers:{Authorization:'Bearer '+key}}
}

// Store only recognized identifiers. Listing a model cannot prove inference quota.
export async function discover(config) {
  const signal = AbortSignal.timeout(15000)
  const get = async (url,key,provider) => {
    const response = await fetch(url,{method:'GET',...optionsFor(key,signal)})
    if (!response.ok) throw Error(provider+' catalog access denied or unavailable (HTTP '+response.status+').')
    return response.json()
  }
  const groqList = await get(groq+'/models',config.key,'Groq')
  const found = new Set(groqList.data.filter(m=>m.active!==false).map(m=>m.id))
  const available = models.filter(id=>!isCF(id) && found.has(id))
  if (!available.length) throw Error('Groq lists neither Qwen 3.8 nor GPT-OSS 20B.')
  if (config.token) {
    if (!validAccount(config)) throw Error('Invalid Workers AI account.')
    const names = new Set()
    for (let page=1; page<=20; page++) {
      const url = cloudflare+config.account+'/ai/models/search?per_page=50&page='+page
      const body = await get(url,config.token,'Workers AI')
      if (body.success===false || !Array.isArray(body.result)) throw Error('Cannot read Workers AI catalog.')
      for (const entry of body.result) names.add(entry.name)
      const info = body.result_info
      const pages = info?.total_pages ?? Math.ceil(info?.total_count/(info?.per_page || 50))
      if (!body.result.length || (Number.isFinite(pages) ? page>=pages : body.result.length<50)) break
      if (page===20) throw Error('Workers AI catalog incomplete.')
    }
    const listed = models.filter(id=>isCF(id) && names.has(id))
    if (!listed.length) throw Error('No supported Workers AI models found. Disable fallback to use Groq alone.')
    available.push(...listed)
  }
  return available
}

function completion(id,messages) {
  // Workers AI exposes GPT-OSS through the Responses API.
  if (id.startsWith('@cf/openai/')) return {
    path:'/responses',
    body:{model:id,instructions:messages[0].content,input:messages[1].content,stream:false,max_output_tokens:4096},
    read(data) {
      if (data.status!=='completed') return
      const parts = data.output?.filter(item=>item.type==='message').flatMap(item=>item.content)
      if (parts?.length===1 && parts[0].type==='output_text') return parts[0].text
    }
  }
  return {
    path:'/chat/completions',
    body:{model:id,messages,stream:false,max_tokens:4096,
      ...(id.startsWith('openai/') ? {reasoning_effort:'low'} : {}),
      ...(!isCF(id) ? {response_format:{type:'json_object'}} : {})},
    read(data) {
      const choice = data.choices?.[0]
      if (choice?.finish_reason==='stop') return choice.message?.content
    }
  }
}

export async function request(config,draft,signal,progress = () => {},options = {}) {
  const {model,trace = () => {},check,deadline = Date.now()+workerBudget} = options
  const queue = routes(config,model)
  if (!queue.length) return {error:'Model unavailable. Save provider settings again in Options.'}
  const messages = [
    {role:'system',content:check ? check.instructions : instructionsFor()},
    {role:'user',content:JSON.stringify(check ? {draft,candidate:check.candidate} : {draft})}
  ]
  for (const [index,id] of queue.entries()) {
    if (signal.aborted || Date.now() > deadline-2000)
      return {error:'Review stopped before the next request.'}
    const backup = isCF(id)
    const provider = backup ? 'Cloudflare' : 'Groq'
    const base = backup ? cloudflare+config.account+'/ai/v1' : groq
    progress(id)
    try {
      const call = completion(id,messages)
      if (check) call.body[backup ? 'max_output_tokens' : 'max_tokens'] = 1024
      const opts = optionsFor(backup ? config.token : config.key,signal)
      opts.headers['Content-Type'] = 'application/json'
      const response = await fetch(base+call.path,{...opts,method:'POST',body:JSON.stringify(call.body)})
      trace(provider+' · HTTP '+response.status)
      if (!response.ok) {
        const unavailable = [404,429,500,502,503,504].includes(response.status)
        if (unavailable && index+1<queue.length) {
          trace('Next available model · '+queue[index+1])
          continue
        }
        const hint = response.status === 429 ? 'Rate or quota limit.' :
          [401,403].includes(response.status) ? 'Check credentials and permissions.' : 'Review unavailable.'
        return {error:provider+' HTTP '+response.status+'. '+hint}
      }
      const raw = call.read(await response.json())
      if (signal.aborted || typeof raw !== 'string' || !raw || raw.length > 12000)
        return {error:provider+' returned an incomplete review.'}
      trace(provider+' · complete response')
      return {raw,id}
    } catch {
      return {error:signal.aborted ? 'Review stopped or reached the 20-second limit.' :
        provider+' review interrupted or unreadable. Retry manually.'}
    }
  }
}
