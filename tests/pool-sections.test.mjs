import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {goalCard,weekTodo} from '../lib/goal-plans.ts';
import {poolSections,goalTaskIds} from '../lib/pool-sections.ts';

const now=new Date('2026-12-02T10:00:00Z'),today='2026-12-02',M='2026-12';
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);
const all={project:'all',module:'all',weekOnly:false};
const sub=(s,id)=>s.goalPlans.find(p=>p.month===M).goals.find(g=>g.id==='g1').subtasks.find(x=>x.id===id);
const task=(s,id)=>s.tasks.find(t=>t.id===id);
// Tasks waiting for a day, as the calendar pool receives them (finished ones included on purpose: the pool must drop them itself).
const loose=s=>s.tasks.filter(t=>!t.deletedAt&&!t.templateOnly&&!t.date&&!t.plans?.length);
const saveSub=(s,id,title,extra={})=>run(s,'goal.subtask.save',{month:M,goalId:'g1',...extra,subtask:{id,title,criterion:'',minutes:60,due:'',week:'2026-11-30'}});

function fixture(){
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 s=run(s,'task.save',{id:'neo',task:{title:'Synthetic Neo4j 02',date:'',minutes:90}});
 s=run(s,'task.save',{id:'misc',task:{title:'Synthetic errand',date:'',minutes:20}});
 s=run(s,'task.save',{id:'done1',task:{title:'Synthetic finished errand',date:'',minutes:20}});
 s=run(s,'task.progress',{id:'done1',progress:100,date:today});
 s=run(s,'template.save',{id:'tpl-stage',task:{title:'Synthetic course block',minutes:60},kind:'stage'});
 s=run(s,'template.save',{id:'tpl-long',task:{title:'Synthetic language practice',minutes:30},kind:'long-term'});
 s=run(s,'template.use',{id:'tpl-stage',newId:'exec1',date:today});
 s=run(s,'tasks.unschedule',{ids:['exec1']});// a stage execution waiting for a day
 s=run(s,'task.record',{id:'neo',minutes:45,date:'2026-12-01'});// history recorded before linking
 s=run(s,'tasks.unschedule',{ids:['neo']});// back in the pool, history kept
 s=run(s,'goal.save',{month:M,goal:{id:'g1',title:'Synthetic course goal',link:null,priority:'must',measure:{kind:'checklist'},note:''}});
 return s;
}
const ids=sec=>({
 goals:sec.goals.flatMap(g=>g.items.map(x=>x.st.taskId).filter(Boolean)),
 resident:sec.resident.flatMap(r=>r.pending.map(t=>t.id)),
 other:sec.other.map(t=>t.id),
});
function assertExclusive(s){
 const sec=poolSections(s,loose(s),all,today),x=ids(sec);
 const every=[...x.goals,...x.resident,...x.other];
 assert.equal(new Set(every).size,every.length,'no task appears in two tabs');
 const items=sec.goals.reduce((n,g)=>n+g.items.length,0)+sec.resident.reduce((n,r)=>n+r.entries.length+r.pending.length,0)+sec.other.length;
 assert.equal(sec.counts.goals+sec.counts.resident+sec.counts.other,sec.counts.all,'tab counts add up to All');
 assert.equal(items,sec.counts.all,'All shows each item once');
 return {sec,x};
}

