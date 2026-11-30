import {Plus} from 'lucide-react';
import {type State,businessDate,startOfWeek,formatTime as fmt} from '../lib/model';
import {goalProgress,weekTodo,poolGoalGroups,type Goal,type PoolFilter} from '../lib/goal-plans';
export {poolGoalCount} from '../lib/goal-plans';
import {SubtaskRow,useSubtaskActions,type Mutate} from './goal-ui';
import {t as ui,tr} from '../lib/i18n';

function groupLabel(goal:Goal){
 const p=goalProgress(goal);
 return p.kind==='checklist'?`${p.done}/${p.total}`:p.kind==='time'?`${fmt(p.current)}/${fmt(p.target)}`:`${p.current}/${p.target}`;
}

export default function GoalPool({state:s,busy,mutate,error,filter}:{state:State;busy:boolean;mutate:Mutate;error:string;filter:PoolFilter}){
 const actions=useSubtaskActions(s,busy,mutate,error),groups=poolGoalGroups(s,filter,businessDate(s.settings));
 return <>{groups.map(({goal,items})=><details open key={goal.id} className="resident-group goal-pool-group">
  <summary><span className="goal-pool-name" title={goal.title}>{goal.title} · {groupLabel(goal)}</span><span>{items.length}</span></summary>
  {items.map(x=><SubtaskRow key={x.st.id} state={s} {...x} busy={busy} actions={actions} pool/>)}
 </details>)}{actions.node}</>;
}

/** Today: subtasks assigned to this week that are not on a day yet, with one-tap "Add to today". */
export function WeekGoalTodo({state:s,busy,mutate,error}:{state:State;busy:boolean;mutate:Mutate;error:string}){
 const today=businessDate(s.settings),items=weekTodo(s,startOfWeek(today,s.settings.weekStart)),actions=useSubtaskActions(s,busy,mutate,error);
 if(!items.length)return null;
 return <section className="panel goal-week-todo" aria-label={ui('本周待做')}>
  <header className="dashboard-section-head"><div><span className="eyebrow">THIS WEEK</span><h2>{ui('本周待做')}</h2><small>{tr('{0} 个月度目标子任务还没定具体哪天',items.length)}</small></div></header>
  <div className="goal-sub-list">{items.map(x=><SubtaskRow key={x.st.id} state={s} {...x} busy={busy} actions={actions} showGoal pool/>)}</div>
  <p className="hint"><Plus size={12}/> {ui('加入今天会生成关联的当日事项；在任一处打勾，两边同步。')}</p>
  {actions.node}
 </section>;
}
