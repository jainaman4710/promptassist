"""Synthetic host and isolated browser world. Mock only the Chrome message transport."""
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
origin = 'http://localhost:8765'
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=shutil.which('chromium'))
    context = browser.new_context()
    paths = ['tests/host/chat.html', 'tests/host/content.mjs', 'extension/editor.mjs', 'extension/local.mjs']
    files = {origin + '/' + path: root / path for path in paths}
    unexpected = []

    def serve(route):
        if route.request.url in files:
            route.fulfill(path=files[route.request.url])
        else:
            unexpected.append(route.request.url)
            route.abort()
    context.route('**/*', serve)

    def setup():
        page = context.new_page()
        page.goto(origin + '/tests/host/chat.html')
        client = context.new_cdp_session(page)
        frame = client.send('Page.getFrameTree')['frameTree']['frame']['id']
        world = client.send('Page.createIsolatedWorld', {'frameId':frame, 'worldName':'practice'})['executionContextId']

        def run(code):
            result = client.send('Runtime.evaluate', {'contextId':world, 'expression':code,
                'awaitPromise':True, 'returnByValue':True})
            assert 'exceptionDetails' not in result, result.get('exceptionDetails')
            return result['result'].get('value')

        run("""(async () => {
          const {connect} = await import('/tests/host/content.mjs')
          const runtime = {id:'local', getURL: path => 'chrome-extension://local/' + path,
            onMessage:{addListener: fn => globalThis.listener = fn}}
          connect(runtime)
          globalThis.send = (message, id='local') => {
            let answer
            let finish
            const pending = new Promise(resolve => { finish = resolve })
            const wait = listener(message, {id, url:runtime.getURL('review.html')}, data => {
              answer = data
              finish(data)
            })
            return wait === true ? pending : answer
          }
        })()""")
        assert page.evaluate('typeof window.send') == 'undefined'
        assert run("send({action:'review'}, 'other')") is None
        return page, run

    page, run = setup()
    other, elsewhere = setup()
    field = page.locator('[data-editor]')
    source = field.inner_text()
    review = "send({action:'review'})"
    result = run('globalThis.item = ' + review)
    assert result['source'] == source and len(result['notices']) == 1
    assert result['proposal'] == source.replace('Pleese','Please')
    apply = "Promise.resolve(send({action:'apply',id:item.id,approved:true,text:'untrusted replacement'})).then(reply => reply.status)"
    assert elsewhere("send({action:'apply',approved:true,id:'" + result['id'] + "'}).status") == 'expired'
    assert run(apply) == 'verified' and run(apply) == 'expired'
    assert field.inner_text() == result['proposal']
    assert page.evaluate('[edits, submits]') == [1,0]
    assert other.locator('[data-editor]').inner_text() == source
    print('PASS isolated tabs, trusted sender, source-bound proposal and single input')
    field.fill(source)
    for change in [
        "main.dataset.chat='b'; main.dataset.chat='a'",
        "field.replaceWith(field.cloneNode(true))",
        "history.pushState({}, '', '/chat/b'); history.pushState({}, '', '/chat/a')",
        "field.dispatchEvent(new InputEvent('input',{bubbles:true}))"
    ]:
        run('item = ' + review)
        page.evaluate("""() => {
          const main = document.querySelector('main'), field = document.querySelector('[data-editor]')
          """ + change + "}")
        assert run(apply) == 'expired', change
        assert field.inner_text() == source
    run('item = ' + review)
    assert run("send({action:'apply',id:item.id}).status") == 'unchanged'
    assert field.inner_text() == source
    run('item = ' + review)
    field.evaluate("el => el.oninput = () => { el.textContent = 'host correction' }")
    assert run(apply) == 'unverified'
    assert field.inner_text() == 'host correction'
    field.evaluate("el => { el.oninput = null }")
    field.fill(source)
    field.evaluate("el => { el.oninput = () => setTimeout(() => { el.textContent = 'delayed correction' }, 30) }")
    run('item = ' + review)
    assert run(apply) == 'unverified'
    assert field.inner_text() == 'delayed correction'
    assert run(apply) == 'expired'
    print('PASS delayed host rollback preserved without retry')
    page.evaluate("document.querySelector('main').dataset.chat = ''")
    assert run(review)['status'] == 'unavailable'
    assert page.evaluate('submits') == 0
    page.click('button')
    assert page.evaluate('submits') == 1
    assert not unexpected, unexpected
    print('PASS switched chats, navigation, rejected writes, no automatic submit and independent Send')
    browser.close()
