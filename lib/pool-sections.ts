import {type State,type Task,finished} from './model.ts';
import {residentKind,residentAvailable,type Resident,type ResidentKind} from './resident-tasks.ts';
import {poolGoalGroups,liveLinkedTask,type PoolFilter} from './goal-plans.ts';

/**
 * Task pool tabs, mutually exclusive:
 * - "本月目标": open subtasks of the goals the current week touches, grouped by goal;
 * - "常驻": long-term + stage entries and their executions waiting for a day;
 * - "其他待办": one-off tasks that are not linked to a goal.
 * A task linked to an open subtask shown under "本月目标" appears there only (filters do not bring it back elsewhere).
 * Finished tasks never show. "全部" is the sum of the three tabs, with nothing counted twice.
 */
export type PoolSection={kind:ResidentKind;entries:Resident[];pending:Task[]};
export function goalTaskIds(s:State,today:string){
 const ids=new Set<string>();
 for(const g of poolGoalGroups(s,{project:'all',module:'all',weekOnly:false},today))for(const x of g.items){const t=liveLinkedTask(s.tasks,x.st);if(t)ids.add(t.id);}
 return ids;
}
export function poolSections(s:State,loose:Task[],f:PoolFilter,today:string){
 const matches=(t:{projectId:string;moduleId:string})=>(f.project==='all'||t.projectId===f.project)&&(f.module==='all'||t.moduleId===f.module);
 const taken=goalTaskIds(s,today);
 const open=loose.filter(t=>!t.deletedAt&&!finished(t)&&!taken.has(t.id)&&matches(t));
 const goals=poolGoalGroups(s,f,today);
 const resident:PoolSection[]=(['long-term','stage'] as const).map(kind=>({kind,
  entries:s.templates.filter(e=>matches(e.task)&&residentKind(e)===kind&&residentAvailable(s,e)),
  pending:open.filter(t=>t.sourceTemplateId&&residentKind(s.templates.find(e=>e.id===t.sourceTemplateId))===kind)}));
 const other=open.filter(t=>!t.sourceTemplateId);
 const counts={goals:goals.reduce((n,g)=>n+g.items.length,0),resident:resident.reduce((n,r)=>n+r.entries.length+r.pending.length,0),other:other.length,all:0};
 counts.all=counts.goals+counts.resident+counts.other;
 return {goals,resident,other,counts};
}
