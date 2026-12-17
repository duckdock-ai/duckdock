import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { NavIcon } from './icons';
import { groupPick, withGroup, type Picks } from './pickRange';

export interface TableSort { sort: string; desc: boolean }
export interface Column<T> { id: string; name: string; cell: (row: T) => ReactNode; key?: (row: T) => number | string; numeric?: boolean; dim?: boolean; minor?: boolean; className?: (row: T) => string }

export interface RowGroups<T> { list: { id: string; name: string; mark?: ReactNode; hideEmpty?: boolean }[]; of: (row: T) => string }

interface Props<T> {
  rows: T[]; columns: Column<T>[]; idOf: (row: T) => string;
  sort: TableSort; onSort: (next: TableSort) => void;
  open: string | null; onOpen: (id: string) => void;
   none: string;
   tie: (a: T, b: T) => number;
   arrange?: (sorted: T[]) => T[];
   mark?: (id: string) => Record<string, string>;
   groups?: RowGroups<T>;
   pick?: RowPick<T>;
}
export interface RowPick<T> { picks: Picks; label: (row: T) => string; all: string; group: (name: string) => string }

const headClass = <T,>(c: Column<T>) => [c.numeric ? 'num' : '', c.minor ? 'minor' : ''].filter(Boolean).join(' ') || undefined;

export function RecordTable<T>({ rows, columns, idOf, sort, onSort, open, onOpen, none, tie, arrange, mark, groups, pick }: Props<T>) {
  const [shut, setShut] = useState<string[]>([]);
  const shown = useMemo(() => {
    const key = columns.find((c) => c.id === sort.sort)?.key;
    const sorted = [...rows].sort((a, b) => { const x = key?.(a) ?? 0; const y = key?.(b) ?? 0; return x < y ? -1 : x > y ? 1 : tie(a, b); });
    const ordered = sort.desc ? sorted.reverse() : sorted;
    return arrange ? arrange(ordered) : ordered;
  }, [rows, columns, sort, tie, arrange]);
  const picked = pick?.picks.ids ?? [];
  const ranged = useRef(false);
  const ownOf = (g: string) => (groups ? shown.filter((row) => groups.of(row) === g) : []);
  const order = groups ? groups.list.filter((g) => !shut.includes(g.id)).flatMap((g) => ownOf(g.id).map(idOf)) : shown.map(idOf);
  const span = columns.length + (pick ? 1 : 0);
  const line = (row: T) => {
    const id = idOf(row);
    return (
      <tr key={id} {...mark?.(id)} className={[open === id ? 'open' : '', picked.includes(id) ? 'picked' : ''].filter(Boolean).join(' ')} tabIndex={0} onClick={() => onOpen(id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(id); }}>
        {pick && <td className="pick" onClickCapture={(e) => { ranged.current = e.shiftKey; }} onClick={(e) => e.stopPropagation()}><CheckboxInput label={pick.label(row)} isLabelHidden size="sm" value={picked.includes(id)} onChange={(on) => pick.picks.toggle(order, id, on, ranged.current)} /></td>}
        {columns.map((c) => <td key={c.id} className={[c.numeric ? 'num' : '', c.dim ? 'dim' : '', c.minor ? 'minor' : '', c.className?.(row) ?? ''].filter(Boolean).join(' ') || undefined}>{c.cell(row)}</td>)}
      </tr>
    );
  };
  return (
    <div className="task-table-wrap">
      <table className="task-table">
        <thead>
          <tr>
            {pick && <th className="pick"><CheckboxInput label={pick.all} isLabelHidden size="sm" value={groupPick(picked, shown.map(idOf)) === true ? true : picked.length ? 'indeterminate' : false} onChange={(on) => pick.picks.set(on ? shown.map(idOf) : [])} /></th>}
            {columns.map((c) => (c.key ? (
              <th key={c.id} className={headClass(c)} aria-sort={sort.sort === c.id ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                <button type="button" onClick={() => onSort({ sort: c.id, desc: sort.sort === c.id ? !sort.desc : false })}>{c.name}{sort.sort === c.id ? <span aria-hidden="true">{sort.desc ? ' ↓' : ' ↑'}</span> : null}</button>
              </th>
            ) : <th key={c.id} className={headClass(c)}>{c.name}</th>))}
          </tr>
        </thead>
        <tbody>
          {groups ? groups.list.map((g) => {
            const own = ownOf(g.id);
            if (g.hideEmpty && !own.length) return null;
            const open = !shut.includes(g.id) && own.length > 0;
            const ids = own.map(idOf);
            return (
              <Fragment key={g.id}>
                <tr className={`group${open ? ' unfolded' : ''}`}>
                  <td colSpan={span}>
                    <div className="group-head">
                      {pick && own.length > 0 && <span className="group-pick"><CheckboxInput label={pick.group(g.name)} isLabelHidden size="sm" value={groupPick(picked, ids)} onChange={(on) => pick.picks.set(withGroup(picked, ids, on))} /></span>}
                      <button type="button" aria-expanded={open} disabled={!own.length} onClick={() => setShut(open ? [...shut, g.id] : shut.filter((x) => x !== g.id))}>
                        <NavIcon name="next" />{g.mark}<b>{g.name}</b><span>{own.length}</span>
                      </button>
                    </div>
                  </td>
                </tr>
                {open && own.map(line)}
              </Fragment>
            );
          }) : shown.map(line)}
          {!shown.length && !groups && <tr className="none"><td colSpan={span}>{none}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
