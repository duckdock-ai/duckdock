import { Fragment, useCallback, useEffect, useMemo, useState, type Dispatch, type DragEvent, type MouseEvent, type ReactNode, type SetStateAction } from 'react';
import { diffLines } from '../platform/diffLines';
import { More } from '../platform/More';
import { PageTitle } from './PageTitle';
import { AreaRecords, PageProps, schemaOfArea } from './PageRecords';
import { PageIcon } from './PageIcon';
import { ask } from '../platform/confirm';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, type Project } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { KnowledgeEditor, type Mentions } from './KnowledgeEditor';
import { KnowledgeGraph } from './KnowledgeGraph';
import { KnowledgeHome } from './KnowledgeHome';
import { DiagramView } from './Diagram';
import { linkTarget, linkedPages, pageLink } from '../../../server/src/knowledge/links.shared';
import { useKnowledge, type Draft, type Entry, type Kind, type Knowledge } from './useKnowledge';
import { NavIcon } from '../platform/icons';
import { SourceLine, sourceText } from './PageSource';
import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';
import { pointMark } from '../platform/AgentPointer';
import { fieldMark, ReplayNote, saveMark, typedOf, typedText } from '../platform/drafts';
import { usePageReplay, type PageReplay } from './pageReplay';
import { ReturnPage } from './ReturnPage';

const PAGE_MENU_HEIGHT = 480;
const MENTIONS_SHOWN = 8;
interface Version { version: number; title: string; body: string; author: string; ts: number; source: ShownSource }
type Mode = 'read' | 'history';
interface View { graph: boolean; mode: Mode; picked: number | null }
const TEXT: View = { graph: false, mode: 'read', picked: null };
type SetView = Dispatch<SetStateAction<View>>;
const BURST_MS = 300_000;
const RECENT = 4;
const MOVE_TARGETS = 40;
const DRAG_PAGE = 'application/duckdock-page';
const MAX_DEPTH = 8;
const TREE_INDENT = 6;
const TREE_LEVEL_INDENT = 14;

const KINDS: Kind[] = ['plan', 'decision', 'standard', 'gotcha', 'note', 'diagram'];
const KIND_ORDER: Record<Kind, number> = { plan: 0, decision: 1, standard: 1, gotcha: 1, note: 1, diagram: 1, area: 2 };


const parentOf = (all: Entry[], entry: Entry): Entry | undefined => { const id = entry.parent_id; return id ? all.find((x) => x.id === id) : undefined; };
const isUnder = (all: Entry[], pageId: string, of: string): boolean => { for (let at = all.find((x) => x.id === pageId); at; at = parentOf(all, at)) if (at.id === of) return true; return false; };
function trailOf(all: Entry[], page: Entry | undefined): Entry[] {
  const trail: Entry[] = [];
  for (let at = page?.parent_id ? all.find((e) => e.id === page.parent_id) : undefined; at && trail.length < MAX_DEPTH; at = parentOf(all, at)) trail.unshift(at);
  return trail;
}
const who = (t: Dict, author: string) => (author === 'operator' ? t.chat.you : author);
const opener = (k: Knowledge) => (id: string) => { const e = k.all.find((x) => x.id === id); if (e) k.open(e); };

