import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {CalendarPlus,Check,MoreHorizontal,Plus,X} from 'lucide-react';
import {type State,type Command,businessDate,offsetDate,finished,formatTime as fmt} from '../lib/model';
import {monthWeeks} from '../lib/monthly-plan-schema';
import {dueState,liveLinkedTask,subtaskForTask,weekIndex,type Goal,type GoalPlan,type GoalSubtask} from '../lib/goal-plans';
import {linkedTaskDay} from '../lib/goal-task-day';
import {dialogBackdrop} from './dialog-backdrop';
import DurationInput from './duration-input';
import {t as ui,tr} from '../lib/i18n';
import './monthly-goals.css';

export type Mutate=(c:Command,message?:string)=>Promise<boolean>;
export type Ref={plan:GoalPlan;goal:Goal;st:GoalSubtask};
export const md=(d:string)=>d?d.slice(5).replace('-','/'):'';
/** The linked task and where it really stands (a split task's `date` is only its first segment). */
const linkedDay=(s:State,st:GoalSubtask)=>{const task=liveLinkedTask(s.tasks,st);return {task,day:task?linkedTaskDay(s,task):undefined};};
const newId=()=>crypto.randomUUID();

export function goalLinkName(s:State,goal:Goal){
 const l=goal.link;if(!l)return '';
 if(l.kind==='project')return s.projects.find(p=>p.id===l.id)?.name||'';
 if(l.kind==='module'){const m=s.modules.find(x=>x.id===l.id);const p=s.projects.find(x=>x.id===m?.projectId);return [p?.name,m?.name].filter(Boolean).join(' · ');}
 return s.life.courses.find(c=>c.id===l.id)?.name||'';
}
export function GoalModal({title,onClose,error,children,wide}:{title:string;onClose:()=>void;error?:string;children:ReactNode;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
 return createPortal(<dialog {...dialogBackdrop} ref={ref} className={'modal goal-modal'+(wide?' wide':'')} aria-label={title} onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2>{title}</h2><button type="button" className="icon-btn" aria-label={ui('关闭')} onClick={onClose}><X/></button></header>
  {children}{error&&<p role="alert" className="inline-error">{ui(error)}</p>}
 </dialog>,document.body);
}

/** "Due 12/11 · Week 2 · 1h · On 12/04" — the small line under a subtask title. */
export function SubtaskMeta({state:s,plan,goal,st,showGoal}:Ref&{state:State;showGoal?:boolean}){
 const today=businessDate(s.settings),due=dueState(st,today),{task,day}=linkedDay(s,st),n=st.week?weekIndex(plan,st.week):0;
 const parts:ReactNode[]=[];
 if(showGoal){const link=goalLinkName(s,goal);parts.push(<span key="g">{link||goal.title}</span>);}
 if(st.due)parts.push(<span key="d" className={'goal-due '+due}>{due==='overdue'?tr('已过期 · 截止 {0}',md(st.due)):tr('截止 {0}',md(st.due))}</span>);
 if(n>0)parts.push(<span key="w">{tr('第 {0} 周',n)}</span>);
 if(st.minutes&&!task?.followUp)parts.push(<span key="m">{fmt(st.minutes)}</span>);// 跟进型: no estimate shown
 if(task?.followUp&&day&&st.status==='open')parts.push(day.followUp?<span key="t" className={'goal-on-day'+(day.followUp<today?' goal-due overdue':'')}>{tr('下次跟进 {0}',md(day.followUp))}</span>:<span key="t" className="goal-due soon">{ui('待定下次跟进')}</span>);
 else if(task&&day&&st.status==='open'){
  if(day.date)parts.push(<span key="t" className="goal-on-day">{tr('已安排 {0}',md(day.date))}</span>);
  if(day.date&&day.pending>0)parts.push(<span key="p">{tr('另有 {0} 待安排',fmt(day.pending))}</span>);
  if(!day.date)parts.push(day.planned?<span key="t" className="goal-due soon">{day.pending?tr('待安排 {0}',fmt(day.pending)):ui('待安排')}</span>:<span key="t" className="goal-on-day">{ui('已关联事项')}</span>);
 }
 if(st.status==='done'&&st.doneDate)parts.push(<span key="c">{tr('{0} 完成',md(st.doneDate))}</span>);
 if(st.status==='cancelled')parts.push(<span key="x">{ui('已取消')}</span>);
 return <small className="goal-sub-meta">{parts.flatMap((p,i)=>i?[<i key={'s'+i} aria-hidden="true">·</i>,p]:[p])}</small>;
}

type EditRef={plan:GoalPlan;goal:Goal;st?:GoalSubtask};
type DialogState={kind:'edit';ref:EditRef}|{kind:'schedule';ref:Ref}|{kind:'check';ref:Ref}|null;

/** One place for the subtask actions shared by the goal page, the task pool and Today. */
export function useSubtaskActions(state:State,busy:boolean,mutate:Mutate,error:string){
 const [dialog,setDialog]=useState<DialogState>(null);
 const today=businessDate(state.settings);
 const check=(ref:Ref,done:boolean)=>{
  if(done&&ref.goal.measure.kind==='count'&&ref.st.milestone!==undefined)return setDialog({kind:'check',ref});
  void mutate({type:'goal.subtask.check',payload:{month:ref.plan.month,goalId:ref.goal.id,id:ref.st.id,done,date:today}},done?ui('子任务已完成，关联的当日事项同步更新。'):ui('已取消勾选，关联的当日事项同步恢复。'));
 };
 const schedule=(ref:Ref,date:string)=>mutate({type:'goal.subtask.schedule',payload:{month:ref.plan.month,goalId:ref.goal.id,id:ref.st.id,date,taskId:newId()}},date===today?ui('已加入今天，完成后子任务会自动打勾。'):tr('已安排到 {0}。',md(date)));
 const node=dialog?.kind==='edit'?<SubtaskEditor state={state} {...dialog.ref} busy={busy} mutate={mutate} error={error} close={()=>setDialog(null)}/>
  :dialog?.kind==='schedule'?<ScheduleDialog state={state} r={dialog.ref} busy={busy} error={error} schedule={schedule} close={()=>setDialog(null)}/>
  :dialog?.kind==='check'?<MilestoneDialog state={state} r={dialog.ref} busy={busy} mutate={mutate} error={error} close={()=>setDialog(null)}/>:null;
 return {check,schedule,edit:(ref:EditRef)=>setDialog({kind:'edit',ref}),pick:(ref:Ref)=>setDialog({kind:'schedule',ref}),node};
}

export function SubtaskRow({state:s,plan,goal,st,busy,actions,showGoal,pool,extra}:Ref&{state:State;busy:boolean;actions:ReturnType<typeof useSubtaskActions>;showGoal?:boolean;pool?:boolean;extra?:ReactNode}){
 const today=businessDate(s.settings),{day}=linkedDay(s,st),on=day?.date||'',ref={plan,goal,st},done=st.status==='done',cancelled=st.status==='cancelled',due=dueState(st,today);
 return <div className={'goal-sub'+(done?' done':'')+(cancelled?' cancelled':'')+(due?' due-'+due:'')}>
  <button type="button" className={'check-btn'+(done?' checked':'')} disabled={busy||cancelled} aria-pressed={done} aria-label={(done?ui('撤销完成：'):ui('完成：'))+st.title} onClick={()=>actions.check(ref,!done)}>{done&&<Check size={13}/>}</button>
  <div className="goal-sub-body"><strong title={st.title}>{st.title}</strong>{!pool&&st.criterion&&<span className="goal-sub-criterion">{st.criterion}</span>}<SubtaskMeta state={s} {...ref} showGoal={showGoal}/></div>
  <div className="goal-sub-actions">
   {pool&&!done&&!cancelled&&!on&&<button type="button" className="resident-icon resident-add" disabled={busy} title={ui('加入今天')} aria-label={ui('加入今天')+'：'+st.title} onClick={()=>void actions.schedule(ref,today)}><Plus size={16}/></button>}
   {!done&&!cancelled&&<button type="button" className={'resident-icon'+(on?' goal-day':'')} disabled={busy} title={on?tr('已安排 {0}，点此改日期',md(on)):ui('安排到某天')} aria-label={(on?tr('已安排 {0}，点此改日期',md(on)):ui('安排到某天'))+'：'+st.title} onClick={()=>actions.pick(ref)}>{on?md(on):<CalendarPlus size={16}/>}</button>}
   {extra}
   <button type="button" className="resident-icon" disabled={busy} title={ui('编辑子任务')} aria-label={ui('编辑子任务')+'：'+st.title} onClick={()=>actions.edit(ref)}><MoreHorizontal size={16}/></button>
  </div>
 </div>;
}

export function SubtaskEditor({state:s,plan,goal,st,busy,mutate,error,close}:{state:State;plan:GoalPlan;goal:Goal;st?:GoalSubtask;busy:boolean;mutate:Mutate;error:string;close:()=>void}){
 const [id]=useState(()=>st?.id||newId());
 const [title,setTitle]=useState(st?.title||''),[criterion,setCriterion]=useState(st?.criterion||''),[minutes,setMinutes]=useState<number|null>(st?.minutes??60);
 const [due,setDue]=useState(st?.due||''),[week,setWeek]=useState(st?.week||''),[milestone,setMilestone]=useState(st?.milestone===undefined?'':String(st.milestone));
 const linked=st?liveLinkedTask(s.tasks,st):undefined,[taskId,setTaskId]=useState(linked?.id||'');
 const candidates=s.tasks.filter(t=>!t.deletedAt&&!t.templateOnly&&(t.id===linked?.id||!finished(t)&&!subtaskForTask(s,t.id))).sort((a,b)=>(a.date||'0').localeCompare(b.date||'0')||a.title.localeCompare(b.title,'zh'));
 const pickTask=(id:string)=>{setTaskId(id);const t=s.tasks.find(x=>x.id===id);if(t&&!st){if(!title.trim())setTitle(t.title);if(t.minutes)setMinutes(t.minutes);}};
 const weeks=monthWeeks(plan.month,plan.weekStart),count=goal.measure.kind==='count';
 const save=async(e:React.FormEvent)=>{e.preventDefault();
  const subtask={id,title,criterion,minutes:minutes??0,due,week,...(count&&milestone.trim()!==''?{milestone:Number(milestone)}:{})};
  const changed=taskId!==(linked?.id||'');
  if(await mutate({type:'goal.subtask.save',payload:{month:plan.month,goalId:goal.id,...(st?{expected:st.rev}:{}),...(changed?{taskId}:{}),subtask}},changed&&taskId?ui('子任务已关联原事项，完成状态和用时以原事项为准。'):st?ui('子任务已保存。'):ui('子任务已添加。')))close();
 };
 const cancel=async(cancelled:boolean)=>{if(st&&await mutate({type:'goal.subtask.cancel',payload:{month:plan.month,goalId:goal.id,id:st.id,cancelled}},cancelled?ui('子任务已取消，记录保留，不计入完成比例。'):ui('子任务已恢复。')))close();};
 return <GoalModal title={st?ui('编辑子任务'):ui('添加子任务')} onClose={close} error={error}><form onSubmit={save}><fieldset disabled={busy}>
  <p className="goal-modal-context">{goal.title}</p>
  {(st?.status!=='cancelled')&&<label>{ui('关联已有事项（可不填）')}<select value={taskId} onChange={e=>pickTask(e.target.value)}><option value="">{ui('不关联，安排到某天时再新建')}</option>{candidates.map(t=><option key={t.id} value={t.id}>{t.title}{t.date?' · '+md(t.date):' · '+ui('未排期')}{finished(t)?' · '+ui('已完成'):''}</option>)}</select><small className="hint">{ui('选了原事项就不再新建当日事项；完成状态和用时都以原事项为准，历史投入保留。')}</small></label>}
  <label>{ui('子任务')}<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} autoFocus placeholder={ui('例如：完成文献综述第一节')}/></label>
  <label>{ui('完成标准（一句话，可不填）')}<input maxLength={300} value={criterion} onChange={e=>setCriterion(e.target.value)} placeholder={ui('例如：写完 1500 字并发给导师')}/></label>
  <DurationInput label={ui('预计用时')} value={minutes} max={44640} onChange={setMinutes}/>
  <div className="fields cols-2">
   <label>{ui('截止日期（可不填）')}<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
   <label>{ui('分配到哪一周（可不填）')}<select value={week} onChange={e=>setWeek(e.target.value)}><option value="">{ui('暂不分配')}</option>{weeks.map((w,i)=><option key={w.key} value={w.key}>{tr('第 {0} 周',i+1)} · {md(w.from)}–{md(w.to)}</option>)}</select></label>
  </div>
  {count&&<label>{tr('数量里程碑：截止时到多少{0}（可不填）',goal.measure.kind==='count'&&goal.measure.unit?' ('+goal.measure.unit+')':'')}<input type="number" min={0} step="any" value={milestone} onChange={e=>setMilestone(e.target.value)}/></label>}
  {st&&<p className="hint">{st.status==='cancelled'?ui('这个子任务已取消，恢复后重新计入完成比例。'):ui('取消后保留记录，不计入完成比例；已安排的当日事项不会被删除。')}</p>}
  <div className="form-footer">{st&&<button type="button" className="text-btn goal-cancel-btn" onClick={()=>void cancel(st.status!=='cancelled')}>{st.status==='cancelled'?ui('恢复子任务'):ui('取消这个子任务')}</button>}<button type="button" onClick={close}>{ui('关闭')}</button><button className="primary">{ui('保存')}</button></div>
 </fieldset></form></GoalModal>;
}

