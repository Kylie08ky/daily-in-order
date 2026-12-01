import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validateState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {encodeState,decodeState} from '../lib/snapshot-codec.ts';
import {investmentByTask} from '../lib/task-investment.ts';
import {goalProgress,goalCard,planSummary,dueState,weekTodo,subtaskForTask} from '../lib/goal-plans.ts';
import {monthWeeks} from '../lib/monthly-plan-schema.ts';

const now=new Date('2026-11-30T10:00:00Z');
const run=(s,type,payload,at=now)=>applyCommand(s,{type,payload},at);
const M='2026-12',weeks=monthWeeks(M,'monday').map(w=>w.key);
const goal=(s,id,title,extra={})=>run(s,'goal.save',{month:M,goal:{id,title,link:null,priority:'must',measure:{kind:'checklist'},note:'',...extra}});
const sub=(s,goalId,id,extra={})=>run(s,'goal.subtask.save',{month:M,goalId,subtask:{id,title:'Synthetic '+id,criterion:'',minutes:60,due:'',week:'',...extra}});
const find=(s,goalId,id)=>s.goalPlans.find(p=>p.month===M).goals.find(g=>g.id===goalId).subtasks.find(x=>x.id===id);
const g=(s,id)=>s.goalPlans.find(p=>p.month===M).goals.find(x=>x.id===id);

function december(){
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 s=run(s,'project.save',{id:'thesis',project:{name:'Synthetic thesis',color:'#70845c',status:'active'},modules:[]});
 for(const [i,id] of ['a','b','c'].entries()){s=goal(s,id,'Synthetic goal '+id,i===0?{link:{kind:'project',id:'thesis'}}:{priority:i===2?'want':'must'});for(let n=1;n<=5;n++)s=sub(s,id,id+n,{week:weeks[(n-1)%weeks.length],due:'2026-12-0'+(n+1)});}
 return s;
}

test('December plan with 3 goals × 5 subtasks: ticking updates progress; cancelled items leave the denominator but stay recorded',()=>{
 let s=december();
 assert.equal(s.goalPlans.length,1);assert.deepEqual(s.goalPlans[0].goals.map(x=>x.subtasks.length),[5,5,5]);
 for(const id of ['a1','a2'])s=run(s,'goal.subtask.check',{month:M,goalId:'a',id,done:true,date:'2026-11-30'});
 assert.deepEqual([goalProgress(g(s,'a')).done,goalProgress(g(s,'a')).total],[2,5]);assert.equal(goalProgress(g(s,'a')).ratio,.4);
 s=run(s,'goal.subtask.cancel',{month:M,goalId:'a',id:'a5',cancelled:true});
 assert.deepEqual([goalProgress(g(s,'a')).done,goalProgress(g(s,'a')).total],[2,4]);assert.equal(find(s,'a','a5').status,'cancelled');
 assert.equal(find(s,'a','a1').doneDate,'2026-11-30');
 for(const id of ['b1','b2','b3','b4','b5'])s=run(s,'goal.subtask.check',{month:M,goalId:'b',id,done:true});
 const sum=planSummary(s.goalPlans[0]);assert.deepEqual([sum.goals,sum.complete,sum.must,sum.mustComplete],[3,1,2,1]);
 s=run(s,'goal.subtask.check',{month:M,goalId:'a',id:'a1',done:false});assert.equal(find(s,'a','a1').status,'open');assert.equal(find(s,'a','a1').doneDate,undefined);
 assert.throws(()=>run(s,'goal.subtask.check',{month:M,goalId:'a',id:'a2',done:true,date:'2026-12-05'}),/未来日期/);
});

