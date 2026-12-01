import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {FileSpreadsheet,Undo2,X,AlertTriangle,ReceiptText} from 'lucide-react';
import {type State,type Command} from '../lib/model';
import {financeBudgets} from '../lib/finance';
import {currencies,currencyNames,formatMoney,parseMoney,moneyInput,type Currency} from '../lib/finance-currency';
import {readXlsxSheet} from '../lib/xlsx-read';
import {ICOST_SHEET,parseIcost,icostPreview,icostPlan,suggestAccount,newAccount,icostAccounts,type IcostRow,type IcostIssue,type AccountDecision,type AccountKind} from '../lib/icost-import';
import {dialogBackdrop} from './dialog-backdrop';
import {askConfirm} from './confirm-dialog';
import {t as ui,tr} from '../lib/i18n';
import './finance-import.css';

type Mutate=(command:Command,message?:string)=>Promise<boolean>;
const newId=()=>crypto.randomUUID();
const kindLabel:Record<AccountKind,string>={personal:'可用',blocked:'冻结',external:'他人代付'};
type Parsed={file:string;rows:IcostRow[];issues:IcostIssue[]};
type Draft=AccountDecision&{openingText?:string};

/** Finance → 导入: iCost .xlsx → preview (nothing written) → account matching → one batch, with one-tap undo. */
export default function FinanceImport({state:s,mutate,busy,error,close}:{state:State;mutate:Mutate;busy:boolean;error:string;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
 const [parsed,setParsed]=useState<Parsed|null>(null),[readError,setReadError]=useState(''),[reading,setReading]=useState(false);
 const [drafts,setDrafts]=useState<Draft[]>([]),[bucket,setBucket]=useState('other'),[batchId,setBatchId]=useState(newId),[done,setDone]=useState(''),[keepOpen,setKeepOpen]=useState<Set<string>>(()=>new Set());
 const prefs=s.life.preferences,accounts=s.life.accounts.filter(a=>!a.deletedAt),budgets=financeBudgets(s);
 const open=async(file:File)=>{
  setReadError('');setReading(true);
  try{
   const {rows:table}=await readXlsxSheet(new Uint8Array(await file.arrayBuffer()),ICOST_SHEET);
   const result=parseIcost(table,prefs.financeCurrency);
   if(!result.rows.length)throw Error(result.issues.length?'表格里没有可以导入的收支记录。':'表格是空的。');
   setParsed({file:file.name.slice(0,200),...result});setDrafts(icostAccounts(result.rows).map(name=>suggestAccount(s,result.rows,name,newId)));setBatchId(newId());setKeepOpen(new Set());
  }catch(e){setReadError(e instanceof Error?e.message:String(e));}
  finally{setReading(false);}
 };
 // Opening balances are typed as text; a decision is only usable once its amount parses.
 const decisions=useMemo(()=>{
  const out:AccountDecision[]=[],bad:string[]=[];
  for(const d of drafts){
   if(d.action==='match'){out.push({name:d.name,action:'match',id:d.id});continue;}
   let opening:number|null=null;
   if(d.kind!=='external'&&(d.openingText??'').trim()){try{opening=parseMoney(d.openingText!,d.currency);}catch{bad.push(d.name);}}
   out.push({name:d.name,action:'create',id:d.id,currency:d.currency,kind:d.kind,opening:d.kind==='external'?null:opening??d.opening,asOf:d.asOf});
  }
  return {out,bad};
 },[drafts]);
 const preview=parsed&&icostPreview(s,parsed.rows),plan=parsed&&icostPlan(s,parsed.rows,decisions.out);
 const set=(name:string,patch:Partial<Draft>|((d:Draft)=>Draft))=>setDrafts(list=>list.map(d=>d.name!==name?d:typeof patch==='function'?patch(d):{...d,...patch} as Draft));
 const choose=(name:string,value:string)=>set(name,d=>value==='__new'?{...newAccount(s,parsed!.rows,name,newId),openingText:''}:{name:d.name,action:'match',id:value});
 const submit=async()=>{
  if(!parsed||!plan||!plan.write.length||decisions.bad.length)return;
  const payload={batchId,source:'icost' as const,file:parsed.file,bucket,accounts:decisions.out,
   rows:plan.write.map(r=>({id:newId(),key:r.key,date:r.date,type:r.type,cents:r.cents,currency:r.currency,title:r.title,category:r.category,note:r.note,from:r.from,to:r.to})),
   bills:plan.bills.filter(b=>!keepOpen.has(b.key)).map(b=>({key:b.key,bill:b.bill}))};
  if(await mutate({type:'finance.import',payload},ui('导入完成，余额和预算已更新。')))setDone(batchId);
 };
 const undo=async(id:string)=>{
  if(!await askConfirm({message:ui('撤销这次导入？这批流水和导入时新建的账户会移到财务回收站，其他记录不变。'),confirmLabel:ui('撤销导入'),danger:true}))return;
  await mutate({type:'finance.import.undo',payload:{batchId:id}},ui('已撤销导入，流水和新建账户已移到财务回收站。'));
 };
 const batch=done?prefs.importBatches.find(b=>b.id===done):undefined;
 const recent=prefs.importBatches.filter(b=>!b.undoneAt).slice(-5).reverse();
 const money=(totals:Partial<Record<Currency,number>>)=>Object.entries(totals).map(([c,n])=>(n!>0?'+':'')+formatMoney(n!,c as Currency)).join(' · ')||'—';

 return createPortal(<dialog {...dialogBackdrop} ref={ref} className="modal wide finance-import" aria-label={ui('导入 iCost 账单')} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><h2>{ui('导入 iCost 账单')}</h2><button type="button" className="icon-btn" aria-label={ui('关闭')} onClick={close}><X/></button></header>
  {batch?<section className="import-result" role="status">
   <p><strong>{tr('导入了 {0} 笔',batch.imported)}</strong> · {tr('跳过 {0} 笔',batch.skipped)}{batch.invalid?tr('（其中 {0} 笔不合规）',batch.invalid):''} · {tr('新建了 {0} 个账户',batch.accounts.length)}{batch.billed?' · '+tr('核销了 {0} 期固定账单',batch.billed):''}</p>
   {batch.undoneAt?<p className="hint">{ui('这次导入已撤销，流水和新建账户在财务回收站。')}</p>:<p className="hint">{ui('如果导入有误，可以整批撤销；撤销后这批流水和新建账户移到财务回收站。')}</p>}
   <div className="form-footer">{!batch.undoneAt&&<button type="button" disabled={busy} onClick={()=>void undo(batch.id)}><Undo2 size={15}/>{ui('撤销这次导入')}</button>}<button type="button" className="primary" onClick={close}>{ui('关闭')}</button></div>
  </section>:!parsed||!preview||!plan?<section className="import-pick">
   <p>{ui('选择 iCost 导出的 .xlsx 文件（工作表「收支账单」）。先显示预览，确认后才会写入。')}</p>
   <label className="import-file"><FileSpreadsheet size={18}/><span>{reading?ui('正在读取…'):ui('选择文件')}</span><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={reading} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void open(f);}}/></label>
   {readError&&<p role="alert" className="inline-error">{ui(readError)}</p>}
   {recent.length>0&&<div className="import-recent"><h3>{ui('最近导入')}</h3>{recent.map(b=><div className="data-row" key={b.id}><span>{b.file||'iCost'} · {b.at.slice(0,10)} · {tr('{0} 笔',b.imported)}</span><button type="button" disabled={busy} onClick={()=>void undo(b.id)}><Undo2 size={14}/>{ui('撤销')}</button></div>)}</div>}
  </section>:<section className="import-preview">
   <div className="import-summary">
    <div><small>{ui('共')}</small><strong>{tr('{0} 笔',preview.count)}</strong><span>{tr('支出 {0} · 收入 {1} · 转账 {2}',preview.byType.expense,preview.byType.income,preview.byType.transfer)}</span></div>
    <div><small>{ui('日期范围')}</small><strong>{preview.from.slice(5)} – {preview.to.slice(5)}</strong><span>{preview.from.slice(0,4)} · Europe/Berlin</span></div>
    <div><small>{ui('币种')}</small><strong>{preview.currencies.join(' · ')}</strong><span>{ui('按文件币种记录，不换汇')}</span></div>
    <div><small>{ui('已存在')}</small><strong>{tr('{0} 笔',preview.existing)}</strong><span>{ui('重复导入会跳过')}</span></div>
   </div>
   <h3>{ui('账户匹配')}</h3>
   <div className="import-accounts">{preview.accounts.map(a=>{const d=drafts.find(x=>x.name===a.name)!;return <div className="import-account" key={a.name}>
    <div className="import-account-head"><strong title={a.name}>{a.name}</strong><small>{tr('{0} 笔',a.count)} · {money(a.totals)}</small></div>
    <label>{ui('对应账户')}<select value={d.action==='match'?d.id:'__new'} onChange={e=>choose(a.name,e.target.value)}><option value="__new">{ui('新建账户')}</option>{accounts.map(x=><option key={x.id} value={x.id}>{x.name} · {x.currency} · {ui(kindLabel[x.kind])}</option>)}</select></label>
    {d.action==='create'&&<div className="import-account-new">
     <label>{ui('币种')}<select value={d.currency} onChange={e=>set(a.name,{currency:e.target.value as Currency,openingText:''})}>{currencies.map(c=><option key={c} value={c}>{c} · {ui(currencyNames[c])}</option>)}</select></label>
     <label>{ui('账户类型')}<select value={d.kind} onChange={e=>set(a.name,{kind:e.target.value as AccountKind})}>{(['personal','blocked','external'] as const).map(k=><option key={k} value={k}>{ui(kindLabel[k])}</option>)}</select></label>
     <label>{ui('期初余额（可不填）')}<input inputMode="decimal" disabled={d.kind==='external'} value={d.kind==='external'?'':d.openingText??moneyInput(d.opening,d.currency)} placeholder={d.kind==='external'?ui('不计余额'):'0'} aria-invalid={decisions.bad.includes(a.name)} onChange={e=>set(a.name,{openingText:e.target.value})}/></label>
     <label>{ui('期初日期')}<input type="date" required value={d.asOf} onChange={e=>e.target.value&&set(a.name,{asOf:e.target.value})}/></label>
    </div>}
   </div>;})}</div>
   {decisions.bad.length>0&&<p role="alert" className="inline-error">{tr('期初余额格式不对：{0}',decisions.bad.join('、'))}</p>}
   <label className="import-bucket">{ui('支出计入预算')}<select value={bucket} onChange={e=>setBucket(e.target.value)}><option value="other">{ui('不计入预算')}</option>{budgets.map(b=><option key={b.id} value={b.id}>{ui(b.name)} · {b.currency}</option>)}</select></label>
   {preview.extras.length>0&&<details className="import-notes" open><summary><AlertTriangle size={14}/>{tr('{0} 笔有退款、优惠或手续费，第一版不自动处理',preview.extras.length)}</summary>{preview.extras.map(r=><p key={r.key}>{tr('第 {0} 行',r.line)} · {r.date.slice(5)} · {r.title} · {r.extras.join('，')}</p>)}<p className="hint">{ui('这些笔按「金额」导入；需要的话，导入后在流水里手动调整。')}</p></details>}
   {(parsed.issues.length+plan.problems.length)>0&&<details className="import-notes"><summary><AlertTriangle size={14}/>{tr('{0} 行不会导入',parsed.issues.length+plan.problems.length)}</summary>{[...parsed.issues,...plan.problems].sort((a,b)=>a.line-b.line).slice(0,100).map(x=><p key={x.line+x.message}>{tr('第 {0} 行',x.line)} · {tr(x.message,...(x.args||[]))}</p>)}</details>}
   {plan.bills.length>0&&<details className="import-bills" open><summary><ReceiptText size={14}/>{tr('将核销 {0} 期账单',plan.bills.length-plan.bills.filter(b=>keepOpen.has(b.key)).length)}</summary>
    <p className="hint">{ui("这些支出与固定账单同账户、在扣款日前后 3 天内、金额相差不超过 10%。导入后这期账单标为已扣款，不再计入扣款准备。取消勾选的仍按普通支出导入。")}</p>
    {plan.bills.map(b=><label className="import-bill" key={b.key}><input type="checkbox" checked={!keepOpen.has(b.key)} onChange={e=>{const on=e.target.checked;setKeepOpen(v=>{const n=new Set(v);if(on)n.delete(b.key);else n.add(b.key);return n;});}}/><span><strong>{b.name}</strong> · {tr('{0} 到期',b.due.slice(5))} · {ui('预计')} {formatMoney(b.expected,b.currency)}<small>{tr('第 {0} 行',b.line)} · {b.date.slice(5)} · {b.title} · {formatMoney(b.cents,b.currency)}</small></span></label>)}
   </details>}
   <p className="hint">{tr('将导入 {0} 笔，跳过已存在的 {1} 笔，新建 {2} 个账户',plan.write.length,plan.existing,plan.creates)}{plan.releases?' · '+tr('其中 {0} 笔记为「冻结资金转为可用资金」',plan.releases):''}{plan.funded?' · '+tr('{0} 笔记为「他人代付转入」（增加本人账户余额，不算收入或消费）',plan.funded):''}</p>
   <div className="form-footer"><button type="button" onClick={()=>{setParsed(null);setDrafts([]);}}>{ui('换一个文件')}</button><button type="button" className="primary" disabled={busy||!plan.write.length||decisions.bad.length>0} onClick={()=>void submit()}>{plan.write.length?tr('导入 {0} 笔',plan.write.length):ui('没有新的记录')}</button></div>
  </section>}
  {error&&<p role="alert" className="inline-error">{ui(error)}</p>}
 </dialog>,document.body);
}
