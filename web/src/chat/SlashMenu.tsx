import { useEffect, useState } from 'react';
import { listKeys } from '../platform/ChatContext';
import { EFFORT_LEVELS } from '../../../server/src/platform/effort.shared';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

interface LeadCommand { name: string; description: string; hint: string }
interface SlashItem { key: string; name: string; about: string; run: () => void }
const TYPED = /^\/(\S*)$/;
const MAX_SHOWN = 12;

const EFFORT_TYPED = /^\/effort (\S*)$/;
const EFFORT_WORD = 'effort';

type Done = (work: Promise<unknown>) => void;
function ownItems(t: Dict, projectId: string, conversationId: string, setDraft: (text: string) => void, done: Done): SlashItem[] {
  return [
    { key: 'new', name: 'new', about: t.chat.slashNew, run: () => done(api(`/projects/${projectId}/chat`, 'DELETE')) },
    { key: 'compact', name: 'compact', about: t.chat.slashCompact, run: () => done(api(`/projects/${projectId}/chat/compact`, 'POST', { conversation_id: conversationId })) },
    { key: EFFORT_WORD, name: EFFORT_WORD, about: t.chat.slashEffort, run: () => setDraft(`/${EFFORT_WORD} `) },
  ];
}

function effortItems(t: Dict, done: Done): SlashItem[] {
  const set = (level: string) => () => done(api('/settings', 'PATCH', { chat_effort: level }));
  return [
    { key: 'effort-auto', name: `${EFFORT_WORD} auto`, about: t.chat.effortAutoHint, run: set('') },
    ...EFFORT_LEVELS.map((level) => ({ key: `effort-${level}`, name: `${EFFORT_WORD} ${level}`, about: `${t.chat.effort}: ${t.chat.efforts[level]}`, run: set(level) })),
  ];
}

export function useSlash(draft: string, setDraft: (text: string) => void, projectId: string, conversationId: string, notify: (m: string) => void) {
  const t = useT();
  const [lead, setLead] = useState<LeadCommand[]>([]);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState('');
  const level = EFFORT_TYPED.exec(draft)?.[1]?.toLowerCase();
  const typed = level !== undefined ? `${EFFORT_WORD} ${level}` : TYPED.exec(draft)?.[1]?.toLowerCase();
  const open = typed !== undefined && shut !== draft;
  useEffect(() => { if (open && !lead.length) api<LeadCommand[]>(`/projects/${projectId}/chat/commands`).then(setLead).catch(() => setLead([])); }, [open, lead.length, projectId]);
  const done: Done = (work) => { setDraft(''); work.catch((e: Error) => notify(e.message)); };
  const own = level !== undefined ? effortItems(t, done) : ownItems(t, projectId, conversationId, setDraft, done);
  const ownNames = new Set(own.map((item) => item.name.split(' ')[0]));
  const leadItems = level !== undefined ? [] : lead.filter((one) => !ownNames.has(one.name)).map((one): SlashItem => ({ key: `lead-${one.name}`, name: one.name, about: [one.description, one.hint].filter(Boolean).join(' · '), run: () => setDraft(`/${one.name} `) }));
  const found = open ? [...own, ...leadItems].filter((item) => item.name.toLowerCase().includes(typed ?? '')).slice(0, MAX_SHOWN) : null;
  const index = found ? Math.min(at, Math.max(found.length - 1, 0)) : 0;
  const pick = (item: SlashItem) => { setAt(0); item.run(); };
  const onKey = listKeys({ found: found?.length ? found : null, index, setAt, pick, shut: () => setShut(draft) });
  return { found, index, pick, onKey };
}

export function SlashList({ slash }: { slash: ReturnType<typeof useSlash> }) {
  const t = useT();
  if (!slash.found) return null;
  return (
    <ul className="mention-list slash-list" role="listbox" aria-label={t.chat.slashAria}>
      {slash.found.length === 0 && <li className="mention-none">{t.chat.nothingFound}</li>}
      {slash.found.map((item, i) => (
        <li key={item.key} role="option" aria-selected={i === slash.index}>
          <button type="button" tabIndex={-1} className={i === slash.index ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); slash.pick(item); }}>
            <span className="slash-name">/{item.name}</span><span className="ref-title">{item.about}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
