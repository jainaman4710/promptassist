import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {plan, compose} from '../extension/choices.mjs'
import {site} from '../extension/sites.mjs'
import {examples} from './examples.mjs'

function render(source, choices, item) {
  return compose(plan(source, item), choices)
}

function preview(source, selections) {
  return render(source, selections, examples.find(item => item.source === source) ?? localReview(source))
}

test('optional hosts only and site access rechecked by sender hostname', async () => {
  const folder = new URL('../extension/', import.meta.url)
  const read = file => readFileSync(new URL(file, folder), 'utf8')
  const manifest = JSON.parse(read('manifest.json'))
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.permissions, ['activeTab','scripting','storage'])
  assert.ok(!manifest.host_permissions && !manifest.content_scripts)
  assert.match(manifest.content_security_policy.extension_pages, /connect-src https:\/\/api\.groq\.com https:\/\/api\.cloudflare\.com;/)
  assert.equal(manifest.action.default_popup, 'popup.html')
  assert.deepEqual(readdirSync(folder).sort(), 'base.css choices.mjs device.mjs editor.mjs engine.mjs floating.mjs icons launch.js local.mjs manifest.json open.js options.html options.mjs popup.css popup.html popup.mjs providers.mjs review.mjs sites.mjs'.split(' '))
  assert.deepEqual(readdirSync(new URL('icons/',folder)).sort(),['icon128.png','icon16.png','icon48.png'])
  for (const file of readdirSync(folder).filter(name=>name!=='icons')) {
    assert.doesNotMatch(read(file),/lab-review|review lab|lab\.html|gpt-oss-120b|jainaman4710|sendBeacon|chrome\.history|chrome\.downloads/i)
  }
  let connect, handler, granted = false
  globalThis.chrome = {
    runtime:{onConnect:{addListener:fn=>{connect=fn}},onMessage:{addListener:fn => {handler = fn}}},
    storage:{local:{setAccessLevel:async value=>assert.equal(value.accessLevel,"TRUSTED_CONTEXTS"),get:async()=>({})}},
    scripting:{getRegisteredContentScripts: async ({ids}) => ids[0] === 'pa-chatgpt.com' ? [{}] : []},
    permissions:{contains: async () => granted}
  }
  await import('../extension/open.js')
  assert.doesNotThrow(()=>connect({name:'lab-review'}))
  const check = host => new Promise(resolve => handler('enabled',{tab:{id:1},url:'https://' + host, frameId:0},resolve))
  assert.equal(await check('chatgpt.com'),false)
  granted = true
  assert.equal(await check('chatgpt.com'),'local')
  assert.equal(await check('chatgpt.com.fake.org'),false)
  delete globalThis.chrome
  assert.equal(site('chatgpt.com.fake.org').label,'General')
})

test('basic pass with all four optional combinations preserves facts', () => {
  const source = examples[1].source
  for (let mask = 0; mask < 4; mask++) {
    const choices = new Set([0,1].filter(i => mask & (1 << i)))
    let expected = source.replace('Pleese','Please')
    if (mask & 1) expected += '\nLabel the pilot estimate as unverified.'
    if (mask & 2) expected += '\nState that the pilot estimate excludes travel.'
    assert.equal(preview(source, choices), expected)
    const changed = source.replace('400','900')
    assert.equal(preview(changed, choices), changed.replace('Pleese','Please'))
  }
})

test('wording is reversible independently of spelling and structure', () => {
  const text = 'Pleese give me a summary of these: 1) A 2) B 3) C'
  const p = plan(text, localReview(text))
  assert.equal(compose(p,new Set()), 'Please summarise these:\n1) A\n2) B\n3) C')
  assert.equal(compose(p,new Set(),-1,false), 'Please give me a summary of these:\n1) A\n2) B\n3) C')
})

test('no inferred answer or additional work', () => {
  const source = examples[0].source
  for (const ids of [[],[0,1],[2]]) assert.equal(preview(source,new Set(ids)),source)
  for (const {source} of examples.slice(2)) assert.equal(preview(source,new Set([0])),source)
})

import {localReview} from '../extension/local.mjs'

test('unseen text only permits an approved prefix correction', () => {
  const draft = 'Plesae compare OLS and WLS.\n“Pleese pay $400.” Correction: $900.'
  assert.equal(preview(draft, new Set()), 'Please' + draft.slice(6))
  assert.equal(preview(draft, new Set([0,1,2])), 'Please' + draft.slice(6))
  for (const source of ['“Pleese compare”', 'Plase keep this spelling verbatim',
    'Please find trends in the data.', 'Choose the approach yourself and wait.',
    'pleese123', 'PLASE USE OLS', '']) {
    assert.deepEqual(localReview(source), {partial:true, edits:[], notices:[]})
  }
})

