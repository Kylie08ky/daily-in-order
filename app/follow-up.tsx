import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {type State,type Task,type Command,businessDate,offsetDate,formatTime as fmt} from '../lib/model';
import {followUpStats} from '../lib/follow-up';
import {rawPlans} from '../lib/task-plans';
import {dialogBackdrop} from './dialog-backdrop';
import {t as ui,tr} from '../lib/i18n';
import './task-plans.css';

type Mutate=(c:Command,message?:string)=>Promise<boolean>;
const md=(d:string)=>d.slice(5);
/** The Monday after `date` (a week later when `date` is a Monday). */
export const nextMonday=(date:string)=>{const d=new Date(date+'T12:00:00Z').getUTCDay();return offsetDate(date,((8-d)%7)||7);};

/** The card line for a 跟进型 task: 跟进中 · 下次 12-07 · 已跟进 3 次 · 累计 3h 25m. */
export function followUpLine(s:State,t:Task){
 const f=followUpStats(s,t);
 if(t.progress===100)return [ui('跟进型'),tr('已跟进 {0} 次',f.count),tr('累计 {0}',fmt(f.total))].join(' · ');
 return [ui('跟进中'),f.next?tr('下次 {0}',md(f.next)):ui('未定下次'),tr('已跟进 {0} 次',f.count),tr('累计 {0}',fmt(f.total))].join(' · ');
}

/**
 * 定下次跟进 (opened from 排时间): pick the next day (后天, 3 天后, 下周一 or any day), an optional start time (empty: flexible)
 * and an optional one-line note.
 * The task then shows on that day only; earlier days keep just the time already recorded.
 */
export default function FollowUpDialog({task,state,busy,error,mutate,close}:{task:Task;state:State;busy:boolean;error:string;mutate:Mutate;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
 const today=businessDate(state.settings),f=followUpStats(state,task);
 const [date,setDate]=useState(offsetDate(today,2)),[note,setNote]=useState(task.followUp?.note||''),[start,setStart]=useState(rawPlans(task).find(p=>!p.closed)?.start||'');
 const choices:[string,string][]=[[ui('后天'),offsetDate(today,2)],[ui('3 天后'),offsetDate(today,3)],[ui('下周一'),nextMonday(today)]];
 const late=!!task.deadline&&date>task.deadline,valid=!!date&&date>=today&&!late;
 const submit=async()=>{if(valid&&await mutate({type:'task.followup.next',payload:{id:task.id,date,start,note:note.trim()}},tr('下次跟进定在 {0}。',md(date)+(start?' '+start:''))))close();};
 return createPortal(<dialog {...dialogBackdrop} ref={ref} className="modal continue-task follow-up-dialog" aria-label={ui('定下次跟进')} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><h2>{ui('定下次跟进')}</h2><button type="button" className="icon-btn" aria-label={ui('关闭')} onClick={close}><X/></button></header>
  <p className="continue-task-status"><strong>{task.title}</strong><span>{tr('已跟进 {0} 次',f.count)} · {tr('累计 {0}',fmt(f.total))}{f.next?' · '+tr('原定 {0}',md(f.next)):''}</span></p>
  <section className="task-date-move">
   <div className="tdm-head"><strong>{ui('下次跟进日期')}</strong></div>
   <div className="tdm-pick">
    {choices.map(([name,day])=><button key={name} type="button" aria-pressed={date===day} onClick={()=>setDate(day)}>{name} · {md(day)}</button>)}
    <input type="date" aria-label={ui('下次跟进日期')} value={date} min={today} max={task.deadline||undefined} onChange={e=>setDate(e.target.value)}/>
   </div>
   <label className="follow-up-note">{ui('开始时间（可不填，不填就是灵活时间）')}<input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label>
   <label className="follow-up-note">{ui('备注（可不填）')}<input maxLength={200} value={note} placeholder={ui('例如：12/7 联系第三位')} onChange={e=>setNote(e.target.value)}/></label>
   {late&&<p role="alert" className="inline-error">{tr('截止日期是 {0}，请选不晚于这天的日期。',task.deadline)}</p>}
   <small className="tdm-hint">{valid?tr('任务会出现在 {0}；之前的日期只保留已投入的记录。',md(date)):ui('请选择今天或以后的日期。')}</small>
  </section>
  {error&&<p role="alert" className="inline-error">{ui(error)}</p>}
  <div className="form-footer"><button type="button" onClick={close}>{ui('取消')}</button><button type="button" className="primary" disabled={busy||!valid} onClick={()=>void submit()}>{valid?tr('定在 {0}',md(date)):ui('确认')}</button></div>
 </dialog>,document.body);
}
