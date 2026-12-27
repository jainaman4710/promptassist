import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import vm from 'node:vm'
import {examples, preview as render} from '../extension/examples.mjs'

function preview(source, selections) {
  return render(source, selections, examples.find(item => item.source === source) ?? localReview(source))
}

test('package allowlist and toolbar wiring with mock Chrome APIs', () => {
  const folder = new URL('../extension/', import.meta.url)
  assert.deepEqual(readdirSync(folder).sort(), ['editor.mjs','examples.mjs','local.mjs','manifest.json','open.js','review.css','review.html','review.mjs','reviewer.mjs'])
  const read = file => readFileSync(new URL(file, folder), 'utf8')
  const manifest = JSON.parse(read('manifest.json'))
  assert.equal(manifest.manifest_version, 3)
  assert.ok(!manifest.permissions && !manifest.host_permissions && !manifest.content_scripts)
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/)
  let click
  const opened = []
  vm.runInNewContext(read(manifest.background.service_worker), {chrome:{
    action:{onClicked:{addListener:fn => {click = fn}}},
    runtime:{getURL:path => 'local/' + path},
    tabs:{create:({url}) => opened.push(url)}
  }})
  assert.equal(opened.length, 0)
  click()
  assert.deepEqual(opened,['local/review.html'])
})

test('all eight approval combinations preserve protected source spans', () => {
  const source = examples[1].source
  for (let mask = 0; mask < 8; mask++) {
    const choices = new Set([0,1,2].filter(i => mask & (1 << i)))
    let expected = mask & 1 ? source.replace('Pleese','Please') : source
    if (mask & 2) expected += '\nLabel the pilot estimate as unverified.'
    if (mask & 4) expected += '\nState that the pilot estimate excludes travel.'
    assert.equal(preview(source, choices), expected)
    const changed = source.replace('400','900')
    assert.equal(preview(changed, choices), mask & 1 ? changed.replace('Pleese','Please') : changed)
  }
})

test('no inferred answer or additional work', () => {
  const source = examples[0].source
  for (const ids of [[],[0,1],[2]]) assert.equal(preview(source,new Set(ids)),source)
  for (const {source} of examples.slice(2)) assert.equal(preview(source,new Set([0])),source)
})

import {localReview} from '../extension/local.mjs'

test('unseen text only permits an approved prefix correction', () => {
  const draft = 'Plesae compare OLS and WLS.\n“Pleese pay $400.” Correction: $900.'
  assert.equal(preview(draft, new Set()), draft)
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

import {reviewDraft} from '../extension/reviewer.mjs'

test('only validated choices reach preview and apply, even with a subset or reordered reply', async () => {
  const source = examples[1].source
  let calls = 0
  const item = await reviewDraft(source, {respond: ({requestId}) => {
    calls++
    return JSON.stringify({requestId, issues:['travel-scope','opening-typo']})
  }})
  assert.equal(render(source, new Set(), item), source)
  assert.equal(render(source, new Set([1]), item), source + '\nState that the pilot estimate excludes travel.')
  assert.equal(render(source, new Set([0]), item), source.replace('Pleese','Please'))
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
