// This adapter belongs to one document. Never resolve a different target at apply time.
export function composer(find, conversation, expired) {
  let revision = 0
  let writing = null
  function invalidate() {
    revision++
    expired()
  }
  let composing
  document.addEventListener('compositionstart', event => {
    if (event.target !== find()) return
    composing = event.target
    invalidate()
  }, true)
  document.addEventListener('compositionend', () => { composing = null }, true)
  document.addEventListener('input', event => {
    if (event.target !== writing && event.target === find()) invalidate()
  })
  document.addEventListener('visibilitychange', invalidate)
  window.addEventListener('pagehide', invalidate)
  window.addEventListener('popstate', invalidate)
  window.addEventListener('hashchange', invalidate)
  globalThis.chrome?.tabs?.onActivated?.addListener(invalidate)

  function read(field) {
    if (field instanceof HTMLTextAreaElement) return field.value
    // innerText adds visual paragraph spacing. Editor paragraphs represent one line each.
    const blocks = [...field.childNodes]
    if (blocks.length && blocks.every(block => block.matches?.('p,div')) && plain(field)) {
      return blocks.map(block => {
        let line = ''
        const walker = document.createTreeWalker(block,NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
        while (walker.nextNode()) {
          const node = walker.currentNode
          if (node.nodeType === Node.TEXT_NODE) line += node.data
          else if (node.tagName === 'BR') line += '\n'
        }
        return block.lastChild?.nodeName === 'BR' ? line.slice(0,-1) : line
      }).join('\n')
    }
    return field.innerText
  }

  function capture() {
    const field = find()
    const chat = conversation()
    if (!field || field === composing || !chat || document.hidden || !field.isConnected) return null
    return {field, chat, revision, url: location.href, source: read(field)}
  }

  function matches(snapshot) {
    return snapshot && !document.hidden && snapshot.revision === revision &&
      snapshot.url === location.href && snapshot.chat === conversation() &&
      snapshot.field.isConnected && snapshot.field === find() &&
      snapshot.source === read(snapshot.field)
  }

  // Keep the page's editing model in charge. Never flatten a chip, link or styled run.
  function plain(field) {
    return field.isContentEditable &&
      !field.querySelector(':not(p,div,br,span), [contenteditable], [hidden], [aria-hidden=true], [role], [style], span[class], span[data-type]')
  }

  async function replaceDraft(snapshot, text, signal) {
    const {field} = snapshot
    const current = () => !signal.aborted && matches(snapshot)
    if (!current()) return 'expired'
    const textarea = field instanceof HTMLTextAreaElement
    if (!textarea && !plain(field)) return 'formatted'
    field.focus({preventScroll:true})
    if (!current() || document.activeElement !== field) return 'expired'
    const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
    let selection
    if (!textarea) {
      selection = window.getSelection()
      selection.selectAllChildren(field)
      // ProseMirror updates its internal range on selectionchange, after focus.
      await wait(45)
      if (!current() || document.activeElement !== field || !plain(field)) return 'expired'
    }
    function selectedAll() {
      if (!selection.rangeCount || selection.isCollapsed ||
          !field.contains(selection.anchorNode) || !field.contains(selection.focusNode)) return false
      const range = selection.getRangeAt(0)
      return range.toString() === field.textContent
    }
    function edit(action) {
      // Only suppress the synchronous echo of this edit. Later typing invalidates the review.
      writing = field
      try { return action() } finally { writing = null }
    }
    if (textarea) {
      if (field.readOnly || field.disabled || (field.maxLength >= 0 && text.length > field.maxLength)) return 'manual'
      // A native edit participates in Undo and notifies controlled textareas once.
      field.select()
      if (!current() || document.activeElement !== field ||
          field.selectionStart !== 0 || field.selectionEnd !== snapshot.source.length) return 'expired'
      edit(() => document.execCommand('insertText',false,text))
    } else {
      if (!selectedAll()) return 'manual'
      let handled = false
      if (field.matches('.ProseMirror,.ql-editor')) {
        const data = new DataTransfer()
        data.setData('text/plain',text)
        // ProseMirror collapses consecutive newlines in its plain-text paste parser.
        // Build literal paragraphs with textContent so draft markup cannot become HTML.
        if (field.matches('.ProseMirror') && /\n\n|^\n|\n$/.test(text)) {
          const container = document.createElement('div')
          for (const line of text.split('\n')) {
            const paragraph = document.createElement('p')
            paragraph.textContent = line
            container.append(paragraph)
          }
          data.setData('text/html',container.innerHTML)
        }
        const paste = new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true})
        // A handled paste may render asynchronously. Never insert a second time.
        handled = edit(() => !field.dispatchEvent(paste)) || !current()
      }
      if (!handled) {
        if (!current() || !plain(field) || document.activeElement !== field || !selectedAll()) return 'expired'
        edit(() => document.execCommand('insertText',false,text))
      }
    }
    await wait(300)
    if (signal.aborted || document.hidden || location.href !== snapshot.url ||
        conversation() !== snapshot.chat || field !== find()) return 'expired'
    if (selection && document.activeElement === field && selectedAll()) selection.collapseToEnd()
    revision++
    return read(field) === text ? 'verified' : 'unverified'
  }

  return {capture, matches, replaceDraft, invalidate}
}
