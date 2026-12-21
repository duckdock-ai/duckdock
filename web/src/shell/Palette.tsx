import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type SyntheticEvent } from 'react';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { CommandPaletteInput, useCommandPaletteContext } from '@astryxdesign/core/CommandPalette';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Text } from '@astryxdesign/core/Text';
import type { SearchSource } from '@astryxdesign/core/Typeahead';
import { api, command, type Project, type State } from '../platform/api';
import { showChatLine } from '../platform/chatPlace';
import { isIconName, NavIcon, type IconName } from '../platform/icons';
import { useT, type Dict } from '../platform/i18n';
import { inComposer, layerOpen } from '../platform/keys';
import { lookingAt, showPage, showProject, showPipeline, showTask, showView, type View } from '../platform/route';
import { openSettingEntry } from '../platform/SettingsFrame';
import { viewLabels } from '../platform/viewLabels';
import { PANEL_VIEWS, type PanelView } from '../../../server/src/platform/screens.shared';
import { offeredChat, setPaletteOpener, useChatCommands, type ChatCommand } from '../chat/CommandsPalette';
import type { SlashDeps } from '../chat/slashActions';
import { settingsAnywhere } from '../settings/Settings';
import { asksSlash, GROUPS, paletteRows, ranked, type Act, type Entry as RowEntry, type Kind, type Row } from './paletteRows';

const PALETTE_KEY = 'k';
const FILE_KEY = 'p';
const KEEPS_OWN: Record<string, View> = { [PALETTE_KEY]: 'settings', [FILE_KEY]: 'code' };
const PALETTE_WIDTH = 680;
const PALETTE_HEIGHT = 520;
const RECENT_KEY = 'duckdock.palette.recent';
const RECENT_KEPT = 6;
const SHOWN_PER_GROUP = 6;
const SHORT_ID = 6;
const CONVERSATION_QUERY_MIN = 2;
const CONVERSATION_SEARCH_DELAY_MS = 200;
const FOUND_KINDS = new Set<Kind>(['tasks', 'conversations', 'pages', 'pipelines', 'agents']);
const SCREENS: PanelView[] = PANEL_VIEWS.filter((view) => view !== 'settings' && view !== 'customize');
const KIND_ICON: Record<Kind, IconName> = { tasks: 'board', conversations: 'comment', pages: 'memory', screens: 'expand', settings: 'settings', pipelines: 'pipelines', agents: 'agents', chat: 'chat', skills: 'tools' };

interface Entry extends RowEntry { icon?: IconName }
interface PaletteItem { id: string; label: string; auxiliaryData: { group: string; about: string; act: Act; kind: Kind; icon: IconName } }
interface FoundTask { id: string; title: string; project_id: string; status: string; archived: number | null }
interface FoundPage { id: string; title: string; project_id: string }
interface FoundNamed { id: string; name: string }
interface Found { tasks: FoundTask[]; pages: FoundPage[]; pipelines: FoundNamed[]; agents: FoundNamed[] }
interface FoundConversation { id: string; title: string; archived: number; messages: number }

const isEntry = (value: unknown): value is Entry => !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' && 'label' in value && typeof value.label === 'string'
  && 'about' in value && typeof value.about === 'string' && 'kind' in value && GROUPS.some((g) => g === value.kind) && 'act' in value && typeof value.act === 'string';

function recentEntries(): Entry[] {
  try { const raw: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(raw) ? raw.filter(isEntry).map((one) => ({ ...one, icon: isIconName(one.icon) ? one.icon : undefined })) : []; } catch { return []; }
}
const remember = (entry: Entry) => localStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...recentEntries().filter((one) => one.id !== entry.id)].slice(0, RECENT_KEPT)));

const actLabel = (t: Dict, act: Act) => ({ open: t.palette.open, run: t.palette.run, write: t.palette.write })[act];
const iconOf = (entry: RowEntry): IconName => (isIconName(entry.icon) ? entry.icon : KIND_ICON[entry.kind]);
const toItem = (t: Dict) => ({ group, entry }: Row): PaletteItem => ({ id: entry.id, label: entry.label, auxiliaryData: { group: t.palette.groups[group], about: entry.about, act: entry.act, kind: entry.kind, icon: iconOf(entry) } });

function conversationEntries(t: Dict, project: Project, list: FoundConversation[]): Entry[] {
  return list.filter((one) => one.messages > 0).map((one): Entry => ({ id: `conversation:${project.id}:${one.id}`, label: one.title || t.chat.untitled, about: one.archived ? t.palette.archived : project.name, kind: 'conversations', act: 'open' }));
}

