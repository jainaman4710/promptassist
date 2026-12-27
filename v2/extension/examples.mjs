import {localReview} from './local.mjs'

// Scripted suggestions apply only to the unmodified practice examples.
export const examples = [
  {
    title: 'Regional sales',
    source: 'Rank the regions by sales.\n\nNorth leads in gross sales. South leads after returns. Our reports use both definitions.',
    question: 'Which sales figure should determine the ranking?',
    reason: 'The two definitions put different regions first.',
    answers: [
      ['Gross sales', 'Use gross sales for the ranking.', 'North will rank first.'],
      ['After returns', 'Use sales after returns for the ranking.', 'South will rank first.']
    ]
  },
  {
    title: 'Budget correction',
    source: 'Pleese estimate the effect of training on retention using OLS.\n\nThe original memo said “Budget: $400 per team.”\nCorrection: the pilot budget is $900 per team. Keep the original figure for the comparison group.\n\nUse the pilot estimate for planning. It is unverified and excludes travel, but the summary currently omits both caveats.',
    edits: [
      {from: 'Pleese', to: 'Please', reason: 'The opening word is misspelled.', effect: 'Corrects only the first word.'},
      {to: 'Label the pilot estimate as unverified.', reason: 'The summary omits the reliability caveat.', effect: 'Readers can distinguish an estimate from a confirmed amount.'},
      {to: 'State that the pilot estimate excludes travel.', reason: 'Travel is outside the estimate.', effect: 'The summary will identify the excluded cost.'}
    ]
  },
  {title: 'Dataset trends', source: 'Analyse this dataset and tell me the important trends'},
  {title: 'Delegated choice', source: 'Choose the method yourself. Wait for the next file before you start.'}
]

export function review(source) {
  return examples.find(item => item.source === source) ?? localReview(source)
}

// Accept only choices defined for this exact source. No arbitrary replacement text.
export function preview(source, selections) {
  const item = review(source)
  if (item.answers) {
    const chosen = item.answers.filter((_, index) => selections.has(index))
    return chosen.length === 1 ? source + '\n' + chosen[0][1] : source
  }
  let text = source
  item.edits?.forEach(({from, to}, index) => {
    if (!selections.has(index)) return
    if (from) {
      if (source.startsWith(from)) text = to + text.slice(from.length)
    } else text += '\n' + to
  })
  return text
}
