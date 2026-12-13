import { useEffect, useRef, useState } from 'react';
import { useComponentsContext } from '@blocknote/react';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';

export interface AssistTarget {
  text: string;
  markdown: boolean;
  outline: string;
  at: { left: number; top: number; width: number };
}

const SKILLS = ['improve', 'proofread', 'shorten', 'reformat'] as const;
const SPARK_TURN_DEG = 60;

export function AssistButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  const Components = useComponentsContext();
  if (!Components) return null;
  return <Components.FormattingToolbar.Button className="assist-button" mainTooltip={t.editor.assistHint} label={t.editor.assist} onClick={onClick}>✦ {t.editor.assist}</Components.FormattingToolbar.Button>;
}

export function AssistBox({ target, onAccept, onClose }: { target: AssistTarget; onAccept: (text: string) => Promise<string | null>; onClose: () => void }) {
  const t = useT();
  const [request, setRequest] = useState('');
  const [state, setState] = useState<'ask' | 'busy' | 'proposal'>('ask');
  const [proposal, setProposal] = useState('');
  const [error, setError] = useState('');
  const last = useRef<{ skill?: string; instruction?: string }>({});
  const box = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc, true); };
  }, [onClose]);

  const send = (what: { skill?: string; instruction?: string }) => {
    last.current = what;
    const mine = ++run.current;
    setState('busy'); setError('');
    api<{ text: string }>('/assist/rewrite', 'POST', { ...what, text: target.text, markdown: target.markdown, outline: target.outline })
      .then((r) => { if (mine === run.current) { setProposal(r.text); setState('proposal'); } })
      .catch((e) => { if (mine === run.current) { setError(e instanceof Error ? e.message : String(e)); setState('ask'); } });
  };
  const accept = async () => { const problem = await onAccept(proposal); if (problem) setError(problem); else onClose(); };

  return (
    <div className="assist-box" ref={box} style={{ left: target.at.left, top: target.at.top, width: target.at.width }} role="dialog" aria-label={t.editor.assist}>
      {state !== 'proposal' && (
        <>
          <form className="assist-ask" onSubmit={(e) => { e.preventDefault(); if (request.trim() && state === 'ask') send({ instruction: request.trim() }); }}>
            <span aria-hidden="true">✦</span>
            <input autoFocus value={request} onChange={(e) => setRequest(e.target.value)} placeholder={state === 'busy' ? t.editor.assistBusy : t.editor.assistPlaceholder} disabled={state === 'busy'} aria-label={t.editor.assistPlaceholder} />
            <button type="submit" disabled={!request.trim() || state === 'busy'} aria-label={t.editor.assistSend}>↑</button>
          </form>
          {state === 'ask' && (
            <div className="assist-skills">
              {SKILLS.map((s) => <button key={s} onClick={() => send({ skill: s })}>{t.editor.skills[s]}</button>)}
            </div>
          )}
          {state === 'busy' && <div className="assist-wait"><span className="status-mark running"><svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><g className="spark">{[0, SPARK_TURN_DEG, 2 * SPARK_TURN_DEG].map((a) => <path key={a} d="M8 2.2v11.6" transform={`rotate(${a} 8 8)`} />)}</g></svg></span>{t.editor.assistBusy}</div>}
        </>
      )}
      {state === 'proposal' && (
        <>
          <div className="assist-diff">
            <div className="was"><small>{t.editor.was}</small><div>{target.text}</div></div>
            <div className="became"><small>{t.editor.became}</small><div>{proposal}</div></div>
          </div>
          <div className="assist-actions">
            <button onClick={() => send(last.current)}>{t.editor.again}</button>
            <span />
            <button onClick={onClose}>{t.editor.reject}</button>
            <button className="primary" autoFocus onClick={() => void accept()}>{t.editor.accept}</button>
          </div>
        </>
      )}
      {error && <div className="assist-error">{error}</div>}
    </div>
  );
}
