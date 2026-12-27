import {examples, review, preview} from './examples.mjs'

const byId = id => document.getElementById(id)
const picker = byId('example')
const editor = () => byId('draft')
const status = message => { byId('status').textContent = message }
let active = null
let revision = 0

function close(message) {
  active = null
  byId('result').hidden = true
  byId('idle').hidden = false
  byId('options').replaceChildren()
  for (const id of ['original','preview','note']) byId(id).textContent = ''
  byId('heading').textContent = 'Review'
  status(message)
}

function invalidate() {
  revision++
  if (active) close('Review expired. Check the current draft again.')
}

function loadExample() {
  invalidate()
  editor().value = examples[picker.selectedIndex].source
  status('')
}

examples.forEach(item => picker.add(new Option(item.title)))
picker.onchange = loadExample
byId('reset').onclick = loadExample
document.addEventListener('input', event => {
  if (event.target === editor()) invalidate()
})
document.addEventListener('visibilitychange', invalidate)
window.addEventListener('pagehide', invalidate)
globalThis.chrome?.tabs?.onActivated?.addListener(invalidate)
loadExample()

function current(session) {
  if (active !== session) return false
  if (document.hidden || session.revision !== revision ||
      session.chat !== picker.value || session.editor !== editor() ||
      editor().value !== session.source) {
    invalidate()
    return false
  }
  return true
}

function update(session) {
  const text = preview(session.source, session.selected)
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
  const text = preview(session.source, session.selected)
  if (text === session.source || text !== byId('preview').textContent) return
  const field = session.editor
  if (field.readOnly || field.disabled) {
    byId('note').textContent = 'Cannot insert safely. Select and copy the exact preview manually.'
    return
  }
  field.value = text
  const verified = field === editor() && field.value === text
  close(verified ? 'Changes applied. Nothing was sent.' : 'Could not verify the edit. Check the draft before continuing.')
  field.focus()
}

byId('review').onclick = () => {
  close('')
  const session = {editor: editor(), source: editor().value, chat: picker.value,
    revision, selected: new Set()}
  active = session
  const item = review(session.source)
  byId('idle').hidden = true
  byId('result').hidden = false
  byId('heading').textContent = !item ? 'Partial review' :
    item.question ? 'One question' : item.edits ? 'Choose changes' : 'No changes needed'
  byId('coverage').textContent = item ? 'Example check complete. No AI review.' :
    'This draft has no scripted match. Meaning and wording remain unchecked.'
  const options = byId('options')
  if (item?.question) ask(session, item, options)
  item?.edits?.forEach((edit, index) => offer(session, options, index, edit))
  byId('original').textContent = session.source
  byId('apply').onclick = () => apply(session)
  update(session)
  byId('heading').focus()
}

byId('keep').onclick = () => { close('Original kept.'); editor().focus() }
byId('cancel').onclick = () => { close('Review cancelled.'); editor().focus() }
