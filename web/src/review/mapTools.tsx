import { Panel, useViewportStore } from '@xyflow/react';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useT } from '../platform/i18n';
import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { areaTitle, groupTitle, isAreaCard, type AreaCard, type AreaWords, type Explained, type MapDiffed, type MapLink } from './projectMap';

export type MapAct = 'find' | 'clear' | 'areas' | 'files' | 'all' | 'changed' | 'path' | 'impact' | 'tour' | 'next' | 'prev';
export const MAP_SHORTCUTS: { key: string; combo: string; act: MapAct }[] = [
  { key: '/', combo: '/', act: 'find' }, { key: 'Escape', combo: 'esc', act: 'clear' },
  { key: '1', combo: '1', act: 'areas' }, { key: '2', combo: '2', act: 'files' }, { key: '3', combo: '3', act: 'all' },
  { key: 'd', combo: 'd', act: 'changed' }, { key: 'p', combo: 'p', act: 'path' }, { key: 'i', combo: 'i', act: 'impact' },
  { key: 't', combo: 't', act: 'tour' }, { key: 'ArrowRight', combo: 'right', act: 'next' }, { key: 'ArrowLeft', combo: 'left', act: 'prev' },
];
const SHOWN_LINKS = 5;
export const CARD_ROOM = 340;
const EDGE_GAP = 16;
const TYPICAL_NODE = 300;
export const cardBeside = (width: number, node: number): boolean => width - CARD_ROOM >= node + EDGE_GAP * 2;
const SHOWN_TESTS = 5;
const SHOWN_AREAS = 4;
const nameOfId = (id: string) => id.slice(id.lastIndexOf('#') + 1) || id;

interface SearchProps { query: string; found: number | null; capped: boolean; onQuery: (query: string) => void; onFirst: () => void; inputId: string }
export function MapSearch({ query, found, capped, onQuery, onFirst, inputId }: SearchProps) {
  const t = useT();
  return (
    <div className="map-search">
      <TextInput label={t.review.mapFind} isLabelHidden size="sm" type="search" startIcon="search" hasClear placeholder={t.review.mapFind} value={query} onChange={onQuery} onEnter={onFirst} containerClassName="map-search-field" controlClassName="map-search-control" htmlName={inputId} />
      {query.trim() && found !== null && <Text type="supporting" color="secondary">{!found ? t.review.mapNoMatch : capped ? t.review.mapFoundMore(found) : t.review.mapFound(found)}</Text>}
    </div>
  );
}

const CHIPS_SHOWN = 4;
export function GroupChips({ groups, focus, onFocus, words }: { groups: string[]; focus: string | null; onFocus: (group: string | null) => void; words: AreaWords }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (groups.length < 2) return null;
  const shown = open ? groups : groups.slice(0, CHIPS_SHOWN).concat(focus && groups.indexOf(focus) >= CHIPS_SHOWN ? [focus] : []);
  const rest = groups.length - shown.length;
  return (
    <span className={`map-groups${open ? ' open' : ''}`} role="group" aria-label={t.review.mapGroups}>
      {shown.map((group) => (
        <button key={group} type="button" className={`map-chip${focus === group ? ' on' : ''}`} aria-pressed={focus === group} title={groupTitle(group, words)} onClick={() => onFocus(focus === group ? null : group)}>{groupTitle(group, words)}</button>
      ))}
      {(rest > 0 || open) && <button type="button" className="map-chip more" aria-expanded={open} onClick={() => setOpen((was) => !was)}>{open ? t.review.chipsLess : `+${rest}`}</button>}
    </span>
  );
}

function Links({ title, links, total, onShow }: { title: string; links: MapLink[]; total: number; onShow: (id: string) => void }) {
  if (!total) return null;
  return (
    <section>
      <Text type="supporting" weight="semibold">{title}</Text>
      <ul>{links.slice(0, SHOWN_LINKS).map((link) => <li key={link.id}><button type="button" className="map-card-link" title={link.where} onClick={() => onShow(link.id)}>{nameOfId(link.id)}</button></li>)}</ul>
    </section>
  );
}

function NodeCard({ card, onShow }: { card: Explained; onShow: (id: string) => void }) {
  const t = useT();
  if (!card.node) return null;
  return (
    <>
      <Text weight="semibold">{nameOfId(card.node.id)}</Text>
      <Text type="supporting" color="secondary">{card.node.where}</Text>
      {card.node.head && <code className="map-card-head">{card.node.head}</code>}
      <Links title={t.review.cardUsedBy(card.used_by_total ?? 0)} links={card.used_by ?? []} total={card.used_by_total ?? 0} onShow={onShow} />
      <Links title={t.review.cardUses(card.uses_total ?? 0)} links={card.uses ?? []} total={card.uses_total ?? 0} onShow={onShow} />
      {!!card.tests?.length && <section><Text type="supporting" weight="semibold">{t.review.cardTests}</Text><ul>{card.tests.slice(0, SHOWN_TESTS).map((test) => <li key={test}><Text type="supporting" color="secondary">{test}</Text></li>)}</ul></section>}
      {card.changed && <Text type="supporting" color="secondary">{t.review.cardChanged(card.changed.commit, card.changed.subject)}</Text>}
    </>
  );
}

