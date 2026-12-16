"""Offline OOXML fixtures and independent XML checks against the packaged editor."""
import base64
import io
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from playwright.sync_api import expect, sync_playwright

MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def fixture(unsupported=False, simple=False):
    file = io.BytesIO()
    with ZipFile(file, 'w') as z:
        def relations(*items):
            parts = ''.join(f'<Relationship Id="rId{i}" Type="{R}/{kind}" Target="{path}"/>' for i, (kind, path) in enumerate(items, 1))
            return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+parts+'</Relationships>'
        z.writestr('_rels/.rels', relations(('officeDocument', 'xl/workbook.xml')))
        z.writestr('xl/_rels/workbook.xml.rels', relations(('worksheet','worksheets/sheet1.xml'),
                  ('worksheet','worksheets/sheet2.xml'),('styles','styles.xml')))
        z.writestr('[Content_Types].xml', '''<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
          <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
          <Default Extension="xml" ContentType="application/xml"/>
          <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
          <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
          <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
          <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
        </Types>''')
        z.writestr('xl/workbook.xml', f'''<workbook xmlns="{MAIN}" xmlns:r="{R}"><sheets>
          <sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Rates" sheetId="2" r:id="rId2"/>
        </sheets></workbook>''')
        z.writestr('xl/styles.xml',f'''<styleSheet xmlns="{MAIN}"><numFmts count="2">
          <numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="$#,##0.00"/>
          </numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/>
          <xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/></cellXfs></styleSheet>''')
        formulas = '' if simple else '''<c r="E2" s="2"><f>C2*D2</f><v>999</v></c>
          <c r="H2" s="2"><f>E2*Rates!B2</f><v>999</v></c>
          <c r="I2"><f>SUM(E2:H2)</f><v>999</v></c>'''
        if unsupported:
            formulas += '<c r="J2"><f>UNSUPPORTED(3)</f><v>77</v></c>'
        z.writestr('xl/worksheets/sheet1.xml',f'''<worksheet xmlns="{MAIN}"><sheetData>
          <row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c></row>
          <row r="2"><c r="A2" s="1"><v>46372</v></c><c r="B2" t="inlineStr"><is><t>001</t></is></c>
          <c r="C2" s="2"><v>12.5</v></c><c r="D2"><v>2</v></c>{formulas}</row>
          </sheetData></worksheet>''')
        z.writestr('xl/worksheets/sheet2.xml',f'''<worksheet xmlns="{MAIN}"><sheetData>
          <row r="2"><c r="B2" s="3"><v>0.1</v></c></row></sheetData></worksheet>''')
    return file.getvalue()


HTML = """<meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
<link rel=stylesheet href="/index.css"><style>body{margin:0}.window-content{height:100vh;width:100vw}</style>
<body class="window focused"><script type=module>
import {mount} from '/index.mjs'
import {createTemporaryFiles} from '/storage/temporary-files.mjs'
import {filePath} from '/storage/mirror.mjs'
const make=(t,c='',s='')=>Object.assign(document.createElement(t),{className:c,textContent:s})
const textButton=(s,onclick)=>Object.assign(make('button','',s),{onclick})
const appInput=(s,v)=>{const x=make('input');x.value=v;x.setAttribute('aria-label',s);return x}
const owner='guest',session={public:{sub:owner,kind:'anonymous'}},commands={}
const {files,mirror}=createTemporaryFiles(()=>true)
let view,controller
window.test={files,history:[],accepted:false,
 set:([sheet,column,value])=>{
  try{return commands['set-cell']({sheet,column,row:1,value,revision:commands.inspect({}).revision})}
  catch(error){return {refused:error.message}}
 },
 read:(sheet,column,row=1)=>commands['read-cell']({sheet,column,row}),
 bytes:async name=>btoa(String.fromCharCode(...(await files.read(name)).data)),
 open:async(name,fixture)=>{
  if(view){view.dispose();controller.abort();view.element.remove()}
  controller=new AbortController()
  if(fixture)await files.write(name,Uint8Array.from(atob(fixture),s=>s.charCodeAt(0)))
  const pin=await files.version(name),w={launchContext:{path:'/'+name,owner,storage:'temporary',version:1,sha256:pin.sha256,acceptedRevision:pin.acceptedRevision}}
  view=mount({w,session:()=>session,signal:controller.signal,
   ui:{make,textButton,appInput,confirm:async msg=>{test.history.push(msg);if(test.race){test.race=false;const old=await files.read(name);await files.remove(name,old.sha256);await files.write(name,old.data)}return test.accepted}},
   storage:{signedInSubject:()=>owner,mirrorFileContext:async()=>({valid:()=>true,owner,storage:'temporary',path:filePath,files:mirror})},
   commands:{register:({id},fn)=>{commands[id]=fn;return ()=>{}}},onDispose:()=>{}})
  document.body.append(view.element)
 }}
</script>"""


