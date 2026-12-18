import { useState, type AnimationEvent, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { api, type Project, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { newRequestId } from '../platform/requestId';
import type { View } from '../platform/route';
import { chooseTheme, THEMES, useThemeChoice } from '../platform/theme';
import { putIntroAway } from '../platform/SetupChecklist';
import { Duck } from '../platform/Duck';
import { Decoded } from './Decoded';
import { ModelScreen } from './FirstRunModel';
import { ProjectScreen } from './FirstRunProject';
import { AskScreen } from './FirstRunAsk';
import { EXAMPLES, ExampleArt, ExampleTile, type Example } from './FirstRunExamples';
import { reachedOf, screenOf, SCREENS, type Screen } from './firstRunScreens';

export interface Leave { view: View; task?: string; chat?: boolean; project?: string }
type Step = Exclude<Screen, 'welcome'>;
const LEAVE_ANIMATION = 'intro-leave';
const HERO_MARK = 60;
const ASIDE_DUCK = 56;
const ASIDE_ART: Record<Step, Example> = { model: 'lead', project: 'tasks', ask: 'flows' };
const quiet = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface FirstRunProps { state: State; project: Project | undefined; onCreated: (id: string) => void; onLeave: (leave: Leave) => void; notify: (m: string) => void }

function Yours() {
  const t = useT();
  const theme = useThemeChoice();
  return (
    <div className="intro-yours">
      <SegmentedControl label={t.settings.theme} size="sm" value={theme} onChange={(v) => { const picked = THEMES.find((one) => one === v); if (picked) chooseTheme(picked); }}>
        {THEMES.map((one) => <SegmentedControlItem key={one} value={one} label={t.settings.themes[one]} />)}
      </SegmentedControl>
    </div>
  );
}

function Progress({ screen, reached, onPick }: { screen: Screen; reached: Screen[]; onPick: (screen: Screen) => void }) {
  const t = useT();
  const at = SCREENS.indexOf(screen);
  return (
    <ol className="intro-progress" aria-label={t.firstRun.progressAria}>
      {SCREENS.map((one, n) => {
        const mark = n < at ? 'done' : n === at ? 'current' : 'ahead';
        return (
          <li key={one} className={mark}>
            <button type="button" aria-current={mark === 'current' ? 'step' : undefined} disabled={!reached.includes(one)} onClick={() => onPick(one)}>
              <span className="intro-progress-mark" aria-hidden="true">{mark === 'done' ? <NavIcon name="check" /> : n + 1}</span>
              <span className="intro-progress-name">{t.firstRun.steps[one]}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Welcome({ onBegin }: { onBegin: () => void }) {
  const words = useT().firstRun.welcome;
  return (
    <section className="intro-welcome">
      <header className="intro-hero">
        <Duck size={HERO_MARK} className="intro-mark" />
        <Decoded text={words.typed} />
        <h1 className="intro-title">{words.title}</h1>
        <p className="intro-line">{words.line}</p>
      </header>
      <div className="intro-begin">
        <Button variant="primary" size="lg" label={words.begin} onClick={onBegin} />
        <span className="intro-note">{words.note}</span>
      </div>
      <ul className="intro-examples" aria-label={words.examplesAria}>
        {EXAMPLES.map((kind, n) => <ExampleTile key={kind} kind={kind} n={n} />)}
      </ul>
      <Yours />
    </section>
  );
}

function Sheet({ step, typed, title, line, children, nav }: { step: Step; typed: string; title: string; line: string; children: ReactNode; nav: ReactNode }) {
  const words = useT().firstRun.aside[step];
  return (
    <section key={step} className="intro-sheet">
      <div className="intro-sheet-main">
        <header className="intro-head">
          <Decoded key={typed} text={typed} />
          <h1 className="intro-title small">{title}</h1>
          <p className="intro-line">{line}</p>
        </header>
        {children}
        <footer className="intro-nav">{nav}</footer>
      </div>
      <aside className="intro-sheet-aside">
        <Duck size={ASIDE_DUCK} className="intro-aside-duck" />
        <div className="intro-aside-art"><ExampleArt kind={ASIDE_ART[step]} /></div>
        <span className="intro-overline">{words.overline}</span>
        <p className="intro-aside-line">{words.line}</p>
      </aside>
    </section>
  );
}

export function FirstRun({ state, project, onCreated, onLeave, notify }: FirstRunProps) {
  const t = useT();
  const words = t.firstRun;
  const working = state.connections.filter((c) => c.ok);
  const [chosen, setChosen] = useState<Screen | null>(null);
  const [leaving, setLeaving] = useState<Leave | null>(null);
  const screen = screenOf(chosen, working.length > 0);
  const finish = (how: Leave) => { putIntroAway(true).catch((e: Error) => notify(e.message)); onLeave(how); };
  const leave = (how: Leave) => { if (quiet()) finish(how); else setLeaving(how); };
  const ended = (e: AnimationEvent<HTMLElement>) => { if (leaving && e.animationName === LEAVE_ANIMATION && e.target === e.currentTarget) finish(leaving); };
  const toChat = (id: string) => leave({ view: 'board', chat: true, project: id });
  const ask = (id: string) => (text: string) => api(`/projects/${id}/chat`, 'POST', { text, request_id: newRequestId() }).then(() => toChat(id), (e: Error) => { notify(e.message); throw e; });
  const first = working[0];
  const back = (to: Screen) => <Button variant="ghost" label={words.back} onClick={() => setChosen(to)} />;
  const body: Record<Step, () => ReactNode> = {
    model: () => (
      <Sheet step="model" typed={words.model.typed} title={words.model.title} line={words.model.line} nav={<>{back('welcome')}{!working.length && <Button variant="ghost" label={words.model.later} onClick={() => setChosen('project')} />}</>}>
        <ModelScreen connections={state.connections} onNext={() => setChosen('project')} notify={notify} />
      </Sheet>
    ),
    project: () => (
      <Sheet step="project" typed={first ? words.project.typedConnected(first.name) : words.project.typed} title={words.project.title} line={words.project.line} nav={<>{back('model')}{!project && <Button variant="ghost" label={words.project.later} onClick={() => leave({ view: 'mine' })} />}</>}>
        <ProjectScreen project={project} projects={state.projects} connections={state.service_connections} onCreated={onCreated} onDone={() => setChosen('ask')} notify={notify} />
      </Sheet>
    ),
    ask: () => (project ? (
      <Sheet step="ask" typed={words.firstAsk.typed(project.name)} title={words.firstAsk.title} line={words.firstAsk.line} nav={back('project')}>
        <AskScreen projectId={project.id} onAsk={ask(project.id)} onOwn={() => toChat(project.id)} />
      </Sheet>
    ) : body.project()),
  };
  return (
    <main className={`intro${leaving ? ' leaving' : ''}`} aria-label={words.aria} onAnimationEnd={ended}>
      <div className="intro-top">
        <Progress screen={screen} reached={reachedOf(screen, working.length > 0, !!project)} onPick={setChosen} />
        <Button variant="ghost" size="sm" label={words.skip} onClick={() => leave({ view: 'mine' })} />
      </div>
      {screen === 'welcome' ? <Welcome onBegin={() => setChosen(working.length ? 'project' : 'model')} /> : body[screen]()}
    </main>
  );
}