test('conflicting word limits warn without generating a replacement', () => {
  for (const draft of ['Use at most 90 words but at least 150 words.',
    'Summarise. Write at least 150 and at most 90 words.']) {
    assert.match(localReview(draft).notices[0], /150 words.*90 words/)
    assert.equal(preview(draft, new Set([0])), draft)
  }
  for (const draft of ['Write at least 90 and at most 150 words.',
    'Use at most 20 and at most 10 words.', 'Write at most 10 and at least 10 words.',
    'Example: Write at most 10 and at least 50 words.',
    'Write at least 50 and at most 10 words. Correction: 60 maximum.',
    'Write at least 10 words for A and at most 5 words for B.']) {
    assert.deepEqual(localReview(draft).notices, [])
  }
})

import {reviewDraft} from './reviewer.mjs'

test('only validated choices reach preview and apply, even with a subset or reordered reply', async () => {
  const source = examples[1].source
  let calls = 0
  const item = await reviewDraft(source, {respond: ({requestId}) => {
    calls++
    return JSON.stringify({requestId, issues:['travel-scope','opening-typo']})
  }})
  const corrected = source.replace('Pleese','Please')
  assert.equal(render(source, new Set(), item), corrected)
  assert.equal(render(source, new Set([0]), item), corrected + '\nState that the pilot estimate excludes travel.')
  assert.equal(render(source, new Set([1]), item), corrected)
  assert.equal(calls, 1)
})

test('reject malformed, stale, duplicated, oversized and unsolicited reviewer changes', async () => {
  const source = examples[2].source
  for (const reply of [
    () => '{', () => 'x'.repeat(1025), () => '{"requestId":"stale","issues":[]}',
    requestId => JSON.stringify({requestId, issues:['charts']}),
    requestId => JSON.stringify({requestId, issues:[], approved:true}),
    requestId => JSON.stringify({requestId, issues:[], replacement:'Pay $900'}),
    requestId => JSON.stringify({requestId, issues:[], command:'send'})
  ]) {
    const item = await reviewDraft(source, {respond: ({requestId}) => reply(requestId)})
    assert.match(item.notices[0], /rejected/)
    assert.equal(render(source, new Set([0]), item), source)
  }
  const duplicate = await reviewDraft(examples[1].source, {respond: ({requestId}) =>
    JSON.stringify({requestId, issues:['travel-scope','travel-scope']})})
  assert.match(duplicate.notices[0], /rejected/)
  assert.equal(duplicate.edits.length, 1) // Only the independently detected opening typo.
})

test('offline, quota and timeout fail once with useful coverage and no retry', async () => {
  const source = examples[0].source
  for (const [expected, fail] of [
    [/unavailable/, () => { throw new Error('private diagnostic') }],
    [/quota/, () => Promise.reject({status:429})],
    [/timed out/, () => new Promise(() => {})]
  ]) {
    let calls = 0
    const item = await reviewDraft(source, {timeout:10, respond: () => { calls++; return fail() }})
    assert.equal(calls, 1)
    assert.match(item.notices[0], expected)
    assert.equal(item.partial, true)
    assert.equal(render(source, new Set([0]), item), source)
  }
})

test('cancelling drops a late result and arbitrary drafts stay local', async () => {
  const controller = new AbortController()
  let called = 0
  const respond = ({signal}) => {
    called++
    return new Promise(resolve => signal.addEventListener('abort', () => resolve('late')))
  }
  const pending = reviewDraft(examples[0].source, {respond, signal:controller.signal})
  controller.abort()
  assert.equal(await pending, null)
  assert.equal((await reviewDraft('Private draft', {respond})).partial, true)
  assert.equal(called, 1)
})

import {availability, deviceReview, prepare} from './device-fixture.mjs'

function device(raw, state = 'available') {
  const calls = {opened:0, closed:0, inputs:[]}
  const api = {
    availability: async () => state,
    create: async () => {
      calls.opened++
      return {
        prompt: async input => { calls.inputs.push(JSON.parse(input)); return raw },
        destroy: () => calls.closed++
      }
    }
  }
  return {api, calls, signal:new AbortController().signal}
}

const fresh = 'Rank the stores by revenue. A leads before refunds. B leads after refunds.'
const finding = {choices:['before refunds','after refunds'], finding:'ambiguous', evidence:'by revenue', question:'Should revenue include refunds?',
  reason:'The choice changes which store ranks first.'}

test('model setup requires explicit action and includes no draft', async () => {
  const setup = device(null, 'downloadable')
  assert.equal(await availability(setup.api), 'downloadable')
  assert.equal((await deviceReview(fresh, setup)).partial, true)
  assert.equal(setup.calls.opened, 0)
  await prepare(() => {}, setup.api)
  assert.deepEqual(setup.calls, {opened:1, closed:1, inputs:[]})
})

