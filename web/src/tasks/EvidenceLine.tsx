import { Text } from '@astryxdesign/core/Text';
import type { EvidenceShown } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

const SHORT_HEAD = 7;
const MARK = { passed: '✓', failed: '✗' } as const;
type TaskWords = Dict['task'];

function valueOf(t: TaskWords, one: EvidenceShown): string {
  if (one.state === 'missing') return t.evidenceMissing;
  if (one.state === 'outdated') return t.evidenceOutdated;
  if (one.shown) return one.shown;
  const worded = t.evidenceGoals[one.state];
  if (one.kind === 'goals' && worded) return worded;
  if (one.kind === 'links') return one.state === 'failed' ? t.evidenceLinksMissing(one.open ?? 0) : t.evidenceLinksFound;
  if (one.open !== null) return t.evidenceOpen(one.open);
  return one.head ? `${MARK[one.state]} ${t.evidenceOn(one.head.slice(0, SHORT_HEAD), one.uncommitted)}` : MARK[one.state];
}

function tipOf(t: TaskWords, one: EvidenceShown): string {
  if (one.state === 'missing') return t.evidenceMissingTip;
  const by = t.evidenceBy(one.sources.map((source) => t.evidenceSources[source] ?? source).join(', '));
  const said = one.uncommitted ? `${by}. ${t.evidenceUncommittedTip}` : by;
  return one.state === 'outdated' ? `${t.evidenceOutdatedTip}. ${said}` : said;
}

export const troubleFirst = <E extends Pick<EvidenceShown, 'state'>>(evidence: E[]): E[] => [...evidence.filter((one) => one.state !== 'passed'), ...evidence.filter((one) => one.state === 'passed')];
const sentenceOf = (t: TaskWords, one: EvidenceShown): string => t.evidenceSaid[one.kind]?.[one.state] ?? `${t.evidenceKinds[one.kind] ?? (one.name || one.kind)}: ${valueOf(t, one)}`;

export function EvidenceLine({ evidence, behind = 0 }: { evidence: EvidenceShown[]; behind?: number }) {
  const t = useT();
  if (!evidence.length) return null;
  return (
    <span className="decision-evidence" aria-label={t.task.evidenceLabel}>
      {troubleFirst(evidence).map((one) => (
        <span key={one.kind} className={`decision-evidence-item is-${one.state}`} title={tipOf(t.task, one)}>
          <span className="decision-evidence-mark" aria-hidden="true">{one.state === 'passed' ? MARK.passed : '!'}</span>
          <Text type="supporting" color={one.state === 'passed' ? 'secondary' : undefined} hasTabularNumbers>{sentenceOf(t.task, one)}</Text>
        </span>
      ))}
      {behind > 0 && <span className="decision-evidence-item is-base" title={t.task.evidenceBaseTip}><Text type="supporting" color="secondary">{t.task.evidenceBaseMoved(behind)}</Text></span>}
    </span>
  );
}
