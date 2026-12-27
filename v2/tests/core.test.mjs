import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import vm from 'node:vm'
import {examples, preview} from '../extension/examples.mjs'

test('package allowlist and toolbar wiring with mock Chrome APIs', () => {
  const folder = new URL('../extension/', import.meta.url)
  assert.deepEqual(readdirSync(folder).sort(), ['editor.mjs','examples.mjs','manifest.json','open.js','review.css','review.html','review.mjs'])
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
    assert.equal(preview(changed, choices), changed)
  }
})

test('no inferred answer or additional work', () => {
  const source = examples[0].source
  for (const ids of [[],[0,1],[2]]) assert.equal(preview(source,new Set(ids)),source)
  for (const {source} of examples.slice(2)) assert.equal(preview(source,new Set([0])),source)
})
