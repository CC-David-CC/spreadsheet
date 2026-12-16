"""Exercise the built Spreadsheet against the actual browser temporary file provider.

Run with the app-builder output and platform/storage/active-system/storage/browser.
Only synthetic, in-memory files are used. Every network request is intercepted.
"""
import json
import sys
from hashlib import sha256
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

HTML = r'''<meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
<link rel=stylesheet href="/index.css">
<style>body{margin:0} .window-content{height:100vh;width:100vw}</style>
<body class="window focused"><script type=module>
import {mount} from '/index.mjs';
import {createTemporaryFiles} from '/storage/temporary-files.mjs';
import {filePath} from '/storage/mirror.mjs';
const make=(t,c='',s='')=>Object.assign(document.createElement(t),{className:c,textContent:s});
const textButton=(s,onclick)=>Object.assign(make('button','',s),{onclick});
const appInput=(s,v)=>{const x=make('input');x.value=v;x.setAttribute('aria-label',s);return x};
const file='Morning.codisheet',other='Original.codisheet',path='/'+file;
const owner='guest',session={public:{sub:owner,kind:'anonymous'}};
const saved=JSON.stringify({format:'codi-spreadsheet/1',sheets:[{name:'Schedule',data:[['9 am']]}]});
let view,controller,workspace;
const commands={},cell={sheet:0,row:0,column:0};
// Count even downloads the browser would suppress (for example on repeat).
const clickLink=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){
 if(this.hasAttribute('download'))test.downloads++;
 return clickLink.call(this);
};
function mountGrid(){
 controller=new AbortController();
 const c={valid:()=>true,owner,storage:'temporary',path:filePath,files:{...workspace.mirror,async write(p,data,expected,options){
  test.attempts++;
  if(test.race){test.race=false;await replace('same');}
  const r=await workspace.mirror.write(p,data,expected,options);
  test.commits++;
  return r;
 }}};
 view=mount({w:test.w,session:()=>session,signal:controller.signal,ui:{make,textButton,appInput,confirm:async()=>{test.asked++;return false}},
  storage:{signedInSubject:()=>owner,mirrorFileContext:async()=>c},commands:{register:({id},fn)=>{commands[id]=fn;return ()=>{}}},
  onDispose:()=>{}});
 document.body.append(view.element);
}
function close(){
 if(view){view.dispose();controller.abort();view.element.remove();view=null;}
}
window.replace=async mode=>{
 const {files}=workspace,old=await files.read(file);
 if(mode==='missing'){await files.remove(file,old.sha256);return;}
 if(mode==='edit-back'){
  const x=await files.write(file,'temporary',old.sha256);
  await files.write(file,old.data,x.sha256);return;
 }
 await files.rename(file,other,old.sha256);
 if(mode==='move-back')await files.rename(other,file,old.sha256);
 else await files.write(file,mode==='different'?saved.replace('9 am','8 am'):old.data);
};
window.start=async mode=>{
 close();
 workspace=createTemporaryFiles(()=>true);
 const pin=await workspace.files.write(file,saved);
 const launchContext={path,owner,storage:'temporary',version:1,sha256:pin.sha256,acceptedRevision:pin.acceptedRevision};
 if(mode==='bad-pin')launchContext.acceptedRevision=crypto.randomUUID()+'.1';
 if(mode==='bad-digest')launchContext.sha256='a'.repeat(64);
 if(mode==='legacy')delete launchContext.acceptedRevision;
 window.test={w:{launchContext},commits:0,attempts:0,asked:0,mode,pin,downloads:0};
 if(mode==='shortcut')await workspace.files.write(other,saved);
 mountGrid();
};
window.remount=()=>{close();mountGrid();};
window.edit=value=>commands['set-cell']({...cell,value,revision:commands.inspect({}).revision});
window.visibleValue=()=>commands['read-cell'](cell).value;
window.commandsValue=async()=>JSON.parse(new TextDecoder().decode((await workspace.files.read(file)).data)).sheets[0].data[2][1];
window.realValue=async (name=file)=>{
 try{return JSON.parse(new TextDecoder().decode((await workspace.files.read(name)).data)).sheets[0].data[0][0];}
 catch(error){if(error.status===404)return null;throw error;}
};
window.pinned=async()=>{const r=await workspace.files.version(test.w.spreadsheet.path.slice(1));
 return test.w.launchContext.storage==='temporary'&&test.w.launchContext.acceptedRevision===r.acceptedRevision&&
  test.w.spreadsheet.acceptedRevision===r.acceptedRevision&&test.w.launchContext.sha256===r.sha256;};
</script>'''


