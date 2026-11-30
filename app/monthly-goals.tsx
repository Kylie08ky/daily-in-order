import {useState} from 'react';
import {ArrowDown,ArrowLeft,ArrowUp,ChevronLeft,ChevronRight,Pencil,Plus} from 'lucide-react';
import {type State,businessDate,capacity,offsetDate,startOfWeek,formatTime as fmt,liveProjects} from '../lib/model';
import {monthWeeks} from '../lib/monthly-plan-schema';
import {goalCard,planSummary,dueState,type Goal,type GoalPlan} from '../lib/goal-plans';
import {GoalModal,SubtaskRow,goalLinkName,md,useSubtaskActions,type Mutate} from './goal-ui';
import DurationInput from './duration-input';
import {askConfirm} from './confirm-dialog';
import {t as ui,tr} from '../lib/i18n';

const shiftMonth=(month:string,n:number)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5))-1+n,1,12)).toISOString().slice(0,7);
const pct=(r:number)=>Math.round(r*100)+'%';
const newId=()=>crypto.randomUUID();
/** Open on this month, or on next month when this month has no goals yet but this week already belongs to next month (e.g. on 11-30). */
function defaultMonth(s:State,today:string){
 const month=today.slice(0,7),weekEnd=offsetDate(startOfWeek(today,s.settings.weekStart),6).slice(0,7);
 const has=(m:string)=>s.goalPlans.some(p=>p.month===m&&p.goals.length>0);
 return !has(month)&&weekEnd!==month&&has(weekEnd)?weekEnd:month;
}
const emptyPlan=(month:string,s:State):GoalPlan=>({month,weekStart:s.settings.weekStart,note:'',available:null,goals:[]});

function progressText(card:ReturnType<typeof goalCard>){
 if(card.kind==='count')return `${card.current} / ${card.target}${card.unit?' '+card.unit:''}`;
 if(card.kind==='time')return `${fmt(card.current)} / ${fmt(card.target)}`;
 return tr('{0}/{1} 项',card.done,card.total);
}

