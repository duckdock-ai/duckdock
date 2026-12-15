import { Badge } from '@astryxdesign/core/Badge';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import type { ReactNode } from 'react';
import type { PullShown, PullState } from '../../../server/src/shapes/pulls.shared';
import { useNow } from './clock';
import { useT, type Dict } from './i18n';
import { NavIcon, type IconName } from './icons';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const AGO_TICK_MS = 60_000;

const ICONS: Record<PullState, IconName> = { open: 'pullOpen', draft: 'pullDraft', merged: 'pullMerged', closed: 'pullClosed' };

export function agoText(at: number, now: number, t: Dict): string {
  const ms = Math.max(0, now - at);
  if (ms < MINUTE_MS) return t.pulls.ago.now;
  if (ms < HOUR_MS) return t.pulls.ago.minutes(Math.floor(ms / MINUTE_MS));
  if (ms < DAY_MS) return t.pulls.ago.hours(Math.floor(ms / HOUR_MS));
  return t.pulls.ago.days(Math.floor(ms / DAY_MS));
}
export const useAgo = () => useNow(AGO_TICK_MS);

export function PullStateIcon({ pull }: { pull: Pick<PullShown, 'state'> }) {
  const t = useT();
  return <span className={`pull-state ${pull.state}`} role="img" aria-label={t.pulls.states[pull.state]} title={t.pulls.states[pull.state]}><NavIcon name={ICONS[pull.state]} /></span>;
}

export function PullChecks({ pull }: { pull: Pick<PullShown, 'checks' | 'checks_counts'> }) {
  const t = useT();
  if (!pull.checks) return null;
  const { passed, failed, running } = pull.checks_counts;
  const parts: [string, number, string][] = [['passed', passed, '✓'], ['failed', failed, '✗'], ['running', running, '●']];
  return (
    <span className={`pull-checks ${pull.checks}`} title={`${t.pulls.checks[pull.checks]}: ${t.pulls.checkCounts(passed, failed, running)}`}>
      <VisuallyHidden>{t.pulls.checks[pull.checks]}</VisuallyHidden>
      {parts.filter(([, n]) => n > 0).map(([kind, n, mark]) => <span key={kind} className={`pull-check ${kind}`} aria-hidden="true">{mark} {n}</span>)}
    </span>
  );
}

export function PullComments({ pull }: { pull: Pick<PullShown, 'comments' | 'threads_open'> }) {
  const t = useT();
  if (!pull.comments && !pull.threads_open) return null;
  const said = [t.pulls.comments(pull.comments), pull.threads_open ? t.pulls.threads(pull.threads_open) : ''].filter(Boolean).join(', ');
  return (
    <span className={`pull-comments${pull.threads_open ? ' open' : ''}`} title={said}>
      <NavIcon name="comment" /><span aria-hidden="true">{pull.comments}{pull.threads_open ? ` · ${pull.threads_open}` : ''}</span><VisuallyHidden>{said}</VisuallyHidden>
    </span>
  );
}

const REVIEW_TONES = { approved: 'success', changes_requested: 'error' } as const;
export function PullReview({ pull }: { pull: Pick<PullShown, 'review'> }) {
  const t = useT();
  if (!pull.review) return null;
  if (pull.review === 'review_required') return <Text type="supporting" color="secondary">{t.pulls.review[pull.review]}</Text>;
  return <Badge variant={REVIEW_TONES[pull.review]} label={t.pulls.review[pull.review]} />;
}

export function PullFacts({ pull, children }: { pull: PullShown; children?: ReactNode }) {
  return (
    <span className="pull-facts">
      <PullChecks pull={pull} />
      <PullComments pull={pull} />
      <PullReview pull={pull} />
      {children}
    </span>
  );
}

export function PullRow({ pull }: { pull: PullShown }) {
  const t = useT();
  const now = useAgo();
  return (
    <div className="pull-row" aria-label={t.pulls.rowAria(pull.repo, pull.number, pull.title)}>
      <PullStateIcon pull={pull} />
      <span className="pull-main">
        <a className="pull-title" href={pull.url} target="_blank" rel="noreferrer"><Text weight="medium" maxLines={2} wordBreak="break-word">{pull.title || `#${pull.number}`}</Text></a>
        <span className="pull-line">
          <Text type="supporting" color="secondary" hasTabularNumbers>{pull.repo}#{pull.number}</Text>
          {pull.host_updated > 0 && <Text type="supporting" color="secondary">{t.pulls.updated(agoText(pull.host_updated, now, t))}</Text>}
          {pull.files > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{t.pulls.changed(pull.additions, pull.deletions, pull.files)}</Text>}
        </span>
        <PullFacts pull={pull} />
      </span>
    </div>
  );
}

export function PullChip({ pull }: { pull: PullShown }) {
  const t = useT();
  return (
    <span className="pull-chip" title={t.pulls.rowAria(pull.repo, pull.number, pull.title)}>
      <PullStateIcon pull={pull} />
      <Text type="supporting" color="secondary" hasTabularNumbers>#{pull.number}</Text>
      {pull.files > 0 && <span className="pull-size"><Text type="supporting" hasTabularNumbers>{t.pulls.added(pull.additions)}</Text><Text type="supporting" hasTabularNumbers>{t.pulls.removed(pull.deletions)}</Text></span>}
      <PullChecks pull={pull} />
      <PullComments pull={pull} />
    </span>
  );
}