type PageActions = ReturnType<typeof usePageActions>;
function usePageActions(k: Knowledge, project: Project, notify: (m: string) => void, showHistory: () => void) {
  const t = useT();
  const [focusTitle, setFocusTitle] = useState<string | null>(null);
  const { load, open, post } = k;
  const place = (pageId: string, change: { parent_id?: string | null; position?: number; pinned?: boolean; icon?: string }) => api(`/memory/${pageId}/place`, 'PATCH', change).then(load).catch((e) => notify(e.message));
  const start = async (kind: Kind, parent: string | null) => {
    try { const made = await post({ kind, title: kind === 'plan' ? t.memory.planTitle : t.memory.untitled, body: '', ...(parent ? { parent_id: parent } : {}) }); await load(); if (made) { open(made); setFocusTitle(made.id); } }
    catch (e) { notify(e instanceof Error ? e.message : String(e)); }
  };
  const remove = async (e: Entry) => {
    if (!await ask(t.memory.removeConfirm(e.title), t.common.delete)) return;
    api(`/memory/${e.id}`, 'DELETE').then(() => { if (k.draft?.id === e.id) k.close(); return load(); }).catch((err) => notify(err.message));
  };
  const confirm = (e: Entry) => api(`/memory/${e.id}/confirm`, 'POST').then(load).catch((err) => notify(err.message));
  const discard = async (e: Entry) => {
    if (!await ask(t.memory.discardAsk(e.title), t.memory.discard)) return;
    api<{ page: Entry | null }>(`/memory/${e.id}/discard`, 'POST').then((done) => { if (!done.page && k.draft?.id === e.id) k.close(); return load(); }).catch((err) => notify(err.message));
  };
  const copyLink = (e: Entry) => { void navigator.clipboard.writeText(`[${e.title}](${pageLink(project.id, e.id)})`).then(() => notify(t.memory.linkCopied)); };
  const duplicate = async (e: Entry) => {
    try { const made = await post({ kind: e.kind === 'plan' ? 'note' : e.kind, title: t.memory.copyOf(e.title), body: e.body, ...(e.parent_id ? { parent_id: e.parent_id } : {}) }); await load(); if (made) open(made); }
    catch (err) { notify(err instanceof Error ? err.message : String(err)); }
  };
  const setStatus = (e: Entry, status: Entry['status']) => post({ id: e.id, kind: e.kind, title: e.title, body: e.body, base_version: e.version, status }).then(load).catch((err) => notify(err.message));
  const rename = (e: Entry) => { open(e); setFocusTitle(e.id); };
  const history = (e: Entry) => { open(e); showHistory(); };
  return { focusTitle, clearFocus: () => setFocusTitle(null), place, start, remove, confirm, discard, copyLink, duplicate, setStatus, rename, history };
}

function moveMenu(e: Entry, all: Entry[], a: PageActions, t: Dict) {
  const targets = all.filter((x) => x.id !== e.id && x.id !== e.parent_id && !isUnder(all, x.id, e.id)).slice(0, MOVE_TARGETS);
  if (!e.parent_id && !targets.length) return [];
  return [{ icon: <NavIcon name="move" />, label: t.memory.moveTo, items: [
    ...(e.parent_id ? [{ label: t.memory.moveTop, onClick: () => void a.place(e.id, { parent_id: null }) }, { type: 'divider' as const }] : []),
    ...targets.map((x) => ({ label: x.title, onClick: () => void a.place(e.id, { parent_id: x.id }) })),
  ] }];
}
function pageMenu(e: Entry, all: Entry[], a: PageActions, t: Dict) {
  const when = new Date(e.updated).toLocaleString(t.time.locale, { dateStyle: 'medium', timeStyle: 'short' });
  return [
    { type: 'section' as const, title: t.memory.groups[e.kind], items: [{ icon: <NavIcon name="star" />, label: e.pinned ? t.memory.unpin : t.memory.pin, onClick: () => void a.place(e.id, { pinned: !e.pinned }) }] },
    { type: 'divider' as const },
    { icon: <NavIcon name="link" />, label: t.memory.copyLink, onClick: () => a.copyLink(e) },
    { icon: <NavIcon name="copy" />, label: t.memory.duplicate, onClick: () => void a.duplicate(e) },
    { icon: <NavIcon name="edit" />, label: t.chat.rename, onClick: () => a.rename(e) },
    { icon: <NavIcon name="plus" />, label: t.memory.addInside, onClick: () => void a.start('note', e.id) },
    ...moveMenu(e, all, a, t),
    ...(e.kind !== 'plan' ? [{ icon: <NavIcon name="archive" />, label: e.status === 'obsolete' ? t.memory.markActive : t.memory.markObsolete, onClick: () => void a.setStatus(e, e.status === 'obsolete' ? 'active' : 'obsolete') }] : []),
    { icon: <NavIcon name="trash" />, label: t.common.delete, variant: 'destructive' as const, onClick: () => void a.remove(e) },
    { type: 'divider' as const },
    { icon: <NavIcon name="history" />, label: t.memory.lastEdited, description: `${who(t, e.author)} · ${when}`, onClick: () => a.history(e) },
  ];
}