export default function MonthlyGoals({state:s,busy,mutate,error}:{state:State;busy:boolean;mutate:Mutate;error:string}){
 const today=businessDate(s.settings);
 const [month,setMonth]=useState(()=>defaultMonth(s,today)),[tab,setTab]=useState<'goals'|'weeks'>('goals'),[openGoal,setOpenGoal]=useState<string|null>(null);
 const [goalEdit,setGoalEdit]=useState<Goal|'new'|null>(null),[planEdit,setPlanEdit]=useState(false);
 const actions=useSubtaskActions(s,busy,mutate,error);
 const plan=s.goalPlans.find(p=>p.month===month)||emptyPlan(month,s),sum=planSummary(plan);
 const detail=plan.goals.find(g=>g.id===openGoal);
 const remaining=plan.goals.reduce((n,g)=>n+g.subtasks.filter(x=>x.status==='open').length,0);
 return <div className="goals-page">
  <header className="goals-header"><div><span className="eyebrow">MONTHLY GOALS</span><h1>{ui('月度目标')}</h1><p>{ui('每月定几个目标，拆成可打勾的子任务，再排到具体的周和天。')}</p></div>
   <div className="goals-month" role="group" aria-label={ui('选择月份')}>
    <button type="button" aria-label={ui('上个月')} onClick={()=>{setMonth(m=>shiftMonth(m,-1));setOpenGoal(null);}}><ChevronLeft size={16}/></button>
    <strong>{month}</strong>{month===today.slice(0,7)&&<small>{ui('本月')}</small>}
    <button type="button" aria-label={ui('下个月')} onClick={()=>{setMonth(m=>shiftMonth(m,1));setOpenGoal(null);}}><ChevronRight size={16}/></button>
   </div></header>
  <section className="goals-summary" aria-label={ui('本月概览')}>
   <div><small>{ui('总体进度')}</small><strong>{plan.goals.length?pct(sum.ratio):'—'}</strong><i className="goals-bar"><b style={{width:pct(sum.ratio)}}/></i></div>
   <div><small>{ui('「必须」目标')}</small><strong>{sum.must?tr('{0}/{1} 完成',sum.mustComplete,sum.must):'—'}</strong></div>
   <div><small>{ui('剩余子任务')}</small><strong>{remaining}</strong></div>
   <div><small>{ui('本月可用时间')}</small><strong>{plan.available!==null?fmt(plan.available):'—'}</strong><button type="button" className="text-btn" onClick={()=>setPlanEdit(true)}>{ui('设置与备注')}</button></div>
  </section>
  {plan.note&&<p className="goals-note">{plan.note}</p>}
  {detail?<GoalDetail state={s} plan={plan} goal={detail} busy={busy} mutate={mutate} actions={actions} back={()=>setOpenGoal(null)} edit={()=>setGoalEdit(detail)}/>:<>
   <div className="goals-toolbar"><div className="tabs" role="group" aria-label={ui('查看方式')}><button aria-pressed={tab==='goals'} onClick={()=>setTab('goals')}>{ui('目标')}</button><button aria-pressed={tab==='weeks'} onClick={()=>setTab('weeks')}>{ui('按周')}</button></div><button className="primary" onClick={()=>setGoalEdit('new')}><Plus size={16}/>{ui('新建目标')}</button></div>
   {tab==='goals'?<div className="goals-grid">{plan.goals.map(g=>{const c=goalCard(s,g,today),link=goalLinkName(s,g);return <button key={g.id} type="button" className="goal-card" onClick={()=>setOpenGoal(g.id)}>
    <span className="goal-card-top"><span className={'goal-priority '+g.priority}>{ui(g.priority==='must'?'必须':'可选')}</span>{c.overdue>0&&<span className="goal-late">{tr('{0} 项已过期',c.overdue)}</span>}</span>
    <strong className="goal-card-title">{g.title}</strong>{link&&<small className="goal-card-link">{link}</small>}
    <span className="goal-card-progress"><i className="goals-bar"><b style={{width:pct(c.ratio)}}/></i><span>{progressText(c)}</span></span>
    <span className="goal-card-meta"><span>{tr('剩余 {0} 项',c.remaining)}</span>{c.nextDue&&<span className={dueState({status:'open',due:c.nextDue} as never,today)}>{tr('最近截止 {0}',md(c.nextDue))}</span>}<span>{tr('预计 {0}',fmt(c.estimate))}</span><span>{tr('已投入 {0}',fmt(c.invested))}</span></span>
   </button>;})}
    {!plan.goals.length&&<div className="goals-empty"><p>{tr('{0} 还没有目标。先写下这个月最想完成的 2–4 件事。',month)}</p><button className="primary" onClick={()=>setGoalEdit('new')}><Plus size={16}/>{ui('新建目标')}</button></div>}
   </div>:<WeekBoard state={s} plan={plan} busy={busy} actions={actions}/>}
  </>}
  {goalEdit&&<GoalEditor state={s} month={month} goal={goalEdit==='new'?undefined:goalEdit} busy={busy} mutate={mutate} error={error} close={()=>setGoalEdit(null)} removed={()=>{setGoalEdit(null);setOpenGoal(null);}}/>}
  {planEdit&&<PlanEditor plan={plan} busy={busy} mutate={mutate} error={error} close={()=>setPlanEdit(false)}/>}
  {actions.node}
 </div>;
}

