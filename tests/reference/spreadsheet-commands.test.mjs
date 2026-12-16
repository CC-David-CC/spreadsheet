import test from 'node:test';
import assert from 'node:assert/strict';
import {readCell} from '../../cell-display.mjs';
import {freshCsvPath} from '../../csv-destination.mjs';

test('model reads include address, current formula display and errors',()=>{
 const data=[['2','3','=SUM(A1:B1)','=1/3','=1/0']];
 assert.deepEqual(readCell(data,0,2,false),{value:'=SUM(A1:B1)',display:'5',address:'C1',error:null,truncated:false});
 data[0][0]='12';
 assert.equal(readCell(data,0,2,false).display,'15');
 assert.equal(readCell(data,0,3,false).display,'0.333333333333');
 assert.equal(readCell(data,0,3,true).display,String(1/3));
 assert.equal(readCell(data,0,4,true).error,'#ERROR!');
 assert.equal(readCell(data,0,4,true).display,'#ERROR!');
 assert.equal(readCell(data,12,26,false).address,'AA13');
 const long=readCell([['a'.repeat(4095)+'🍋']],0,0,false);
 assert.equal(long.value.length,4095);
 assert.equal(long.display,'a'.repeat(256)+'…');
 assert.equal(long.truncated,true);
});

test('fresh defaults skip imported source, collisions and conflicted copies',async()=>{
 const attempts=[];
 const context={path:p=>p,valid:()=>true,files:{stat:async p=>{
  attempts.push(p);
  if(p==='/x-export.csv')return {status:'conflict'};
  throw Error('File not found.');
 }}};
 assert.equal(await freshCsvPath(context,'/x.csv','/x.CSV',()=>true),'/x-export-2.csv');
 assert.deepEqual(attempts,['/x-export.csv','/x-export-2.csv']);
 assert.equal(await freshCsvPath(context,'/x.csv',null,()=>true),'/x.csv');
 context.files.stat=async()=>{throw Error('Access denied.');};
 await assert.rejects(freshCsvPath(context,'/x.csv',null,()=>true),/Access denied/);
 context.valid=()=>false;
 assert.equal(await freshCsvPath(context,'/x.csv',null,()=>true),null);
});