function PageTree({ k, actions, graph, onGraph }: { k: Knowledge; actions: PageActions; graph: boolean; onGraph: () => void }) {
  const t = useT();
  const { all, draft, flash, open } = k;
  const { place, start } = actions;
  const [query, setQuery] = useState('');
  const [menuRow, setMenuRow] = useState<string | null>(null);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const hasPlan = all.some((e) => e.kind === 'plan');
  const ids = new Set(all.map((e) => e.id));
  const childrenOf = (parent: string | null) => all.filter((e) => (e.parent_id && ids.has(e.parent_id) ? e.parent_id : null) === parent).sort((x, y) => KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.position - y.position);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? all.filter((e) => { const hay = `${e.title}\n${e.body}`.toLowerCase(); return words.every((w) => hay.includes(w)); }) : null;
  const pinned = all.filter((e) => e.pinned);
  const recent = all.filter((e) => e.kind !== 'area').sort((x, y) => y.updated - x.updated).slice(0, RECENT);
  const drop = (e: DragEvent, parent: string | null) => {
    e.preventDefault(); e.stopPropagation();
    const pageId = e.dataTransfer.getData(DRAG_PAGE);
    if (pageId && pageId !== parent) void place(pageId, { parent_id: parent });
  };
  const toggle = (pageId: string) => setFolded((f) => { const next = new Set(f); if (next.has(pageId)) next.delete(pageId); else next.add(pageId); return next; });
  const rowActions = (e: Entry, rowId: string, inTree: boolean) => (
    <span className="tree-actions">
      <button aria-label={e.pinned ? t.memory.unpin : t.memory.pin} title={e.pinned ? t.memory.unpin : t.memory.pin} onClick={() => void place(e.id, { pinned: !e.pinned })}>{e.pinned ? '★' : '☆'}</button>
      {inTree && <button aria-label={t.memory.addInside} title={t.memory.addInside} onClick={() => { setFolded((f) => { const next = new Set(f); next.delete(e.id); return next; }); void start('note', e.id); }}>+</button>}
      {menuRow === rowId && <More label={t.memory.actions} alignment="start" menuWidth={250} menuMaxHeight={PAGE_MENU_HEIGHT} items={pageMenu(e, all, actions, t)} />}
    </span>
  );
  const row = (e: Entry, depth: number, inTree: boolean) => {
    const kids = inTree ? childrenOf(e.id) : [];
    const rowId = `${inTree ? 't' : 'f'}${e.id}`;
    return (
      <div
        key={rowId} className={`tree-row${draft?.id === e.id ? ' active' : ''}${inTree && e.kind === 'area' ? ' area' : ''}`} style={{ paddingInlineStart: TREE_INDENT + depth * TREE_LEVEL_INDENT }}
        onMouseEnter={() => { if (!document.querySelector('.tree-actions [aria-expanded="true"]')) setMenuRow(rowId); }}
        draggable={inTree} onDragStart={(ev) => { ev.dataTransfer.setData(DRAG_PAGE, e.id); ev.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={inTree ? (ev) => ev.preventDefault() : undefined} onDrop={inTree ? (ev) => drop(ev, e.id) : undefined}
      >
        {inTree && (kids.length
          ? <button className="tree-fold" aria-label={folded.has(e.id) ? t.memory.unfold : t.memory.fold} aria-expanded={!folded.has(e.id)} onClick={() => toggle(e.id)}>{folded.has(e.id) ? '▸' : '▾'}</button>
          : <span className="tree-fold" aria-hidden="true">·</span>)}
        <button {...pointMark('page', e.id)} className="tree-open" aria-current={draft?.id === e.id ? 'page' : undefined} onClick={() => open(e)} title={e.title}>
          {e.icon ? <span className="tree-icon" aria-hidden="true">{e.icon}</span> : <span className={`tree-kind kind-${e.kind}`} title={t.memory.groups[e.kind]} />}
          <Text weight="medium" maxLines={1} color={e.status === 'obsolete' ? 'secondary' : undefined}>{e.title}</Text>
        </button>
        {!e.confirmed && <span className="tree-unconfirmed" title={t.memory.unconfirmed} />}
        {flash?.id === e.id && <span className="memory-live" title={t.memory.changedBy(flash.author)} />}
        {rowActions(e, rowId, inTree)}
      </div>
    );
  };
  const tree = (parent: string | null, depth: number): ReactNode => childrenOf(parent).map((e) => (
    <Fragment key={e.id}>
      {row(e, depth, true)}
      {!folded.has(e.id) && depth < MAX_DEPTH && tree(e.id, depth + 1)}
    </Fragment>
  ));
  const flat = (title: string, pages: Entry[]) => (
    <div className="side-section">
      <span className="side-group">{title}</span>
      {pages.map((e) => row(e, 0, false))}
    </div>
  );
  return (
    <nav className="side-list" aria-label={t.memory.title}>
      <div className="side-title"><h1 className="grow"><button type="button" className="home-link" aria-current={draft ? undefined : 'page'} onClick={k.close}>{t.memory.title}</button></h1><Button variant={graph ? 'secondary' : 'ghost'} size="sm" label={t.memory.graph} onClick={onGraph} /></div>
      <input className="tree-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.memory.search} aria-label={t.memory.search} />
      {found ? flat(t.memory.found(found.length), found) : (
        <>
          {pinned.length > 0 && flat(t.memory.favorites, pinned)}
          {recent.length > 0 && flat(t.memory.recents, recent)}
          <div className="side-section" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('side-group')) drop(e, null); }}>
            <span className="side-group">{t.memory.pages}</span>
            {tree(null, 0)}
            <DropdownMenu
              button={{ label: `+ ${t.memory.newPage}`, variant: 'ghost', size: 'sm' }} hasChevron={false} alignment="start" menuWidth={220}
              items={[...KINDS.filter((kind) => kind !== 'plan' || !hasPlan).map((kind) => ({ label: t.memory.add[kind], onClick: () => void start(kind, null) })), { type: 'divider' as const }, { label: t.memory.add.area, description: t.memory.areaHint, onClick: () => void start('area', null) }]}
            />
          </div>
        </>
      )}
    </nav>
  );
}

