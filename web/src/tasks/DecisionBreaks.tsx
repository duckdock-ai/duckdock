import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { showPage } from '../platform/route';
import { breakPlace, DEFAULT_SEVERITY_COLOR, SEVERITY_COLOR } from './findingShown';

interface Props { task: Pick<Task, 'project_id' | 'breaks'>; busy: boolean; onSendBack: (remark: string) => void; onReason: () => void }

export function DecisionBreaks({ task, busy, onSendBack, onReason }: Props) {
  const t = useT();
  const breaks = task.breaks ?? [];
  if (!breaks.length) return null;
  return (
    <ul className="decision-breaks" aria-label={t.task.breaksLabel}>
      {breaks.map((one) => {
        const place = breakPlace(one);
        return (
          <li key={`${one.decision.id}:${place}:${one.text}`} className="decision-break">
            <div className="decision-break-head">
              <span className={`chip chip-${SEVERITY_COLOR[one.severity] ?? DEFAULT_SEVERITY_COLOR}`}>{t.report.severity[one.severity] ?? one.severity}</span>
              <Text weight="medium">{t.task.breaks(one.decision.title)}</Text>
              {one.decision.source === 'page'
                ? <button type="button" className="link" onClick={() => showPage(task.project_id, one.decision.id)}>{t.task.breakOpen}</button>
                : one.decision.id !== one.decision.title && <code className="decision-break-source">{one.decision.id}</code>}
            </div>
            {place && <code className="decision-break-place">{place}</code>}
            <Text type="supporting" maxLines={4}>{one.text}</Text>
            <div className="decision-break-actions">
              <Button size="sm" variant="secondary" label={t.task.breakSendBack} isDisabled={busy} onClick={() => onSendBack(t.task.breakRemark(one.decision.title, place, one.text))} />
              <Button size="sm" variant="ghost" label={t.task.breakAccept} isDisabled={busy} onClick={onReason} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
