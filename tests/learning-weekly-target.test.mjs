import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {emptyState} from '../lib/model.ts';
import {applyCommand} from '../lib/commands.ts';
import {learningWeeklyTarget,learningModules,learningInvestment} from '../lib/learning-overview.ts';

const now=new Date('2026-11-30T10:00:00Z');
const run=(s,type,payload)=>applyCommand(s,{type,payload},now);

test('the Today learning target is the sum of module weekly targets, not the old overall setting',()=>{
 let s=emptyState();
 s.life.preferences.germanWeekly=1200;// an old overall target of 20h
 assert.deepEqual(learningWeeklyTarget(s),{minutes:1200,source:'overall',count:0},'with no module targets, the overall setting still applies');
 Object.assign(s.life.preferences.learningModuleWeekly,{listening:300,speaking:225,writing:195});// 5h + 3h45m + 3h15m
 assert.deepEqual(learningWeeklyTarget(s),{minutes:720,source:'modules',count:3},'module targets win: 12h, not 20h');
 const data=learningInvestment(s,'2026-11-30','2026-12-06');
 assert.equal(learningModules(s,data).reduce((n,m)=>n+m.weeklyMinutes,0),learningWeeklyTarget(s).minutes,'same total as the modules on the learning page');
 s.life.preferences.germanWeekly=0;s.life.preferences.learningModuleWeekly={};
 assert.equal(learningWeeklyTarget(s).source,'none');
});

test('changing a module target on the learning page changes the Today target at once',()=>{
 let s=emptyState();
 s=run(s,'life.learning.module',{category:'listening',weeklyMinutes:300});
 s=run(s,'life.learning.module',{category:'speaking',weeklyMinutes:225});
 assert.equal(learningWeeklyTarget(s).minutes,525);
 s=run(s,'life.learning.module',{category:'speaking',previous:'speaking',weeklyMinutes:0});
 assert.deepEqual(learningWeeklyTarget(s),{minutes:300,source:'modules',count:1});
});

test('the Today card and compact strip use the shared target and say where it comes from',()=>{
 const home=fs.readFileSync('app/home-overview.tsx','utf8');
 assert.ok(!home.includes('preferences.germanWeekly'),'no direct read of the old overall setting');
 assert.ok(home.includes("tr('周目标 = 学习模块周目标之和（{0} 个模块）',target.count)"));
});
