import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesWorkbook,workbookContext,writeBound} from '../../workbook-binding.mjs';

const path='/Budget.codisheet',owner='tab-owner',digest='a'.repeat(64);
const prior={version:digest,sha256:digest,acceptedRevision:crypto.randomUUID()+'.1'};
const storage='temporary';
test('temporary selection retains content and storage identity',()=>{
  const launch=workbookContext({storage},path,owner,prior);
  assert.deepEqual(launch,{version:1,storage,path,owner,sha256:digest,acceptedRevision:prior.acceptedRevision});
  assert.ok(Object.isFrozen(launch));
  assert.ok(matchesWorkbook({storage},prior,{...prior}));
  for(const current of [null,{...prior,version:'b'.repeat(64)},{...prior,acceptedRevision:undefined},
    {...prior,acceptedRevision:crypto.randomUUID()+'.1'}]){
    assert.equal(matchesWorkbook({storage},prior,current),false);
  }
  assert.equal(matchesWorkbook({storage},{version:digest},{version:digest}),false);
});
test('only an explicit new destination uses create-only semantics',()=>{
  const writes=[],context={storage,files:{write:(...args)=>writes.push(args)}};
  const signal=new AbortController().signal;
  for(const binding of [null,{},undefined,{version:digest}])
    assert.throws(()=>writeBound(context,path,'one',binding,signal),/new filename/);
  writeBound(context,path,'one',prior,signal);
  writeBound(context,'/New.codisheet','two',{version:null},signal);
  assert.deepEqual(writes,[
    [path,'one',digest,{signal,previousRevision:prior.acceptedRevision}],
    ['/New.codisheet','two',null,{signal}]
  ]);
});
test('the account mirror keeps its own local version separate',()=>{
  const account={storage:'mirror',files:{write:(...args)=>args}};
  const binding={version:'local-id'},signal=new AbortController().signal;
  assert.deepEqual(workbookContext(account,path,owner,binding),{version:1,storage:'mirror',path,owner});
  assert.ok(matchesWorkbook(account,binding,binding));
  assert.equal(matchesWorkbook(account,binding,{version:'other'}),false);
  assert.deepEqual(writeBound(account,path,'draft',binding,signal),[path,'draft','local-id',{signal}]);
});
