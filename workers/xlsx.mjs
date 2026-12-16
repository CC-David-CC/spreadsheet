import * as XLSX from 'xlsx';
import {calculate,formulaSheets} from '../formulas.mjs';
import {numberFormat,numeric} from '../xlsx-cells.mjs';

const MAX_CELLS=10000,MAX_SHEETS=32;
export function importWorkbook(bytes){
 const workbook=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true,cellText:false,cellDates:false,sheetStubs:true});
 if(workbook.SheetNames.length>MAX_SHEETS)throw Error('Workbook has too many sheets.');
 const date1904=!!workbook.Workbook?.WBProps?.date1904;
 let count=0;
 return workbook.SheetNames.map(name=>{
  const ws=workbook.Sheets[name];
  const range=ws['!ref']?XLSX.utils.decode_range(ws['!ref']):{e:{r:0,c:0}};
  if(range.e.r>9999||range.e.c>255||(count+=(range.e.r+1)*(range.e.c+1))>MAX_CELLS)throw Error('Workbook exceeds the 10,000-cell limit.');
  const data=[],cells=[];
  for(let r=0;r<=range.e.r;r++){
   const row=[];
   for(let c=0;c<=range.e.c;c++){
    const key=XLSX.utils.encode_cell({r,c}),cell=ws[key];
    if(cell?.t==='e'&&!cell.f)throw Error('Unsupported Excel error value at '+name+'!'+key+'.');
    const value=cell?.f?'='+cell.f:cell?.v??'';
    row.push(!cell?.f&&typeof value==='string'&&value.startsWith('=')?"'"+value:value);
    if(cell){
     const type=cell.f||cell.t==='n'||(cell.t==='z'&&cell.z&&cell.z!=='@')?'n':cell.t==='b'?'b':'s';
     const format=numberFormat(cell.z);
     if(type!=='s'||format||numeric(value)!==null)cells.push({row:r,column:c,type,format});
    }
   }
   data.push(row);
  }
  return {name,data,xlsx:{date1904,cells}};
 });
}

function excelCell(value,meta){
 if(value===''||value==null)return null;
 if(typeof value==='boolean'||meta?.type==='b'&&/^(?:true|false)$/i.test(value)){
  return {t:'b',v:String(value).toLowerCase()==='true'};
 }
 const n=numeric(value);
 // Preserve text identifiers and long digit strings. For new numeric input,
 // Excel aggregates need numbers even when the grid editor returns strings.
 if(n!==null&&(typeof value==='number'||meta?.type==='n'||
    (meta?.type!=='s'&&!/^[+-]?0\d/.test(value.trim())&&value.trim().length<=15)))return {t:'n',v:n};
 return {t:'s',v:String(value)};
}

export function exportWorkbook(sheets){
 const workbook=XLSX.utils.book_new(),context=formulaSheets(sheets);
 workbook.Workbook={WBProps:{date1904:sheets.some(s=>s.xlsx?.date1904===true)}};
 for(const sheet of sheets){
  const metadata=new Map((sheet.xlsx?.cells??[]).map(item=>[item.row+':'+item.column,item]));
  const rows=sheet.data.map((row,r)=>row.map((value,c)=>{
   const meta=metadata.get(r+':'+c);
   let cell;
   if(typeof value==='string'&&value.startsWith('=')){
    const result=calculate(sheet.data,r,c,context);
    if(result.error){
     const address=sheet.name+'!'+XLSX.utils.encode_cell({r,c});
     throw Error('Unsupported or invalid formula at '+address+'. Correct it or save a .codisheet copy. No Excel file was written.');
    }
    cell={t:'n',f:value.slice(1),v:result.value};
   }else cell=excelCell(value,meta);
   const format=numberFormat(meta?.format);
   if(cell&&format)cell.z=format;
   return cell;
  }));
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(rows),sheet.name);
 }
 return XLSX.write(workbook,{type:'array',bookType:'xlsx'});
}
