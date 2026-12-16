import {SSF} from 'xlsx';

// Keep number formats separate from raw values. Only render their output as
// text. No style markup, links or scripts from the source enter the grid.
export function numberFormat(value){
 return typeof value==='string'&&value.length>0&&value.length<=160&&!/[\x00-\x1f]/.test(value)&&value!=='General'?value:undefined;
}
export function numeric(value){
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value!=='string'||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))return null;
 const number=Number(value);
 return Number.isFinite(number)?number:null;
}
export function formatted(value,metadata,fallback){
 const fmt=numberFormat(metadata?.format),number=numeric(value);
 if(!fmt||number===null)return fallback;
 try{
  const display=SSF.format(fmt,number,{date1904:metadata.date1904===true});
  if(display&&display.length<=512)return display;
 }catch{/* Unrecognized format codes leave the exact value visible. */}
 return fallback;
}

// Grid records carry their DOM cell through row and column moves. Associating
// metadata with that cell avoids transferring a format to a newly inserted
// neighbor, including while multiple worksheets are open.
export function gridMetadata(){
 const cells=new WeakMap(),books=new WeakMap();
 function attach(sheet,metadata){
  if(!metadata||!Array.isArray(metadata.cells))return;
  const date1904=metadata.date1904===true;
  books.set(sheet,date1904);
  for(const item of metadata.cells){
   if(!item||!Number.isInteger(item.row)||!Number.isInteger(item.column)||
      item.row<0||item.column<0||!Array.isArray(sheet.options.data[item.row])||item.column>=sheet.options.data[item.row].length||
      !['n','s','b'].includes(item.type))continue;
   const td=sheet.getCell(item.column,item.row);
   if(td)cells.set(td,{type:item.type,format:numberFormat(item.format),date1904});
  }
 }
 function snapshot(sheet){
  if(!books.has(sheet))return {};
  const records=[];
  sheet.options.data.forEach((row,r)=>row?.forEach((_,c)=>{
   const metadata=cells.get(sheet.getCell(c,r));
   if(metadata)records.push({row:r,column:c,type:metadata.type,format:metadata.format});
  }));
  return {xlsx:{date1904:books.get(sheet),cells:records}};
 }
 return {attach,snapshot,get:cell=>cells.get(cell),has:sheet=>books.has(sheet)};
}

// Numeric edits use a fixed decimal point. Locale-dependent grouping and
// calendar order cannot be inferred safely from a browser or a display mask.
function isoSerial(raw,date1904){
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
 if(!match)return null;
 const [year,month,day]=match.slice(1).map(Number);
 if(year<(date1904?1904:1900)||month<1||month>12||day<1||day>31)return null;
 const time=Date.UTC(year,month-1,day);
 if(new Date(time).getUTCDate()!==day)return null;
 const epoch=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,31);
 // Excel's 1900 system reserves serial 60 for a nonexistent leap day.
 return (time-epoch)/86400000+(!date1904&&time>=Date.UTC(1900,2,1)?1:0);
}

// Only validation failures created here may be reported as definite rejections.
// Error text can include workbook details, so never return it to a command.
const validationCodes=new WeakMap();
const corrections=Object.freeze({
 invalid_date:'Cell unchanged. Use a real date in YYYY-MM-DD format.',
 invalid_currency:'Cell unchanged. Use an amount such as 13.50 without grouping.',
 invalid_percent:'Cell unchanged. Use a percentage such as 15% or 0.15.',
 invalid_number:'Cell unchanged. Use a number such as 3.50 without grouping.',
 number_precision:'Cell unchanged. Use up to 15 significant digits within Excel range.'
});
function invalidInput(code,message){
 const error=Error(message);
 validationCodes.set(error,code);
 throw error;
}
export function inputRejection(error,revision){
 const code=validationCodes.get(error);
 if(!code)throw error;
 return {status:'rejected',code,error:corrections[code],revision};
}

export function typedInput(value,metadata){
 if(metadata?.type!=='n'||typeof value!=='string'||value.startsWith('='))return value;
 const raw=value.trim();
 if(!raw||raw.startsWith("'"))return value;
 const format=numberFormat(metadata.format)??'';
 const date=SSF.is_date(format);
 const percent=!date&&/%/.test(format.replace(/"[^"]*"|\\./g,''));
 const currency=date||percent?null:format.replace(/\[\$([^\]-]*)-[^\]]+\]/g,'$1').match(/[$€£¥]/)?.[0];
 const correction=date?'Use a real calendar date as YYYY-MM-DD or an Excel serial number.':
  percent?'Use 15% or 0.15.':currency?'Use '+currency+'13.50 or 13.50.':'Use a number such as 3.50.';
 const reject=()=>invalidInput(
  date?'invalid_date':percent?'invalid_percent':currency?'invalid_currency':'invalid_number',
  correction+' Use a decimal point without grouping. Prefix text with an apostrophe.'
 );
 if(date&&/^\d{4}-/.test(raw)){
  const serial=isoSerial(raw,metadata.date1904);
  if(serial===null)reject();
  return serial;
 }
 let amount=raw,scale='';
 if(percent&&raw.endsWith('%')){
  amount=raw.slice(0,-1).trim();
  scale='e-2';
 }else if(currency){
  const sign=/^[+-]/.test(raw)?raw[0]:'';
  if(raw[sign.length]===currency){
   const rest=raw.slice(sign.length+1).trim();
   if(sign&&/^[+-]/.test(rest))reject();
   amount=sign+rest;
  }
 }
 const number=numeric(amount+scale);
 if(number!==null){
  const significant=amount.split(/[eE]/)[0].replace(/^[+-]/,'').replace('.','').replace(/^0+|0+$/g,'');
  if(significant.length>15||number===0&&significant.length)invalidInput('number_precision','Use up to 15 significant digits in Excel range, or prefix text with an apostrophe.');
  return number;
 }
 // Ordinary labels remain text. Reject date-like and currency-like entries
 // rather than copying ambiguous strings into numeric calculations.
 if(/^[\d+.,%-]|[$€£¥%]|^\(\s*[\d.]|^(?:NaN|Infinity)$/i.test(raw))reject();
 return value;
}
