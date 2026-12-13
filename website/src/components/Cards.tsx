import type { ReactNode } from 'react';
import Link from '@docusaurus/Link';

type Tone = 'duck' | 'mint' | 'sky' | 'peach' | 'orange';

export function Cards({ children }: { children: ReactNode }): ReactNode {
  return <ul className="cards">{children}</ul>;
}

export function Card({ to, kicker, title, tone = 'duck', children }: { to: string; kicker: string; title: string; tone?: Tone; children: ReactNode }): ReactNode {
  return (
    <li>
      <Link className={`card-link tone-${tone}`} to={to}>
        <div className="card-kicker">{kicker}</div>
        <div className="card-title">{title}</div>
        <div className="card-text">{children}</div>
      </Link>
    </li>
  );
}
