import {createSpreadsheetLifecycle} from './lifecycle.mjs';
import jspreadsheet from 'jspreadsheet-ce';
import {createSpreadsheetSync} from './spreadsheet-sync.mjs';
import 'jspreadsheet-ce/dist/jspreadsheet.css';
import 'jsuites/dist/jsuites.css';
import './spreadsheet.css';
import {address as cellAddress,formulaDisplay,readCell} from './cell-display.mjs';
import {gridMetadata,formatted,typedInput,inputRejection} from './xlsx-cells.mjs';
import {freshExportPath} from './csv-destination.mjs';
import {safeTrailingDeletion,safeRowLocalMove} from './structure-safety.mjs';
import {changedWorkbook,matchesWorkbook,workbookContext,writeBound} from './workbook-binding.mjs';
// Remounting an existing window can restore its own unsaved cells only.
const windowDrafts=new WeakMap();
const FORMAT='codi-spreadsheet/1',MAX_CELLS=10000;
const WORKBOOK_EXTENSION=/\.codisheet$/i;

function workbookPath(context, value, current, extension='.codisheet') {
 const text=value.trim();
 if(!text||text.endsWith('/'))throw Error('Enter a spreadsheet filename.');
 const folder=current.slice(0,current.lastIndexOf('/')+1);
 const destination=text.startsWith('/')?text:text.includes('/')?'/'+text:folder+text;
 const resolved=context.path(destination);
 const name=resolved.slice(resolved.lastIndexOf('/')+1);
 if(!name.includes('.'))return context.path(resolved+extension);
 if(name.toLowerCase().endsWith(extension))return resolved;
 if(WORKBOOK_EXTENSION.test(name))return context.path(resolved.replace(WORKBOOK_EXTENSION,extension));
 throw Error(extension==='.codisheet'?'Spreadsheet names must end in .codisheet.':
  'Use a .codisheet or '+extension+' filename for this export.');
}

