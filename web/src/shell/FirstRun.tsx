import { useEffect, useState, type AnimationEvent, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { api, type Project, type State } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { LANGUAGES, useT } from '../platform/i18n';
import type { View } from '../platform/route';
import { chooseTheme, THEMES, useThemeChoice } from '../platform/theme';
import { putIntroAway } from '../platform/SetupChecklist';
import { FinishStep, type Leave } from './FirstRunFinish';
import { ModelStep } from './FirstRunModel';
import { ProjectStep } from './FirstRunProject';
import { KnowledgeStep } from './FirstRunKnowledge';
import { Duck } from '../platform/Duck';

const BEATS = ['welcome', 'model', 'project', 'knowledge', 'start'] as const;
type Beat = (typeof BEATS)[number];
const PLACES = ['lead', 'tasks', 'flows', 'knowledge'] as const;
type Place = (typeof PLACES)[number];
const PLACE_VIEW: Record<Place, View> = { lead: 'agents', tasks: 'board', flows: 'pipelines', knowledge: 'memory' };
const PLACE_ICON: Record<Place, IconName> = { lead: 'chat', tasks: 'board', flows: 'pipelines', knowledge: 'memory' };
const LEAVE_ANIMATION = 'intro-leave';
export const HERO_MARK = 64;
const BEAT_KEY = 'duckdock.intro-beat';
const keptBeat = (): Beat | undefined => BEATS.find((one) => one === localStorage.getItem(BEAT_KEY));
const quiet = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface FirstRunProps { state: State; project: Project | undefined; onLight: (view: View | null) => void; onCreated: (id: string) => void; onLeave: (leave: Leave) => void; notify: (m: string) => void }

function Beats({ beat, done, onBeat }: { beat: Beat; done: Record<Beat, boolean>; onBeat: (beat: Beat) => void }) {
  const t = useT();
  return (
    <ol className="intro-beats" aria-label={t.firstRun.beatsAria}>
      {BEATS.map((one, n) => (
        <li key={one}>
          <button type="button" className={`intro-beat${one === beat ? ' on' : ''}${done[one] ? ' done' : ''}`} aria-current={one === beat ? 'step' : undefined} aria-label={t.firstRun.beats[one]} onClick={() => onBeat(one)}>
            <span className="intro-beat-mark" aria-hidden="true">{done[one] && one !== beat ? <NavIcon name="check" /> : n + 1}</span>
            <span className="intro-beat-name">{t.firstRun.beats[one]}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Yours() {
  const t = useT();
  const theme = useThemeChoice();
  const language = t.lang;
  return (
    <div className="intro-yours">
      <span className="intro-overline">{t.firstRun.yours}</span>
      <SegmentedControl label={t.settings.theme} size="sm" value={theme} onChange={(v) => { const picked = THEMES.find((one) => one === v); if (picked) chooseTheme(picked); }}>
        {THEMES.map((one) => <SegmentedControlItem key={one} value={one} label={t.settings.themes[one]} />)}
      </SegmentedControl>
      <SegmentedControl label={t.app.language} size="sm" value={language} onChange={(v) => { if (v !== language) void api('/settings', 'PATCH', { language: v }); }}>
        {LANGUAGES.map((one) => <SegmentedControlItem key={one.value} value={one.value} label={one.label} />)}
      </SegmentedControl>
    </div>
  );
}

function Welcome({ onBegin, onLight }: { onBegin: () => void; onLight: (view: View | null) => void }) {
  const t = useT();
  const [lit, setLit] = useState<Place | null>(null);
  const light = (place: Place | null) => { setLit(place); onLight(place ? PLACE_VIEW[place] : null); };
  return (
    <>
      <header className="intro-hero">
        <Duck size={HERO_MARK} className="intro-mark" />
        <span className="intro-eyebrow">{t.firstRun.eyebrow}</span>
        <h1 className="intro-title">{t.firstRun.welcomeTitle}</h1>
        <p className="intro-line">{t.firstRun.welcomeLine}</p>
      </header>
      <ul className={`intro-card intro-places${lit ? ' lit' : ''}`} aria-label={t.firstRun.howAria} onPointerLeave={() => light(null)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) light(null); }}>
        {PLACES.map((place, n) => (
          <li key={place} className={`intro-place${lit === place ? ' on' : ''}`} style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }} tabIndex={0} onPointerEnter={() => light(place)} onFocus={() => light(place)}>
            <span className="intro-place-glyph"><NavIcon name={PLACE_ICON[place]} /></span>
            <span className="intro-place-text">
              <span className="intro-place-name">{t.firstRun.places[place].name}</span>
              <span className="intro-place-line">{t.firstRun.places[place].line}</span>
            </span>
          </li>
        ))}
      </ul>
      <footer className="intro-foot">
        <span className="intro-note">{t.firstRun.beginNote}</span>
        <Button variant="primary" size="lg" label={t.firstRun.begin} onClick={onBegin} />
      </footer>
      <Yours />
    </>
  );
}

function StepHead({ title, line }: { title: string; line: string }) {
  return (
    <header className="intro-head">
      <h1 className="intro-title small">{title}</h1>
      <p className="intro-line">{line}</p>
    </header>
  );
}

function Later({ label, onClick }: { label: string; onClick: () => void }) {
  return <footer className="intro-foot quiet"><Button variant="ghost" label={label} onClick={onClick} /></footer>;
}

export function FirstRun({ state, project, onLight, onCreated, onLeave, notify }: FirstRunProps) {
  const t = useT();
  const emptyOnly = state.setup_later && !project;
  const [beat, setBeat] = useState<Beat>(() => keptBeat() ?? (emptyOnly ? 'project' : 'welcome'));
  const [leaving, setLeaving] = useState<Leave | null>(null);
  const modelDone = state.connections.some((c) => c.ok);
  const show = (to: Beat) => { localStorage.setItem(BEAT_KEY, to); setBeat(to); };
  const done: Record<Beat, boolean> = { welcome: beat !== 'welcome', model: modelDone, project: !!project, knowledge: !!project && (project.knowledge_globs ?? '[]') !== '[]', start: false };
  useEffect(() => () => onLight(null), [onLight]);
  const next = (from: Beat) => show(from === 'welcome' && !modelDone ? 'model' : from !== 'project' && from !== 'knowledge' && !project ? 'project' : from === 'project' && project ? 'knowledge' : 'start');
  const finish = (how: Leave) => { localStorage.removeItem(BEAT_KEY); putIntroAway(true).catch((e: Error) => notify(e.message)); onLeave(how); };
  const leave = (how: Leave) => {
    onLight(null);
    if (quiet()) finish(how); else setLeaving(how);
  };
  const ended = (e: AnimationEvent<HTMLElement>) => { if (leaving && e.animationName === LEAVE_ANIMATION && e.target === e.currentTarget) finish(leaving); };
  const steps: Record<Beat, ReactNode> = {
    welcome: <Welcome onBegin={() => next('welcome')} onLight={onLight} />,
    model: <><StepHead title={t.firstRun.modelTitle} line={t.firstRun.modelLine} /><ModelStep connections={state.connections} onNext={() => next('model')} notify={notify} />{!modelDone && <Later label={t.firstRun.connectLater} onClick={() => next('model')} />}</>,
    project: <><StepHead title={t.firstRun.projectTitle} line={t.firstRun.projectLine} /><ProjectStep project={project} connections={state.service_connections} notify={notify} onCreated={(id) => { onCreated(id); show('knowledge'); }} onNext={() => next('project')} />{!project && !emptyOnly && <Later label={t.firstRun.projectLater} onClick={() => show('start')} />}</>,
    knowledge: <><StepHead title={t.firstRun.knowledgeTitle} line={t.firstRun.knowledgeLine} /><KnowledgeStep project={project} onNext={() => show('start')} notify={notify} /><Later label={t.firstRun.knowledgeLater} onClick={() => show('start')} /></>,
    start: <FinishStep state={state} project={project} done={done} onModel={() => show('model')} onLeave={leave} notify={notify} />,
  };
  return (
    <main className={`intro${leaving ? ' leaving' : ''}`} aria-label={t.firstRun.aria} onAnimationEnd={ended}>
      <div className="intro-top">
        <Beats beat={beat} done={done} onBeat={(to) => show(to)} />
        {!emptyOnly && beat !== 'start' && <Button variant="ghost" size="sm" label={t.firstRun.skip} onClick={() => leave({ view: 'mine' })} />}
      </div>
      <section key={beat} className={`intro-column beat-${beat}`}>{steps[beat]}</section>
    </main>
  );
}
