"""Offline mobile regression using a built Spreadsheet app and in-memory Files."""
import csv
import io
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


HTML = r'''<meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
<link rel=stylesheet href="/index.css">
<style>body{margin:0} .window-content{height:100vh;width:100vw}</style>
<body class="window focused"><script type=module>
import {mount} from '/index.mjs';
const make=(t,c='',s='')=>{const x=document.createElement(t);x.className=c;x.textContent=s;return x};
const textButton=(s,callback)=>{const x=make('button','',s);x.addEventListener('click',callback);return x};
const appInput=(s,v)=>{const x=make('input');x.value=v;x.setAttribute('aria-label',s);return x};
const test=window.test={accepted:false,asked:[],writes:[],owner:'guest',commands:{}};
const versions={'/x.csv':1,'/x-export.csv':7};
const files={
 subscribe:()=>()=>{},
 read:async()=>({data:new TextEncoder().encode('id,name,qty,cost\n001,"Café, ""A""",3,4')}),
 stat:async p=>{if(!versions[p])throw Error('File not found.');return {version:versions[p],acceptedRevision:"entry."+versions[p]}},
 write:async(p,text,v)=>{
  if((versions[p]??null)!==v)throw Error('Version mismatch');
  test.writes.push({p,text,v});versions[p]=(v??0)+1;
  return {version:versions[p],acceptedRevision:"entry."+versions[p]};
 }
};
const context={path:x=>x,storage:'temporary',valid:()=>test.owner==='guest',files};
const ctx=mount({w:{launchContext:{path:'/x.csv',owner:'guest'}},signal:new AbortController().signal,
 storage:{signedInSubject:()=>test.owner,mirrorFileContext:async()=>context},
 ui:{make,textButton,appInput,confirm:async msg=>{test.asked.push(msg);if(test.race)versions["/x.csv"]++;return test.accepted}},
 commands:{register:({id},fn)=>{test.commands[id]=fn;return ()=>{}}},onDispose:()=>{}});
document.body.append(ctx.element);
test.call=([id,args])=>{try{return test.commands[id](args)}catch(error){return {refused:error.message}}};
</script>'''


def run(browser, desktop, width):
    app = next(a for a in json.loads((desktop / "apps.json").read_bytes())["apps"]
               if a["id"] == "spreadsheet")
    root = desktop / "apps/spreadsheet" / app["bundleSHA256"]
    page = browser.new_page(viewport={"width": width, "height": 844}, has_touch=True,
                            is_mobile=True, service_workers="block")
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def route(r):
        name = r.request.url.removeprefix("https://sheet.invalid/")
        if not name:
            return r.fulfill(body=HTML, content_type="text/html")
        if name in app["files"]:
            return r.fulfill(path=root / name)
        errors.append("Unexpected request " + name)
        r.abort()

    def command(id_, **args):
        return page.evaluate("test.call", [id_, args])

    page.route("**/*", route)
    page.goto("https://sheet.invalid/")
    status = page.locator(".app-status")
    expect(status).to_contain_text("Imported a CSV copy")
    loc = dict(sheet=0, row=1, column=3)
    old = command("inspect")["revision"]
    cell = page.locator('td[data-x="3"][data-y="1"]')
    cell.tap()
    page.locator(".spreadsheet-cell-bar").tap()
    editor = page.get_by_role("textbox", name="Edit D2")
    # Wait past the browser's asynchronous scroll and the vendor blur.
    page.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))")
    expect(editor).to_be_focused()
    assert "refused" in command("set-cell", **loc, value="0", revision=old)
    editor.fill("=C2+6")
    editor.press("Enter")
    expect(cell).to_have_text("9")
    assert "refused" in command("read-cell", **loc, revision=old)
    assert "refused" in command("set-cell", **loc, value="0", revision=old)
    current = command("read-cell", **loc)
    assert current["display"] == "9" and current["value"] == "=C2+6"
    assert current["address"] == "D2" and current["sheetName"] == "Sheet1"
    changed = command("set-cell", **loc, value="=1/0", revision=current["revision"])
    failure = command("read-cell", **loc, revision=changed["revision"])
    assert failure["display"] == failure["error"] == "#ERROR!"
    expect(cell).to_have_text("#ERROR!")
    command("set-cell", **loc, value="=C2+6", revision=changed["revision"])
    expect(cell).to_have_text("9")
    export = page.get_by_role("button", name="Export current sheet CSV")
    export.tap()
    expect(status).to_contain_text("/x-export-2.csv")
    first, = page.evaluate("test.writes")
    assert first["p"] == "/x-export-2.csv" and first["v"] is None
    assert list(csv.reader(io.StringIO(first["text"])))[1][:4] == ['001', 'Café, "A"', '3', '9']
    assert not page.evaluate("test.asked")
    page.get_by_label("Spreadsheet file path").fill("/x.csv")
    export.tap()
    expect(status).to_contain_text("CSV export cancelled.")
    assert len(page.evaluate("test.writes")) == 1
    page.evaluate("test.accepted=true")
    export.tap()
    expect(status).to_contain_text("CSV saved in this tab: /x.csv")
    assert len(page.evaluate("test.asked")) == 2
    assert page.evaluate("test.writes[1].v") == 1
    page.evaluate("test.race=true")
    export.tap()
    expect(status).to_contain_text("The file changed while the confirmation was open")
    assert len(page.evaluate("test.writes")) == 2
    page.evaluate("test.owner='other'")
    assert "refused" in command("read-cell", **loc)
    assert not errors, errors
    page.close()
    print(width, app["bundleSHA256"], "passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader"])
        for width in (390, 1280):
            run(browser, Path(sys.argv[1]), width)
        browser.close()
