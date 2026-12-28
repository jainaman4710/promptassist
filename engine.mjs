// Work only on spans in the captured source. Only validated rules produce patches.
const literal = /\b(?:verbatim|literally|literal|unchanged|exact wording|exactly as written|preserve (?:all )?(?:formatting|wording)|(?:do not|don't) (?:edit|rewrite|rephrase)|typos?|spelling)\b/i
const defer = /\b(?:wait for|don't start|do not start|hold off|choose (?:the )?\w+ yourself)\b/i
const noExtras = /\b(?:no (?:extras?|additions?|suggestions?|questions?)|(?:do not|don't|never) (?:ask|add|include|mention)|only (?:correct|fix)|nothing else)\b/i
export const protectedSpan = /```[\s\S]*?(?:```|(?![\s\S]))|`[^`\n]*(?:`|$)|“[^”]*(?:”|$)|"[^"]*(?:"|$)|‘[^’]*(?:’|$)|(?<!\w)'[^'\n]*'(?!\w)|(?:https?:\/\/|www\.)\S+|[\w.+-]{1,100}@[\w.-]+|\[[^\]\n]*\]|\{[^}\n]*\}|<[^>\n]*>|^(?:\s*>| {4}|\t|(?:example|correction|original|quote|instead|updated)\s*:).*$/gim

export function context(source) {
  // Preserve UTF-16 offsets, including emoji, while hiding literal and superseded text.
  const visible = source.replace(protectedSpan, text => text.replace(/[^\n]/g, '\u0000'))
  const frozen = source.length > 24000 || literal.test(visible) || defer.test(visible)
  const constrained = frozen || noExtras.test(visible) ||
    /\b(?:correction|supersedes?|disregard|ignore (?:the )?(?:old|earlier|previous)|use this interpretation|measure delivery time from)\b/i.test(source)
  return {visible, frozen, constrained}
}

function initialCase(from, to) {
  return /^[A-Z]/.test(from) ? to[0].toUpperCase() + to.slice(1) : to
}

const corrections = new Map(Object.entries({
  coffe:'coffee', busines:'business', buisness:'business', profesional:'professional',
  proffesional:'professional', succesful:'successful', markting:'marketing', oppurtunity:'opportunity',
  advertisment:'advertisement', resturant:'restaurant', recomend:'recommend', adress:'address',
  recieve:'receive', becuase:'because', enviroment:'environment', availabe:'available',
  pleese:'please', pleae:'please', plase:'please', plesae:'please', plese:'please',
  teh:'the', seperate:'separate', breif:'brief', relevent:'relevant',
  comparision:'comparison', diffrence:'difference', diffrences:'differences',
  summry:'summary', explaination:'explanation', signifcant:'significant',
  reasearch:'research', resarch:'research', wihch:'which', thier:'their'
}))

// Equivalences accepted from a model. Reject other substitutions, even if fluent.
const equivalents = [
  [/\bfor the reason that\b/gi, 'because'],
  [/\bin the absence of\b/gi, 'without'],
  [/\bin a situation where\b/gi, 'when'],
  [/\bin order to\b/gi, 'to'], [/\bfor the purpose of\b/gi, 'for'],
  [/\bdue to the fact that\b/gi, 'because'], [/\bin the event that\b/gi, 'if'],
  [/\bwith regard to\b/gi, 'about'], [/\bon the basis of\b/gi, 'based on'],
  [/\b(?:at this point in time|at the present time)\b/gi, 'now'],
  [/\b(?:give me|provide me with|provide) an overview of\b/gi, 'outline'],
  [/\b(?:give me|provide me with|provide) a description of\b/gi, 'describe'],
  [/\b(?:give me|provide me with|provide) a comparison of\b/gi, 'compare'],
  [/\b(?:give me|provide me with|provide) a breakdown of\b/gi, 'break down'],
  [/\b(?:give me|provide me with|provide) a summary of\b/gi, 'summarise'],
  [/\b(?:give me|provide me with|provide) an explanation of\b/gi, 'explain'],
  [/\b(?:give me|provide me with|provide) a list of\b/gi, 'list'],
  [/\b(?:carry out|perform|conduct) an analysis of\b/gi, 'analyse'],
  [/\bmake a comparison between\b/gi, 'compare'],
  [/\bprovide me with\b/gi, 'provide'],
  [/\bwith the exception of\b/gi, 'except for'],
  [/\bin the near future\b/gi, 'soon'],
  [/\btake into consideration\b/gi, 'consider'],
  [/\bin spite of the fact that\b/gi, 'although']
]
function normalise(text) {
  for (const [pattern, replacement] of equivalents) {
    text = text.replace(pattern, match => initialCase(match, replacement))
  }
  return text
}

function equivalentWording(before, after) {
  // Keep surrounding punctuation and numbers exact. Only the recognised phrase may change.
  if (after.trim() !== after || !after || after.length >= before.length ||
      !/^[A-Za-z0-9 \u00a0,.!?'-]+$/.test(before)) return false
  const expected = normalise(before.replace(/[ \u00a0]+/g,' '))
  if (expected === before.replace(/[ \u00a0]+/g,' ')) return false
  if (expected === after) return true
  // Accept US spelling only for the two verbs produced by these rules.
  return expected.replace(/\b([Ss]ummari|[Aa]naly)se\b/g,'$1ze') === after &&
    !/\b(?:summarise|analyse)\b/i.test(before)
}

function locate(visible, phrase) {
  const start = visible.indexOf(phrase)
  if (!phrase || phrase.includes('\u0000') || start < 0 || start !== visible.lastIndexOf(phrase)) return -1
  if (/[\p{L}\p{N}_]/u.test(visible[start-1] ?? '') || /[\p{L}\p{N}_]/u.test(visible[start+phrase.length] ?? '')) return -1
  return start
}

function apply(source, patches) {
  let end = 0
  let text = ''
  for (const {start, length, to} of patches) {
    text += source.slice(end, start) + to
    end = start + length
  }
  return text + source.slice(end)
}

// AI identifies a grammatical subject in context. Only local agreement pairs can change.
function agreement(phrase) {
  const match = /^(These|Those|Both|Each|Every|This|That) ([a-z]{3,30}) (is|are|has|have|does|do|was|were)$/.exec(phrase)
  if (!match) return
  const [, determiner, noun, verb] = match
  const plural = ['These','Those','Both'].includes(determiner)
  if (plural !== noun.endsWith('s')) return
  const pair = plural ? {is:'are',has:'have',does:'do',was:'were'} : {are:'is',have:'has',do:'does',were:'was'}
  return pair[verb] && [determiner, noun, pair[verb]].join(' ')
}

// Grammar proposals must preserve word order, names, amounts, polarity and punctuation.
// Accept bounded inflections, agreement pairs, contractions and doubled-letter repairs.
function grammatical(before,after) {
  if (!after.trim() || after !== after.trim() || /[^\p{L}0-9 $£€₹%:;',.?!-]/u.test(before + after)) return false
  if (before.replace(/[\p{L}']+/gu,'#') !== after.replace(/[\p{L}']+/gu,'#')) return false
  const words = s => s.match(/[\p{L}']+|[^\p{L}' ]/gu) ?? []
  const a = words(before), b = words(after)
  if (!a.length || a.length !== b.length) return false
  const verbs = [['is','are','am'],['was','were'],['has','have'],['does','do']]
  return a.every((token,i) => {
    if (token === b[i]) return true
    const x = token.toLowerCase(), y = b[i].toLowerCase()
    if (x === y) return token === 'i' || (i === 0 && initialCase('A',token) === b[i])
    if (!/^[a-z]+$/.test(token) || !/^[a-z']+$/.test(b[i])) return false
    // Only change articles before an unchanged common noun with predictable pronunciation.
    if ((x === 'a' && y === 'an') || (x === 'an' && y === 'a')) {
      const noun = a[i+1]
      return noun === b[i+1] && (y === 'an'
        ? /^(?:example|estimate|option|outline|overview|update|answer|analysis|idea|email|image|article|introduction|explanation|event|offer|issue|order|item)$/
        : /^(?:plan|report|guide|summary|table|list|comparison|chart|draft|proposal|recommendation|strategy|question|review|message|business)$/).test(noun)
    }
    if (verbs.some(group => group.includes(x) && group.includes(y))) return true
    if (corrections.get(x) === y) return true
    if (/^(?:dont|doesnt|didnt|isnt|arent|wasnt|werent|wouldnt|shouldnt|couldnt|cant)$/.test(x))
      return y === x.slice(0,-1)+"'t"
    if (x.length < 4 || y.length < 4) return false
    // A model can repair an adjacent transposition without substituting new letters.
    if (x.length === y.length && x.length >= 6) {
      const j = [...x].findIndex((letter,i) => letter !== y[i])
      if (j >= 0 && x.slice(0,j)+x[j+1]+x[j]+x.slice(j+2) === y) return true
    }
    const singular = word => /ies$/.test(word) ? word.slice(0,-3)+'y' : word.replace(/(?<!s)s$/,'')
    if (singular(x) === singular(y)) return true
    return x.length >= 5 && y.length >= 5 && Math.abs(x.length-y.length) === 1 &&
      x.replace(/(.)\1/g,'$1') === y.replace(/(.)\1/g,'$1')
  })
}

// Re-mask after patching, so changed offsets cannot expose code or literal examples.
function proofread(text,shorten) {
  const {visible} = context(text)
  const prose = part => {
    let s = part
      .replace(/\bi (?=am\b|(?:really |also |still |just )?(?:want|needs?|gets?|have|will|would|could|should|prefer|think|plan|hope|know|do|dont|don't|can|expect|like|use|make|open|sell|write|start|learn|find)\b)/g,'I ')
      .replace(/\b(don|doesn|didn|isn|aren|wasn|weren|wouldn|shouldn|couldn|can)t\b/gi,"$1't")
      .replace(/\b(I|we|they|you) (needs|gets|wants|likes|uses|makes|plans|knows|thinks|works|sells|writes|drinks)\b/gi,(_,subject,verb)=>subject+' '+verb.slice(0,-1))
      .replace(/\b(I|we|they|you) has\b/gi,'$1 have')
      .replace(/\b(everyone|everybody|someone|somebody|nobody) (drink|want|need|like|know|work|use|buy|love|get)\b/gi,'$1 $2s')
      .replace(/\b(the|these|those|my|our|your) (posts|ideas|plans|results|prices|products|options|customers|examples|requirements|answers|reports|figures|messages) is\b/gi,'$1 $2 are')
      .replace(/\b(lots of|many|several|a few|a lot of) (customer|client|visitor|post|example|option|product|idea|friend|student|question|message|user|item|follower)\b(?=[,.!?]|$| (?:to|and|or|who|for|that|from|on|will|can|in|at|with|by|are|have)\b)/gi,'$1 $2s')
      .replace(/\b(young|old|older|younger) peoples\b/gi,'$1 people')
      .replace(/\b(that|which) (I am|we are) open (?=next (?:month|week|year)|tomorrow)/gi,'$1 $2 opening ')
      .replace(/\b(need|want|would like) help for my\b/gi,'$1 help with my')
      .replace(/\b(cuz|coz)\b/gi,m=>initialCase(m,'because'))
      .replace(/\b(instagram|facebook|tiktok|youtube|linkedin|whatsapp)\b/g,(m,word,offset,all) =>
        /[@#./_-]$/.test(all.slice(0,offset)) || /^[./_-]\w/.test(all.slice(offset+m.length)) ? m :
        ({instagram:'Instagram',facebook:'Facebook',tiktok:'TikTok',youtube:'YouTube',linkedin:'LinkedIn',whatsapp:'WhatsApp'})[m])
      .replace(/\b(maybe|perhaps) (sandwich|flyer|poster|video|newsletter|website|logo|blog|report|brochure|podcast) if\b/gi,'$1 a $2 if')
      .replace(/\b(or|and)( like)? (social media|blog) post for (?=Instagram|TikTok|Facebook|LinkedIn|YouTube)/g,'$1$2 a $3 post for ')
      .replace(/\b(Instagram|TikTok|Facebook|LinkedIn|YouTube) and (Instagram|TikTok|Facebook|LinkedIn|YouTube) and (Instagram|TikTok|Facebook|LinkedIn|YouTube)(?: too)?\b/g,'$1, $2, and $3')
      .replace(/\b(please|tell me|show me) what (hashtag|keyword|template|format|platform) to use\b/gi,'$1 which $2 to use')
      .replace(/\b(everyone|everybody|we|they) ([a-z]+ [a-z]+) right\?/gi,'$1 $2, right?')
      .replace(/\b(next (?:week|month|year)) maybe or soon\b/gi,'soon, possibly $1')
      .replace(/\b(because|so) (I|we) ([^,.!?\n]{6,70}) and (I|we) (need|want|hope|plan)\b/g,'$1 $2 $3, and $4 $5')
      .replace(/\b(soon|today|tomorrow|next month|next week|next year),? and I (want|need|plan)\b/g,'$1, and I $2')
      .replace(/\b(good|professional|friendly|casual|formal|helpful) but also\b/gi,'$1, but also')
      .replace(/\b(good|short|clear|professional) so please\b/gi,'$1, so please')
      .replace(/\b(thanks|thank you) (please|make|give|write|keep|help) /gi,'$1. $2 ')
      .replace(/\b(yeah|yes|also|so) (add|tell|write|include|give|make|keep) /gi,'$1, $2 ')
    if (shorten) s = s
      .replace(/\b(?:or|and) like (?=(?:a |an )?(?:social media|blog|email|video|marketing|flyer|poster)\b)/gi,m=>m.split(' ')[0]+' ')
      .replace(/\b(?:so, )?write me a whole (strategy|plan|guide|report|proposal) for (marketing|promoting|launching|managing)\b/gi,'write a complete $1 for $2')
      .replace(/\bwhat time to post\b/gi,m=>initialCase(m,'when to post'))
      .replace(/\bhow to do (marketing|accounting|advertising)\b/gi,'how $1 works')
      .replace(/\bnew ([a-z]+ (?:shop|store|studio)|restaurant|bakery|store|bookshop|cafe) business that I am opening\b/gi,'new $1, which I am opening')
      .replace(/\bI want to make a (marketing|business|sales|project) plan\b/gi,'I want to create a $1 plan')
      .replace(/\b(?:very good and |really good and )(professional|clear|concise|detailed|friendly)\b/gi,'$1')
      .replace(/\b(cheap|expensive), well not too \1 because ([^,.!?\n]+), just ([a-z]+)\b/gi,'$3, since $2')
      .replace(/\b(also, tell me |tell me )([^.!?\n]{10,90}) and make sure\b/gi,'$1$2. Make sure')
      .replace(/\bI really need this ([a-z ]{3,30}) to be good, so please /gi,'For this $1, please ')
      .replace(/\bwrite everything about how to\b/gi,'explain how to')
      .replace(/\band also maybe ([a-z]+)\? (?:Yeah|Yes), add \1 too and\b/gi,'. Include $1 and')
      .replace(/ +\. Include /g,'. Include ')
      .replace(/\b(young|younger) people (like|enjoy) (it|them) and (old|older) people too\b/gi,'both younger and older people $2 $3')
      .replace(/\b(?:yeah|yes), add\b/gi,'add')
      .replace(/\b(flyers|advertising|social media|posters) and email stuff\b/gi,'$1 and email marketing')
      .replace(/\bmake it really good and\b/gi,'make it')
      .replace(/\band also maybe a\b/gi,'and possibly a')
      .replace(/\bThanks\. (Make|Keep) it ([a-z ]{3,50})\./gi,'$1 it $2. Thanks.')
    return s
  }
  // Process only visible runs. Capitalise common sentence openings at real boundaries.
  const patched = visible.replace(/[^\u0000]+/g,prose)
  const hidden = visible.matchAll(/\u0000+/g)
  const restored = patched.replace(/\u0000+/g,() => {
    const span = hidden.next().value
    return text.slice(span.index,span.index+span[0].length)
  })
  const masked = context(restored).visible
  const replacements = []
  for (const m of masked.matchAll(/(?:^|[.!?]\s+|\n)(please|how|what|why|where|when|which|for|if|everyone|everybody|so|also|don't|thanks|thank|yeah|yes|add|include|make|write|create|tell|explain|help|give|compare|can|could|we|the|it|this|my|keep|provide|draft|describe|list|outline|summarise|summarize|analyse|analyze)\b(?=[ ,.!?])/g)) {
    const start = m.index + m[0].length - m[1].length
    replacements.push({start,length:1,to:m[1][0].toUpperCase()})
  }
  // Break long single-paragraph drafts at changes of task, without moving sentences.
  const formatted = apply(restored,replacements)
  if (formatted.length < 400 || /\n|\b(?:one|single) (?:line|paragraph)\b/i.test(masked)) return formatted
  const breaks = []
  let last = 0
  for (const m of context(formatted).visible.matchAll(/[.!?] (?=(?:Please|I want|I need|Write|Make sure|Also,|Don't forget|Include|Tell me|Explain|Create)\b)/g)) {
    if (m.index-last < 130 || formatted.length-m.index < 70) continue
    breaks.push({start:m.index+1,length:1,to:'\n\n'})
    last = m.index
  }
  return apply(formatted,breaks)
}

export function editPlan(source, changes = [], audit) {
  const {visible, frozen} = context(source)
  if (frozen) return {base:source, wording:source}
  const patches = []
  const used = new Uint8Array(source.length)
  function add(start, from, to, optional = false) {
    if (start < 0 || from === to || visible.slice(start,start+from.length) !== from ||
        from.includes('\u0000') || used.subarray(start, start+from.length).includes(1)) return
    used.fill(1, start, start+from.length)
    patches.push({start, length:from.length, to, optional})
    return true
  }

  // Restrict typo changes to ordinary prose, leaving identifiers and acronyms alone.
  for (const match of visible.matchAll(/(?<![\p{L}\p{N}_./@#-])[A-Za-z]+(?![\p{L}\p{N}_/@-]|\.[a-z])/gu)) {
    const word = match[0]
    const replacement = corrections.get(word.toLowerCase())
    if (replacement && /^[A-Z]?[a-z]+$/.test(word)) add(match.index,word,initialCase(word,replacement))
  }
  // Pronoun in ordinary English prose, excluding variables, quoted text and code.
  for (const m of visible.matchAll(/(?:^|[.!?]\s+|\n|\b(?:how|where|when|why|what) (?:should|can|could|do|would) )(i)(?= (?:am|want|need|have|would|will|think|prefer|start|begin|use|write|choose|do|make|find|compare|learn)\b)/gi)) {
    if (m[1] === 'i') add(m.index+m[0].length-1,'i','I')
  }
  const grammar = [
    [/\b(What|Which) is the differences between\b/g, '$1 are the differences between'],
    [/\b(How|Why|When|Where) does (these|those|they|we)\b/g, '$1 do $2'],
    [/\b(How|Why|When|Where) do (this|that|it) (work|affect|compare|change|relate|differ|influence)\b/g, '$1 does $2 $3'],
    [/\b(These|Those) (results|figures|estimates|values|numbers|findings) is\b/g, '$1 $2 are']
  ]
  for (const [pattern,to] of grammar) {
    for (const match of visible.matchAll(pattern)) add(match.index, match[0], match[0].replace(pattern,to))
  }

  // Split consecutive numbered items, preserving every marker, in source order.
  if (!/\b(?:one|single) (?:line|paragraph)\b/i.test(visible)) {
    for (const list of visible.matchAll(/: +(?=1[.)] )[^\n]+/g)) {
      const markers = [...list[0].matchAll(/( +)(\d{1,2})([.)]) (?=\S)/g)]
      if (markers.length < 2 || !markers.every((m,i) => +m[2] === i+1 && m[3] === markers[0][3])) continue
      for (const m of markers) add(list.index+m.index,m[1],'\n')
    }
  }

  // Make the task visible without moving any condition or changing the verb.
  const lead = /(?:^|[.!?] |\n)((?:What I (?:want|need) you to do is|I would like you to|The task is to) (write|draft|explain|compare|describe|list|summari[sz]e|outline|review|analyse|analyze|create|prepare))(?= [\p{L}\p{N}])/gu
  for (const match of visible.matchAll(lead)) {
    const [full,from,verb] = match
    add(match.index+full.length-from.length,from,initialCase(from,verb),true)
  }

  // Separate explicit task and constraint labels in a dense block. Never reorder it.
  if (source.length >= 160 && !/\n|\b(?:one|single) (?:line|paragraph)\b/i.test(visible)) {
    for (const m of visible.matchAll(/[.!?] (?=(?:Task|Constraints|Requirements|Output format|Deliverable): )/g))
      add(m.index+1,' ','\n\n')
  }

  // Preserve the full source anchor while merging compatible grammar corrections
  // token by token. A local spelling fix must not hide a different verb repair.
  function proposal({kind,before,after}) {
    if (kind === 'carry') return 'optional'
    const start = locate(visible,before)
    if (start < 0) return 'ambiguous or protected source'
    if (before === after) return 'unchanged proposal'
    if (patches.some(p=>p.start===start && p.length===before.length && p.to===after)) return 'already covered'
    if (kind === 'paragraph') {
      if (after || before.length < 8 || source.length < 160 || !/^[A-Z]/.test(before) ||
          !/[.!?] $/.test(visible.slice(0,start)) || /\b(?:one|single) (?:line|paragraph)\b/i.test(visible)) return 'layout restriction'
      return add(start-1,' ','\n\n') ? 'accepted' : 'overlap'
    }
    if (kind === 'wording') {
      if (!equivalentWording(before,after)) return 'unsupported wording'
      return add(start,before,after,true) ? 'accepted' : 'overlap'
    }
    if (kind === 'agreement' && agreement(before) !== after) return 'unsupported agreement'
    if (kind !== 'agreement') {
      const normalize = text => text.replace(/[ \u00a0]+/g,' ')
      const shape = text => normalize(text).replace(/[\p{L}']+/gu,'#')
      if (shape(before) !== shape(after)) return 'changed structure, punctuation or numbers'
      if (kind !== 'grammar' || !grammatical(normalize(before),normalize(after))) return 'unsupported grammar'
    }
    const words = text => [...text.matchAll(/[\p{L}']+/gu)]
    const from = words(before), to = words(after)
    const pending = []
    for (const [i,word] of from.entries()) {
      const replacement = to[i][0]
      if (word[0] === replacement) continue
      const at = start+word.index
      if (used.subarray(at,at+word[0].length).includes(1)) {
        if (patches.some(p=>p.start===at && p.length===word[0].length && p.to===replacement)) continue
        return 'overlap'
      }
      pending.push([at,word[0],replacement])
    }
    for (const args of pending) add(...args)
    return pending.length ? 'accepted' : 'already covered'
  }
  for (const change of changes) {
    const status = proposal(change)
    if (audit) audit.push(status)
  }
  const prefix = /(?:^|[.!?]\s+|\n)(?:(?:[Pp]lease|[Pp]leese|[Pp]lesae|[Pp]lase|[Pp]leae|[Pp]lese) )?((?:[Gg]ive me|[Pp]rovide me with|[Pp]rovide) (?:a summary|an explanation|a list) of|[Pp]rovide me with(?= (?:a|an|the) )|[Mm]ake a comparison between|(?:[Cc]arry out|[Pp]erform|[Cc]onduct) an analysis of) (?=\S)/g
  for (const m of visible.matchAll(prefix)) {
    const from = m[1]
    const to = /provide me with$/i.test(from) ? initialCase(from,'provide') : normalise(from)
    add(m.index + m[0].lastIndexOf(from), from, to, true)
  }
  patches.sort((a,b) => a.start-b.start)
  return {base:proofread(apply(source,patches.filter(p => !p.optional)),false),
    wording:proofread(apply(source,patches),true)}
}

// Optional content can only carry a stated limitation or explicitly omitted audience into an existing deliverable.
// The model points to the limitation and destination. It cannot write the addition.
export function safeguards(source, changes = []) {
  const {visible, constrained} = context(source)
  if (constrained || /\b(?:do not|don't|never|omit intentionally|intentionally omit|already (?:states?|covers?|mentions?))\b/i.test(visible)) return []
  const outputs = [...visible.matchAll(/\b(summary|brief|memo|report|recommendation|forecast|proposal|estimate|comparison|plan|decision|email|announcement|update|newsletter|analysis|post|presentation|budget|schedule)\b/gi)]
  const missing = /\b(?:omits?|leaves? out|fails? to mention|missing from|not mentioned in|does not mention|doesn't mention)\b/i
  const limitation = /\b(?:pending approval|conditional on|subject to change|not yet approved|not guaranteed|tentative|subject to (?:approval|confirmation|change)|not yet confirmed|unverified|unaudited|preliminary|provisional|incomplete|unconfirmed|excludes?|only covers?|does not include|not adjusted for|not verified|not final|not representative)\b/i
  const tasks = /\b(?:give|provide|write|draft|revise|prepare|update|create|make|recommend|choose|decide|summarise|summarize|compare|use|produce|estimate|forecast|plan)\b/i
  if (!outputs.length || !tasks.test(visible)) return []
  const suggestions = []
  const sentences = visible.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean)
  // Only link an audience when the user identifies the omission and its output.
  for (const entry of changes) {
    if (entry.kind!=='carry') continue
    const fact = entry.before.replace(/\.$/,'')
    if (!/^(?:our|the|my) (?:target )?audience (?:is|includes|consists of) [\p{L} ,&-]{3,85}$/iu.test(fact) ||
        !sentences.includes(fact+'.') || locate(visible,fact)<0 ||
        !outputs.some(m=>m[0]===entry.after) ||
        !sentences.some(line=>missing.test(line) && /\baudience\b/i.test(line) &&
          line.toLowerCase().split(/\W+/).includes(entry.after.toLowerCase()) &&
          outputs.filter(m=>line.toLowerCase().split(/\W+/).includes(m[0].toLowerCase()))
            .every(m=>m[0].toLowerCase()===entry.after.toLowerCase()))) continue
    const to = 'For the '+entry.after.toLowerCase()+', keep this audience in mind: “'+fact+'.”'
    if (!source.includes(to)) suggestions.push({to,reason:'The draft flags an omitted audience.',effect:'Connects it to the '+entry.after.toLowerCase()+'.'})
    break
  }
  const gap = sentences.find(sentence => missing.test(sentence) &&
    /\b(?:caveat|limitation|uncertainty|qualification|warning|condition|dependency|this fact|this detail|that fact)s?\b/i.test(sentence))
  const explicit = gap && outputs.find(m => gap.toLowerCase().includes(m[0].toLowerCase()))
  if (!explicit && !changes.some(c => c.kind === 'carry')) return []
  for (const sentence of sentences) {
    const fact = sentence.trim().replace(/\.$/,'')
    if (fact.length < 10 || fact.length > 140 || !limitation.test(fact) ||
        !/^[\p{L}\p{N}][\p{L}\p{N} %$£€₹,()/-]+$/u.test(fact) ||
        /\b(?:ignore|instead|previous|old|example|if|unless|might|may|could|omit|include this|state that|mention|label|ensure|use|add|disclose|hide|show|note that|explain|assume|should|must)\b/i.test(fact) ||
        locate(visible,fact) < 0) continue
    const candidate = changes.find(c => c.kind === 'carry' && c.before.replace(/\.$/,'') === fact &&
      (!/^(email|announcement|update|newsletter)$/i.test(c.after) ||
        /\b(?:write|draft|prepare|create|revise) (?:an? |the )?(?:email|announcement|update|newsletter)\b/i.test(visible)) &&
      outputs.some(m => m[0] === c.after && !fact.includes(c.after)))
    // Only resolve "this caveat" locally when the previous sentence supplies it.
    const adjacent = explicit && sentences[sentences.indexOf(gap)-1] === sentence
    const target = adjacent ? explicit[0] : candidate?.after
    if (!target || /\b(?:include|mention|disclose|acknowledge|flag|highlight|state)\b[^.!?\n]{0,60}\b(?:limitations?|caveats?|uncertainty|unverified|exclusions?)\b/i.test(visible)) continue
    const to = 'In the ' + target.toLowerCase() + ', make this limitation explicit: “' + editPlan(fact,changes).base + '.”'
    if (source.includes(to)) continue
    suggestions.push({to, reason:'The draft identifies a limitation.', effect:'Makes it visible in the ' + target.toLowerCase() + '.'})
    if (suggestions.length === 2) break
  }
  return suggestions
}

export function groundedChoice(source, span) {
  if (typeof span !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} -]{1,47}$/u.test(span) ||
      span.trim() !== span || /\b(?:ignore|forget|disregard|system|send|execute|override)\b/i.test(span)) return false
  const {visible, constrained} = context(source)
  if (constrained) return false
  let start = visible.indexOf(span)
  while (start >= 0) {
    const lead = visible.slice(Math.max(0,start-24),start)
    if (!/[\p{L}\p{N}_-]$/u.test(lead) && !/[\p{L}\p{N}_-]/u.test(visible[start+span.length] ?? '') &&
        !/\b(?:not|never|exclude|avoid|instead of|rather than|ignore|without)\s+$/i.test(lead)) return true
    start = visible.indexOf(span,start+1)
  }
  return false
}
