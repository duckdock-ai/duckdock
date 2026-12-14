import { Text } from '@astryxdesign/core/Text';
import type { GateCheck, TaskGate } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

const EVIDENCE_PLACE = /^\{\{\s*evidence\.([a-z][a-z0-9_]*)\.(status|open)\s*\}\}$/;
const MARK = { met: '✓', unmet: '✗' } as const;

function checkText(t: Dict, check: GateCheck): string {
  const evidence = EVIDENCE_PLACE.exec(check.left.trim());
  const kind = evidence?.[1] ?? '';
  const left = evidence ? `${t.task.evidenceKinds[kind] ?? kind} ${t.task.gateField[evidence[2] ?? ''] ?? ''}`.trim() : check.left;
  return `${left} ${t.condition.operators[check.operator]} ${check.right}`.trim();
}

export function GateLine({ gate }: { gate: TaskGate | undefined }) {
  const t = useT();
  if (!gate || gate.state === 'not_applicable') return null;
  return (
    <span className={`decision-gate is-${gate.state}`} aria-label={t.task.gateLabel}>
      <Text type="supporting" color="secondary">{t.task.gateLabel}:</Text>
      {gate.checks.map((check, at) => (
        <span key={`${check.left}-${at}`} className={`decision-gate-item${check.passed ? ' is-met' : ' is-unmet'}`} title={t.task.gateValue(check.value)}>
          <Text type="supporting">{`${checkText(t, check)} ${check.passed ? MARK.met : MARK.unmet}`}</Text>
        </span>
      ))}
    </span>
  );
}
