// Deliberately small arithmetic parser: workbook contents never become JavaScript.
export function calculate(data, row, col, sheets=[{data}]) {
 const active=new Set(); let steps=0;
 const fail=()=>{throw Error('Invalid formula');};
 const finite=n=>{if(!Number.isFinite(n))fail();return n;};
 // Neumaier summation retains small terms when large positive and negative
 // measurements cancel. It remains floating-point and rejects overflow.
 const sum=values=>{let total=0,correction=0;for(const value of values){const next=finite(total+value);correction=finite(correction+(Math.abs(total)>=Math.abs(value)?(total-next)+value:(value-next)+total));total=next;}return finite(total+correction);};
 const decimal=text=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text.trim());
 const cell=(r,c,index)=>{if(++steps>20000||r<0||c<0||r>9999||c>9999)fail();const key=index+':'+r+':'+c;if(active.size>=128||active.has(key))fail();const value=sheets[index].data[r]?.[c]??'';if(typeof value==='string'&&value.startsWith('=')){active.add(key);try{return parse(value.slice(1),index);}finally{active.delete(key);}}if(value===''||value===null)return 0;if(typeof value==='string'&&!decimal(value))fail();const n=Number(value);if(!Number.isFinite(n))fail();return n;};
 // Jspreadsheet stores typed numbers as strings. Aggregate ranges ignore
 // blanks and nonnumeric labels but accept decimal numeric strings.
 const aggregateCell=(r,c,index)=>{if(++steps>20000||r<0||c<0||r>9999||c>9999)fail();const value=sheets[index].data[r]?.[c];if(value===undefined||value===null||value===''||typeof value==='boolean')return null;if(typeof value==='string'&&!value.startsWith('=')){if(sheets[index].isText?.(r,c)||!decimal(value))return null;if(!Number.isFinite(Number(value)))fail();}return cell(r,c,index);};
 // Resolve only in-workbook A1 references. Never follow links, evaluate
 // names as expressions or consult a sheet outside the supplied snapshot.
 const cellPattern=/^(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!)?\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,4})$/;
 const reference=(token,index)=>{
  const match=cellPattern.exec(token);if(!match)fail();
  const name=match[1]?.replaceAll("''","'")??match[2];
  if(name!==undefined){
   index=sheets.findIndex(s=>s.name?.toLowerCase()===name.toLowerCase());
   if(index<0)fail();
  }
  let c=0;for(const ch of match[3].toUpperCase())c=c*26+ch.charCodeAt(0)-64;
  return [Number(match[4])-1,c-1,index];
 };
 function parse(input,index){
  if(input.length>1024)fail();
  const tokens=input.match(/\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|(?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?\$?[A-Za-z]{1,3}\$?[0-9]+|[A-Za-z]+|[()+\-*/^,:]/g)||[];
  if(tokens.join('')!==input)fail();
  const t=tokens.filter(x=>!/^\s+$/.test(x));
  let i=0,depth=0;const peek=()=>t[i],take=x=>peek()===x?(i++,true):false;
 const expression=()=>{if(++depth>64)fail();let v=term();while(peek()==='+'||peek()==='-'){const op=t[i++],n=term();v=finite(op==='+'?v+n:v-n);}depth--;return v;};
 const term=()=>{let v=unary();while(peek()==='*'||peek()==='/'){const op=t[i++],n=unary();v=finite(op==='*'?v*n:v/n);}return v;};
 // Mathematical precedence: powers bind more tightly than a leading sign,
 // and are right-associative. The exponent may itself have a leading sign.
 const power=()=>{let v=atom();if(take('^'))v=finite(Math.pow(v,unary()));return v;};
 const unary=()=>{if(take('+'))return unary();if(take('-'))return -unary();return power();};
 const atom=()=>{if(take('(')){const v=expression();if(!take(')'))fail();return v;}const token=t[i++];if(!token)fail();if(/^(?:\d|\.)/.test(token))return finite(Number(token));if(cellPattern.test(token))return cell(...reference(token,index));if(!/^[A-Za-z]+$/.test(token)||!take('('))fail();const name=token.toUpperCase();if(name==='PI'){if(!take(')'))fail();return Math.PI;}const tangent=x=>{if(Number.isSafeInteger(x/Math.PI-0.5))fail();return Math.tan(x);};const unaryFunctions={ABS:Math.abs,SQRT:Math.sqrt,SIN:Math.sin,COS:Math.cos,TAN:tangent};if(Object.hasOwn(unaryFunctions,name)){const value=expression();if(!take(')'))fail();return finite(unaryFunctions[name](value));}if(!['SUM','AVERAGE','MIN','MAX','COUNT'].includes(name))fail();const values=[];if(!take(')')){do{if(cellPattern.test(peek()||'')&&t[i+1]===':'){const [r1,c1,sheet]=reference(t[i],index);const [r2,c2,other]=reference(t[i+2]||'',sheet);if(sheet!==other)fail();i+=3;const size=(Math.abs(r2-r1)+1)*(Math.abs(c2-c1)+1);if(size>10000)fail();for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++){const value=aggregateCell(r,c,sheet);if(value!==null)values.push(value);}}else if(cellPattern.test(peek()||'')&&(t[i+1]===','||t[i+1]===')')){const value=aggregateCell(...reference(t[i++],index));if(value!==null)values.push(value);}else values.push(expression());}while(take(','));if(!take(')'))fail();}if(name==='COUNT')return values.length;if(name==='SUM')return sum(values);if(!values.length){if(name==='AVERAGE')fail();return 0;}if(name==='AVERAGE')return sum(values)/values.length;return name==='MIN'?Math.min(...values):Math.max(...values);};
 const result=expression();if(i!==t.length||!Number.isFinite(result))fail();return result;}
 try{return {value:cell(row,col,sheets.findIndex(s=>s.data===data))};}catch{return {error:'#ERROR!'};}
}

// Explicit Excel text cells remain text even if their contents look like
// numbers. Ordinary editor input retains the existing decimal-string rules.
export function formulaSheets(sheets){
 return sheets?.map(sheet=>{
  const text=new Set((sheet.xlsx?.cells??[]).filter(cell=>cell.type==='s').map(cell=>cell.row+':'+cell.column));
  return {...sheet,isText:(r,c)=>text.has(r+':'+c)};
 });
}
