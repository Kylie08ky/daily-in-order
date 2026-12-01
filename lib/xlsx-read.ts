/**
 * Minimal read-only .xlsx reader for imports (no dependency).
 * An .xlsx file is a zip of XML parts; we read the central directory, inflate the parts we need with the
 * platform DecompressionStream, and pull cell values out of the sheet XML. Formulas are read as their cached values.
 * Cells come back as strings or numbers (numbers stay numbers, so callers can tell Excel date serials apart).
 */
export type Cell=string|number|boolean|null;
const MAX_FILE=20*1024*1024,MAX_PART=60*1024*1024;

function zipEntries(bytes:Uint8Array){
 if(bytes.length<22||bytes.length>MAX_FILE)throw Error('文件太大或不是有效的 .xlsx 文件。');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let end=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-22-65535);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
 if(end<0)throw Error('不是有效的 .xlsx 文件（无法读取压缩目录）。');
 const count=view.getUint16(end+10,true);let p=view.getUint32(end+16,true);
 const entries=new Map<string,{method:number;size:number;offset:number}>();
 const decoder=new TextDecoder();
 for(let n=0;n<count;n++){
  if(p+46>bytes.length||view.getUint32(p,true)!==0x02014b50)throw Error('不是有效的 .xlsx 文件（压缩目录损坏）。');
  const method=view.getUint16(p+10,true),size=view.getUint32(p+20,true),nameLen=view.getUint16(p+28,true),extra=view.getUint16(p+30,true),comment=view.getUint16(p+32,true),offset=view.getUint32(p+42,true);
  entries.set(decoder.decode(bytes.subarray(p+46,p+46+nameLen)),{method,size,offset});
  p+=46+nameLen+extra+comment;
 }
 return entries;
}

async function readPart(bytes:Uint8Array,entries:ReturnType<typeof zipEntries>,name:string):Promise<string|null>{
 const e=entries.get(name);if(!e)return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(e.offset,true)!==0x04034b50)throw Error('不是有效的 .xlsx 文件（文件头损坏）。');
 const start=e.offset+30+view.getUint16(e.offset+26,true)+view.getUint16(e.offset+28,true),raw=bytes.subarray(start,start+e.size);
 let data:Uint8Array;
 if(e.method===0)data=raw;
 else if(e.method===8){
  const stream=new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  data=new Uint8Array(await new Response(stream).arrayBuffer());
 }else throw Error('不支持这个 .xlsx 的压缩方式。');
 if(data.length>MAX_PART)throw Error('表格太大，请分月导出后再导入。');
 return new TextDecoder().decode(data);
}

const entity=(s:string)=>s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,e:string)=>e[0]==='#'?String.fromCodePoint(e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):Number(e.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"} as Record<string,string>)[e.toLowerCase()]);
const attrs=(s:string)=>{const out:Record<string,string>={};for(const m of s.matchAll(/([\w:]+)\s*=\s*("([^"]*)"|'([^']*)')/g))out[m[1]]=entity(m[3]??m[4]);return out;};
/** All <t> text inside a fragment (rich text runs are joined; phonetic hints are dropped). */
const texts=(s:string)=>[...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g,'').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map(m=>entity(m[1]||'')).join('');
const colIndex=(ref:string)=>{const letters=/^[A-Z]+/i.exec(ref)?.[0].toUpperCase()||'';let n=0;for(const c of letters)n=n*26+c.charCodeAt(0)-64;return n-1;};

/** Reads one worksheet (by name, else the first) as rows of cells. */
export async function readXlsxSheet(bytes:Uint8Array,preferName?:string):Promise<{sheet:string;rows:Cell[][]}>{
 const entries=zipEntries(bytes);
 const workbook=await readPart(bytes,entries,'xl/workbook.xml');if(!workbook)throw Error('不是有效的 .xlsx 文件（缺少工作簿）。');
 const sheets=[...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)].map(m=>attrs(m[1]));
 if(!sheets.length)throw Error('表格里没有工作表。');
 const chosen=sheets.find(x=>x.name===preferName)||sheets[0];
 const rels=await readPart(bytes,entries,'xl/_rels/workbook.xml.rels')||'';
 const rel=[...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map(m=>attrs(m[1])).find(r=>r.Id===chosen['r:id']);
 let target=rel?.Target||'worksheets/sheet1.xml';
 target=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
 const xml=await readPart(bytes,entries,target);if(!xml)throw Error('找不到工作表「'+chosen.name+'」。');
 const sharedXml=await readPart(bytes,entries,'xl/sharedStrings.xml');
 const shared=sharedXml?[...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map(m=>texts(m[1]||'')):[];
 const rows:Cell[][]=[];
 for(const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
  const r=attrs(rm[1]),index=r.r?Number(r.r)-1:rows.length,row:Cell[]=[];
  let next=0;
  for(const cm of (rm[2]||'').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const a=attrs(cm[1]),body=cm[2]||'',col=a.r?colIndex(a.r):next;next=col+1;
   const v=/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
   let value:Cell=null;
   if(a.t==='s')value=v===undefined?null:shared[Number(v)]??null;
   else if(a.t==='inlineStr')value=texts(body);
   else if(a.t==='str'||a.t==='e')value=v===undefined?null:entity(v);
   else if(a.t==='b')value=v==='1';
   else if(v!==undefined&&v!==''){const n=Number(v);value=Number.isFinite(n)?n:entity(v);}
   row[col]=value;
  }
  for(let i=0;i<row.length;i++)if(row[i]===undefined)row[i]=null;
  while(rows.length<index)rows.push([]);
  rows[index]=row;
 }
 return {sheet:chosen.name,rows};
}
