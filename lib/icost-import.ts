import type {State} from './model.ts';
import {matchBills} from './bill-match.ts';
import type {Cell} from './xlsx-read.ts';
import {currencies,currencyNames,currencyScale,type Currency} from './finance-currency.ts';

/**
 * iCost export (.xlsx, sheet「收支账单」) → preview and import plan.
 * Nothing here writes: the finance page shows the preview, the user matches accounts, and one
 * `finance.import` command writes the whole batch (see finance-import-commands.ts).
 */
export const ICOST_SHEET='收支账单';
export type IcostType='expense'|'income'|'transfer';
export type IcostRow={line:number;key:string;datetime:string;date:string;type:IcostType;cents:number;currency:Currency;category:string;title:string;note:string;from:string;to:string;extras:string[]};
/** `message` is a template ({0}, {1}…) so the UI can translate it; `issueText` fills it in Chinese. */
export type IcostIssue={line:number;message:string;args?:string[]};
export const fill=(message:string,args:string[]=[])=>message.replace(/\{(\d+)\}/g,(_,i:string)=>args[+i]??'');
export const issueText=(i:Pick<IcostIssue,'message'|'args'>)=>fill(i.message,i.args);
export type AccountKind='personal'|'blocked'|'external';
export type AccountDecision={name:string;action:'match';id:string}|{name:string;action:'create';id:string;currency:Currency;kind:AccountKind;opening:number|null;asOf:string};

const typeNames:Record<string,IcostType>={'支出':'expense','收入':'income','转账':'transfer'};
const clip=(s:string,n:number)=>Array.from(s).slice(0,n).join('');
const str=(c:Cell|undefined)=>c===null||c===undefined?'':String(c).trim();
const pad=(n:number|string,w=2)=>String(n).padStart(w,'0');

/** Small stable string hash (cyrb53), so the dedupe key stays short and never contains the note itself. */
function hash(text:string){
 let h1=0xdeadbeef,h2=0x41c6ce57;
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677);}
 h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
 h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
 return (4294967296*(2097151&h2)+(h1>>>0)).toString(16).padStart(14,'0');
}

const berlin=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
/**
 * The row's date and time as Europe/Berlin wall time.
 * Excel serials and plain "2026-11-03 12:30" texts carry no zone and are already local (Berlin) time;
 * texts with an explicit zone ("…Z", "+08:00") are converted to Berlin first. Only the date part is stored.
 */
export function berlinDateTime(cell:Cell):{datetime:string;date:string}|null{
 if(typeof cell==='number'){
  if(!(cell>20000&&cell<80000))return null;// Excel serial days since 1899-12-30
  const d=new Date(Math.round((cell-25569)*86400)*1000),iso=d.toISOString();
  return {datetime:iso.slice(0,10)+' '+iso.slice(11,19),date:iso.slice(0,10)};
 }
 const text=str(cell).replace(/年|月/g,'-').replace(/日/,'').replace(/\s+/g,' ');
 const m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(text);
 if(!m)return null;
 const [,y,mo,d,h='0',mi='0',sec='0',zone]=m;
 if(zone){
  const off=zone.toUpperCase()==='Z'?0:(zone[0]==='-'?-1:1)*(Number(zone.slice(1,3))*60+Number(zone.slice(-2)));
  const utc=Date.UTC(+y,+mo-1,+d,+h,+mi,+sec)-off*60000;if(isNaN(utc))return null;
  const local=berlin.format(new Date(utc));return {datetime:local,date:local.slice(0,10)};
 }
 const date=`${y}-${pad(mo)}-${pad(d)}`,check=new Date(date+'T12:00:00Z');
 if(isNaN(check.valueOf())||check.toISOString().slice(0,10)!==date||+h>23||+mi>59||+sec>59)return null;
 return {datetime:`${date} ${pad(h)}:${pad(mi)}:${pad(sec)}`,date};
}

function currencyOf(cell:Cell,fallback:Currency):Currency|null{
 const v=str(cell);if(!v)return fallback;
 const code=v.toUpperCase();
 if((currencies as readonly string[]).includes(code))return code as Currency;
 if(code==='RMB'||v==='元')return 'CNY';
 return (Object.entries(currencyNames).find(([,n])=>n===v)?.[0] as Currency|undefined)??null;
}
function amountOf(cell:Cell){
 if(typeof cell==='number')return cell;
 const v=str(cell).replace(/[\s,¥￥€$£]/g,'').replace(/^[−–]/,'-');
 return /^[+-]?\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
}

