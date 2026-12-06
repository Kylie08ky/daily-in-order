import {z} from 'zod';
import type {State,Command} from './model.ts';
import {businessDate,finished,validateState} from './model.ts';
import {monthKey} from './monthly-plan-schema.ts';
import {goalSchema,goalSubtaskSchema,goalPlanSchema,type GoalPlan} from './goal-plan-schema.ts';
import {findGoal,findSubtask,liveLinkedTask,subtaskForTask,syncGoalLinks} from './goal-plans.ts';
import {planSeconds,planningSignature,remainingMinutes} from './task-plans.ts';

type Apply=(s:State,c:Command,instant?:Date)=>State;
const id=z.string().min(1).max(100).regex(/^[\w.:-]+$/);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stale='记录已更新，请重新打开后核对。';

function planFor(s:State,month:string):GoalPlan{
 let plan=s.goalPlans.find(p=>p.month===month);
 if(!plan){
  if(s.goalPlans.length>=120)throw Error('最多保留 120 个月度目标计划。');
  plan=goalPlanSchema.parse({month,weekStart:s.settings.weekStart});s.goalPlans.push(plan);
 }
 return plan;
}

/** Task fields a goal's link gives to the daily task it creates. */
function linkFields(s:State,link:GoalPlan['goals'][number]['link']){
 if(!link)return {};
 if(link.kind==='project'){const p=s.projects.find(x=>x.id===link.id&&!x.deletedAt);return p?{projectId:p.id}:{};}
 if(link.kind==='module'){const m=s.modules.find(x=>x.id===link.id);return m&&s.projects.some(p=>p.id===m.projectId&&!p.deletedAt)?{projectId:m.projectId,moduleId:m.id}:{};}
 const c=s.life.courses.find(x=>x.id===link.id&&!x.deletedAt);return c?{activity:{kind:'german' as const,refId:c.id,category:c.category}}:{};
}
function assertLink(s:State,link:GoalPlan['goals'][number]['link']){
 if(!link)return;
 const ok=link.kind==='project'?s.projects.some(p=>p.id===link.id&&!p.deletedAt):link.kind==='module'?s.modules.some(m=>m.id===link.id):s.life.courses.some(c=>c.id===link.id&&!c.deletedAt);
 if(!ok)throw Error('关联的项目或模块不存在。');
}