function foundEntries(t: Dict, state: State, found: Found): Entry[] {
  const projectName = (id: string) => state.projects.find((one) => one.id === id)?.name ?? '';
  const statusOf = (task: FoundTask) => (task.archived ? t.palette.archived : Object.entries(t.status).find(([key]) => key === task.status)?.[1].title ?? task.status);
  return [
    ...found.tasks.map((task): Entry => ({ id: `task:${task.project_id}:${task.id}`, label: task.title, about: [projectName(task.project_id), statusOf(task), `#${task.id.slice(0, SHORT_ID)}`].filter(Boolean).join(' · '), kind: 'tasks', act: 'open' })),
    ...found.pages.map((page): Entry => ({ id: `page:${page.project_id}:${page.id}`, label: page.title, about: projectName(page.project_id), kind: 'pages', act: 'open' })),
    ...found.pipelines.map((one): Entry => ({ id: `pipeline:${one.id}`, label: one.name, about: t.palette.groups.pipelines, kind: 'pipelines', act: 'open' })),
    ...found.agents.map((one): Entry => ({ id: `agent:${one.id}`, label: one.name, about: t.palette.groups.agents, kind: 'agents', act: 'open' })),
  ];
}

function openConversation(projectId: string, conversation: string, here: string | undefined, notify: (text: string) => void) {
  showChatLine(projectId, conversation, null).then(() => { if (here !== projectId) showProject(projectId); }).catch((e: Error) => notify(e.message));
}

function useConversationSearch(t: Dict, state: State, project: Project | undefined) {
  const asked = useRef(0);
  return useCallback(async (query: string): Promise<Entry[]> => {
    const mine = ++asked.current;
    const words = query.trim();
    if (words.length < CONVERSATION_QUERY_MIN || asksSlash(words)) return [];
    await new Promise((settle) => setTimeout(settle, CONVERSATION_SEARCH_DELAY_MS));
    if (mine !== asked.current) return [];
    const projects = [...state.projects].sort((a, b) => Number(b.id === project?.id) - Number(a.id === project?.id));
    const found = await Promise.all(projects.map((one) => api<{ list: FoundConversation[] }>(`/projects/${one.id}/conversations?q=${encodeURIComponent(words)}`).then((got) => conversationEntries(t, one, got.list)).catch(() => [])));
    return found.flat();
  }, [t, state.projects, project?.id]);
}

function openFound(id: string, here: string | undefined, notify: (text: string) => void): boolean {
  const [kind, first, second] = id.split(':');
  if (kind === 'conversation' && first && second) { openConversation(first, second, here, notify); return false; }
  if (kind === 'task' && first && second) showTask(first, second);
  else if (kind === 'page' && first && second) showPage(first, second);
  else if (kind === 'pipeline' && first) showPipeline(first);
  else if (kind === 'agent' && first) showView('agents', first);
  else return false;
  return true;
}

interface Local { entries: Entry[]; actions: Map<string, () => void> }
function useLocal(state: State, project: Project | undefined, chat: ChatCommand[]): Local {
  const t = useT();
  return useMemo(() => {
    const labels = viewLabels(t);
    const actions = new Map<string, () => void>();
    const add = (entry: Entry, act: () => void): Entry => { actions.set(entry.id, act); return entry; };
    const screens = project ? SCREENS.map((view) => add({ id: `view:${view}`, label: labels[view], about: t.palette.screenAbout, kind: 'screens', act: 'open', icon: isIconName(view) ? view : KIND_ICON.screens }, () => showView(view))) : [];
    const settings = settingsAnywhere(t, state, project).map((one) => add({ id: `setting:${one.key}`, label: one.label, about: one.context, kind: 'settings', act: 'open' }, () => openSettingEntry(one)));
    const commands = chat.map((one) => add({ id: one.id, label: one.label, about: one.about, kind: one.group, act: one.act }, one.run));
    return { entries: [...screens, ...settings, ...commands], actions };
  }, [t, state, project, chat]);
}