test('a subtask put on a day creates one linked daily task; completing either side ticks the other, and undo reopens both',()=>{
 let s=december();
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a1',date:'2026-11-30',taskId:'task-a1'});
 const t=()=>s.tasks.find(x=>x.id==='task-a1');
 assert.deepEqual([t().title,t().date,t().minutes,t().projectId],['Synthetic a1','2026-11-30',60,'thesis']);
 assert.equal(find(s,'a','a1').taskId,'task-a1');assert.equal(subtaskForTask(s,'task-a1').st.id,'a1');
 // Completing on Today (the daily task) ticks the subtask.
 s=run(s,'task.progress',{id:'task-a1',progress:100,date:'2026-11-30'});
 assert.deepEqual([find(s,'a','a1').status,find(s,'a','a1').doneDate],['done','2026-11-30']);
 // Undoing on Today unticks it.
 s=run(s,'task.progress',{id:'task-a1',progress:0});assert.equal(find(s,'a','a1').status,'open');
 // Ticking the subtask (goal page or pool) completes the daily task; unticking reopens it.
 s=run(s,'goal.subtask.check',{month:M,goalId:'a',id:'a1',done:true});assert.equal(t().progress,100);assert.equal(find(s,'a','a1').status,'done');
 s=run(s,'goal.subtask.check',{month:M,goalId:'a',id:'a1',done:false});assert.equal(t().progress,0);assert.equal(find(s,'a','a1').status,'open');
 // Scheduling again (another device, a retry, or a new date) never makes a second task.
 const count=s.tasks.length;
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a1',date:'2026-11-30',taskId:'task-a1'});
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a1',date:'2026-12-03',taskId:'other-id'});
 assert.equal(s.tasks.length,count);assert.equal(t().date,'2026-12-03');assert.ok(!s.tasks.some(x=>x.id==='other-id'));
 assert.throws(()=>run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a2',date:'2026-11-29',taskId:'x'}),/过去的日期/);
});

test('overdue subtasks are only flagged, never moved; "this week" lists unscheduled items of the week',()=>{
 let s=december();
 const before=structuredClone(find(s,'a','a1'));
 assert.equal(dueState(find(s,'a','a1'),'2026-12-03'),'overdue');assert.equal(dueState(find(s,'a','a2'),'2026-12-01'),'soon');assert.equal(dueState(find(s,'a','a4'),'2026-11-30'),'');
 s=run(s,'goal.plan.save',{month:M,note:'',available:null},new Date('2026-12-04T10:00:00Z'));
 assert.deepEqual(find(s,'a','a1'),before);assert.equal(goalCard(s,g(s,'a'),'2026-12-04').overdue,2);
 assert.deepEqual(weekTodo(s,weeks[0],'2026-11-30').map(x=>x.st.id),['a1','b1','c1']);
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'b',id:'b1',date:'2026-11-30',taskId:'task-b1'});
 assert.deepEqual(weekTodo(s,weeks[0],'2026-11-30').map(x=>x.st.id),['a1','c1']);
});

test('time on a linked task is counted once: project statistics and the goal card read the same record',()=>{
 let s=december();
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a1',date:'2026-11-30',taskId:'task-a1'});
 s=run(s,'task.record',{id:'task-a1',date:'2026-11-30',minutes:45},new Date('2026-11-30T15:00:00Z'));
 s=run(s,'goal.subtask.check',{month:M,goalId:'a',id:'a1',done:true});
 const byTask=[...(investmentByTask(s).get('task-a1')||new Map()).values()].reduce((a,b)=>a+b,0);
 assert.equal(byTask,45);assert.equal(goalCard(s,g(s,'a'),'2026-11-30').invested,45);
 assert.equal(s.tasks.filter(t=>t.projectId==='thesis').reduce((n,t)=>n+(t.actual||0),0),45);
 assert.equal(s.sessions.length,1);
});

test('round trip, replayed creates and stale edits do not duplicate or overwrite',()=>{
 let s=december();
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'a',id:'a1',date:'2026-11-30',taskId:'task-a1'});
 const back=decodeState(encodeState(s));assert.deepEqual(back,s);assert.deepEqual(validateState(JSON.parse(JSON.stringify(s))),s);
 const again=sub(s,'a','a1',{title:'Synthetic a1'});assert.equal(g(again,'a').subtasks.length,5);
 const replay=run(s,'goal.subtask.save',{month:M,goalId:'b',subtask:{id:'a1',title:'dup',criterion:'',minutes:0,due:'',week:''}});
 assert.equal(replay.goalPlans[0].goals.flatMap(x=>x.subtasks).filter(x=>x.id==='a1').length,1);
 const edited=run(s,'goal.subtask.save',{month:M,goalId:'a',expected:0,subtask:{id:'a2',title:'Renamed',criterion:'',minutes:30,due:'',week:''}});
 assert.throws(()=>run(edited,'goal.subtask.save',{month:M,goalId:'a',expected:0,subtask:{id:'a2',title:'Older edit',criterion:'',minutes:30,due:'',week:''}}),/记录已更新/);
 assert.throws(()=>run(s,'goal.subtask.save',{month:M,goalId:'a',subtask:{id:'zz',title:'x',criterion:'',minutes:0,due:'',week:'2026-11-23'}}),/不属于这个月/);
});

test('count goals take a manual current value; a milestone tick can record the actual amount',()=>{
 let s=goal(emptyState(),'eg','Synthetic Easy German',{measure:{kind:'count',unit:'videos',start:16,target:64,current:16}});
 s=sub(s,'eg','m1',{milestone:24,due:'2026-12-06'});
 s=run(s,'goal.subtask.check',{month:M,goalId:'eg',id:'m1',done:true,count:26});
 assert.equal(g(s,'eg').measure.current,26);assert.equal(find(s,'eg','m1').milestoneActual,26);
 s=run(s,'goal.progress.set',{month:M,goalId:'eg',current:40});assert.equal(goalProgress(g(s,'eg')).ratio,0.5);
 assert.throws(()=>goal(emptyState(),'bad','x',{measure:{kind:'count',unit:'',start:5,target:5,current:5}}),/大于起始/);
});
