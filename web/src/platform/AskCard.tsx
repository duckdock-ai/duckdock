import { useEffect, useState, type MouseEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { ASKS_CHANGED, command, type AskShown, type PermissionList } from './api';
import { useT, type Dict } from './i18n';
import { agoText, useAgo } from './PullRow';
import { showRule } from './route';
import { ruleLink, type AskReason } from '../../../server/src/flows/askReason.shared';

const NOTE_ROWS = 2;
const PAUSE = 'pause';
const SEARCH = 'search';
const REFUSE = 'refuse';
const REMEMBERING = new Set(['project', 'always']);

export function usePermissions(projectId: string | null): PermissionList | null {
  const [list, setList] = useState<PermissionList | null>(null);
  useEffect(() => {
    const load = () => { command<PermissionList>('permission.list', projectId ? { project_id: projectId } : {}).then(setList).catch(() => setList(null)); };
    load();
    window.addEventListener(ASKS_CHANGED, load);
    return () => window.removeEventListener(ASKS_CHANGED, load);
  }, [projectId]);
  return list;
}

const named = (words: Record<string, string>, key: string, fallback: string) => Object.entries(words).find(([one]) => one === key)?.[1] ?? fallback;
export const askHeadline = (t: Dict, ask: Pick<AskShown, 'kind'>) => named(t.asks.kinds, ask.kind, t.asks.other);
export const choiceLabel = (t: Dict, ask: Pick<AskShown, 'kind'>, choice: string) => named(ask.kind === PAUSE ? t.asks.pauseChoices : t.asks.choices, choice, choice);

function Fact({ label, children }: { label: string; children: string }) {
  if (!children) return null;
  return <div className="ask-fact"><Text type="supporting" color="secondary">{label}</Text><Text type="supporting">{children}</Text></div>;
}

export function AskReasonLine({ reason, projectId }: { reason: AskReason; projectId: string }) {
  const t = useT();
  const open = (e: MouseEvent) => { e.preventDefault(); showRule(projectId, reason.rule_id); };
  return (
    <div className="ask-fact">
      <Text type="supporting" color="secondary">{t.asks.because}</Text>
      <span className="ask-reason">
        <Text type="supporting">{reason.text}</Text>
        <Link type="supporting" hasUnderline href={ruleLink('', projectId, reason.rule_id)} onClick={open}>{reason.rule_id ? t.asks.openRule : t.asks.openRules}</Link>
      </span>
    </div>
  );
}

export function AskCard({ ask, notify }: { ask: AskShown; notify: (m: string) => void }) {
  const t = useT();
  const now = useAgo();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const pause = ask.kind === PAUSE;
  const answer = (choice: string) => {
    setBusy(choice);
    command('ask.answer', { id: ask.id, choice, note: choice === REFUSE ? note.trim() : '' }).catch((e: Error) => notify(e.message)).finally(() => setBusy(null));
  };
  const remembers = ask.options.some((one) => REMEMBERING.has(one));
  const primary = ask.options.find((one) => one !== REFUSE && one !== 'stop');
  return (
    <article className="ask-item" aria-label={askHeadline(t, ask)}>
      <header className="ask-item-head">
        <Badge variant={pause ? 'orange' : 'blue'} label={askHeadline(t, ask)} />
        <Text type="supporting" color="secondary">{`${named(t.asks.who, ask.asker, ask.agent)}${ask.agent ? ` · ${ask.agent}` : ''} · ${t.asks.asked(agoText(ask.asked_at, now, t))}`}</Text>
      </header>
      <pre className="ask-item-subject">{ask.subject}</pre>
      <div className="ask-facts">
        <Fact label={t.asks.risk}>{ask.risk}</Fact>
        <Fact label={t.asks.why}>{ask.why === ask.subject ? '' : ask.why}</Fact>
        <Fact label={t.asks.where}>{ask.place}</Fact>
        <Fact label={t.asks.pattern}>{remembers ? (ask.kind === SEARCH ? t.asks.anySearch : ask.patterns.join(', ')) : ''}</Fact>
        <AskReasonLine reason={ask.reason} projectId={ask.project_id} />
      </div>
      {!remembers && !pause && <Text type="supporting" color="secondary">{t.asks.neverRemembered}</Text>}
      <TextArea label={t.asks.note} rows={NOTE_ROWS} isOptional={!pause} placeholder={t.asks.noteHint} value={note} onChange={(v) => setNote(v ?? '')} />
      <div className="ask-item-actions">
        {ask.options.map((choice) => (
          <Button key={choice} size="sm" variant={choice === primary ? 'primary' : choice === REFUSE || choice === 'stop' ? 'ghost' : 'secondary'}
            label={choiceLabel(t, ask, choice)} isLoading={busy === choice} isDisabled={busy !== null || (pause && choice === REFUSE && !note.trim())} onClick={() => answer(choice)} />
        ))}
      </div>
    </article>
  );
}

export function AskList({ asks, notify }: { asks: AskShown[]; notify: (m: string) => void }) {
  if (!asks.length) return null;
  return <div className="ask-list">{asks.map((ask) => <AskCard key={ask.id} ask={ask} notify={notify} />)}</div>;
}
