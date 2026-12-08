import {type State,businessDate,formatTime as fmt} from '../lib/model';
import {goalProgress,poolGoalGroups,type Goal,type PoolFilter} from '../lib/goal-plans';
export {poolGoalCount} from '../lib/goal-plans';
import {SubtaskRow,useSubtaskActions,type Mutate} from './goal-ui';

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
