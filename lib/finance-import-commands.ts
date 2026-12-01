import {z} from 'zod';
import {type State,type Command,validateState} from './model.ts';
import {accountSchema,transactionSchema,importBatchSchema} from './life-schema.ts';
import {currencySchema} from './finance-currency.ts';
import {financeBudgets} from './finance.ts';
import {importKind,rowProblem,type AccountKind} from './icost-import.ts';
import {linkBill,unlinkReminder,billPeriod,amountClose,BILL_MATCH_DAYS} from './bill-match.ts';
import {offsetDate} from './model.ts';

const id=z.string().min(1).max(100).regex(/^[\w.:-]+$/);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const decision=z.discriminatedUnion('action',[
 z.object({name:z.string().min(1).max(160),action:z.literal('match'),id}),
 z.object({name:z.string().min(1).max(160),action:z.literal('create'),id,currency:currencySchema,kind:z.enum(['personal','blocked','external']),opening:z.number().int().min(0).max(1000000000).nullable(),asOf:day}),
]);
const row=z.object({id,key:z.string().min(1).max(100),date:day,type:z.enum(['expense','income','transfer']),cents:z.number().int().positive().max(1000000000),currency:currencySchema,title:z.string().trim().min(1).max(160),category:z.string().max(40),note:z.string().max(4000).default(''),from:z.string().max(160).default(''),to:z.string().max(160).default('')});
const importPayload=z.object({batchId:id,source:z.literal('icost'),file:z.string().max(200).default(''),bucket:z.string().min(1).max(100).default('other'),accounts:z.array(decision).max(100),rows:z.array(row).max(5000),
 bills:z.array(z.object({key:z.string().min(1).max(100),bill:z.string().min(1).max(140)})).max(5000).default([])});

/**
 * finance.import: writes one iCost batch as a single operation (one sync revision, no per-row conflicts).
 * It runs against the latest cloud state, so rows whose key already exists there (an earlier import, another device,
 * a replayed command) are skipped instead of duplicated. Accounts are created only when a written row uses them.
 * finance.import.undo: moves the batch's transactions and the accounts it created to the finance trash.
 */
