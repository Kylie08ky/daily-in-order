import {applyGoalCommand} from './goal-commands.ts';
import {goalLinksStale,syncGoalLinks} from './goal-plans.ts';
import {completeWithProgress} from './completion-progress.ts';
import {applyClassification} from './classification-commands.ts';
import {classificationSignature,inheritClassification} from './task-classification.ts';
import {closeCompletedPlans,completionDate,datesSignature} from './task-completion.ts';
import {applyAIPlan} from './ai-plan-apply.ts';
import {applyWeReadSync} from './weread.ts';
import {applyInvestmentEdit} from './investment-edits.ts';
import {applyDevelopmentCommand,applyReadingCheckpoint} from './development-projects.ts';
import {applyActivityProgress} from './activity-progress.ts';
import {deferTask} from './defer-task.ts';
import {continueTask} from './continue-task.ts';
import {applyFollowUp} from './follow-up.ts';
import {applyTemplateCommand} from './resident-tasks.ts';
import {applyTaskPlan,planForDate,calendarTasks} from './task-plans.ts';
import {applyPlanningSchedule} from './planning-workflow.ts';
import {applyLearningTransfer} from './learning-transfer.ts';
import {recordTaskReadingPage} from './reading-progress.ts';
import {applyMonthlyCommand} from './monthly-planning.ts';
import {quickCommand} from './quick-capture.ts';
import {changeSession} from './session-records.ts';
import {addRecordedSeconds,refreshTimeProgress,localParts} from './task-investment.ts';
import {moveRelatedChildren} from './time-metrics.ts';
import { focusSeconds, potentialWealth, closeFocusSpan } from './focus-clock.ts';
import { z } from 'zod';
import {applyLifeCommand} from './life-commands.ts';
import {applyFinanceImport} from './finance-import-commands.ts';
import { type State,type Command,idString,dateString,optionalDate,optionalTime,projectModuleGroups,progressBasisSchema,taskInput,repeatSchema,projectInput,settingsSchema,assertTask,validateState,initializeDay,businessDate,offsetDate,liveTasks,finished,capacity,recommendations,occurs } from './model.ts';

