import test from 'node:test'
import assert from 'node:assert/strict'
import {request,models,access,discover,routes} from '../extension/providers.mjs'

const config = {cloudConsent:true,semanticReview:true,available:models,key:'primary-secret',token:'backup-secret',account:'a'.repeat(32)}
const ok = {choices:[{finish_reason:'stop',message:{content:'{}'}}]}
const cf = {status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{}'}]}]}
function fixture(t,...responses) {
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    calls.push({url,...opts,body:opts.body && JSON.parse(opts.body)})
    const next = responses.shift()
    if (next instanceof Error) throw next
    return typeof next === 'number' ? new Response('',{status:next}) : Response.json(next)
  })
  return calls
}
const review = (options={},settings=config,signal=new AbortController().signal) =>
  request(settings,'Write a memo.',signal,undefined,options)

test('Groq first, no fallback on success, no credentials in messages',async t=>{
  const calls = fixture(t,ok)
  assert.equal((await review()).raw,'{}')
  assert.equal(calls.length,1)
  assert.equal(calls[0].url,'https://api.groq.com/openai/v1/chat/completions')
  assert.equal(calls[0].body.model,models[0])
  assert.doesNotMatch(JSON.stringify(calls[0].body),/secret/)
  assert.deepEqual(access({key:'only'}).origins,['https://api.groq.com/*'])
})
for (const status of [404,429,500,502,503,504]) test('approved fallback after '+status,async t=>{
  const calls = fixture(t,status,status,cf)
  assert.equal((await review()).raw,'{}')
  assert.equal(calls.length,3)
  const [a,,b] = calls
  assert.equal(b.url,'https://api.cloudflare.com/client/v4/accounts/'+config.account+'/ai/v1/responses')
  assert.equal(a.body.messages[1].content,b.body.input)
  assert.equal(b.body.model,models[2])
  assert.equal(a.headers.Authorization,'Bearer '+config.key)
  assert.equal(b.headers.Authorization,'Bearer '+config.token)
  assert.equal(b.redirect,'error')
})
test('no replay on denial, network failure, truncation or malformed content',async t=>{
  const cases = [400,401,403,new Error('offline'),{choices:[{finish_reason:'length'}]},{}]
  const calls = fixture(t,...cases)
  for (const _ of cases) assert.ok((await review()).error)
  assert.equal(calls.length,cases.length)
  assert.ok(calls.every(c=>c.body.model===models[0]))
})
test('pinned requests, missing consent and cancellation cannot fall through',async t=>{
  const calls = fixture(t,503,503,503,cf)
  assert.ok((await review({model:models[0]})).error)
  const localGroq = {cloudConsent:true,semanticReview:true,key:'only',available:models}
  assert.ok((await review({},localGroq)).error)
  assert.ok((await review({model:models[2]},localGroq)).error)
  assert.ok((await review({},config,AbortSignal.abort())).error)
  assert.equal((await review({model:models[2]})).raw,'{}')
  assert.deepEqual(calls.map(c=>c.body.model),[models[0],models[0],models[1],models[2]])
})
test('three generation attempts maximum, ordered even when the catalog is reversed',async t=>{
  const calls = fixture(t,503,429,429)
  assert.match((await review({},{...config,available:[...models].reverse()})).error,/Cloudflare HTTP 429/)
  assert.deepEqual(calls.map(c=>c.body.model),[
    'qwen/qwen3.8-27b','openai/gpt-oss-20b','@cf/openai/gpt-oss-20b'])
  assert.deepEqual(calls.map(c=>c.headers.Authorization),[config.key,config.key,config.token].map(k=>'Bearer '+k))
})
test('catalog filtering, pagination, provider isolation and missing primary',async t=>{
  const calls = fixture(t,{data:[{id:models[0],active:false},{id:models[1]},{id:'openai/gpt-oss-120b'},{id:models[2]}]},
    {result:[{name:"@cf/qwen/qwen3.8-27b"}],result_info:{total_pages:2}},
    {result:[{name:models[2]}],result_info:{total_pages:2}},503,cf)
  const available = await discover(config)
  assert.deepEqual(available,[models[1],models[2]])
  assert.equal(calls[0].url,'https://api.groq.com/openai/v1/models')
  assert.match(calls[2].url,/models\/search.*page=2$/)
  assert.ok(calls.every(c=>c.method==='GET' && !c.body))
  assert.equal(calls[1].headers.Authorization,'Bearer '+config.token)
  assert.equal((await review({},{...config,available})).raw,'{}')
  assert.deepEqual(calls.slice(3).map(c=>c.body.model),[models[1],models[2]])
})
test('old settings require consent, unknown models cannot be pinned',async t=>{
  const calls = fixture(t)
  assert.deepEqual(routes({key:'old'}),[])
  assert.ok((await review({model:'other'})).error)
  assert.deepEqual(calls,[])
})
test('Groq only setup never contacts Cloudflare and rejects unsupported catalogs',async t=>{
  const calls = fixture(t,{data:[{id:'wrong'}]},{data:[{id:models[0]}]})
  await assert.rejects(discover({key:'k'}),/neither/)
  assert.deepEqual(await discover({key:'k'}),[models[0]])
  assert.ok(calls.every(c=>new URL(c.url).hostname==='api.groq.com'))
})
test('pinned 20B and Workers AI reject incomplete output',async t=>{
  const calls = fixture(t,ok,cf,{...cf,status:'incomplete'})
  for (const model of [models[1],models[2]]) assert.equal((await review({model})).raw,'{}')
  assert.ok((await review({model:models[2]})).error)
  assert.match(calls[1].url,/ai\/v1\/responses$/)
  assert.equal(calls[1].body.input,calls[0].body.messages[1].content)
})
