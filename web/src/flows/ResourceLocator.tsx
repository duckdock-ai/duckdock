import { useEffect, useState, type ReactNode } from 'react';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { placeOf, TASK_PROJECT } from '../../../server/src/shapes/stepValues.shared';
import { api, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { ServiceIcon } from '../platform/ServiceIcon';
import { Blob, lookOf } from '../agents/Blob';
import type { ResourceKind } from './paramKinds';

export interface Located { value: string; label: string; hint?: string | undefined; icon?: ReactNode }
type Mode = 'list' | 'id' | 'url';
const OPTION_BLOB = 20;
const HINT_CHARS = 90;
const SEARCH_FROM = 6;
const PROJECT_PATH = 'p';
export const THIS_PROJECT = placeOf(TASK_PROJECT);

const ICONS: Record<ResourceKind, IconName> = {
  project: 'folder', pipeline: 'pipelines', agent: 'agents', task: 'board', page: 'memory', view: 'list', agentConnection: 'model',
  serviceConnection: 'link', toolServer: 'tools', trigger: 'history', environment: 'globe', plugin: 'customize',
};
const short = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, HINT_CHARS);
const icon = (kind: ResourceKind) => <NavIcon name={ICONS[kind]} />;

function fromState(kind: ResourceKind, state: State, t: Dict): Located[] | undefined {
  const plain = (value: string, label: string, hint?: string): Located => ({ value, label, hint: short(hint), icon: icon(kind) });
  switch (kind) {
    case 'project': return state.projects.map((p) => plain(p.id, p.name, p.repo_path));
    case 'pipeline': return state.pipelines.map((p) => plain(p.id, p.name, p.purpose));
    case 'agent': return state.agents.map((a) => ({ value: a.id, label: a.name, hint: [a.role, a.runtime].filter(Boolean).join(' · '), icon: <Blob look={lookOf(a)} size={OPTION_BLOB} /> }));
    case 'task': return state.tasks.filter((x) => !x.archived).map((x) => plain(x.id, x.title, t.status[x.status]?.title ?? x.status));
    case 'view': return (state.views ?? []).map((v) => plain(v.id, v.name, v.collection));
    case 'agentConnection': return state.connections.map((c) => plain(c.id, c.name, c.runtime));
    case 'serviceConnection': return state.service_connections.map((c) => { const spec = state.services?.find((s) => s.id === c.service); return { value: c.id, label: c.name, hint: spec?.name ?? c.service, icon: <ServiceIcon icon={spec?.icon} name={spec?.name ?? c.service} /> }; });
    case 'toolServer': return state.tool_servers.map((s) => plain(s.id, s.name, s.target));
    case 'trigger': return (state.triggers ?? []).map((x) => plain(x.id, x.name, x.cron));
    case 'environment': return (state.environments ?? []).map((x) => plain(x.id, x.name, x.url));
    case 'plugin': return (state.plugins ?? []).map((x) => plain(x.id, x.name, x.about));
    case 'page': return undefined;
    default: { const never: never = kind; return never; }
  }
}

interface Page { id: string; title: string; body: string; status: string }
function usePages(projectId: string | undefined, wanted: boolean): Located[] | null {
  const [pages, setPages] = useState<{ of: string; list: Located[] } | null>(null);
  useEffect(() => {
    if (!wanted || !projectId) return undefined;
    let alive = true;
    api<Page[]>(`/projects/${projectId}/memory`)
      .then((list) => { if (alive) setPages({ of: projectId, list: list.filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: p.title, hint: short(p.body), icon: icon('page') })) }); })
      .catch(() => { if (alive) setPages({ of: projectId, list: [] }); });
    return () => { alive = false; };
  }, [projectId, wanted]);
  return pages && pages.of === projectId ? pages.list : null;
}

export function useLocated(kind: ResourceKind, state: State, projectId: string | undefined): Located[] | null {
  const t = useT();
  const pages = usePages(projectId, kind === 'page');
  return kind === 'page' ? pages : fromState(kind, state, t) ?? [];
}

