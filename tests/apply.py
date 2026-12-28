"""Check the floating Apply action in Chromium. Optional argument is a bundled ProseMirror fixture."""
from pathlib import Path
import shutil, sys
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / 'extension'
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    page.set_default_timeout(3000)
    errors = []
    page.on('pageerror',lambda error: errors.append(error))
    def serve(route):
        path = route.request.url.removeprefix('http://localhost/')
        if path == 'test':
            route.fulfill(content_type='text/html',body='<form data-chatgpt-composer><button>Send</button></form>')
        elif path in [p.name for p in root.glob('*.mjs')]:
            route.fulfill(path=root/path)
        else:
            errors.append(path)
            route.abort()
    page.route('**/*',serve)
    page.add_init_script("""const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function(){return attach.call(this,{mode:'open'})}
      window.submits = 0
      window.inputs = 0
      addEventListener('submit', e => {e.preventDefault(); submits++})
      addEventListener('input', e => inputs++)""")
    badge = page.locator('.badge')
    apply = page.get_by_role('button',name='Apply',exact=True)
    field = page.locator('#prompt-textarea')
    def start(markup='',lines=None):
        page.goto('http://localhost/test')
        if lines:
            page.add_script_tag(path=sys.argv[1])
            page.evaluate('lines=>setupEditor(lines)',lines)
        else:
            page.locator('form').evaluate('(form,markup)=>form.insertAdjacentHTML("afterbegin",markup)',markup)
        page.evaluate("""async()=> (await import('/floating.mjs')).mount(async()=>'local','chatgpt.com')""")
        badge.click()
        expect(apply).to_be_enabled()
    if len(sys.argv)>1:
        for lines in [['Pleese explain this.'],['Pleese explain this.', 'Keep all examples.','','In detail.']]:
            start(lines=lines)
            expected = '\n'.join(lines).replace('Pleese','Please')
            preview = page.locator('.body > pre').text_content()
            apply.click()
            page.wait_for_timeout(450)
            actual = page.evaluate('readEditor()')
            expect(page.locator('.saved')).to_be_visible()
            assert actual == preview == expected, (actual,preview,expected)
            assert page.evaluate('submits') == 0
            print('PASS ProseMirror document state and preview',len(lines),'lines')
    start('<div id="prompt-textarea" contenteditable="true">Pleese make it detailed and short.</div>')
    page.get_by_role('button',name='Detailed',exact=True).click()
    apply.click()
    expect(page.locator('.saved')).to_be_visible()
    expect(field).to_have_text('Please make it detailed.')
    page.keyboard.press('Control+z')
    expect(field).to_have_text('Pleese make it detailed and short.')
    badge.click()
    page.get_by_role('button',name='Short',exact=True).click()
    expect(page.locator('.body > pre')).to_have_text('Please make it short.')
    print('PASS native Undo restores the depth choice')
    original = 'Pleese explain this.'
    improved = 'Please explain this.'
    start('<div id="prompt-textarea" contenteditable="true"><p><span>Pleese explain this.</span></p></div>')
    apply.click()
    expect(page.locator('.saved')).to_be_visible()
    expect(field).to_have_text(improved)
    assert page.evaluate('[inputs,submits]') == [1,0]
    print('PASS plain span wrapper and single input')

    textarea = '<textarea id="prompt-textarea">Pleese explain this.</textarea>'
    start(textarea)
    field.evaluate('''el=>{
      const native=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')
      let tracked=el.value
      Object.defineProperty(el,'value',{get:native.get,set(v){tracked=v;native.set.call(this,v)}})
      el.oninput=()=>{window.detected=tracked!==el.value}
    }''')
    apply.click()
    expect(page.locator('.saved')).to_be_visible()
    assert page.evaluate('[detected,inputs,submits]') == [True,1,0]
    expect(field).to_have_value(improved)
    page.keyboard.press('Control+z')
    expect(field).to_have_value(original)
    print('PASS Undo and controlled textarea receives one detectable change')

    start(textarea)
    field.evaluate('el=>{el.oninput=()=>setTimeout(()=>{el.value="Site restored text"},60)}')
    apply.click()
    expect(page.get_by_role('alert')).to_contain_text('Could not verify')
    expect(field).to_have_value('Site restored text')
    expect(page.locator('.body > pre')).to_have_text(improved)
    assert page.evaluate('[inputs,submits]') == [1,0]
    print('PASS delayed rollback preserves preview and never retries')

    start('<div id="prompt-textarea" contenteditable="true"><p>Pleese <strong>explain</strong> this.</p></div>')
    apply.click()
    expect(page.get_by_role('alert')).to_contain_text('formatting')
    expect(field.locator('strong')).to_have_text('explain')
    page.evaluate('Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.copied=text}})')
    page.get_by_role('button',name='Copy preview').click()
    assert page.evaluate('copied') == improved
    assert page.evaluate('[inputs,submits]') == [0,0]
    print('PASS protected formatting and explicit copy')

    rich = '<div id="prompt-textarea" class="ProseMirror" contenteditable="true"><p>Pleese explain this.</p></div>'
    start(rich)
    field.evaluate('el=>{el.onpaste=e=>e.preventDefault()}')
    apply.click()
    expect(page.get_by_role('alert')).to_contain_text('Could not verify')
    expect(field).to_have_text(original)
    assert page.evaluate('[inputs,submits]') == [0,0]
    start(rich)
    field.evaluate('el=>{el.onfocus=()=>{el.textContent="Changed during focus"}}')
    apply.click()
    expect(field).to_have_text('Changed during focus')
    expect(page.locator('.saved')).to_be_hidden()
    assert page.evaluate('[inputs,submits]') == [0,0]
    print('PASS refused paste and changed editor are never overwritten')
    if len(sys.argv)>2:
        page.goto('http://localhost/test')
        page.locator('form').evaluate("form=>form.insertAdjacentHTML('afterbegin','<rich-textarea><div></div></rich-textarea>')")
        page.add_script_tag(path=sys.argv[2])
        source = 'Pleese explain this.\n\nCompare A & B.'
        page.evaluate("""async text=>{
          window.editor=new Quill('rich-textarea div',{modules:{toolbar:false}})
          editor.setText(text)
          editor.history.clear()
          await (await import('/floating.mjs')).mount(async()=>'local','gemini.google.com')
        }""",source)
        badge.click()
        expect(apply).to_be_enabled()
        apply.click()
        expect(page.locator('.saved')).to_be_visible()
        assert page.evaluate('editor.getText()') == source.replace('Pleese','Please')+'\n'
        page.keyboard.press('Control+z')
        assert page.evaluate('editor.getText()') == source+'\n'
        assert page.evaluate('submits') == 0
        print('PASS Quill multiline document, ampersand and Undo')
    assert not errors,errors
    browser.close()