def open_page(browser, desktop, storage, width):
    app=next(a for a in json.loads((desktop/'apps.json').read_text())['apps'] if a['id']=='spreadsheet')
    root=desktop/'apps/spreadsheet'/app['bundleSHA256']
    page=browser.new_page(viewport={'width':width,'height':844},has_touch=width<720,is_mobile=width<720,service_workers='block')
    page.set_default_timeout(5500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        name=r.request.url.removeprefix('https://sheet.invalid/')
        if not name:return r.fulfill(body=HTML,content_type='text/html')
        if name in app['files']:return r.fulfill(path=root/name)
        if name.startswith('storage/') and '..' not in name and name.endswith('.mjs'):
            return r.fulfill(path=storage/name[8:],content_type='text/javascript')
        errors.append(name)
        r.abort()
    page.route('**/*',route)
    page.goto('https://sheet.invalid/')
    return page,errors


def inspect_xml(raw):
    with ZipFile(io.BytesIO(raw)) as z:
        def xml(member):
            return ET.fromstring(z.read(member).decode().replace('xmlns="'+MAIN+'"',''))
        style=xml('xl/styles.xml')
        codes={'9':'0%', '10':'0.00%'}
        codes.update({n.get('numFmtId'):n.get('formatCode') for n in style.findall('numFmts/numFmt')})
        styles=[codes.get(item.get('numFmtId')) for item in style.findall('cellXfs/xf')]
        sheets=[]
        for index in (1,2):
            sheet=xml(f'xl/worksheets/sheet{index}.xml')
            cells={}
            for cell in sheet.findall('.//c'):
                cells[cell.get('r')]=(cell.get('t','n'),cell.findtext('v'),cell.findtext('f'),styles[int(cell.get('s',0))])
            sheets.append(cells)
        return sheets


def exercise(browser, desktop, storage, width, source=None):
    page,errors=open_page(browser,desktop,storage,width)
    evaluate=page.evaluate
    supplied=source is not None
    original=source or fixture()
    name=page.get_by_label('Spreadsheet file path')
    status=page.locator('.app-status')
    def start(file,content=None):
        evaluate('([name,bytes])=>test.open(name,bytes)',[file,base64.b64encode(content).decode() if content else None])
        expect(status).to_contain_text('Ready.' if file.endswith('.codisheet') else 'Imported a copy')
    def value(c,r=1,s=0):
        return evaluate('([s,c,r])=>test.read(s,c,r).display',[s,c,r])
    def data(file):
        return base64.b64decode(evaluate('test.bytes',file))
    def button(label):
        return page.get_by_role('button',name=label,exact=True)
    def activate(element):
        element.tap() if width<720 else element.click()
    def edit_units():
        activate(page.locator('td[data-x="3"][data-y="1"]').first)
        activate(page.locator('.spreadsheet-cell-bar'))
        editor=page.get_by_role('textbox',name='Edit D2')
        expect(editor).to_be_focused()
        editor.fill('4')
        editor.press('Enter')
    def expected():
        assert value(int(supplied))=='2026-12-16'
        assert value(2)=='$12.50' and value(3)=='4'
        assert value(4)=='$50.00' and value(7)=='$5.00'
        assert value(1,s=1) in ('10%','10.00%')
        if not supplied:assert value(8)=='55' and value(1)=='001'

    start('Sales.xlsx',original)
    assert value(4)=='$25.00' and value(7)=='$2.50'
    expect(page.locator('td[data-x="7"][data-y="1"]').first).to_have_text('$2.50')
    evaluate("""()=>{
      const [sales,rates]=document.querySelector('.spreadsheet-grid').spreadsheet.worksheets
      rates.insertRow(1,0,true)
      sales.insertColumn(1,0,true)
    }""")
    expect(status).to_contain_text('Cannot insert')
    assert value(4)=='$25.00' and value(7)=='$2.50'
    for col,label,raw in [(2,'C2','12.5'),(7,'H2','=E2*Rates!B2')]:
        activate(page.locator(f'td[data-x="{col}"][data-y="1"]').first)
        activate(page.locator('.spreadsheet-cell-bar'))
        editor=page.get_by_role('textbox',name='Edit '+label)
        expect(editor).to_have_value(raw)
        editor.press('Escape')
    edit_units()
    expect(page.locator('td[data-x="7"][data-y="1"]').first).to_have_text('$5.00')
    expected()
    export=button('Export XLSX')
    activate(export)
    expect(status).to_contain_text('export cancelled')
    assert 'Sales-export.xlsx' in evaluate('test.history.at(-1)')
    assert data('Sales.xlsx')==original
    evaluate('test.accepted=true')
    activate(export)
    expect(status).to_contain_text('XLSX saved in this tab: /Sales-export.xlsx')
    assert data('Sales.xlsx')==original
    xlsx=data('Sales-export.xlsx')
    cells,rates=inspect_xml(xlsx)
    assert cells['B2' if supplied else 'A2']==('n','46372',None,'yyyy-mm-dd')
    assert cells['C2'][:3]==('n','12.5',None) and '$' in cells['C2'][3]
    assert cells['D2'][:3]==('n','4',None)
    assert cells['E2'][:3]==('n','50','C2*D2') and '$' in cells['E2'][3]
    assert cells['H2'][:3]==('n','5','E2*Rates!B2') and '$' in cells['H2'][3]
    assert rates['B2'][:3]==('n','0.1',None) and rates['B2'][3].endswith('%')
    if supplied:
        assert cells['G2'][:2]==('n','0') and 'F2' not in cells
        assert cells['A2'][1]==value(0)
    else:
        assert cells['I2'][:3]==('n','55','SUM(E2:H2)')
        assert cells['B2'][1]=='001' and cells['B2'][0] in ('s','str')
    activate(export)
    expect(status).to_contain_text('Sales-export-2.xlsx')
    activate(button('Save'))
    expect(status).to_contain_text('Saved in this tab')
    start('Sales.codisheet')
    expected()
    start('Sales-export.xlsx')
    expected()
    print('PASS',width,'formatted cells, touch edit, XML types and caches, native and XLSX reopen')
    name.fill('/Sales.xlsx')
    evaluate('test.accepted=false')
    activate(export)
    expect(status).to_contain_text('export cancelled')
    assert 'Replace' in evaluate('test.history.at(-1)')
    assert data('Sales.xlsx')==original
    evaluate('test.accepted=true')
    name.fill('/Sales-export.xlsx')
    evaluate('test.race=true')
    activate(export)
    expect(status).to_contain_text('file changed while the confirmation')
    name.fill('/Sales.xlsx')
    activate(export)
    expect(status).to_contain_text('XLSX saved in this tab: /Sales.xlsx')
    assert inspect_xml(data('Sales.xlsx'))[0]['D2'][1]=='4'
    print('PASS',width,'explicit replacement cancellation, identity race and approval')
    start('Unsupported.xlsx',fixture(unsupported=True))
    assert value(9)=='#ERROR!'
    expect(page.get_by_text('Unsupported or invalid formula at Sales!J2',exact=False)).to_be_visible()
    count=evaluate('test.history.length')
    activate(export)
    expect(status).to_contain_text('Unsupported or invalid formula at Sales!J2')
    assert evaluate('test.history.length')==count
    assert evaluate("test.files.version('Unsupported-export.xlsx').then(()=>false,e=>e.status===404)")
    print('PASS',width,'unsupported formula blocks output')
    start('Move.xlsx',fixture(simple=True))
    evaluate("""()=>{
      const s=document.querySelector('.spreadsheet-grid').spreadsheet.worksheets[0]
      s.insertRow(1,0,true)
      s.insertColumn(1,0,true)
    }""")
    assert value(1,2)=='2026-12-16' and value(3,2)=='$12.50'
    evaluate("""()=>{
      const s=document.querySelector('.spreadsheet-grid').spreadsheet.worksheets[0]
      s.moveRow(2,3)
      s.moveColumn(3,6)
    }""")
    assert value(1,3)=='2026-12-16' and value(6,3)=='$12.50'
    activate(export)
    expect(status).to_contain_text('Move-export.xlsx')
    moved,_=inspect_xml(data('Move-export.xlsx'))
    assert moved['B4'][3]=='yyyy-mm-dd' and '$' in moved['G4'][3]
    print('PASS',width,'metadata follows row and column insertions and moves')
    start('Typed.xlsx',original)
    first_sheet=evaluate('test.read(0,0).sheetName')
    date_col=int(supplied)
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    def select(c,s=0):
        activate(page.locator(f'td[data-x="{c}"][data-y="1"]').nth(s))
    def manual(c,text,s=0):
        select(c,s)
        activate(page.locator('.spreadsheet-cell-bar'))
        editor=page.get_by_role('textbox',name='Edit '+chr(65+c)+'2')
        expect(editor).to_be_focused()
        editor.fill(text)
        editor.press('Enter')
    def paste(c,text):
        select(c)
        evaluate('text=>navigator.clipboard.writeText(text)',text)
        page.keyboard.press('Control+v')
    def command(s,c,v):
        return evaluate('test.set',[s,c,v])
    warning=page.get_by_role('alert').filter(has_text='Edit rejected')
    manual(2,'3.50')
    assert value(2)=='$3.50' and value(4)=='$7.00'
    manual(2,'$13.50')
    assert value(2)=='$13.50' and value(4)=='$27.00'
    manual(2,'$13,50')
    expect(warning).to_contain_text('decimal point')
    assert value(2)=='$13.50'
    activate(button('Save'))
    expect(status).to_contain_text('Edit rejected')
    assert evaluate("test.files.version('Typed.codisheet').then(()=>false,e=>e.status===404)")
    activate(button('Keep previous value'))
    manual(date_col,'03/04/2026')
    expect(warning).to_contain_text('YYYY-MM-DD')
    assert value(date_col)=='2026-12-16'
    manual(date_col,'2024-02-29')
    assert value(date_col)=='2024-02-29'
    activate(page.get_by_text('Rates',exact=True).first)
    manual(1,'15%',1)
    assert value(1,s=1) in ('15%','15.00%')
    assert evaluate('test.read(1,1).value')=='0.15'
    assert value(7)=='$4.05'
    activate(page.get_by_text(first_sheet,exact=True).first)
    for sheet,col,text,code in [
        (0,2,'1,000.23','invalid_currency'),(1,1,'15%%','invalid_percent'),
        (0,3,'1,50','invalid_number'),(0,2,'1234567890123456','number_precision'),
        (0,date_col,'2026-02-29','invalid_date')
    ]:
        prior=evaluate('([s,c])=>test.read(s,c)',[sheet,col])
        result=command(sheet,col,text)
        assert set(result)=={'status','revision','code','error'},result
        assert result['status']=='rejected' and result['code']==code,result
        assert result['revision']==prior['revision'] and result['error'].startswith('Cell unchanged.')
        assert evaluate('([s,c])=>test.read(s,c)',[sheet,col])==prior
    assert value(2)=='$13.50' and value(date_col)=='2024-02-29'
    corrected=command(0,date_col,'2026-02-28')
    assert corrected['revision']>prior['revision'] and value(date_col)=='2026-02-28'
    # A failure inside the grid remains an exception, even with a matching code.
    assert evaluate('''()=>{
      const sheet=document.querySelector('.spreadsheet-grid').spreadsheet.worksheets[0]
      const original=sheet.setValueFromCoords
      let calls=0
      sheet.setValueFromCoords=()=>{calls++;throw Object.assign(Error('grid error'),{code:'invalid_date'})}
      try{return test.set([0,2,'$13.50']).refused==='grid error'&&calls===1}
      finally{sheet.setValueFromCoords=original}
    }''')
    assert command(0,2,'=3+2')['dirty'] and value(2)=='$5.00'
    assert command(0,2,"'$13.50")['dirty']
    assert value(2)=="'$13.50" and value(4)=='#ERROR!'
    assert command(0,2,'$11.00')['dirty'] and value(2)=='$11.00'
    assert command(1,1,'0%')['dirty'] and value(7)=='$0.00'
    assert command(1,1,'15%')['dirty']
    assert command(0,date_col,'2026-12-16')['dirty'] and value(date_col)=='2026-12-16'
    manual(date_col,'2026-12-18')
    assert value(date_col)=='2026-12-18'
    paste(2,'$3.00\t1,50')
    expect(warning).to_contain_text('D2')
    assert value(2)=='$11.00' and value(3)=='2'
    paste(2,'$13.50\t4')
    expect(page.locator('td[data-x="7"][data-y="1"]').first).to_have_text('$8.10')
    assert value(4)=='$54.00'
    activate(button('Save'))
    expect(status).to_contain_text('Saved in this tab')
    start('Typed.codisheet')
    assert value(7)=='$8.10'
    activate(export)
    expect(status).to_contain_text('Typed-export.xlsx')
    recalculated,rates=inspect_xml(data('Typed-export.xlsx'))
    for key,amount in [('C2','13.5'),('D2','4'),('E2','54'),('H2','8.1')]:
        assert recalculated[key][:2]==('n',amount),recalculated[key]
    assert rates['B2'][:2]==('n','0.15')
    assert recalculated['B2' if supplied else 'A2']==('n','46374',None,'yyyy-mm-dd')
    start('Typed-export.xlsx')
    assert value(2)=='$13.50' and value(4)=='$54.00' and value(7)=='$8.10'
    assert value(1,s=1) in ('15%','15.00%')
    assert value(date_col)=='2026-12-18'
    assert data('Typed.xlsx')==original
    print('PASS',width,'typed edits, invalid input, clipboard and commands, recalculation and XLSX reopening')
    assert not errors,errors
    page.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for width in (1366,390):
            exercise(browser,Path(sys.argv[1]),Path(sys.argv[2]),width)
        browser.close()
