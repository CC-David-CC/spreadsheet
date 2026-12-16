import {importWorkbook,exportWorkbook} from './xlsx.mjs';
import {parseCSV} from './csv.mjs';
import {sheetToCSVWithReport} from '../csv-export.mjs';
self.onmessage=event=>{const {id,operation,bytes,sheets,data,protect}=event.data;try{
 if(operation==='export-csv'){self.postMessage({id,result:sheetToCSVWithReport(sheets?.[event.data.index]?.data??data,{protect:protect!==false,sheets})});
 }else if(operation==='import-csv'||operation==='import-tsv'){self.postMessage({id,result:parseCSV(bytes,{delimiter:operation==='import-tsv'?'\t':','})});
 }else if(operation==='import'){
  self.postMessage({id,result:importWorkbook(bytes)});
 }else if(operation==='export'){
  const output=exportWorkbook(sheets);
  self.postMessage({id,result:output},[output]);
 }else throw Error('Unsupported conversion.');
 }catch(error){self.postMessage({id,error:error.message||'Spreadsheet conversion failed.'});}};