function useVersions(page: Entry | undefined, view: View, setView: SetView, notify: (m: string) => void) {
  const [versions, setVersions] = useState<Version[]>([]);
  const looking = view.mode === 'history', id = page?.id, version = page?.version;
  useEffect(() => {
    if (!looking || !id) return;
    api<Version[]>(`/memory/${id}/versions`).then((v) => { setVersions(v); setView((s) => ({ ...s, picked: s.picked ?? v[0]?.version ?? null })); }).catch((e) => notify(e.message));
  }, [looking, id, version, setView, notify]);
  const listed = useMemo(() => versions.filter((v, i) => { const newer = versions[i - 1]; return !newer || newer.author !== v.author || newer.ts - v.ts > BURST_MS; }), [versions]);
  const shown = listed.find((v) => v.version === view.picked) ?? listed[0];
  const previous = shown && listed[listed.indexOf(shown) + 1];
  const changes = useMemo(() => (shown ? diffLines(previous?.body ?? '', shown.body) : []), [shown, previous]);
  return { listed, shown, changes };
}

function PageHistory({ k, projectId, versions, onPick, notify }: { k: Knowledge; projectId: string; versions: ReturnType<typeof useVersions>; onPick: (version: number) => void; notify: (m: string) => void }) {
  const t = useT();
  const { current } = k;
  const { listed, shown, changes } = versions;
  const restore = (v: Version) => current && k.post({ id: current.id, kind: current.kind, title: v.title, body: v.body, base_version: current.version }).then((saved) => { if (saved) k.open(saved); return k.load(); }).catch((e) => notify(e.message));
  return (
    <div className="memory-history">
      <ol>
        {listed.map((v) => (
          <li key={v.version}>
            <button className={v.version === shown?.version ? 'active' : ''} onClick={() => onPick(v.version)}>
              <Text weight="medium">{t.memory.version(v.version)}</Text>
              <Text type="supporting" color="secondary">{sourceText(t, v.source)} · {new Date(v.ts).toLocaleString(t.time.locale, { dateStyle: 'short', timeStyle: 'short' })}</Text>
            </button>
          </li>
        ))}
      </ol>
      <div className="memory-diff">
        {shown && (
          <div className="row memory-diff-head">
            <Text type="supporting" color="secondary"><SourceLine projectId={projectId} source={shown.source} notify={notify} /></Text>
            <span className="spacer" />
            {current && shown.version !== current.version && <Button size="sm" label={t.memory.restore} onClick={() => void restore(shown)} />}
          </div>
        )}
        <pre>{changes.map((c, i) => <span key={i} className={c.sign === '+' ? 'add' : c.sign === '-' ? 'del' : ''}>{c.sign} {c.text}{'\n'}</span>)}</pre>
      </div>
    </div>
  );
}

function PageBar({ k, actions, mode, onMode }: { k: Knowledge; actions: PageActions; mode: Mode; onMode: (mode: Mode) => void }) {
  const t = useT();
  const { all, current, conflict, saving, typing } = k;
  return (
    <div className="page-bar">
      <nav className="crumbs" aria-label={t.memory.path}>
        {trailOf(all, current).map((e) => <Fragment key={e.id}><button onClick={() => k.open(e)}>{e.title}</button><span aria-hidden="true">/</span></Fragment>)}
      </nav>
      <span {...saveMark()}><Text type="supporting" color="secondary">{conflict ? '' : saving || typing ? t.memory.saving : t.memory.savedState}</Text></span>
      {current && <Button variant="ghost" size="sm" label={mode === 'history' ? t.memory.backToText : t.memory.history(current.version)} onClick={() => onMode(mode === 'history' ? 'read' : 'history')} />}
      {current && <More label={t.memory.actions} alignment="end" menuWidth={250} menuMaxHeight={PAGE_MENU_HEIGHT} items={pageMenu(current, all, actions, t)} />}
    </div>
  );
}

