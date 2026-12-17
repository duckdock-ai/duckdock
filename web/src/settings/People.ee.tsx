import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { tokensCount } from '../platform/PulseNote';
import { useCallback, useEffect, useState, type CSSProperties, createContext, useContext } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { AvatarGroup } from '@astryxdesign/core/AvatarGroup';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, UNREACHABLE_EVENT } from '../platform/api';
import { OPEN_LINK_PATH } from '../../../server/src/platform/request.shared';
import { ask } from '../platform/confirm';
import { LicenseCard, teamsOn, useLicense } from './License';
import { useT, type Dict } from '../platform/i18n';
import { PEOPLE_EVENT } from '../platform/deciderNames';
import { MachineEntrance, type MachineOpen } from './MachineEntrance';

export interface Session { mode: 'local' | 'shared'; signed_in: boolean; waiting?: boolean; person: { id: string; name: string } | null; manage: boolean; open?: MachineOpen }
export interface Role { id: string; name: string; effects: string[]; manage: boolean }
type PresenceState = 'active' | 'idle' | 'offline';
interface Whereabouts { project_id: string; view: string; task: string | null }
interface Person { id: string; name: string; role: string; created: number; last_seen: number; disabled: number; pending: number; here: boolean; presence: PresenceState; where: Whereabouts | null }
interface LogEntry { id: number; ts: number; by: string; action: string; subject: string; detail: string }
interface Invite { id: string; role: string; note: string; created: number; expires: number }
interface People { mode: Session['mode']; roles: Role[]; people: Person[]; invites: Invite[]; log: LogEntry[] }
const EFFECTS = ['read', 'write', 'destructive'];
const JOIN_PATH = '/join/';
const linkCode = () => (window.location.pathname.startsWith(OPEN_LINK_PATH) ? decodeURIComponent(window.location.pathname.slice(OPEN_LINK_PATH.length)) : '');
const WAIT_POLL_MS = 4000;
const IDLE_AFTER_MS = 300_000;
const IDLE_CHECK_MS = 30_000;
const INPUT_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;

export function useOwnPresence(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return undefined;
    let last = Date.now();
    let told = '';
    const tell = () => {
      const state = document.hidden || Date.now() - last > IDLE_AFTER_MS ? 'idle' : 'active';
      if (state === told) return;
      told = state;
      api('/me/presence', 'POST', { state }).catch(() => { told = ''; });
    };
    const touched = () => { last = Date.now(); tell(); };
    tell();
    const timer = setInterval(tell, IDLE_CHECK_MS);
    for (const name of INPUT_EVENTS) window.addEventListener(name, touched, { passive: true });
    document.addEventListener('visibilitychange', tell);
    const again = () => { told = ''; tell(); };
    window.addEventListener('duckdock-online', again);
    return () => { clearInterval(timer); for (const name of INPUT_EVENTS) window.removeEventListener(name, touched); document.removeEventListener('visibilitychange', tell); window.removeEventListener('duckdock-online', again); };
  }, [enabled]);
}

export function useOwnWhereabouts(enabled: boolean, where: Whereabouts | null) {
  const projectId = where?.project_id ?? '';
  const view = where?.view ?? '';
  const task = where?.task ?? null;
  useEffect(() => {
    if (!enabled || !projectId) return;
    api('/me/presence', 'POST', { where: { project_id: projectId, view, task } }).catch(() => undefined);
  }, [enabled, projectId, view, task]);
}

export const roleName = (t: Dict, role: Role | undefined, id: string) => role?.name || t.people.roles[id] || id;

export function useSession(): [Session | null, () => Promise<void>, boolean] {
  const [session, setSession] = useState<Session | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const load = useCallback(() => api<Session>('/session').then((got) => { setSession(got); setUnreachable(false); }, () => undefined), []);
  useEffect(() => {
    const code = linkCode();
    if (code) { void api('/session/local', 'POST', { code }).catch(() => undefined).finally(() => window.location.replace('/')); return undefined; }
    void load();
    const reload = () => void load();
    const lost = () => setUnreachable(true);
    window.addEventListener('duckdock-signin', reload);
    window.addEventListener(UNREACHABLE_EVENT, lost);
    return () => { window.removeEventListener('duckdock-signin', reload); window.removeEventListener(UNREACHABLE_EVENT, lost); };
  }, [load]);
  return [session, load, unreachable];
}

