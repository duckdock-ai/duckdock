import type { ReactNode } from 'react';
import { Spinner } from '@astryxdesign/core/Spinner';
import { NavIcon } from '../platform/icons';

export interface RowState { use: string; featured: boolean; busy: boolean; isDisabled: boolean; n: number }

export function IntroRow({ glyph, name, line, state, onPick }: { glyph: ReactNode; name: string; line: string; state: RowState; onPick: () => void }) {
  const { use, featured, busy, isDisabled, n } = state;
  return (
    <button type="button" className={`intro-provider${featured ? ' featured' : ''}`} style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }} disabled={isDisabled} aria-busy={busy} onClick={onPick}>
      {glyph}
      <span className="intro-provider-text">
        <span className="intro-provider-name">{name}</span>
        <span className="intro-provider-pitch">{line}</span>
      </span>
      {busy ? <Spinner size="sm" /> : use ? <span className="intro-use">{use}</span> : <NavIcon name="next" />}
    </button>
  );
}
