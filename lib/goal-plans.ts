import {monthWeeks} from './monthly-plan-schema.ts';
import {investmentByTask} from './task-investment.ts';
import type {State} from './model.ts';
import {linkedTaskDay} from './goal-task-day.ts';
const onDay=(s:State,st:GoalSubtask,today?:string)=>{const t=liveLinkedTask(s.tasks,st);return !!t&&!!linkedTaskDay(s,t,today).date;};
import type {GoalPlan,Goal,GoalSubtask} from './goal-plan-schema.ts';
export * from './goal-plan-schema.ts';

/**
 * Monthly goals with checklists ("月度目标").
 * A month plan holds goals; a goal holds subtasks. A subtask may be linked to ONE daily task (`taskId`).
 * Time is only ever recorded on the task, so goal "invested" totals read task investment and never add their own.
 * While the linked task is live, the subtask's done state mirrors the task (see syncGoalLinks), so ticking in
 * Today, the task pool or the goal page always agrees.
 */
type TaskLike={id:string;deletedAt:string|null;progress:number;completedDate?:string;date:string;title:string;plans?:unknown[];followUp?:unknown};
type StateLike={goalPlans:GoalPlan[];tasks:TaskLike[];settings:{weekStart:'monday'|'sunday';timezone:string}};

export const liveLinkedTask=<T extends TaskLike>(tasks:T[],st:GoalSubtask)=>st.taskId?tasks.find(t=>t.id===st.taskId&&!t.deletedAt):undefined;

/** True when some subtask disagrees with its live linked task (so a clone + sync is needed). */
export function goalLinksStale(s:StateLike){
 for(const plan of s.goalPlans)for(const goal of plan.goals)for(const st of goal.subtasks){
  const t=liveLinkedTask(s.tasks,st);if(!t||st.status==='cancelled')continue;
  if(t.progress===100?(st.status!=='done'||(t.completedDate&&st.doneDate!==t.completedDate)):st.status==='done')return true;
 }
 return false;
}
/** Mirror each live linked task into its subtask (done state + completion date). Cancelled subtasks stay cancelled. Idempotent. */
export function syncGoalLinks<S extends StateLike>(s:S):S{
 for(const plan of s.goalPlans)for(const goal of plan.goals)for(const st of goal.subtasks){
  const t=liveLinkedTask(s.tasks,st);if(!t||st.status==='cancelled')continue;
  if(t.progress===100){st.status='done';st.doneDate=t.completedDate||st.doneDate||t.date;}
  else if(st.status==='done'){st.status='open';delete st.doneDate;}
 }
 return s;
}

export const findGoal=(s:{goalPlans:GoalPlan[]},month:string,goalId:string)=>{
 const plan=s.goalPlans.find(p=>p.month===month),goal=plan?.goals.find(g=>g.id===goalId);
 if(!plan||!goal)throw Error('目标不存在或已删除，请刷新后重试。');
 return {plan,goal};
};
export const findSubtask=(s:{goalPlans:GoalPlan[]},month:string,goalId:string,subtaskId:string)=>{
 const {plan,goal}=findGoal(s,month,goalId),st=goal.subtasks.find(x=>x.id===subtaskId);
 if(!st)throw Error('子任务不存在或已删除，请刷新后重试。');
 return {plan,goal,st};
};
/** Locate a subtask by its linked task (for task rows). */
export function subtaskForTask(s:{goalPlans:GoalPlan[]},taskId:string){
 for(const plan of s.goalPlans)for(const goal of plan.goals)for(const st of goal.subtasks)if(st.taskId===taskId)return {plan,goal,st};
 return null;
}

export const weekIndex=(plan:Pick<GoalPlan,'month'|'weekStart'>,week:string)=>monthWeeks(plan.month,plan.weekStart).findIndex(w=>w.key===week)+1;

/** Display progress for one goal (0–1) plus the figures shown on its card. Cancelled subtasks are left out of the denominator. */
export function goalProgress(goal:Goal){
 const live=goal.subtasks.filter(x=>x.status!=='cancelled'),done=live.filter(x=>x.status==='done').length;
 const m=goal.measure;
 if(m.kind==='count'){const span=m.target-m.start;return {kind:m.kind,ratio:span>0?Math.max(0,Math.min(1,(m.current-m.start)/span)):0,done,total:live.length,current:m.current,target:m.target,unit:m.unit};}
 if(m.kind==='time')return {kind:m.kind,ratio:m.target>0?Math.min(1,m.current/m.target):0,done,total:live.length,current:m.current,target:m.target,unit:''};
 return {kind:m.kind,ratio:live.length?done/live.length:0,done,total:live.length,current:done,target:live.length,unit:''};
}

