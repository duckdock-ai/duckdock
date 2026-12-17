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
import { afterOf, beforeOf, keptBeatOf, progressOf, STEP_BEATS, type Beat, type Needed } from './firstRunBeats';
import { Progress, StepHead, StepPane, type StepMoves } from './FirstRunFrame';
import { FirstRunPreview } from './FirstRunPreview';
import { PipelineStep, useMeet } from './FirstRunPipeline';
import { ModelStep } from './FirstRunModel';
import { ProjectStep, useProcessFile } from './FirstRunProject';
import { KnowledgeStep } from './FirstRunKnowledge';
import { Duck } from '../platform/Duck';

const PLACES = ['lead', 'tasks', 'flows', 'knowledge'] as const;
type Place = (typeof PLACES)[number];
const PLACE_VIEW: Record<Place, View> = { lead: 'agents', tasks: 'board', flows: 'pipelines', knowledge: 'memory' };
const PLACE_ICON: Record<Place, IconName> = { lead: 'chat', tasks: 'board', flows: 'pipelines', knowledge: 'memory' };
const LEAVE_ANIMATION = 'intro-leave';
const HERO_MARK = 64;
const BEAT_KEY = 'duckdock.intro-beat';
const keptBeat = (): Beat | undefined => keptBeatOf(localStorage.getItem(BEAT_KEY));
const quiet = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface FirstRunProps { state: State; project: Project | undefined; onLight: (view: View | null) => void; onCreated: (id: string) => void; onLeave: (leave: Leave) => void; notify: (m: string) => void }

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

function useBeat(state: State, project: Project | undefined) {
  const emptyOnly = state.setup_later && !project;
  const [beat, setBeat] = useState<Beat>(() => keptBeat() ?? (emptyOnly ? 'project' : 'welcome'));
  const show = (to: Beat) => { localStorage.setItem(BEAT_KEY, to); setBeat(to); };
  const done: Record<Needed, boolean> = { model: state.connections.some((c) => c.ok), project: !!project, knowledge: !!project && (project.knowledge_globs ?? '[]') !== '[]' };
  const moves = (from: Beat): StepMoves => ({ onBack: () => show(beforeOf(from) ?? from), onNext: () => show(afterOf(from) ?? from) });
  return { beat, show, done, moves, emptyOnly };
}

export function FirstRun({ state, project, onLight, onCreated, onLeave, notify }: FirstRunProps) {
  const t = useT();
  const { beat, show, done, moves, emptyOnly } = useBeat(state, project);
  const read = useProcessFile(project);
  const meet = useMeet();
  const [leaving, setLeaving] = useState<Leave | null>(null);
  useEffect(() => () => onLight(null), [onLight]);
  const finish = (how: Leave) => { localStorage.removeItem(BEAT_KEY); putIntroAway(true).catch((e: Error) => notify(e.message)); onLeave(how); };
  const leave = (how: Leave) => {
    onLight(null);
    if (quiet()) finish(how); else setLeaving(how);
  };
  const ended = (e: AnimationEvent<HTMLElement>) => { if (leaving && e.animationName === LEAVE_ANIMATION && e.target === e.currentTarget) finish(leaving); };
  const words = t.firstRun;
  const n = STEP_BEATS.findIndex((one) => one === beat) + 1;
  const steps: Record<Beat, ReactNode> = {
    welcome: null,
    model: <><StepHead n={n} title={words.modelTitle} line={words.modelLine} /><ModelStep connections={state.connections} nav={moves('model')} notify={notify} /></>,
    project: <><StepHead n={n} title={words.projectTitle} line={words.projectLine} /><ProjectStep project={project} read={read} connections={state.service_connections} notify={notify} onCreated={onCreated} nav={moves('project')} /></>,
    knowledge: <><StepHead n={n} title={words.knowledgeTitle} line={words.knowledgeLine} /><KnowledgeStep project={project} nav={moves('knowledge')} notify={notify} /></>,
    pipeline: <><StepHead n={n} title={words.onboard.pipeline.title} line={words.onboard.pipeline.line} /><PipelineStep state={state} project={project} read={read} meet={meet} nav={moves('pipeline')} /></>,
    start: <FinishStep state={state} project={project} done={done} onBeat={show} onLeave={leave} notify={notify} nav={moves('start')} />,
  };
  if (beat === 'welcome') {
    return (
      <main className={`intro${leaving ? ' leaving' : ''}`} aria-label={words.aria} onAnimationEnd={ended}>
        <div className="intro-top"><span />{<Button variant="ghost" size="sm" label={words.skip} onClick={() => leave({ view: 'mine' })} />}</div>
        <section className="intro-column beat-welcome"><Welcome onBegin={() => show('model')} onLight={onLight} /></section>
      </main>
    );
  }
  return (
    <main className={`intro intro-split${leaving ? ' leaving' : ''}`} aria-label={words.aria} onAnimationEnd={ended}>
      <StepPane key={beat} top={<><Progress segments={progressOf(beat, done)} onBeat={show} />{!emptyOnly && <Button variant="ghost" size="sm" label={words.skip} onClick={() => leave({ view: 'mine' })} />}</>}>
        {steps[beat]}
      </StepPane>
      <FirstRunPreview beat={beat} state={state} project={project} read={read} meet={meet} />
    </main>
  );
}