function usePeople(enabled = true): [People | null, () => void] {
  const [people, setPeople] = useState<People | null>(null);
  const load = useCallback(() => { if (enabled) api<People>('/people').then(setPeople).catch(() => undefined); }, [enabled]);
  useEffect(() => { load(); window.addEventListener(PEOPLE_EVENT, load); return () => window.removeEventListener(PEOPLE_EVENT, load); }, [load]);
  return [people, load];
}
export function useWaitingPeople(manage: boolean): number {
  const [people] = usePeople(manage);
  return manage && people?.mode === 'shared' ? people.people.filter((p) => p.pending).length : 0;
}
export const emitPeople = () => window.dispatchEvent(new Event(PEOPLE_EVENT));

export function Entrance({ session, onIn }: { session: Session; onIn: () => void }) {
  const t = useT().people;
  const token = window.location.pathname.startsWith(JOIN_PATH) ? decodeURIComponent(window.location.pathname.slice(JOIN_PATH.length)) : '';
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const join = () => api('/join', 'POST', { token, name }).then(() => { window.history.replaceState(null, '', '/'); onIn(); }).catch((e: Error) => setError(e.message));
  useEffect(() => { if (!session.waiting) return undefined; const timer = setInterval(onIn, WAIT_POLL_MS); return () => clearInterval(timer); }, [session.waiting, onIn]);
  if (session.waiting) return <div className="center"><div className="entrance"><Text weight="bold" size="lg">DuckDock</Text><Text color="secondary">{t.waitingForOwner}</Text></div></div>;
  if (session.mode === 'local') return <MachineEntrance t={t.machine} open={session.open} onIn={onIn} />;
  return (
    <div className="center">
      <form className="entrance" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void join(); }}>
        <Text weight="bold" size="lg">DuckDock</Text>
        {token ? (
          <>
            <Text color="secondary">{t.joinHint}</Text>
            <TextInput label={t.yourName} value={name} onChange={setName} />
            {error && <span className="decision-error" role="alert">{error}</span>}
            <Button type="submit" variant="primary" label={t.join} isDisabled={!name.trim()} />
          </>
        ) : <Text color="secondary">{t.needInvite}</Text>}
      </form>
    </div>
  );
}

const usePeopleHere = (): Person[] => {
  const [people] = usePeople();
  return people?.mode === 'shared' ? people.people.filter((p) => p.here) : [];
};

export function Presence({ running, viewName }: { running: Record<string, number>; viewName: (view: string) => string }) {
  const here = usePeopleHere();
  const t = useT();
  if (!here.length) return null;
  const tip = (p: Person) => [p.name, t.people.presence[p.presence], p.where ? viewName(p.where.view) : '', running[p.id] ? t.people.agentsRunning(running[p.id] ?? 0) : ''].filter(Boolean).join(' · ');
  return <AvatarGroup size="sm">{here.map((p) => <span key={p.id} className={`presence-${p.presence}`}><Avatar name={p.name} tooltip={tip(p)} /></span>)}</AvatarGroup>;
}

export const MeContext = createContext<string | null>(null);

export function TaskWatchers({ taskId }: { taskId: string }) {
  const me = useContext(MeContext);
  const watching = usePeopleHere().filter((p) => p.id !== me && p.where?.task === taskId);
  const t = useT();
  if (!watching.length) return null;
  return <span className="task-watchers"><AvatarGroup size="xsm">{watching.map((p) => <Avatar key={p.id} name={p.name} tooltip={t.people.watching(p.name)} />)}</AvatarGroup></span>;
}

