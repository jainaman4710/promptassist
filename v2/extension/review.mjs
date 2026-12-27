import {composer} from './editor.mjs'
import {examples, preview} from './examples.mjs'

import {reviewDraft} from './reviewer.mjs'

const byId = id => document.getElementById(id)
const picker = byId('example')
const mode = byId('mode')
const chat = byId('chat')
const editor = () => byId(mode.selectedIndex ? 'composer' : 'draft')
let undo = null
function forgetUndo() {
  undo = null
  byId('undo').hidden = true
}
const status = message => { byId('status').textContent = message }
let active = null
const adapter = composer(editor, () => chat.value && picker.value && [chat.value, picker.value].join('/'), () => {
  forgetUndo()
  if (active) close('Review expired. Check the current draft again.')
})

function close(message) {
  active?.controller.abort()
  active = null
  byId('apply').onclick = null
  byId('result').hidden = true
  byId('idle').hidden = false
  byId('options').replaceChildren()
  for (const id of ['original','preview','note']) byId(id).textContent = ''
  byId('heading').textContent = 'Review'
  status(message)
}

function loadExample() {
  adapter.invalidate()
  const source = examples[picker.selectedIndex].source
  byId('draft').value = source
  byId('composer').textContent = source
  status('')
}

examples.forEach(item => picker.add(new Option(item.title)))
picker.onchange = loadExample
chat.onchange = loadExample
mode.onchange = () => {
  adapter.invalidate()
  const plain = byId('draft')
  const rich = byId('composer')
  if (mode.selectedIndex) rich.textContent = plain.value
  else plain.value = rich.innerText
  plain.hidden = !!mode.selectedIndex
  rich.hidden = !mode.selectedIndex
  status('')
}
byId('reset').onclick = loadExample
loadExample()

function current(session) {
  if (active !== session) return false
  if (adapter.matches(session)) return true
  adapter.invalidate()
  return false
}

function update(session) {
  const text = preview(session.source, session.selected, session.item)
  byId('preview').textContent = text
  byId('apply').disabled = text === session.source
  byId('note').textContent = ''
}

function offer(session, parent, index, edit) {
  const label = document.createElement('label')
  label.className = 'offer'
  const box = document.createElement('input')
  box.type = 'checkbox'
  const wording = document.createElement('strong')
  wording.textContent = edit.from ? edit.from + ' → ' + edit.to : edit.to
  const detail = document.createElement('span')
  detail.textContent = edit.reason + ' ' + edit.effect
  label.append(box, wording, detail)
  parent.append(label)
  box.onchange = () => {
    if (!current(session)) return
    if (box.checked) session.selected.add(index)
    else session.selected.delete(index)
    update(session)
  }
}

function ask(session, item, parent) {
  const question = document.createElement('label')
  question.textContent = item.question
  const hint = document.createElement('p')
  hint.textContent = item.reason + ' Answering alone changes nothing.'
  const answer = document.createElement('select')
  answer.id = 'answer'
  answer.add(new Option('Skip for now', ''))
  item.answers.forEach(([title], index) => answer.add(new Option(title, index)))
  const choice = document.createElement('div')
  question.append(answer)
  parent.append(question, hint, choice)
  answer.onchange = () => {
    if (!current(session)) return
    session.selected.clear()
    choice.replaceChildren()
    if (answer.value !== '') {
      const index = Number(answer.value)
      const [, to, effect] = item.answers[index]
      offer(session, choice, index, {to, reason: 'Makes the ranking rule explicit.', effect})
    }
    update(session)
  }
}

function apply(session) {
  if (!current(session)) return
  const text = preview(session.source, session.selected, session.item)
  if (text === session.source || text !== byId('preview').textContent) return
  const result = adapter.write(session, text)
  if (result === 'manual') {
    byId('note').textContent = 'Cannot insert safely. Select and copy the exact preview manually.'
    return
  }
  if (result !== 'verified') return close('Could not verify the edit. Check the draft before continuing.')
  undo = {after: adapter.capture(), before: session.source}
  byId('undo').hidden = false
  close('Changes applied. Nothing was sent.')
  editor().focus()
}

byId('undo').onclick = () => {
  if (!undo) return
  const result = adapter.write(undo.after, undo.before)
  forgetUndo()
  close(result === 'verified' ? 'Original restored.' : 'Undo unavailable. Check your current draft.')
}

byId('review').onclick = async () => {
  close('')
  forgetUndo()
  const snapshot = adapter.capture()
  if (!snapshot) return status('Select an active practice chat first.')
  const session = {...snapshot, selected: new Set(), controller: new AbortController()}
  active = session
  if (byId('slow').checked) {
    status('Reviewing the example…')
    await new Promise(resolve => setTimeout(resolve, 2000))
    if (!current(session)) return
    status('')
  }
  const item = await reviewDraft(session.source, {signal:session.controller.signal})
  if (!item || !current(session)) return
  session.item = item
  byId('idle').hidden = true
  byId('result').hidden = false
  byId('heading').textContent = item.partial ? 'Partial review' :
    item.question ? 'One question' : item.edits ? 'Choose changes' : 'No changes needed'
  byId('coverage').textContent = item.partial
    ? 'Local checks cover a few opening typos and conflicting word limits. Meaning remains unchecked.'
    : 'Example check complete. No AI review.'
  const options = byId('options')
  for (const notice of item.notices ?? []) {
    const warning = document.createElement('p')
    warning.className = 'warning'
    warning.textContent = notice
    options.append(warning)
  }
  if (item.partial && !item.edits.length && !item.notices.length) {
    options.textContent = 'No matching issue found by these limited checks.'
  }
  if (item?.question) ask(session, item, options)
  item?.edits?.forEach((edit, index) => offer(session, options, index, edit))
  byId('original').textContent = session.source
  byId('apply').onclick = () => apply(session)
  update(session)
  byId('heading').focus()
}

byId('keep').onclick = () => { close('Original kept.'); editor().focus() }
byId('cancel').onclick = () => { close('Review cancelled.'); editor().focus() }
