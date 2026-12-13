import { useState, type ReactNode } from 'react';
import Link from '@docusaurus/Link';
import useBaseUrl from '@docusaurus/useBaseUrl';

const INSTALL = 'curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh';
const COPIED_MS = 1600;
const BAND = ['Task', 'Branch', 'Agent work', 'Review', 'You accept'];

export function Hero({ children }: { children: ReactNode }): ReactNode {
  const [copied, setCopied] = useState(false);
  const duck = useBaseUrl('/img/duck-lead.svg');
  const copy = () => {
    void navigator.clipboard.writeText(INSTALL).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_MS);
    });
  };
  return (
    <section className="hero-doc">
      <p className="hero-kicker">Documentation</p>
      <h1>Run coding agents through tasks you accept</h1>
      <div className="hero-lede">{children}</div>
      <div className="hero-install">
        <code>{INSTALL}</code>
        <button className="hero-copy" type="button" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <div className="hero-actions">
        <Link className="btn-ink" to="/getting-started/install/">Get started</Link>
        <Link className="btn-ghost" to="/concepts/pipelines/">How pipelines work</Link>
      </div>
      <img className="hero-duck" src={duck} alt="" width="120" height="124" />
      <div className="hero-band" aria-hidden="true">
        {BAND.map((word) => <span key={word}>{word}</span>)}
      </div>
    </section>
  );
}