/** Reads the iCost sheet rows. Rows that cannot be imported are listed as issues and left out. */
export function parseIcost(table:Cell[][],fallback:Currency='EUR'):{rows:IcostRow[];issues:IcostIssue[]}{
 const headerAt=table.findIndex(r=>r.some(c=>str(c)==='日期')&&r.some(c=>str(c)==='类型')&&r.some(c=>str(c)==='金额'));
 if(headerAt<0)throw Error('没有找到 iCost 表头（日期、类型、金额），请确认是 iCost 导出的「收支账单」。');
 const head=table[headerAt].map(str),col=(name:string)=>head.indexOf(name);
 const at=(r:Cell[],name:string)=>{const i=col(name);return i<0?null:r[i]??null;};
 const rows:IcostRow[]=[],issues:IcostIssue[]=[],seen=new Map<string,number>();
 table.slice(headerAt+1).forEach((r,i)=>{
  const line=headerAt+i+2;
  if(!r.some(c=>str(c)!==''))return;
  const typeName=str(at(r,'类型')),type=typeNames[typeName];
  if(!type)return void issues.push({line,...(typeName?{message:'暂不支持「{0}」类型，已跳过',args:[typeName]}:{message:'缺少类型，已跳过'})});
  const when=berlinDateTime(at(r,'日期'));if(!when)return void issues.push({line,message:'日期无法识别，已跳过'});
  const raw=amountOf(at(r,'金额')),currency=currencyOf(at(r,'货币'),fallback);
  if(!currency)return void issues.push({line,message:'货币「{0}」暂不支持，已跳过',args:[str(at(r,'货币'))]});
  const cents=Math.round(Math.abs(raw)*currencyScale(currency));
  if(!Number.isFinite(raw)||cents<=0)return void issues.push({line,message:'金额为空或为 0，已跳过'});
  if(cents>1000000000)return void issues.push({line,message:'金额超出可记录范围，已跳过'});
  const a1=clip(str(at(r,'账户1')),160),a2=clip(str(at(r,'账户2')),160),c1=str(at(r,'一级分类')),c2=str(at(r,'二级分类')),remark=str(at(r,'备注'));
  if(type==='transfer'&&(!a1||!a2))return void issues.push({line,message:'转账缺少转出或转入账户，已跳过'});
  if(type==='transfer'&&a1===a2)return void issues.push({line,message:'转出和转入是同一个账户，已跳过'});
  const extras=(['退款','优惠','手续费'] as const).map(name=>{const v=at(r,name),n=amountOf(v);return str(v)&&!(Number.isFinite(n)&&n===0)?`${name} ${str(v)}`:'';}).filter(Boolean);
  // Same row content twice in one file stays two rows (#2…), and re-importing the file gives the same keys.
  const base=[when.datetime,String(raw),a1,a2,remark].join('\u0001'),n=(seen.get(base)||0)+1;seen.set(base,n);
  rows.push({line,key:'icost:'+hash(base)+(n>1?'-'+n:''),datetime:when.datetime,date:when.date,type,cents,currency,
   category:clip([c1,c2].filter(Boolean).join('／')||'其他',40),
   title:clip(remark||c2||c1||(type==='expense'?'支出':type==='income'?'收入':'转账'),160),
   note:Array.from(remark).length>160?clip(remark,4000):'',
   from:type==='income'?'':a1,to:type==='income'?a1:type==='transfer'?a2:'',extras});
 });
 return {rows,issues};
}

/** Account names in the file, in order of first appearance. */
export const icostAccounts=(rows:IcostRow[])=>[...new Set(rows.flatMap(r=>[r.from,r.to]).filter(Boolean))];

/** Keys of live transactions already imported, so re-imports skip them. */
export const importedKeys=(s:State)=>new Set(s.life.transactions.filter(t=>!t.deletedAt&&t.importKey).map(t=>t.importKey!));

export function icostPreview(s:State,rows:IcostRow[]){
 const keys=importedKeys(s),fresh=rows.filter(r=>!keys.has(r.key)),dates=rows.map(r=>r.date).sort();
 const accounts=icostAccounts(rows).map(name=>{
  const totals:Partial<Record<Currency,number>>={};let count=0;
  for(const r of rows){
   const sign=r.from===name?-1:r.to===name?1:0;if(!sign)continue;
   count++;totals[r.currency]=(totals[r.currency]||0)+sign*r.cents;
  }
  return {name,count,totals};
 });
 return {
  count:rows.length,existing:rows.length-fresh.length,
  byType:{expense:rows.filter(r=>r.type==='expense').length,income:rows.filter(r=>r.type==='income').length,transfer:rows.filter(r=>r.type==='transfer').length},
  from:dates[0]||'',to:dates.at(-1)||'',currencies:[...new Set(rows.map(r=>r.currency))],accounts,
  extras:rows.filter(r=>r.extras.length),
 };
}

