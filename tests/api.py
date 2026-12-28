"""Options, worker and card using synthetic Chrome APIs and intercepted network."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import shutil, sys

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
            route.fulfill(content_type='text/html',body='<textarea></textarea><iframe src="/options.html"></iframe>')
        elif path in [p.name for p in root.iterdir() if p.is_file()]:
            route.fulfill(path=root/path)
        else:
            errors.append(path)
            route.abort()
    page.route('**/*',serve)
    page.add_init_script("""
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function(){return attach.call(this,{mode:'open'})}
      window.requests = []
      window.statusCode = 200
      window.keys = {}
      window.allow = true
      window.fetch = async (url,opts) => {
        parent.requests.push({url,opts})
        return {ok:parent.statusCode===200,status:parent.statusCode,json:async()=>opts.method==='GET' ?
          (url.includes('api.groq.com') ? {data:[{id:'qwen/qwen3.8-27b'}]} :
          {result:[{name:'@cf/openai/gpt-oss-20b'}]}) :
          {choices:[{finish_reason:'stop',message:{content:window.bad ? 'invalid' : JSON.parse(JSON.parse(opts.body).messages[1].content).candidate ?
            JSON.stringify({verdict:window.reject ? 'reject' : 'accept'}) : JSON.stringify(window.result || {
            finding:'clear',question:'',reason:'',evidence:'',choices:[],
            changes:[],issue:'scope',anchor:'fees',rewrite:'Compare the suppliers on fees. For delivery, use the latest figures.'
          })}}]}}
      }
      const sender={tab:{id:1},frameId:0,url:'https://example.org/'}
      Object.assign(chrome,{
        runtime:{
          onMessage:{addListener:fn=>window.handler=fn},
          sendMessage:m=>new Promise(resolve=>handler(m,sender,resolve)),
          onConnect:{addListener:fn=>window.accept=fn},
          connect:opts=>{
            let read,write,stop,notify
            window.dropPort=()=>{stop();notify()}
            accept({name:opts.name,sender,onMessage:{addListener:f=>read=f,removeListener(){}},
              postMessage:m=>write(m),onDisconnect:{addListener:f=>stop=f}})
            return {onMessage:{addListener:f=>write=f},onDisconnect:{addListener:f=>notify=f},disconnect:()=>stop(),
              postMessage:m=>read(m)}
          }},
        storage:{local:{setAccessLevel:async v=>parent.level=v.accessLevel,get:async()=>parent.keys,
          set:async v=>Object.assign(parent.keys,v),remove:async k=>delete parent.keys[k]}},
        scripting:{getRegisteredContentScripts:async()=>[{}]},
        permissions:{onRemoved:{addListener:fn=>window.revoke=fn},contains:async()=>true,request:async()=>parent.allow}
      })
      Object.defineProperty(window,'LanguageModel',{value:{availability:async()=>'available',
        create:async()=>({destroy(){},prompt:async()=>{
          if(window.limit) throw new DOMException('limit','QuotaExceededError')
          return 'invalid'
        }})}})
    """)
    page.goto('http://localhost/test')
    page.evaluate("""async()=>{await import('/open.js')
      await (await import('/floating.mjs')).mount(()=>chrome.runtime.sendMessage('enabled'),'example.org')}""")
    field = page.locator('textarea')
    draft = 'Compare the suppliers. Use the latest figures for delivery. Compare fees.'
    field.fill(draft)
    badge = page.locator('.badge')
    expect(badge).to_have_text('✧')
    expect(badge).to_have_attribute('aria-label','Review on device · General')
    local_size = badge.bounding_box()
    badge.click()
    alert = page.locator('.failure')
    expect(page.locator('.body [role=status]')).to_be_attached()
    assert page.evaluate('requests.length') == 0
    expect(field).to_have_value(draft)
    page.keyboard.press('Escape')
    print('PASS local rules only even when a browser model is available')
    options = page.frames[1]
    key = options.locator('#groq-key')
    key.fill('fake-key')
    save = options.locator('#save-btn')
    status = options.locator('#save-status')
    consent = options.locator('#consent')
    expect(consent).not_to_be_checked()
    expect(options.locator('#fallback')).not_to_be_checked()
    save.click()
    expect(status).to_contain_text('Confirm storage')
    assert page.evaluate('requests.length===0 && !keys.providers')
    consent.check()
    page.evaluate('allow=false')
    save.click()
    expect(status).to_contain_text('declined')
    assert page.evaluate('requests.length') == 0
    page.evaluate('allow=true; statusCode=403')
    save.click()
    expect(status).to_contain_text('denied')
    assert page.evaluate('keys') == {}
    page.evaluate('statusCode=200')
    save.click()
    expect(status).to_contain_text('Automatic order')
    assert page.evaluate("level==='TRUSTED_CONTEXTS' && requests.every(x=>x.opts.method==='GET' && !x.opts.body)")
    options.locator('body').evaluate('()=>location.reload()')
    expect(key).to_have_value('fake-key')
    expect(key).to_have_attribute('type','password')
    badge.click()
    expect(page.get_by_text('Review settings changed.',exact=False)).to_be_visible()
    assert page.evaluate('requests.length') == 2
    page.keyboard.press('Escape')
    print('PASS denied permission, bad key, key persistence and no POST on mode change')
    expect(badge).to_have_text('✦')
    expect(badge).to_have_attribute('aria-label','Send draft to Groq (Workers AI if enabled) · General')
    assert badge.bounding_box() == local_size
    page.evaluate('statusCode=429')
    badge.click()
    expect(alert).to_contain_text('quota')
    expect(alert).to_contain_text('No AI changes.')
    expect(alert).not_to_contain_text('Your draft is unchanged')
    page.evaluate('statusCode=200;window.bad=true')
    page.get_by_text('Retry cloud AI').click()
    expect(alert).to_contain_text('failed validation')
    page.evaluate('window.bad=false')
    page.get_by_text('Retry cloud AI').click()
    expect(page.locator('.body > pre')).to_have_text('Compare the suppliers on fees. For delivery, use the latest figures.')
    expect(page.locator('.body')).not_to_contain_text(draft)
    expect(field).to_have_value(draft)
    assert page.evaluate('requests.length') == 6
    assert page.evaluate("""requests.slice(2,5).every(({url,opts})=>url.startsWith('https://api.groq.com/') &&
      opts.headers.Authorization==='Bearer fake-key' && !url.includes('fake-key') && !opts.body.includes('fake-key') &&
      JSON.parse(opts.body).messages[1].content===JSON.stringify({draft:'Compare the suppliers. Use the latest figures for delivery. Compare fees.'}))""")
    rewrite = page.get_by_label('Use AI rewrite')
    expect(rewrite).to_be_checked()
    rewrite.uncheck()
    expect(page.locator('.primary')).to_be_hidden()
    expect(field).to_have_value(draft)
    rewrite.check()
    expect(page.locator('.primary')).to_be_visible()
    assert page.evaluate("JSON.parse(JSON.parse(requests.at(-1).opts.body).messages[1].content).candidate") == page.locator('.body > pre').text_content()
    approved = page.locator('.body > pre').text_content()
    page.get_by_role('button',name='Apply',exact=True).click()
    expect(page.locator('.saved')).to_be_visible()
    expect(field).to_have_value(approved)
    assert page.evaluate('requests.length') == 6
    field.fill(draft)
    page.evaluate('window.reject=true')
    badge.click()
    expect(page.locator('.body')).to_contain_text('meaning check rejected')
    expect(page.locator('.primary')).to_be_hidden()
    page.evaluate('window.reject=false')
    print('PASS automatic rewrite, reversal, independent rejection and preserved composer')
    def review(text,changes):
        page.keyboard.press('Escape')
        field.fill(text)
        page.evaluate('''changes => {
          window.result={finding:'clear',evidence:'',reason:'',question:'',choices:[]}
          if (changes!==null) result.changes=changes
        }''',changes)
        badge.click()
        expect(page.locator('.body [role=status]')).to_be_attached()
        expect(field).to_have_value(text)
    outcome = page.locator('.body [role=status]')
    original = 'Compare fees across the two plans.'
    review(original,[])
    expect(outcome).to_contain_text('Review complete. No changes suggested.')
    expect(page.locator('.primary')).to_be_hidden()
    review(original,None)
    expect(outcome).to_contain_text('Incomplete review')
    expect(page.get_by_text('Retry cloud AI')).to_be_visible()
    review('Give me a summary of fees.',[])
    expect(page.locator('.body > pre')).to_have_text('Summarise fees.')
    page.locator('input[type=checkbox]').uncheck()
    expect(outcome).to_contain_text('No edits selected.')
    expect(page.locator('.primary')).to_be_hidden()
    page.locator('input[type=checkbox]').check()
    expect(page.locator('.primary')).to_be_visible()
    review('Write a memo. The data is preliminary.',[dict(kind='carry',before='The data is preliminary',after='memo')])
    expect(outcome).to_contain_text('Choose an option')
    expect(page.locator('.primary')).to_be_hidden()
    page.get_by_role('button',name='+ In the memo',exact=False).click()
    expect(page.locator('.body > pre')).to_contain_text('make this limitation explicit')
    print('PASS reversible wording and optional-only results distinguish initial state from deselection')
    preview = page.locator('.body > pre').text_content()
    before_apply = page.evaluate('requests.length')
    page.get_by_role('button',name='Apply',exact=True).click()
    expect(page.locator('.saved')).to_be_visible()
    expect(field).to_have_value(preview)
    assert page.evaluate('requests.length') == before_apply
    expect(badge).to_have_text('✦')
    preference = 'i needs help with a coffe shop. Make it detailed and short.'
    review(preference,[])
    assert page.evaluate("JSON.parse(JSON.parse(requests.at(-1).opts.body).messages[1].content).draft") == 'I need help with a coffee shop. Make it detailed and short.'
    expect(page.locator('.body')).to_contain_text('Local edits only. AI suggested no further edits.')
    expect(page.locator('.body')).not_to_contain_text('Review before applying')
    page.get_by_role('button',name='Detailed',exact=True).click()
    expect(page.locator('.body > pre')).to_have_text('I need help with a coffee shop. Make it detailed.')
    page.get_by_role('button',name='Apply',exact=True).click()
    expect(page.locator('.saved')).to_be_visible()
    expect(field).to_have_value('I need help with a coffee shop. Make it detailed.')
    review(preference,[])
    page.get_by_role('button',name='Short',exact=True).click()
    expect(page.locator('.body > pre')).to_have_text('I need help with a coffee shop. Make it short.')
    page.get_by_role('button',name='Keep both',exact=True).click()
    expect(page.locator('.body > pre')).to_have_text('I need help with a coffee shop. Make it detailed and short.')
    print('PASS restored draft, repeated choice, keep both and no footer')
    # Simulate the two ways a long request can end, using real AbortSignals and timers.
    page.keyboard.press('Escape')
    field.fill(draft)
    page.evaluate("""() => {
      window.delayed=[]
      window.fetch=async (url,opts)=>{
        delayed.push(url)
        window.lastSignal=opts.signal
        const wait = ms=>new Promise((resolve,reject)=>{
          const timer=setTimeout(resolve,ms)
          opts.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(opts.signal.reason)},{once:true})
        })
        if (window.noHeaders) await wait(35000)
        const answer=JSON.stringify({finding:'clear',question:'',reason:'',evidence:'',choices:[],
          changes:[],issue:'scope',anchor:'fees',rewrite:'Compare the suppliers on fees. For delivery, use the latest figures.'})
        return {ok:true,status:200,json:async()=>{
          await wait(JSON.parse(JSON.parse(opts.body).messages[1].content).candidate ? 1000 : 11000)
          return {choices:[{finish_reason:'stop',message:{content:answer}}]}
        }}
      }
    }""")
    badge.click()
    page.wait_for_function('window.delayed.length===1')
    page.evaluate('revoke()')
    expect(alert).to_contain_text('Access or settings changed')
    assert page.evaluate('lastSignal.aborted && delayed.length===1')
    page.evaluate('delayed=[]')
    page.get_by_text('Retry cloud AI').click()
    page.wait_for_function('window.delayed.length===1')
    page.evaluate('dropPort()')
    expect(alert).to_contain_text('The review connection closed')
    assert page.evaluate('lastSignal.aborted && delayed.length===1')
    expect(field).to_have_value(draft)
    print('PASS interrupted port cancels the request without replay')
    page.get_by_text('Retry cloud AI').click()
    page.wait_for_function('window.delayed.length===2')
    page.keyboard.press('Escape')
    assert page.evaluate('lastSignal.aborted')
    if '--slow' in sys.argv:
        badge.click()
        page.wait_for_timeout(10000)
        expect(page.locator('.loading')).to_have_text('Reviewing your draft…')
        expect(page.locator('.body')).to_contain_text('meaning check uncertain',timeout=13000)
        expect(field).to_have_value(draft)
        print('PASS delayed response and malformed verdict keep local version',flush=True)
        page.keyboard.press('Escape')
        page.evaluate('window.noHeaders=true')
        badge.click()
        expect(alert).to_contain_text('20',timeout=23000)
        assert page.evaluate('lastSignal.aborted && delayed.length===5 && delayed.every(url=>url.endsWith("/chat/completions"))')
        print('PASS stalled headers stop at 20 seconds with no duplicate request')
    options.locator('#fallback').check()
    options.locator('#account').fill('a'*32)
    options.locator('#token').fill('backup-key')
    page.evaluate("""() => {
      window.fetch=async (url,opts)=>{
        requests.push({url,opts})
        if(url.includes('api.groq.com')) return {status:503,ok:false}
        return {status:200,ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',
          text:JSON.stringify({finding:'clear',changes:[],choices:[],question:'',evidence:'',reason:''})}]}]})}
      }
    }""")
    save.click()
    expect(status).to_contain_text('Automatic order')
    review('Compare the offers.',[])
    expect(outcome).to_contain_text('Review complete')
    assert page.evaluate("requests.slice(-2).map(x=>x.opts.headers.Authorization)") == ['Bearer fake-key','Bearer backup-key']
    print('PASS explicit backup consent and worker fallback with separate credentials')
    previous = page.evaluate('keys')
    page.evaluate('statusCode=403')
    key.fill('replacement')
    save.click()
    expect(status).to_contain_text('Settings unchanged')
    assert page.evaluate('keys') == previous
    assert page.evaluate("Object.keys(keys.providers).sort().join(',')==='account,available,cloudConsent,key,semanticReview,token'")
    assert page.evaluate("requests.every(x=>x.opts.credentials==='omit' && x.opts.redirect==='error' && x.opts.cache==='no-store' && x.opts.referrerPolicy==='no-referrer')")
    options.locator('#forget').click()
    assert page.evaluate('keys') == {}
    expect(consent).not_to_be_checked()
    assert not errors,errors
    print('PASS Groq quota, invalid output, improved preview only, separate Apply and key removal')
    browser.close()
