import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { SelectableCardGroup } from '@astryxdesign/core/SelectableCardGroup';
import { Text } from '@astryxdesign/core/Text';
import type { SetupChecked } from '../../../server/src/admin/setup.shared';
import { api, command, type Project, type State } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import type { View } from '../platform/route';
import type { Hosts } from '../settings/HostOffer';
import { STEP_BEATS, type Beat, type Needed } from './firstRunBeats';
import { StepHead, StepNav, type StepMoves } from './FirstRunFrame';
import { MODEL_SETUPS, modelSetupOf, patchOf, type ModelSetup } from './modelSetup';

export interface Leave { view: View; task?: string; chat?: boolean }
type Notify = (m: string) => void;
const REQUIRED: Needed[] = ['model', 'project'];
type Mark = 'done' | 'todo' | 'optional';
type Tested = { at: 'running' } | { at: 'done'; result: SetupChecked };
interface Check { id: string; icon: IconName; name: string; value: string; mark: Mark; test: (() => Promise<SetupChecked>) | null; fix: { label: string; to: Beat } | null }
interface Props { state: State; project: Project | undefined; done: Record<Needed, boolean>; onBeat: (beat: Beat) => void; onLeave: (leave: Leave) => void; notify: Notify; nav: StepMoves }

function useHosts(project: Project | undefined): Hosts | null {
  const path = project?.repo_path ?? '';
  const [hosts, setHosts] = useState<{ path: string; hosts: Hosts } | null>(null);
  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api<Hosts>(`/sources/hosts?path=${encodeURIComponent(path)}`).then((got) => { if (current) setHosts({ path, hosts: got }); }).catch(() => undefined);
    return () => { current = false; };
  }, [path]);
  return hosts?.path === path ? hosts.hosts : null;
}

function CheckRow({ check, n, onBeat }: { check: Check; n: number; onBeat: (beat: Beat) => void }) {
  const words = useT().firstRun.onboard.finish;
  const [tested, setTested] = useState<Tested | null>(null);
  const run = () => {
    if (!check.test) return;
    setTested({ at: 'running' });
    check.test().then((result) => setTested({ at: 'done', result })).catch((e: Error) => setTested({ at: 'done', result: { ok: false, detail: e.message } }));
  };
  const result = tested?.at === 'done' ? tested.result : null;
  return (
    <li className={`setup-step ${check.mark}`} style={{ animationDelay: `calc(${n} * var(--setup-stagger))` }}>
      <span className={`setup-mark ${check.mark}`} aria-hidden="true">{check.mark === 'done' ? <NavIcon name="check" /> : <NavIcon name={check.icon} />}</span>
      <span className="setup-text">
        <span className="setup-name">{check.name}</span>
        <span className="setup-value">{check.value}</span>
        {result && <span className={`setup-result${result.ok ? '' : ' bad'}`}><span className="setup-dot" aria-hidden="true" />{result.detail || (result.ok ? words.works : words.fails)}</span>}
      </span>
      <span className="setup-actions">
        {check.fix && <Button size="sm" variant="secondary" label={check.fix.label} onClick={() => { if (check.fix) onBeat(check.fix.to); }} />}
        {check.test && <Button size="sm" variant="ghost" label={words.test} isLoading={tested?.at === 'running'} isDisabled={tested?.at === 'running'} onClick={run} />}
      </span>
    </li>
  );
}

type Words = ReturnType<typeof useT>['firstRun']['onboard']['finish'];

function hostCheck(words: Words, hosts: Hosts | null): Check {
  const linked = hosts?.remotes.find((one) => one.connection);
  const remote = hosts?.remotes[0];
  const connection = linked?.connection;
  const value = linked && connection ? words.hostLinked(linked.host, connection.account || connection.name) : remote ? words.hostOpen(remote.host) : words.noRemote;
  return { id: 'host', icon: 'globe', name: words.host, value, mark: connection ? 'done' : 'optional', test: connection ? () => command<SetupChecked>('service.check', { id: connection.id }) : null, fix: null };
}

function modelCheck(words: Words, state: State, done: boolean): Check {
  const working = state.connections.filter((c) => c.ok);
  return { id: 'model', icon: 'model', name: words.model, value: working.length ? working.map((c) => c.name).join(', ') : words.noModel, mark: done ? 'done' : 'todo', test: state.connections.length ? () => api<SetupChecked>('/setup/check', 'POST', { step: 'agent' }) : null, fix: done ? null : { label: words.connect, to: 'model' } };
}

function useChecks({ state, project, done, hosts }: { state: State; project: Project | undefined; done: Record<Needed, boolean>; hosts: Hosts | null }): Check[] {
  const words = useT().firstRun.onboard.finish;
  return [
    modelCheck(words, state, done.model),
    { id: 'project', icon: 'folder', name: words.project, value: project ? project.repo_path || project.name : words.noProject, mark: done.project ? 'done' : 'todo', test: null, fix: done.project ? null : { label: words.add, to: 'project' } },
    { id: 'knowledge', icon: 'memory', name: words.knowledge, value: done.knowledge ? words.knowledgeOn : words.knowledgeOff, mark: done.knowledge ? 'done' : 'optional', test: null, fix: done.knowledge || !project ? null : { label: words.setUp, to: 'knowledge' } },
    hostCheck(words, hosts),
  ];
}

function SetupChoice({ effort, notify }: { effort: string; notify: Notify }) {
  const words = useT().firstRun.onboard.finish;
  const [chosen, setChosen] = useState<ModelSetup | null>(null);
  const value = chosen ?? modelSetupOf(effort);
  const choose = (next: string) => {
    const setup = MODEL_SETUPS.find((one) => one === next);
    if (!setup) return;
    setChosen(setup);
    api('/settings', 'PATCH', patchOf(setup)).catch((e: Error) => { setChosen(null); notify(e.message); });
  };
  return (
    <SelectableCardGroup label={words.setupLabel} description={words.setupHint} value={value} onChange={choose} controlClassName="intro-setups">
      {MODEL_SETUPS.map((one) => (
        <SelectableCard key={one} value={one} label={words.setups[one].name} padding={3}>
          <span className="intro-place-text">
            <span className="intro-place-name">{words.setups[one].name}</span>
            <span className="intro-place-line">{words.setups[one].line}</span>
          </span>
        </SelectableCard>
      ))}
    </SelectableCardGroup>
  );
}

export function FinishStep({ state, project, done, onBeat, onLeave, notify, nav }: Props) {
  const t = useT();
  const words = t.firstRun.onboard.finish;
  const hosts = useHosts(project);
  const checks = useChecks({ state, project, done, hosts });
  const ready = REQUIRED.every((one) => done[one]);
  const n = STEP_BEATS.indexOf('start') + 1;
  return (
    <>
      <StepHead n={n} title={ready ? words.readyTitle : words.almostTitle} line={ready ? words.readyLine : words.almostLine} />
      <ul className="setup-steps intro-checks" aria-label={words.checksAria}>
        {checks.map((check, i) => <CheckRow key={check.id} check={check} n={i} onBeat={onBeat} />)}
      </ul>
      {done.model && <SetupChoice effort={state.chat_effort} notify={notify} />}
      <Text type="supporting" color="secondary">{words.leadLater}</Text>
      <StepNav nav={{ onBack: nav.onBack, onLater: null, next: project ? { label: words.open, onClick: () => onLeave({ view: 'board', chat: true }) } : { label: t.firstRun.lookAround, onClick: () => onLeave({ view: 'mine' }) } }} />
    </>
  );
}
