import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { waitingCount, type Stuck, type TaskRef } from '../../../server/src/notify/report.shared';
import { api, type Digest } from '../platform/api';
import { useT } from '../platform/i18n';
import { compact } from '../platform/PulseNote';
import { showSection } from '../platform/route';
import { StatTile } from '../platform/StatTile';
import { HBars, runKindName } from '../platform/Bars';

const OPEN_UP_TO = 6;
const LISTED = 30;

interface Props { here: string; onOpen: (task: TaskRef) => void; onWeek: () => void; notify: (m: string) => void }

export function DigestCard({ here, onOpen, onWeek, notify }: Props) {
  const t = useT();
  const words = t.digest;
  const [digest, setDigest] = useState<Digest | null>(null);
  const [sending, setSending] = useState(false);
  const load = useCallback(() => api<Digest>('/digest').then(setDigest).catch(() => undefined), []);
  useEffect(() => {
    void load();
    window.addEventListener('duckdock-notice', load);
    return () => window.removeEventListener('duckdock-notice', load);
  }, [load]);
  if (!digest) return null;
  const send = () => { setSending(true); api('/digest/send', 'POST').then(() => notify(t.notify.digestSentNow)).catch((e: Error) => notify(e.message)).finally(() => setSending(false)); };
  const waiting = waitingCount(digest);
  const waitingSub = [digest.questions.length ? words.questionsOf(digest.questions.length) : '', digest.knowledge.length ? words.knowledgeOf(digest.knowledge.length) : ''].filter(Boolean).join(' · ');
  const quiet = !digest.finished.length && !waiting && !digest.stuck.length && !digest.tokens;
  return (
    <section className="digest" aria-label={words.title}>
      <header className="digest-head">
        <span className="digest-title"><Text weight="semibold">{words.title}</Text><Text type="supporting" color="secondary">{words.window}</Text></span>
        <span className="spacer" />
        <Button size="sm" variant="ghost" label={words.week} onClick={onWeek} />
        <Button size="sm" variant="ghost" label={words.settings} onClick={() => showSection('notifications')} />
        <Button size="sm" variant="secondary" label={words.send} isDisabled={sending} onClick={send} />
      </header>
      {quiet ? <Text color="secondary">{words.empty}</Text> : (
        <>
          <div className="stat-row">
            <StatTile label={words.finished} value={digest.finished.length} sub={words.mergedOf(digest.finished.filter((f) => f.merged).length)} />
            <StatTile label={words.waiting} value={waiting} sub={waitingSub || undefined} />
            <StatTile label={words.stuck} value={digest.stuck.length} />
            <StatTile label={words.tokens} value={compact(t, digest.tokens)} change={{ now: digest.tokens, before: digest.tokens_before, better: 'none' }} against={words.dayBefore} />
          </div>
          <div className="digest-lists">
            <TaskList title={words.finished} rows={digest.finished.map((f) => ({ ref: f, tail: f.merged ? words.merged : '', tone: 'green' as const }))} here={here} onOpen={onOpen} />
            <TaskList title={words.questions} rows={digest.questions.map((q) => ({ ref: q, tail: q.why, tone: 'blue' as const }))} here={here} onOpen={onOpen} />
            <TaskList title={words.stuck} rows={digest.stuck.map((s) => ({ ref: s, tail: stuckLine(t.digest.how, s), tone: s.how === 'returned' ? ('orange' as const) : ('red' as const) }))} here={here} onOpen={onOpen} />
            {digest.spend.length > 0 && <Spend digest={digest} />}
          </div>
          {digest.improvements_open > 0 && <Text type="supporting" color="secondary">{words.improvements(digest.improvements_open)}</Text>}
        </>
      )}
    </section>
  );
}

const stuckLine = (how: Record<Stuck['how'], string>, s: Stuck) => (s.why ? `${how[s.how]}: ${s.why}` : how[s.how]);

type Tone = 'green' | 'blue' | 'orange' | 'red';
function TaskList({ title, rows, here, onOpen }: { title: string; rows: { ref: TaskRef; tail: string; tone: Tone }[]; here: string; onOpen: (task: TaskRef) => void }) {
  const t = useT();
  if (!rows.length) return null;
  return (
    <details className="digest-list" open={rows.length <= OPEN_UP_TO}>
      <summary><Text weight="medium">{title}</Text><Text color="secondary" hasTabularNumbers>{rows.length}</Text></summary>
      <ul>
        {rows.slice(0, LISTED).map(({ ref, tail, tone }, i) => (
          <li key={`${ref.id}:${i}`}>
            <button type="button" onClick={() => onOpen(ref)}>
              <span className={`digest-dot ${tone}`} aria-hidden="true" />
              <span className="digest-line"><Text maxLines={1}>{ref.title}</Text>{tail && <Text type="supporting" color="secondary" maxLines={2}>{tail}</Text>}</span>
              {ref.project_id !== here && ref.project && <Badge variant="neutral" label={ref.project} />}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > LISTED && <Text type="supporting" color="secondary">{t.digest.more(rows.length - LISTED)}</Text>}
    </details>
  );
}

function Spend({ digest }: { digest: Digest }) {
  const t = useT();
  const rows = digest.spend.map((p) => ({ key: p.project_id, label: p.project, value: p.tokens, before: p.before, title: t.digest.kindsOf(p.project, p.kinds.map((k) => `${runKindName(t, k.kind)} ${compact(t, k.tokens)}`).join(', ')) }));
  return (
    <details className="digest-list" open>
      <summary><Text weight="medium">{t.digest.byProject}</Text><Text color="secondary" hasTabularNumbers>{compact(t, digest.tokens)}</Text></summary>
      <HBars rows={rows} format={(n) => compact(t, n)} label={t.digest.byProject} />
    </details>
  );
}
