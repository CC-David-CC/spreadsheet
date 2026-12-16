// An implicit destination must never replace a file. The caller writes with
// version null so a competing creator between stat and write also wins.
export async function freshCsvPath(context,preferred,source,valid){
 const stem=preferred.slice(0,-4);
 for(let n=0;n<100;n++){
  if(!valid()||!context.valid())return null;
  const candidate=n===0?preferred:context.path(stem+'-export'+(n===1?'':'-'+n)+'.csv');
  if(source&&candidate.toLowerCase()===source.toLowerCase())continue;
  try{await context.files.stat(candidate);}
  catch(error){
   if(error.message==='File not found.')return candidate;
   throw error;
  }
 }
 throw Error('Choose a new CSV filename in the path field.');
}