def run(browser, desktop, storage, width):
    app = next(a for a in json.loads((desktop / 'apps.json').read_bytes())['apps'] if a['id']=='spreadsheet')
    root = desktop/'apps/spreadsheet'/app['bundleSHA256']
    origin = 'https://sheet.invalid/'
    mobile = width < 720
    page = browser.new_page(viewport={'width':width,'height':844},is_mobile=mobile,has_touch=mobile,service_workers='block')
    page.set_default_timeout(6500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('download',lambda d:errors.append('Unexpected download '+d.suggested_filename))

    def serve(route):
        name=route.request.url.removeprefix(origin)
        if not name:
            return route.fulfill(body=HTML,content_type='text/html')
        if name in app['files']:
            assert sha256((root/name).read_bytes()).hexdigest()==app['files'][name]['sha256']
            return route.fulfill(path=root/name)
        if name in {'storage/'+k for k in ('temporary-files.mjs','mirror.mjs','verified-content.mjs',
                                             'opfs/core.mjs','opfs/shared.mjs','opfs/store.mjs')}:
            return route.fulfill(path=storage/name[8:],content_type='text/javascript')
        errors.append(name)
        route.abort()

    page.route('**/*',serve)
    page.goto(origin)
    page.wait_for_function("typeof window.start==='function'")
    save=page.get_by_role('button',name='Save',exact=True)
    name=page.get_by_label('Spreadsheet file path')
    status=page.locator('.app-status')
    evaluate=page.evaluate
    evaluate("start('shortcut')")
    expect(status).to_have_text('Ready.')
    cell=page.locator('td[data-x="1"][data-y="2"]')
    cell.click()
    page.keyboard.press('Control+s')
    page.wait_for_function('test.commits===1')
    assert evaluate('test.downloads===0'),errors
    bar=page.locator('.spreadsheet-cell-bar')
    bar.focus()
    page.keyboard.press('Meta+s')
    page.wait_for_function('test.commits===2')
    bar.click()
    editor=page.get_by_role('textbox',name='Edit B3')
    editor.fill('=1+2')
    editor.press('Control+s')
    page.wait_for_function('test.commits===3')
    expect(cell).to_have_text('3')
    assert evaluate("commandsValue()")== '=1+2'
    name.fill('/Original.codisheet')
    cell.click()
    page.keyboard.press('Control+s')
    expect(status).to_contain_text('cancelled')
    assert evaluate('test.commits===3&&test.asked===1&&test.attempts===3&&test.downloads===0'),errors
    assert not errors,errors
    print('PASS',width,'shortcut, edit, formula bar and cancellation')
    for mode in ('same','normal','legacy','move-back','edit-back','missing','different','race','remount',
                 'unbound','bad-pin','bad-digest'):
        evaluate('mode=>start(mode)',mode)
        if mode.startswith('bad'):
            expect(status).to_contain_text('Could not open')
            name.focus()
            page.keyboard.press('Control+s')
            assert evaluate('!test.attempts&&!test.downloads')
            page.get_by_role('button',name='Retry saved spreadsheet').click()
            expect(status).to_contain_text('selected spreadsheet changed')
            assert evaluate('realValue()')=='9 am'
            assert evaluate('!test.commits')
            continue
        expect(status).to_have_text('Ready.')
        assert evaluate('pinned()'),mode
        evaluate("edit('10 am')")
        assert evaluate("test.w.spreadsheet.dirty && visibleValue()==='10 am'")
        if mode in ('normal','legacy'):
            for index,value in enumerate(('10 am','11 am'),1):
                if index==2:
                    evaluate("edit('11 am')")
                save.click()
                page.wait_for_function('i=>test.commits===i&&!test.w.spreadsheet.dirty',arg=index)
                assert evaluate('realValue()')==value and evaluate('pinned()')
            continue
        if mode=='unbound':
            evaluate('delete test.w.spreadsheet.acceptedRevision')
        elif mode=='race':
            evaluate('test.race=true')
        else:
            evaluate("m=>replace(m)",'same' if mode=='remount' else mode)
        if mode=='remount':
            evaluate('remount()')
            page.wait_for_function("()=>visibleValue()==='10 am'")
        save.click()
        page.wait_for_function("()=>test.commits||document.querySelector('.app-status').textContent.includes('new filename')")
        assert evaluate('test.commits===0&&test.asked===0&&test.w.spreadsheet.dirty'),mode
        assert evaluate('visibleValue()')=='10 am'
        assert evaluate('realValue()')==({'missing':None,'different':'8 am'}.get(mode,'9 am'))
        if mode not in ('unbound','missing','move-back','edit-back'):
            assert evaluate("realValue('Original.codisheet')")=='9 am'
            name.fill('/Original.codisheet')
            save.click()
            page.wait_for_function('test.asked===1')
            assert evaluate("test.commits===0&&test.w.spreadsheet.dirty")
        name.fill('/Recovered.codisheet')
        save.click()
        page.wait_for_function('test.commits===1&&!test.w.spreadsheet.dirty')
        assert evaluate('pinned()') and evaluate("realValue('Recovered.codisheet')")=='10 am'
        assert evaluate('realValue()')==({'missing':None,'different':'8 am'}.get(mode,'9 am'))
        assert not errors,errors
        print('PASS',width,mode)
    assert not errors,errors
    page.close()
    print('PASS',width,app['bundleSHA256'],'normal, legacy, stale opens, retries and all replacements')


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for width in (1366,390):
            run(browser,Path(sys.argv[1]),Path(sys.argv[2]),width)
        browser.close()