interface Source { source: SearchSource<PaletteItem>; shownItem: (id: string) => PaletteItem | undefined }
function useSource(t: Dict, state: State, talks: (query: string) => Promise<Entry[]>, local: Local): Source {
  return useMemo(() => {
    const shown = new Map<string, PaletteItem>();
    const keep = (rows: Row[]) => { const items = rows.map(toItem(t)); shown.clear(); for (const item of items) shown.set(item.id, item); return items; };
    const known = (entry: Entry) => local.actions.has(entry.id) || FOUND_KINDS.has(entry.kind);
    const find = (query: string) => command<Found>('workspace.find', { query }).then((found) => foundEntries(t, state, found)).catch(() => []);
    const source: SearchSource<PaletteItem> = {
      bootstrap: async () => {
        const sections = local.entries.filter((one) => one.kind === 'screens' || one.id.startsWith('setting:section:'));
        return keep(paletteRows(recentEntries().filter(known), [...(await find('')).filter((one) => one.kind === 'tasks'), ...sections], '', SHOWN_PER_GROUP));
      },
      search: async (query: string) => {
        const [found, conversations] = await Promise.all([find(query), talks(query)]);
        return keep(paletteRows([], [...ranked(local.entries, query), ...conversations, ...found], query, SHOWN_PER_GROUP));
      },
    };
    return { source, shownItem: (id: string) => shown.get(id) };
  }, [t, state, talks, local]);
}

function usePaletteKeys(open: () => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const word = e.key.toLowerCase();
      const mod = word === PALETTE_KEY ? e.metaKey || e.ctrlKey : word === FILE_KEY && e.ctrlKey && !e.metaKey;
      if (!mod || e.defaultPrevented || e.altKey || e.shiftKey || layerOpen()) return;
      if (lookingAt().view === KEEPS_OWN[word] && !inComposer(e.target)) return;
      e.preventDefault();
      open();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
}

function FirstPicked() {
  const palette = useCommandPaletteContext();
  const shown = palette?.selectableItems.length ?? 0;
  const picked = palette?.highlightedIndex ?? 0;
  const pick = palette?.setHighlightedIndex;
  useEffect(() => { if (pick && shown > 0 && picked < 0) pick(0); }, [pick, shown, picked]);
  return null;
}

function usePointerMoved(isOpen: boolean) {
  const moved = useRef(false);
  useEffect(() => { if (isOpen) moved.current = false; }, [isOpen]);
  return {
    onPointerMove: (e: PointerEvent) => {
      if (moved.current || (e.movementX === 0 && e.movementY === 0)) return;
      moved.current = true;
      e.target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    },
    onMouseOverCapture: (e: SyntheticEvent) => { if (!moved.current) e.stopPropagation(); },
  };
}

function PaletteRow({ item }: { item: PaletteItem }) {
  const t = useT();
  const { kind, about, act, icon } = item.auxiliaryData;
  return (
    <span className="palette-row">
      <span className="palette-icon" aria-hidden="true"><NavIcon name={icon} /></span>
      <span className={kind === 'chat' || kind === 'skills' ? 'palette-code' : 'palette-label'}>{item.label}</span>
      <Text type="supporting" color="secondary" maxLines={1}>{about}</Text>
      <span className="palette-act"><Text type="supporting" color="secondary">{actLabel(t, act)}</Text><Kbd keys="enter" /></span>
    </span>
  );
}

interface PaletteProps { state: State; project: Project | undefined; onPlace: () => void; notify: (text: string) => void }
export function Palette({ state, project, onPlace, notify }: PaletteProps) {
  const t = useT();
  const [isOpen, setOpen] = useState(false);
  const [chatDeps, setChatDeps] = useState<SlashDeps | null>(null);
  const open = useCallback(() => { setChatDeps(offeredChat()); setOpen(true); }, []);
  usePaletteKeys(open);
  useEffect(() => setPaletteOpener(open), [open]);
  const chat = useChatCommands(isOpen ? chatDeps : null, isOpen);
  const local = useLocal(state, project, chat);
  const talks = useConversationSearch(t, state, project);
  const { source, shownItem } = useSource(t, state, talks, local);
  const pointer = usePointerMoved(isOpen);
  const choose = (value: string) => {
    setOpen(false);
    const item = shownItem(value);
    const act = local.actions.get(value);
    if (item) remember({ id: item.id, label: item.label, about: item.auxiliaryData.about, kind: item.auxiliaryData.kind, act: item.auxiliaryData.act, icon: item.auxiliaryData.icon });
    if (act) { if (item?.auxiliaryData.act === 'open') onPlace(); act(); return; }
    if (openFound(value, project?.id, notify)) onPlace();
  };
  return (
    <CommandPalette
      isOpen={isOpen} onOpenChange={setOpen} searchSource={source} width={PALETTE_WIDTH} maxHeight={PALETTE_HEIGHT} label={t.palette.label}
      className="palette-dialog" {...pointer}
      input={<><FirstPicked /><CommandPaletteInput placeholder={t.palette.placeholder} label={t.palette.label} /></>}
      emptySearchText={t.chat.nothingFound}
      onValueChange={choose}
      renderItem={(item) => <PaletteRow item={item} />}
    />
  );
}
