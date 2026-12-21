import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { ASKS_CHANGED, command, type AskShown, type PermissionList } from './api';
import { askButtons, choiceForKey, keyedChoices, REFUSE, STOP, type AskButtons } from './askButtons';
import { useT, type Dict } from './i18n';
import { layerOpen, typingIn } from './keys';
import { agoText, useAgo } from './PullRow';
import { showRule } from './route';
import { ruleLink, type AskReason } from '../../../server/src/flows/askReason.shared';

const NOTE_ROWS = 2;
const PAUSE = 'pause';
const UNSANDBOXED = 'unsandboxed';
const SEARCH = 'search';
const ONCE = 'once';
const REMEMBERING = new Set(['project', 'always']);
const ACTIVE_MARK = 'data-ask-active';

const firstActiveCard = () => [...document.querySelectorAll(`[${ACTIVE_MARK}]`)].find((card) => card.checkVisibility()) ?? null;

const loading = new Map<string, Promise<PermissionList>>();
function permissionList(projectId: string | null): Promise<PermissionList> {
  const key = projectId ?? '';
  const pending = loading.get(key);
  if (pending) return pending;
  const asked = command<PermissionList>('permission.list', projectId ? { project_id: projectId } : {}).finally(() => loading.delete(key));
  loading.set(key, asked);
  return asked;
}
export interface PermissionsNow { list: PermissionList | null; failed: string }
export function usePermissionsNow(projectId: string | null): PermissionsNow {
  const [now, setNow] = useState<PermissionsNow>({ list: null, failed: '' });
  useEffect(() => {
    const load = () => { permissionList(projectId).then((list) => setNow({ list, failed: '' }), (e: Error) => setNow((was) => ({ list: was.list, failed: e.message }))); };
    load();
    window.addEventListener(ASKS_CHANGED, load);
    return () => window.removeEventListener(ASKS_CHANGED, load);
  }, [projectId]);
  return now;
}
export const usePermissions = (projectId: string | null): PermissionList | null => usePermissionsNow(projectId).list;

const named = (words: Record<string, string>, key: string, fallback: string) => Object.entries(words).find(([one]) => one === key)?.[1] ?? fallback;
export const askHeadline = (t: Dict, ask: Pick<AskShown, 'kind'>) => named(t.asks.kinds, ask.kind, t.asks.other);
const choiceWords = (t: Dict, kind: string): Record<string, string> => (kind === PAUSE ? t.asks.pauseChoices : kind === UNSANDBOXED ? t.asks.unsandboxedChoices : t.asks.choices);
export const choiceLabel = (t: Dict, ask: Pick<AskShown, 'kind'>, choice: string) => named(choiceWords(t, ask.kind), choice, choice);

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

interface CardProps { ask: AskShown; notify: (m: string) => void; isActive: boolean }