function AreaFacts({ card, words }: { card: AreaCard; words: AreaWords }) {
  const t = useT();
  const crossing = (title: string, list: AreaCard['in']) => (list.length ? <section><Text type="supporting" weight="semibold">{title}</Text><ul>{list.slice(0, SHOWN_AREAS).map((one) => <li key={one.area}><Text type="supporting" color="secondary">{`${areaTitle(one.area, words)} · ${one.count}`}</Text></li>)}</ul></section> : null);
  return (
    <>
      <Text weight="semibold">{areaTitle(card.id, words)}</Text>
      <Text type="supporting" color="secondary">{t.review.cardFiles(card.files_total, card.units)}</Text>
      {crossing(t.review.cardInto, card.in)}
      {crossing(t.review.cardOutOf, card.out)}
      {!!card.tests.length && <section><Text type="supporting" weight="semibold">{t.review.cardTests}</Text><ul>{card.tests.slice(0, SHOWN_TESTS).map((test) => <li key={test}><Text type="supporting" color="secondary">{test}</Text></li>)}</ul></section>}
    </>
  );
}

export function PickedCard({ card, words, onShow, onClose, acts }: { card: Explained | AreaCard | null; words: AreaWords; onShow: (id: string) => void; onClose: () => void; acts: ReactNode }) {
  const t = useT();
  const width = useViewportStore((state) => state.width);
  const beside = cardBeside(width, TYPICAL_NODE);
  return (
    <Panel position={beside ? 'top-right' : 'bottom-right'} className={`map-card${beside ? '' : ' below'}`}>
      <button type="button" className="map-card-close" aria-label={t.review.cardClose} title={t.review.cardClose} onClick={onClose}>×</button>
      {!card && <Text type="supporting" color="secondary">{t.review.cardReading}</Text>}
      {card && (isAreaCard(card) ? <AreaFacts card={card} words={words} /> : <NodeCard card={card} onShow={onShow} />)}
      {card && <div className="map-card-acts">{acts}</div>}
    </Panel>
  );
}

export function MapKeysHelp() {
  const t = useT();
  return (
    <Panel position="top-left" className="dg-help map-help">
      <Text type="supporting" weight="semibold">{t.review.mapKeysTitle}</Text>
      <dl>{MAP_SHORTCUTS.map((shortcut) => <div key={shortcut.key}><dt><Kbd keys={shortcut.combo} /></dt><dd>{t.review.mapKeys[shortcut.act]}</dd></div>)}</dl>
      <Text type="supporting" weight="semibold">{t.review.mapLines}</Text>
      <span className="map-help-lines"><span className="cc-line mutual">{t.review.lineMutual}</span><span className="cc-line out">{t.review.lineOut}</span><span className="cc-line into">{t.review.lineInto}</span><span className="cc-line thick">{t.review.lineThick}</span></span>
    </Panel>
  );
}

export function CardActs({ isArea, isDeclaration, onPath, onImpact, onDraw }: { isArea: boolean; isDeclaration: boolean; onPath: () => void; onImpact: () => void; onDraw: () => void }) {
  const t = useT();
  return (
    <>
      {!isArea && <Button variant="secondary" size="sm" label={t.review.mapPathFrom} onClick={onPath} />}
      <Button variant="secondary" size="sm" label={t.review.mapImpact} onClick={onImpact} />
      {(isArea || isDeclaration) && <Button variant="secondary" size="sm" label={isArea ? t.review.mapDrawArea : t.review.mapDrawFlow} onClick={onDraw} />}
    </>
  );
}

export function ChangedToggle({ diff, on, onToggle }: { diff: MapDiffed | null; on: boolean; onToggle: () => void }) {
  const t = useT();
  const count = diff?.ids.length ?? 0;
  const title = !diff ? t.review.mapChangedFirst : count ? t.review.mapChangedTitle : t.review.mapChangedNone;
  return <button type="button" className="map-toggle" aria-pressed={on} disabled={!count} title={title} aria-label={title} onClick={onToggle}>{t.review.mapChanged(diff?.files ?? 0)}</button>;
}

export interface LensItem { key: string; label: string; go: string }
export function LensNote({ note, items, chain, onGo, onClose }: { note: string; items: LensItem[]; chain: boolean; onGo: (id: string) => void; onClose: () => void }) {
  const t = useT();
  return (
    <Panel position="top-center" className="map-lens" role="status">
      <Text type="supporting">{note}</Text>
      {items.length > 0 && (
        <ol className={`map-lens-items${chain ? ' chain' : ''}`}>
          {items.map((item) => <li key={item.key}><button type="button" className="map-card-link" title={t.review.mapGoTo} onClick={() => onGo(item.go)}>{item.label}</button></li>)}
        </ol>
      )}
      <button type="button" className="map-card-close" aria-label={t.review.mapLensClose} title={t.review.mapLensClose} onClick={onClose}>×</button>
    </Panel>
  );
}

export function TourBar({ n, total, title, onStep, onExit }: { n: number; total: number; title: string; onStep: (by: number) => void; onExit: () => void }) {
  const t = useT();
  return (
    <Panel position="top-center" className="map-lens tour-bar">
      <Button size="sm" variant="ghost" label={t.review.tourBack} isDisabled={n <= 1} onClick={() => onStep(-1)} />
      <span className="tour-bar-text"><Text type="supporting" color="secondary">{t.review.tourStep(n, total)}</Text><Text weight="semibold">{title}</Text></span>
      <Button size="sm" variant="secondary" label={n >= total ? t.review.tourFinish : t.review.tourNext} onClick={() => (n >= total ? onExit() : onStep(1))} />
    </Panel>
  );
}
