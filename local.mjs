// Narrow English checks only. Never paraphrase the rest of a draft.
export function localReview(source) {
  const edits = []
  const notices = []
  const opening = /^([Pp](?:leese|leae|lase|lesae)) (?=[a-zA-Z])/.exec(source)
  if (opening &&
      !/\b(verbatim|literal|typo|spelling|unchanged|exactly as written)\b/i.test(source)) {
    edits.push({
      from: opening[1], to: opening[1][0] === 'P' ? 'Please' : 'please',
      reason: 'The opening word may be a misspelling of “please”.',
      effect: 'Only the first word changes.'
    })
  }

  // Only pair adjacent, explicit bounds on the same output. Never choose a number.
  const bounds = /(?:^|[.!?]\s+|\n)(?:write|use|keep (?:it|the answer) to) (at least|at most) ([1-9]\d{0,6}) (?:words )?(?:and|but) (at least|at most) ([1-9]\d{0,6}) words(?:[.!](?=\s|$)|$)/i
  const match = bounds.exec(source)
  if (match && !/["“”‘’'`]|\b(example|ignore|instead|correction|previous|formerly|revised|quoted)\b/i.test(source)) {
    const [,first,a,second,b] = match
    if (first.toLowerCase() !== second.toLowerCase()) {
      const [min,max] = first.toLowerCase() === 'at least' ? [+a,+b] : [+b,+a]
      if (min > max) notices.push('The minimum (' + min + ' words) exceeds the maximum (' +
        max + ' words). Check which limit should change. Both numbers are preserved.')
    }
  }
  return {partial:true, edits, notices}
}