function ScheduleDialog({state:s,r,busy,error,schedule,close}:{state:State;r:Ref;busy:boolean;error:string;schedule:(ref:Ref,date:string)=>Promise<boolean>;close:()=>void}){
 const today=businessDate(s.settings),{task,day}=linkedDay(s,r.st),move=!!task&&!day?.split&&!!day?.date;
 const [date,setDate]=useState(day?.date||today);
 return <GoalModal title={move?ui('改到哪天'):ui('安排到某天')} onClose={close} error={error}><form onSubmit={async e=>{e.preventDefault();if(await schedule(r,date))close();}}><fieldset disabled={busy}>
  <p className="goal-modal-context">{r.st.title}</p>
  <div className="chips">{[[ui('今天'),today],[ui('明天'),offsetDate(today,1)],[ui('后天'),offsetDate(today,2)]].map(([n,d])=><button key={d} type="button" aria-pressed={date===d} onClick={()=>setDate(d)}>{n}</button>)}</div>
  <label>{ui('日期')}<input type="date" required min={today} value={date} onChange={e=>setDate(e.target.value)}/></label>
  <p className="hint">{task&&day?.split?(day.pending?tr('这个事项分过段：会在这天新增一段，安排剩下的 {0}；过去没做完的分段会结束。',fmt(day.pending)):ui('这个事项分过段，剩下的部分都已排好；要改日期请在分段安排中调整。')):task?ui('会移动已关联的事项，不会再新建一个。'):ui('会在这天生成一个关联的当日事项；在今日页完成它，子任务会自动打勾。')}</p>
  <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button className="primary" disabled={!date||date<today||move&&day?.date===date||!!day?.split&&!day.pending}>{move&&day?.date===date?ui('已在这天'):tr('安排到 {0}',md(date))}</button></div>
 </fieldset></form></GoalModal>;
}

