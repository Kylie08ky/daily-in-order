import {z} from 'zod';
import {type State,type Task,type Command,idString,dateString,optionalTime,liveTasks,finished,businessDate,validateState} from './model.ts';
import {rawPlans,planSeconds,planLedger,currentEstimate} from './task-plans.ts';

/**
 * 跟进型任务: done when something outside happens (a reply, a decision), not after a number of hours.
 * - no estimate (minutes 0, no remainingEstimate), so no time progress and no "over";
 * - at most one open, unworked "next follow-up" day (a 0-minute plan); worked days stay as closed history;
 * - completion can be recorded on any past day (task.finish.on); the open follow-up day is then dropped.
 */
export const isFollowUp=(t:Pick<Task,'followUp'>)=>!!t.followUp;

/** The next follow-up day ('' when none is set or the task is done). */
export function followUpNext(t:Task):string{
 if(finished(t))return '';
 return rawPlans(t).filter(p=>!p.closed).map(p=>p.date).sort().at(-1)||'';
}

/** Days with recorded time (each counts as one follow-up) and the total time. */
export function followUpStats(s:State,t:Task){
 const sessions=s.sessions.filter(x=>x.taskId===t.id&&!x.deletedAt&&x.seconds>0);
 const days=new Set(sessions.map(x=>x.date)),timed=Math.round(sessions.reduce((n,x)=>n+x.seconds,0)/60);
 if((t.actual||0)>timed&&(t.actualDate||t.date))days.add(t.actualDate||t.date);
 return {count:days.size,total:t.actual||0,next:followUpNext(t),note:t.followUp?.note||''};
}

/** Worked open days become closed history; unworked open days are dropped (they are merged into the next follow-up). */
function closeOpen(s:State,t:Task){
 return rawPlans(t).flatMap(p=>p.closed?[{...p}]:planSeconds(s,t,p)>0?[{...p,closed:true,endReason:'completed' as const}]:[]);
}
function fresh(s:State,t:Task,date:string){
 const used=new Set([...rawPlans(t).map(x=>x.id),...s.sessions.filter(x=>x.taskId===t.id).map(x=>x.planId)]);
 let n=0,id;do{id=`follow:${date}:${n++}`;}while(used.has(id));return id;
}
const sorted=<T extends {date:string;start:string}>(plans:T[])=>plans.sort((a,b)=>a.date.localeCompare(b.date)||(a.start||'99').localeCompare(b.start||'99'));

/** On completion: the open follow-up day disappears instead of being kept as an ended plan. */
export function dropFollowUpDay(t:Task,s?:State){
 if(!t.followUp||!t.plans||!s)return;
 t.plans=t.plans.filter(p=>p.closed||planSeconds(s,t,p)>0);
}

export function applyFollowUp(input:State,command:Command,instant=new Date()):State{
 const s=structuredClone(input),today=businessDate(s.settings,instant);
 if(command.type==='task.followup.next'){
  const p=z.object({id:idString,date:dateString,start:optionalTime.default(''),note:z.string().trim().max(200).optional()}).parse(command.payload);
  const t=liveTasks(s).find(x=>x.id===p.id);if(!t)throw Error('事项不存在。');
  if(!t.followUp)throw Error('只有跟进型任务可以定下次跟进。');
  if(finished(t))throw Error('任务已完成，无法定下次跟进。');
  if(s.focus?.taskId===t.id)throw Error('请先结束当前专注，再定下次跟进。');
  if(p.date<today)throw Error('下次跟进不能早于今天。');
  if(t.deadline&&p.date>t.deadline)throw Error('安排日期晚于事项截止日期。');
  const open=rawPlans(t).filter(x=>!x.closed);
  // Retries and a second device sending the same choice change nothing.
  if(open.length===1&&open[0].date===p.date&&(open[0].start||'')===p.start&&planSeconds(s,t,open[0])===0&&t.plans){if(p.note!==undefined)t.followUp.note=p.note;return validateState(s);}
  // A start time is optional (empty: flexible); the day still carries no estimate.
  t.plans=sorted([...closeOpen(s,t),{id:fresh(s,t,p.date),date:p.date,start:p.start,minutes:0}]);
  if(p.note!==undefined)t.followUp.note=p.note;
  return validateState(s);
 }
 if(command.type==='task.followup.convert'){
  const p=z.object({id:idString,on:z.boolean(),date:dateString.optional()}).parse(command.payload);
  const t=liveTasks(s).find(x=>x.id===p.id);if(!t)throw Error('事项不存在。');
  if(p.on===!!t.followUp)return input;
  if(s.focus?.taskId===t.id)throw Error('请先结束当前专注，再更改任务类型。');
  if(p.on){
   if(t.seriesId)throw Error('重复事项不能改为跟进型，请先只保留单次。');
   if(t.parentId||liveTasks(s).some(x=>x.parentId===t.id))throw Error('请先解除包含或并行关系，再改为跟进型。');
   // The days still planned (not yet worked) merge into one next follow-up day: the earliest, but not before today.
   const planned=planLedger(s,t,today).filter(x=>!x.closed&&planSeconds(s,t,x)===0).map(x=>x.date).sort();
   const next=finished(t)?'':p.date||(planned[0]?(planned[0]<today?today:planned[0]):'');
   if(next&&next<today)throw Error('下次跟进不能早于今天。');
   if(next&&t.deadline&&next>t.deadline)throw Error('安排日期晚于事项截止日期。');
   const initial=Math.round(t.remainingEstimate?.initialMinutes??currentEstimate(t));
   t.plans=sorted([...closeOpen(s,t),...(next?[{id:fresh(s,t,next),date:next,start:'',minutes:0}]:[])]);
   t.followUp={initialMinutes:initial||null,note:''};
   t.minutes=0;delete t.remainingEstimate;
  }else{
   // Back to a one-off task: no estimate is invented; the time invested so far becomes the estimate, so nothing reads as "over".
   delete t.followUp;
   t.minutes=Math.min(1440,t.actual||0);
  }
  return validateState(s);
 }
 throw Error('不支持的操作。');
}
