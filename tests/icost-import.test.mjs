import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {readXlsxSheet} from '../lib/xlsx-read.ts';
import {parseIcost,icostPreview,icostPlan,suggestAccount,icostAccounts,berlinDateTime,issueText} from '../lib/icost-import.ts';
import {accountBalance} from '../lib/life-metrics.ts';
import {november47,xlsx,CASH,CARD,FIXED,FAMILY} from './helpers/icost-fixture.mjs';

const now=new Date('2026-12-01T10:00:00Z');
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);
let n=0;const newId=()=>'id-'+(++n);
const live=list=>list.filter(x=>!x.deletedAt);
const kinds={[CASH]:'personal',[CARD]:'personal',[FIXED]:'blocked',[FAMILY]:'external'};

async function parsed(options){const {rows}=await readXlsxSheet(xlsx(november47(),options),'收支账单');return parseIcost(rows,'EUR');}
/** What the import dialog sends after the user confirms the preview. */
function payload(s,rows,decisions,batchId='batch-'+(++n),bucket='other'){
 const plan=icostPlan(s,rows,decisions);
 return {batchId,source:'icost',file:'synthetic-november.xlsx',bucket,accounts:decisions,rows:plan.write.map(r=>({id:newId(),key:r.key,date:r.date,type:r.type,cents:r.cents,currency:r.currency,title:r.title,category:r.category,note:r.note,from:r.from,to:r.to}))};
}
function decide(s,rows,overrides={}){
 return icostAccounts(rows).map(name=>{const d=suggestAccount(s,rows,name,newId);return d.action==='create'?{...d,kind:kinds[name]||'personal',...overrides[name]}:d;});
}

test('reads the iCost sheet (deflated or stored, shared or inline strings) and previews without writing',async()=>{
 for(const options of [{},{stored:true},{inline:true}]){
  const {rows,issues}=await parsed(options);
  assert.equal(rows.length,47);assert.deepEqual(issues,[]);
 }
 const {rows}=await parsed(),s=emptyState(),p=icostPreview(s,rows);
 assert.deepEqual(p.byType,{expense:38,income:4,transfer:5});
 assert.deepEqual([p.from,p.to,p.currencies,p.existing],['2026-11-01','2026-11-30',['EUR'],0]);
 assert.deepEqual(p.accounts.map(a=>a.name),[CASH,CARD,FAMILY,FIXED]);
 assert.equal(p.accounts.find(a=>a.name===FIXED).totals.EUR,-50000,'frozen account: −500.00');
 assert.deepEqual(p.extras.map(r=>r.extras),[['退款 2.50'],['手续费 0.35']],'refund / discount / fee are flagged, not applied');
 assert.equal(s.life.transactions.length,0,'the preview writes nothing');
});

test('field mapping: absolute amounts, 一级／二级, note or category as title, Berlin date',async()=>{
 const {rows}=await parsed();
 const first=rows[0];assert.deepEqual([first.type,first.cents,first.category,first.title,first.from],['expense',300,'餐饮／午餐','午餐',CASH],'empty note → second-level category');
 assert.equal(rows[1].title,'虚构 晚餐 2');
 assert.equal(rows[12].category,'交通','no second-level category → first-level only');assert.equal(rows[12].title,'交通','no note, no second level → first level');
 assert.equal(rows.find(r=>r.title==='虚构 退税').date,'2026-11-16','23:30 UTC is already the next day in Berlin');
 assert.equal(rows[1].date,'2026-11-02','Excel serial dates are read as local dates');
 assert.deepEqual(berlinDateTime('2026/11/03 7:05'),{datetime:'2026-11-03 07:05:00',date:'2026-11-03'});
 const t=rows.find(r=>r.type==='transfer');assert.deepEqual([t.from,t.to,t.cents],[CARD,CASH,20000]);
});