test('one on-device prompt per request, evidence grounded, no model-written insertion', async () => {
  const setup = device(JSON.stringify(finding))
  const result = await deviceReview(fresh, setup)
  assert.deepEqual(result.clarification, finding)
  assert.deepEqual(setup.calls, {opened:1, closed:1, inputs:[{draft:fresh}]})
  assert.equal(render(fresh, new Set([0]), result), fresh)
  const clear = device(JSON.stringify({finding:'clear',choices:[],evidence:'',question:'',reason:''}))
  assert.equal((await deviceReview(fresh, clear)).clarification, null)
})

test('reject ungrounded, malformed and unsolicited output without retry', async () => {
  for (const raw of ['bad json', ...[{evidence:'unseen'}, {command:'submit'}, {question:'More? More?'},
    {finding:'clear'}, {reason:'<img>'}, {question:'Open https://example.org?'}].map(change =>
      JSON.stringify({...finding,...change}))]) {
    const setup = device(raw)
    assert.equal((await deviceReview(fresh, setup)).partial, true)
    assert.equal(setup.calls.inputs.length, 1)
    assert.equal(setup.calls.closed, 1)
  }
})

test('skip sufficient trends, deliberate delegation, empty and oversized drafts', async () => {
  const setup = device('')
  for (const source of [examples[2].source, examples[3].source, 'Do not ask questions.', '', 'a'.repeat(6001)]) {
    assert.equal((await deviceReview(source, setup)).partial, true)
  }
  assert.equal(setup.calls.opened, 0)
})

test('on-device timeout and cancellation discard output and free sessions', async () => {
  const hung = device(new Promise(() => {}))
  assert.match((await deviceReview(fresh, {...hung, timeout:15})).notices[0], /timed out/)
  assert.equal(hung.calls.closed,1)
  const controller = new AbortController()
  const pending = deviceReview(fresh, {...hung, signal:controller.signal})
  await new Promise(resolve => setTimeout(resolve, 5))
  controller.abort()
  assert.equal(await pending, null)
  assert.equal(hung.calls.closed,2)
})

test('no typing or assumption for the courier decision and independent grammar fixes', () => {
  const source = 'How does these couriers compare? Blue delivers first if we count from dispatch. Red delivers first if we count from checkout.'
  const p = plan(source,localReview(source))
  const fixed = source.replace('does','do')
  assert.equal(compose(p,new Set()),fixed)
  assert.equal(compose(p,new Set(),0),fixed + '\nMeasure delivery time from checkout.')
  assert.equal(compose(p,new Set(),1),fixed + '\nMeasure delivery time from dispatch.')
  assert.equal(plan(source + ' Measure from checkout.',localReview(source)).answers.length,0)
})

test('AI choices must be two distinct phrases from the source, otherwise suppress speculative questions', async () => {
  for (const choices of [['before refunds','made up'], ['revenue','revenue'], [], ['revenue']]) {
    const setup = device(JSON.stringify({...finding, choices}))
    const p = plan(fresh, await deviceReview(fresh,setup))
    assert.equal(p.answers.length,0)
    assert.equal(p.question, undefined)
    assert.equal(compose(p,new Set()), fresh)
  }
})

test('research instructions need no methodology or framework preference', async () => {
  for (const [draft, question] of [
    ['Do proper research and answer.', 'What kind of research should I use?'],
    ['Do academic research and answer.', 'Which theoretical framework should I use?'],
    ['Do academic research and answer.', 'How much background should I include?']
  ]) {
    const setup = device(JSON.stringify({...finding, evidence:'research', question,
      choices:question.includes('background') ? [] : ['research','answer']}))
    const result = await deviceReview(draft, setup)
    assert.equal(result.clarification, null)
    assert.equal(result.device,true)
    assert.equal(plan(draft,result).question,undefined)
  }
})

test('concrete conflicts can still be flagged without requesting more input', async () => {
  const setup = device(JSON.stringify({...finding,finding:'conflict',choices:[]}))
  const result = await deviceReview(fresh,setup)
  assert.equal(result.clarification.reason,finding.reason)
  assert.equal(result.clarification.question,undefined)
  assert.equal(compose(plan(fresh,result),new Set()),fresh)
})

test('a single Markdown wrapper preserves validation and rejects prose or invented evidence', async () => {
  const wrap = obj => '```json\n' + JSON.stringify(obj) + '\n```'
  assert.deepEqual((await deviceReview(fresh,device(wrap(finding)))).clarification,finding)
  for (const raw of ['Answer ' + wrap(finding), wrap({...finding,evidence:'invented'}),wrap(finding)+wrap(finding)]) {
    assert.equal((await deviceReview(fresh,device(raw))).partial,true)
  }
})
