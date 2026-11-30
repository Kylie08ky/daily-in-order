import {z} from 'zod';
import {monthKey,monthWeeks} from './monthly-plan-schema.ts';

const id=z.string().min(1).max(100).regex(/^[\w.:-]+$/);
const day=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/);
const optionalDay=z.union([day,z.literal('')]);
const minutes=z.number().int().min(0).max(44640);
const amount=z.number().min(0).max(1000000);

export const goalLinkSchema=z.object({kind:z.enum(['project','module','course']),id}).nullable();
export const goalMeasureSchema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('checklist')}),
 z.object({kind:z.literal('count'),unit:z.string().trim().max(20).default(''),start:amount,target:amount,current:amount}),
 z.object({kind:z.literal('time'),target:minutes,current:minutes}),
]);
export const goalSubtaskSchema=z.object({
 id,title:z.string().trim().min(1,'请填写子任务标题').max(200),criterion:z.string().trim().max(300).default(''),minutes:minutes.default(0),
 due:optionalDay.default(''),week:optionalDay.default(''),taskId:id.optional(),
 status:z.enum(['open','done','cancelled']).default('open'),doneDate:day.optional(),
 milestone:amount.optional(),milestoneActual:amount.optional(),rev:z.number().int().min(0).default(0),createdAt:z.string()
});
export const goalSchema=z.object({
 id,title:z.string().trim().min(1,'请填写目标名称').max(200),link:goalLinkSchema.default(null),priority:z.enum(['must','want']).default('must'),
 measure:goalMeasureSchema.default({kind:'checklist'}),note:z.string().max(2000).default(''),rev:z.number().int().min(0).default(0),createdAt:z.string(),
 subtasks:z.array(goalSubtaskSchema).max(200).default([])
});
export const goalPlanSchema=z.object({month:monthKey,weekStart:z.enum(['monday','sunday']),note:z.string().max(2000).default(''),available:minutes.nullable().default(null),goals:z.array(goalSchema).max(50).default([])});
export type GoalPlan=z.infer<typeof goalPlanSchema>;
export type Goal=z.infer<typeof goalSchema>;
export type GoalSubtask=z.infer<typeof goalSubtaskSchema>;


export function assertGoalPlans(plans:GoalPlan[]){
 if(new Set(plans.map(p=>p.month)).size!==plans.length)throw Error('存在重复的月度目标计划。');
 const linked=new Set<string>(),ids=new Set<string>();
 for(const plan of plans){
  const weeks=new Set(monthWeeks(plan.month,plan.weekStart).map(w=>w.key));
  for(const goal of plan.goals){
   if(ids.has(goal.id))throw Error('存在重复 ID。');ids.add(goal.id);
   if(goal.measure.kind==='count'&&goal.measure.target<=goal.measure.start)throw Error('目标数量须大于起始数量。');
   if(goal.measure.kind==='time'&&goal.measure.target<=0)throw Error('请填写本月目标时长。');
   for(const st of goal.subtasks){
    if(ids.has(st.id))throw Error('存在重复 ID。');ids.add(st.id);
    if(st.week&&!weeks.has(st.week))throw Error('分配的周不属于这个月。');
    if(st.taskId){if(linked.has(st.taskId))throw Error('同一个当日事项只能关联一个子任务。');linked.add(st.taskId);}
    if(st.status==='done'&&!st.doneDate)throw Error('已完成的子任务缺少完成日期。');
   }
  }
 }
}