test('import: one batch, accounts created, frozen → available becomes a release; re-importing adds 0; undo restores everything',async()=>{
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 // A pre-existing account with the same name is matched instead of duplicated.
 s=run(s,'life.save',{table:'accounts',record:{id:'my-card',name:CARD,currency:'EUR',kind:'personal',opening:100000,asOf:'2026-10-31',note:''}});
 s=run(s,'life.save',{table:'transactions',record:{id:'manual',date:'2026-11-05',kind:'expense',currency:'EUR',title:'Synthetic manual entry',cents:1000,fromId:'my-card',category:'其他',bucket:'other'}});
 const before={tx:structuredClone(live(s.life.transactions)),accounts:structuredClone(live(s.life.accounts)),balance:accountBalance(s,'my-card','2026-11-30')};
 const {rows}=await parsed();
 const decisions=decide(s,rows,{[CASH]:{opening:5000}});
 assert.deepEqual(decisions.map(d=>d.action),['create','match','create','create']);
 const plan=icostPlan(s,rows,decisions);
 assert.deepEqual([plan.write.length,plan.existing,plan.problems.length,plan.creates,plan.releases],[47,0,0,3,1]);
 const p=payload(s,rows,decisions);s=run(s,'finance.import',p);
 const imported=s.life.transactions.filter(t=>t.importId===p.batchId);
 assert.equal(imported.length,47);
 assert.deepEqual(['expense','income','transfer','release'].map(k=>imported.filter(t=>t.kind===k).length),[38,4,4,1]);
 const release=imported.find(t=>t.kind==='release');assert.equal(s.life.accounts.find(a=>a.id===release.fromId).kind,'blocked');
 assert.ok(imported.every(t=>t.cents>0&&t.currency==='EUR'));
 assert.equal(live(s.life.accounts).length,4,'3 new + the matched one');
 assert.equal(s.life.accounts.find(a=>a.name===CASH).opening,5000);
 assert.equal(s.life.accounts.find(a=>a.name===FAMILY).opening,null,'他人代付 never has a balance');
 const batch=s.life.preferences.importBatches.at(-1);assert.deepEqual([batch.imported,batch.skipped,batch.accounts.length],[47,0,3]);
 assert.notEqual(accountBalance(s,'my-card','2026-11-30'),before.balance);
 // Replaying the same command (retry, offline queue) changes nothing.
 assert.deepEqual(run(s,'finance.import',p),s);

 // Re-importing the same file: matches are remembered, 0 new rows, no new accounts.
 const again=decide(s,rows);
 assert.ok(again.every(d=>d.action==='match'),'remembered matches');
 assert.equal(icostPreview(s,rows).existing,47);
 const plan2=icostPlan(s,rows,again);assert.deepEqual([plan2.write.length,plan2.existing,plan2.creates],[0,47,0]);
 const count=s.life.transactions.length;s=run(s,'finance.import',payload(s,rows,again));
 assert.equal(s.life.transactions.length,count,'0 added');assert.equal(live(s.life.accounts).length,4);
 // Even rows sent twice (another device importing at the same time) are skipped by key.
 const stale=payload(emptyState(),rows,decisions.map(d=>d.action==='create'?{...d,id:newId()}:d));
 s=run(s,'finance.import',stale);assert.equal(s.life.transactions.length,count);
 assert.equal(s.life.preferences.importBatches.at(-1).imported,0);

 // Undo the first batch: its transactions and new accounts go to the trash; everything else is as before.
 s=run(s,'finance.import.undo',{batchId:p.batchId});
 assert.deepEqual(live(s.life.transactions),before.tx);
 assert.deepEqual(live(s.life.accounts),before.accounts);
 assert.equal(accountBalance(s,'my-card','2026-11-30'),before.balance);
 assert.equal(s.life.transactions.filter(t=>t.importId===p.batchId&&t.deletedAt).length,47,'in the finance trash, restorable');
 assert.ok(!Object.values(s.life.preferences.importAccounts).some(id=>batch.accounts.includes(id)),'matches to undone accounts are forgotten');
 assert.ok(s.life.preferences.importAccounts['icost:'+CARD],'the match to the existing account is kept');
 // After undo the file can be imported again.
 assert.equal(icostPreview(s,rows).existing,0);
});

test('rows that cannot be written are shown in the preview and refused by the command',async()=>{
 let s=emptyState();
 s=run(s,'life.save',{table:'accounts',record:{id:'cny',name:CARD,currency:'CNY',kind:'personal',opening:0,asOf:'2026-10-31',note:''}});
 const {rows}=await parsed(),decisions=decide(s,rows,{[CASH]:{kind:'external'}});
 const plan=icostPlan(s,rows,decisions);
 assert.ok(plan.problems.some(x=>/币种与账户「虚构 储蓄卡」不一致/.test(issueText(x))));
 assert.ok(plan.problems.some(x=>/「虚构 现金」是他人代付账户，不能收款或转入/.test(issueText(x))));
 assert.equal(plan.write.length+plan.problems.length,47);
 const bad=payload(s,rows,decisions);bad.rows=[...bad.rows,{...bad.rows[0],id:newId(),key:'icost:other',from:CARD}];
 assert.throws(()=>run(s,'finance.import',bad),/币种与账户/);
 assert.throws(()=>run(s,'finance.import',{...payload(s,rows,decisions),bucket:'missing'}),/预算不存在/);
});

test('undo is refused when a new account was used for something else afterwards',async()=>{
 let s=emptyState();
 const {rows}=await parsed(),decisions=decide(s,rows),p=payload(s,rows,decisions);
 s=run(s,'finance.import',p);
 const cash=s.life.accounts.find(a=>a.name===CASH);
 s=run(s,'life.save',{table:'transactions',record:{id:'later',date:'2026-12-01',kind:'expense',currency:'EUR',title:'Synthetic later',cents:500,fromId:cash.id,category:'其他',bucket:'other'}});
 assert.throws(()=>run(s,'finance.import.undo',{batchId:p.batchId}),/请先处理后再撤销/);
});