export function applyGoalCommand(input:State,command:Command,instant:Date,apply:Apply):State{
 let s=structuredClone(input);
 const today=businessDate(s.settings,instant),now=instant.toISOString();
 switch(command.type){
  case 'goal.plan.save':{
   const p=z.object({month:monthKey,note:z.string().max(2000),available:z.number().int().min(0).max(44640).nullable()}).parse(command.payload);
   const plan=planFor(s,p.month);plan.note=p.note;plan.available=p.available;break;
  }
  case 'goal.save':{
   const p=z.object({month:monthKey,expected:z.number().int().min(0).optional(),goal:goalSchema.pick({id:true,title:true,link:true,priority:true,measure:true,note:true})}).parse(command.payload);
   assertLink(s,p.goal.link);
   const plan=planFor(s,p.month),old=plan.goals.find(g=>g.id===p.goal.id);
   if(old){if(p.expected!==undefined&&p.expected!==old.rev)throw Error(stale);Object.assign(old,p.goal,{rev:old.rev+1});}
   else{
    if(s.goalPlans.some(x=>x.goals.some(g=>g.id===p.goal.id)))throw Error('目标已存在。');
    if(plan.goals.length>=50)throw Error('每月最多 50 个目标。');
    plan.goals.push(goalSchema.parse({...p.goal,createdAt:now}));
   }
   break;
  }
  case 'goal.remove':{
   const p=z.object({month:monthKey,id}).parse(command.payload),{plan}=findGoal(s,p.month,p.id);
   plan.goals=plan.goals.filter(g=>g.id!==p.id);break;// Linked daily tasks and their time stay as they are.
  }
  case 'goal.progress.set':{
   const p=z.object({month:monthKey,goalId:id,current:z.number().min(0).max(1000000)}).parse(command.payload),{goal}=findGoal(s,p.month,p.goalId);
   if(goal.measure.kind==='checklist')throw Error('勾选型目标按子任务计算进度。');
   goal.measure.current=goal.measure.kind==='time'?Math.round(p.current):p.current;goal.rev++;break;
  }
  case 'goal.subtask.save':{
   // `taskId` links an existing daily task ("关联已有事项"): no new task is made; done state and time stay on that task. '' unlinks (the task stays).
   const p=z.object({month:monthKey,goalId:id,expected:z.number().int().min(0).optional(),taskId:z.union([id,z.literal('')]).optional(),subtask:goalSubtaskSchema.pick({id:true,title:true,criterion:true,minutes:true,due:true,week:true,milestone:true})}).parse(command.payload);
   const {goal}=findGoal(s,p.month,p.goalId),old=goal.subtasks.find(x=>x.id===p.subtask.id);
   if(p.taskId){
    const t=s.tasks.find(x=>x.id===p.taskId&&!x.deletedAt&&!x.templateOnly);
    if(!t)throw Error('要关联的事项不存在或已删除，请刷新后重试。');
    const other=subtaskForTask(s,t.id);
    if(other&&other.st.id!==p.subtask.id)throw Error('这个事项已关联到其他子任务。');
   }
   let st=old;
   if(old){if(p.expected!==undefined&&p.expected!==old.rev)throw Error(stale);Object.assign(old,p.subtask,{rev:old.rev+1});if(p.subtask.milestone===undefined)delete old.milestone;}
   else{
    if(s.goalPlans.some(x=>x.goals.some(g=>g.subtasks.some(st=>st.id===p.subtask.id))))break;// replayed create
    if(goal.subtasks.length>=200)throw Error('每个目标最多 200 个子任务。');
    st=goalSubtaskSchema.parse({...p.subtask,createdAt:now});goal.subtasks.push(st);
   }
   if(st&&p.taskId!==undefined){if(p.taskId)st.taskId=p.taskId;else{delete st.taskId;}}
   break;
  }
  case 'goal.subtask.check':{
   const p=z.object({month:monthKey,goalId:id,id,done:z.boolean(),date:day.optional(),count:z.number().min(0).max(1000000).optional()}).parse(command.payload);
   let {goal,st}=findSubtask(s,p.month,p.goalId,p.id);
   if(st.status==='cancelled')throw Error('子任务已取消，请先恢复。');
   const date=p.date||today;if(p.done&&date>today)throw Error('实际记录不能填写未来日期。');
   const t=liveLinkedTask(s.tasks,st);
   if(t){
    // The daily task is the single source of truth; the subtask follows it (syncGoalLinks).
    if(finished(t)!==p.done)s=apply(s,{type:'task.progress',payload:p.done?{id:t.id,progress:100,date}:{id:t.id,progress:0}},instant);
    ({goal,st}=findSubtask(s,p.month,p.goalId,p.id));
   }else if(p.done&&st.status!=='done'){st.status='done';st.doneDate=date;}
   else if(!p.done&&st.status==='done'){st.status='open';delete st.doneDate;}
   if(p.done&&p.count!==undefined){st.milestoneActual=p.count;if(goal.measure.kind==='count')goal.measure.current=Math.max(goal.measure.current,p.count);}
   break;
  }
  case 'goal.subtask.cancel':{
   const p=z.object({month:monthKey,goalId:id,id,cancelled:z.boolean()}).parse(command.payload),{st}=findSubtask(s,p.month,p.goalId,p.id);
   if(p.cancelled){if(st.status!=='cancelled'){st.status='cancelled';delete st.doneDate;st.rev++;}}
   else if(st.status==='cancelled'){st.status='open';st.rev++;}
   break;
  }
  case 'goal.subtask.move':{
   const p=z.object({month:monthKey,goalId:id,id,to:z.number().int().min(0)}).parse(command.payload),{goal}=findGoal(s,p.month,p.goalId);
   const from=goal.subtasks.findIndex(x=>x.id===p.id);if(from<0)throw Error('子任务不存在或已删除，请刷新后重试。');
   const [item]=goal.subtasks.splice(from,1);goal.subtasks.splice(Math.min(p.to,goal.subtasks.length),0,item);break;
  }
  case 'goal.subtask.schedule':{
   // Puts the subtask on a day: moves its linked daily task, or creates exactly one (the client supplies the id, so retries and other devices reuse it).
   const p=z.object({month:monthKey,goalId:id,id,date:day,taskId:id,start:z.union([z.string().regex(/^\d{2}:\d{2}$/),z.literal('')]).default('')}).parse(command.payload);
   const {goal,st}=findSubtask(s,p.month,p.goalId,p.id);
   if(st.status==='cancelled')throw Error('子任务已取消，请先恢复。');
   if(p.date<today)throw Error('不能安排到过去的日期。');
   const linked=liveLinkedTask(s.tasks,st);
   if(linked){
    if(finished(linked))throw Error('子任务已完成，无需再安排。');
    if(linked.followUp){s=apply(s,{type:'task.followup.next',payload:{id:linked.id,date:p.date}},instant);break;}// 跟进型: the chosen day becomes the next follow-up
    if(linked.plans){
     // A split task: schedule the unscheduled remainder as one new segment through "调整剩余计划" (task.plan.reestimate):
     // the remaining time stays the same, upcoming segments without recorded time are kept, older ones are closed with their history.
     // The client-supplied id names the segment, so a retry finds it and changes nothing.
     if(linked.plans.some(x=>x.id===p.taskId))break;
     const kept=linked.plans.filter(x=>!x.closed&&x.date>=today&&planSeconds(s,linked,x)===0).map(({id,date,start,minutes})=>({id,date,start,minutes}));
     const free=remainingMinutes(linked)-kept.reduce((n,x)=>n+x.minutes,0);
     if(free<=0)throw Error('这个事项剩下的部分都已排好，请在分段安排中调整。');
     s=apply(s,{type:'task.plan.reestimate',payload:{id:linked.id,expected:planningSignature(linked),remaining:Math.round(remainingMinutes(linked)),plans:[...kept,{id:p.taskId,date:p.date,start:p.start,minutes:Math.min(1440,Math.ceil(free))}]}},instant);break;
    }
    if(linked.date===p.date&&linked.start===p.start)break;
    s=apply(s,{type:'task.schedule',payload:{id:linked.id,date:p.date,start:p.start}},instant);break;
   }
   if(st.status==='done')throw Error('子任务已完成，无需再安排。');
   if(s.tasks.some(t=>t.id===p.taskId))throw Error(stale);
   s=apply(s,{type:'task.save',payload:{id:p.taskId,task:{title:st.title,date:p.date,start:p.start,minutes:Math.min(1440,st.minutes||30),note:st.criterion,...linkFields(s,goal.link)}}},instant);
   findSubtask(s,p.month,p.goalId,p.id).st.taskId=p.taskId;break;
  }
  default:throw Error('未知月度目标操作。');
 }
 return syncGoalLinks(validateState(s));
}