function validate(sheets){if(!Array.isArray(sheets)||!sheets.length||sheets.length>32)throw Error('A workbook must have 1–32 sheets.');let count=0;const names=new Set();for(const sheet of sheets){if(!sheet||typeof sheet.name!=='string'||!sheet.name||sheet.name.length>31||/[\[\]:*?/\\]/.test(sheet.name)||names.has(sheet.name.toLowerCase())||!Array.isArray(sheet.data))throw Error('Invalid sheet name or data.');if(sheet.xlsx&&(!Array.isArray(sheet.xlsx.cells)||sheet.xlsx.cells.length>MAX_CELLS))throw Error('Invalid Excel cell metadata.');names.add(sheet.name.toLowerCase());const rows=Math.max(20,sheet.data.length);if(rows>MAX_CELLS)throw Error('Spreadsheet exceeds limits or contains unsupported cell data.');let cols=10;for(const row of sheet.data){if(!Array.isArray(row)||row.length>MAX_CELLS||row.some(v=>!['string','number','boolean'].includes(typeof v)||typeof v==='number'&&!Number.isFinite(v)))throw Error('Spreadsheet exceeds limits or contains unsupported cell data.');cols=Math.max(cols,row.length);}count+=rows*cols;if(count>MAX_CELLS)throw Error('Spreadsheet exceeds limits or contains unsupported cell data.');}return sheets;}
export function mount(host){
 const {w}=host,{make,textButton,appInput}=host.ui,{mirrorFileContext,signedInSubject}=host.storage,launch=w.launchContext,owner=launch?.owner||signedInSubject();if(owner)w.ownerSub=owner;
 const state=w.spreadsheet??={path:launch?.path&&/\.codisheet$/i.test(launch.path)?launch.path:'/Untitled.codisheet',version:null,dirty:false,edits:0,loaded:!launch};
 const session=host.session?.(),draft=windowDrafts.get(w);
 windowDrafts.delete(w);
 let unboundPath=state.loaded&&state.dirty&&!state.version&&launch?.path===state.path?state.path:null;
 // Display preference belongs to this browser/account, never the workbook.
 const precisionKey='codi.spreadsheet.full-precision.'+encodeURIComponent(owner||'local');let fullPrecision=false;try{fullPrecision=localStorage.getItem(precisionKey)==='1';}catch{}
 const body=make('div','window-content spreadsheet-content'),bar=make('div','spreadsheet-bar'),grid=make('div','spreadsheet-grid'),status=make('div','app-status'),fileWarning=make('p','spreadsheet-file-warning'),path=appInput('Spreadsheet file path',state.path);
  status.setAttribute('role', 'status');
 // Release the grid's document-level keyboard handler when the filename takes focus.
 path.addEventListener('focus',()=>{
  if(grid.spreadsheet?.worksheets.includes(jspreadsheet.current))jspreadsheet.current=null;
 });

  let importSource=null,importFormat=null;
 const copyNotice=make('p','spreadsheet-file-warning');
 copyNotice.hidden=true;
 function showImport(source,format){
  importSource=format?source:null;importFormat=format;
  copyNotice.hidden=!format;
  copyNotice.textContent=!format?'':format==='xlsx'?
   'Imported XLSX copy. Export may lose styling and charts. Enter an explicit .xlsx filename to replace a file after confirmation.':
   'Imported '+format.toUpperCase()+' copy. Values are text. Enter a .csv filename to replace an existing file after confirmation.';
 }
 fileWarning.hidden=true;fileWarning.setAttribute('role','status');let disposed=false,busy=false,choosing=false,retrying=false,worker=null,unsubscribe=()=>{},workerSeq=0,checkSeq=0,mirrorContext=null,loadingGrid=false,formulaTimer=null,recoveryTarget=null;const pending=new Map();
 let quiesced=false,priorInert=false;
 const lifecycle=createSpreadsheetLifecycle({readState:()=>({dirty:!!state.dirty,pending:!!(busy||choosing||retrying||loadingGrid||pending.size||!state.loaded),quiesced}),pause(){priorInert=body.inert;quiesced=true;body.inert=true;},resume(){quiesced=false;body.inert=priorInert;if(mirrorContext)void checkFile(mirrorContext,true);}});
 const valid=()=>!disposed&&!quiesced&&!host.signal.aborted&&body.isConnected&&owner===signedInSubject()&&session===host.session?.();
 const show=text=>{if(!disposed&&status.textContent!==text)status.textContent=text;};
 const sync=createSpreadsheetSync({show,valid:()=>valid()&&!busy});
 // An edit, cancellation, later operation or error owns the status line.
 function tell(text){sync.clear();show(text);}
 function followSave(context,destination,result,edits){
  if(!valid()||!context.valid()||state.edits!==edits)return;
  const workbook=state.path,version=state.version;
  sync.track(context,destination,result,status.textContent,
    ()=>state.edits===edits&&state.path===workbook&&state.version===version);
 }
 // The desktop close guard observes dirty; keep a clean workbook open while
 // its save or export is unfinished, without changing its lasting edit state.
 function pendingOperation(){const wasDirty=state.dirty,revision=state.edits;let committed=false;state.dirty=true;return {committed(){committed=true;},finish(){if(!committed&&state.edits===revision)state.dirty=wasDirty;}};}
 async function confirmDiscard(message,context){const revision=state.edits,accepted=await host.ui.confirm(message,{title:'Unsaved changes',confirmLabel:'Discard changes',cancelLabel:'Keep editing',danger:true,signal:host.signal});if(!accepted||!valid()||context&&!context.valid())return false;if(state.edits!==revision){tell('The spreadsheet changed while the confirmation was open. Nothing was discarded.');return false;}return true;}
 async function confirmReplacement(c,p,kind,cancelMessage,conflictMessage){let old;try{old=await c.files.stat(p);}catch(e){if(e.message==='File not found.')return {version:null};throw e;}if(old.status==='conflict')throw Error(conflictMessage);if(!await host.ui.confirm('Replace the existing '+kind+' '+p+'?'+(kind==='XLSX file'?' Styling, charts and advanced features may be lost.':''),{title:'Replace file?',confirmLabel:'Replace',cancelLabel:'Keep existing',danger:true,signal:host.signal})){tell(cancelMessage);return null;}if(!valid()||!c.valid())return null;let current;try{current=await c.files.stat(p);}catch(e){if(e.message==='File not found.')throw Error('The file was removed while the confirmation was open. Check Files and try again.');throw e;}if(current.status==='conflict'||!matchesWorkbook(c,old,current))throw Error('The file changed while the confirmation was open. Check Files and try again.');return {version:old.version,acceptedRevision:old.acceptedRevision};}
 const stopWorker=(reason)=>{worker?.terminate();worker=null;for(const {timer,reject} of pending.values()){clearTimeout(timer);reject(Error(reason));}pending.clear();};
 const convert=(operation,fields)=>new Promise((resolve,reject)=>{if(disposed)return reject(Error('Spreadsheet closed.'));if(!worker){worker=new Worker(new URL('./workers/convert.mjs',import.meta.url),{type:'module'});worker.onmessage=event=>{const item=pending.get(event.data.id);if(!item)return;pending.delete(event.data.id);clearTimeout(item.timer);event.data.error?item.reject(Error(event.data.error)):item.resolve(event.data.result);};worker.onerror=()=>stopWorker('Spreadsheet conversion failed.');}const id=++workerSeq,timer=setTimeout(()=>stopWorker('Spreadsheet conversion timed out.'),20000);pending.set(id,{resolve,reject,timer});worker.postMessage({id,operation,...fields});});
 const metadata=gridMetadata();
 const liveSheets=()=>grid.spreadsheet.worksheets.map(sheet=>({
  name:sheet.options.worksheetName,data:sheet.options.data,
  isText:(r,c)=>metadata.get(sheet.getCell(c,r))?.type==='s'
 }));
 let commandRevision=0,rememberedSelection=null,formulaLabels=new Map();
 const calculationWarning=make('p','spreadsheet-file-warning');
 calculationWarning.hidden=true;
 const recalculate=()=>{
  formulaTimer=null;
  if(disposed||!grid.spreadsheet)return;
  const currentLabels=new Map(),sheets=liveSheets();
  let firstError;
  for(const sheet of grid.spreadsheet.worksheets){
   let count=0;
   for(const [r,row] of sheet.options.data.entries()){
    if(!Array.isArray(row))continue;
    for(const [c,value] of row.entries()){
     if(++count>MAX_CELLS)return;
     const formula=typeof value==='string'&&value.startsWith('=');
     if(!formula&&!metadata.has(sheet))continue;
     const td=sheet.getCell(c,r),info=metadata.get(td);
     if(!td||(!formula&&!info?.format))continue;
     if(td.contains(document.activeElement)){
      if(formulaLabels.has(td))currentLabels.set(td,formulaLabels.get(td));
      continue;
     }
     if(!formula){
      if(!isLongCell(sheet,c,r))td.textContent=formatted(value,info,String(value??''));
      continue;
     }
     const {exact,display,error}=formulaDisplay(sheet.options.data,r,c,fullPrecision,sheets,info);
     if(error&&!firstError)firstError=sheet.options.worksheetName+'!'+cellAddress(c,r);
     td.textContent=display;
     const formulaLabel=value.length>4096?'Long formula (full value retained in workbook)':value;
     td.title=formulaLabel;
     const label=formulaLabel+' = '+display+(display!==exact?' (full precision '+exact+')':'');
     td.setAttribute('aria-label',label);
     currentLabels.set(td,{title:formulaLabel,label});
    }
   }
  }
  calculationWarning.hidden=!firstError;
  calculationWarning.textContent=firstError?'Unsupported or invalid formula at '+firstError+'. Correct it before exporting XLSX, or save a .codisheet copy.':'';
  for(const [td,old] of formulaLabels)if(!currentLabels.has(td)){
   if(td.getAttribute('title')===old.title)td.removeAttribute('title');
   if(td.getAttribute('aria-label')===old.label)td.removeAttribute('aria-label');
  }
  formulaLabels=currentLabels;
  refreshCellBar();
 };
 const schedule=()=>{if(formulaTimer===null)formulaTimer=setTimeout(recalculate,0);};
 const structureWarning=document.createElement('details');
 structureWarning.className='spreadsheet-structure-warning';
 structureWarning.hidden=true;
 structureWarning.append(make('summary','','Formula limits on row and column changes'),
  make('p','','Sorting and dragging are unavailable while this workbook contains formulas. Row up/down works only for row-local formulas. Deletion is allowed beyond all formula cells and understood references. Insertion is disabled for cross-sheet or absolute references.'));
 const guardedSheets=new WeakSet(),structuralHistory=new Set(['insertRow','insertColumn','deleteRow','deleteColumn','moveRow','moveColumn','orderBy']);
 function pendingFormula(){const active=document.activeElement;return !!(active&&grid.contains(active)&&active.matches?.('input,textarea,[contenteditable="true"]')&&(active.value??active.textContent??'').startsWith('='));}
 function hasFormula(){return pendingFormula()||!!grid.spreadsheet?.worksheets?.some(sheet=>sheet.options.data.some(row=>Array.isArray(row)&&row.some(value=>typeof value==='string'&&value.startsWith('='))));}
 // The grid rewrites only references on the sheet being edited. It can
 // silently leave another sheet pointing at an unrelated cell or blank.
 function allowInsertion(){
  if(loadingGrid)return;
  const unsafe=grid.spreadsheet?.worksheets.some(sheet=>sheet.options.data.some(row=>
   row?.some(v=>typeof v==='string'&&v.startsWith('=')&&/[!$]/.test(v))));
  if(!unsafe)return;
  tell('Cannot insert rows or columns while formulas use cross-sheet or absolute references.');
  return false;
 }
 function denyStructure(){if(!hasFormula())return false;tell('This move, sort or structural undo could change formula references; it was not performed.');return true;}
 function denyDelete(sheet,indices,axis){if(!hasFormula())return false;const active=document.activeElement,editing=active&&grid.contains(active)&&active.matches?.('input,textarea,[contenteditable="true"]')?(active.value??active.textContent??''):'';if(!editing.startsWith('=')&&safeTrailingDeletion(grid.spreadsheet?.worksheets,indices,axis))return false;tell('Cannot delete there: a formula or reference may change.');return true;}
 function syncStructureGuards(){const blocked=hasFormula();structureWarning.hidden=!blocked;for(const sheet of grid.spreadsheet?.worksheets||[]){if(!guardedSheets.has(sheet)){guardedSheets.add(sheet);const rowDrag=sheet.options.rowDrag;sheet.__codiOriginalRowDrag=rowDrag;for(const method of ['moveRow','moveColumn','orderBy']){const original=sheet[method];if(typeof original==='function')sheet[method]=function(...args){if(hasFormula()&&!(method==='moveRow'&&!pendingFormula()&&safeRowLocalMove(grid.spreadsheet?.worksheets,this,args[0],args[1]))&&denyStructure())return false;return original.apply(this,args);};}for(const method of ['undo','redo']){const original=sheet[method];if(typeof original==='function')sheet[method]=function(...args){const index=this.historyIndex+(method==='redo'?1:0),entry=this.history?.[index];if(entry&&structuralHistory.has(entry.action)&&denyStructure())return false;return original.apply(this,args);};}}sheet.options.rowDrag=blocked?false:sheet.__codiOriginalRowDrag;}}
 const changed=()=>{schedule();syncStructureGuards();if(loadingGrid||!state.loaded||disposed)return;state.dirty=true;state.edits++;lifecycle.changed();commandRevision++;tell(state.attention?'Unsaved changes. The saved spreadsheet needs attention in Files.':'Unsaved changes.');};
 // Very long rendered cells can block the browser. Keep the full model value,
 // but make these cells read-only and offer CSV export for accessing the value.
 const longCellLimit=4096,longHelp='Long cells show a preview and cannot be edited or copied in the grid. Export CSV and open it in Text, or open the saved .codisheet in Text, to use the full value.',longNotice=make('p','spreadsheet-long-notice',longHelp);longNotice.hidden=true;longNotice.setAttribute('role','status');
 function isLongCell(sheet,x,y){const v=sheet?.options?.data?.[y]?.[x];return typeof v==='string'&&v.length>longCellLimit;}
 function previewCell(sheet,cell,x,y,force=false){if(!cell||(!force&&cell.classList.contains('editor')))return;const value=sheet?.options?.data?.[y]?.[x];if(isLongCell(sheet,x,y)){const prefix=Array.from(value.slice(0,512)).slice(0,256).join('');cell.textContent=prefix+'…';cell.dataset.codiLongPreview='true';longNotice.hidden=false;cell.classList.add('readonly');cell.title=longHelp;cell.setAttribute('aria-label',longHelp+' Preview: '+prefix);}else if(cell.dataset.codiLongPreview){delete cell.dataset.codiLongPreview;cell.classList.remove('readonly');if(cell.title===longHelp)cell.removeAttribute('title');cell.removeAttribute('aria-label');}}
 function previewAll(){let found=false;for(const sheet of grid.spreadsheet?.worksheets||[])for(let y=0;y<sheet.options.data.length;y++){const row=sheet.options.data[y]||[];for(let x=0;x<row.length;x++)if(isLongCell(sheet,x,y)){found=true;previewCell(sheet,sheet.getCell(x,y),x,y);}}longNotice.hidden=!found;}
 function selectionHasLong(sheet){const r=sheet?.selectedCell;if(!Array.isArray(r)||r.length<4)return false;const rows=sheet.options.data||[],width=rows.reduce((n,row)=>Math.max(n,row?.length||0),0),height=rows.length;if(!width||!height)return false;const x1=r[0]==null?0:Number(r[0]),y1=r[1]==null?0:Number(r[1]),x2=r[2]==null?width-1:Number(r[2]),y2=r[3]==null?height-1:Number(r[3]);if(![x1,y1,x2,y2].every(Number.isSafeInteger))return false;for(let y=Math.max(0,Math.min(y1,y2));y<=Math.min(height-1,Math.max(y1,y2));y++)for(let x=Math.max(0,Math.min(x1,x2));x<=Math.min(width-1,Math.max(x1,x2));x++)if(isLongCell(sheet,x,y))return true;return false;}
 function activeSheet(){return grid.spreadsheet?.worksheets?.[grid.spreadsheet.getWorksheetActive()];}
 function interceptClipboard(event){if(!grid.closest('.window.focused'))return;const sheet=activeSheet();if(!sheet||sheet.edition||!selectionHasLong(sheet))return;const target=event.target;if(target instanceof Element&&target!==document.body&&!grid.contains(target))return;event.preventDefault();event.stopImmediatePropagation();tell(longHelp);}
 function interceptClipboardKeys(event){if(((event.ctrlKey||event.metaKey)&&['c','x','v'].includes(event.key.toLowerCase()))||['Delete','Backspace'].includes(event.key))interceptClipboard(event);}
 document.addEventListener('keydown',interceptClipboardKeys,true);document.addEventListener('copy',interceptClipboard,true);document.addEventListener('cut',interceptClipboard,true);document.addEventListener('paste',interceptClipboard,true);
 grid.addEventListener('dblclick',event=>{const cell=event.target instanceof Element?event.target.closest('td[data-x][data-y]'):null,sheet=activeSheet();if(cell&&isLongCell(sheet,Number(cell.dataset.x),Number(cell.dataset.y))){event.preventDefault();event.stopImmediatePropagation();tell(longHelp);}},true);
 const inputWarning=make('div','spreadsheet-file-warning');
 const inputMessage=make('span');
 inputWarning.hidden=true;
 inputWarning.setAttribute('role','alert');
 function clearInputWarning(){inputWarning.hidden=true;}
 inputWarning.append(inputMessage,textButton('Keep previous value',clearInputWarning));
 function checkedInput(sheet,x,y,value){
  return typedInput(value,metadata.get(sheet.records[Number(y)]?.[Number(x)]?.element));
 }
 function rejectInput(sheet,x,y,error){
  const address=sheet.options.worksheetName+'!'+cellAddress(Number(x),Number(y));
  inputMessage.textContent='Edit rejected. '+address+'. '+error.message+' ';
  inputWarning.hidden=false;
  tell(inputMessage.textContent);
 }
 function beforeChange(sheet,cell,x,y,value){
  if(loadingGrid||!metadata.get(cell))return;
  try{
   const next=checkedInput(sheet,x,y,value);
   clearInputWarning();
   return next;
  }catch(error){
   rejectInput(sheet,x,y,error);
   return sheet.options.data[y]?.[x]??'';
  }
 }
 function checkPaste(sheet,data,x,y){
  // Check the complete rectangle before the grid commits its first cell.
  for(let r=0;r<data.length;r++)for(let c=0;c<(data[r]?.length||0);c++){
   const col=Number(x)+c,row=Number(y)+r;
   if(isLongCell(sheet,col,row)){tell(longHelp);return false;}
   const entry=data[r][c];
   try{checkedInput(sheet,col,row,entry?.value??entry);}
   catch(error){rejectInput(sheet,col,row,error);return false;}
  }
  clearInputWarning();
 }
 function readyToWrite(){
  commitActiveCell();
  if(inputWarning.hidden)return true;
  tell(inputMessage.textContent);
  return false;
 }
 // Use the grid's own editor so keyboard, touch, Undo and formula checks stay in sync.
 const address=make('strong','spreadsheet-address');
 const source=make('span','spreadsheet-cell-source');
 const action=make('span','spreadsheet-cell-action','Edit cell');
 const cellBar=textButton('',openSelectedCell);
 cellBar.className='spreadsheet-cell-bar';
 cellBar.append(address,source,action);
 cellBar.disabled=true;
 // Keep the grid's document-wide shortcut from moving the selection first.
 cellBar.addEventListener('keydown',event=>{
  if(event.key!=='Enter'&&event.key!==' ')return;
  event.preventDefault();
  event.stopPropagation();
  cellBar.click();
 });
 function cellTarget(){
  const sheet=activeSheet();
  if(!sheet)return null;
  const selected=rememberedSelection?.sheet===sheet?rememberedSelection:null;
  const x=Number(selected?.column??0),y=Number(selected?.row??0);
  if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||!sheet.getCell(x,y))return null;
  return {sheet,x,y,label:cellAddress(x,y),range:selected?.range};
 }
 let displayedCell=null,openingCell=null;
 // Vendor focus can scroll the grid a few pixels and its scroll handler
 // immediately commits the new editor. Focus first, inside the tap handler.
 function focusCellEditor(_sheet,cell){
  if(cell===openingCell)cell.querySelector('input,textarea')?.focus({preventScroll:true});
 }
 function refreshCellBar(){
  if(disposed||loadingGrid)return;
  const target=cellTarget();
  displayedCell=target;
  const range=target?.range;
  const long=target&&!range&&isLongCell(target.sheet,target.x,target.y);
  address.textContent=range?'Range':target?.label??'Cell';
  const editor=target?.sheet.getCell(target.x,target.y)?.querySelector('input,textarea');
  const value=editor?.value??target?.sheet.options.data[target.y]?.[target.x];
  source.textContent=!target||range?'Select one cell to edit':long?'Long cell · preview only':
   String(value??'')||'Enter a value or formula';
  action.textContent=target&&!range&&!long?'Edit cell':'';
  cellBar.disabled=!target||range||long;
  cellBar.title=long?longHelp:source.textContent;
 }
 function openSelectedCell(){
  if(!valid()||busy||choosing||retrying||loadingGrid||!state.loaded)return;
  const target=cellTarget();
  if(!target||target.sheet!==displayedCell?.sheet||target.label!==displayedCell.label||target.range){
   refreshCellBar();return;
  }
  const {sheet,x,y,label}=target;
  if(isLongCell(sheet,x,y)){tell(longHelp);return;}
  if(sheet.edition)return;
  const cell=sheet.getCell(x,y);
  grid.focus({preventScroll:true});
  // A tap outside the grid clears the vendor's keyboard target.
  jspreadsheet.current=sheet;
  sheet.updateSelectionFromCoords(x,y,x,y);
  openingCell=cell;
  try{sheet.openEditor(cell,false);}finally{openingCell=null;}
  const input=cell.querySelector('input,textarea');
  if(input){
   input.setAttribute('aria-label','Edit '+label);
   input.focus({preventScroll:true});
   input.select();
  }
 }
 // Worksheet tabs can switch without a cell selection event.
 grid.addEventListener('click',()=>requestAnimationFrame(refreshCellBar));
 const structureChanged=()=>{rememberedSelection=null;previewAll();changed();};
 // Jspreadsheet reports onchange only when its in-cell editor commits. Track
 // input immediately so closing or leaving the page cannot silently discard
 // text that is still being typed into an active cell.
 grid.addEventListener('input',event=>{if(event.target instanceof Element&&event.target.matches('input,textarea,[contenteditable="true"]'))changed();});
 function build(sheets){validate(sheets);clearInputWarning();commandRevision++;rememberedSelection=null;loadingGrid=true;lifecycle.changed();if(grid.spreadsheet)jspreadsheet.destroy(grid,jspreadsheet.spreadsheet.length===1);grid.replaceChildren();jspreadsheet(grid,{allowExport:false,oncreateeditor:focusCellEditor,tabs:true,toolbar:false,parseFormulas:false,contextMenu:(sheet,x,y,event,items)=>{if(selectionHasLong(sheet)){tell(longHelp);return false;}return items;},worksheets:sheets.map(s=>({worksheetName:s.name,data:s.data,minDimensions:[10,20],tableOverflow:true,tableWidth:'100%',tableHeight:'100%',allowExport:false})),onselection:(sheet,x,row,endX,endRow)=>{rememberedSelection={sheet,row,column:x,range:Number(x)!==Number(endX)||Number(row)!==Number(endRow)};refreshCellBar();},onchange:(sheet,cell,x,y)=>{previewCell(sheet,cell,x,y);changed();},oneditionend:(sheet,cell,x,y)=>{previewCell(sheet,cell,x,y,true);schedule();},onbeforechange:beforeChange,onbeforepaste:checkPaste,onbeforeinsertrow:allowInsertion,onbeforeinsertcolumn:allowInsertion,oninsertrow:structureChanged,oninsertcolumn:structureChanged,ondeleterow:structureChanged,ondeletecolumn:structureChanged,onmoverow:structureChanged,onmovecolumn:structureChanged,onsort:structureChanged,onbeforedeleterow:(sheet,rows)=>!denyDelete(sheet,rows,'row'),onbeforedeletecolumn:(sheet,columns)=>!denyDelete(sheet,columns,'column'),onundo:structureChanged,onredo:structureChanged,onrenameworksheet:changed,oncreateworksheet:changed,ondeleteworksheet:changed,onload:()=>{loadingGrid=false;lifecycle.changed();if(disposed&&grid.spreadsheet)jspreadsheet.destroy(grid,jspreadsheet.spreadsheet.length===1);else {grid.spreadsheet.worksheets.forEach((sheet,i)=>metadata.attach(sheet,sheets[i]?.xlsx));previewAll();syncStructureGuards();schedule();}}});}
 function commitActiveCell(){const active=document.activeElement;if(active&&grid.contains(active)&&typeof active.blur==='function')active.blur();}
 function snapshot(){const workbook=grid.spreadsheet;if(!workbook)throw Error('Spreadsheet is still loading.');return validate(workbook.worksheets.map((sheet,i)=>({...metadata.snapshot(sheet),name:sheet.options.worksheetName||'Sheet'+(i+1),data:sheet.options.data.map(row=>Array.isArray(row)?row.map(v=>v??''):[])})));}
 async function load(source=launch?.path||state.path,expectedRevision,expectedEntry){if(busy||!valid())return;busy=true;lifecycle.changed();const before=state.edits;let readFailed=false;try{let c;try{c=await mirrorFileContext();}catch(e){readFailed=true;throw e;}const p=c.path(source);let file;try{file=await c.files.read(p);}catch(e){readFailed=e.message!=='File not found.';throw e;}if(!valid()||!c.valid())return;if((expectedRevision&&file.sha256!==expectedRevision)||(expectedEntry&&file.acceptedRevision!==expectedEntry)){readFailed=true;throw Error('The selected spreadsheet changed. Choose it again from Files.');}if(file.status==='conflict'&&!/\.codisheet$/i.test(p)){readFailed=true;throw Error('Resolve this file conflict in Files before importing.');}let sheets,target,version,imported=false;if(/\.codisheet$/i.test(p)){let value;
      try {
        value = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(file.data));
      } catch {
        throw Error('This is not a valid Codi spreadsheet.');
      }
      if(value?.format!==FORMAT)throw Error('This is not a supported Codi spreadsheet.');sheets=validate(value.sheets);target=p;version=file.version;}else if(/\.(csv|tsv)$/i.test(p)){const format=/\.tsv$/i.test(p)?'tsv':'csv',result=await convert('import-'+format,{bytes:file.data});sheets=validate(result.sheets);target=p.replace(/\.(csv|tsv)$/i,'.codisheet');version=null;imported=format;}else{if(!/\.xlsx$/i.test(p))throw Error('Open a .codisheet, .xlsx, .csv or .tsv file.');if(file.data.length<4||file.data[0]!==0x50||file.data[1]!==0x4b||file.data[2]!==3||file.data[3]!==4)throw Error('This is not a supported XLSX file.');sheets=validate(await convert('import',{bytes:file.data}));target=p.replace(/\.xlsx$/i,'.codisheet');version=null;imported='xlsx';}if(!valid()||!c.valid())return;commitActiveCell();if(!valid()||!c.valid())return;if(state.edits!==before&&!await confirmDiscard('Discard edits made while the spreadsheet was opening?',c))return;if(!valid()||!c.valid())return;build(sheets);showImport(p,imported);recoveryTarget=null;retry.hidden=true;state.path=target;state.version=version;
   unboundPath=null;
   state.acceptedRevision=imported?null:file.acceptedRevision;
   w.launchContext=imported?null:workbookContext(c,target,owner,file);
   path.value=target;state.loaded=true;state.dirty=!!imported;state.attention=!imported&&file.status==='conflict';fileWarning.textContent=state.attention?'This spreadsheet has conflicting copies. Resolve them in Files.':'';fileWarning.hidden=!state.attention;w.title=target.split('/').pop()+' — Spreadsheet';tell(['csv','tsv'].includes(imported)?"Imported a "+imported.toUpperCase()+" copy as text. Leading = is prefixed with an apostrophe; the original is unchanged.":imported==='xlsx'?'Imported a copy. Excel formatting, charts and advanced features may not be preserved; the original is unchanged.':file.status==='conflict'?'This file has conflicting copies. Resolve them in Files.':'Ready.');}catch(e){if(valid()&&!state.loaded&&!grid.spreadsheet){build([{name:'Sheet1',data:[['']]}]);state.path=readFailed&&source==='/Untitled.codisheet'?'/Untitled-recovery.codisheet':'/Untitled.codisheet';state.version=null;state.acceptedRevision=null;state.loaded=true;state.dirty=false;state.attention=false;if(readFailed){recoveryTarget={source,expectedRevision,expectedEntry};retry.hidden=false;}else w.launchContext=null;path.value=state.path;w.title='Untitled — Spreadsheet';tell(readFailed?'Could not open the saved spreadsheet. A blank copy is ready; retry the saved file when storage is available.':'Could not open spreadsheet: '+e.message.replace(/\.$/,'')+'. A new blank spreadsheet is ready.');}else tell('Could not open spreadsheet: '+e.message);}finally{busy=false;lifecycle.changed();if(mirrorContext)void checkFile(mirrorContext,true);}}
 async function save(){
  if(busy||retrying||!valid()||!state.loaded||!readyToWrite())return;busy=true;lifecycle.changed();const guard=pendingOperation(),change=state.edits,target=path.value,current=state.path;let savedContext=null;
  tell('Saving spreadsheet…');
  try{const content=JSON.stringify({format:FORMAT,sheets:snapshot()}),c=await mirrorFileContext();if(!valid()||!c.valid())return;const p=workbookPath(c,target,current);
   if(p===unboundPath)throw Error(changedWorkbook);
   let binding;
   if(p===state.path&&state.version){
    let existing;
    try{existing=await c.files.stat(p);}
    catch(error){if(error.message==='File not found.')throw Error(changedWorkbook);throw error;}
    if(existing.status==='conflict')throw Error('Resolve this file conflict in Files first.');
    if(!matchesWorkbook(c,state,existing))throw Error(changedWorkbook);
    binding={version:state.version,acceptedRevision:state.acceptedRevision};
   }else{
    binding=await confirmReplacement(c,p,'spreadsheet','Save cancelled.','Resolve this file conflict in Files first.');
    if(!binding)return;
   }
   if(!valid()||!c.valid())return;
   const r=await writeBound(c,p,content,binding,host.signal);
   if(!valid()||!c.valid())return;
   recoveryTarget=null;retry.hidden=true;unboundPath=null;
   if(state.path!==p)commandRevision++;
   state.path=p;state.version=r.version;state.acceptedRevision=r.acceptedRevision;
   w.launchContext=workbookContext(c,p,owner,r);
   state.dirty=state.edits!==change;guard.committed();state.attention=r.status==='conflict';savedContext=c;const sameInput=path.value===target;if(sameInput)path.value=p;w.title=p.split('/').pop()+' — Spreadsheet';tell(state.attention?(state.dirty?'Saved on this device; newer edits are unsaved. Resolve the conflict in Files.':'Saved on this device; resolve the conflict in Files.'):state.dirty?'Saved earlier changes to '+p+'; newer changes are unsaved.':!sameInput?'Saved '+p+'. The filename field has changed.':c.storage==='temporary'?'Saved in this tab.':'Saved on this device.');
   followSave(c,p,r,change);
  }catch(e){if(valid())tell('Could not save spreadsheet: '+e.message);}finally{guard.finish();busy=false;lifecycle.changed();const c=savedContext||mirrorContext;if(c)void checkFile(c);}
 }

 async function exportXlsx(){
  if(busy||retrying||!valid()||!state.loaded||!readyToWrite())return;busy=true;lifecycle.changed();const guard=pendingOperation(),target=path.value,current=state.path,change=state.edits;
  try{const sheets=snapshot();tell('Creating XLSX…');const output=await convert('export',{sheets});if(!valid())return;
   const c=await mirrorFileContext(),preferred=workbookPath(c,target,current,'.xlsx');
   if(!valid()||!c.valid())return;
   let p=preferred,replacement={version:null};
   if(/\.xlsx$/i.test(target.trim())){
    replacement=await confirmReplacement(c,p,'XLSX file','XLSX export cancelled.','Resolve the XLSX conflict in Files.');
    if(!replacement)return;
   }else{
    p=await freshExportPath(c,preferred,importSource,valid);
    if(!p)return;
   }
   if(replacement.version===null&&(importFormat==='xlsx'||sheets.some(sheet=>sheet.xlsx))){
    const proceed=await host.ui.confirm('Export a copy to '+p+'? Styling, charts and advanced features may be lost. The original will stay unchanged.',
     {title:'Export Excel copy?',confirmLabel:'Export copy',cancelLabel:'Cancel',signal:host.signal});
    if(!proceed){tell('XLSX export cancelled.');return;}
   }
   if(state.edits!==change||path.value!==target){tell('The workbook or filename changed. Review it and export again.');return;}
   if(!valid()||!c.valid())return;const result=await writeBound(c,p,new Uint8Array(output),replacement,host.signal);if(valid()&&c.valid())tell(result.status==='conflict'?'XLSX saved locally with a conflict. '+(state.edits!==change?'Newer edits are not included. ':'')+'Resolve the copies in Files: '+p:state.edits===change?(c.storage==='temporary'?'XLSX saved in this tab: ':'XLSX saved on this device: ')+p+'. Advanced formatting is not exported.':'XLSX contains earlier values; newer edits are not included: '+p);
   followSave(c,p,result,change);
  }catch(e){if(valid())tell('Could not export XLSX: '+e.message);}finally{guard.finish();busy=false;lifecycle.changed();if(mirrorContext)void checkFile(mirrorContext,true);}
 }

 async function exportCSV(){if(busy||retrying||!valid()||!state.loaded||!readyToWrite())return;busy=true;lifecycle.changed();const guard=pendingOperation(),target=path.value,current=state.path,change=state.edits;try{const sheets=snapshot(),index=grid.spreadsheet.getWorksheetActive(),sheet=sheets[index];if(!sheet)throw Error('Select a worksheet first.');tell('Preparing CSV…');const output=await convert('export-csv',{sheets,index,protect:csvProtect.checked}),csv=output.csv,protectedCells=output.protectedCells,unprotectedCells=output.unprotectedCells;if(!valid())return;const c=await mirrorFileContext();
   if(!valid()||!c.valid())return;
   const preferred=workbookPath(c,target,current,'.csv');
   let p=preferred,binding={version:null};
   if(/\.csv$/i.test(target.trim())){
    const replacement=await confirmReplacement(c,p,'CSV file','CSV export cancelled.','Resolve the CSV conflict in Files.');
    if(!replacement)return;
    binding=replacement;
   }else{
    p=await freshExportPath(c,preferred,importSource,valid);
    if(!p)return;
   }
   if(!valid()||!c.valid())return;const result=await writeBound(c,p,csv,binding,host.signal);if(valid()&&c.valid())tell(result.status==='conflict'?'CSV saved locally with a conflict. '+(state.edits!==change?'Newer edits are not included. ':'')+'Resolve the copies in Files: '+p:state.edits===change?(c.storage==='temporary'?'CSV saved in this tab: ':'CSV saved on this device: ')+p+'. It contains values from '+sheet.name+' only.':'CSV contains earlier values from '+sheet.name+'; newer edits are not included: '+p);if(valid()&&c.valid()&&protectedCells)tell(status.textContent+' '+protectedCells+' '+(protectedCells===1?'text cell was':'text cells were')+" prefixed with an apostrophe for spreadsheet safety.");if(valid()&&c.valid()&&unprotectedCells)tell(status.textContent+' '+unprotectedCells+' '+(unprotectedCells===1?'text cell was':'text cells were')+' exported without protection; spreadsheet apps may interpret them as formulas.');
   followSave(c,p,result,change);
  }catch(e){tell('Could not export CSV: '+e.message);}finally{guard.finish();busy=false;lifecycle.changed();if(mirrorContext)void checkFile(mirrorContext,true);}}
 const retry=textButton('Retry saved spreadsheet',async()=>{if(busy||choosing||!valid()||!recoveryTarget)return;choosing=true;lifecycle.changed();retrying=true;lifecycle.changed();const target=recoveryTarget;try{commitActiveCell();if(state.dirty&&!await confirmDiscard('Discard unsaved edits and retry the saved spreadsheet?'))return;await load(target.source,target.expectedRevision,target.expectedEntry);}finally{retrying=false;lifecycle.changed();choosing=false;lifecycle.changed();}});retry.hidden=true;
 const example=textButton('Try measurement example',async()=>{if(busy||choosing||!valid()||!state.loaded)return;choosing=true;lifecycle.changed();retrying=true;lifecycle.changed();try{commitActiveCell();if(state.dirty&&!await confirmDiscard('Discard unsaved edits and open the measurement example?'))return;if(!valid())return;build([{name:'Measurements',data:[['Trial','Length (cm)'],['1','9.8'],['2','10.1'],['3','10.0'],['Average','=AVERAGE(B2:B4)']]}]);recoveryTarget=null;retry.hidden=true;state.path='/Example-measurements.codisheet';state.version=null;state.acceptedRevision=null;unboundPath=null;state.attention=false;state.dirty=true;state.edits++;lifecycle.changed();w.launchContext=null;path.value=state.path;fileWarning.hidden=true;fileWarning.textContent='';w.title='Measurements example — Spreadsheet';tell('Try changing a length: the average updates. Save the example to My files to keep it.');}catch(e){if(valid())tell('Could not open the example: '+e.message);}finally{retrying=false;lifecycle.changed();choosing=false;lifecycle.changed();}});
 function makeRowMove(label,delta){let choice=null;const current=()=>{const workbook=grid.spreadsheet,sheet=workbook?.worksheets?.[workbook.getWorksheetActive()];return {sheet,row:sheet?.selectedCell?.[1]??(rememberedSelection?.sheet===sheet?rememberedSelection.row:null)};};const button=textButton(label,()=>{if(!valid()||busy||!state.loaded)return;const selected=choice||current();choice=null;commitActiveCell();const {sheet}=selected,row=selected.row!=null&&/^\d+$/.test(String(selected.row))?Number(selected.row):NaN;if(!sheet||!grid.spreadsheet?.worksheets?.includes(sheet)||!Number.isSafeInteger(row)){tell('Select a cell in the row to move first.');return;}const target=row+delta;if(target<0||target>=sheet.options.data.length){tell('This row cannot move farther in that direction.');return;}rememberedSelection=null;sheet.moveRow(row,target);});button.addEventListener('pointerdown',()=>{choice=current();});button.addEventListener('pointercancel',()=>{choice=null;});button.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();button.click();}});return button;}
 const formulaHelp=document.createElement('details'),formulaSummary=make('summary','','Formula help · display: '+(fullPrecision?'full precision':'12 significant digits')),formulaNote=make('p','spreadsheet-formula-help','Start with =, for example =SQRT(A1), =SIN(30*PI()/180), or =SUM(A1:A5). SIN, COS and TAN use radians. Powers come before a leading minus: =-2^2 is -4; use =(-2)^2 for 4. Supported functions: ABS, SQRT, SIN, COS, TAN, PI, SUM, AVERAGE, MIN, MAX and COUNT. Invalid or unsupported formulas show #ERROR!.');const precisionLabel=document.createElement('label'),precisionToggle=document.createElement('input');precisionToggle.type='checkbox';precisionToggle.setAttribute('aria-label','Show full floating-point precision');precisionToggle.checked=fullPrecision;precisionLabel.append(precisionToggle,document.createTextNode(' Show full floating-point precision'));const precisionNote=make('p','spreadsheet-formula-help','By default formula results display up to 12 significant digits. This rounds only the display: calculations, saved formulas and exported values use full floating-point precision. This browser remembers your choice for this account.');precisionToggle.addEventListener('change',()=>{fullPrecision=precisionToggle.checked;formulaSummary.textContent='Formula help · display: '+(fullPrecision?'full precision':'12 significant digits');try{localStorage.setItem(precisionKey,fullPrecision?'1':'0');}catch{}schedule();});formulaHelp.append(formulaSummary,precisionLabel,precisionNote,formulaNote);
 const csvSafety=document.createElement('details'),csvSummary=make('summary','','CSV text safety'),csvLabel=document.createElement('label'),csvProtect=document.createElement('input');csvProtect.type='checkbox';csvProtect.checked=true;csvProtect.setAttribute('aria-label','Protect formula-like text in CSV exports');csvLabel.append(csvProtect,document.createTextNode(' Protect formula-like text'));csvSafety.append(csvSummary,csvLabel,make('p','spreadsheet-formula-help','On adds an apostrophe to potentially formula-like text. Off preserves the current cell text, but other spreadsheet apps may interpret it as formulas. Calculated cells export their values in either mode.'));
 bar.append(path,retry,textButton('Open from My files',async()=>{if(busy||choosing||!valid())return;choosing=true;lifecycle.changed();try{if(state.dirty&&!await confirmDiscard('Discard unsaved edits and open another file?'))return;const before=state.edits,selected=await host.storage.pickFile({extensions:['.codisheet','.xlsx','.csv','.tsv'],signal:host.signal});if(!selected||!valid())return;if(state.edits!==before&&!await confirmDiscard('Discard edits made while choosing a file?'))return;await load(selected);}catch(e){if(valid())tell('Could not choose a spreadsheet: '+e.message);}finally{choosing=false;lifecycle.changed();}}),textButton('Choose save folder',async()=>{if(busy||choosing||!valid()||typeof host.storage.pickFolder!=='function')return;choosing=true;lifecycle.changed();const target=path.value,priorPath=state.path,priorVersion=state.version;try{const folder=await host.storage.pickFolder({signal:host.signal});if(folder===null||!valid())return;const c=await mirrorFileContext();if(!valid()||!c.valid())return;if(busy||path.value!==target||state.path!==priorPath||state.version!==priorVersion){tell('The destination changed while choosing a folder. Choose it again.');return;}const name=target.trim().split('/').filter(Boolean).pop()||'Untitled.codisheet';path.value=c.path((folder==='/'?'':folder)+'/'+c.name(name));}catch(e){if(valid())tell('Could not choose folder: '+e.message);}finally{choosing=false;lifecycle.changed();}}),textButton('Save',save),textButton('Export XLSX',exportXlsx),textButton('Export current sheet CSV',exportCSV));const tools=document.createElement('details'),toolActions=make('div','spreadsheet-tool-actions');
 tools.className='spreadsheet-tools';
 tools.open=matchMedia('(min-width: 721px)').matches;
 toolActions.append(example,makeRowMove('Move row up',-1),makeRowMove('Move row down',1));
 tools.append(make('summary','','Workbook tools'),toolActions,formulaHelp,csvSafety);
 body.append(bar,inputWarning,calculationWarning,tools,structureWarning,longNotice,fileWarning,copyNotice,cellBar,grid,status);
 // Jspreadsheet's document listener downloads raw CSV even if another
 // handler prevented the browser default. Consume Save before it gets there.
 function saveShortcut(event){
  if(!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return;
  if(!body.contains(event.target)&&!(event.target===document.body&&body.closest('.window.focused')))return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(recoveryTarget&&!state.dirty){
   tell('The saved spreadsheet did not open. Retry it or edit the blank copy before saving.');
   return;
  }
  if(!event.repeat&&!event.isComposing)void save();
 }
 document.addEventListener('keydown',saveShortcut,true);
 // Window IDs and filenames survive an in-place Open, even A -> B -> A.
 // Invalidate at the start of the transition, before file I/O or a picker.
 let commandDocument=null;
 const invalidateDocument=()=>{
  const prior=commandDocument;
  commandDocument=null;
  prior?.abort();
 };
 if(host.commands?.bindDocument){
  const readyDocument=()=>valid()&&state.loaded&&!busy&&!choosing&&!retrying&&!loadingGrid&&grid.spreadsheet&&!recoveryTarget;
  const unsubscribeBinding=lifecycle.subscribe(()=>{
   if(!readyDocument())invalidateDocument();
  });
  const unbind=host.commands.bindDocument(()=>{
   if(!readyDocument())return null;
   commandDocument??=new AbortController();
   return commandDocument.signal;
  });
  host.onDispose(()=>{unsubscribeBinding();unbind();invalidateDocument();});
 }
 if(host.commands){
  const ready=()=>{const active=document.activeElement;if(!valid()||busy||choosing||retrying||loadingGrid||!state.loaded||!grid.spreadsheet)throw Error('The spreadsheet is not ready.');if(grid.spreadsheet.worksheets.some(sheet=>sheet.edition)||(active&&grid.contains(active)&&active.matches?.('input,textarea,[contenteditable="true"]')))throw Error('Finish editing the active cell first.');};
  const argsFor=(args,keys)=>{if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!keys.includes(k)))throw Error('Invalid command arguments.');};
  const cell=(args)=>{if(!Number.isSafeInteger(args.sheet)||args.sheet<0||!Number.isSafeInteger(args.row)||args.row<0||!Number.isSafeInteger(args.column)||args.column<0)throw Error('Use zero-based sheet, row and column indexes.');const sheet=grid.spreadsheet.worksheets[args.sheet];if(!sheet||!sheet.getCell(args.column,args.row))throw Error('Cell is outside the current sheet.');return sheet;};
  const inspect=host.commands.register({id:'inspect',description:'Inspect the open spreadsheet and its sheet names.',parameters:{type:'object',additionalProperties:false}},args=>{ready();argsFor(args,[]);return {path:state.path,revision:commandRevision,dirty:state.dirty,attention:!!state.attention,sheets:grid.spreadsheet.worksheets.map((s,i)=>({index:i,name:s.options.worksheetName||'Sheet'+(i+1)}))};});host.onDispose(inspect);
  const read=host.commands.register({
   id:'read-cell',description:'Read raw cell text or formula, display and error by zero-based indexes. Supply the inspected revision to reject stale reads.',
   parameters:{type:'object',required:['sheet','row','column'],properties:{
    sheet:{type:'integer',minimum:0},row:{type:'integer',minimum:0},column:{type:'integer',minimum:0},revision:{type:'integer',minimum:0}
   },additionalProperties:false}
  },args=>{
   ready();argsFor(args,['sheet','row','column','revision']);
   if(Object.hasOwn(args,'revision')&&args.revision!==commandRevision)throw Error('The workbook changed. Inspect it again.');
   const sheet=cell(args);
   return {sheet:args.sheet,sheetName:sheet.options.worksheetName||'Sheet'+(args.sheet+1),row:args.row,column:args.column,
    ...readCell(sheet.options.data,args.row,args.column,fullPrecision,liveSheets(),metadata.get(sheet.getCell(args.column,args.row))),revision:commandRevision};
  });host.onDispose(read);
  const set=host.commands.register({id:'set-cell',description:'Set a cell value or formula using an inspected workbook revision.',parameters:{type:'object',required:['sheet','row','column','value','revision'],properties:{sheet:{type:'integer',minimum:0},row:{type:'integer',minimum:0},column:{type:'integer',minimum:0},value:{type:'string',maxLength:4096},revision:{type:'integer',minimum:0}},additionalProperties:false}},args=>{ready();argsFor(args,['sheet','row','column','value','revision']);if(state.attention||recoveryTarget)throw Error('Check the saved spreadsheet in Files before editing.');if(!Number.isSafeInteger(args.revision)||args.revision!==commandRevision)throw Error('The workbook changed. Inspect it again.');if(typeof args.value!=='string'||args.value.length>4096||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(args.value))throw Error('Use valid text of at most 4096 characters.');const sheet=cell(args);if(isLongCell(sheet,args.column,args.row))throw Error('This long cell cannot be replaced through a command.');
   let value;
   try{value=checkedInput(sheet,args.column,args.row,args.value);}
   catch(error){return inputRejection(error,commandRevision);}
   // Once the grid is called, an exception cannot establish that nothing changed.
   sheet.setValueFromCoords(args.column,args.row,value);
   return {sheet:args.sheet,row:args.row,column:args.column,revision:commandRevision,dirty:state.dirty};
  });host.onDispose(set);
 }
 if(draft&&draft.owner===owner&&draft.path===state.path&&draft.session===session){
  build(draft.sheets);
  path.value=draft.destination;
  showImport(draft.source,draft.format);
  tell('Restored unsaved changes.');
 }else if(launch){
  tell('Opening spreadsheet…');
  state.loaded=false;
  queueMicrotask(()=>load(launch.path,launch.sha256,launch.acceptedRevision));
 }else{build([{name:'Sheet1',data:[['']]}]);tell('New spreadsheet. Save it to Files.');}
 async function checkFile(c,preserveStatus=false){
  const id=++checkSeq;
  if(!valid()||!c.valid()||busy)return;
  const previous=state.version,target=state.path,stamp=state.acceptedRevision;
  const snapshot=previous&&Promise.resolve().then(()=>c.files.stat(target));
  void sync.check(c,target,snapshot);
  if(!previous){
   if(unboundPath){state.attention=true;fileWarning.textContent=changedWorkbook;fileWarning.hidden=false;}
   return;
  }
  let warning='';
  try{
   const r=await snapshot;
   if(r.status==='conflict')warning='This spreadsheet has conflicting copies. Resolve them in Files.';
   else if(!matchesWorkbook(c,{version:previous,acceptedRevision:stamp},r))warning=changedWorkbook;
  }catch(e){
   warning=e.message==='File not found.'?changedWorkbook:'Could not check the saved spreadsheet. Your edits are still open.';
  }
  if(!valid()||!c.valid()||busy||id!==checkSeq||target!==state.path||previous!==state.version||stamp!==state.acceptedRevision)return;
  if(!!state.attention!==!!warning)commandRevision++;
  state.attention=!!warning;
  fileWarning.textContent=warning;
  fileWarning.hidden=!warning;
  // The signed-in warning already has a separate live region. Preserve the
  // current save, export, cancellation or edit message in the footer.
  if(warning&&!preserveStatus&&(c.storage==='temporary'||status.textContent==='Ready.'))tell(state.dirty?'Unsaved changes. '+warning:warning);
 }
 queueMicrotask(async()=>{try{const c=await mirrorFileContext();if(!valid()||!c.valid())return;mirrorContext=c;if(c.storage==='temporary'&&!launch&&!state.dirty&&!busy&&status.textContent==='New spreadsheet. Save it to Files.'){
   tell('Temporary workbook. Save to Files and register before leaving this tab.');
  }
  unsubscribe=c.files.subscribe(()=>checkFile(c));await checkFile(c);}catch(e){tell(e.message);}});
 return {element:body,lifecycle:{snapshot:lifecycle.snapshot,subscribe:lifecycle.subscribe,quiesce:lifecycle.quiesce},dispose(){if(disposed)return;
   invalidateDocument();
   document.removeEventListener('keydown',saveShortcut,true);
   if(state.loaded&&state.dirty&&grid.spreadsheet){
    // A remount must never replace unsaved edits with a fresh read of the old path.
    windowDrafts.set(w,{owner,session,path:state.path,destination:path.value,
      sheets:snapshot(),source:importSource,format:importFormat});
   }
   disposed=true;sync.dispose();lifecycle.close();document.removeEventListener('keydown',interceptClipboardKeys,true);document.removeEventListener('copy',interceptClipboard,true);document.removeEventListener('cut',interceptClipboard,true);document.removeEventListener('paste',interceptClipboard,true);disposed=true;unsubscribe();if(formulaTimer!==null)clearTimeout(formulaTimer);formulaLabels.clear();stopWorker('Spreadsheet closed.');if(grid.spreadsheet)jspreadsheet.destroy(grid,jspreadsheet.spreadsheet.length===1);}};
}
