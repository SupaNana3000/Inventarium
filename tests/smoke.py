"""Depuis la racine du dépôt, lancer python tests/smoke.py avec Playwright et Chromium."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

html = Path('index.html').read_text().replace("addEventListener('online',()=>Cloud.sb?Cloud.flushAll():Cloud.init());",'').replace('setTimeout(maybeGrimPop,1100)', '').replace('Cloud.init().then(checkInvite).catch(()=>checkInvite());',
    'window.testApp={Store,Cloud,deleteSpec,loadAll,renderHome,show,get specs(){return specs}};')
def serve(route):
    url = route.request.url
    if url == 'http://localhost/':
        route.fulfill(body=html,content_type='text/html')
    elif url == 'http://localhost/collection.js':
        route.fulfill(path='collection.js',content_type='text/javascript')
    else:
        route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    page = browser.new_page(viewport={'width':390,'height':844})
    page.set_default_timeout(3000)
    errors = []
    page.on('pageerror',lambda e: (print(e), errors.append(str(e))))
    page.route('**/*',serve)
    page.goto('http://localhost/')
    page.wait_for_function('!!window.testApp')
    page.evaluate("""async()=>{
      const {Store,loadAll,renderHome}=testApp;
      await Store.put({id:'e',name:'Animaux',cat:'Test',kind:'espece'});
      for(let i=0;i<100;i++)await Store.put({id:'s'+i,kind:'specimen',name:'Chat '+i,
        esp:'e',created:i+1,photos:[{id:'p'+i,date:'2026-01-01'}]});
      await loadAll();
      window.reads=0;
      const get=Store.getPhoto;
      Store.getPhoto=id=>{reads++;return get(id)};
      renderHome();
    }""")
    page.wait_for_function('window.reads>0')
    assert page.evaluate('reads') < 100
    page.fill('#q','Chat 99')
    page.wait_for_function("document.querySelectorAll('#home-body [data-s]').length===1")
    assert page.inner_text('#home-body .num').endswith('100')
    page.click('#home-body [data-s]')
    page.wait_for_selector('#v-fiche')
    page.evaluate("testApp.show({v:'espece',id:'e'})")
    page.wait_for_selector('#v-espece')
    page.context.set_offline(True)
    page.evaluate("""async()=>{
      testApp.Cloud.user={id:'owner'};
      await testApp.deleteSpec(testApp.specs.find(s=>s.id==='s99'));
    }""")
    page.context.set_offline(False)
    page.reload()
    page.wait_for_function('!!window.testApp')
    assert page.evaluate("""async()=>{
      const {Cloud,specs}=testApp;
      if(specs.length!==99 || (await Cloud.deletions('other')).length)return false;
      let fail=true, rows, paths;
      Cloud.user={id:'owner'};
      Cloud.sb={from:()=>({upsert:r=>{rows=r;return {}}}),
       storage:{from:()=>({remove:p=>{paths=p;return {error:fail}}})}};
      await Cloud.flush();
      if((await Cloud.deletions('owner')).length!==1)return false;
      fail=false;await Cloud.flush();
      return !(await Cloud.deletions('owner')).length && rows.every(r=>r.deleted)
       && rows.map(r=>r.id).join()==='s99,geo:s99' && paths[0]==='owner/p99.jpg';
    }""")
    assert not errors,errors
    browser.close()
    print('OK galerie, recherche, navigation, suppression et reprise')
