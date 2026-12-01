import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {readXlsxSheet} from '../lib/xlsx-read.ts';
import {parseIcost,icostPlan,suggestAccount,icostAccounts} from '../lib/icost-import.ts';
import {billOccurrences,plannedCash} from '../lib/life-metrics.ts';
import {billCandidates,billDuplicates,matchBills} from '../lib/bill-match.ts';
import {xlsx,HEADER} from './helpers/icost-fixture.mjs';

// Fictional data only: one card with two fixed bills (a EUR streaming plan and a USD-priced app charged in EUR), and a cash account.
const now=new Date('2026-12-01T10:00:00Z');
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);
let n=0;const newId=()=>'id-'+(++n);
const CARD='Synthetic card',CASH='Synthetic cash';
const paid=(s,key)=>billOccurrences(s,key.slice(-10),key.slice(-10)).find(o=>o.key===key).paid;
function setup(){
 let s=emptyState();
 for(const [id,name] of [['card',CARD],['cash',CASH]])s=run(s,'life.save',{table:'accounts',record:{id,name,currency:'EUR',kind:'personal',opening:100000,asOf:'2026-10-01',note:''}});
 s=run(s,'life.save',{table:'bills',record:{id:'stream',name:'Synthetic stream',accountId:'card',cents:1299,day:5,start:'2026-10-01',end:'',category:'订阅',bucket:'other'}});
 s=run(s,'life.save',{table:'bills',record:{id:'app',name:'Synthetic app (USD)',accountId:'card',cents:950,currency:'USD',foreignAmount:9.99,day:20,start:'2026-10-01',end:'',category:'订阅',bucket:'other'}});
 s=run(s,'life.save',{table:'bills',record:{id:'gym',name:'Synthetic gym',accountId:'cash',cents:2500,day:10,start:'2026-10-01',end:'',category:'运动',bucket:'other'}});
 return s;
}
const spend=(date,amount,account,note)=>[date+' 09:00:00','支出',-amount,'订阅','',account,'',note,'EUR','','日常','','','','',''];
async function rowsOf(list){const {rows}=await readXlsxSheet(xlsx([HEADER,...list]),'收支账单');return parseIcost(rows,'EUR').rows;}
const decide=(s,rows)=>icostAccounts(rows).map(name=>suggestAccount(s,rows,name,newId));
function payload(s,rows,decisions,skip=[]){
 const plan=icostPlan(s,rows,decisions);
 return {plan,payload:{batchId:'batch-'+(++n),source:'icost',file:'synthetic.xlsx',bucket:'other',accounts:decisions,
  rows:plan.write.map(r=>({id:newId(),key:r.key,date:r.date,type:r.type,cents:r.cents,currency:r.currency,title:r.title,category:r.category,note:r.note,from:r.from,to:r.to})),
  bills:plan.bills.filter(b=>!skip.includes(b.title)).map(b=>({key:b.key,bill:b.bill}))}};
}

test('matching: same account, at most 3 days from the due date, within ±10% of the expected amount',()=>{
 const s=setup();
 const at=(date,cents,fromId='card')=>billCandidates(s,{date,cents,fromId}).map(o=>o.key);
 assert.deepEqual(at('2026-11-07',1299),['stream:2026-11-05'],'2 days late, exact amount');
 assert.deepEqual(at('2026-11-02',1299),['stream:2026-11-05'],'3 days early');
 assert.deepEqual(at('2026-11-09',1299),[],'4 days late is too far');
 assert.deepEqual(at('2026-11-20',1045),['app:2026-11-20'],'+10% (exchange rate) still matches');
 assert.deepEqual(at('2026-11-20',855),['app:2026-11-20'],'−10% still matches');
 assert.deepEqual(at('2026-11-20',1046),[],'more than +10% does not');
 assert.deepEqual(at('2026-11-05',1299,'cash'),[],'another account does not');
 assert.deepEqual(at('2026-11-30',1299),[],'Dec 5 is 5 days away');
 assert.deepEqual(at('2026-12-03',1299),['stream:2026-12-05'],'periods across a month boundary');
 // Two charges near one period: only the closer one pays it.
 const m=matchBills(s,[{date:'2026-11-07',cents:1299,fromId:'card',t:'late'},{date:'2026-11-05',cents:1299,fromId:'card',t:'on time'}]);
 assert.deepEqual(m.map(x=>[x.charge.t,x.period.key]),[['on time','stream:2026-11-05']]);
});

