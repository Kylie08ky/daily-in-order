import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {weekTodo} from '../lib/goal-plans.ts';
import {linkedTaskDay} from '../lib/goal-task-day.ts';

const M='2026-12',today='2026-12-02',now=new Date('2026-12-02T10:00:00Z');
const run=(s,type,payload,at=now)=>applyCommand(s,{type,payload},at);
const task=(s,id)=>s.tasks.find(t=>t.id===id);

// A task split earlier: one 60m segment on 11/14 (long past), 49m done, 1h 11m left with no day.
function splitTask(){
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 s=run(s,'task.save',{id:'neo',task:{title:'Synthetic Neo4j 02',date:'',minutes:120}},new Date('2026-11-13T10:00:00Z'));
 s=run(s,'task.plan.save',{id:'neo',planId:'a',date:'2026-11-14',start:'',minutes:60},new Date('2026-11-13T10:00:00Z'));
 s=run(s,'task.record',{id:'neo',minutes:49,date:'2026-11-14'},new Date('2026-11-14T18:00:00Z'));
 s=run(s,'task.save',{id:'plain',task:{title:'Synthetic Neo4j 03',date:'',minutes:60}});
 s=run(s,'goal.save',{month:M,goal:{id:'g',title:'Synthetic course',link:null,priority:'must',measure:{kind:'checklist'},note:''}});
 const sub=(id,taskId)=>{s=run(s,'goal.subtask.save',{month:M,goalId:'g',taskId,subtask:{id,title:id,criterion:'',minutes:60,due:'',week:'2026-11-30'}});};
 sub('s-neo','neo');sub('s-plain','plain');
 return s;
}

test('a linked split task whose segments are past shows "to schedule" with the remaining time, not its first segment date',()=>{
 const s=splitTask(),t=task(s,'neo');
 assert.equal(t.date==='2026-11-14'||!!t.plans,true,'the stored date is only the first segment');
 assert.deepEqual(linkedTaskDay(s,t,today),{date:'',pending:71,planned:true,split:true});
 assert.deepEqual(linkedTaskDay(s,task(s,'plain'),today),{date:'',pending:60,planned:false,split:false},'never scheduled: just "linked"');
 assert.deepEqual(weekTodo(s,'2026-11-30',today).map(x=>x.st.id),['s-neo','s-plain'],'both still need a day this week');
});

test('scheduling such a subtask adds one segment for the remainder (closing the overdue one) instead of failing; retries change nothing',()=>{
 let s=splitTask();const count=s.tasks.length;
 s=run(s,'goal.subtask.schedule',{month:M,goalId:'g',id:'s-neo',date:'2026-12-03',taskId:'seg-1'});
 const t=task(s,'neo');
 assert.equal(s.tasks.length,count,'no new task');
 assert.deepEqual(t.plans.filter(p=>!p.closed).map(p=>[p.id,p.date,p.minutes]),[['seg-1','2026-12-03',71]]);
 assert.equal(t.plans.find(p=>p.id==='a').closed,true);
 assert.deepEqual(linkedTaskDay(s,t,today),{date:'2026-12-03',pending:0,planned:true,split:true});
 assert.deepEqual(run(s,'goal.subtask.schedule',{month:M,goalId:'g',id:'s-neo',date:'2026-12-03',taskId:'seg-1'}).tasks,s.tasks,'a retry changes nothing');
 assert.throws(()=>run(s,'goal.subtask.schedule',{month:M,goalId:'g',id:'s-neo',date:'2026-12-04',taskId:'seg-2'}),/都已排好/);
 assert.deepEqual(weekTodo(s,'2026-11-30',today).map(x=>x.st.id),['s-plain']);
});

test('subtask rows read the real day of the linked task, never task.date',()=>{
 const ui=fs.readFileSync('app/goal-ui.tsx','utf8');
 assert.ok(!/task\??\.date/.test(ui),'goal UI never reads task.date');
 assert.ok(ui.includes("tr('待安排 {0}',fmt(day.pending))"));
});