/** Every command ends with subtasks mirroring their linked daily tasks, wherever the task was completed or reopened. */
export function applyCommand(input:State,command:Command,instant=new Date(),newId:()=>string=()=>crypto.randomUUID()):State{
 const next=applyCore(input,command,instant,newId);
 return goalLinksStale(next)?syncGoalLinks(next===input?structuredClone(next):next):next;
}
function applyCore(input:State,command:Command,instant:Date,newId:()=>string):State{
 if(command.type.startsWith('goal.'))return applyGoalCommand(input,command,instant,applyCommand);
 if(command.type.startsWith('finance.import'))return applyFinanceImport(input,command,instant);
 if(command.type==='task.complete.progress')return completeWithProgress(input,command,instant,applyCommand);
 if(command.type.startsWith('classification.'))return applyClassification(input,command,instant);
 if(command.type==='task.dates.correct'){
  const p=z.object({id:idString,expected:z.string(),completedDate:dateString.optional(),actualDate:dateString.optional()}).parse(command.payload),s=structuredClone(input),t=s.tasks.find(t=>t.id===p.id&&!t.deletedAt);
  if(!t)throw Error('事项不存在。');if(p.expected!==datesSignature(t))throw Error('记录已更新，请重新打开后核对。');
  const today=localParts(instant.valueOf(),s.settings.timezone).date;
  if([p.completedDate,p.actualDate].some(d=>d&&d>today))throw Error('实际记录不能填写未来日期。');
  if(p.completedDate){if(t.progress!==100)throw Error('任务尚未完成。');t.completedDate=p.completedDate;closeCompletedPlans(t,s);}
  if(p.actualDate)t.actualDate=p.actualDate;
  return validateState(s);
 }
 if(command.type==='task.finish.on'){
  // "This was done on X": one step sets the completion date and the date of any untimed total.
  // Focus and manually timed records keep the dates they actually happened on.
  const p=z.object({id:idString,expected:z.string(),date:dateString,actual:z.number().int().min(0).max(100000).nullable().optional()}).parse(command.payload);
  const before=input.tasks.find(t=>t.id===p.id&&!t.deletedAt);if(!before)throw Error('事项不存在。');
  const untimed=(state:State,id:string)=>{const t=state.tasks.find(x=>x.id===id)!,actual=t.actual||0,seconds=state.sessions.filter(x=>x.taskId===id&&!x.deletedAt).reduce((n,x)=>n+x.seconds,0);return actual-Math.min(actual,Math.round(seconds/60));};
  if(before.progress===100&&completionDate(before,input.settings.timezone)===p.date&&(untimed(input,p.id)<=0||before.actualDate===p.date))return input;
  if(p.expected!==datesSignature(before))throw Error('记录已更新，请重新打开后核对。');
  if(p.date>localParts(instant.valueOf(),input.settings.timezone).date)throw Error('实际记录不能填写未来日期。');
  const s=structuredClone(before.progress===100?input:applyCommand(input,{type:'task.progress',payload:{id:p.id,date:p.date,progress:100,...(p.actual!==undefined?{actual:p.actual}:{})}},instant)),t=s.tasks.find(x=>x.id===p.id)!;
  t.completedDate=p.date;closeCompletedPlans(t,s);
  if(untimed(s,p.id)>0)t.actualDate=p.date;
  return validateState(s);
 }
 if(command.type==='task.save'){
  const p=command.payload as {id:string;task:unknown;scope?:string;repeat?:unknown},old=input.tasks.find(t=>t.id===p.id);
  if(old&&(!p.scope||p.scope==='one')){const next=taskInput.parse(p.task),before=taskInput.parse(old);const {classification:a,...restA}=before,{classification:b,...restB}=next;
   if(JSON.stringify(restA)===JSON.stringify(restB)&&JSON.stringify(a)!==JSON.stringify(b)&&(!p.repeat||!!old.seriesId))return applyClassification(input,{type:'classification.apply',payload:{id:newId(),changes:[{kind:'task',id:old.id,expected:classificationSignature(old),after:b??null}]}},instant);
  }
 }
 if(command.type==='ai.plan.apply')return applyAIPlan(input,command,instant,applyCommand);
 if(command.type==='reading.weread.sync')return applyWeReadSync(input,command);
 if(command.type.startsWith('investment.'))return applyInvestmentEdit(input,command,instant);
 if(command.type==='development.save')return applyDevelopmentCommand(input,command);
 if(command.type==='reading.checkpoint')return applyReadingCheckpoint(input,command);
 if(command.type==='task.defer')return deferTask(input,command);
 if(command.type==='task.continue')return continueTask(input,command,instant);
 if(command.type.startsWith('task.followup.'))return applyFollowUp(input,command,instant);
 if(command.type==='activity.progress')return applyActivityProgress(input,command,instant);
 if(command.type.startsWith('template.'))return applyTemplateCommand(input,command,instant);
 if(command.type.startsWith('task.plan.'))return applyTaskPlan(input,command,instant);
 if(command.type==='planning.schedule')return applyPlanningSchedule(input,command);
 if(command.type.startsWith('learning.'))return applyLearningTransfer(input,command,instant,newId);
 if(command.type.startsWith('life.'))return applyLifeCommand(input,command,instant,newId);
 const s=structuredClone(input),today=businessDate(s.settings,instant),now=instant.toISOString();
 const task=(id:string)=>{const t=s.tasks.find(t=>t.id===id);if(!t)throw new Error('事项不存在。');return t;};
 switch(command.type){
  case 'monthly.goal.save':case 'monthly.goal.remove':applyMonthlyCommand(s,command);break;
  case 'quick.add':case 'quick.undo':quickCommand(s,command,now);break;
  case 'task.save':{
   const p=z.object({id:idString,task:taskInput,repeat:repeatSchema.nullable().optional(),scope:z.enum(['one','future','series']).default('one')}).parse(command.payload);assertTask(s,s.tasks.find(t=>t.id===p.id)?.plans?{...p.task,start:''}:p.task);if(p.task.parentId&&(p.repeat&&(!s.tasks.some(t=>t.id===p.id&&t.seriesId)||p.scope!=='one')))throw new Error('包含关系请只编辑单次日程。');
   const old=s.tasks.find(t=>t.id===p.id);
   if(!old)p.task=inheritClassification(s,p.task);
   if(old){
    if(old.deletedAt)throw new Error('请先恢复此事项。');
    if(old.remainingEstimate&&p.task.minutes!==old.minutes)throw Error('请使用调整剩余计划，初始预计保持不变。');
    if(old.plans&&(p.task.date!==old.date||p.task.start!==old.start||p.scope!=='one'||!!p.repeat&&!old.seriesId))throw Error('此任务已拆分，请在分段安排中调整日期和时间。');
    if(old.seriesId&&p.scope!=='one'&&s.tasks.some(x=>x.seriesId===old.seriesId&&x.plans&&!x.deletedAt&&!finished(x)))throw Error('重复组含有分段安排，请仅编辑此次。');
    if(old.seriesId&&p.scope!=='one'){
     const series=s.series.find(x=>x.id===old.seriesId)!;
     if(p.task.date!==old.date)throw new Error('整组编辑请保持当前日期，移动日期请选“仅此次”。');
     const cutoff=old.occurrence,originalUntil=series.rule.until;
     for(const t of s.tasks.filter(t=>t.seriesId===series.id&&!t.deletedAt&&!finished(t)&&(p.scope==='series'||t.occurrence>=cutoff))){const date=t.date,actual=t.actual,progress=t.progress;Object.assign(t,p.task,{date,actual,progress});assertTask(s,t);}
     let target=series;
     if(p.scope==='future'){const seriesId=newId();series.rule.until=offsetDate(cutoff,-1);target={...structuredClone(series),id:seriesId,from:cutoff,rule:p.repeat||{...series.rule,until:originalUntil},template:{...p.task,progress:0,actual:null}};s.series.push(target);s.tasks.filter(t=>t.seriesId===series.id&&t.occurrence>=cutoff).forEach(t=>t.seriesId=seriesId);}
     else{series.template={...p.task,progress:0,actual:null};if(p.repeat)series.rule=p.repeat;}
     if(!p.repeat){target.active=false;s.tasks.filter(t=>t.seriesId===target.id&&t.id!==old.id&&!finished(t)&&!t.deletedAt&&t.occurrence>=cutoff).forEach(t=>t.deletedAt=now);}else{target.active=true;if(p.repeat.until&&p.repeat.until<target.from)throw new Error('重复截止不能早于开始日期。');if(p.repeat.frequency==='custom'&&!p.repeat.days.length)throw new Error('请至少选择一天。');}
     if(p.repeat) s.tasks.filter(t=>t.seriesId===target.id&&!finished(t)&&!t.deletedAt&&!occurs(target,t.occurrence)).forEach(t=>t.deletedAt=now);
    }else {Object.assign(old,p.task);if(!old.seriesId&&p.repeat){if(!p.task.date)throw new Error('重复事项需要开始日期。');const id=newId();s.series.push({id,from:p.task.date,rule:p.repeat,template:{...p.task,progress:0,actual:null},active:true});old.seriesId=id;old.occurrence=p.task.date;}}
    old.completedAt=finished(old)?old.completedAt||now:null;if(finished(old)&&!old.date)old.date=today;
   }else if(p.repeat){
    if(!p.task.date)throw new Error('重复事项需要开始日期。');if(p.repeat.until&&p.repeat.until<p.task.date)throw new Error('重复截止不能早于开始日期。');if(p.repeat.frequency==='custom'&&!p.repeat.days.length)throw new Error('请至少选择一天。');
    if(!s.series.some(x=>x.id===p.id))s.series.push({id:p.id,from:p.task.date,rule:p.repeat,template:{...p.task,progress:0,actual:null},active:true});
   }else s.tasks.push({...p.task,id:p.id,seriesId:'',occurrence:'',createdAt:now,completedAt:p.task.progress===100?now:null,deletedAt:null,order:s.tasks.length,date:p.task.date||(p.task.progress===100?today:'')});break;
  }
  case 'task.schedule':{const p=z.object({id:idString,date:optionalDate,start:optionalTime,minutes:z.number().int().min(0).max(1440).optional()}).parse(command.payload),t=task(p.id);if(t.deletedAt)throw new Error('请先恢复此事项。');if(t.plans)throw Error('此任务已拆分，请在分段安排中调整日期和时间。');t.date=p.date;t.start=p.start;if(p.minutes!==undefined)t.minutes=p.minutes;assertTask(s,t);break;}
  case 'activity.time.correct':{const p=z.object({taskId:idString,actual:z.number().int().min(0).max(100000).nullable()}).parse(command.payload),t=task(p.taskId);if(s.focus?.taskId===t.id)throw Error('请先结束当前专注。');t.actual=p.actual;refreshTimeProgress(t);break;}
  case 'task.progress':{const p=z.object({date:dateString.optional(),readingPage:z.number().int().min(0).max(100000).optional(),id:idString,progress:z.number().int().min(0).max(100),actual:z.number().int().min(0).max(100000).nullable().optional()}).parse(command.payload),t=task(p.id);if(t.deletedAt)throw new Error('请先恢复此事项。');const wasDone=finished(t);t.progress=p.progress;t.progressSource='manual';if(p.actual!==undefined)t.actual=p.actual;const actualDay=p.date||localParts(instant.valueOf(),s.settings.timezone).date;if(actualDay>localParts(instant.valueOf(),s.settings.timezone).date)throw Error('实际记录不能填写未来日期。');if(p.actual!==undefined&&!t.actualDate&&!s.sessions.some(x=>x.taskId===t.id&&!x.deletedAt))t.actualDate=actualDay;if(p.progress===100)t.completedDate=wasDone?completionDate(t,s.settings.timezone)||actualDay:actualDay;else delete t.completedDate;t.completedAt=p.progress===100?t.completedAt||now:null;if(p.progress===100&&!t.date)t.date=today;if(p.readingPage!==undefined){if(p.progress!==100)throw Error('请完成任务后记录阅读页码。');recordTaskReadingPage(s,t,p.readingPage,newId);}break;}
  case 'task.delete':{const p=z.object({id:idString,scope:z.enum(['one','future','series']).default('one')}).parse(command.payload),t=task(p.id);if(p.scope==='one'||!t.seriesId)t.deletedAt=now;else{s.tasks.filter(x=>x.seriesId===t.seriesId&&!finished(x)&&(p.scope==='series'||x.occurrence>=t.occurrence)).forEach(x=>x.deletedAt=now);const series=s.series.find(x=>x.id===t.seriesId);if(series){if(p.scope==='series')series.active=false;else series.rule.until=offsetDate(t.occurrence,-1);}}break;}
  case 'task.restore':{const p=z.object({id:idString}).parse(command.payload),t=task(p.id);if(t.projectId&&!s.projects.some(p=>p.id===t.projectId&&!p.deletedAt))throw new Error('请先恢复所属项目。');t.deletedAt=null;break;}
  case 'task.reorder':{const p=z.object({ids:z.array(idString).max(30000)}).parse(command.payload);p.ids.forEach((id,i)=>task(id).order=i);break;}
  case 'module.move':{const p=z.object({projectId:idString,moduleId:z.union([idString,z.literal('')]),direction:z.enum(['up','down'])}).parse(command.payload),project=s.projects.find(x=>x.id===p.projectId&&!x.deletedAt);if(!project)throw new Error('项目不存在或已删除。');const ids=projectModuleGroups(s,p.projectId).map(m=>m.id),from=ids.indexOf(p.moduleId);if(from<0)throw new Error('模块不存在或不属于此项目。');const to=from+(p.direction==='up'?-1:1);if(to>=0&&to<ids.length){[ids[from],ids[to]]=[ids[to],ids[from]];project.moduleOrder=ids;}break;}
  case 'project.progress-basis':{const p=z.object({id:idString,basis:progressBasisSchema}).parse(command.payload),project=s.projects.find(x=>x.id===p.id&&!x.deletedAt);if(!project)throw new Error('项目不存在或已删除。');project.progressBasis=p.basis;break;}
  case 'project.save':{const p=z.object({id:idString,project:projectInput,modules:z.array(z.object({id:idString,name:z.string().trim().min(1).max(100)})).max(100)}).parse(command.payload);if(p.project.start&&p.project.deadline&&p.project.start>p.project.deadline)throw new Error('截止日期不能早于开始日期。');for(const m of p.modules)if(s.modules.some(x=>x.id===m.id&&x.projectId!==p.id))throw new Error('模块 ID 冲突。');const old=s.projects.find(x=>x.id===p.id);if(old)Object.assign(old,p.project);else s.projects.push({...p.project,id:p.id,order:s.projects.length,deletedAt:null});const removed=s.modules.filter(m=>m.projectId===p.id&&!p.modules.some(x=>x.id===m.id)).map(m=>m.id);s.tasks.filter(t=>removed.includes(t.moduleId)).forEach(t=>t.moduleId='');s.series.filter(x=>removed.includes(x.template.moduleId)).forEach(x=>x.template.moduleId='');s.life.courses.forEach(c=>c.moduleIds=c.moduleIds.filter(id=>!removed.includes(id)));s.modules=s.modules.filter(m=>m.projectId!==p.id).concat(p.modules.map((m,i)=>({...m,projectId:p.id,order:i})));break;}
  case 'project.delete':{const p=z.object({id:idString}).parse(command.payload),project=s.projects.find(x=>x.id===p.id);if(!project)throw new Error('项目不存在。');project.deletedAt=now;s.tasks.filter(t=>t.projectId===p.id&&!t.deletedAt).forEach(t=>t.deletedAt=now);s.series.filter(x=>x.template.projectId===p.id).forEach(x=>x.active=false);break;}
  case 'project.restore':{const p=z.object({id:idString}).parse(command.payload),project=s.projects.find(x=>x.id===p.id);if(!project)throw new Error('项目不存在。');const at=project.deletedAt;project.deletedAt=null;s.tasks.filter(t=>t.projectId===p.id&&t.deletedAt===at).forEach(t=>t.deletedAt=null);break;}

  case 'note.save':{const p=z.object({date:dateString,text:z.string().max(5000)}).parse(command.payload);s.notes[p.date]=p.text;break;}
  case 'capacity.save':{const p=z.object({date:dateString,hours:z.number().min(0).max(24)}).parse(command.payload);s.capacity[p.date]=p.hours;break;}
  case 'settings.save':s.settings=settingsSchema.parse(command.payload);break;
  case 'target.refresh':s.targets[today]=recommendations(s,today);break;
  case 'tasks.arrange':{const p=z.object({ids:z.array(idString).max(2000),from:dateString,mode:z.enum(['today','balanced'])}).parse(command.payload),moving=p.ids.map(task).filter(t=>!finished(t)&&!t.deletedAt);if(moving.some(t=>t.plans))throw Error('此任务已拆分，请在分段安排中调整日期和时间。');let day=p.from;for(let i=0;i<moving.length;i++){const t=moving[i];if(p.mode==='balanced'){let tries=0;while(tries<366){const occupied=calendarTasks(s).filter(x=>x.date===day&&!moving.slice(i).some(m=>m.id===x.id)).reduce((n,x)=>n+x.minutes,0);if(capacity(s,day)>0&&capacity(s,day)*60-occupied>=t.minutes)break;day=offsetDate(day,1);tries++;}if(tries>=366)throw new Error('未来一年容量不足，请调整可投入时间。');}t.date=day;t.start='';}break;}
  case 'focus.start':{const p=z.object({planId:idString.optional(),taskId:idString,mode:z.enum(['countdown','countup']).optional(),minutes:z.number().int().min(1).max(1440).optional()}).parse(command.payload),t=task(p.taskId);if(p.planId&&!t.plans?.some(x=>x.id===p.planId&&!x.closed))throw Error('这段安排已不存在，请刷新后重试。');if(t.deletedAt||finished(t))throw new Error('请选择未完成事项。');if(s.focus&&s.focus.taskId!==p.taskId)throw new Error('请先结束或取消当前专注。');if(s.focus?.startedAt)throw new Error('已有计时正在运行。');if(s.focus?.mode==='countdown'&&focusSeconds(s.focus,instant.valueOf())>=s.focus.target)throw new Error('本段倒计时已到点，请先记录或取消，再开始新一段。');s.focus=s.focus?.taskId===p.taskId?{...s.focus,startedAt:now}:{...((p.planId??planForDate(t,today))?{planId:p.planId??planForDate(t,today)}:{}),taskId:p.taskId,startedAt:now,seconds:0,spans:[],target:(p.minutes||s.settings.focusMinutes)*60,...(p.mode?{mode:p.mode}:{})};break;}
  case 'focus.continue':{
   const p=z.object({taskId:idString,anchor:z.string().nullable(),target:z.number().positive()}).parse(command.payload),f=s.focus;
   if(!f||f.taskId!==p.taskId||f.target!==p.target||(f.spans?.[0]?.startedAt||f.startedAt||null)!==p.anchor)throw Error('当前专注已变化，请重新打开后继续。');
   if(f.mode==='countup')break; // Retry must not reset the running clock.
   if(f.mode!=='countdown'||focusSeconds(f,instant.valueOf())<f.target)throw Error('倒计时尚未结束。');
   const t=task(f.taskId);if(t.deletedAt||finished(t))throw Error('请选择未完成事项。');
   // Close at the original deadline before changing mode. Waiting is not work.
   const spans=closeFocusSpan(f,instant.valueOf()),seconds=focusSeconds(f,instant.valueOf());
   s.focus={...f,spans,seconds,mode:'countup',startedAt:now};break;
  }
  case 'focus.pause':if(s.focus?.startedAt&&(!(command.payload as {expectedMode?:string}|undefined)?.expectedMode||(command.payload as {expectedMode?:string}).expectedMode===s.focus.mode)){s.focus.spans=closeFocusSpan(s.focus,instant.valueOf());s.focus.seconds=focusSeconds(s.focus,instant.valueOf());s.focus.startedAt=null;}break;
  case 'focus.finish':if(s.focus){
   const supplied=z.object({sessionId:idString.optional()}).parse(command.payload||{});if(supplied.sessionId&&s.sessions.some(x=>x.id===supplied.sessionId))throw Error('这段投入已经记录，请重新打开进度。');
   const f=s.focus,seconds=focusSeconds(f,instant.valueOf());if(seconds>86400)throw new Error('计时超过 24 小时，请取消后手动填写用时。');
   const t=task(f.taskId);if(t.deletedAt)throw new Error('请先恢复此事项。');if(!t.date)t.date=today;
   const spans=closeFocusSpan(f,instant.valueOf()),endedAt=spans.at(-1)?.endedAt||now;
   addRecordedSeconds(s,t,seconds);
   if(seconds>0)s.sessions.push({id:supplied.sessionId||newId(),taskId:t.id,...(f.planId?{planId:f.planId}:{}),date:localParts(Date.parse(endedAt),s.settings.timezone).date,seconds,growth:potentialWealth(seconds,s.settings.growthRate),growthRate:s.settings.growthRate,endedAt,spans,source:'focus',progressAfter:t.progress});
   s.focus=null;
  }break;
  case 'session.update':case 'session.move':case 'session.delete':case 'session.restore': changeSession(s,command,instant);break;
  case 'task.record':{
   const p=z.object({id:idString,minutes:z.number().int().min(0).max(1440).default(0),date:dateString,startedAt:z.string().datetime().optional(),endedAt:z.string().datetime().optional(),spans:z.array(z.object({startedAt:z.string().datetime(),endedAt:z.string().datetime()})).min(1).max(20).optional(),progress:z.number().int().min(0).max(100).optional(),progressSource:z.enum(['time','manual']).optional(),note:z.string().max(1000).default('')}).parse(command.payload),t=task(p.id);
   if(t.deletedAt)throw new Error('请先恢复此事项。');
   if(!!p.startedAt!==!!p.endedAt)throw new Error('请同时填写实际开始和结束时间。');
   if(p.spans&&p.startedAt)throw new Error('请只用一种方式填写实际时间段。');
   let seconds=p.minutes*60;
   // Several ranges (e.g. 9:00–10:00 and 14:00–14:30) become one record with several spans, like a paused focus session.
   const spans=(p.spans||(p.startedAt&&p.endedAt?[{startedAt:p.startedAt,endedAt:p.endedAt}]:[])).map(x=>({startedAt:x.startedAt,endedAt:x.endedAt})).sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt));
   if(spans.length){
    seconds=0;let end=0;
    for(const x of spans){const a=Date.parse(x.startedAt),b=Date.parse(x.endedAt);if(b<=a)throw new Error('本段结束须晚于开始，且不超过 24 小时。');if(a<end)throw new Error('几段时间不能重叠。');if(b>instant.valueOf()+60000)throw new Error('实际记录不能填写未来时间。');seconds+=(b-a)/1000;end=b;}
    if(seconds>86400)throw new Error('本段结束须晚于开始，且不超过 24 小时。');
   }
   if(p.date>localParts(instant.valueOf(),s.settings.timezone).date)throw new Error('实际记录不能填写未来日期。');
   if(p.progress===100)t.completedDate=t.progress===100?completionDate(t,s.settings.timezone)||p.date:p.date;else if(p.progress!==undefined)delete t.completedDate;
   if(!seconds&&p.progress===undefined&&p.progressSource===undefined)throw new Error('请填写本次投入或当前进度。');
   if(p.progressSource)t.progressSource=p.progressSource;
   if(seconds)addRecordedSeconds(s,t,seconds);
   if(p.progress!==undefined){t.progress=p.progress;t.progressSource='manual';t.completedAt=p.progress===100?t.completedAt||now:null;}
   else refreshTimeProgress(t);
   if(!t.date)t.date=p.date;
   if(seconds||p.progress!==undefined)s.sessions.push({id:newId(),taskId:t.id,...(planForDate(t,p.date)?{planId:planForDate(t,p.date)}:{}),date:p.date,seconds,growth:0,endedAt:spans.at(-1)?.endedAt||now,spans,source:'manual',note:p.note,progressAfter:t.progress});
   break;
  }
  case 'tasks.unschedule':{const p=z.object({ids:z.array(idString).max(2000)}).parse(command.payload),ids=new Set(p.ids);for(const id of ids){const t=task(id);if(t.parentId&&!ids.has(t.parentId))throw new Error('请同时选择父时段，或先在编辑中解除包含关系。');}for(const t of s.tasks.filter(t=>ids.has(t.parentId)))ids.add(t.id);for(const id of ids){const t=task(id);if(t.deletedAt)continue;if(finished(t)){if(t.parentId&&ids.has(t.parentId))t.parentId='';continue;}if(t.plans)t.plans=t.remainingEstimate?t.plans.map(p=>({...p,closed:true})):[];else{t.date='';t.start='';}t.parentId='';}break;}
  case 'focus.cancel':s.focus=null;break;
  case 'backup.import':{const restored=validateState(command.payload);restored.receipts=[];return initializeDay(restored,instant);}
  case 'tasks.import':{const p=z.array(taskInput.extend({id:idString})).max(2000).parse(command.payload);for(const item of p){assertTask(s,item);if(s.tasks.some(t=>t.id===item.id))continue;s.tasks.push({...item,seriesId:'',occurrence:'',createdAt:now,completedAt:item.progress===100?now:null,deletedAt:null,order:s.tasks.length});}break;}
  default:throw new Error('不支持的操作。');
 }
 if(['task.progress','task.record','task.save'].includes(command.type)){const id=(command.payload as {id:string}).id,t=s.tasks.find(x=>x.id===id);if(t&&finished(t)){t.completedDate ||= completionDate(t,s.settings.timezone)||today;closeCompletedPlans(t,s);}else if(t)delete t.completedDate;}
 for(const t of s.tasks)if(t.progressSource==='time')refreshTimeProgress(t);
 moveRelatedChildren(s,input);
 initializeDay(s,instant);
 if(['quick.add','quick.undo','task.save','task.schedule','project.save','capacity.save','settings.save','tasks.arrange','template.use','tasks.import','task.delete','task.restore','project.delete','project.restore'].includes(command.type))s.targets[today]=recommendations(s,today);
 return validateState(s);
}
