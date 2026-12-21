import { useEffect, useState } from 'react';
import { listKeys } from '../platform/ChatContext';
import { EFFORT_LEVELS } from '../../../server/src/platform/effort.shared';
import { slashFound, slashTyped, type SlashEntry } from '../../../server/src/chat/slashList.shared';
import { api } from '../platform/api';
import { useQuery } from '@tanstack/react-query';
import { LIST, listQuery } from '../platform/lists';
import { useT, type Dict } from '../platform/i18n';
import { slashActions, type SlashDeps } from './slashActions';

export interface LeadCommand { name: string; description: string; hint: string }
export interface SlashShown extends SlashEntry { about: string; args: string; heading: string; say: string | null }
interface SlashItem { key: string; name: string; args: string; about: string; heading: string | null; run: () => void }
const TYPED = /^\/(\S*)$/;
const EFFORT_TYPED = /^\/effort (\S*)$/;
const EFFORT_WORD = 'effort';
const SAID_ARGS = '{}';

const NO_SLASH: SlashShown[] = [];
const slashQuery = listQuery(LIST.slash, [], () => api<SlashShown[]>('/chat/slash').catch(() => NO_SLASH));

export function useSlashSources(projectId: string, wanted: boolean) {
  const shared = useQuery(slashQuery).data ?? NO_SLASH;
  const [lead, setLead] = useState<LeadCommand[]>([]);
  useEffect(() => { if (wanted && !lead.length) api<LeadCommand[]>(`/projects/${projectId}/chat/commands`).then(setLead).catch(() => setLead([])); }, [wanted, lead.length, projectId]);
  return { shared, lead };
}

const setEffort = (deps: SlashDeps, level: string) => { deps.setDraft(''); api('/settings', 'PATCH', { chat_effort: level === 'auto' ? '' : level }).catch((e: Error) => deps.notify(e.message)); };

function effortItems(t: Dict, deps: SlashDeps): SlashItem[] {
  const item = (level: string, about: string): SlashItem => ({ key: `effort-${level}`, name: `${EFFORT_WORD} ${level}`, args: '', about, heading: null, run: () => setEffort(deps, level) });
  return [item('auto', t.chat.effortAutoHint), ...EFFORT_LEVELS.map((level) => item(level, `${t.chat.effort}: ${t.chat.efforts[level]}`))];
}

export function runShared(entry: SlashShown, args: string, deps: SlashDeps): void {
  if (entry.takes && !args) { deps.setDraft(`/${entry.name} `); return; }
  deps.setDraft('');
  if (entry.name === EFFORT_WORD && args) { setEffort(deps, args.toLowerCase()); return; }
  const action = slashActions(deps)[entry.name];
  if (action) action(args);
  else if (entry.say) deps.post(entry.say.replace(SAID_ARGS, args).trim());
}

function sharedItems(shared: SlashShown[], typed: string, deps: SlashDeps): SlashItem[] {
  const found = slashFound(shared, typed);
  return found.map((entry, i) => {
    const before = found[i - 1];
    const heading = !typed && !entry.often && (before?.often || before?.group !== entry.group) ? entry.heading : null;
    return { key: entry.name, name: entry.name, args: entry.args, about: entry.about, heading, run: () => runShared(entry, '', deps) };
  });
}

export function useSlash(draft: string, deps: SlashDeps) {
  const t = useT();
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState('');
  const level = EFFORT_TYPED.exec(draft)?.[1]?.toLowerCase();
  const typed = level !== undefined ? `${EFFORT_WORD} ${level}` : TYPED.exec(draft)?.[1]?.toLowerCase();
  const open = typed !== undefined && shut !== draft;
  const { shared, lead } = useSlashSources(deps.projectId, open);
  const names = new Set(shared.map((one) => one.name));
  const leadItems = lead.filter((one) => !names.has(one.name) && one.name.toLowerCase().includes(typed ?? '')).map((one): SlashItem => ({ key: `lead-${one.name}`, name: one.name, args: one.hint, about: one.description, heading: null, run: () => deps.setDraft(`/${one.name} `) }));
  const found = !open ? null : level !== undefined ? effortItems(t, deps).filter((item) => item.name.includes(typed ?? '')) : [...sharedItems(shared, typed ?? '', deps), ...leadItems];
  const index = found ? Math.min(at, Math.max(found.length - 1, 0)) : 0;
  const pick = (item: SlashItem) => { setAt(0); item.run(); };
  const onKey = listKeys({ found: found?.length ? found : null, index, setAt, pick, shut: () => setShut(draft) });
  const run = (text: string): boolean => {
    const said = slashTyped(text);
    const entry = said ? shared.find((one) => one.name === said.name) : undefined;
    if (!said || !entry) return false;
    runShared(entry, said.args, deps);
    return true;
  };
  return { found, index, pick, onKey, run };
}

export function SlashList({ slash }: { slash: ReturnType<typeof useSlash> }) {
  const t = useT();
  if (!slash.found) return null;
  return (
    <div className="slash-box">
      <ul className="mention-list slash-list" role="listbox" aria-label={t.chat.slashAria}>
        {slash.found.length === 0 && <li className="mention-none">{t.chat.nothingFound}</li>}
        {slash.found.map((item, i) => [
          item.heading ? <li key={`h-${item.key}`} className="slash-heading" role="presentation">{item.heading}</li> : null,
          <li key={item.key} role="option" aria-selected={i === slash.index}>
            <button type="button" tabIndex={-1} className={i === slash.index ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); slash.pick(item); }}>
              <span className="slash-name">/{item.name}{item.args ? <span className="slash-args"> {item.args}</span> : null}</span><span className="ref-title">{item.about}</span>
            </button>
          </li>,
        ])}
      </ul>
      <p className="slash-keys">{t.chat.slashKeys}</p>
    </div>
  );
}