function useCardKeys(root: RefObject<HTMLElement | null>, isActive: boolean, onKey: (key: string) => boolean) {
  useEffect(() => {
    if (!isActive) return undefined;
    const key = (e: KeyboardEvent) => {
      const card = root.current;
      if (!card || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (firstActiveCard() !== card || typingIn(e.target) || layerOpen()) return;
      const onCard = e.target === document.body || (e.target instanceof Node && card.contains(e.target));
      const pressesControl = e.key === 'Enter' && e.target instanceof Element && e.target.closest('button, a') !== null;
      if (onCard && !pressesControl && onKey(e.key)) e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
}

function KeyHints({ buttons, kind }: { buttons: AskButtons; kind: string }) {
  const t = useT();
  const count = keyedChoices(buttons).length;
  return (
    <footer className="ask-keys">
      {choiceForKey(buttons, kind, 'Enter') && <span className="ask-key"><Kbd keys="Enter" /><Text type="supporting" color="secondary">{t.asks.keyAllow}</Text></span>}
      {choiceForKey(buttons, kind, 'Escape') && <span className="ask-key"><Kbd keys="Esc" /><Text type="supporting" color="secondary">{t.asks.keyDeny}</Text></span>}
      <span className="ask-key"><Kbd keys={count > 1 ? `1–${count}` : '1'} /><Text type="supporting" color="secondary">{t.asks.keyPick}</Text></span>
    </footer>
  );
}

function ScopeButton({ ask, here, scopes, busy, onPick }: { ask: AskShown; here: string; scopes: string[]; busy: string | null; onPick: (choice: string) => void }) {
  const t = useT();
  const label = (choice: string) => named(t.asks.here, choice, choiceLabel(t, ask, choice));
  const items = scopes.map((choice) => ({ label: label(choice), description: named(t.asks.scopeHints, choice, '') + (REMEMBERING.has(choice) && ask.patterns.length ? ` · ${t.asks.keeps(ask.kind === SEARCH ? t.asks.anySearch : ask.patterns.join(', '))}` : ''), onClick: () => onPick(choice) }));
  const button = <Button size="sm" variant="secondary" label={label(here)} isLoading={busy === here} isDisabled={busy !== null} onClick={() => onPick(here)} />;
  if (scopes.length < 2) return button;
  return (
    <ButtonGroup label={t.asks.scopesAria} size="sm">
      {button}
      <DropdownMenu items={items} alignment="start" renderTrigger={(props) => <IconButton {...props} size="sm" variant="secondary" label={t.asks.otherScopes} icon={<Icon icon="chevronDown" />} isDisabled={busy !== null} />} />
    </ButtonGroup>
  );
}

interface ActionsProps { ask: AskShown; buttons: AskButtons; busy: string | null; offerNote: boolean; onAnswer: (choice: string) => void; onNote: () => void }
function AskActions({ ask, buttons, busy, offerNote, onAnswer, onNote }: ActionsProps) {
  const t = useT();
  const pause = ask.kind === PAUSE;
  const { allow, here, deny, stop } = buttons;
  const allowLabel = allow === ONCE && !pause ? t.asks.allowOnce : ask.kind === UNSANDBOXED ? choiceLabel(t, ask, allow ?? '') : named(t.asks.here, allow ?? '', choiceLabel(t, ask, allow ?? ''));
  const plain = (choice: string, label: string, variant: 'primary' | 'ghost') => <Button key={choice} size="sm" variant={variant} label={label} isLoading={busy === choice} isDisabled={busy !== null} onClick={() => onAnswer(choice)} />;
  return (
    <div className="ask-item-actions">
      {allow && plain(allow, allowLabel, 'primary')}
      {here && <ScopeButton ask={ask} here={here} scopes={buttons.scopes} busy={busy} onPick={onAnswer} />}
      {deny && plain(deny, pause ? choiceLabel(t, ask, REFUSE) : t.asks.deny, 'ghost')}
      {stop && plain(stop, choiceLabel(t, ask, STOP), 'ghost')}
      {offerNote && deny && <Button size="sm" variant="ghost" label={t.asks.addNote} onClick={onNote} />}
    </div>
  );
}

export function AskCard({ ask, notify, isActive }: CardProps) {
  const t = useT();
  const now = useAgo();
  const root = useRef<HTMLElement>(null);
  const [note, setNote] = useState('');
  const [noting, setNoting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const pause = ask.kind === PAUSE;
  const buttons = askButtons(ask.options);
  const answer = (choice: string) => {
    if (busy !== null) return;
    if (pause && choice === REFUSE && !note.trim()) { setNoting(true); return; }
    setBusy(choice);
    command('ask.answer', { id: ask.id, choice, note: choice === REFUSE ? note.trim() : '' }).catch((e: Error) => notify(e.message)).finally(() => setBusy(null));
  };
  useCardKeys(root, isActive, (key) => {
    const choice = choiceForKey(buttons, ask.kind, key);
    if (choice) answer(choice);
    return choice !== null;
  });
  const remembers = buttons.scopes.some((one) => REMEMBERING.has(one));
  return (
    <article ref={root} className={`ask-item${isActive ? ' active' : ''}`} aria-label={askHeadline(t, ask)} {...(isActive ? { [ACTIVE_MARK]: '' } : {})}>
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
      {noting && <TextArea label={t.asks.note} rows={NOTE_ROWS} hasAutoFocus isOptional={!pause} placeholder={t.asks.noteHint} value={note} onChange={(v) => setNote(v ?? '')} />}
      <AskActions ask={ask} buttons={buttons} busy={busy} offerNote={!noting && !pause} onAnswer={answer} onNote={() => setNoting(true)} />
      {isActive && <KeyHints buttons={buttons} kind={ask.kind} />}
    </article>
  );
}

export function AskList({ asks, notify }: { asks: AskShown[]; notify: (m: string) => void }) {
  if (!asks.length) return null;
  return <div className="ask-list">{asks.map((ask, i) => <AskCard key={ask.id} ask={ask} notify={notify} isActive={i === 0} />)}</div>;
}