interface PageHeadProps { k: Knowledge; draft: Draft; actions: PageActions; projectId: string; replay: PageReplay | null; onOpenTask: (id: string) => void; notify: (m: string) => void }
function PageHead({ k, draft, actions, projectId, replay, onOpenTask, notify }: PageHeadProps) {
  const t = useT();
  const { current } = k;
  const source = current?.source;
  const fromTask = current?.task_id && current.task_id !== source?.task?.id ? current.task_id : null;
  return (
    <header className="page-head">
      {current && <PageIcon icon={current.icon} onPick={(icon) => { void actions.place(current.id, { icon }); }} />}
      <PageTitle mark={fieldMark('title')} value={typedText(typedOf(replay), 'title') ?? draft.title} placeholder={t.memory.untitled} label={t.memory.titleLabel} onChange={(title) => { if (!replay) k.edit({ title }); }} focus={actions.focusTitle === draft.id} onFocused={actions.clearFocus} />
      {current && (
        <div className="row page-meta">
          <Text type="supporting" color="secondary">
            {t.memory.groups[current.kind]} · {source ? null : `${t.memory.by(who(t, current.author))} · `}{new Date(current.updated).toLocaleString(t.time.locale, { dateStyle: 'medium', timeStyle: 'short' })}
          </Text>
          {source && <Text type="supporting" color="secondary"><SourceLine projectId={projectId} source={source} notify={notify} /></Text>}
          {current.status === 'obsolete' && <Badge label={t.memory.obsolete} />}
          {!current.confirmed && (
            <span className="unconfirmed" title={t.memory.unconfirmedHint}>
              <Badge label={t.memory.unconfirmed} />
              <Button variant="secondary" size="sm" label={t.memory.confirm} onClick={() => { void actions.confirm(current); }} />
              <ReturnPage projectId={projectId} page={current} notify={notify} />
              <Button variant="ghost" size="sm" label={t.memory.discard} tooltip={t.memory.discardHint} onClick={() => { void actions.discard(current); }} />
            </span>
          )}
          {fromTask && <Button variant="ghost" size="sm" label={t.memory.fromTask} onClick={() => onOpenTask(fromTask)} />}
        </div>
      )}
    </header>
  );
}

function PageText({ k, draft, project, typed, notify }: { k: Knowledge; draft: Draft; project: Project; typed: string | undefined; notify: (m: string) => void }) {
  const t = useT();
  const { all, current } = k;
  const mentions: Mentions = {
    find: (query) => all.filter((e) => e.id !== current?.id && e.status === 'active' && e.title.toLowerCase().includes(query.toLowerCase())).slice(0, MENTIONS_SHOWN).map((e) => ({ title: e.title, group: t.memory.groups[e.kind], href: pageLink(project.id, e.id) })),
    create: async (title) => { const made = await k.post({ kind: 'note', title, body: '', ...(current?.parent_id ? { parent_id: current.parent_id } : {}) }).catch(() => null); await k.load(); return made ? { title: made.title, group: '', href: pageLink(project.id, made.id) } : null; },
  };
  const followLink = (ev: MouseEvent<HTMLElement>) => {
    const a = (ev.target as HTMLElement).closest('a');
    const target = a && linkTarget(a.getAttribute('href') ?? '');
    const entry = target ? all.find((e) => e.id === target) : undefined;
    if (!entry) return;
    ev.preventDefault(); ev.stopPropagation();
    if (ev.type === 'mousedown' && ev.button === 0) k.open(entry);
  };
  return (
    <div className="page-body" {...fieldMark('body')} onMouseDownCapture={followLink} onClickCapture={followLink}>
      <KnowledgeEditor key={draft.id} mentions={mentions} notify={notify} value={typed ?? draft.body} onChange={(body) => { if (typed === undefined) k.edit({ body }); }} onDirty={k.setTyping} />
    </div>
  );
}

