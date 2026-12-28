import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,compose} from '../extension/choices.mjs'
import {deviceReview} from './device-fixture.mjs'
import {validate} from '../extension/device.mjs'
import {localReview} from '../extension/local.mjs'
import {editPlan, safeguards} from '../extension/engine.mjs'

function reviewer(reply) {
  const calls = []
  const api = {availability:async () => 'available', create:async () => ({
    prompt:async (data,{responseConstraint}) => {
      assert.ok(responseConstraint.required.includes('changes'))
      calls.push(JSON.parse(data))
      return JSON.stringify({finding:'clear', evidence:'', question:'', reason:'', choices:[], ...reply})
    }, destroy() {}
  })}
  return {calls, options:{api,signal:new AbortController().signal}}
}

test('one response combines agreement, structure, reversible wording and an optional limitation',async () => {
  const fact = 'The prices exclude shipping'
  const source = 'These suppliers has comparable lead times and the same return policy. ' + fact +
    '. Draft a recommendation in order to identify the best supplier for our next order.'
  const model = reviewer({changes:[
    {kind:'agreement',before:'These suppliers has',after:'These suppliers have'},
    {kind:'paragraph',before:'Draft a recommendation',after:''},
    {kind:'wording',before:'in order to',after:'to'},
    {kind:'carry',before:fact,after:'recommendation'}
  ]})
  const item = await deviceReview(source,model.options)
  const decisions = plan(source,item)
  const base = source.replace('has','have').replace('. Draft','.\n\nDraft')
  const shorter = base.replace('in order to','to')
  assert.equal(compose(decisions,new Set(),-1,false),base)
  assert.equal(compose(decisions,new Set()),shorter)
  assert.equal(compose(decisions,new Set([0])), shorter + '\nIn the recommendation, make this limitation explicit: “The prices exclude shipping.”')
  assert.deepEqual(model.calls,[{draft:source}])
})

test('literal and technical spans survive multi-sentence repairs exactly', () => {
  const protectedText = '“teh results” and `teh` [teh] {teh} https://example.org/teh\n' +
    'Correction: retain teh $900 and OLS rather than $400.\n```\nPleese do not edit this.\n```'
  const original = 'Pleese compare teh findings. How does these differ?\n' + protectedText
  assert.equal(editPlan(original).base, 'Please compare the findings. How do these differ?\n' + protectedText)
  assert.equal(editPlan('How do this and that compare?').base,'How do this and that compare?')
  assert.equal(editPlan('How do it work?').base,'How does it work?')
})

test('structure keeps order, numbering, custom formatting and quantities', () => {
  const numbered = 'Compare: 1. OLS 2. WLS 3. $90 4. $100'
  const result = editPlan(numbered).base
  assert.equal(result,'Compare:\n1. OLS\n2. WLS\n3. $90\n4. $100')
  assert.equal(editPlan(result).base,result)
  for (const source of ['Use a single line. '+numbered,'Preserve formatting. '+numbered,'Compare: 1) A 3) C','“'+numbered+'”']) {
    assert.equal(editPlan(source).base,source)
  }
})

test('unsupported substitutions, repeated spans and edits inside quotes fail closed', () => {
  const source = 'Use OLS and keep $900. Do not omit details. “In order to” is quoted. Use A in order to B in order to C.'
  for (const [before,after] of [['OLS','WLS'],['$900','$400'],['Do not','Do'],['In order to','To'],['in order to','to'],['omit details','delete all']]) {
    assert.equal(editPlan(source,[{kind:'wording',before,after}]).wording,source)
  }
})

test('only an explicit omission earns a local carry-forward offer', () => {
  const source = 'Draft a memo. The estimates are preliminary. The memo omits this caveat.'
  const p = plan(source,localReview(source))
  assert.equal(p.additions.length,1)
  const mixed = 'The survey is incomplete. ' + source
  assert.deepEqual(safeguards(mixed),p.additions)
  assert.equal(compose(p,new Set()),source)
  const applied = compose(p,new Set([0]))
  assert.equal(safeguards(applied).length,0)
  for (const tail of [' Do not mention the estimates.', ' Nothing else.', ' Correction: now verified.']) {
    assert.equal(safeguards(source + tail).length,0)
  }
  assert.equal(safeguards('Draft a memo. The estimates are preliminary.').length,0)
})

