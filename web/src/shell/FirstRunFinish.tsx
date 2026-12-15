import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { MiniRoute } from '../flows/MiniRoute';
import { Blob, lookOf } from '../agents/Blob';
import { newRequestId } from '../platform/requestId';
import { api, type Project, type State, type Task } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import type { View } from '../platform/route';
import { Decoded } from './Decoded';
import { Duck } from '../platform/Duck';
import { HERO_MARK } from './FirstRun';
import { SetupChecklist, useSetup } from '../platform/SetupChecklist';
import { ModelChips } from './ModelChips';

const AGENT_BLOB = 36;

export interface Leave { view: View; task?: string; chat?: boolean }
export const NEEDED = ['model', 'project', 'knowledge'] as const;
export type Needed = (typeof NEEDED)[number];
interface Props { state: State; project: Project | undefined; done: Record<Needed, boolean>; onModel: () => void; onLeave: (leave: Leave) => void; notify: (m: string) => void }

function StartCard({ icon, name, line, n, children }: { icon: IconName; name: string; line: string; n: number; children: ReactNode }) {
  return (
    <li className="intro-start" style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }}>
      <span className="intro-source-glyph"><NavIcon name={icon} /></span>
      <span className="intro-start-name">{name}</span>
      <span className="intro-start-line">{line}</span>
      <span className="intro-start-act">{children}</span>
    </li>
  );
}

function Extras() {
  const t = useT();
  const { status, load } = useSetup('');
  const optional = status?.steps.filter((s) => !s.required) ?? [];
  if (!optional.length) return null;
  return (
    <details className="intro-extras">
      <summary><span className="intro-overline">{t.firstRun.extras}</span><span className="intro-note">{t.firstRun.extrasLine}</span><NavIcon name="down" /></summary>
      <SetupChecklist steps={optional} onChecked={load} />
    </details>
  );
}

function useHeadline(done: Record<Needed, boolean>) {
  const t = useT();
  const words = t.firstRun.finish;
  const left = NEEDED.filter((one) => !done[one]);
  if (!left.length) return words.ready;
  const label = done.model || done.project ? words.almost : words.notYet;
  return { label, title: words.left(left.map((one) => words.steps[one])), line: left.map((one) => words.lines[one]).join(' ') };
}

export function FinishStep({ state, project, done, onModel, onLeave, notify }: Props) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const flow = state.pipelines.find((p) => p.id === project?.pipeline_id);
  const working = state.connections.filter((c) => c.ok);
  const modelDone = done.model;
  const finish = useHeadline(done);
  const ask = (text: string) => {
    if (!project) return;
    api(`/projects/${project.id}/chat`, 'POST', { text, request_id: newRequestId() }).catch((e: Error) => notify(e.message));
    onLeave({ view: 'mine', chat: true });
  };
  const create = () => {
    if (!project || !title.trim()) return;
    setBusy(true);
    api<Task>('/tasks', 'POST', { project_id: project.id, title: title.trim() })
      .then((task) => onLeave({ view: 'board', task: task.id }))
      .catch((e: Error) => { notify(e.message); setBusy(false); });
  };
  return (
    <>
      <header className="intro-hero">
        <Duck size={HERO_MARK} className="intro-mark" />
        <Decoded text={finish.label} />
        <h1 className="intro-title">{finish.title}</h1>
        <p className="intro-line">{finish.line}</p>
        <div className="intro-chips">
          {working.length ? <ModelChips connections={working} /> : <button type="button" className="intro-chip warn" onClick={onModel}><NavIcon name="model" />{t.firstRun.noModel} · {t.firstRun.connectNow}</button>}
          {project && <span className="intro-chip ok"><NavIcon name="folder" />{project.name}</span>}
        </div>
      </header>
      {flow ? (
        <div className="intro-flow">
          <span className="intro-note">{t.firstRun.flowsCame}</span>
          <MiniRoute flow={flow} agents={state.agents} />
        </div>
      ) : state.agents.length > 0 && (
        <div className="intro-flow">
          <span className="intro-note">{t.firstRun.agentsCame}</span>
          <ul className="intro-agents">
            {state.agents.map((a, n) => (
              <li key={a.id} className="intro-agent" style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }}>
                <Blob look={lookOf(a)} size={AGENT_BLOB} />
                <span className="intro-agent-text"><span className="intro-agent-name">{a.name}</span><span className="intro-agent-about">{a.about}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {project && (
        <>
          <span className="intro-overline">{t.firstRun.startTitle}</span>
          <ul className="intro-starts">
            <StartCard n={0} icon="chat" name={t.firstRun.ask.name} line={t.firstRun.ask.line}>
              <Button variant="primary" label={t.firstRun.ask.go} isDisabled={!modelDone} onClick={() => ask(t.firstRun.ask.prompt)} />
            </StartCard>
            <StartCard n={1} icon="pipelines" name={t.firstRun.process.name} line={t.firstRun.process.line}>
              <Button label={t.firstRun.process.go} isDisabled={!modelDone} onClick={() => ask(t.firstRun.process.prompt)} />
            </StartCard>
            <StartCard n={2} icon="board" name={t.firstRun.task.name} line={t.firstRun.task.line}>
              <form className="intro-task" onSubmit={(e) => { e.preventDefault(); create(); }}>
                <TextInput label={t.firstRun.task.name} isLabelHidden placeholder={t.firstRun.task.placeholder} value={title} onChange={setTitle} />
                <Button type="submit" label={t.firstRun.task.create} isLoading={busy} isDisabled={!title.trim() || busy} />
              </form>
            </StartCard>
          </ul>
        </>
      )}
      <Extras />
      <footer className="intro-foot quiet"><Button variant="ghost" label={t.firstRun.lookAround} onClick={() => onLeave({ view: 'mine' })} /></footer>
    </>
  );
}
