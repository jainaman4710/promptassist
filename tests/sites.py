"""Serve local fixtures only. Exercise the real floating card with browser clicks."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import shutil

root = Path(__file__).resolve().parents[1] / 'extension'
cases = [
    ('ChatGPT','<textarea id="prompt-textarea"></textarea>'),
    ('Claude','<div class="ProseMirror" contenteditable="true"></div>'),
    ('Gemini','<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>'),
    ('General','<textarea></textarea>')]
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    page.set_default_timeout(3000)
    errors = []
    page.on('pageerror', lambda error: errors.append(error))
    def serve(route):
        path = route.request.url.removeprefix('http://localhost/')
        if path == 'test':
            route.fulfill(content_type='text/html',body=f'<form>{markup}<button>Send</button></form>')
        elif path in [p.name for p in root.glob('*.mjs')]:
            route.fulfill(path=root / path)
        else:
            errors.append(path)
            route.abort()
    page.route('**/*',serve)
    # Expose the shadow tree to test selectors only within these disposable fixtures.
    page.add_init_script("""const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function(){return attach.call(this,{mode:'open'})}
      window.granted = true
      window.sent = 0
      addEventListener('submit', event => { event.preventDefault(); sent++ })""")
    for label, markup in cases:
        page.goto('http://localhost/test')
        field = page.locator('textarea,[contenteditable=true]')
        original = 'Pleese give me a summary of the budget.'
        field.fill(original)
        page.evaluate("""async hostname => {
          const {mount} = await import('/floating.mjs')
          window.restore = await mount(async () => window.granted, hostname)
        }""", {'ChatGPT':'chatgpt.com','Claude':'claude.ai','Gemini':'gemini.google.com','General':'test.invalid'}[label])
        badge = page.locator('.badge')
        badge.click()
        expect(page.locator('header')).to_contain_text(label)
        expect(page.locator('input[type=checkbox]')).to_have_count(1)
        expect(page.locator('input[type=checkbox]')).to_be_checked()
        page.locator('input').uncheck()
        page.locator('.primary').click()
        if field.evaluate('el=>el.tagName') == 'TEXTAREA':
            expect(field).to_have_value(original.replace('Pleese','Please'))
        else:
            expect(field).to_have_text(original.replace('Pleese','Please'))
        expect(badge).to_have_text('✓')
        assert page.evaluate('sent') == 0
        field.fill(original)
        badge.click()
        field.fill('new draft')
        expect(page.locator('.card')).to_be_hidden()
        badge.click()
        page.evaluate("history.pushState({}, '', '/other')")
        expect(page.locator('.card')).to_be_hidden()
        if label == 'ChatGPT':
            card = page.locator('.card')
            close = page.get_by_role('button', name='Close review')
            field.fill('')
            badge.click()
            close.click()
            expect(card).to_be_hidden()
            field.fill('A long draft. ' * 250)
            badge.click()
            page.locator('.body').evaluate('el => el.scrollTop = el.scrollHeight')
            expect(close).to_be_in_viewport()
            close.click()
            expect(card).to_be_hidden()
            badge.click()
            page.keyboard.press('Escape')
            expect(card).to_be_hidden()
            badge.click()
            field.click()
            expect(card).to_be_hidden()
            expect(field).to_have_value('A long draft. ' * 250)
            print('PASS always-visible Close, empty and long drafts, Escape, outside click')
            page.evaluate("""() => {
              window.calls = 0
              window.granted = 'cloud'
              chrome.runtime = {connect:()=>{
                let reply
                return {disconnect(){},onDisconnect:{addListener(){}},onMessage:{addListener(fn){reply=fn}},
                  postMessage(){
                    window.calls++
                    window.finish = raw=>{
                      if(raw==='late') return reply({error:'cancelled'})
                      const result=JSON.parse(raw)
                      reply({checked:{changes:result.changes,clarification:result.question ? result : null}})
                    }
                    if (!window.hold) window.finish(JSON.stringify(window.reply || {
                      finding:'ambiguous',evidence:'revenue',changes:[],
                      choices:['before refunds','after refunds'],
                      question:'Which revenue definition applies?',reason:'The order changes.'}))
                  }}
              }}
            }""")
            badge.click()
            expect(page.get_by_text('Review settings changed.',exact=False)).to_be_visible()
            close.click()
            field.fill('Rank revenue before refunds or after refunds.')
            page.evaluate('window.hold = true')
            badge.click()
            page.wait_for_function('typeof window.finish === "function"')
            close.click()
            page.evaluate("finish('late')")
            expect(card).to_be_hidden()
            page.evaluate('window.hold = false')
            badge.click()
            expect(page.get_by_text('Which revenue definition applies?')).to_be_visible()
            close.click()
            field.fill('Pleese rank revenue after refunds.')
            badge.click()
            expect(page.locator('.primary')).to_be_enabled()
            expect(page.locator('.body > pre')).to_be_visible()
            expect(page.get_by_text('Which revenue definition applies?')).to_have_count(0)
            assert page.evaluate('calls') == 3
            close.click()
            page.evaluate("history.pushState({}, '', '/new-chat')")
            badge.click()
            expect(page.locator('.body > pre')).to_be_visible()
            close.click()
            print('PASS pending cancellation, one question across revisions, local edits and reset')
            draft = 'These suppliers has comparable lead times and the same return policy. The prices exclude shipping. Draft a recommendation in order to identify the best supplier for our next order.'
            field.fill(draft)
            page.evaluate("""window.reply = {finding:'clear',evidence:'',question:'',reason:'',choices:[],
              changes:[
                {kind:'agreement',before:'These suppliers has',after:'These suppliers have'},
                {kind:'wording',before:'in order to',after:'to'},
                {kind:'paragraph',before:'Draft a recommendation',after:''},
                {kind:'carry',before:'The prices exclude shipping',after:'recommendation'}
              ]}""")
            badge.click()
            offer = page.get_by_role('button', name='+ In the recommendation', exact=False)
            expect(offer).to_have_attribute('aria-pressed','false')
            edited = draft.replace(' has ',' have ').replace('. Draft', '.\n\nDraft')
            preview = page.locator('.body > pre')
            assert preview.text_content() == edited.replace('in order to','to')
            page.locator('input').uncheck()
            assert preview.text_content() == edited
            offer.click()
            approved = edited + '\nIn the recommendation, make this limitation explicit: “The prices exclude shipping.”'
            assert preview.text_content() == approved
            page.locator('.primary').click()
            expect(field).to_have_value(approved)
            assert page.evaluate('[calls,sent]') == [5,0]
            print('PASS single worker response, selective wording, structure, optional limitation and exact write')
        page.evaluate('window.granted=false')
        badge.click()
        expect(badge).to_have_count(0)
        page.evaluate('restore()')
        expect(badge).to_have_count(0)
        page.evaluate("async()=>{window.granted='local'; await restore(); await restore()}")
        expect(badge).to_have_count(1)
        expect(badge).to_have_text('✧')
        print('PASS',label,'routing, grouped apply, stale edits, navigation and revocation')
    for host, markup, expected in [
        ('chatgpt.com','<textarea id="prompt-textarea"></textarea><div contenteditable data-composer-markdown></div>', 'prompt-textarea'),
        ('claude.ai','<div class="ProseMirror" contenteditable></div><section data-testid="chat-input"><div contenteditable id="draft"></div></section>', 'draft'),
        ('gemini.google.com','<div class="ql-editor" contenteditable></div><rich-textarea><div contenteditable id="draft"></div></rich-textarea>', 'draft'),
        ('claude.ai','<div class="ProseMirror" contenteditable></div><div data-testid="chat-input" contenteditable aria-readonly="true"></div>', None),
        ('example.org','<textarea></textarea><textarea></textarea>', None),
        ('example.org','<textarea role="searchbox"></textarea><fieldset disabled><textarea></textarea></fieldset><div id="draft" contenteditable="plaintext-only"></div>', 'draft'),
    ]:
        page.goto('http://localhost/test')
        assert page.evaluate("""async host=>(await import('/sites.mjs')).site(host).find()?.id""",host) == expected
    print('PASS competing composers, inaccessible fields and general ambiguity')
    page.evaluate("""async()=> (await import('/floating.mjs')).mount(async()=>'local','example.org')""")
    field = page.locator('#draft')
    field.fill('Pleese explain this.')
    field.dispatch_event('compositionstart')
    badge.click()
    expect(page.locator('.primary')).to_have_count(0)
    page.keyboard.press('Escape')
    field.dispatch_event('compositionend')
    page.set_viewport_size({'width':320,'height':480})
    badge.click()
    expect(page.get_by_role('button',name='Close review')).to_be_focused()
    expect(page.locator('.primary')).to_be_in_viewport()
    page.locator('.primary').click()
    expect(field).to_have_text('Please explain this.')
    expect(page.locator('.saved')).to_be_visible()
    print('PASS composition, narrow viewport, keyboard focus and plaintext-only Apply')
    assert not errors, errors
    browser.close()
