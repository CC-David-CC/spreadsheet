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
