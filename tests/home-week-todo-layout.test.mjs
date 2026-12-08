import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 本周待做 is rendered inside the fixed-height agenda column on the home page. It must share that height with 当日事项
// instead of spilling over 待重新安排 / 我的日常, and its subtask titles must stay readable on the dark panel.
test('本周待做 shares the agenda column height and keeps readable subtask titles',async()=>{
 const css=await readFile(new URL('../app/daily-agenda.css',import.meta.url),'utf8');
 const tsx=await readFile(new URL('../app/workbench.tsx',import.meta.url),'utf8');
 assert.match(tsx,/<\/section>\{date===today&&<WeekGoalTodo /,'本周待做 is the second child of the agenda column');
 assert.match(css,/:root \.app-shell \.home-dashboard \.dashboard-main\{height:clamp\(/,'the column height is fixed on desktop');
 assert.match(css,/\.home-dashboard \.dashboard-agenda\{display:flex;flex-direction:column;gap:20px\}/);
 assert.match(css,/\.dashboard-agenda>\.dashboard-schedule\{flex:1 1 auto;height:auto;min-height:320px\}/);
 assert.match(css,/\.dashboard-agenda>\.goal-week-todo\{flex:0 1 auto;max-height:45%;min-height:0;overflow:auto/);
 assert.match(css,/\.home-dashboard \.goal-week-todo \.goal-sub\{background:#ffffff12;border-color:#ffffff29;color:#f3f1e8\}/);
 // The flex rules come after the older display:block rule so they win at the same specificity.
 assert.ok(css.lastIndexOf('.dashboard-agenda{display:flex')>css.indexOf('.dashboard-agenda{min-height:0;display:block'));
});
