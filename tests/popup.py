"""Mock browser permission APIs to test opt-in and off for a single host."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import shutil
root = Path(__file__).resolve().parents[1] / 'extension'
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    page.set_default_timeout(2500)
    page.route('**/*',lambda route:route.fulfill(path=root/route.request.url.removeprefix('http://localhost/')))
    page.add_init_script("""Object.assign(window.chrome,{
      tabs:{query:async()=>[{id:42,url:'https://example.org/path'}]},
      scripting:{
        getRegisteredContentScripts:async()=>window.scripts,
        registerContentScripts:async value=>window.scripts=value,
        unregisterContentScripts:async()=>window.scripts=[],
        executeScript:async options=>window.target=options.target.tabId
      },
      permissions:{
        request:async options=>{window.origins=options.origins;return window.allow},
        contains:async()=>window.allow,
        remove:async()=>window.allow=false
      }
    }); window.scripts=[];window.allow=false;""")
    page.goto('http://localhost/popup.html')
    expect(page.locator('#practice')).to_have_count(0)
    expect(page.locator('#close')).to_be_visible()
    expect(page.locator('#setup')).to_have_count(0)
    toggle = page.locator('#toggle')
    expect(toggle).to_have_text('Enable on this site')
    assert page.evaluate('scripts') == []
    toggle.click()
    expect(page.locator('#note')).to_have_text('Site access declined.')
    assert page.evaluate('scripts') == []
    page.evaluate('window.allow = true')
    toggle.click()
    expect(toggle).to_have_text('Disable on this site')
    assert page.evaluate('origins') == ['https://example.org/*']
    assert page.evaluate('scripts[0].matches') == ['https://example.org/*']
    assert page.evaluate('target') == 42
    toggle.click()
    expect(toggle).to_have_text('Enable on this site')
    assert page.evaluate('scripts') == []
    print('PASS popup denial, exact-host permission, injection and removal')
    browser.close()
