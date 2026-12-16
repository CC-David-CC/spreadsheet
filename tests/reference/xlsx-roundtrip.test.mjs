import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {calculate,formulaSheets} from '../../formulas.mjs';
import {formatted} from '../../xlsx-cells.mjs';
import {sheetToCSVWithReport} from '../../csv-export.mjs';
import {parseCSV} from '../../workers/csv.mjs';
import {exportWorkbook,importWorkbook} from '../../workers/xlsx.mjs';
import {freshExportPath} from '../../csv-destination.mjs';

test('bounded cross-sheet references support quoted names, absolute coordinates and ranges',()=>{
 const sheets=[
  {name:'Totals',data:[["=SUM('Bob''s data'!$A$1:B2)","=AVERAGE('Bob''s data'!A1:'BOB''S DATA'!B2)",'=rates!B1*10']]},
  {name:"Bob's data",data:[[2,3],[4,5]]},
  {name:'Rates',data:[[0,'=Totals!A1/100']]}
 ];
 const result=c=>calculate(sheets[0].data,0,c,sheets);
 assert.equal(result(0).value,14);
 assert.equal(result(1).value,3.5);
 assert.ok(Math.abs(result(2).value-1.4)<1e-12);
 sheets[1].data[1][0]=10;
 assert.equal(result(0).value,20);
 assert.equal(result(2).value,2);
 assert.equal(sheetToCSVWithReport(sheets[0].data,{sheets}).csv.trim(),'"20","5","2"');
 sheets[1].data[1][0]='=Totals!C1';
 assert.equal(result(2).error,'#ERROR!');
});

test('unsupported references and malicious syntax cannot become a cached result',()=>{
 for(const formula of ['=Absent!A1','=A!A1','=B!B1','=SUM(A!B1:B!B2)',"='[external.xlsx]Rates'!B2",'=DDE(1)','=HYPERLINK("https://example.invalid")','=1/0','=SUM(B!A1:A99999)']){
  const sheets=[{name:'A',data:[[formula]]},{name:'B',data:[[1,'=A!A1']]}];
  assert.equal(calculate(sheets[0].data,0,0,sheets).error,'#ERROR!',formula);
  assert.throws(()=>exportWorkbook(sheets),/invalid formula at A!A1/,formula);
 }
});

test('Excel numeric text and boolean labels stay distinct from edited numbers in totals',()=>{
 const sheets=[{name:'Sheet',data:[['004','2',true,'=SUM(A1:C1)']],xlsx:{
  cells:[{row:0,column:0,type:'s'},{row:0,column:1,type:'n',format:'0.00'}]}}];
 assert.equal(calculate(sheets[0].data,0,3,formulaSheets(sheets)).value,2);
 const first=exportWorkbook(sheets),book=XLSX.read(first,{cellNF:true});
 const out=book.Sheets.Sheet;
 assert.equal(out.A1.t,'s');assert.equal(out.A1.v,'004');
 assert.equal(out.B1.t,'n');assert.equal(out.B1.v,2);assert.equal(out.B1.z,'0.00');
 assert.equal(out.C1.t,'b');assert.equal(out.C1.v,true);
 assert.equal(out.D1.t,'n');assert.equal(out.D1.f,'SUM(A1:C1)');assert.equal(out.D1.v,2);
 const next=importWorkbook(first);
 next[0].data[0][1]='2.5';
 assert.equal(XLSX.read(exportWorkbook(next)).Sheets.Sheet.D1.v,2.5);
});

test('CSV and Excel literal leading equals text remains inert on export',()=>{
 const parsed=parseCSV(new TextEncoder().encode('=2+3,001,=DANGEROUS()'));
 const book=XLSX.read(exportWorkbook(parsed.sheets)),sheet=book.Sheets.Sheet1;
 assert.equal(sheet.A1.v,"'=2+3");assert.equal(sheet.A1.f,undefined);
 assert.equal(sheet.C1.v,"'=DANGEROUS()");assert.equal(sheet.C1.f,undefined);
 assert.equal(sheet.B1.v,'001');
 const literal=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(literal,XLSX.utils.aoa_to_sheet([['=2+3']]),'Literal');
 const data=importWorkbook(XLSX.write(literal,{type:'array',bookType:'xlsx'}));
 assert.equal(data[0].data[0][0],"'=2+3");
});

test('date systems, currency and percentage formats stay independent of raw values',()=>{
 assert.equal(formatted(46372,{format:'yyyy-mm-dd'},'raw'),'2026-12-16');
 assert.equal(formatted(1,{format:'yyyy-mm-dd',date1904:true},'raw'),'1904-01-02');
 assert.equal(formatted('0.1',{format:'0.00%'},'raw'),'10.00%');
 assert.equal(formatted('12.5',{format:'"$"#,##0.00'},'raw'),'$12.50');
 assert.equal(formatted('label',{format:'0%'},'label'),'label');
 assert.equal(formatted(1,{format:'0'.repeat(512)},'raw'),'raw');
 const sheets=[{name:'Book',data:[[1]],xlsx:{date1904:true,cells:[{row:0,column:0,type:'n',format:'yyyy-mm-dd'}]}}];
 assert.deepEqual(importWorkbook(exportWorkbook(sheets)),sheets);
});

test('inferred XLSX paths never reuse the source or an existing candidate',async()=>{
 const context={path:p=>p,valid:()=>true,files:{stat:async p=>{
  if(p==='/orders-export.xlsx')return {version:'other'};
  throw Error('File not found.');
 }}};
 assert.equal(await freshExportPath(context,'/orders.xlsx','/ORDERS.XLSX',()=>true),'/orders-export-2.xlsx');
});