test('ignore invented deliverables and partial, hypothetical or stale facts', () => {
  for (const [fact,before,after] of [
    ['The estimate is unverified','The estimate is unverified','chart'],
    ['The estimate is unverified but approved','The estimate is unverified','report'],
    ['If the data is incomplete','If the data is incomplete','report'],
    ['The old forecast is unverified','The old forecast is unverified','report'],
    ['“The forecast is unverified”','The forecast is unverified','report']
  ]) {
    const text = 'Write a report. ' + fact + '.'
    assert.deepEqual(safeguards(text,[{kind:'carry',before,after}]),[])
  }
})

test('do not ask about rejected or superseded choices, framework preferences or sufficient tasks', async () => {
  for (const source of ['Use gross sales, not net sales.', 'Use gross sales. Correction: use net sales.',
    'Compare gross sales to “net sales”.', 'Compare gross sales with net sales. No questions.']) {
    const model = reviewer({finding:'ambiguous', evidence:'gross sales', question:'Which amount should decide?',
      reason:'The ranking would change.', choices:['gross sales','net sales'],changes:[]})
    assert.equal(plan(source,await deviceReview(source,model.options)).question,undefined)
  }
  for (const source of ['Do academic research and answer.', 'Analyse this dataset and tell me the important trends',
    'I am analysing mutual funds. Explain the factors influencing returns using academic research.']) {
    const p = plan(source,localReview(source))
    assert.equal(compose(p,new Set()),source)
    assert.equal(p.question,undefined)
    assert.equal(p.additions.length,0)
  }
})

test('malformed changes keep basic fixes and cannot introduce an instruction', async () => {
  const source = 'Pleese write a report.'
  for (const changes of [[{kind:'send',before:'report',after:'post'}],
    [{kind:'carry',before:'missing',after:'report'}],Array(5).fill({kind:'wording',before:'write',after:'send'})]) {
    const model = reviewer({changes})
    const item = await deviceReview(source,model.options)
    assert.equal(item.partial,true)
    assert.equal(compose(plan(source,item),new Set([0])), 'Please write a report.')
    assert.equal(model.calls.length,1)
  }
})

test('supported phrasing accepts American spelling and preserves punctuation, quantities and constraints', () => {
  const source = 'Can you give me a summary of 3 reports?'
  const before = 'give me a summary of 3 reports?'
  for (const after of ['summarize 3 reports?', 'summarise 3 reports?']) {
    const result = editPlan(source,[{kind:'wording',before,after}])
    assert.equal(result.base,source)
    assert.equal(result.wording,'Can you ' + after)
  }
  for (const after of ['summarize 2 reports?', 'summarise 3 reports!', 'delete 3 reports?']) {
    assert.equal(editPlan(source,[{kind:'wording',before,after}]).wording,source)
  }
})

test('pronoun repair leaves literal examples and variable names alone', () => {
  const text = 'How should i start? i want to compare the results for index i. “i want”'
  assert.equal(editPlan(text).base,'How should I start? I want to compare the results for index i. “i want”')
})

test('proofread across a rough draft while preserving conditional plans, examples and names', () => {
  const source = 'i needs help with a new buisness. please make the posts profesional. i want lots of customer to visit. everyone like tea. if i gets a permit, i will sell it for $8. Keep `i needs` and “coffe” as examples.'
  const p = plan(source,localReview(source))
  assert.equal(p.base,'I need help with a new business. Please make the posts professional. I want lots of customers to visit. Everyone likes tea. If I get a permit, I will sell it for $8. Keep `i needs` and “coffe” as examples.')
})

test('a repeated depth preference is resolved in place without changing protected text',()=>{
  const source = 'Quote “detailed and short”. Make it detailed and short.'
  const p = plan(source,{suppressQuestion:true})
  assert.equal(compose(p,new Set(),0),'Quote “detailed and short”. Make it detailed.')
  assert.equal(compose(p,new Set(),1),'Quote “detailed and short”. Make it short.')
  assert.equal(compose(p,new Set()),source)
  for (const draft of ['Quote “detailed and short”.','Do not make it short and detailed.', 'Keep it short and detailed. No questions.','Make one short and detailed. Make two short and detailed.']) {
    assert.equal(plan(draft,{}).answers.length,0)
  }
})

