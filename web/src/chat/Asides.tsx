import { Markdown } from '@astryxdesign/core/Markdown';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';

export interface Aside { id: string; question: string; answer: string; state: 'asking' | 'answered' | 'failed'; at: number }

export function Asides({ asides, path, notify }: { asides: Aside[]; path: string; notify: (m: string) => void }) {
  const t = useT();
  if (!asides.length) return null;
  return (
    <div className="chat-asides">
      {asides.map((aside) => (
        <div key={aside.id} className={`chat-aside ${aside.state}`}>
          <div className="chat-aside-head">
            <span title={aside.question}><b>{t.chat.aside.label}</b> {aside.question}</span>
            <button type="button" aria-label={t.chat.aside.close} title={t.chat.aside.close} onClick={() => { api(`${path}/aside/${aside.id}`, 'DELETE').catch((e: Error) => notify(e.message)); }}>×</button>
          </div>
          {aside.state === 'asking'
            ? <div className="chat-aside-wait">{t.chat.aside.asking}</div>
            : <div className="chat-aside-body"><Markdown density="compact">{aside.answer}</Markdown></div>}
        </div>
      ))}
    </div>
  );
}
