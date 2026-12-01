// Fictional iCost export for tests: November 2026, 47 rows (37 expenses, 4 incomes, 6 transfers incl. one frozen → available
// and one paid-by-others → own account: family card tops up the phone account by 15 €, which later pays a 9.99 € bill).
import zlib from 'node:zlib';

export const HEADER=['日期','类型','金额','一级分类','二级分类','账户1','账户2','备注','货币','标签','账本','位置','退款','优惠','手续费','图片链接'];
export const CASH='虚构 现金',CARD='虚构 储蓄卡',FIXED='虚构 定期',FAMILY='虚构 家人代付',PHONE='虚构 话费账户';
const serial=(date,time)=>{const [h,m]=time.split(':').map(Number);return (Date.UTC(...date.split('-').map((v,i)=>i===1?v-1:+v))/86400000)+25569+(h*60+m)/1440;};

/** Rows as iCost writes them; dates alternate between Excel serials and text. */
export function november47(){
 const rows=[];
 const foods=[['餐饮','午餐'],['餐饮','晚餐'],['餐饮','咖啡'],['购物','日用品'],['交通','公交'],['餐饮','超市'],['娱乐','电影'],['学习','书籍']];
 for(let i=0;i<38;i++){
  const day=String(1+(i%30)).padStart(2,'0'),date='2026-11-'+day,time=String(8+(i%12)).padStart(2,'0')+':'+String((i*7)%60).padStart(2,'0');
  const [c1,c2]=foods[i%foods.length],from=i%9===4?FAMILY:i%3===0?CASH:CARD;
  const remark=i%5===0?'':'虚构 '+c2+' '+(i+1);// empty notes fall back to the category
  rows.push([i%2?serial(date,time):date+' '+time+':00','支出',-(3+i*1.25),c1,i%7===6?'':c2,from,'',remark,'EUR','','日常','','','','','']);
 }
 rows[10][12]='2.50';// refund
 rows[11][14]='0.35';// fee
 rows[12][7]='';rows[12][4]='';// no note, no second-level category → first-level only
 rows[36]=['2026-11-20 20:00:00','转账',15,'','',FAMILY,PHONE,'虚构 家人充话费','EUR','','日常','','','','',''];// 他人代付转入
 rows[37]=['2026-11-22 08:00:00','支出',-9.99,'通讯','话费',PHONE,'','虚构 话费','EUR','','日常','','','','',''];// spent later from the topped-up account
 rows.push(['2026-11-01 09:00:00','收入',1800,'工资','','虚构 储蓄卡','','虚构 工资','EUR','','日常','','','','','']);
 rows.push(['2026-11-10 10:00:00','收入',120,'兼职','','虚构 储蓄卡','','虚构 家教','EUR','','日常','','','','','']);
 rows.push([serial('2026-11-20','12:00'),'收入',35.5,'其他','红包','虚构 现金','','','EUR','','日常','','','','','']);
 rows.push(['2026-11-15T23:30:00Z','收入',60,'其他','退税','虚构 储蓄卡','','虚构 退税','EUR','','日常','','','','','']);// 00:30 on 11-16 in Berlin
 rows.push(['2026-11-02 18:00:00','转账',200,'','',CARD,CASH,'虚构 取现','EUR','','日常','','','','','']);
 rows.push(['2026-11-09 18:00:00','转账',100,'','',CARD,CASH,'虚构 取现','EUR','','日常','','','','','']);
 rows.push(['2026-11-16 18:00:00','转账',50,'','',CASH,CARD,'虚构 存回','EUR','','日常','','','','','']);
 rows.push(['2026-11-23 18:00:00','转账',100,'','',CARD,CASH,'虚构 取现','EUR','','日常','','','','','']);
 rows.push(['2026-11-25 09:00:00','转账',500,'','',FIXED,CARD,'虚构 定期到期','EUR','','日常','','','','','']);
 return [HEADER,...rows];
}

const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const col=i=>{let s='';i++;while(i){const r=(i-1)%26;s=String.fromCharCode(65+r)+s;i=Math.floor((i-1)/26);}return s;};

/** A real .xlsx (zip) with shared strings; `stored` writes parts uncompressed, `inline` uses inline strings. */
export function xlsx(rows,{stored=false,inline=false,sheet='收支账单'}={}){
 const shared=[],index=new Map();
 const sst=v=>{if(!index.has(v)){index.set(v,shared.length);shared.push(v);}return index.get(v);};
 const body=rows.map((r,ri)=>`<row r="${ri+1}">`+r.map((v,ci)=>{
  if(v===''||v===null||v===undefined)return '';
  const ref=col(ci)+(ri+1);
  if(typeof v==='number')return `<c r="${ref}"><v>${v}</v></c>`;
  return inline?`<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`:`<c r="${ref}" t="s"><v>${sst(String(v))}</v></c>`;
 }).join('')+'</row>').join('');
 const files={
  '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
  'xl/workbook.xml':`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="说明" sheetId="2" r:id="rId2"/><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml':'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>not this sheet</t></is></c></row></sheetData></worksheet>',
 };
 if(!inline)files['xl/sharedStrings.xml']=`<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map(s=>`<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
 const locals=[],central=[];let offset=0;
 for(const [name,text] of Object.entries(files)){
  const raw=Buffer.from(text,'utf8'),data=stored?raw:zlib.deflateRawSync(raw),nameBuf=Buffer.from(name,'utf8'),crc=zlib.crc32(raw);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(stored?0:8,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(nameBuf.length,26);
  const cen=Buffer.alloc(46);cen.writeUInt32LE(0x02014b50,0);cen.writeUInt16LE(20,4);cen.writeUInt16LE(20,6);cen.writeUInt16LE(0x800,8);cen.writeUInt16LE(stored?0:8,10);cen.writeUInt32LE(crc,16);cen.writeUInt32LE(data.length,20);cen.writeUInt32LE(raw.length,24);cen.writeUInt16LE(nameBuf.length,28);cen.writeUInt32LE(offset,42);
  locals.push(local,nameBuf,data);central.push(cen,nameBuf);offset+=30+nameBuf.length+data.length;
 }
 const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(Object.keys(files).length,8);end.writeUInt16LE(Object.keys(files).length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
 return new Uint8Array(Buffer.concat([...locals,dir,end]));
}