export function applyFinanceImport(input:State,command:Command,instant:Date):State{
 const s=structuredClone(input),now=instant.toISOString(),prefs=s.life.preferences;
 if(command.type==='finance.import'){
  const p=importPayload.parse(command.payload);
  if(prefs.importBatches.some(b=>b.id===p.batchId))return input;// replayed command
  if(p.bucket!=='other'&&!financeBudgets(s).some(b=>b.id===p.bucket))throw Error('所选预算不存在，请重新选择。');
  const decisions=new Map(p.accounts.map(d=>[d.name,d])),created=new Map<string,z.infer<typeof accountSchema>>();
  // Resolve a name without creating anything: a row is checked first, and a new account is made only for a valid row.
  type Ref={id:string;name:string;currency:z.infer<typeof currencySchema>;kind:AccountKind};
  const resolve=(name:string):Ref|undefined|null=>{
   if(!name)return undefined;
   const d=decisions.get(name);if(!d)return null;
   if(d.action==='match'){const a=s.life.accounts.find(x=>x.id===d.id&&!x.deletedAt);return a?{id:a.id,name:a.name,currency:a.currency,kind:a.kind}:null;}
   if(!created.has(name)&&s.life.accounts.some(x=>x.id===d.id))return null;// an id clash: never reuse someone else's account
   return {id:d.id,name,currency:d.currency,kind:d.kind};
  };
  const create=(name:string)=>{
   const d=decisions.get(name);if(d?.action!=='create'||created.has(name))return;
   if(s.life.accounts.filter(x=>!x.deletedAt).length>=50)throw Error('账户数量已达上限（50 个），请先归档不用的账户或改为匹配已有账户。');
   const a=accountSchema.parse({id:d.id,importId:p.batchId,name,currency:d.currency,kind:d.kind,opening:d.kind==='external'?null:d.opening,asOf:d.asOf,note:'iCost 导入'});
   s.life.accounts.push(a);created.set(name,a);
  };
  const keys=new Set(s.life.transactions.filter(t=>!t.deletedAt&&t.importKey).map(t=>t.importKey!));
  if(s.life.transactions.length+p.rows.length>30000)throw Error('流水数量将超过上限，请分批导入。');
  // Only valid rows are written; an invalid row (account missing or archived, currency mismatch, paid-by-others receiving,
  // same account on both sides, id clash) is counted as invalid and skipped, never failing the whole batch.
  let imported=0,existing=0,invalid=0;
  for(const r of p.rows){
   if(keys.has(r.key)){existing++;continue;}
   const from=resolve(r.from),to=resolve(r.to);
   if(from===null||to===null||rowProblem(r,from,to)||s.life.transactions.some(t=>t.id===r.id)){invalid++;continue;}
   if(from)create(r.from);if(to)create(r.to);
   keys.add(r.key);imported++;
   s.life.transactions.push(transactionSchema.parse({id:r.id,importId:p.batchId,importKey:r.key,date:r.date,currency:r.currency,kind:importKind(r.type,from,to),
    title:r.title,cents:r.cents,fromId:from?.id||'',toId:to?.id||'',category:r.category||'其他',bucket:r.type==='expense'?p.bucket:'other',note:r.note}));
  }
  // Fixed bills paid by imported expenses (picked in the preview). Each link is checked again against the latest state:
  // a period paid meanwhile, or a charge that no longer fits (other account, outside ±3 days or ±10%), is simply left unlinked.
  let billed=0;
  for(const link of p.bills){
   const tx=s.life.transactions.find(t=>t.importId===p.batchId&&t.importKey===link.key&&!t.deletedAt&&!t.billKey),o=billPeriod(s,link.bill);
   if(!tx||!o||o.paid||tx.kind!=='expense'||tx.fromId!==o.bill.accountId||!amountClose(tx.cents,o.bill.cents)||tx.date<offsetDate(o.date,-BILL_MATCH_DAYS)||tx.date>offsetDate(o.date,BILL_MATCH_DAYS))continue;
   linkBill(s,tx,link.bill,now);billed++;
  }
  for(const d of p.accounts){
   const a=d.action==='create'?created.get(d.name):s.life.accounts.find(x=>x.id===d.id&&!x.deletedAt);
   if(a)prefs.importAccounts['icost:'+d.name]=a.id;
  }
  prefs.importBatches=[...prefs.importBatches,importBatchSchema.parse({id:p.batchId,source:'icost',file:p.file,at:now,rows:p.rows.length,imported,skipped:existing+invalid,invalid,billed,accounts:[...created.values()].map(a=>a.id)})].slice(-50);
 }else if(command.type==='finance.import.undo'){
  const p=z.object({batchId:id}).parse(command.payload),batch=prefs.importBatches.find(b=>b.id===p.batchId);
  if(!batch)throw Error('找不到这次导入记录。');
  if(batch.undoneAt)return input;
  const accounts=new Set(batch.accounts);
  const others=s.life.transactions.some(t=>!t.deletedAt&&t.importId!==batch.id&&(accounts.has(t.fromId)||accounts.has(t.toId)))||s.life.bills.some(b=>!b.deletedAt&&accounts.has(b.accountId))||s.life.savings.some(g=>!g.deletedAt&&g.allocations.some(a=>accounts.has(a.accountId)&&a.cents>0));
  if(others)throw Error('这次导入新建的账户后来又用于其他流水、账单或储蓄，请先处理后再撤销。');
  for(const t of s.life.transactions)if(t.importId===batch.id&&!t.deletedAt){t.deletedAt=now;unlinkReminder(s,t.billKey);}// the bill periods they paid are open again
  for(const a of s.life.accounts)if(accounts.has(a.id)&&!a.deletedAt)a.deletedAt=now;
  for(const [k,v] of Object.entries(prefs.importAccounts))if(accounts.has(v))delete prefs.importAccounts[k];
  batch.undoneAt=now;
 }else throw Error('不支持的导入操作。');
 return validateState(s);
}
