import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {taskPlans,rawPlans,currentEstimate,remainingMinutes} from '../lib/task-plans.ts';
import {investmentByTask,minutesInRange} from '../lib/task-investment.ts';
import {tasksForDay,datesSignature} from '../lib/task-completion.ts';
import {linkedTaskDay} from '../lib/goal-task-day.ts';
import {followUpStats,followUpNext} from '../lib/follow-up.ts';

// Fictional data only. A task waiting on an outside reply: worked 12/1, 12/2, 12/4 (3h 25m), one more day planned on 12/7.
const at=iso=>(s,type,payload)=>applyCommand(s,{type,payload},new Date(iso));
const dec4=at('2026-12-04T17:00:00Z'),dec7=at('2026-12-07T17:00:00Z'),dec8=at('2026-12-08T17:00:00Z');
const M='2026-12';
const task=s=>s.tasks.find(t=>t.id==='mentor');
const sub=s=>s.goalPlans.find(p=>p.month===M).goals[0].subtasks[0];
const day=(s,date)=>minutesInRange(investmentByTask(s).get('mentor'),date);
const listed=(s,date)=>tasksForDay(s,date).some(t=>t.id==='mentor');
const open=s=>rawPlans(task(s)).filter(p=>!p.closed);

function fixture(){
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 s=dec4(s,'task.save',{id:'mentor',task:{title:'Synthetic: read the advisor’s field and send a contact email',date:'2026-12-01',minutes:300}});
 s.tasks[0].plans=[{id:'d1',date:'2026-12-01',start:'',minutes:60},{id:'d2',date:'2026-12-02',start:'',minutes:60},{id:'d4',date:'2026-12-04',start:'',minutes:60},{id:'d7',date:'2026-12-07',start:'',minutes:120}];
 for(const [planId,date,minutes] of [['d1','2026-12-01',60],['d2','2026-12-02',80],['d4','2026-12-04',65]])s=dec4(s,'task.record',{id:'mentor',date,minutes,planId});
 s=dec4(s,'goal.save',{month:M,goal:{id:'g1',title:'Synthetic thesis start',link:null,priority:'must',measure:{kind:'checklist'},note:''}});
 s=dec4(s,'goal.subtask.save',{month:M,goalId:'g1',taskId:'mentor',subtask:{id:'sub1',title:'Synthetic contact advisor',criterion:'',minutes:120,due:'2026-12-15',week:''}});
 return s;
}

test('converting to 跟进型 keeps 3h 25m on 12/1, 12/2, 12/4, merges the unworked plan into one next follow-up (12/07) and drops the estimate',()=>{
 const before=fixture();
 assert.ok(currentEstimate(task(before))>0);
 const s=dec4(before,'task.followup.convert',{id:'mentor',on:true}),t=task(s);
 assert.deepEqual(t.followUp,{initialMinutes:300,note:''},'the initial estimate is kept as a record');
 assert.deepEqual([t.minutes,currentEstimate(t),remainingMinutes(t),t.remainingEstimate],[0,0,0,undefined],'no estimate, so nothing is "over"');
 assert.deepEqual([t.actual,day(s,'2026-12-01'),day(s,'2026-12-02'),day(s,'2026-12-04')],[205,60,80,65]);
 assert.deepEqual(open(s).map(p=>[p.date,p.minutes]),[['2026-12-07',0]],'one next follow-up day');
 assert.deepEqual(rawPlans(t).filter(p=>p.closed).map(p=>p.date),['2026-12-01','2026-12-02','2026-12-04'],'worked days stay as history');
 assert.deepEqual(followUpStats(s,t),{count:3,total:205,next:'2026-12-07',note:''},'跟进中 · 下次 12-07 · 已跟进 3 次 · 累计 3h 25m');
 assert.deepEqual(linkedTaskDay(s,t,'2026-12-04'),{date:'2026-12-07',pending:0,planned:true,split:false,followUp:'2026-12-07'},'the goal subtask shows 下次跟进 12/07');
 assert.ok(['2026-12-01','2026-12-02','2026-12-04','2026-12-07'].every(d=>listed(s,d)));
 assert.equal(s.tasks.length,before.tasks.length,'no duplicate task');
 assert.equal(dec4(s,'task.followup.convert',{id:'mentor',on:true}),s,'converting twice changes nothing');
});

