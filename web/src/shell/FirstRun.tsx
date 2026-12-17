import { useState, type AnimationEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Project, State } from '../platform/api';
import { useT } from '../platform/i18n';
import type { View } from '../platform/route';
import { chooseTheme, THEMES, useThemeChoice } from '../platform/theme';
import { putIntroAway } from '../platform/SetupChecklist';
import { Duck } from '../platform/Duck';
import { Decoded } from './Decoded';
import { ModelScreen } from './FirstRunModel';
import { ProjectScreen } from './FirstRunProject';
import { screenOf, SCREENS, type Screen } from './firstRunScreens';

export interface Leave { view: View; task?: string; chat?: boolean; project?: string }
const LEAVE_ANIMATION = 'intro-leave';
const HERO_MARK = 56;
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

function Dots({ screen }: { screen: Screen }) {
  const t = useT();
  const at = SCREENS.indexOf(screen);
  return (
    <span className="intro-dots" role="img" aria-label={t.firstRun.stepOf(at + 1, SCREENS.length)}>
      {SCREENS.map((one, n) => <span key={one} className={n <= at ? 'on' : ''} />)}
      <span className="intro-dots-text">{t.firstRun.stepOf(at + 1, SCREENS.length)}</span>
    </span>
  );
}

function Hero({ typed, title, line }: { typed: string; title: string; line: string }) {
  return (
    <header className="intro-hero">
      <Duck size={HERO_MARK} className="intro-mark" />
      <Decoded key={typed} text={typed} />
      <h1 className="intro-title">{title}</h1>
      <p className="intro-line">{line}</p>
    </header>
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
  const first = working[0];
  return (
    <main className={`intro${leaving ? ' leaving' : ''}`} aria-label={words.aria} onAnimationEnd={ended}>
      <div className="intro-top"><Dots screen={screen} /><Button variant="ghost" size="sm" label={words.skip} onClick={() => leave({ view: 'mine' })} /></div>
      <section key={screen} className="intro-column">
        {screen === 'model' ? (
          <>
            <Hero typed={words.model.typed} title={words.model.title} line={words.model.line} />
            <ModelScreen connections={state.connections} onNext={() => setChosen('project')} notify={notify} />
            {!working.length && <footer className="intro-nav"><span /><Button variant="ghost" label={words.model.later} onClick={() => setChosen('project')} /></footer>}
          </>
        ) : (
          <>
            <Hero typed={first ? words.project.typedConnected(first.name) : words.project.typed} title={words.project.title} line={words.project.line} />
            <ProjectScreen project={project} projects={state.projects} connections={state.service_connections} onCreated={onCreated} onDone={(id) => leave({ view: 'board', chat: true, project: id })} notify={notify} />
            <footer className="intro-nav">
              <Button variant="ghost" label={words.back} onClick={() => setChosen('model')} />
              {!project && <Button variant="ghost" label={words.project.later} onClick={() => leave({ view: 'mine' })} />}
            </footer>
          </>
        )}
      </section>
      {screen === 'model' && <Yours />}
    </main>
  );
}