function idFromUrl(kind: ResourceKind, text: string): string | undefined {
  let url: URL;
  try { url = new URL(text.trim(), window.location.origin); } catch { return undefined; }
  const query = url.searchParams;
  const [, scope, project, view] = url.pathname.split('/');
  if (kind === 'project') return scope === PROJECT_PATH && project ? decodeURIComponent(project) : undefined;
  if (kind === 'task') return query.get('task') ?? undefined;
  if (kind === 'page') return query.get('page') ?? undefined;
  if (kind === 'pipeline' && view === 'pipelines') return query.get('id') ?? undefined;
  if (kind === 'agent' && view === 'agents') return query.get('id') ?? undefined;
  return undefined;
}
const URL_KINDS: ResourceKind[] = ['project', 'task', 'page', 'pipeline', 'agent'];

interface Props { label: string; kind?: ResourceKind | undefined; options: Located[] | null; value: string; onChange: (value: string) => void; failed?: string | undefined; placeholder?: string | undefined }

function modeOf(value: string, options: Located[] | null, first: Located | undefined): Mode {
  if (!value || value === first?.value || !options || options.some((o) => o.value === value)) return 'list';
  return 'id';
}

function LocatorNote({ mode, value, known, listed, unread, failed }: { mode: Mode; value: string; known: Located | undefined; listed: boolean; unread: boolean; failed: string | undefined }) {
  const words = useT().flow.locator;
  const said = [mode !== 'list' && value ? (known ? words.found(known.label) : listed ? words.notFound : '') : '', unread ? words.urlUnread : '', failed ?? ''].filter(Boolean);
  return <>{said.map((text) => <Text key={text} type="supporting" color="secondary">{text}</Text>)}</>;
}

const modesOf = (words: Dict['flow']['locator'], kind: ResourceKind | undefined): { value: Mode; label: string }[] => [{ value: 'list', label: words.fromList }, { value: 'id', label: words.byId }, ...(kind && URL_KINDS.includes(kind) ? [{ value: 'url' as const, label: words.byUrl }] : [])];
const offered = (listed: Located[]) => listed.map((o) => ({ value: o.value, label: o.label, ...(o.hint ? { description: o.hint } : {}), ...(o.icon ? { icon: o.icon } : {}) }));

export function ResourceLocator({ label, kind, options, value, onChange, failed, placeholder }: Props) {
  const t = useT();
  const words = t.flow.locator;
  const first = kind === 'project' ? { value: THIS_PROJECT, label: words.thisProject, hint: words.thisProjectHint, icon: <NavIcon name="folder" /> } : undefined;
  const [chosen, setMode] = useState<Mode>(() => (failed ? 'id' : modeOf(value, options, first)));
  const mode: Mode = failed && chosen === 'list' ? 'id' : chosen;
  const [pasted, setPasted] = useState('');
  const listed = [...(first ? [first] : []), ...(options ?? [])];
  const known = listed.find((o) => o.value === value);
  const modes = modesOf(words, kind);
  const fromUrl = (text: string) => { setPasted(text); const id = kind ? idFromUrl(kind, text) : undefined; if (id) onChange(id); };
  return (
    <div className="locator">
      <span className="locator-row">
        <span className="locator-mode">
          <Selector size="md" label={words.mode(label)} isLabelHidden value={mode} options={modes} onChange={(v) => { const next = modes.find((m) => m.value === v)?.value; if (next) setMode(next); }} />
        </span>
        <span className="locator-control">
          {mode === 'list' && <Selector label={label} isLabelHidden isLoading={!options && !failed} hasSearch={listed.length > SEARCH_FROM} searchPlaceholder={t.steps.searchList} emptySearchText={t.steps.listEmpty} placeholder={placeholder ?? words.pick} value={known ? value : undefined} options={offered(listed)} onChange={(v) => onChange(v ?? '')} />}
          {mode === 'id' && <TextInput label={label} isLabelHidden placeholder={words.idPlaceholder} value={value} onChange={onChange} />}
          {mode === 'url' && <TextInput label={label} isLabelHidden placeholder={words.urlPlaceholder} value={pasted} onChange={fromUrl} />}
        </span>
      </span>
      <LocatorNote mode={mode} value={value} known={known} listed={!!options} unread={mode === 'url' && !!pasted && !value} failed={failed} />
    </div>
  );
}
