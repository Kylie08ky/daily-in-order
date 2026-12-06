import {z} from 'zod';
import {type State,type Task,type Command,idString,dateString,liveTasks,finished,businessDate,validateState} from './model.ts';
import {rawPlans,remainingMinutes,planLedger} from './task-plans.ts';

/**
 * Why "明天做 / 到次日" cannot act on this task at all (null: it can, by moving or by continuing on another day).
 */
export function deferBlocked(s:State,t:Task):string|null{
 if(finished(t))return '任务已完成，无法移到次日。';
 if(s.focus?.taskId===t.id)return '正在专注这项，结束专注后再移到次日。';
 if(t.parentId||liveTasks(s).some(x=>x.parentId===t.id))return '关联时段请在日历中一起调整。';
 return null;
}

/**
 * True when "明天做" can simply move what is left on `date` (the old behaviour): the task still has remaining time and
 * that day has an open segment with time left. Otherwise the task ran over its estimate (or that day is used up), and
 * the user is asked on which day to continue and for how long.
 */
export function canMoveRemainder(s:State,t:Task,date:string){
 if(remainingMinutes(t)<=0)return false;
 return planLedger(s,t).some(p=>!p.closed&&p.date===date&&p.left>=1);
}

/**
 * task.continue: the task is not done but its planned time is used up. Add one unworked segment of `minutes` on `date`
 * and raise the estimate by the same amount: new estimate = time invested so far + time still planned + `minutes`.
 * Recorded time and worked segments stay on their original days; nothing is copied or moved.
 */
export function continueTask(input:State,command:Command,instant=new Date()):State{
 const p=z.object({id:idString,date:dateString,minutes:z.number().int().min(1).max(1440)}).parse(command.payload);
 const s=structuredClone(input),t=liveTasks(s).find(x=>x.id===p.id);
 if(!t)throw Error('事项不存在。');
 const blocked=deferBlocked(s,t);if(blocked)throw Error(blocked);
 if(t.followUp)throw Error('跟进型任务请用「明天做」或「排时间」改下次跟进日期。');
 if(p.date<businessDate(s.settings,instant))throw Error('继续日期不能早于今天。');
 if(t.deadline&&p.date>t.deadline)throw Error('安排日期晚于事项截止日期。');
 const raw=rawPlans(t),used=new Set([...raw.map(x=>x.id),...s.sessions.filter(x=>x.taskId===t.id).map(x=>x.planId)]);
 let n=0,planId;do{planId=`continue:${p.date}:${n++}`;}while(used.has(planId));
 // Like "adjust remaining work": from now on the plan counts what is still to do, so the overrun is not "owed" again.
 t.remainingEstimate={initialMinutes:t.remainingEstimate?.initialMinutes??t.minutes,minutes:remainingMinutes(t)+p.minutes,actualAtSet:t.actual||0};
 t.plans=[...raw.map(x=>({...x})),{id:planId,date:p.date,start:'',minutes:p.minutes}].sort((a,b)=>a.date.localeCompare(b.date)||(a.start||'99').localeCompare(b.start||'99'));
 return validateState(s);
}
