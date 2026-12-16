import {formatted} from './xlsx-cells.mjs';
import {calculate} from './formulas.mjs';

export function address(column,row){
 let letters='';
 for(let n=column+1;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;
 return letters+(row+1);
}

// Resolve from the live worksheet model even before the scheduled repaint.
export function formulaDisplay(data,row,column,fullPrecision,sheets,metadata){
 const result=calculate(data,row,column,sheets);
 const error=result.error??null,exact=error??String(result.value);
 return {error,exact,display:error??formatted(result.value,metadata,fullPrecision?exact:String(Number(result.value.toPrecision(12))))};
}

export function readCell(data,row,column,fullPrecision,sheets,metadata){
 const text=String(data[row]?.[column]??'');
 let value=text.slice(0,4096);
 if(/[\uD800-\uDBFF]$/.test(value))value=value.slice(0,-1);
 const truncated=value.length!==text.length;
 const {display,error}=text.startsWith('=')?formulaDisplay(data,row,column,fullPrecision,sheets,metadata):
  {display:truncated?Array.from(text.slice(0,512)).slice(0,256).join('')+'…':formatted(text,metadata,text),error:null};
 return {address:address(column,row),value,truncated,display,error};
}