function GoalDetail({state:s,plan,goal,busy,mutate,actions,back,edit}:{state:State;plan:GoalPlan;goal:Goal;busy:boolean;mutate:Mutate;actions:ReturnType<typeof useSubtaskActions>;back:()=>void;edit:()=>void}){
 const today=businessDate(s.settings),c=goalCard(s,goal,today),link=goalLinkName(s,goal),m=goal.measure;
 const [current,setCurrent]=useState<string>(m.kind==='checklist'?'':String(m.kind==='time'?Math.round(m.current/6)/10:m.current));
 const live=goal.subtasks.filter(x=>x.status!=='cancelled'),cancelled=goal.subtasks.filter(x=>x.status==='cancelled');
 const move=(id:string,to:number)=>void mutate({type:'goal.subtask.move',payload:{month:plan.month,goalId:goal.id,id,to}});
 return <section className="goal-detail panel">
  <header className="goal-detail-head"><button type="button" className="text-btn" onClick={back}><ArrowLeft size={15}/>{ui('全部目标')}</button>
   <div className="goal-detail-title"><span className={'goal-priority '+goal.priority}>{ui(goal.priority==='must'?'必须':'可选')}</span><h2>{goal.title}</h2><button type="button" className="icon-btn" aria-label={ui('编辑目标')} title={ui('编辑目标')} onClick={edit}><Pencil size={15}/></button></div>
   {link&&<small>{link}</small>}{goal.note&&<p className="goal-detail-note">{goal.note}</p>}
   <div className="goal-card-progress"><i className="goals-bar"><b style={{width:pct(c.ratio)}}/></i><span>{progressText(c)}</span></div>
   {m.kind!=='checklist'&&<form className="goal-current" onSubmit={e=>{e.preventDefault();const v=Number(current);if(Number.isFinite(v))void mutate({type:'goal.progress.set',payload:{month:plan.month,goalId:goal.id,current:m.kind==='time'?Math.round(v*60):v}},ui('当前进度已更新。'));}}>
    <label>{m.kind==='time'?ui('目前已投入（小时）'):tr('目前到了多少{0}',m.unit?' ('+m.unit+')':'')}<input type="number" min={0} step="any" value={current} onChange={e=>setCurrent(e.target.value)}/></label><button disabled={busy}>{ui('更新')}</button>
    <small>{ui('第一版先手动填写；不会改动学习模块里的记录。')}</small></form>}
   <p className="goal-detail-meta">{tr('剩余 {0} 项',c.remaining)} · {tr('预计 {0}',fmt(c.estimate))} · {tr('已投入 {0}',fmt(c.invested))}{c.overdue>0&&<> · <span className="goal-late">{tr('{0} 项已过期',c.overdue)}</span></>}</p>
  </header>
  <div className="goal-sub-list">
   {live.map((st,i)=><SubtaskRow key={st.id} state={s} plan={plan} goal={goal} st={st} busy={busy} actions={actions} extra={<span className="goal-order"><button type="button" className="resident-icon" disabled={busy||i===0} aria-label={ui('上移')+'：'+st.title} title={ui('上移')} onClick={()=>move(st.id,goal.subtasks.indexOf(live[i-1]))}><ArrowUp size={14}/></button><button type="button" className="resident-icon" disabled={busy||i===live.length-1} aria-label={ui('下移')+'：'+st.title} title={ui('下移')} onClick={()=>move(st.id,goal.subtasks.indexOf(live[i+1]))}><ArrowDown size={14}/></button></span>}/>)}
   {!live.length&&<p className="goals-empty-line">{ui('还没有子任务。把目标拆成几件能打勾的小事。')}</p>}
  </div>
  <button type="button" className="goal-add-sub" onClick={()=>actions.edit({plan,goal})}><Plus size={15}/>{ui('添加子任务')}</button>
  {cancelled.length>0&&<details className="goal-cancelled"><summary>{tr('已取消 {0} 项（不计入完成比例）',cancelled.length)}</summary>{cancelled.map(st=><SubtaskRow key={st.id} state={s} plan={plan} goal={goal} st={st} busy={busy} actions={actions}/>)}</details>}
 </section>;
}

