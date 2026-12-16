import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatted,typedInput,inputRejection} from '../../xlsx-cells.mjs';

const price={type:'n',format:'"$"#,##0.00'};
const rate={type:'n',format:'0.00%'};
const date={type:'n',format:'yyyy-mm-dd'};

test('typed prices and percentages normalize only when the Excel format matches',()=>{
 for(const [input,metadata,number] of [
  ['3.50',price,3.5],['$13.50',price,13.5],['-$13.50',price,-13.5],
  ['$-0.50',price,-0.5],['$0',price,0],['$13.50',{type:'n',format:'[$$-409]#,##0.00'},13.5],
  ['€1.25',{type:'n',format:'€0.00'},1.25],['15%',rate,0.15],[' 15 % ',rate,0.15],
  ['0.15',rate,0.15],['-0.5%',rate,-0.005],['0%',rate,0],['100%',rate,1],
  ['29%',rate,0.29],['3.50',{type:'n'},3.5]
 ])assert.equal(typedInput(input,metadata),number,input);
 assert.equal(formatted(typedInput('15%',rate),rate,'fallback'),'15.00%');
 assert.equal(formatted(typedInput('$13.50',price),price,'fallback'),'$13.50');
});

test('calendar input validates Gregorian dates and both Excel date systems in UTC',()=>{
 for(const [raw,serial] of [['1900-01-01',1],['1900-02-28',59],['1900-03-01',61],['2024-02-29',45351],['2026-12-16',46372]]){
  assert.equal(typedInput(raw,date),serial);
  assert.equal(formatted(serial,date,'fallback'),raw);
 }
 const later={...date,date1904:true};
 assert.equal(typedInput('1904-01-01',later),0);
 assert.equal(typedInput('2026-12-16',later),46372-1462);
 assert.throws(()=>typedInput('1903-12-31',later),/YYYY-MM-DD/);
 assert.equal(typedInput('46372',date),46372);
 for(const input of ['1900-02-29','2026-02-29','2026-04-31','2026-13-07','2025-12-00','03/04/2026','16.12.2026','2025-1-02']){
  assert.throws(()=>typedInput(input,date),/YYYY-MM-DD/,input);
 }
});

test('reject ambiguous grouping, invalid symbols, overflow and malformed amounts',()=>{
 for(const input of ['1,234','1,20','-$-3','$-','1 200.00','1.200,00','$ 1,200.30','€12','15%','12.3.4','USD$4','(13.50)','--9','1e999','1e-999','1234567890123456']){
  assert.throws(()=>typedInput(input,price),/decimal point|significant digits/,input);
 }
 for(const input of ['3,50%','3%%','%','15% extra','$3','Infinity','NaN'])assert.throws(()=>typedInput(input,rate),/15%/);
 assert.throws(()=>typedInput('15%',{type:'n',format:'0"%"'}),/decimal point/);
});

test('text and formulas bypass normalization, including literal percent and date labels',()=>{
 for(const input of ['=Rates!$B$2',"'=1*2","'$13.50","'15%","'03/04/2026",'Pending','N/A','']){
  assert.equal(typedInput(input,price),input);
 }
 for(const metadata of [null,undefined,{type:'s',format:'0%'},{type:'b'}]){
  for(const input of ['001','3.50','$13.50','15%','2026-12-16'])assert.equal(typedInput(input,metadata),input);
 }
});

test('only recognized input failures return fixed public corrections',()=>{
 for(const [metadata,raw,code,error] of [
  [date,'2026-02-29','invalid_date','Cell unchanged. Use a real date in YYYY-MM-DD format.'],
  [rate,'15%%','invalid_percent','Cell unchanged. Use a percentage such as 15% or 0.15.'],
  [price,'$1,50','invalid_currency','Cell unchanged. Use an amount such as 13.50 without grouping.'],
  [{type:'n'},'1,50','invalid_number','Cell unchanged. Use a number such as 3.50 without grouping.'],
  [price,'1234567890123456','number_precision','Cell unchanged. Use up to 15 significant digits within Excel range.']
 ]){
  assert.throws(()=>typedInput(raw,metadata),cause=>{
   cause.message='Private sheet details';
   assert.deepEqual(inputRejection(cause,38),{status:'rejected',code,error,revision:38});
   return true;
  });
 }
 const fake=Object.assign(Error('Use a real calendar date as YYYY-MM-DD or an Excel serial number.'),{code:'invalid_date'});
 assert.throws(()=>inputRejection(fake,38),error=>error===fake);
});
