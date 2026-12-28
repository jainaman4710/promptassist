import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewDraft,integrity} from '../extension/review.mjs'
import {routes,models} from '../extension/providers.mjs'
import {compose,plan} from '../extension/choices.mjs'
import {instructionsFor,prepareDraft} from '../extension/device.mjs'

const config = {cloudConsent:true,semanticReview:true,key:'key',available:models,account:'a'.repeat(32),token:'token'}
const source = 'Write a notice and a report. Keep it to three bullets for the notice. Give the report a table.'
const candidate = 'Write a notice in three bullets. Write a report with a table.'
const empty = {changes:[],finding:'clear',choices:[],evidence:'',question:'',reason:''}
const review = {...empty,issue:'scope',anchor:'three bullets',rewrite:candidate}
const accept = {verdict:'accept'}
function setup(t,...responses) {
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    const body = JSON.parse(opts.body)
    calls.push({url,body})
    const result = responses.shift()
    if (typeof result==='number') return new Response('',{status:result})
    if (!result) throw Error('unexpected request')
    return Response.json(body.messages ?
      {choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]} :
      {status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]})
  })
  return calls
}
const run = (draft=source,options={})=>reviewDraft(config,draft,new AbortController().signal,undefined,options)
test('scope rewrite is reversible, independently checked and absent from diagnostic events',async t=>{
  const calls = setup(t,review,accept)
  const events = []
  const {checked} = await run(source,{trace:line=>events.push(line)})
  const edits = plan(source,checked)
  assert.equal(compose(edits,new Set()),candidate)
  assert.equal(compose(edits,new Set(),-1,false),source)
  assert.deepEqual(calls.map(c=>c.body.model),models.slice(0,2))
  assert.deepEqual(JSON.parse(calls[1].body.messages[1].content),{draft:source,candidate})
  assert.doesNotMatch(calls[1].body.messages[0].content,/three bullets/)
  assert.doesNotMatch(events.join(' '),/notice|report|three bullets/)
  assert.match(events.join(' '),/second model/)
})
test('no rewrite or mechanical edits trigger a second request',async t=>{
  const calls = setup(t,empty,{...empty,changes:[{kind:'grammar',before:'notice',after:'notices'}]})
  assert.equal((await run()).checked.rewrite,undefined)
  assert.deepEqual((await run()).checked.changes,[])
  assert.equal(calls.length,2)
})
test('sufficient and literal examples stay local, instructions shared across destinations',async t=>{
  const calls = setup(t)
  for (const text of ['Analyse this dataset and tell me the important trends.', 'Keep this verbatim.']) assert.ok((await run(text)).error)
  assert.equal(calls.length,0)
  assert.equal(instructionsFor('Claude'),instructionsFor('ChatGPT'))
  assert.equal(prepareDraft('Compare teh fees.'),'Compare the fees.')
})
test('protected facts fail before transmission to validator',async t=>{
  const original = 'Write a memo for Priya. We might pay $400 next month if approved. Do not change OLS, [2] or “blue”.'
  const calls = setup(t,...['Priya','might','$400','next month','if','not','OLS','[2]','“blue”'].map(word=>({
    ...review,anchor:'memo',rewrite:original.replace(word,'different')})))
  for(let i=0;i<9;i++) {
    const {checked} = await run(original)
    assert.ok(checked.withheld)
    assert.equal(checked.rewrite,undefined)
  }
  assert.equal(calls.length,9)
})
test('unchanged polarity and numbers cannot substitute for semantic validation',async t=>{
  const draft = 'Use $20 for food and $50 for transport.'
  const calls = setup(t,{...review,anchor:'food',rewrite:'Budget $20 for transport and $50 for food.'},{verdict:'reject'})
  const {checked} = await run(draft)
  assert.equal(calls.length,2)
  assert.equal(checked.withheld,'meaning check rejected')
  assert.equal(checked.rewrite,undefined)
})
for(const [why,result] of [['denial',403],['failure',503],['uncertainty',{verdict:'uncertain'}],
  ['extra fields',{verdict:'accept',rewrite:'new text'}]]) {
  test('withhold rewrite after '+why+' without another attempt',async t=>{
    const calls = setup(t,review,result)
    assert.ok((await run()).checked.withheld)
    assert.equal(calls.length,2)
  })
}
test('no slow models, stale settings or cross-provider verification',async t=>{
  assert.deepEqual(routes({...config,cloudConsent:undefined}),[])
  assert.deepEqual(routes({...config,semanticReview:undefined}),[])
  assert.deepEqual(models,['qwen/qwen3.8-27b','openai/gpt-oss-20b','@cf/openai/gpt-oss-20b'])
  const calls = setup(t,503,429,review,accept)
  assert.equal((await run()).checked.rewrite,candidate)
  assert.deepEqual(calls.map(c=>c.body.model),[models[0],models[1],models[2],models[2]])
})
test('Single model stays pinned with a fresh verifier context',async t=>{
  const calls = setup(t,review,accept)
  assert.equal((await run(source,{model:models[1]})).checked.rewrite,candidate)
  assert.deepEqual(calls.map(c=>c.body.model),[models[1],models[1]])
})
test('unresolved depth remains selectable in both versions',()=>{
  const text = source+' Make it detailed and short.'
  assert.equal(integrity(text,candidate+' Make it short.','scope','notice',{}),'unresolved choice')
  const rewrite = candidate+' Make it detailed and short.'
  assert.equal(integrity(text,rewrite,'scope','notice',{}),'')
  const edits = plan(text,{rewrite})
  for (const enabled of [true,false]) assert.match(compose(edits,new Set(),1,enabled),/Make it short\.$/)
})
test('optional audience uses source material and requires an explicit gap and approval',()=>{
  const text = 'Draft an announcement. Our audience is new students. The announcement omits this audience.'
  const item = {changes:[{kind:'carry',before:'Our audience is new students',after:'announcement'}]}
  const result = plan(text,item)
  assert.equal(compose(result,new Set()),text)
  assert.match(compose(result,new Set([0])),/keep this audience in mind/)
  assert.deepEqual(plan(text.split(' The announcement')[0],item).additions,[])
  assert.deepEqual(plan(text+' No additions.',item).additions,[])
})