function MilestoneDialog({state:s,r,busy,mutate,error,close}:{state:State;r:Ref;busy:boolean;mutate:Mutate;error:string;close:()=>void}){
 const m=r.goal.measure,today=businessDate(s.settings);
 const [count,setCount]=useState(String(Math.max(r.st.milestone??0,m.kind==='count'?m.current:0)));
 return <GoalModal title={ui('完成这个里程碑')} onClose={close} error={error}><form onSubmit={async e=>{e.preventDefault();if(await mutate({type:'goal.subtask.check',payload:{month:r.plan.month,goalId:r.goal.id,id:r.st.id,done:true,date:today,...(count.trim()!==''?{count:Number(count)}:{})}},ui('里程碑已完成，目标数量已更新。')))close();}}><fieldset disabled={busy}>
  <p className="goal-modal-context">{r.st.title}</p>
  <label>{tr('实际到了多少{0}？（可不填）',m.kind==='count'&&m.unit?' ('+m.unit+')':'')}<input type="number" min={0} step="any" value={count} onChange={e=>setCount(e.target.value)} autoFocus/></label>
  <p className="hint">{tr('里程碑：{0}；目标当前 {1}。只会调高当前数量，不会调低。',String(r.st.milestone),m.kind==='count'?String(m.current):'')}</p>
  <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button className="primary">{ui('确认完成')}</button></div>
 </fieldset></form></GoalModal>;
}
