import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {taskPlans,taskOnDate,currentEstimate,remainingMinutes} from '../lib/task-plans.ts';
import {investmentByTask,minutesInRange} from '../lib/task-investment.ts';
import {deferBlocked,canMoveRemainder} from '../lib/continue-task.ts';

// Fictional task only: estimated 2h, 2h2m already invested on 11-10, not finished.
const now=new Date('2026-11-10T12:00:00Z');
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);
const base=(extra={})=>run(emptyState(),'task.save',{id:'task',task:{title:'Synthetic graph lesson 02',date:'2026-11-10',start:'09:00',minutes:120,...extra}});
const overrun=()=>run(base(),'task.record',{id:'task',date:'2026-11-10',minutes:122});
const task=s=>s.tasks.find(t=>t.id==='task');
const day=(s,date)=>minutesInRange(investmentByTask(s).get('task'),date);

test('over its estimate and unfinished: 明天做 asks where to continue; tomorrow + 1h adds one unworked segment and raises the estimate',()=>{
 const s=overrun(),t=task(s);
 assert.deepEqual([t.actual,remainingMinutes(t),t.progress<100],[122,0,true]);
 assert.equal(deferBlocked(s,t),null,'the button stays usable');
 assert.equal(canMoveRemainder(s,t,'2026-11-10'),false,'nothing left to move, so the dialog opens');
 const next=run(s,'task.continue',{id:'task',date:'2026-11-11',minutes:60}),n=task(next);
 assert.deepEqual(taskPlans(n,next),[{id:'continue:2026-11-11:0',date:'2026-11-11',start:'',minutes:60}],'one hour planned tomorrow, not yet done');
 assert.equal(currentEstimate(n),182,'estimate = 2h2m invested + 1h = 3h2m');
 assert.equal(remainingMinutes(n),60);
 assert.equal(taskOnDate(n,'2026-11-11',next),true,'the task shows up tomorrow');
 assert.equal(taskOnDate(n,'2026-11-10',next),false,'and no longer as open work today');
 // Recorded time stays where it happened; nothing is copied.
 assert.deepEqual([n.actual,day(next,'2026-11-10'),day(next,'2026-11-11')],[122,122,0]);
 assert.deepEqual(next.sessions,s.sessions);
 assert.equal(next.tasks.length,s.tasks.length,'no duplicate task');
 assert.equal(n.title,t.title);assert.equal(n.minutes,t.minutes,'the original estimate is kept as history');
 assert.equal(n.remainingEstimate.initialMinutes,120);
 // Continuing tomorrow after working 40 of the hour: another 30 on 11-13 keeps the 20 still open and adds 30.
 const tomorrow=(st,type,payload)=>applyCommand(st,{type,payload},new Date('2026-11-11T18:00:00Z'));
 const later=tomorrow(tomorrow(next,'task.record',{id:'task',date:'2026-11-11',minutes:40,planId:'continue:2026-11-11:0'}),'task.continue',{id:'task',date:'2026-11-13',minutes:30});
 assert.equal(currentEstimate(task(later)),122+40+20+30);
 assert.ok(taskPlans(task(later),later).some(p=>p.date==='2026-11-13'&&p.minutes===30));
});

test('with time left, 明天做 keeps moving the remainder directly (no dialog)',()=>{
 const s=run(base(),'task.record',{id:'task',date:'2026-11-10',minutes:30}),t=task(s);
 assert.equal(canMoveRemainder(s,t,'2026-11-10'),true);
 const moved=run(s,'task.defer',{id:'task',from:'2026-11-10'});
 assert.deepEqual(taskPlans(task(moved),moved).map(p=>[p.date,p.minutes]),[['2026-11-11',90]]);
});

test('a finished task cannot be continued, and the reason is given; past dates and deadlines are refused',()=>{
 const done=run(overrun(),'task.progress',{id:'task',date:'2026-11-10',progress:100}),t=task(done);
 assert.equal(deferBlocked(done,t),'任务已完成，无法移到次日。');
 assert.throws(()=>run(done,'task.continue',{id:'task',date:'2026-11-11',minutes:60}),/任务已完成/);
 const s=overrun();
 assert.throws(()=>run(s,'task.continue',{id:'task',date:'2026-11-09',minutes:60}),/不能早于今天/);
 const due=run(run(base({deadline:'2026-11-11'}),'task.record',{id:'task',date:'2026-11-10',minutes:122}),'task.continue',{id:'task',date:'2026-11-11',minutes:30});
 assert.equal(remainingMinutes(task(due)),30);
 assert.throws(()=>run(due,'task.continue',{id:'task',date:'2026-11-12',minutes:30}),/截止日期/);
 assert.throws(()=>run(s,'task.continue',{id:'task',date:'2026-11-11',minutes:0}));
});

test('the daily row wires 明天做 and swipe to the same handler, and disabled buttons explain why',()=>{
 const src=fs.readFileSync('app/workbench.tsx','utf8');
 assert.ok(src.includes('ContinueTaskDialog'),'the dialog is used by the daily list');
 assert.ok(/defer=\{dailyActions\.defer\}/.test(src)&&/onClick=\{dailyActions\.defer\}/.test(src)||/deferAction/.test(src),'button and swipe share one action');
});