test('model proofreading supports more than four repairs and rejects meaning changes',async()=>{
  const source = 'The gardens is green. The boats is blue. The bikes is red. The bikes has lights. The boats has sails. Do not sell tickets.'
  const changes = [['gardens is','gardens are'],['boats is','boats are'],['bikes is','bikes are'],['bikes has','bikes have'],['boats has','boats have'],['Do not sell','Do now sell']].map(([before,after])=>({kind:'grammar',before,after}))
  const model=reviewer({changes})
  const p=plan(source,await deviceReview(source,model.options))
  assert.equal(p.base,'The gardens are green. The boats are blue. The bikes are red. The bikes have lights. The boats have sails. Do not sell tickets.')
})

test('grammar edits generalize to unseen typos and preserve qualifiers and noun modifiers',()=>{
  const draft='Find many customer service roles. This documnet might change. Keep 30 days.'
  const changes=[['documnet','document'],['might','will'],['30 days','90 days']].map(([before,after])=>({kind:'grammar',before,after}))
  assert.equal(editPlan(draft,changes).base,draft.replace('documnet','document'))
})

test('one bad source anchor or clarification cannot discard independent grammar fixes',async()=>{
  const source='These suppliers has similar fees. Keep $80.'
  const valid={kind:'agreement',before:'These suppliers has',after:'These suppliers have'}
  const wrong={kind:'wording',before:'Confidential typo',after:'secret'}
  const log=[]
  const model=reviewer({changes:[wrong,valid],finding:'ambiguous',evidence:'missing personal evidence',question:'What?',reason:'Test'})
  const item=await deviceReview(source,{...model.options,trace:s=>log.push(s)})
  assert.equal(item.filtered,true)
  assert.deepEqual(item.changes,[valid])
  assert.equal(item.clarification,null)
  assert.equal(compose(plan(source,item),new Set()),'These suppliers have similar fees. Keep $80.')
  assert.match(log.join(' '),/source phrase not found.*invalid clarification/)
  assert.doesNotMatch(log.join(' '),/Confidential|personal|secret|suppliers|80/)
  assert.equal(model.calls.length,1)
})
test('rejected JSON leaves no raw output in diagnostic reports',async()=>{
  const {validate}=await import('../extension/device.mjs')
  const log=[]
  assert.throws(()=>validate('personal text','secret draft',s=>log.push(s)))
  assert.deepEqual(log,['Validation rejected · invalid JSON'])
})

test('a local typo repair leaves room for a compatible verb correction',()=>{
  const change={kind:'grammar',before:'teh charts that has',after:'the charts that have'}
  assert.equal(plan('Compare teh charts that has labels.',{changes:[change]}).base,'Compare the charts that have labels.')
  assert.deepEqual([...auditProposals('Compare teh charts. Use OLS.',[
    {kind:'grammar',before:'teh',after:'the'},{kind:'wording',before:'OLS',after:'ML'}
  ])],[['already covered',1],['unsupported wording',1]])
})

test('recover unique grammar anchors across horizontal spaces only',()=>{
  const raw=JSON.stringify({finding:'clear',question:'',reason:'',choices:[],evidence:'',
    changes:[{kind:'grammar',before:'These suppliers has',after:'These suppliers have'}]})
  for (const gap of ['  ','\u00a0']){
    const source='These'+gap+'suppliers has fees.'
    assert.equal(plan(source,validate(raw,source)).base,'These'+gap+'suppliers have fees.')
  }
  for (const source of ['someThese  suppliers has','These\nsuppliers has','These  suppliers has. These  suppliers has.','these  suppliers has']){
    assert.throws(()=>validate(raw,source),/Invalid review/)
  }
})

