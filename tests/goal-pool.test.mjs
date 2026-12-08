import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {poolGoalGroups,poolGoalCount} from '../lib/goal-plans.ts';

const now=new Date('2026-12-02T10:00:00Z'),today='2026-12-02',M='2026-12';
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);
const all={project:'all',module:'all',weekOnly:false};

function fixture(){
 let s=emptyState();s.settings.timezone='Europe/Berlin';
 s=run(s,'project.save',{id:'thesis',project:{name:'Synthetic thesis',color:'#70845c',status:'active'},modules:[{id:'ch1',name:'Chapter 1'}]});
 s=run(s,'goal.save',{month:M,goal:{id:'g1',title:'Synthetic thesis draft',link:{kind:'module',id:'ch1'},priority:'must',measure:{kind:'checklist'},note:''}});
 s=run(s,'goal.save',{month:M,goal:{id:'g2',title:'Synthetic videos',link:null,priority:'want',measure:{kind:'checklist'},note:''}});
 const add=(goalId,id,due,week='')=>{s=run(s,'goal.subtask.save',{month:M,goalId,subtask:{id,title:'Synthetic '+id,criterion:'',minutes:30,due,week}});};
 add('g1','late','2026-12-12','2026-12-07');add('g1','early','2026-12-03','2026-11-30');add('g1','none','');add('g2','v1','2026-12-20','2026-11-30');
 return s;
}

test('"Month goals" lists only open subtasks of this month, grouped by goal and sorted by due date; the badge counts only open ones',()=>{
 let s=fixture();
 assert.deepEqual(poolGoalGroups(s,all,today).map(g=>[g.goal.id,g.items.map(x=>x.st.id)]),[['g1',['early','late','none']],['g2',['v1']]]);
 assert.equal(poolGoalCount(s,all,today),4);
 s=run(s,'goal.subtask.check',{month:M,goalId:'g1',id:'early',done:true});
 s=run(s,'goal.subtask.cancel',{month:M,goalId:'g2',id:'v1',cancelled:true});
 assert.equal(poolGoalCount(s,all,today),2);assert.deepEqual(poolGoalGroups(s,all,today).map(g=>g.goal.id),['g1']);
 assert.equal(poolGoalCount(s,all,'2026-11-20'),0,'another month shows nothing');
 assert.equal(poolGoalCount(s,all,'2026-11-30'),2,'11-30 is in week 1 of December, so December goals already show');
});

test('the pool filters (project, module, this week only) apply to subtasks too',()=>{
 const s=fixture();
 assert.equal(poolGoalCount(s,{...all,project:'thesis'},today),3);
 assert.equal(poolGoalCount(s,{...all,project:'thesis',module:'ch1'},today),3);
 assert.equal(poolGoalCount(s,{...all,project:''},today),1,'"Standalone" matches goals without a project');
 assert.deepEqual(poolGoalGroups(s,{...all,weekOnly:true},today).flatMap(g=>g.items.map(x=>x.st.id)),['early','v1']);
});

test('pool rows: checkbox, + Add to today, 📅 that shows the scheduled day, ⋯ edit; tabs are All / Month goals / Resident / Other, goals first in "All"',()=>{
 const ui=fs.readFileSync('app/goal-ui.tsx','utf8'),pool=fs.readFileSync('app/resident-pool.tsx','utf8'),wb=fs.readFileSync('app/workbench.tsx','utf8');
 assert.ok(ui.includes("className={'check-btn'+(done?' checked':'')}"));
 assert.ok(ui.includes("{pool&&!done&&!cancelled&&!on&&<button type=\"button\" className=\"resident-icon resident-add\""),'+ also shows for a linked task with no day yet');
 assert.ok(ui.includes("{on?md(on):<CalendarPlus size={16}/>}"),'a scheduled subtask shows its day instead of the calendar icon');
 assert.ok(ui.includes("title={ui('编辑子任务')}"));
 assert.ok(pool.includes("(['all','goals','resident','other'] as const)"));
 assert.ok(pool.includes(":<>{goalCount>0&&goalSection}{residentGroups}{sec.other.length>0&&"),'goals first in All, then 常驻, then 其他待办');
 assert.ok(pool.includes("{ui('目标子任务只看本周')}"));
 assert.ok(wb.includes("{id:'goals',label:ui(\"月度目标\"),icon:Target}"));
 assert.ok(!wb.includes('WeekGoalTodo')&&!wb.includes('goal-week-todo'),'本周待做 is not on the home page; the task pool filter 目标子任务只看本周 covers it');
 assert.ok(!fs.readFileSync('app/daily-agenda.css','utf8').includes('goal-week-todo'));
});

test('goal cards are left-aligned, top-aligned, full-width columns whose long titles wrap instead of overflowing',()=>{
 const css=fs.readFileSync('app/monthly-goals.css','utf8'),card=css.match(/\.goal-card\{[^}]*\}/)[0];
 for(const rule of ['grid-template-columns:minmax(0,1fr)','justify-content:stretch','justify-items:stretch','align-content:start','align-items:start','text-align:left'])assert.ok(card.includes(rule),rule);
 assert.match(css,/\.goal-card-title\{[^}]*overflow-wrap:anywhere/);
});