export type DueState='overdue'|'soon'|'';
export const dueState=(st:GoalSubtask,today:string):DueState=>{
 if(st.status!=='open'||!st.due)return '';
 if(st.due<today)return 'overdue';
 const soon=new Date(today+'T12:00:00Z');soon.setUTCDate(soon.getUTCDate()+2);
 return st.due<=soon.toISOString().slice(0,10)?'soon':'';
};

export function goalCard<S extends StateLike>(s:S,goal:Goal,today:string){
 const p=goalProgress(goal),open=goal.subtasks.filter(x=>x.status==='open');
 const dues=open.map(x=>x.due).filter(Boolean).sort();
 const investment=investmentByTask(s as never);
 const invested=goal.subtasks.reduce((n,st)=>{const t=liveLinkedTask(s.tasks,st);return n+(t?[...(investment.get(t.id)||new Map()).values()].reduce((a,b)=>a+b,0):0);},0);
 return {...p,remaining:open.length,nextDue:dues[0]||'',overdue:open.filter(x=>dueState(x,today)==='overdue').length,estimate:goal.subtasks.filter(x=>x.status!=='cancelled'&&!liveLinkedTask(s.tasks,x)?.followUp).reduce((n,x)=>n+x.minutes,0)/* 跟进型 subtasks have no estimate */,invested:Math.round(invested)};
}

export function planSummary(plan:GoalPlan){
 const ps=plan.goals.map(g=>({g,p:goalProgress(g)}));
 const must=ps.filter(x=>x.g.priority==='must');
 return {ratio:ps.length?ps.reduce((n,x)=>n+x.p.ratio,0)/ps.length:0,goals:ps.length,complete:ps.filter(x=>x.p.ratio>=1&&(x.p.kind!=='checklist'||x.p.total>0)).length,must:must.length,mustComplete:must.filter(x=>x.p.ratio>=1&&(x.p.kind!=='checklist'||x.p.total>0)).length};
}

/** Open subtasks assigned to the week containing `date`, across month plans, that are not yet on a day (unlinked, or linked to a task with no open day ahead). */
export function weekTodo(s:State,weekKey:string,today?:string){
 const out:{plan:GoalPlan;goal:Goal;st:GoalSubtask}[]=[];
 for(const plan of s.goalPlans)for(const goal of plan.goals)for(const st of goal.subtasks)if(st.week===weekKey&&st.status==='open'&&!onDay(s,st,today))out.push({plan,goal,st});
 return out.sort((a,b)=>(a.st.due||'9999').localeCompare(b.st.due||'9999'));
}

type LinkState={projects:{id:string}[];modules:{id:string;projectId:string}[]};
/** The goal's project and project module, for the task pool's project / module filters. */
export const goalLinkIds=(s:LinkState,goal:Goal)=>{
 const l=goal.link;if(!l)return {projectId:'',moduleId:''};
 if(l.kind==='project')return {projectId:l.id,moduleId:''};
 if(l.kind==='module')return {projectId:s.modules.find(m=>m.id===l.id)?.projectId||'',moduleId:l.id};
 return {projectId:'',moduleId:''};
};
export type PoolFilter={project:string;module:string;weekOnly:boolean};
/**
 * Task pool "Month goals": open subtasks of this month's goals, filtered like the pool (project / module / this week), grouped by goal, sorted by due date.
 * "This month" covers every month the current week touches, so on e.g. 11-30 (week 1 of December) December's goals already show.
 */
export function poolGoalGroups<S extends StateLike&LinkState>(s:S,f:PoolFilter,today:string){
 const week=startOfWeekKey(today,s.settings.weekStart),end=new Date(week+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+6);
 const months=new Set([today.slice(0,7),end.toISOString().slice(0,7),week.slice(0,7)].filter(m=>m>=today.slice(0,7)));
 return s.goalPlans.filter(p=>months.has(p.month)).sort((a,b)=>a.month.localeCompare(b.month)).flatMap(plan=>plan.goals.flatMap(goal=>{
  const ids=goalLinkIds(s,goal);
  if(f.project!=='all'&&ids.projectId!==f.project)return [];
  if(f.module!=='all'&&ids.moduleId!==f.module)return [];
  const items=goal.subtasks.filter(st=>st.status==='open'&&(!f.weekOnly||st.week===week)).map(st=>({plan,goal,st}))
   .sort((a,b)=>(a.st.due||'9999').localeCompare(b.st.due||'9999'));
  return items.length?[{plan,goal,items}]:[];
 }));
}
export const poolGoalCount=<S extends StateLike&LinkState>(s:S,f:PoolFilter,today:string)=>poolGoalGroups(s,f,today).reduce((n,g)=>n+g.items.length,0);
function startOfWeekKey(date:string,weekStart:'monday'|'sunday'){
 const d=new Date(date+'T12:00:00Z'),back=(d.getUTCDay()+(weekStart==='monday'?6:0))%7;d.setUTCDate(d.getUTCDate()-back);return d.toISOString().slice(0,10);
}