function PageFoot({ k, notify }: { k: Knowledge; notify: (m: string) => void }) {
  const t = useT();
  const { all, current } = k;
  const backlinks = current ? all.filter((e) => e.id !== current.id && linkedPages(e.body).includes(current.id)) : [];
  return (
    <>
      {current?.kind === 'area' && <AreaRecords key={current.id} area={current} pages={all} onOpen={opener(k)} onChanged={() => { void k.load(); }} notify={notify} />}
      {backlinks.length > 0 && (
        <div className="backlinks">
          <Text type="label" color="secondary">{t.memory.linkedFrom}</Text>
          {backlinks.map((e) => <button key={e.id} onClick={() => k.open(e)}>{e.title}</button>)}
        </div>
      )}
    </>
  );
}

interface OpenPageProps { k: Knowledge; draft: Draft; project: Project; actions: PageActions; view: View; setView: SetView; versions: ReturnType<typeof useVersions>; onOpenTask: (id: string) => void; notify: (m: string) => void }
function OpenPage({ k, draft, project, actions, view, setView, versions, onOpenTask, notify }: OpenPageProps) {
  const t = useT();
  const { all, current, flash, conflict } = k;
  const history = view.mode === 'history';
  const drawn = draft.kind === 'diagram';
  const parentOf = current ? all.find((e) => e.id === current.parent_id) : undefined;
  const recordOf = parentOf?.kind === 'area' && schemaOfArea(parentOf).length ? parentOf : undefined;
  const replay = usePageReplay(current?.id);
  return (
    <>
      <ReplayNote replay={replay} notify={notify} />
      <div className="page-top" data-kind={draft.kind}>
        <PageBar k={k} actions={actions} mode={view.mode} onMode={(mode) => setView((v) => ({ ...v, mode }))} />
        <PageHead k={k} draft={draft} actions={actions} projectId={project.id} replay={replay} onOpenTask={onOpenTask} notify={notify} />
      </div>
      {current && recordOf && <PageProps page={current} schema={schemaOfArea(recordOf)} onChanged={() => { void k.load(); }} notify={notify} />}
      {flash && current && flash.id === current.id && <div className="memory-note live">{t.memory.changedBy(flash.author)}</div>}
      {conflict && (
        <div className="memory-note warn">
          <Text>{t.memory.conflict(conflict.author)}</Text>
          <div className="row">
            <Button size="sm" label={t.memory.takeTheirs} onClick={() => k.open(conflict)} />
            <Button size="sm" variant="ghost" label={t.memory.keepMine} onClick={() => void k.persist({ ...draft, base: conflict.version }, true)} />
          </div>
        </div>
      )}
      {history && <PageHistory k={k} projectId={project.id} versions={versions} onPick={(picked) => setView((v) => ({ ...v, picked }))} notify={notify} />}
      {!history && current && drawn && <DiagramView page={current} notify={notify} onChanged={async () => { const list = await api<Entry[]>(`/projects/${project.id}/memory`); await k.load(); const fresh = list.find((e) => e.id === current.id); if (fresh) k.open(fresh); }} />}
      {!history && !drawn && draft.id && <PageText k={k} draft={draft} project={project} typed={typedText(typedOf(replay), 'body')} notify={notify} />}
      {!history && <PageFoot k={k} notify={notify} />}
    </>
  );
}

export function MemoryPage({ project, onOpenTask, notify }: { project: Project; onOpenTask: (id: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const [view, setView] = useState<View>(TEXT);
  const showText = useCallback(() => setView(TEXT), []);
  const k = useKnowledge(project, notify, showText);
  const versions = useVersions(k.current, view, setView, notify);
  const actions = usePageActions(k, project, notify, () => setView((v) => ({ ...v, mode: 'history' })));
  const { draft } = k;
  return (
    <div className="settings-page">
      <div className="split settings">
        <PageTree k={k} actions={actions} graph={view.graph} onGraph={() => setView((v) => ({ ...v, graph: !v.graph }))} />
        <div className="page-content">
          {!draft && !view.graph && <KnowledgeHome projectId={project.id} pages={k.all} onOpen={opener(k)} onStart={(kind) => void actions.start(kind, null)} notify={notify} />}
          {view.graph && <KnowledgeGraph pages={k.all} current={draft?.id ?? null} onOpen={opener(k)} labels={t.memory.graphLabels} />}
          {draft && !view.graph && <OpenPage k={k} draft={draft} project={project} actions={actions} view={view} setView={setView} versions={versions} onOpenTask={onOpenTask} notify={notify} />}
        </div>
      </div>
    </div>
  );
}
