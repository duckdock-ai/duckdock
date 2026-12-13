import type { ReactNode } from 'react';

type Performer = 'agent' | 'DuckDock' | 'you';
const TONE: Record<Performer, string> = { agent: 'tone-mint', DuckDock: 'tone-sky', you: 'tone-orange' };

export function Route({ children, label }: { children: ReactNode; label: string }): ReactNode {
  return <ol className="route" aria-label={label}>{children}</ol>;
}

export function Step({ name, kind, by }: { name: string; kind: string; by: Performer }): ReactNode {
  return (
    <li>
      <span className={`route-step ${TONE[by]}`}>
        <span className="route-who">{by}</span>
        <span className="route-name">{name}</span>
        <span className="route-kind">{kind}</span>
      </span>
    </li>
  );
}