/** Default choice per account name: the remembered match, else a live account with the same name, else a new account. */
export function suggestAccount(s:State,rows:IcostRow[],name:string,newId:()=>string):AccountDecision{
 const live=s.life.accounts.filter(a=>!a.deletedAt);
 const remembered=s.life.preferences.importAccounts['icost:'+name],match=live.find(a=>a.id===remembered)||live.find(a=>a.name===name);
 return match?{name,action:'match',id:match.id}:newAccount(s,rows,name,newId);
}
/** A new account for this name: the currency most of its rows use, available funds, opening date = its first row. */
export function newAccount(s:State,rows:IcostRow[],name:string,newId:()=>string):AccountDecision{
 const used=rows.filter(r=>r.from===name||r.to===name),count=new Map<Currency,number>();
 for(const r of used)count.set(r.currency,(count.get(r.currency)||0)+1);
 const currency=[...count].sort((a,b)=>b[1]-a[1])[0]?.[0]||s.life.preferences.financeCurrency;
 return {name,action:'create',id:newId(),currency,kind:'personal',opening:null,asOf:used.map(r=>r.date).sort()[0]||''};
}

type Acct={id:string;name:string;currency:Currency;kind:AccountKind};
/**
 * Transaction kind after matching. Transfers depend on the two accounts:
 * frozen → available is a release; paid-by-others → own account is "他人代付转入" (funded: the own balance grows,
 * but it is neither income nor own spending, so money later spent from that account counts as spending once).
 */
export const importKind=(type:IcostType,from?:Acct,to?:Acct)=>type!=='transfer'?type
 :from?.kind==='external'&&to&&to.kind!=='external'?'funded' as const
 :from?.kind==='blocked'&&to?.kind==='personal'?'release' as const:'transfer' as const;
/** Why a row cannot be written with these accounts (null when it can). Shared by the preview and the command. */
export function rowProblem(r:Pick<IcostRow,'type'|'currency'>,from?:Acct,to?:Acct):{message:string;args:string[]}|null{
 if(from&&to&&from.id===to.id)return {message:'转出和转入匹配到了同一个账户「{0}」，已跳过',args:[from.name]};
 for(const a of [from,to])if(a&&a.currency!==r.currency)return {message:'币种与账户「{0}」不一致（文件 {1}，账户 {2}），已跳过',args:[a.name,r.currency,a.currency]};
 if(to?.kind==='external')return {message:'「{0}」是他人代付账户，不能收款或转入，已跳过',args:[to.name]};
 return null;
}

/** Applies the account decisions to the preview: which rows will be written, which are already there, which cannot be written. */
export function icostPlan(s:State,rows:IcostRow[],decisions:AccountDecision[]){
 const keys=importedKeys(s),byName=new Map(decisions.map(d=>[d.name,d]));
 const resolve=(name:string):Acct|undefined=>{
  const d=byName.get(name);if(!name||!d)return undefined;
  if(d.action==='create')return {id:d.id,name,currency:d.currency,kind:d.kind};
  const a=s.life.accounts.find(x=>x.id===d.id&&!x.deletedAt);return a?{id:a.id,name:a.name,currency:a.currency,kind:a.kind}:undefined;
 };
 const write:IcostRow[]=[],problems:IcostIssue[]=[];let existing=0;
 for(const r of rows){
  if(keys.has(r.key)){existing++;continue;}
  const from=resolve(r.from),to=resolve(r.to);
  if(r.from&&!from||r.to&&!to){problems.push({line:r.line,message:'请先为这笔的账户选择匹配或新建'});continue;}
  const problem=rowProblem(r,from,to);if(problem){problems.push({line:r.line,...problem});continue;}
  write.push(r);
 }
 const used=new Set(write.flatMap(r=>[r.from,r.to]).filter(Boolean));
 // Expenses from an existing account that pay a fixed bill period (same account, ±3 days, ±10%); new accounts have no bills.
 const charges=write.flatMap(r=>{const from=resolve(r.from),d=byName.get(r.from);return r.type==='expense'&&from&&d?.action==='match'?[{row:r,date:r.date,cents:r.cents,fromId:from.id}]:[];});
 const bills=matchBills(s,charges).map(({charge,period})=>({key:charge.row.key,line:charge.row.line,title:charge.row.title,date:charge.row.date,cents:charge.row.cents,currency:charge.row.currency,
  bill:period.key,name:period.bill.name,due:period.date,expected:period.bill.cents!}));
 return {write,existing,problems,bills,creates:decisions.filter(d=>d.action==='create'&&used.has(d.name)).length,
  releases:write.filter(r=>importKind(r.type,resolve(r.from),resolve(r.to))==='release').length,
  funded:write.filter(r=>importKind(r.type,resolve(r.from),resolve(r.to))==='funded').length};
}