test('import: the preview lists the bill periods it will pay, each can be unchecked, and undo reopens them',async()=>{
 let s=setup();
 s=run(s,'life.bill.plan',{billId:'stream',date:'2026-11-05'});// the calendar reminder for this period
 const rows=await rowsOf([
  spend('2026-11-06',12.99,CARD,'Synthetic stream charge'),
  spend('2026-11-21',10.20,CARD,'Synthetic app charge'),
  spend('2026-11-12',12.99,CARD,'Synthetic unrelated, too late'),
  spend('2026-11-05',15.00,CARD,'Synthetic unrelated, too expensive'),
  spend('2026-11-10',25.00,CASH,'Synthetic gym charge'),
 ]);
 const decisions=decide(s,rows);
 assert.deepEqual(decisions.map(d=>[d.name,d.action,d.id]),[[CARD,'match','card'],[CASH,'match','cash']]);
 const before=plannedCash(s,'card','2026-11-01','2026-11-30');
 assert.equal(before.due,1299+950);
 // Uncheck the app charge in the preview: it is imported as a plain expense and its period stays open.
 const {plan,payload:p}=payload(s,rows,decisions,['Synthetic app charge']);
 assert.deepEqual(plan.bills.map(b=>[b.title,b.bill,b.name]),[
  ['Synthetic stream charge','stream:2026-11-05','Synthetic stream'],['Synthetic gym charge','gym:2026-11-10','Synthetic gym'],['Synthetic app charge','app:2026-11-20','Synthetic app (USD)']]);
 assert.equal(p.bills.length,2);
 s=run(s,'finance.import',p);
 const batch=s.life.preferences.importBatches.at(-1);
 assert.deepEqual([batch.imported,batch.billed],[5,2]);
 assert.equal(paid(s,'stream:2026-11-05'),true);assert.equal(paid(s,'gym:2026-11-10'),true);assert.equal(paid(s,'app:2026-11-20'),false,'unchecked: still due');
 const stream=s.life.transactions.find(t=>t.billKey==='stream:2026-11-05');
 assert.deepEqual([stream.title,stream.date,stream.cents,stream.taskId],['Synthetic stream charge','2026-11-06',1299,'bill:stream:2026-11-05']);
 assert.equal(s.tasks.find(t=>t.id==='bill:stream:2026-11-05').progress,100,'the reminder is done');
 const after=plannedCash(s,'card','2026-11-01','2026-11-30');
 assert.equal(after.due,950,'only the unchecked period is still counted in bill coverage');
 assert.equal(s.life.transactions.filter(t=>!t.deletedAt).length,5,'nothing is added: the imported expense is the payment');
 // Undo: the charges go to the trash and the periods (and the reminder) are open again.
 s=run(s,'finance.import.undo',{batchId:p.batchId});
 assert.equal(paid(s,'stream:2026-11-05'),false);assert.equal(paid(s,'gym:2026-11-10'),false);
 assert.equal(s.tasks.find(t=>t.id==='bill:stream:2026-11-05').progress,0);
 assert.equal(plannedCash(s,'card','2026-11-01','2026-11-30').due,1299+950);
});

test('import: a period paid in the meantime is not paid twice; already-paid periods are not offered',async()=>{
 let s=setup();
 const rows=await rowsOf([spend('2026-11-06',12.99,CARD,'Synthetic stream charge')]),decisions=decide(s,rows);
 const {payload:p}=payload(s,rows,decisions);assert.equal(p.bills.length,1);
 s=run(s,'life.bill.pay',{billId:'stream',date:'2026-11-05',paidDate:'2026-11-05'});// confirmed on another device first
 assert.equal(icostPlan(s,rows,decisions).bills.length,0,'the preview no longer offers it');
 s=run(s,'finance.import',p);
 assert.equal(s.life.preferences.importBatches.at(-1).billed,0);
 assert.equal(s.life.transactions.filter(t=>t.billKey==='stream:2026-11-05').length,1);
});

test('记一笔: an expense saved with a matching period pays it; another one cannot pay the same period',()=>{
 let s=setup();
 const expense=(id,fromId,billKey,cents=1299)=>({table:'transactions',record:{id,date:'2026-11-04',kind:'expense',currency:'EUR',title:'Synthetic stream',cents,fromId,bucket:'other',category:'订阅',billKey}});
 const [period]=billCandidates(s,{date:'2026-11-04',cents:1299,fromId:'card'});
 assert.equal(period.key,'stream:2026-11-05');
 assert.throws(()=>run(s,'life.save',expense('wrong','cash',period.key)),/同一扣款账户/);
 s=run(s,'life.save',expense('t1','card',period.key));
 assert.equal(paid(s,period.key),true);
 assert.equal(plannedCash(s,'card','2026-11-01','2026-11-30').due,950);
 assert.throws(()=>run(s,'life.save',expense('t2','card',period.key)),/已入账/);
 assert.throws(()=>run(s,'life.save',{...expense('t1','cash',period.key)}),/已核销固定账单/,'a linked expense keeps its account');
 // Saving without a billKey (「不核销」) leaves the period alone.
 s=run(s,'life.save',expense('t3','card','',950));
 assert.equal(paid(s,'app:2026-11-20'),false);
});

test('确认入账 warns about a matching expense and can link it instead of charging twice',()=>{
 let s=setup();
 s=run(s,'life.save',{table:'transactions',record:{id:'manual',date:'2026-11-22',kind:'expense',currency:'EUR',title:'Synthetic app',cents:1010,fromId:'card',bucket:'other',category:'订阅',billKey:''}});
 const period=billOccurrences(s,'2026-11-20','2026-11-20').find(o=>o.bill.id==='app');
 assert.deepEqual(billDuplicates(s,period).map(t=>t.id),['manual'],'the dialog shows it as a possible duplicate');
 assert.deepEqual(billDuplicates(s,billOccurrences(s,'2026-11-05','2026-11-05')[0]).map(t=>t.id),[],'nothing near the other bill');
 s=run(s,'life.bill.link',{billId:'app',date:'2026-11-20',transactionId:'manual'});
 assert.equal(paid(s,'app:2026-11-20'),true);
 assert.equal(s.life.transactions.filter(t=>!t.deletedAt).length,1,'linked, not charged again');
 assert.throws(()=>run(s,'life.bill.pay',{billId:'app',date:'2026-11-20'}),/已入账/);
 assert.deepEqual(billDuplicates(s,period),[],'a linked expense is no longer a duplicate candidate');
 // Removing the linked expense reopens the period.
 s=run(s,'life.remove',{table:'transactions',id:'manual'});
 assert.equal(paid(s,'app:2026-11-20'),false);
});