function WeekBoard({state:s,plan,busy,actions}:{state:State;plan:GoalPlan;busy:boolean;actions:ReturnType<typeof useSubtaskActions>}){
 const weeks=monthWeeks(plan.month,plan.weekStart);
 const items=plan.goals.flatMap(goal=>goal.subtasks.filter(st=>st.status!=='cancelled').map(st=>({plan,goal,st})));
 const column=(title:string,sub:string,list:typeof items,available:number|null,key:string)=>{
  const assigned=list.filter(x=>x.st.status==='open').reduce((n,x)=>n+x.st.minutes,0),over=available!==null&&assigned>available;
  return <section key={key} className="goal-week"><header><strong>{title}</strong><small>{sub}</small>
   <span className={'goal-week-load'+(over?' over':'')}>{available!==null?tr('待做 {0} / 可用 {1}',fmt(assigned),fmt(available)):tr('待做 {0}',fmt(assigned))}</span></header>
   {list.map(x=><SubtaskRow key={x.st.id} state={s} {...x} busy={busy} actions={actions} showGoal pool/>)}
   {!list.length&&<p className="goals-empty-line">{ui('这周还没有分配子任务。')}</p>}
  </section>;
 };
 return <div className="goal-weeks">
  {weeks.map((w,i)=>{let available=0;for(let d=w.from;d<=w.to;d=offsetDate(d,1))available+=capacity(s,d)*60;return column(tr('第 {0} 周',i+1),md(w.from)+'–'+md(w.to),items.filter(x=>x.st.week===w.key),available,w.key);})}
  {column(ui('未分配周'),ui('在子任务里选择哪一周'),items.filter(x=>!x.st.week),null,'none')}
 </div>;
}

