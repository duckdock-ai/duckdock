import { STEP_SECTIONS, type StepSection } from '../../../server/src/shapes/steps.shared';
import { shownNameKey } from '../../../server/src/platform/names.shared';
import { refTo, wordsIn } from '../../../server/src/services/services.shared';
import { partsOf, serviceSpec, stepTypes, type ServiceConnection, type StageKind } from '../platform/api';
import type { Dict } from '../platform/i18n';
import type { IconName } from '../platform/icons';
import { kindText, stepIcon } from './Flow';

export interface PickedStep { kind: StageKind; name?: string; settings?: Record<string, string> }
export type PickView = { type: 'root' } | { type: 'section'; id: StepSection } | { type: 'connection'; id: string };

interface Shown { key: string; label: string; hint: string; alias?: string }
export type PickItem = Shown & (
  | { type: 'section'; id: StepSection; icon: IconName }
  | { type: 'step'; kind: StageKind; section: StepSection | undefined; icon: IconName }
  | { type: 'connection'; connection: ServiceConnection; actions: number; icon: string | undefined }
  | { type: 'action'; picked: PickedStep; group: string; icon: string | undefined }
  | { type: 'custom'; picked: PickedStep; icon: string | undefined }
);
export type PickRow = PickItem | { type: 'label'; key: string; label: string };

const SECTION_ICONS: Record<StepSection, IconName> = { agents: 'agents', people: 'stepHuman', checks: 'stepCheck', git: 'stepMerge', services: 'customize', branching: 'branch', waiting: 'history', pipelines: 'pipelines' };
const SERVICE_STEP = 'service';
const REQUEST_STEP = 'request';

export const isItem = (row: PickRow): row is PickItem => row.type !== 'label';
export const opens = (item: PickItem) => item.type === 'section' || (item.type === 'connection' && item.actions > 0);

const sectionItem = (t: Dict, id: StepSection): PickItem => ({ type: 'section', key: `section:${id}`, id, label: t.canvas.sections[id].label, hint: t.canvas.sections[id].hint, icon: SECTION_ICONS[id] });
const stepItems = (t: Dict): PickItem[] => stepTypes().map((type) => ({ type: 'step', key: `step:${type.id}`, kind: type.id, section: type.section, label: kindText(t, type.id).label, hint: kindText(t, type.id).hint, alias: [t.canvas.sections[type.section].label, kindText(t, type.id).full].join(' '), icon: stepIcon(type.id) }));

const actionCount = (service: string) => partsOf(service).reduce((sum, part) => sum + (part.surface?.actions?.length ?? 0), 0);
const connected = (connection: ServiceConnection) => ({ connection: connection.id, [shownNameKey('connection')]: connection.name });

function connectionItems(t: Dict, connections: ServiceConnection[]): PickItem[] {
  return connections.map((connection) => {
    const spec = serviceSpec(connection.service);
    const actions = actionCount(connection.service);
    return { type: 'connection', key: `connection:${connection.id}`, connection, actions, icon: spec?.icon, label: connection.name, alias: spec?.name ?? connection.service, hint: [spec?.name ?? connection.service, actions ? t.steps.canActions(actions) : t.steps.canRequests].join(' · ') };
  });
}

export function customItem(t: Dict, connection: ServiceConnection): PickItem {
  const spec = serviceSpec(connection.service);
  return { type: 'custom', key: `custom:${connection.id}`, icon: spec?.icon, label: t.canvas.customRequest(connection.name), hint: t.canvas.customRequestHint, picked: { kind: REQUEST_STEP, settings: connected(connection) } };
}

export function actionItems(t: Dict, connection: ServiceConnection): PickItem[] {
  const icon = serviceSpec(connection.service)?.icon;
  return partsOf(connection.service).flatMap((part) => (part.surface?.actions ?? []).map((action): PickItem => {
    const name = wordsIn(action.name, t.lang);
    const group = [part.name, action.group ? wordsIn(action.group, t.lang) : ''].filter(Boolean).join(' · ');
    return { type: 'action', key: `action:${connection.id}:${refTo(part.product, action.id)}`, icon, group, label: name, hint: '', picked: { kind: SERVICE_STEP, name, settings: { ...connected(connection), action: refTo(part.product, action.id) } } };
  }));
}

export function allItems(t: Dict, connections: ServiceConnection[]): PickItem[] {
  return [...stepItems(t), ...connectionItems(t, connections)];
}

export function viewItems(t: Dict, view: PickView, connections: ServiceConnection[]): PickItem[] {
  if (view.type === 'root') return STEP_SECTIONS.filter((id) => stepTypes().some((type) => type.section === id)).map((id) => sectionItem(t, id));
  if (view.type === 'section') {
    const steps = stepItems(t).filter((item) => item.type === 'step' && item.section === view.id);
    return view.id === 'services' ? [...connectionItems(t, connections), ...steps] : steps;
  }
  const connection = connections.find((one) => one.id === view.id);
  return connection ? actionItems(t, connection) : [];
}

const WORD_START = /[\s·:,(«"-]/;
const RANK = { word: 1000, inside: 2000, scattered: 3000, alias: 4000 };
function score(text: string, query: string, loose = true): number {
  const at = text.indexOf(query);
  if (at === 0) return text.length;
  if (at > 0 && WORD_START.test(text[at - 1] ?? '')) return RANK.word + at;
  if (at > 0) return RANK.inside + at;
  if (!loose) return Infinity;
  let from = 0;
  for (const char of query) {
    from = text.indexOf(char, from) + 1;
    if (!from) return Infinity;
  }
  return RANK.scattered + from;
}
export function searched<T extends Shown>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const ranked = items.map((item) => ({ item, rank: Math.min(score(item.label.toLowerCase(), q), score((item.alias ?? '').toLowerCase(), q, false) + RANK.alias) }));
  return ranked.filter((one) => Number.isFinite(one.rank)).sort((a, b) => a.rank - b.rank).map((one) => one.item);
}

export function rowsOf(t: Dict, view: PickView, connections: ServiceConnection[], query: string): PickRow[] {
  const here = viewItems(t, view, connections);
  if (!query.trim()) return grouped(here);
  const found = view.type === 'root' ? searched(allItems(t, connections), query) : searched(here, query);
  if (view.type !== 'section') return view.type === 'connection' ? grouped(found) : found;
  const shown = new Set(found.map((item) => item.key));
  const elsewhere = searched(allItems(t, connections), query).filter((item) => !shown.has(item.key) && !here.some((one) => one.key === item.key));
  return elsewhere.length ? [...found, { type: 'label', key: 'label:elsewhere', label: t.canvas.otherSections }, ...elsewhere] : found;
}

function grouped(items: PickItem[]): PickRow[] {
  const groups = [...new Set(items.map((item) => (item.type === 'action' ? item.group : '')))];
  if (groups.length < 2 && !groups[0]) return items;
  return groups.flatMap((group): PickRow[] => [...(group ? [{ type: 'label' as const, key: `label:${group}`, label: group }] : []), ...items.filter((item) => (item.type === 'action' ? item.group : '') === group)]);
}