const ago = (t: Dict, at: number) => (at ? new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function InviteMaker({ roles, notify, onMade }: { roles: Role[]; notify: (m: string) => void; onMade: () => void }) {
  const t = useT();
  const [role, setRole] = useState(roles[1]?.id ?? roles[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const make = () => api<{ token: string }>('/people/invites', 'POST', { role, note })
    .then((made) => { setLink(`${window.location.origin}${JOIN_PATH}${made.token}`); setNote(''); onMade(); }).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.people.inviteTitle} hint={t.people.inviteHint}>
      <div className="set-free set-stack">
        <div className="invite-make">
          <Selector label={t.people.role} isLabelHidden value={role} onChange={(v) => setRole(v ?? '')} options={roles.map((r) => ({ value: r.id, label: roleName(t, r, r.id) }))} />
          <TextInput label={t.people.inviteNote} isLabelHidden placeholder={t.people.inviteNote} value={note} onChange={setNote} />
          <Button label={t.people.inviteMake} onClick={() => void make()} />
        </div>
        {link && (
          <div className="invite-link">
            <code className="path">{link}</code>
            <Button size="sm" label={t.common.copy} onClick={() => void navigator.clipboard.writeText(link).then(() => notify(t.people.linkCopied))} />
            <Text type="supporting" color="secondary">{t.people.linkOnce}</Text>
          </div>
        )}
      </div>
    </SettingGroup>
  );
}

function RolesEditor({ roles, people, notify, onSaved }: { roles: Role[]; people: Person[]; notify: (m: string) => void; onSaved: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState(roles);
  const [move, setMove] = useState<Record<string, string>>({});
  const [from, setFrom] = useState(roles);
  if (from !== roles) { setFrom(roles); setDraft(roles); setMove({}); }
  const holders = (id: string) => people.filter((p) => p.role === id).length;
  const deleted = roles.filter((r) => holders(r.id) > 0 && !draft.some((d) => d.id === r.id));
  const kept = draft.filter((r) => r.id);
  const patch = (i: number, change: Partial<Role>) => setDraft(draft.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(roles);
  const save = () => api('/people/roles', 'PUT', { roles: draft.map((r) => ({ ...r, id: r.id || r.name })), move }).then(onSaved).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.people.rolesTitle} hint={t.people.rolesHint}>
      <div className="set-free set-stack">
        <div className="rules" style={{ '--rule-channels': EFFECTS.length + 2 } as CSSProperties}>
          <span />
          {EFFECTS.map((e) => <small key={e}>{t.people.effects[e] ?? e}</small>)}
          <small>{t.people.manage}</small>
          <span />
          {draft.map((r, i) => [
            <span key={`n${i}`} className="role-name"><input value={roleName(t, r, r.id)} maxLength={40} aria-label={t.people.role} onChange={(e) => patch(i, { name: e.target.value })} /><small>{t.people.holders(holders(r.id))}</small></span>,
            ...EFFECTS.map((e) => (
              <CheckboxInput key={`${i}${e}`} label={`${roleName(t, r, r.id)}: ${t.people.effects[e] ?? e}`} isLabelHidden isDisabled={i === 0} value={r.effects.includes(e)} onChange={(on) => patch(i, { effects: on ? [...r.effects, e] : r.effects.filter((x) => x !== e) })} />
            )),
            <CheckboxInput key={`${i}m`} label={`${roleName(t, r, r.id)}: ${t.people.manage}`} isLabelHidden isDisabled={i === 0} value={r.manage} onChange={(on) => patch(i, { manage: on })} />,
            <button key={`${i}x`} type="button" className="row-x" disabled={i === 0} aria-label={t.common.delete} title={t.common.delete} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>×</button>,
          ])}
        </div>
        {deleted.map((r) => (
          <div key={r.id} className="role-move">
            <Text type="supporting">{t.people.moveFrom(roleName(t, r, r.id), holders(r.id))}</Text>
            <Selector label={t.people.moveTo} isLabelHidden placeholder={t.people.moveTo} value={move[r.id] ?? ''} onChange={(v) => v && setMove({ ...move, [r.id]: v })} options={kept.map((k) => ({ value: k.id, label: roleName(t, k, k.id) }))} />
          </div>
        ))}
        <div className="row">
          <button type="button" className="skill-add" onClick={() => setDraft([...draft, { id: '', name: '', effects: ['read'], manage: false }])}>+ {t.people.roleAdd}</button>
          <span className="spacer" />
          {dirty && <Button size="sm" variant="primary" label={t.common.save} isDisabled={draft.some((r) => !roleName(t, r, r.id).trim()) || deleted.some((r) => !move[r.id])} onClick={() => void save()} />}
        </div>
      </div>
    </SettingGroup>
  );
}

interface PersonSpend { person_id: string; tokens: number; runs: number }
interface PeopleSpend { today: PersonSpend[]; week: PersonSpend[] }
function SpendByPerson({ people }: { people: Person[] }) {
  const t = useT();
  const [spend, setSpend] = useState<PeopleSpend | null>(null);
  useEffect(() => { api<PeopleSpend>('/people/spend').then(setSpend).catch(() => setSpend(null)); }, []);
  if (!spend?.week.length) return null;
  const money = (rows: PersonSpend[], id: string) => tokensCount(t, rows.find((row) => row.person_id === id)?.tokens ?? 0);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? (id ? t.people.spendGone : t.people.spendUnsigned);
  return (
    <SettingGroup title={t.people.spendTitle} hint={t.people.spendHint}>
      <div className="set-free set-stack spend">
        <table>
          <thead><tr><th /><th>{t.spend.today}</th><th>{t.spend.week}</th></tr></thead>
          <tbody>{spend.week.map((row) => <tr key={row.person_id}><td>{nameOf(row.person_id)}</td><td>{money(spend.today, row.person_id)}</td><td>{money(spend.week, row.person_id)}</td></tr>)}</tbody>
        </table>
      </div>
    </SettingGroup>
  );
}

interface OwnKey { key: string; command: string; issued: boolean }
function Profile({ me, notify, onSession, onSaved }: { me: { id: string; name: string }; notify: (m: string) => void; onSession: () => void; onSaved: () => void }) {
  const t = useT();
  const [name, setName] = useState(me.name);
  const [known, setKnown] = useState(me.name);
  if (known !== me.name) { setKnown(me.name); setName(me.name); }
  const fail = (e: Error) => notify(e.message);
  const rename = () => api('/me', 'PATCH', { name }).then(() => { onSession(); onSaved(); notify(t.people.nameSaved); }).catch(fail);
  const [own, setOwn] = useState<OwnKey | null>(null);
  useEffect(() => { api<OwnKey>('/me/access-key').then(setOwn).catch(() => setOwn(null)); }, [me.id]);
  const issue = async () => { if (!own?.issued || await ask(t.people.ownKeyAgainConfirm, t.people.ownKeyAgain)) api<OwnKey>('/me/access-key', 'POST').then(setOwn).catch(fail); };
  const copy = () => void navigator.clipboard?.writeText(own?.command ?? '').then(() => notify(t.people.ownKeyCopied)).catch(() => undefined);
  const everywhere = async () => { if (await ask(t.people.signOutAllConfirm, t.people.signOutAll)) api('/me/sign-out-everywhere', 'POST').then(() => { onSession(); notify(t.people.signedOutAll); }).catch(fail); };
  return (
    <SettingGroup title={t.people.profileTitle}>
      <div className="set-free set-stack">
        <form className="profile-name" onSubmit={(e) => { e.preventDefault(); if (name.trim() && name.trim() !== me.name) void rename(); }}>
          <TextInput label={t.people.yourName} isLabelHidden value={name} onChange={setName} />
          <Button type="submit" label={t.common.save} isDisabled={!name.trim() || name.trim() === me.name} />
        </form>
        <div className="row">
          <Button size="sm" variant="ghost" label={t.people.signOut} onClick={() => api('/logout', 'POST').then(onSession).catch(fail)} />
          <Button size="sm" variant="ghost" label={t.people.signOutAll} onClick={() => void everywhere()} />
        </div>
        {own && (
          <div className="own-key">
            <Text weight="medium">{t.people.ownKeyTitle}</Text>
            <Text type="supporting" color="secondary">{own.key ? t.people.ownKeyOnce : own.issued ? t.people.ownKeyIssued : t.people.ownKeyNone}</Text>
            {own.key && <pre className="account-command">{own.command}</pre>}
            <div className="row wrap">
              {own.key && <Button size="sm" variant="primary" label={t.people.ownKeyCopy} onClick={copy} />}
              <Button size="sm" variant={own.key ? 'ghost' : 'secondary'} label={own.issued ? t.people.ownKeyAgain : t.people.ownKeyIssue} onClick={() => void issue()} />
            </div>
          </div>
        )}
      </div>
    </SettingGroup>
  );
}

function Members({ people, session, notify, reload }: { people: People; session: Session; notify: (m: string) => void; reload: () => void }) {
  const t = useT();
  const fail = (e: Error) => notify(e.message);
  const update = (id: string, change: Partial<Pick<Person, 'role'>> & { disabled?: boolean }) => api(`/people/${id}`, 'PATCH', change).then(reload).catch(fail);
  const remove = async (p: Person) => { if (await ask(t.people.removeConfirm(p.name), t.common.delete)) api(`/people/${p.id}`, 'DELETE').then(reload).catch(fail); };
  const roleOf = (id: string) => people.roles.find((r) => r.id === id);
  const members = people.people.filter((p) => !p.pending);
  return (
    <SettingGroup title={t.people.listTitle(members.length)}>
      <div className="set-free set-stack">
        {members.map((p) => (
          <div key={p.id} className={`person${p.disabled ? ' off' : ''}`}>
            <Avatar name={p.name} size="sm" />
            <span className="person-name"><b>{p.name}{p.id === session.person?.id ? ` · ${t.people.you}` : ''}</b><small>{p.presence !== 'offline' ? <><StatusDot variant={p.presence === 'active' ? 'success' : 'warning'} label={t.people.presence[p.presence] ?? p.presence} /> {t.people.presence[p.presence]}</> : t.people.seen(ago(t, p.last_seen))}</small></span>
            {session.manage
              ? <Selector label={t.people.role} isLabelHidden value={p.role} onChange={(v) => { if (v) void update(p.id, { role: v }); }} options={people.roles.map((r) => ({ value: r.id, label: roleName(t, r, r.id) }))} />
              : <Badge variant="gray" label={roleName(t, roleOf(p.role), p.role)} />}
            {session.manage && <Button size="sm" variant="ghost" label={p.disabled ? t.people.letIn : t.people.shutOut} onClick={() => void update(p.id, { disabled: !p.disabled })} />}
            {session.manage && <button type="button" className="row-x" aria-label={t.common.delete} title={t.common.delete} onClick={() => void remove(p)}>×</button>}
          </div>
        ))}
      </div>
    </SettingGroup>
  );
}

interface MachineBrowser { id: string; created: number; last_used: number; current: boolean }
interface MachineBrowserList { key_file: string; browsers: MachineBrowser[] }

function MachineBrowsers({ notify, onSession }: { notify: (m: string) => void; onSession: () => void }) {
  const t = useT();
  const words = t.people.browsers;
  const [list, setList] = useState<MachineBrowserList | null>(null);
  const fail = (e: Error) => notify(e.message);
  const reload = useCallback(() => { api<MachineBrowserList>('/people/browsers').then(setList).catch(() => setList(null)); }, []);
  useEffect(reload, [reload]);
  const signOut = (one: MachineBrowser) => api('/commands/people.forgetBrowser', 'POST', { id: one.id }).then(one.current ? onSession : reload).catch(fail);
  const signOutAll = async () => {
    if (await ask(words.signOutAllConfirm, words.signOutAll)) api('/commands/people.forgetBrowsers', 'POST', {}).then(() => { notify(words.signedOutAll); onSession(); }).catch(fail);
  };
  if (!list) return null;
  return (
    <SettingGroup title={words.title} hint={words.hint} mark="browsers">
      {[...list.browsers].sort((a, b) => Number(b.current) - Number(a.current)).map((one) => (
        <div key={one.id} className="pref-row">
          <div className="pref-row-text">
            <Text weight="medium" maxLines={1}>{one.current ? words.current : words.since(ago(t, one.created))}</Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>{one.current ? words.both(ago(t, one.created), ago(t, one.last_used)) : words.used(ago(t, one.last_used))}</Text>
          </div>
          <div className="pref-row-control token-actions"><Button size="sm" variant="ghost" label={words.signOut} onClick={() => void signOut(one)} /></div>
        </div>
      ))}
      {!list.browsers.length && <div className="pref-row"><Text type="supporting" color="secondary">{words.none}</Text></div>}
      {list.browsers.length > 0 && (
        <div className="pref-row">
          <div className="pref-row-text"><Text weight="medium">{words.allLabel}</Text><Text type="supporting" color="secondary">{words.allHint}</Text></div>
          <div className="pref-row-control token-actions"><Button size="sm" variant="secondary" label={words.signOutAll} onClick={() => void signOutAll()} /></div>
        </div>
      )}
      <div className="pref-row wide machine-key-file">
        <div className="pref-row-text"><Text weight="medium">{words.keyLabel}</Text><Text type="supporting" color="secondary">{words.keyWhy}</Text></div>
        <Code>{list.key_file}</Code>
      </div>
    </SettingGroup>
  );
}

function Access({ shared, manage, teams, notify, onChanged }: { shared: boolean; manage: boolean; teams: boolean; notify: (m: string) => void; onChanged: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const setMode = async (mode: People['mode']) => {
    if (mode === 'local' && !await ask(t.people.closeConfirm, t.people.close)) return;
    api('/people/mode', 'POST', { mode, name }).then(onChanged).catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup title={t.people.accessTitle}>
      <SettingRow label={shared ? t.people.shared : t.people.local} hint={shared ? t.people.sharedHint : teams ? t.people.localHint : t.people.localFreeHint}>
        {manage && shared && <Button size="sm" label={t.people.close} onClick={() => void setMode('local')} />}
        {manage && teams && !shared && <span className="invite-make"><TextInput label={t.people.yourName} isLabelHidden placeholder={t.people.yourName} value={name} onChange={setName} /><Button label={t.people.open} isDisabled={!name.trim()} onClick={() => void setMode('shared')} /></span>}
      </SettingRow>
      {shared && !teams && <div className="set-free"><small className="note-warning">{t.people.sharedUnlicensed}</small></div>}
    </SettingGroup>
  );
}

function Managing({ people, teams, notify, onSaved }: { people: People; teams: boolean; notify: (m: string) => void; onSaved: () => void }) {
  const shared = people.mode === 'shared';
  return (
    <>
      {shared && <SpendByPerson people={people.people} />}
      {(shared || teams) && <RolesEditor roles={people.roles} people={people.people} notify={notify} onSaved={onSaved} />}
    </>
  );
}

export function PeoplePanel({ session, notify, onSession }: { session: Session; notify: (m: string) => void; onSession: () => void }) {
  const t = useT();
  const [people, reload] = usePeople();
  const [license, reloadLicense] = useLicense();
  if (!people) return <div className="panel-body"><Text color="secondary">{t.common.loading}</Text></div>;
  const shared = people.mode === 'shared';
  const fail = (e: Error) => notify(e.message);
  const roleOf = (id: string) => people.roles.find((r) => r.id === id);
  const waiting = people.people.filter((p) => p.pending);
  const deny = async (p: Person) => { if (await ask(t.people.denyConfirm(p.name), t.people.deny)) api(`/people/${p.id}`, 'DELETE').then(reload).catch(fail); };
  return (
    <div className="panel-body">
      <Text type="supporting" color="secondary">{t.people.subtitle}</Text>
      <Access shared={shared} manage={session.manage} teams={teamsOn(license)} notify={notify} onChanged={() => { onSession(); reload(); }} />
      {!shared && session.manage && <MachineBrowsers notify={notify} onSession={onSession} />}
      {license && <LicenseCard license={license} seats={people.people.filter((p) => !p.pending && !p.disabled).length} manage={session.manage} notify={notify} onChanged={() => { reloadLicense(); reload(); }} />}
      {shared && session.person && <Profile me={session.person} notify={notify} onSession={onSession} onSaved={reload} />}
      {shared && session.manage && waiting.length > 0 && (
        <SettingGroup title={t.people.waitingTitle(waiting.length)} hint={t.people.waitingHint}>
          <div className="set-free set-stack waiting-people">
            {waiting.map((p) => (
              <div key={p.id} className="person">
                <Avatar name={p.name} size="sm" />
                <span className="person-name"><b>{p.name}</b><small>{t.people.cameAs(roleName(t, roleOf(p.role), p.role))} · {ago(t, p.created)}</small></span>
                <Button size="sm" variant="primary" label={t.people.approve} onClick={() => api(`/people/${p.id}/approve`, 'POST').then(reload).catch(fail)} />
                <Button size="sm" variant="ghost" label={t.people.deny} onClick={() => void deny(p)} />
              </div>
            ))}
          </div>
        </SettingGroup>
      )}
      {shared && <Members people={people} session={session} notify={notify} reload={reload} />}
      {shared && session.manage && <InviteMaker roles={people.roles} notify={notify} onMade={reload} />}
      {shared && session.manage && people.invites.length > 0 && (
        <SettingGroup title={t.people.invitesTitle}>
          <div className="set-free set-stack">
            {people.invites.map((i) => (
              <div key={i.id} className="person">
                <span className="person-name"><b>{roleName(t, roleOf(i.role), i.role)}{i.note ? ` · ${i.note}` : ''}</b><small>{t.people.expires(ago(t, i.expires))}</small></span>
                <Button size="sm" variant="ghost" label={t.people.revoke} onClick={() => api(`/people/invites/${i.id}`, 'DELETE').then(reload).catch(fail)} />
              </div>
            ))}
          </div>
        </SettingGroup>
      )}
      {session.manage && <Managing people={people} teams={teamsOn(license)} notify={notify} onSaved={reload} />}
      {shared && session.manage && people.log.length > 0 && (
        <SettingGroup title={t.people.logTitle}>
          <div className="set-free set-stack">
            <ul className="people-log">
              {people.log.map((e) => <li key={e.id}><time>{ago(t, e.ts)}</time><span>{(t.people.log[e.action] ?? ((x: LogEntry) => x.action))(e)}</span><small>{e.by || t.people.logOperator}</small></li>)}
            </ul>
          </div>
        </SettingGroup>
      )}
    </div>
  );
}
