import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createSpreadsheetSync} from '../../spreadsheet-sync.mjs';

const pending={path:'/Plan.codisheet',version:'v1',status:'pending'};
const saved={...pending,status:'synced'};
const message='Saved on this device.';
function fixture() {
  const events=new EventTarget();
  const state={online:true,current:true,account:true,active:true,text:message,reads:[],statuses:0,row:pending};
  const context={
    valid:()=>state.account,
    files:{
      async stat(path){state.reads.push(path);return state.row;},
      async status(){state.statuses++;return {error:state.error};}
    }
  };
  const sync=createSpreadsheetSync({
    events,valid:()=>state.active,offline:()=>!state.online,show:text=>{state.text=text;}
  });
  function track(item=pending,path=item.path,base=message){
    sync.track(context,path,item,base,()=>state.current);
  }
  return {sync,state,track,context,events};
}

test('matching acknowledgement uses the existing workbook check without a second lookup',async()=>{
  const {track,state,sync,context}=fixture();
  track();
  assert.equal(state.text,message+' Account sync pending.');
  await sync.check(context,pending.path,Promise.resolve(saved));
  assert.equal(state.text,message+' Synced to your account.');
  assert.deepEqual(state.reads,[]);
  assert.equal(state.statuses,0);
});

test('guest, conflict and mismatched write receipts cannot confirm account storage',async()=>{
  for(const kind of ['temporary','conflict','path','version']){
    const {track,state,sync,context}=fixture();
    if(kind==='temporary')context.storage=kind;
    const result=kind==='conflict'?{...saved,status:kind}:kind==='version'?{...saved,version:null}:saved;
    track(result,kind==='path'?'/Other.codisheet':saved.path);
    await sync.check();
    assert.doesNotMatch(state.text,/Synced to your account/);
    if(kind==='temporary'||kind==='conflict')assert.equal(state.text,message);
    assert.deepEqual(state.reads,[]);
  }
});

test('a different version, changed path, conflict or unreadable record revokes an earlier success',async()=>{
  for(const row of [{...saved,version:'v2'},{...saved,path:'/Other.codisheet'},{...saved,status:'conflict'},null]){
    const {track,state,sync,context}=fixture();
    track(saved);assert.match(state.text,/Synced/);
    if(row)state.row=row;
    else context.files.stat=async()=>{throw Error('File not found.');};
    await sync.check();
    assert.doesNotMatch(state.text,/Synced/);
    assert.match(state.text,/Files/);
    if(row?.status==='conflict')assert.match(state.text,/conflicts/);
  }
});

test('offline, account error and retry use the mirror status only while pending',async()=>{
  const {track,state,sync,events,context}=fixture();
  track();
  state.online=false;
  events.dispatchEvent(new Event('offline'));await turn();
  assert.equal(state.text,message+' Offline. Account sync pending.');
  assert.equal(state.statuses,0);
  state.error='another path on this account failed';
  state.online=true;
  events.dispatchEvent(new Event('online'));await turn();
  assert.match(state.text,/Account sync reported an error/);
  assert.doesNotMatch(state.text,/another path/);
  assert.equal(state.statuses,1);
  context.files.status=async()=>{throw Error('Account status unavailable');};
  await sync.check();
  assert.equal(state.text,message+' Account sync pending.');
  state.row=saved;
  await sync.check();
  assert.equal(state.text,message+' Synced to your account.');
});

test('late status cannot replace a newer result for the same version',async()=>{
  const {track,state,sync,context}=fixture();
  track();
  let resolve;
  context.files.status=()=>new Promise(done=>{resolve=done;});
  const earlier=sync.check();await turn();
  state.row=saved;await sync.check();
  resolve({error:'delayed'});await earlier;
  assert.equal(state.text,message+' Synced to your account.');
});

test('edits, cancellations, save failures and a subsequent Save As invalidate older checks',async()=>{
  for(const update of ['Unsaved changes.','Save cancelled.','Could not save spreadsheet.','Save As']){
    const {track,state,sync,context}=fixture();
    track();
    let resolve;
    context.files.stat=()=>new Promise(done=>{resolve=done;});
    const earlier=sync.check();
    sync.clear();
    if(update==='Save As')track({...pending,path:'/Another.codisheet',version:'v2'});
    else state.text=update;
    resolve(saved);
    await earlier;
    assert.equal(state.text,update==='Save As'?message+' Account sync pending.':update);
  }
});

test('account change, workbook replacement, pause and disposal invalidate in-flight reads',async()=>{
  for(const scenario of ['account','current','active','dispose']){
    const {track,state,sync,context}=fixture();
    track();
    let resolve;
    context.files.stat=()=>new Promise(done=>{resolve=done;});
    const earlier=sync.check();
    if(scenario==='dispose')sync.dispose();
    else state[scenario]=false;
    resolve(saved);await earlier;
    assert.equal(state.text,message+' Account sync pending.');
  }
});

test('CSV and XLSX confirmations follow the separate export and retain safety information',async()=>{
  for(const format of ['CSV','XLSX']){
    const {track,state,sync,context}=fixture();
    const path='/Plan.'+format.toLowerCase(), result={...pending,path,version:'export'};
    const note=format==='CSV'?'1 text cell was prefixed with an apostrophe.':'Advanced formatting is not exported.';
    const text=format+' saved on this device: '+path+'. '+note;
    track(result,path,text);state.row=result;
    await sync.check(context,pending.path,Promise.resolve(saved));
    assert.equal(state.text,text+' Account sync pending.');
    state.row={...result,status:'synced'};
    await sync.check(context,pending.path,Promise.resolve(saved));
    assert.equal(state.text,text+' Synced to your account.');
    assert.deepEqual(state.reads,[path,path]);
  }
});

test('connection notifications stop after clearing the status or closing the window',async()=>{
  const {track,state,sync,events}=fixture();
  track();sync.clear();
  events.dispatchEvent(new Event('online'));await turn();
  track();sync.dispose();sync.dispose();
  events.dispatchEvent(new Event('offline'));await turn();
  assert.deepEqual(state.reads,[]);
});
