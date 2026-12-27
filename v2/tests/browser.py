"""Run with Python, Playwright and system Chromium. Uses a disposable profile."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
import shutil

root = Path(__file__).resolve().parents[1] / 'extension'
with TemporaryDirectory() as profile, sync_playwright() as runner:
    context = runner.chromium.launch_persistent_context(
        profile, executable_path=shutil.which('chromium'), headless=True)
    page = context.pages[0]
    errors, traffic = [], []
    page.on('pageerror', lambda error: errors.append(error))
    # Serve the exact files from memory. Reject any other network request.
    def serve(route):
        path = route.request.url.removeprefix('http://localhost/')
        if path in {file.name for file in root.iterdir()}:
            route.fulfill(path=root / path)
        else:
            traffic.append(route.request.url)
            route.abort()
    context.route('**/*', serve)
    page.goto('http://localhost/review.html')
    page.set_default_timeout(3000)
    find = page.locator
    click = page.click
    draft = find('#draft')
    preview = find('#preview')
    boxes = find('#options input')
    source = draft.input_value()
    click('#review')
    expect(preview).to_have_text(source)
    expect(boxes).to_have_count(0)
    find('#answer').select_option('0')
    expect(find('#apply')).to_be_disabled()
    boxes.check()
    assert preview.text_content() == source + '\nUse gross sales for the ranking.'
    find('#answer').select_option('1')
    expect(boxes).not_to_be_checked()
    expect(find('#apply')).to_be_disabled()
    boxes.check()
    find('#answer').select_option('')
    expect(boxes).to_have_count(0)
    click('#keep')
    expect(draft).to_have_value(source)
    print('PASS independent answer, approval, revision, skip and keep')
    find('#example').select_option(index=1)
    budget = draft.input_value()
    click('#review')
    expect(boxes).to_have_count(3)
    boxes.first.check()
    boxes.last.check()
    wanted = budget.replace('Pleese', 'Please') + '\nState that the pilot estimate excludes travel.'
    assert preview.text_content() == wanted
    draft.evaluate('el => el.readOnly = true')
    click('#apply')
    expect(find('#note')).to_contain_text('copy')
    expect(draft).to_have_value(budget)
    draft.evaluate('el => el.readOnly = false')
    page.evaluate("document.querySelector('#apply').click(); document.querySelector('#apply').click()")
    expect(draft).to_have_value(wanted)
    print('PASS exact scope, quotes, OLS, amounts, copy fallback and repeated apply')
    for index in [2,3]:
        find('#example').select_option(index=index)
        click('#review')
        expect(find('#heading')).to_have_text('No changes needed')
        expect(boxes).to_have_count(0)
        assert preview.text_content() == draft.input_value()
        click('#cancel')
    draft.fill('<img src=x onerror=alert(1)>')
    click('#review')
    expect(find('#heading')).to_have_text('Partial review')
    expect(find('img')).to_have_count(0)
    print('PASS sufficient, delegated and unknown drafts including literal markup')
    find('#example').select_option(index=1)
    def prepare():
        click('#reset')
        click('#review')
        boxes.first.check()
        page.evaluate("() => { window.oldApply = document.querySelector('#apply').onclick }")
    prepare()
    draft.fill('newer')
    page.evaluate('oldApply()')
    expect(draft).to_have_value('newer')
    prepare()
    draft.evaluate("el => el.value = 'silent edit'")
    click("#apply")
    expect(draft).to_have_value('silent edit')
    prepare()
    find('#example').select_option(index=2)
    find('#example').select_option(index=1)
    page.evaluate('oldApply()')
    expect(draft).to_have_value(budget)
    prepare()
    draft.evaluate('el => el.replaceWith(el.cloneNode(true))')
    click('#apply')
    expect(find('#result')).to_be_hidden()
    page.reload()
    find('#example').select_option(index=1)
    prepare()
    other = context.new_page()
    other.goto(page.url)
    other.locator('#example').select_option(index=1)
    other.bring_to_front()
    # Headless pages stay visible together. Simulate the tab visibility signal.
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.bring_to_front()
    page.evaluate('oldApply()')
    expect(draft).to_have_value(budget, timeout=500)
    expect(other.locator('#draft')).to_have_value(budget)
    print('PASS simulated visibility event, edited, replaced, switched chat and identical second tab')
    # More editor checks
    find('#mode').select_option(index=1)
    chat = find('#chat')
    rich = find('#composer')
    prepare()
    click('#apply')
    assert rich.inner_text() == budget.replace('Pleese', 'Please')
    click('#undo')
    assert rich.inner_text() == budget
    prepare()
    click('#apply')
    rich.fill('my new draft')
    expect(find('#undo')).to_be_hidden()
    prepare()
    rich.evaluate("""el => {
        const bold = document.createElement('strong')
        bold.textContent = el.textContent
        el.replaceChildren(bold)
    }""")
    click('#apply')
    expect(find('#note')).to_contain_text('copy')
    expect(find('#composer strong')).to_have_count(1)
    prepare()
    page.evaluate("history.pushState({}, '', '/another-chat')")
    click('#apply')
    expect(find('#result')).to_be_hidden()
    assert rich.inner_text() == budget
    print('PASS composer insertion, undo, manual edits, rich markup and route change')

    find('#slow').check()
    click('#review')
    rich.fill('edited during review')
    page.wait_for_timeout(2100)
    expect(find('#result')).to_be_hidden()
    assert rich.inner_text() == 'edited during review'
    click('#reset')
    click('#review')
    chat.select_option(index=1)
    assert rich.inner_text() == budget
    find('#slow').uncheck()
    click('#review')
    boxes.last.check()
    page.wait_for_timeout(2100)
    expect(boxes.last).to_be_checked()
    assert preview.text_content() == budget + '\nState that the pilot estimate excludes travel.'
    assert rich.inner_text() == budget
    print('PASS delayed result after edit or identical chat switch, newer selections preserved')
    fresh = 'Plesae summarise the proposal. Write at least 300 and at most 100 words.'
    rich.fill(fresh)
    click('#review')
    expect(find('#heading')).to_have_text('Partial review')
    expect(find('.warning')).to_contain_text('300 words')
    expect(boxes).to_have_count(1)
    expect(find('#apply')).to_be_disabled()
    boxes.check()
    assert preview.text_content() == fresh.replace('Plesae','Please')
    click('#apply')
    assert rich.inner_text() == fresh.replace('Plesae','Please')
    click('#undo')
    assert rich.inner_text() == fresh
    print('PASS new draft, warning, selective correction and undo')
    for width in (360,1280):
        page.set_viewport_size({'width':width,'height':850})
        click('#review')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not traffic and not errors, (traffic,errors)
    print('PASS layout widths, no page errors or external requests')
    if "--screenshot" in __import__("sys").argv:
        click("#review")
        boxes.check()
        page.screenshot(path="review.png", full_page=True)
    context.close()
