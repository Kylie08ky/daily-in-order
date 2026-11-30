import TaskClassification,{TaskObjectFields} from './task-classification';
import {useState,type ReactNode} from 'react';
import {Archive,CalendarPlus,MoreHorizontal,GripVertical,Plus,RotateCcw} from 'lucide-react';
import {type State,type Task,type TaskInput,type Command,businessDate,formatTime as fmt,liveProjects} from '../lib/model';
import {residentKind,residentStatus,residentAvailable,residentOccurrence,type Resident,type ResidentKind} from '../lib/resident-tasks';
import {poolSections,type PoolSection} from '../lib/pool-sections';
import {LearningChoice} from './learning-reassign';
import DurationInput from './duration-input';
import {t as ui} from '../lib/i18n';
import GoalPool,{poolGoalCount} from './goal-pool';
import './resident-pool.css';
type Mutation=(c:Command,message?:string)=>Promise<boolean>;
const kindLabel=(kind:ResidentKind)=>kind==='long-term'?'长期常驻':'阶段性常驻';
type PoolProps={error?:string;state:State;busy:boolean;mode:'calendar'|'manage';loose:Task[];row:(t:Task)=>ReactNode;use:(t:Resident,date:string)=>void;edit:(t:Resident)=>void;mutate:Mutation};
export default function ResidentPool({state:s,busy,mode,loose,row,use,edit,mutate,error=''}:PoolProps){
 const [project,setProject]=useState('all'),[module,setModule]=useState('all'),[showInactive,setShowInactive]=useState(false),[weekOnly,setWeekOnly]=useState(false);
 const [active,setActive]=useState<'all'|'goals'|'resident'|'other'>('all');
 const today=businessDate(s.settings),goalFilter={project,module,weekOnly};
 const sec=poolSections(s,mode==='calendar'?loose:[],goalFilter,today),goalCount=mode==='calendar'?sec.counts.goals:0,goalSection=<GoalPool state={s} busy={busy} mutate={mutate} error={error} filter={goalFilter}/>;
 const hasGoals=mode==='calendar'&&(s.goalPlans.some(p=>p.month===today.slice(0,7)&&p.goals.length>0)||poolGoalCount(s,{project:'all',module:'all',weekOnly:false},today)>0);
 const counts={...sec.counts,goals:goalCount,all:sec.counts.all-sec.counts.goals+goalCount};
 const inactive=s.templates.filter(t=>(project==='all'||t.task.projectId===project)&&(module==='all'||t.task.moduleId===module)&&!residentAvailable(s,t));
 const card=(t:Resident)=>{
  const status=residentStatus(t),enabled=residentAvailable(s,t),projectName=s.projects.find(p=>p.id===t.task.projectId)?.name||ui('独立事项'),moduleName=s.modules.find(m=>m.id===t.task.moduleId)?.name;
  return <article key={t.id} className="resident-card" draggable={!busy&&enabled} onDragStart={e=>{e.dataTransfer.setData('text/template-id',t.id);e.dataTransfer.effectAllowed='copy';}}>
   <GripVertical size={14} className="resident-grip" aria-hidden="true"/>
   <div className="resident-content">
    <div className="resident-title"><strong title={t.task.title}>{t.task.title}</strong><button className="resident-icon" title={ui('编辑常驻入口')} aria-label={ui('编辑常驻入口')+'：'+t.task.title} onClick={()=>edit(t)}><MoreHorizontal size={16}/></button></div>
    <div className="resident-meta"><span title={[projectName,moduleName].filter(Boolean).join(' · ')}>{projectName}{moduleName?' · '+moduleName:''}</span><span className="resident-duration">{fmt(t.task.minutes)}</span>{!enabled&&<span className="resident-status">{ui(status==='paused'?'已暂停':status==='archived'?'已归档':'项目已结束')}</span>}</div>
    <div className="resident-bottom"><div className="resident-quick-actions">
     {enabled?<><button className="resident-icon resident-add" disabled={busy} title={ui('加入今天')} aria-label={ui('加入今天')+'：'+t.task.title} onClick={()=>use(t,today)}><Plus size={16}/></button><button className="resident-icon" disabled={busy} title={ui('选择日期')} aria-label={ui('选择日期')+'：'+t.task.title} onClick={()=>use(t,'')}><CalendarPlus size={16}/></button>{residentKind(t)==='stage'&&<button className="resident-icon resident-finish" disabled={busy} title={ui('完成并归档')} aria-label={ui('完成并归档')+'：'+t.task.title} onClick={()=>void mutate({type:'template.status',payload:{id:t.id,status:'archived'}},ui('阶段常驻已完成并归档，历史记录保留；可在「暂停与归档入口」恢复。'))}><Archive size={15}/></button>}</>:status!=='active'&&<button className="resident-icon" disabled={busy} title={ui('恢复入口')} aria-label={ui('恢复入口')+'：'+t.task.title} onClick={()=>void mutate({type:'template.status',payload:{id:t.id,status:'active'}},ui('入口已恢复。'))}><RotateCcw size={16}/></button>}
    </div></div>
   </div>
  </article>;
 };
 const groupContent=(g:PoolSection)=><>{g.entries.map(card)}{mode==='calendar'&&g.pending.map(t=><div key={t.id} className="resident-pending"><small>{ui('已有执行待安排')}</small>{row(t)}</div>)}{!g.entries.length&&!(mode==='calendar'&&g.pending.length)&&<p className="resident-empty">{ui('暂无可选入口')}</p>}</>;
 const residentGroups=sec.resident.filter(g=>g.entries.length+g.pending.length>0).map(g=><details open key={g.kind} className="resident-group"><summary>{ui(kindLabel(g.kind))}<span>{g.entries.length+g.pending.length}</span></summary>{groupContent(g)}</details>);
 const empty=<p className="resident-empty">{ui('这里暂时没有事项。')}</p>;
 const tabs=(['all','goals','resident','other'] as const).filter(kind=>kind!=='goals'||hasGoals);
 return <div className={'resident-pool resident-pool--'+mode}>
  <div className="resident-filters"><select aria-label={ui('按项目筛选')} value={project} onChange={e=>{setProject(e.target.value);setModule('all');}}><option value="all">{ui('全部项目')}</option><option value="">{ui('独立事项')}</option>{liveProjects(s).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><select aria-label={ui('按模块筛选')} value={module} onChange={e=>setModule(e.target.value)}><option value="all">{ui('全部模块')}</option><option value="">{ui('未分模块')}</option>{s.modules.filter(m=>project==='all'||m.projectId===project).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
  {mode==='calendar'&&<div className={'resident-tabs'+(hasGoals?' with-goals':'')} aria-label={ui('任务类型')}>{tabs.map(kind=><button key={kind} aria-pressed={active===kind&&!showInactive} onClick={()=>{setActive(kind);setShowInactive(false);}} title={ui(kind==='all'?'全部':kind==='goals'?'本月目标的未完成子任务':kind==='resident'?'长期和阶段常驻入口':'没有关联目标的一次性事项')}><span>{ui(kind==='all'?'全部':kind==='goals'?'本月目标':kind==='resident'?'常驻':'其他待办')}</span><small>{counts[kind]}</small></button>)}</div>}
  <div className="resident-list">
   {showInactive?<>{inactive.map(card)}{!inactive.length&&<p className="resident-empty">{ui('暂无可选入口')}</p>}</>:mode==='calendar'?<>
    {(active==='all'||active==='goals')&&hasGoals&&<label className="goal-week-only"><input type="checkbox" checked={weekOnly} onChange={e=>setWeekOnly(e.target.checked)}/>{ui('目标子任务只看本周')}</label>}
    {active==='goals'?(goalCount?goalSection:<p className="resident-empty">{ui(weekOnly?'本周没有未完成的目标子任务。':'本月目标的子任务都完成了。')}</p>)
     :active==='resident'?(counts.resident?residentGroups:empty)
     :active==='other'?(sec.other.length?sec.other.map(row):empty)
     :<>{goalCount>0&&goalSection}{residentGroups}{sec.other.length>0&&<details open className="resident-group"><summary>{ui('其他待办')}<span>{sec.other.length}</span></summary>{sec.other.map(row)}</details>}{!counts.all&&empty}</>}
   </>:sec.resident.map(g=><details open key={g.kind} className="resident-group"><summary>{ui(g.kind==='long-term'?'常驻任务模板':kindLabel(g.kind))}<span>{g.entries.length}</span></summary>{groupContent(g)}</details>)}
  </div>
  <div className="resident-footer"><button className="text-btn" aria-expanded={showInactive} onClick={()=>setShowInactive(!showInactive)}>{ui(showInactive?'返回可用入口':'暂停与归档入口')}<span>{inactive.length||''}</span></button>{!showInactive&&(mode!=='calendar'||active!=='other')&&<span className="resident-key" title={ui('常驻仅在选用时生成任务，不自动重复排期。')}>＋ {ui('加入今天')}</span>}</div>
 </div>;
}
export function ResidentEditor({state:s,entry,task,sourceTaskId,kind='long-term',busy,mutate,close}:{state:State;entry?:Resident;task:TaskInput;sourceTaskId?:string;kind?:ResidentKind;busy:boolean;mutate:Mutation;close:()=>void}){
 const [draft,setDraft]=useState({...task}),[type,setType]=useState(entry?residentKind(entry):kind),[id]=useState(entry?.id||sourceTaskId||crypto.randomUUID());
 const set=(key:keyof TaskInput,value:unknown)=>setDraft(t=>({...t,[key]:value}));
 return <form className="resident-editor" onSubmit={async e=>{e.preventDefault();if(await mutate({type:'template.save',payload:{id,task:draft,kind:type,...(sourceTaskId?{sourceTaskId}:{})}},ui('常驻入口已保存，历史执行记录保持不变。')))close();}}><fieldset disabled={busy}>
 <label>{ui('入口名称')}<input required maxLength={200} value={draft.title} onChange={e=>set('title',e.target.value)}/></label><label>{ui('任务类型')}<select value={type} onChange={e=>setType(e.target.value as ResidentKind)}><option value="long-term">{ui('长期常驻')}</option><option value="stage">{ui('阶段性常驻')}</option></select></label>
 <TaskClassification state={s} task={draft} onChange={c=>set('classification',c)}/><TaskObjectFields state={s} task={draft} onChange={v=>setDraft(t=>({...t,...v}))}/>
 <DurationInput label={ui('默认本次预计时长')} value={draft.minutes} max={1440} onChange={n=>set('minutes',n??0)}/>
 <div className="fields cols-2"><label>{ui('所属项目')}<select value={draft.projectId} onChange={e=>setDraft(t=>({...t,projectId:e.target.value,moduleId:''}))}><option value="">{ui('独立事项')}</option>{liveProjects(s).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>{ui('模块')}<select value={draft.moduleId} onChange={e=>set('moduleId',e.target.value)}><option value="">{ui('未分模块')}</option>{s.modules.filter(m=>m.projectId===draft.projectId).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label></div>
 {(!draft.activity||draft.activity.kind==='german')&&<LearningChoice state={s} value={draft.activity?.refId||''} onChange={id=>{const c=s.life.courses.find(c=>c.id===id);set('activity',c?{kind:'german',refId:c.id,category:c.category}:null);}}/>}
 <label>{ui('备注')}<textarea maxLength={4000} rows={3} value={draft.note} onChange={e=>set('note',e.target.value)}/></label><p className="hint">{ui('只保存入口，不自动排期；已有任务、实际投入与课程数量保持不变。')}</p>
 {entry&&<div className="resident-actions"><button type="button" onClick={async()=>{if(await mutate({type:'template.status',payload:{id:entry.id,status:residentStatus(entry)==='paused'?'active':'paused'}},ui('入口状态已更新，历史记录保留。')))close();}}>{ui(residentStatus(entry)==='paused'?'恢复入口':'暂停入口')}</button><button type="button" onClick={async()=>{if(await mutate({type:'template.status',payload:{id:entry.id,status:residentStatus(entry)==='archived'?'active':'archived'}},ui('入口状态已更新，历史记录保留。')))close();}}>{ui(residentStatus(entry)==='archived'?'恢复入口':'归档入口')}</button></div>}
 <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button className="primary">{ui('保存入口')}</button></div></fieldset></form>;
}
export function ResidentUse({state:s,entry,date:initialDate,start:initialStart='',busy,mutate,close,view}:{state:State;entry:Resident;date:string;start?:string;busy:boolean;mutate:Mutation;close:()=>void;view:(t:Task)=>void}){
 const [date,setDate]=useState(initialDate||businessDate(s.settings)),[start,setStart]=useState(initialStart),[minutes,setMinutes]=useState<number|null>(entry.task.minutes),[id]=useState(crypto.randomUUID());
 const existing=residentOccurrence(s,entry,date);
 return <form onSubmit={async e=>{e.preventDefault();if(existing){view(existing);close();return;}if(await mutate({type:'template.use',payload:{id:entry.id,newId:id,date,start,minutes:minutes??0}},ui('已生成本次独立事项，模板保留。')))close();}}><fieldset disabled={busy}><h3>{entry.task.title}</h3><div className="fields cols-2"><label>{ui('安排日期')}<input required type="date" value={date} onInput={e=>setDate(e.currentTarget.value)} onChange={e=>setDate(e.target.value)}/></label><label>{ui('开始时间（可不填）')}<input type="time" value={start} onInput={e=>setStart(e.currentTarget.value)} onChange={e=>setStart(e.target.value)}/></label></div><DurationInput label={ui('本次预计时长')} value={minutes} max={1440} onChange={setMinutes}/>{existing?<p role="status">{ui('当天已有此入口的任务，请查看或继续原任务。')}</p>:<p className="hint">{ui('本次执行独立记录，入口继续保留；数量进度另行记录。')}</p>}<div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button className="primary" disabled={!date}>{ui(existing?'查看 / 继续原任务':'确认加入')}</button></div></fieldset></form>;
}