test('Nano receives only basic repairs, anchors its own change on that version and preserves choices',async()=>{
  const source='i needs help with a coffe shop. Give me a summary of a offer. Make it detailed and short.'
  const model=reviewer({changes:[{kind:'grammar',before:'a offer',after:'an offer'}]})
  const item=await deviceReview(source,model.options)
  assert.deepEqual(model.calls,[{draft:'I need help with a coffee shop. Give me a summary of a offer. Make it detailed and short.'}])
  const p=plan(source,item)
  assert.equal(compose(p,new Set(),0,false),'I need help with a coffee shop. Give me a summary of an offer. Make it detailed.')
  assert.equal(compose(p,new Set(),1),'I need help with a coffee shop. Summarise an offer. Make it short.')
})
test('numeric context can anchor an edit but amounts, qualifiers and punctuation cannot change',()=>{
  const source='For $50, provide a overview of fees.'
  const apply = after=>editPlan(source,[{kind:'grammar',before:source,after}]).base
  assert.equal(apply(source.replace('a overview','an overview')),source.replace('a overview','an overview'))
  for (const altered of ['$60','£50','$50.00','about $50']) assert.equal(apply(source.replace('$50',altered)),source)
  assert.equal(apply(source.replace(',',';')),source)
  assert.equal(apply(source.replace('provide','remove')),source)
})

test('9.5 task lead is reversible and preserves conditions, citations, code and names',()=>{
  const task = 'compare Orion and Vega only if costs stay below $50 [3]. Keep `limit=50`.'
  const source = 'What I need you to do is '+task
  const result = editPlan(source)
  assert.equal(result.base,source)
  assert.equal(result.wording,'Compare'+task.slice(7))
  for (const text of ['Analyse this dataset and tell me the important trends.',
    'Do not rewrite. '+source,'“I would like you to compare Orion and Vega.”',
    'I would like you to not include prices.']) {
    assert.equal(editPlan(text).wording,text)
    assert.deepEqual(safeguards(text),[])
  }
})
test('9.5 labelled sections preserve order and single paragraph requests',()=>{
  const text = 'Background: Our two offices share an inventory system and have different opening hours. Task: Compare their order logs for March. Constraints: Keep all dates and costs intact.'
  assert.equal(editPlan(text).base,text.replace(' Task:', '\n\nTask:').replace(' Constraints:', '\n\nConstraints:'))
  assert.equal(editPlan(text+' Use one paragraph.').base,text+' Use one paragraph.')
})
test('9.5 recover unique wording across horizontal spacing only',()=>{
  const text = 'Work in  the absence of a label.'
  const raw = JSON.stringify({finding:'clear',evidence:'',reason:'',question:'',choices:[],
    changes:[{kind:'wording',before:'in the absence of',after:'without'}]})
  assert.equal(editPlan(text,validate(raw,text).changes).wording,'Work without a label.')
  for (const s of [text+' '+text,'“'+text+'”',text.replace('  ','\n')]) assert.throws(()=>validate(raw,s))
})
test('9.5 tentative dates stay conditional and additions require opt-in',()=>{
  const text = 'Draft an announcement. The opening date is subject to approval. The announcement omits this condition.'
  const result = plan(text,{})
  assert.equal(compose(result,new Set()),text)
  assert.match(compose(result,new Set([0])),/explicit: “The opening date is subject to approval.”/)
  assert.deepEqual(safeguards(text+' Do not mention dates.'),[])
})

function auditProposals(source,changes,inspect) {
  const outcomes = new Map()
  const prefix = []
  let prior = plan(source,{})
  for (const change of changes) {
    prefix.push(change)
    const audit = []
    const next = plan(source,{changes:prefix},audit)
    const status = audit.at(-1)
    let result
    if (next.wording !== prior.wording) result = 'changed preview'
    else if (next.base !== prior.base) result = 'changed basic version only'
    else if (JSON.stringify(next.additions) !== JSON.stringify(prior.additions)) result = 'changed optional additions'
    else if (status === 'optional') result = 'no new eligible addition'
    else if (status === 'accepted') result = 'same result after local checks'
    else result = status ?? 'protected draft'
    inspect?.(change,result)
    outcomes.set(result,(outcomes.get(result) ?? 0)+1)
    prior = next
  }
  return outcomes
}
