import { Text } from '@astryxdesign/core/Text';
import type { TaskGate } from '../platform/api';
import { useT } from '../platform/i18n';
import { gateWordsOf } from './gateWordsOf';
import { plainCheck, rawCheck } from './gateWords';

const MARK = { met: '✓', unmet: '✗' } as const;

export function GateLine({ gate }: { gate: TaskGate | undefined }) {
  const t = useT();
  if (!gate || (gate.state === 'not_applicable' && !gate.holds.length)) return null;
  return (
    <span className={`decision-gate is-${gate.state}`} aria-label={t.task.gateLabel}>
      <Text type="supporting" color="secondary">{t.task.gateLabel}:</Text>
      {gate.checks.map((check, at) => (
        <span key={`${check.left}-${at}`} className={`decision-gate-item${check.passed ? ' is-met' : ' is-unmet'}`} title={`${rawCheck(gateWordsOf(t), check)} · ${t.task.gateValue(check.value)}`}>
          <Text type="supporting">{`${plainCheck(gateWordsOf(t), check)} ${check.passed ? MARK.met : MARK.unmet}`}</Text>
        </span>
      ))}
      {gate.holds.map((hold, at) => (
        <span key={`hold-${at}`} className="decision-gate-item is-unmet" title={hold.why || hold.by}>
          <Text type="supporting">{`${t.task.gateHeldBy(hold.by, '')} ${MARK.unmet}`}</Text>
        </span>
      ))}
    </span>
  );
}