test('a subtask can link an existing task: no new task, done state and time stay on the original, history kept',()=>{
 let s=fixture();const count=s.tasks.length;
 s=saveSub(s,'sub-neo','Neo4j 02',{taskId:'neo'});
 assert.equal(s.tasks.length,count,'no new daily task');
 assert.equal(sub(s,'sub-neo').taskId,'neo');
 assert.ok(weekTodo(s,'2026-11-30',today).some(x=>x.st.id==='sub-neo'),'a linked task with no day still counts as "this week, not on a day yet" on Today');
 const g=s.goalPlans[0].goals[0];assert.equal(goalCard(s,g,today).invested,45,'time recorded before linking counts for the goal');
 s=run(s,'goal.subtask.check',{month:M,goalId:'g1',id:'sub-neo',done:true});
 assert.equal(task(s,'neo').progress,100,'ticking the subtask completes the original task');
 s=run(s,'task.progress',{id:'neo',progress:0});assert.equal(sub(s,'sub-neo').status,'open','reopening the task reopens the subtask');
 assert.throws(()=>saveSub(s,'sub-dup','Duplicate',{taskId:'neo'}),/其他子任务/,'one task links to one subtask');
 assert.throws(()=>saveSub(s,'sub-x','Missing',{taskId:'nope'}),/不存在/);
 // Linking a task that is already done ticks the subtask.
 s=saveSub(s,'sub-done','Finished',{taskId:'done1'});assert.equal(sub(s,'sub-done').status,'done');
 // Unlinking keeps the task.
 s=saveSub(s,'sub-neo','Neo4j 02',{taskId:'',expected:sub(s,'sub-neo').rev});
 assert.equal(sub(s,'sub-neo').taskId,undefined);assert.ok(task(s,'neo'));
});

test('pool tabs are exclusive: linked tasks only under Month goals, finished tasks hidden, counts add up to All',()=>{
 let s=fixture();
 let {sec,x}=assertExclusive(s);
 assert.deepEqual(x.other,['neo','misc'],'before linking, Neo4j 02 is an other to-do; the finished errand is hidden');
 assert.deepEqual(x.resident,['exec1']);assert.deepEqual(sec.resident.map(r=>r.entries.map(e=>e.id)),[['tpl-long'],['tpl-stage']]);
 s=saveSub(s,'sub-neo','Neo4j 02',{taskId:'neo'});
 s=saveSub(s,'sub-exec','Course block',{taskId:'exec1'});
 s=saveSub(s,'sub-free','Unlinked subtask');
 ({sec,x}=assertExclusive(s));
 assert.deepEqual(x.goals.sort(),['exec1','neo']);assert.deepEqual(x.other,['misc']);assert.deepEqual(x.resident,[]);
 assert.deepEqual([...goalTaskIds(s,today)].sort(),['exec1','neo']);
 assert.deepEqual(sec.counts,{goals:3,resident:2,other:1,all:6});
 // Ticking a one-off removes it from the pool.
 s=run(s,'task.progress',{id:'misc',progress:100,date:today});
 ({sec}=assertExclusive(s));assert.equal(sec.counts.other,0);
 // A cancelled subtask gives its task back to the other tabs.
 s=run(s,'goal.subtask.cancel',{month:M,goalId:'g1',id:'sub-neo',cancelled:true});
 ({x}=assertExclusive(s));assert.deepEqual(x.other,['neo']);
 // Project filters never bring a linked task back into another tab.
 s=run(s,'project.save',{id:'p1',project:{name:'Synthetic project',color:'#70845c',status:'active'},modules:[]});
 const filtered=poolSections(s,loose(s),{...all,project:''},today);
 assert.ok(!filtered.resident.some(r=>r.pending.some(t=>t.id==='exec1')));
});

test('a stage entry can be finished and archived in one tap; it leaves the pool and stays restorable',()=>{
 let s=fixture();
 s=run(s,'template.status',{id:'tpl-stage',status:'archived'});
 const sec=poolSections(s,loose(s),all,today);
 assert.deepEqual(sec.resident.find(r=>r.kind==='stage').entries,[]);
 assert.equal(s.templates.find(t=>t.id==='tpl-stage').status,'archived');
 const pool=fs.readFileSync('app/resident-pool.tsx','utf8');
 assert.ok(pool.includes("residentKind(t)==='stage'&&<button className=\"resident-icon resident-finish\""),'only stage entries get the button');
 assert.ok(pool.includes("payload:{id:t.id,status:'archived'}"));
 const ui=fs.readFileSync('app/goal-ui.tsx','utf8');
 assert.ok(ui.includes("ui('关联已有事项（可不填）')"),'the subtask editor offers existing tasks');
});
