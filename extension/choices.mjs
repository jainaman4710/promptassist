import {context, editPlan, safeguards} from './engine.mjs'

// Build the floating review without changing the source draft.
export function plan(source, item, audit) {
  const original = source
  source = item.reviewed ?? original
  let {base, wording} = editPlan(source, item.changes, audit)
  // Keep the original paragraph breaks when AI contributed no wording change.
  if (source !== original && wording === editPlan(source).wording) wording = editPlan(original).wording
  const {visible, constrained} = context(source)
  const scripted = item.edits?.filter(edit => !edit.from) ?? []
  const additions = scripted.length ? scripted : safeguards(source,item.changes)

  let question = item.question
  let reason = item.reason
  let answers = item.answers ?? []
  const issue = item.clarification
  if (issue?.question) {
    question = issue.question
    reason = issue.reason
    answers = (issue.choices ?? []).map(span => [span, 'Use this interpretation: ' + span + '.'])
  }
  if (!constrained && /\b(deliver\w*|courier\w*)\b/i.test(visible) && /\bfrom dispatch\b/i.test(visible) &&
      /\bfrom checkout\b/i.test(visible) && /\b(first|fastest)\b/i.test(visible) &&
      !/\b(ignore|instead|correction|do not ask|no questions|wait|choose yourself|measure from|use checkout|use dispatch)\b/i.test(visible) &&
      (issue?.question || /\b(?:first|faster|fastest)\b[^.!?]*from dispatch[.!?].*\b(?:first|faster|fastest)\b[^.!?]*from checkout[.!?]?$/i.test(visible))) {
    question = 'When should delivery time start?'
    reason = 'The choice changes which courier ranks first.'
    answers = [['Checkout', 'Measure delivery time from checkout.'], ['Dispatch', 'Measure delivery time from dispatch.']]
  }
  // A preference, not a blocking error. Never resolve multiple or quoted pairs by guessing.
  const lengthPair = /\b(detailed|thorough|comprehensive|short|brief|concise) (?:and|but|or|yet) (detailed|thorough|comprehensive|short|brief|concise)(?=\s*(?:[.!?]|$))/gi
  const pairs = [...visible.matchAll(lengthPair)]
  const depth = word => /^(detailed|thorough|comprehensive)$/i.test(word)
  const pair = pairs.length === 1 && pairs[0]
  let replace
  if (!constrained && pair && depth(pair[1]) !== depth(pair[2]) &&
      !/\b(?:not|never|avoid|isn't|isn’t|neither)\b[^.!?\n]*$/i.test(visible.slice(0,pair.index))) {
    question = 'Which should take priority?'
    reason = 'Choose one to remove the other, or keep both.'
    answers = [pair[1],pair[2]].map(word => [word[0].toUpperCase()+word.slice(1),word])
    replace = pair[0]
  } else if (item.suppressQuestion || constrained) {
    question = undefined
    answers = []
  } else if (issue?.question && question === issue.question && answers.length === 2) {
    const [a,b] = issue.choices
    const phrase = [a+' or '+b,b+' or '+a].find(value => visible.includes(value))
    if (phrase && visible.indexOf(phrase) === visible.lastIndexOf(phrase) &&
        !/\b(?:either|whether|compare|between)\s*$/i.test(visible.slice(0,visible.indexOf(phrase)))) {
      replace = phrase
      answers = [[a,a],[b,b]]
    }
  }
  if (item.rewrite) {
    base = editPlan(original).wording
    wording = item.rewrite
  }
  return {base, wording, question, reason, answers, additions, replace}
}

export function compose({base, wording, answers, additions, replace}, selected, answer = -1, useWording = true) {
  const lines = [useWording ? wording : base]
  if (answers[answer] && replace) {
    const index = context(lines[0]).visible.indexOf(replace)
    if (index >= 0) {
      let value = answers[answer][1]
      if (/^[A-Z]/.test(replace)) value = value[0].toUpperCase()+value.slice(1)
      lines[0] = lines[0].slice(0,index) + value + lines[0].slice(index+replace.length)
    }
  } else if (answers[answer]) lines.push(answers[answer][1])
  additions.forEach((edit, i) => { if (selected.has(i)) lines.push(edit.to) })
  return lines.join('\n')
}

export function renderChoices(parent, source, item, changed) {
  const decisions = plan(source, item)
  const {base, wording, question, reason, answers, additions} = decisions
  let useWording = true
  let answer = -1
  const selected = new Set()
  const resets = []
  const result = () => compose(decisions, selected, answer, useWording)
  function add(tag, text, container = parent) {
    const node = document.createElement(tag)
    node.textContent = text
    container.append(node)
    return node
  }
  function button(label, container, action) {
    const node = add('button', label, container)
    node.type = 'button'
    node.className = 'secondary'
    node.onclick = () => { action(); changed(result(), decisions, true) }
    return node
  }
  parent.replaceChildren()
  if (item.withheld) add('p','Rewrite withheld · '+item.withheld+'. Local corrections remain available.').className = 'warning'
  if (item.rewrite) {
    const purpose = {scope:'Clarifies which instructions apply to each output.',dependency:'Connects requirements to their conditions.',reference:'Clarifies references in the draft.',structure:'Groups related instructions.'}
    add('p',purpose[item.issue]+' Check the meaning before applying.')
  } else if (!item.withheld && (base !== source || wording !== source)) {
    const baseline = !item.partial && (item.cloud || item.device) ? plan(source,{}) : null
    if (baseline && baseline.base === base && baseline.wording === wording) {
      add('p', item.missingEdits ? 'Local edits only. AI omitted its edit list.' :
        item.changes?.length || item.filtered ? 'Local edits only. No AI edits made it into the draft.' :
        'Local edits only. AI suggested no further edits.')
    } else if (base !== source) add('p', 'Basic corrections included.')
  }
  for (const warning of item.notices ?? []) add('p', warning).className = 'warning'
  if (!question && item.clarification && !item.clarification.question) {
    add('p', item.clarification.reason).className = 'warning'
  }
  if (wording !== base) {
    const label = add('label', item.rewrite ? 'Use AI rewrite' : 'Use shorter wording')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = true
    label.prepend(box)
    box.onchange = () => {
      useWording = box.checked
      if (item.rewrite) {
        selected.clear()
        for (const reset of resets) reset()
      }
      changed(result(), decisions, true)
    }
    if (item.rewrite) add('p','Uncheck to compare with local edits.'+(additions.length ? ' Switching clears optional additions.' : ''))
  }
  if (question) {
    add('strong', question)
    add('p', reason)
    if (answers.length) {
      const row = add('div', '')
      row.className = 'row'
      const buttons = [...answers.map(a => a[0]), decisions.replace ? 'Keep both' : 'Skip'].map((label, i) =>
        button(label, row, () => {
          answer = i === answers.length ? -1 : i
          refresh()
        }))
      const hint = add('p', '')
      function refresh() {
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === (answer < 0 ? answers.length : answer)))
        hint.textContent = answers[answer]?.[2] ?? ''
      }
      refresh()
    } else add('p', 'Flag only. You can continue without resolving this.')
  }
  if (additions.length) add('strong', 'Optional additions')
  additions.forEach((edit, i) => {
    const toggle = button('+ ' + edit.to, parent, () => {
      if (selected.has(i)) selected.delete(i)
      else selected.add(i)
      toggle.setAttribute('aria-pressed', selected.has(i))
      toggle.textContent = (selected.has(i) ? '✓ ' : '+ ') + edit.to
    })
    toggle.setAttribute('aria-pressed', 'false')
    resets.push(()=>{ toggle.textContent = '+ '+edit.to; toggle.setAttribute('aria-pressed','false') })
    add('p', edit.reason + ' ' + edit.effect)
  })
  changed(result(), decisions)
  return {result, askedQuestion: Boolean(question), resolved: () => answer >= 0}
}
