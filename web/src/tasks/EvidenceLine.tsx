import { Text } from '@astryxdesign/core/Text';
import type { EvidenceShown, Task } from '../platform/api';
import { showReportSpot } from '../platform/taskTab';
import { useT, type Dict } from '../platform/i18n';
import { troubleFirst } from './evidenceOrder';
import { EVIDENCE_KIND } from '../../../server/src/shapes/evidence.shared';

const SHORT_HEAD = 7;
const MARK = { passed: '✓', failed: '✗' } as const;
type TaskWords = Dict['task'];

function valueOf(t: TaskWords, one: EvidenceShown): string {
  if (one.state === 'missing') return t.evidenceMissing;
  if (one.state === 'outdated') return t.evidenceOutdated;
  if (one.kind === EVIDENCE_KIND.decisions) return t.evidenceDecisions(Number(one.shown));
  if (one.shown) return one.shown;
  const worded = t.evidenceGoals[one.state];
  if (one.kind === 'goals' && worded) return worded;
  if (one.kind === 'links') return one.state === 'failed' ? t.evidenceLinksMissing(one.open ?? 0) : t.evidenceLinksFound;
  if (one.open !== null) return t.evidenceOpen(one.open);
  return one.head ? `${MARK[one.state]} ${t.evidenceOn(one.head.slice(0, SHORT_HEAD), one.uncommitted)}` : MARK[one.state];
}

export const explainOf = (t: TaskWords, one: Pick<EvidenceShown, 'kind' | 'state'>): string | undefined => (one.state === 'passed' ? undefined : t.evidenceExplain[one.kind]?.[one.state]);
function tipOf(t: TaskWords, one: EvidenceShown): string {
  const explained = explainOf(t, one);
  if (explained) return explained;
  if (one.state === 'missing') return t.evidenceMissingTip;
  const by = t.evidenceBy(one.sources.map((source) => t.evidenceSources[source] ?? source).join(', '));
  const said = one.uncommitted ? `${by}. ${t.evidenceUncommittedTip}` : by;
  return one.state === 'outdated' ? `${t.evidenceOutdatedTip}. ${said}` : said;
}

const sentenceOf = (t: TaskWords, one: EvidenceShown): string => t.evidenceSaid[one.kind]?.[one.state] ?? `${t.evidenceKinds[one.kind] ?? (one.name || one.kind)}: ${valueOf(t, one)}`;

function Items({ task, items, named }: { task: Pick<Task, 'id' | 'project_id'>; items: string[]; named: boolean }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <span className="decision-evidence-items">
      {items.map((item) => (
        <button key={item} type="button" className="link decision-evidence-spot" title={`${t.task.evidenceSpot}: ${item}`} onClick={() => showReportSpot(task.project_id, task.id, item)}>{named ? item : <code>{item}</code>}</button>
      ))}
    </span>
  );
}

export function EvidenceLine({ task, behind = 0 }: { task: Pick<Task, 'id' | 'project_id' | 'evidence'>; behind?: number }) {
  const t = useT();
  const evidence = task.evidence ?? [];
  if (!evidence.length) return null;
  return (
    <span className="decision-evidence" aria-label={t.task.evidenceLabel}>
      {troubleFirst(evidence).map((one) => (
        <span key={one.kind} className={`decision-evidence-item is-${one.state}`} title={tipOf(t.task, one)}>
          <span className="decision-evidence-mark" aria-hidden="true">{one.state === 'passed' ? MARK.passed : '!'}</span>
          <Text type="supporting" color={one.state === 'passed' ? 'secondary' : undefined} hasTabularNumbers>{sentenceOf(t.task, one)}</Text>
          <Items task={task} items={one.items} named={one.kind === EVIDENCE_KIND.decisions} />
        </span>
      ))}
      {behind > 0 && <span className="decision-evidence-item is-base" title={t.task.evidenceBaseTip}><Text type="supporting" color="secondary">{t.task.evidenceBaseMoved(behind)}</Text></span>}
    </span>
  );
}