test('12/7: after working, 定下次跟进 12/9 keeps 12/7’s time; 12/9 has the task, 12/8 does not; only one future follow-up day',()=>{
 let s=dec4(fixture(),'task.followup.convert',{id:'mentor',on:true});
 s=dec7(s,'task.record',{id:'mentor',date:'2026-12-07',minutes:30,planId:open(s)[0].id});
 s=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-09',note:'12/7 联系第三位'});
 assert.equal(day(s,'2026-12-07'),30);
 assert.deepEqual([listed(s,'2026-12-07'),listed(s,'2026-12-08'),listed(s,'2026-12-09')],[true,false,true]);
 assert.deepEqual(open(s).map(p=>p.date),['2026-12-09']);
 assert.equal(task(s).followUp.note,'12/7 联系第三位');
 assert.deepEqual(followUpStats(s,task(s)).count,4);
 // Moving it again replaces the pending day (an unworked day is not kept), and repeating the same choice is a no-op.
 const moved=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-10'});
 assert.deepEqual(open(moved).map(p=>p.date),['2026-12-10']);
 assert.deepEqual(dec7(moved,'task.followup.next',{id:'mentor',date:'2026-12-10'}).tasks,moved.tasks);
 assert.throws(()=>dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-06'}),/不能早于今天/);
 assert.throws(()=>dec7(s,'task.continue',{id:'mentor',date:'2026-12-09',minutes:60}),/下次跟进日期/);
 assert.throws(()=>dec7(s,'task.plan.reestimate',{id:'mentor',expected:'',remaining:60,plans:[]}),/下次跟进日期/);
});

test('12/8: 完成，日期 12/8 removes the 12/9 follow-up and ticks the goal subtask on 12/8',()=>{
 let s=dec4(fixture(),'task.followup.convert',{id:'mentor',on:true});
 s=dec7(s,'task.record',{id:'mentor',date:'2026-12-07',minutes:30,planId:open(s)[0].id});
 s=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-09'});
 const count=s.tasks.length;
 s=dec8(s,'task.finish.on',{id:'mentor',expected:datesSignature(task(s)),date:'2026-12-08'});
 const t=task(s);
 assert.equal(t.progress,100);assert.equal(t.completedDate,'2026-12-08');
 assert.equal(rawPlans(t).some(p=>p.date==='2026-12-09'),false,'the pending follow-up day is deleted');
 assert.deepEqual(taskPlans(t,s),[]);
 assert.deepEqual([listed(s,'2026-12-08'),listed(s,'2026-12-09')],[true,false]);
 assert.equal(followUpNext(t),'');
 assert.deepEqual([sub(s).status,sub(s).doneDate],['done','2026-12-08']);
 assert.deepEqual([t.actual,day(s,'2026-12-07')],[235,30],'all recorded time is kept');
 assert.equal(s.tasks.length,count);
 // A completion on a past day also works from a later day.
 let late=dec4(fixture(),'task.followup.convert',{id:'mentor',on:true});
 late=dec8(late,'task.finish.on',{id:'mentor',expected:datesSignature(task(late)),date:'2026-12-05'});
 assert.deepEqual([task(late).completedDate,sub(late).doneDate,open(late).length],['2026-12-05','2026-12-05',0]);
});

test('scheduling the linked goal subtask sets the next follow-up instead of adding a timed segment; new follow-up tasks need no estimate',()=>{
 let s=dec4(fixture(),'task.followup.convert',{id:'mentor',on:true});
 s=dec4(s,'goal.subtask.schedule',{month:M,goalId:'g1',id:'sub1',date:'2026-12-11',taskId:'ignored-id'});
 assert.deepEqual(open(s).map(p=>[p.date,p.minutes]),[['2026-12-11',0]]);
 assert.equal(s.tasks.some(t=>t.id==='ignored-id'),false);
 // A brand-new follow-up task: no estimate, shown on its day, then moved with 定下次跟进.
 let n=dec4(emptyState(),'task.save',{id:'ask',task:{title:'Synthetic: ask the lab about a topic',date:'2026-12-05',minutes:0,followUp:{initialMinutes:null,note:''}}});
 assert.equal(followUpNext(n.tasks[0]),'2026-12-05');
 n=dec4(n,'task.followup.next',{id:'ask',date:'2026-12-08'});
 assert.deepEqual([followUpNext(n.tasks[0]),tasksForDay(n,'2026-12-05').length,tasksForDay(n,'2026-12-08').length],['2026-12-08',0,1]);
 // Back to a one-off task: the invested time becomes the estimate (nothing "over").
 const back=dec4(s,'task.followup.convert',{id:'mentor',on:false});
 assert.deepEqual([task(back).followUp,task(back).minutes,remainingMinutes(task(back))],[undefined,205,0]);
});

test('明天做 on 12/7 moves the next follow-up to 12/8; 排时间 then picks 12/10 with a note and an optional start time',()=>{
 let s=dec4(fixture(),'task.followup.convert',{id:'mentor',on:true});
 const count=s.tasks.length;
 // 明天做: the card sends the day after the viewed day, no dialog.
 s=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-08'});
 assert.deepEqual(open(s).map(p=>p.date),['2026-12-08']);
 assert.deepEqual([listed(s,'2026-12-07'),listed(s,'2026-12-08')],[false,true]);
 // 排时间: 12/10 with a note; still one open day, no estimate.
 s=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-10',note:'虚构 等回复'});
 assert.deepEqual(open(s).map(p=>[p.date,p.start,p.minutes]),[['2026-12-10','',0]]);
 assert.deepEqual([listed(s,'2026-12-08'),listed(s,'2026-12-10'),task(s).followUp.note],[false,true,'虚构 等回复']);
 // A start time can be added; the same day and time again changes nothing.
 const timed=dec7(s,'task.followup.next',{id:'mentor',date:'2026-12-10',start:'14:00'});
 assert.deepEqual(open(timed).map(p=>[p.date,p.start,p.minutes]),[['2026-12-10','14:00',0]]);
 assert.deepEqual(dec7(timed,'task.followup.next',{id:'mentor',date:'2026-12-10',start:'14:00'}).tasks,timed.tasks);
 assert.equal(listed(timed,'2026-12-10'),true);
 assert.deepEqual([currentEstimate(task(timed)),remainingMinutes(task(timed))],[0,0]);
 assert.deepEqual([day(timed,'2026-12-01'),day(timed,'2026-12-02'),day(timed,'2026-12-04'),task(timed).actual],[60,80,65,205],'3h 25m stays where it was');
 assert.equal(timed.tasks.length,count,'no duplicate task');
});

test('follow-up cards keep the same buttons as other tasks: 明天做 sets tomorrow, 排时间 opens the next follow-up dialog',async()=>{
 const {readFile}=await import('node:fs/promises');
 const src=await readFile(new URL('../app/workbench.tsx',import.meta.url),'utf8');
 assert.ok(!src.includes("<span className=\"action-label\" aria-hidden=\"true\">{ui('定下次跟进')}</span>"),'no separate 定下次跟进 button');
 assert.match(src,/type:'task\.followup\.next',payload:\{id:t\.id,date:next\}\},tr\('下次跟进改到 \{0\}'/);
 assert.match(src,/if\(ok\)setNotice\(tr\('下次跟进改到 \{0\}',next\.slice\(5\)\)\)/,'the notice says 下次跟进改到 12-08');
 assert.match(src,/const schedule=\(t:Task\)=>t\.followUp\?setFollowing\(t\.id\):setScheduling\(t\.id\)/);
 assert.ok(!src.includes('右滑定下次跟进'),'swipe uses the usual 右滑到次日 text');
});
