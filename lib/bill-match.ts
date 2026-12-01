import {type State,offsetDate} from './model.ts';
import {alive,billOccurrences} from './life-metrics.ts';
import type {Transaction} from './life-schema.ts';

/**
 * Reconciling fixed bills with recorded charges.
 * A charge pays a bill period when it is an expense from the bill's account, at most 3 days before or after the due date,
 * and within ±10% of the expected amount (subscriptions billed in USD land with a slightly different EUR amount).
 * A linked charge carries the period's billKey, so the period shows as paid and leaves the 30-day bill coverage.
 */
export const BILL_MATCH_DAYS=3,BILL_MATCH_TOLERANCE=0.1;
export type Charge={date:string;cents:number;fromId:string};
export type BillPeriod=ReturnType<typeof billOccurrences>[number];

const days=(a:string,b:string)=>Math.round(Math.abs(Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000);
export const amountClose=(cents:number,expected:number|null)=>expected!==null&&Math.abs(cents-expected)<=expected*BILL_MATCH_TOLERANCE+1e-9;
const closeness=(c:Charge,o:BillPeriod)=>days(c.date,o.date)*1e10+Math.abs(c.cents-(o.bill.cents||0));

/** Unpaid bill periods this charge could pay, closest first. Bills without a known amount are never matched automatically. */
export function billCandidates(s:State,c:Charge):BillPeriod[]{
 if(!c.fromId||!(c.cents>0))return [];
 return billOccurrences(s,offsetDate(c.date,-BILL_MATCH_DAYS),offsetDate(c.date,BILL_MATCH_DAYS))
  .filter(o=>!o.paid&&o.bill.accountId===c.fromId&&amountClose(c.cents,o.bill.cents))
  .sort((a,b)=>closeness(c,a)-closeness(c,b)||a.key.localeCompare(b.key));
}

/** One-to-one assignment of charges to bill periods: the closest pairs first, each charge and each period used once. */
export function matchBills<T extends Charge>(s:State,charges:T[]):Array<{charge:T;period:BillPeriod}>{
 const pairs=charges.flatMap((charge,i)=>billCandidates(s,charge).map(period=>({charge,period,i})));
 pairs.sort((a,b)=>closeness(a.charge,a.period)-closeness(b.charge,b.period)||a.i-b.i||a.period.key.localeCompare(b.period.key));
 const charged=new Set<number>(),paid=new Set<string>(),out:Array<{charge:T;period:BillPeriod}>=[];
 for(const p of pairs){if(charged.has(p.i)||paid.has(p.period.key))continue;charged.add(p.i);paid.add(p.period.key);out.push({charge:p.charge,period:p.period});}
 return out.sort((a,b)=>a.period.date.localeCompare(b.period.date)||a.period.key.localeCompare(b.period.key));
}

/** Expenses already recorded that may be this period's charge (same account, ±3 days, ±10% when the amount is known). */
export function billDuplicates(s:State,o:BillPeriod):Transaction[]{
 return alive(s.life.transactions).filter(t=>t.kind==='expense'&&!t.billKey&&t.fromId===o.bill.accountId&&days(t.date,o.date)<=BILL_MATCH_DAYS&&(o.bill.cents===null||amountClose(t.cents,o.bill.cents)))
  .sort((a,b)=>days(a.date,o.date)-days(b.date,o.date));
}

/** The period behind a billKey (`<billId>:<YYYY-MM-DD>`), whether paid or not. */
export function billPeriod(s:State,key:string):BillPeriod|undefined{
 const date=key.slice(-10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return undefined;
 return billOccurrences(s,date,date).find(o=>o.key===key);
}

/**
 * Links an expense (already in state) to a bill period: checks the period is open and the account matches,
 * sets the billKey and finishes the period's calendar reminder, like a confirmed payment does.
 */
export function linkBill(s:State,tx:Transaction,key:string,now:string){
 const o=billPeriod(s,key);
 if(!o)throw Error('这一天没有对应账单。');
 if(alive(s.life.transactions).some(t=>t.billKey===key&&t.id!==tx.id))throw Error('这期账单已入账，不能重复扣款。');
 if(tx.kind!=='expense'||tx.fromId!==o.bill.accountId)throw Error('只能用同一扣款账户的支出核销这期账单。');
 tx.billKey=key;
 const reminder=s.tasks.find(t=>t.id==='bill:'+key&&!t.deletedAt);
 if(reminder){if(!tx.taskId)tx.taskId=reminder.id;reminder.progress=100;reminder.completedAt=reminder.completedAt||now;reminder.actual=0;}
}

/** Reopens the calendar reminder of a period whose charge was removed. */
export function unlinkReminder(s:State,key:string){
 const reminder=key?s.tasks.find(t=>t.id==='bill:'+key&&!t.deletedAt):undefined;
 if(reminder){reminder.progress=0;reminder.completedAt=null;}
}
