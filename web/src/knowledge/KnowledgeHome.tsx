import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Text } from '@astryxdesign/core/Text';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { RecordTable, type Column, type TableSort } from '../platform/RecordTable';
import { SearchIndex, SearchProblems, useIndexStatus } from './SearchIndex';
import { KnowledgeDocuments } from './KnowledgeDocuments';
import type { Entry, Kind } from './useKnowledge';

const CARD_ICONS: Record<Kind, IconName> = { note: 'memory', decision: 'stepCheck', standard: 'stepReview', gotcha: 'stepCheck', diagram: 'pipelines', area: 'board', plan: 'star' };
const CARD_KINDS: Kind[] = ['note', 'decision', 'standard', 'gotcha', 'diagram', 'area', 'plan'];
const ALL = '';
const byTitle = (a: Entry, b: Entry) => a.title.localeCompare(b.title);
const who = (t: Dict, author: string) => (author === 'operator' ? t.chat.you : author);

interface Props { projectId: string; pages: Entry[]; onOpen: (id: string) => void; onStart: (kind: Kind) => void; onGraph: () => void; notify: (m: string) => void }

function Chips({ label, value, options, onPick }: { label: string; value: string; options: { value: string; label: string }[]; onPick: (value: string) => void }) {
  return (
    <div className="home-chips" role="group" aria-label={label}>
      <span className="home-chips-label">{label}</span>
      {options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onPick(o.value)}>{o.label}</button>)}
    </div>
  );
}

function useFound(pages: Entry[], query: string, kind: string, author: string) {
  return useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return pages.filter((e) => {
      if (kind && e.kind !== kind) return false;
      if (author && e.author !== author) return false;
      const hay = `${e.title}\n${e.body}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [pages, query, kind, author]);
}

export function KnowledgeHome({ projectId, pages, onOpen, onStart, onGraph, notify }: Props) {
  const t = useT();
  const words = t.memory.home;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState(ALL);
  const [author, setAuthor] = useState(ALL);
  const [sort, setSort] = useState<TableSort>({ sort: 'updated', desc: true });
  const found = useFound(pages, query, kind, author);
  const status = useIndexStatus(projectId);
  const filtered = Boolean(query.trim() || kind || author);
  const authors = [...new Set(pages.map((e) => e.author))];
  const kinds = CARD_KINDS.filter((x) => pages.some((e) => e.kind === x));
  const cards = CARD_KINDS.filter((x) => x !== 'plan' || !pages.some((e) => e.kind === 'plan'));
  const columns = useMemo((): Column<Entry>[] => {
    const parentOf = (e: Entry) => pages.find((x) => x.id === e.parent_id)?.title ?? '';
    return [
      { id: 'title', name: words.columns.title, key: (e) => e.title.toLowerCase(), cell: (e) => <span className="home-title">{e.icon ? <span aria-hidden="true">{e.icon}</span> : <span className={`tree-kind kind-${e.kind}`} />}<span>{e.title}</span></span> },
      { id: 'kind', name: words.columns.kind, dim: true, key: (e) => e.kind, cell: (e) => t.memory.groups[e.kind] },
      { id: 'place', name: words.columns.place, dim: true, key: parentOf, cell: parentOf },
      { id: 'author', name: words.columns.author, dim: true, key: (e) => e.author, cell: (e) => who(t, e.author) },
      { id: 'updated', name: words.columns.updated, dim: true, key: (e) => e.updated, cell: (e) => new Date(e.updated).toLocaleDateString(t.time.locale, { dateStyle: 'medium' }) },
    ];
  }, [pages, t, words]);
  const clear = () => { setQuery(''); setKind(ALL); setAuthor(ALL); };
  return (
    <div className="knowledge-home">
      <header>
        <div className="row"><h1 className="grow">{t.memory.title}</h1>{status && <SearchIndex status={status} />}<span className="home-graph"><Button variant="ghost" size="sm" label={t.memory.graph} onClick={onGraph} /></span>{pages.length > 0 && <DropdownMenu button={{ label: words.add, variant: 'secondary', size: 'sm' }} alignment="end" menuWidth={240} items={cards.map((x) => ({ icon: <NavIcon name={CARD_ICONS[x]} />, label: t.memory.add[x], description: words.cards[x], onClick: () => onStart(x) }))} />}</div>
        <Text color="secondary">{t.memory.empty}</Text>
      </header>
      {status && <SearchProblems status={status} />}
      {pages.length === 0 && <div className="home-cards">
        {cards.map((x) => (
          <button type="button" key={x} className="start-card" onClick={() => onStart(x)}>
            <NavIcon name={CARD_ICONS[x]} />
            <b>{t.memory.add[x]}</b>
            <small>{words.cards[x]}</small>
          </button>
        ))}
      </div>}
      {pages.length > 0 && (
        <>
          <input className="tree-search home-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={words.search} aria-label={words.search} />
          <div className="row wrap">
            {kinds.length > 1 && <Chips label={words.columns.kind} value={kind} onPick={setKind} options={[{ value: ALL, label: words.all }, ...kinds.map((x) => ({ value: x, label: t.memory.groups[x] }))]} />}
            {authors.length > 1 && <Chips label={words.columns.author} value={author} onPick={setAuthor} options={[{ value: ALL, label: words.all }, ...authors.map((x) => ({ value: x, label: who(t, x) }))]} />}
          </div>
        </>
      )}
      {found.length > 0
        ? <RecordTable rows={found} columns={columns} idOf={(e) => e.id} sort={sort} onSort={setSort} open={null} onOpen={onOpen} none={words.noneTitle} tie={byTitle} />
        : (
          <section className="home-none">
            <span className="flow-icon"><NavIcon name="memory" /></span>
            <b>{filtered ? words.noneTitle : words.emptyTitle}</b>
            <Text color="secondary">{filtered ? words.noneAbout : words.emptyAbout}</Text>
            {filtered && <Button label={words.clear} onClick={clear} />}
          </section>
        )}
      <KnowledgeDocuments projectId={projectId} notify={notify} />
    </div>
  );
}
