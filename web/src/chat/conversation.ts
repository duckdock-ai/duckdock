import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { NO_LIVE, withDeltas, withoutSettled, type LiveTurn } from '../../../server/src/chat/turnParts.shared';
import { api, onChat, type ChatLine, type ChatQuestion } from '../platform/api';
import type { Aside } from './Asides';
import { draftKept } from '../platform/drafts';
import type { Draft } from '../../../server/src/platform/draft.shared';

export interface Queued { id: string; text: string; images: string[]; sender: string; after: boolean }
export interface Taken { text: string; images: { type: string; data: string; name?: string }[] }
interface Fetched { messages: ChatLine[]; busy: boolean; question?: ChatQuestion | null; queued?: Queued[]; held?: boolean; rewound?: boolean; conversation?: string; asides?: Aside[]; live?: LiveTurn; draft?: Draft | null }

const SETTLED_ROLES = new Set<string>(['agent', 'thinking']);
const settledKind = (role: string) => (role === 'agent' ? 'text' : role);

export function useConversation(projectId: string, me: string | null, onReturned: (taken: Taken) => void, path = `/projects/${projectId}/chat`) {
  const returned = useEffectEvent((items: Taken[]) => items.forEach(onReturned));
  const [asked, setAsked] = useState(0);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<LiveTurn>(NO_LIVE);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [question, setQuestion] = useState<ChatQuestion | null>(null);
  const [queued, setQueued] = useState<Queued[]>([]);
  const [held, setHeld] = useState(false);
  const [rewound, setRewound] = useState(false);
  const [conversation, setConversation] = useState('');
  const [asides, setAsides] = useState<Aside[]>([]);
  const open = useRef('');
  useEffect(() => {
    const fetchChat = () => api<Fetched>(path)
      .then((d) => { open.current = d.conversation ?? ''; setLines(d.messages); setBusy(d.busy); setLive(d.busy ? (d.live ?? NO_LIVE) : NO_LIVE); setQuestion(d.question ?? null); setQueued(d.queued ?? []); setHeld(d.held === true); setRewound(!!d.rewound); setConversation(d.conversation ?? ''); setAsides(d.asides ?? []); if (d.draft) draftKept(d.draft); setState('ready'); })
      .catch(() => setState('failed'));
    void fetchChat();
    const caughtUp = () => { void fetchChat(); };
    window.addEventListener('duckdock-online', caughtUp);
    const stop = onChat((s) => {
      if (s.type === 'chat_update') { if (s.message.conversation_id === open.current) setLines((l) => l.map((x) => (x.id === s.message.id ? s.message : x))); }
      else if (s.type === 'chat') {
        if (s.message.conversation_id !== open.current) return;
        setRewound(false);
        if (SETTLED_ROLES.has(s.message.role)) setLive((now) => ({ ...now, parts: withoutSettled(now.parts, settledKind(s.message.role)) }));
        setLines((l) => (l.some((x) => x.id === s.message.id) ? l : [...l, s.message]));
      } else if (s.type === 'chat_cleared') {
        if (s.project_id === projectId) { setLines([]); setLive(NO_LIVE); void fetchChat(); }
      } else if (s.conversation_id === open.current) {
        if (s.type === 'chat_busy') { setBusy(s.busy); if (!s.busy) setLive(NO_LIVE); }
        else if (s.type === 'chat_draft') setLive((now) => ({ parts: withDeltas(now.parts, s.parts), tool: s.tool, pulse: s.pulse, status: s.status }));
        else if (s.type === 'chat_question') setQuestion(s.question);
        else if (s.type === 'chat_aside') void api<Fetched>(path).then((d) => setAsides(d.asides ?? [])).catch(() => {});
        else if (s.type === 'chat_queue') void api<Fetched>(path).then((d) => { setQueued(d.queued ?? []); setHeld(d.held === true); }).catch(() => {});
        else if (s.type === 'chat_returned') { if (s.person === me) returned(s.items); }
      }
    });
    return () => { stop(); window.removeEventListener('duckdock-online', caughtUp); };
  }, [path, projectId, me, asked]);
  return { path, lines, busy, setBusy, live, state, question, queued, held, rewound, conversation, asides, reload: () => setAsked((n) => n + 1) };
}
export type Conversation = ReturnType<typeof useConversation>;
