import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {type State,type Task,type Command,businessDate,offsetDate,formatTime as fmt} from '../lib/model';
import {currentEstimate,remainingMinutes} from '../lib/task-plans';
import {dialogBackdrop} from './dialog-backdrop';
import DurationInput from './duration-input';
import {t as ui,tr} from '../lib/i18n';
import './task-plans.css';

type Mutate=(c:Command,message?:string)=>Promise<boolean>;
const md=(d:string)=>d.slice(5);
const quick=[30,60,90,120];

/**
 * 换一天继续: the task used up its planned time but is not done. Pick a day and how much more time it needs;
 * that adds one unworked segment there and raises the estimate by the same amount. Recorded time stays where it is.
 */
export default function ContinueTaskDialog({task,state,from,busy,error,mutate,close}:{task:Task;state:State;from:string;busy:boolean;error:string;mutate:Mutate;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
 const today=businessDate(state.settings),first=offsetDate(from<today?today:from,1);
 const [date,setDate]=useState(first),[minutes,setMinutes]=useState<number|null>(60),[custom,setCustom]=useState(false);
 const estimate=currentEstimate(task),actual=task.actual||0,left=remainingMinutes(task),over=Math.max(0,actual-estimate);
 const valid=!!date&&date>=today&&(!task.deadline||date<=task.deadline)&&minutes!==null&&minutes>=1&&minutes<=1440;
 const days:[string,string][]=[[ui('今天'),today],[ui('明天'),offsetDate(today,1)],[ui('后天'),offsetDate(today,2)]];
 const submit=async()=>{
  if(!valid||minutes===null)return;
  if(await mutate({type:'task.continue',payload:{id:task.id,date,minutes}},tr('已安排 {0} 继续 {1}，预计改为 {2}；已投入留在原日期。',md(date),fmt(minutes),fmt(actual+left+minutes))))close();
 };
 return createPortal(<dialog {...dialogBackdrop} ref={ref} className="modal continue-task" aria-label={ui('换一天继续')} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><h2>{ui('换一天继续')}</h2><button type="button" className="icon-btn" aria-label={ui('关闭')} onClick={close}><X/></button></header>
  <p className="continue-task-status"><strong>{task.title}</strong><span>{tr('已投入 {0} / 预计 {1}',fmt(actual),fmt(estimate))}{over?' · '+tr('超出 {0}',fmt(over)):''}</span></p>
  <p className="hint">{left?tr('还剩 {0} 已有安排；这里追加的时长会再加到预计里。',fmt(left)):ui('预计时间已经用完，但这项还没完成。选一天接着做，并估计还需要多久。')}</p>
  <section className="task-date-move">
   <div className="tdm-head"><strong>{ui('继续日期')}</strong></div>
   <div className="tdm-pick">
    {days.map(([name,day])=><button key={day} type="button" aria-pressed={date===day} onClick={()=>setDate(day)}>{name}</button>)}
    <input type="date" aria-label={ui('继续日期')} value={date} min={today} max={task.deadline||undefined} onChange={e=>setDate(e.target.value)}/>
   </div>
   <div className="tdm-head"><strong>{ui('追加时长')}</strong></div>
   <div className="tdm-pick">
    {quick.map(m=><button key={m} type="button" aria-pressed={!custom&&minutes===m} onClick={()=>{setCustom(false);setMinutes(m);}}>{fmt(m)}</button>)}
    <button type="button" aria-pressed={custom} onClick={()=>setCustom(true)}>{ui('自填')}</button>
   </div>
   {custom&&<div className="tdm-duration"><DurationInput label={ui('追加时长')} value={minutes} max={1440} onChange={setMinutes} autoFocus/></div>}
   {task.deadline&&date>task.deadline&&<p role="alert" className="inline-error">{tr('截止日期是 {0}，请选不晚于这天的日期。',task.deadline)}</p>}
   <small className="tdm-hint">{valid?tr('预计用时 {0} → {1}；{2} 新增 {3} 未做安排，已投入的记录留在原日期。',fmt(estimate),fmt(actual+left+minutes!),md(date),fmt(minutes!)):ui('请选择今天或以后的日期，并填写 1 分钟到 24 小时的时长。')}</small>
  </section>
  {error&&<p role="alert" className="inline-error">{ui(error)}</p>}
  <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button type="button" className="primary" disabled={busy||!valid} onClick={()=>void submit()}>{valid?tr('{0} 继续 {1}',md(date),fmt(minutes!)):ui('确认')}</button></div>
 </dialog>,document.body);
}
