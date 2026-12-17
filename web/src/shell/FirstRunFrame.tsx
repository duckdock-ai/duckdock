import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useT } from '../platform/i18n';
import { STEP_BEATS, type Beat, type Segment } from './firstRunBeats';

export interface StepAction { label: string; onClick: () => void; isBusy?: boolean; isDisabled?: boolean }
export interface StepMoves { onBack: () => void; onNext: () => void }
export interface Nav { onBack: (() => void) | null; onLater: (() => void) | null; next: StepAction | null }

export function Progress({ segments, onBeat }: { segments: Segment[]; onBeat: (beat: Beat) => void }) {
  const t = useT();
  return (
    <ol className="intro-progress" aria-label={t.firstRun.beatsAria}>
      {STEP_BEATS.map((beat, n) => {
        const segment = segments[n] ?? 'ahead';
        return (
          <li key={beat}>
            <button type="button" className={`intro-segment ${segment}`} aria-current={segment === 'current' ? 'step' : undefined} onClick={() => onBeat(beat)}>
              <span className="intro-segment-bar" aria-hidden="true" />
              <span className="intro-segment-name">{t.firstRun.beats[beat]}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function StepHead({ n, title, line }: { n: number; title: string; line: string }) {
  const t = useT();
  return (
    <header className="intro-head">
      <span className="intro-overline">{t.firstRun.onboard.stepOf(n, STEP_BEATS.length)}</span>
      <h1 className="intro-title small">{title}</h1>
      <p className="intro-line">{line}</p>
    </header>
  );
}

export function StepNav({ nav }: { nav: Nav }) {
  const t = useT();
  return (
    <footer className="intro-nav">
      {nav.onBack ? <Button variant="ghost" label={t.firstRun.onboard.back} onClick={nav.onBack} /> : <span />}
      <span className="intro-nav-end">
        {nav.onLater && <Button variant={nav.next ? 'ghost' : 'secondary'} label={t.firstRun.onboard.later} onClick={nav.onLater} />}
        {nav.next && <Button variant="primary" label={nav.next.label} isLoading={nav.next.isBusy} isDisabled={nav.next.isDisabled || nav.next.isBusy} onClick={nav.next.onClick} />}
      </span>
    </footer>
  );
}

export function StepPane({ top, children }: { top: ReactNode; children: ReactNode }) {
  return (
    <section className="intro-step">
      <div className="intro-step-top">{top}</div>
      <div className="intro-step-body">{children}</div>
    </section>
  );
}