function GoalEditor({state:s,month,goal,busy,mutate,error,close,removed}:{state:State;month:string;goal?:Goal;busy:boolean;mutate:Mutate;error:string;close:()=>void;removed:()=>void}){
 const [id]=useState(()=>goal?.id||newId());
 const [title,setTitle]=useState(goal?.title||''),[link,setLink]=useState(goal?.link?goal.link.kind+':'+goal.link.id:''),[priority,setPriority]=useState(goal?.priority||'must'),[note,setNote]=useState(goal?.note||'');
 const m=goal?.measure;
 const [kind,setKind]=useState(m?.kind||'checklist'),[unit,setUnit]=useState(m?.kind==='count'?m.unit:''),[start,setStart]=useState(m?.kind==='count'?String(m.start):'0'),[target,setTarget]=useState(m?.kind==='count'?String(m.target):''),[hours,setHours]=useState<number|null>(m?.kind==='time'?m.target:null);
 const courses=s.life.courses.filter(c=>!c.deletedAt&&!c.hidden),projects=liveProjects(s);
 const save=async(e:React.FormEvent)=>{e.preventDefault();
  const [lk,...rest]=link.split(':'),lid=rest.join(':');
  const measure=kind==='count'?{kind,unit,start:Number(start)||0,target:Number(target)||0,current:m?.kind==='count'?m.current:Number(start)||0}:kind==='time'?{kind,target:hours??0,current:m?.kind==='time'?m.current:0}:{kind};
  if(await mutate({type:'goal.save',payload:{month,...(goal?{expected:goal.rev}:{}),goal:{id,title,link:link?{kind:lk,id:lid}:null,priority,measure,note}}},goal?ui('目标已保存。'):ui('目标已添加，接着拆成子任务吧。')))close();
 };
 const remove=async()=>{if(goal&&await askConfirm({message:ui('删除这个目标和它的子任务？已安排的当日事项和投入记录会保留。'),confirmLabel:ui('删除目标'),danger:true})&&await mutate({type:'goal.remove',payload:{month,id:goal.id}},ui('目标已删除，当日事项和投入记录保留。')))removed();};
 return <GoalModal title={goal?ui('编辑目标'):ui('新建目标')} onClose={close} error={error}><form onSubmit={save}><fieldset disabled={busy}>
  <label>{ui('目标名称')}<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} autoFocus placeholder={ui('例如：毕业论文完成初稿')}/></label>
  <label>{ui('关联项目或模块（可不选）')}<select value={link} onChange={e=>setLink(e.target.value)}><option value="">{ui('不关联')}</option>
   {projects.length>0&&<optgroup label={ui('项目')}>{projects.map(p=><option key={p.id} value={'project:'+p.id}>{p.name}</option>)}</optgroup>}
   {s.modules.some(x=>projects.some(p=>p.id===x.projectId))&&<optgroup label={ui('项目模块')}>{s.modules.filter(x=>projects.some(p=>p.id===x.projectId)).map(x=><option key={x.id} value={'module:'+x.id}>{projects.find(p=>p.id===x.projectId)?.name} · {x.name}</option>)}</optgroup>}
   {courses.length>0&&<optgroup label={ui('学习子项')}>{courses.map(c=><option key={c.id} value={'course:'+c.id}>{c.name}</option>)}</optgroup>}
  </select></label>
  <div className="goal-field"><span>{ui('优先级')}</span><div className="chips">{(['must','want'] as const).map(p=><button key={p} type="button" aria-pressed={priority===p} onClick={()=>setPriority(p)}>{ui(p==='must'?'必须':'可选')}</button>)}</div></div>
  <div className="goal-field"><span>{ui('进度怎么算')}</span><div className="chips">{([['checklist','按子任务勾选'],['count','按数量'],['time','按时长']] as const).map(([k,n])=><button key={k} type="button" aria-pressed={kind===k} onClick={()=>setKind(k)}>{ui(n)}</button>)}</div>
   <small className="hint">{kind==='checklist'?ui('完成的子任务 ÷ 全部子任务；取消的不计入。'):kind==='count'?ui('例如 Easy German 16 → 64 个视频。第一版手动填写当前数量。'):ui('例如德语本月 40h。第一版手动填写已投入时长。')}</small></div>
  {kind==='count'&&<div className="fields cols-3"><label>{ui('单位')}<input maxLength={20} value={unit} onChange={e=>setUnit(e.target.value)} placeholder={ui('个视频')}/></label><label>{ui('起始数量')}<input type="number" min={0} step="any" value={start} onChange={e=>setStart(e.target.value)}/></label><label>{ui('目标数量')}<input type="number" min={0} step="any" required value={target} onChange={e=>setTarget(e.target.value)}/></label></div>}
  {kind==='time'&&<DurationInput label={ui('本月目标时长')} value={hours} max={44640} onChange={setHours}/>}
  <label>{ui('备注（可不填）')}<textarea rows={2} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>
  <div className="form-footer">{goal&&<button type="button" className="text-btn goal-cancel-btn" onClick={()=>void remove()}>{ui('删除目标')}</button>}<button type="button" onClick={close}>{ui('取消')}</button><button className="primary">{ui('保存')}</button></div>
 </fieldset></form></GoalModal>;
}

function PlanEditor({plan,busy,mutate,error,close}:{plan:GoalPlan;busy:boolean;mutate:Mutate;error:string;close:()=>void}){
 const [available,setAvailable]=useState<number|null>(plan.available),[note,setNote]=useState(plan.note);
 return <GoalModal title={tr('{0} 的设置与备注',plan.month)} onClose={close} error={error}><form onSubmit={async e=>{e.preventDefault();if(await mutate({type:'goal.plan.save',payload:{month:plan.month,note,available}},ui('已保存。')))close();}}><fieldset disabled={busy}>
  <DurationInput label={ui('本月可用时间（可不填）')} value={available} max={44640} onChange={setAvailable}/>
  <label>{ui('备注（可不填）')}<textarea rows={3} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>
  <p className="hint">{ui('每周可用时间按「今日可投入时间」的设置计算；这里是整月的总量参考。')}</p>
  <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button className="primary">{ui('保存')}</button></div>
 </fieldset></form></GoalModal>;
}
