import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { LESSON_WRITTEN, type LessonRead } from '../projects/LessonStrip';
import { areaTitle, type AreaWords } from './projectMap';
import type { TourOn } from './ProjectCanvas';

export interface TourStep { n: number; title: string; about: string; areas: string[]; read: string[]; lesson: string[] }
export interface Tour { total: number; steps: TourStep[]; source: string }

export function useMapTour(projectId: string, on: boolean): { tour: Tour | null; reload: () => void } {
  const [got, setGot] = useState<{ of: string; tour: Tour } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let current = true;
    api<Tour>(`/projects/${projectId}/map/tour`).then((tour) => { if (current) setGot({ of: projectId, tour }); }).catch(() => { if (current) setGot({ of: projectId, tour: { total: 0, steps: [], source: '' } }); });
    return () => { current = false; };
  }, [projectId, on, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { tour: on && got?.of === projectId ? got.tour : null, reload };
}

export function useTour(projectId: string) {
  const [tourAt, setTourAt] = useState<number | null>(null);
  const { tour, reload } = useMapTour(projectId, tourAt !== null);
  const step = tour?.steps.find((one) => one.n === tourAt) ?? null;
  const touring: TourOn | null = tourAt === null ? null : { n: step?.n ?? 0, total: tour?.total ?? 0, title: step?.title ?? '', areas: step?.areas ?? [], onStep: (by) => setTourAt((at) => Math.min(Math.max((at ?? 1) + by, 1), tour?.total ?? 1)), onExit: () => setTourAt(null) };
  return { tourAt, setTourAt, tour, reload, touring };
}

const LESSON_PHASE = { idle: 'idle', asking: 'asking', writing: 'writing' } as const;
type LessonPhase = { phase: typeof LESSON_PHASE.idle } | { phase: typeof LESSON_PHASE.asking; tokens: number; fits: boolean } | { phase: typeof LESSON_PHASE.writing };

function ReadFile({ projectId, file, hasLesson, onOpen, onWritten, notify }: { projectId: string; file: string; hasLesson: boolean; onOpen: (file: string) => void; onWritten: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [state, setState] = useState<LessonPhase>({ phase: LESSON_PHASE.idle });
  const ask = () => { api<LessonRead>(`/projects/${projectId}/map/lesson?file=${encodeURIComponent(file)}`).then((read) => setState({ phase: LESSON_PHASE.asking, tokens: read.cost?.tokens ?? 0, fits: read.cost?.fits ?? false })).catch((e: Error) => notify(e.message)); };
  const write = () => {
    setState({ phase: LESSON_PHASE.writing });
    api(`/projects/${projectId}/map/lesson`, 'POST', { file }).then(() => { setState({ phase: LESSON_PHASE.idle }); window.dispatchEvent(new Event(LESSON_WRITTEN)); onWritten(); }).catch((e: Error) => { setState({ phase: LESSON_PHASE.idle }); notify(e.message); });
  };
  return (
    <li className="tour-read">
      <button type="button" className="map-card-link" title={t.review.tourOpenFile} onClick={() => onOpen(file)}>{file}</button>
      {hasLesson && <button type="button" className="tour-lesson" onClick={() => onOpen(file)}>{t.review.tourLesson}</button>}
      {!hasLesson && state.phase === LESSON_PHASE.idle && <button type="button" className="tour-lesson ask" onClick={ask}>{t.review.tourWriteLesson}</button>}
      {state.phase === LESSON_PHASE.asking && (
        <span className="tour-ask">
          <Text type="supporting" color="secondary">{state.fits ? t.review.tourLessonCost(state.tokens) : t.review.tourLessonTooLong}</Text>
          {state.fits && <Button size="sm" variant="secondary" label={t.review.tourLessonWrite} onClick={write} />}
          <Button size="sm" variant="ghost" label={t.review.tourLessonCancel} onClick={() => setState({ phase: LESSON_PHASE.idle })} />
        </span>
      )}
      {state.phase === LESSON_PHASE.writing && <Text type="supporting" color="secondary">{t.review.tourLessonWriting}</Text>}
    </li>
  );
}

interface PanelProps { projectId: string; tour: Tour | null; at: number; words: AreaWords; onStep: (n: number) => void; onExit: () => void; onArea: (area: string) => void; onOpen: (file: string) => void; onWritten: () => void; notify: (m: string) => void }
export function TourPanel({ projectId, tour, at, words, onStep, onExit, onArea, onOpen, onWritten, notify }: PanelProps) {
  const t = useT();
  const step = tour?.steps.find((one) => one.n === at) ?? tour?.steps[0];
  return (
    <aside className="review-findings tour-panel" aria-label={t.review.tourTitle}>
      <header className="tour-head">
        <Text weight="semibold">{t.review.tourTitle}</Text>
        <Button size="sm" variant="ghost" label={t.review.tourExit} onClick={onExit} />
      </header>
      {!tour && <Text color="secondary">{t.review.tourReading}</Text>}
      {tour && !step && <Text color="secondary">{t.review.tourNone}</Text>}
      {tour && step && (
        <>
          <Text type="supporting" color="secondary">{t.review.tourStep(step.n, tour.total)} · {t.review.tourDerived}</Text>
          <ol className="tour-dots" aria-label={t.review.tourSteps}>
            {tour.steps.map((one) => <li key={one.n}><button type="button" className={`tour-dot${one.n === step.n ? ' on' : one.n < step.n ? ' done' : ''}`} aria-label={t.review.tourStep(one.n, tour.total)} aria-current={one.n === step.n} onClick={() => onStep(one.n)} /></li>)}
          </ol>
          <section className="tour-step">
            <button type="button" className="tour-area" onClick={() => onArea(step.areas[0] ?? '')}>{areaTitle(step.title, words)}</button>
            <Text>{step.about}</Text>
            {step.read.length > 0 && (
              <>
                <Text type="supporting" weight="semibold">{t.review.tourReadFirst}</Text>
                <ul className="tour-reads">{step.read.map((file) => <ReadFile key={file} projectId={projectId} file={file} hasLesson={step.lesson.includes(file)} onOpen={onOpen} onWritten={onWritten} notify={notify} />)}</ul>
              </>
            )}
          </section>
          <footer className="tour-nav">
            <Button size="sm" variant="secondary" label={t.review.tourBack} isDisabled={step.n <= 1} onClick={() => onStep(step.n - 1)} />
            <Button size="sm" variant="primary" label={step.n >= tour.total ? t.review.tourFinish : t.review.tourNext} onClick={() => (step.n >= tour.total ? onExit() : onStep(step.n + 1))} />
          </footer>
        </>
      )}
    </aside>
  );
}
