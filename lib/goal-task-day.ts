import {type State,type Task,businessDate} from './model.ts';
import {planLedger,rawPlans,remainingMinutes} from './task-plans.ts';
import {followUpNext} from './follow-up.ts';

/**
 * Where a linked task really stands, for the goal subtask that shows it.
 * `task.date` alone is not enough: a split task keeps its first segment's date there, long after that segment has passed.
 * - date: the next open segment that is not overdue ('' when nothing is on a day);
 * - pending: remaining minutes not on any open day (overdue leftovers count as pending);
 * - planned: the task was ever put on a day (otherwise it is just "linked");
 * - split: the task uses segments, so scheduling adds a segment instead of moving the task.
 */
export function linkedTaskDay(s:State,t:Task,today=businessDate(s.settings)):{date:string;pending:number;planned:boolean;split:boolean;followUp?:string}{
 if(t.followUp){const next=followUpNext(t);return {date:next>=today?next:'',pending:0,planned:!!next,split:false,followUp:next};}
 const open=planLedger(s,t,today).filter(p=>!p.closed&&p.left>0&&!p.needsReview&&p.date>=today).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 const scheduled=open.reduce((n,p)=>n+p.left,0);
 return {date:open[0]?.date||'',pending:Math.max(0,Math.round(remainingMinutes(t)-scheduled)),planned:rawPlans(t).length>0,split:!!t.plans};
}
