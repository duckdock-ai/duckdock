import { Icon } from '@astryxdesign/core/Icon';
import { planDone, planOf, type PlanState } from '../../../server/src/agents/plan.shared';
import { useT } from './i18n';

const PLAN_MARKS = { completed: 'check', in_progress: 'chevronRight', pending: null } as const;

function PlanMark({ state }: { state: PlanState }) {
  const mark = PLAN_MARKS[state];
  return mark ? <Icon icon={mark} size="xsm" color="inherit" /> : null;
}

export function PlanList({ text }: { text: string }) {
  const t = useT();
  const items = planOf(text);
  if (!items.length) return null;
  return (
    <div className="plan" role="group" aria-label={t.chat.plan}>
      <div className="plan-head"><b>{t.chat.plan}</b><span>{t.chat.planDone(planDone(items), items.length)}</span></div>
      <ol className="plan-items">
        {items.map((item, i) => (
          <li key={`${item.id}:${i}`} className={`plan-item ${item.state}`}>
            <span className="plan-mark" aria-hidden="true"><PlanMark state={item.state} /></span>
            <span className="plan-text">{item.state === 'in_progress' && item.active ? item.active : item.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
