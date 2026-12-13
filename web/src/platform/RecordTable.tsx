import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { NavIcon } from './icons';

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
export interface RowPick<T> { ids: string[]; onChange: (ids: string[]) => void; label: (row: T) => string; all: string }

const headClass = <T,>(c: Column<T>) => [c.numeric ? 'num' : '', c.minor ? 'minor' : ''].filter(Boolean).join(' ') || undefined;

export function RecordTable<T>({ rows, columns, idOf, sort, onSort, open, onOpen, none, tie, arrange, mark, groups, pick }: Props<T>) {
  const [shut, setShut] = useState<string[]>([]);
  const shown = useMemo(() => {
    const key = columns.find((c) => c.id === sort.sort)?.key;
    const sorted = [...rows].sort((a, b) => { const x = key?.(a) ?? 0; const y = key?.(b) ?? 0; return x < y ? -1 : x > y ? 1 : tie(a, b); });
    const ordered = sort.desc ? sorted.reverse() : sorted;
    return arrange ? arrange(ordered) : ordered;
  }, [rows, columns, sort, tie, arrange]);
  const everyPicked = !!pick && shown.length > 0 && shown.every((row) => pick.ids.includes(idOf(row)));
  const span = columns.length + (pick ? 1 : 0);
  const line = (row: T) => {
    const id = idOf(row);
    return (
      <tr key={id} {...mark?.(id)} className={[open === id ? 'open' : '', pick?.ids.includes(id) ? 'picked' : ''].filter(Boolean).join(' ')} tabIndex={0} onClick={() => onOpen(id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(id); }}>
        {pick && <td className="pick" onClick={(e) => e.stopPropagation()}><CheckboxInput label={pick.label(row)} isLabelHidden size="sm" value={pick.ids.includes(id)} onChange={(on) => pick.onChange(on ? [...pick.ids, id] : pick.ids.filter((x) => x !== id))} /></td>}
        {columns.map((c) => <td key={c.id} className={[c.numeric ? 'num' : '', c.dim ? 'dim' : '', c.minor ? 'minor' : '', c.className?.(row) ?? ''].filter(Boolean).join(' ') || undefined}>{c.cell(row)}</td>)}
      </tr>
    );
  };
  return (
    <div className="task-table-wrap">
      <table className="task-table">
        <thead>
          <tr>
            {pick && <th className="pick"><CheckboxInput label={pick.all} isLabelHidden size="sm" value={everyPicked ? true : pick.ids.length ? 'indeterminate' : false} onChange={(on) => pick.onChange(on ? shown.map(idOf) : [])} /></th>}
            {columns.map((c) => (c.key ? (
              <th key={c.id} className={headClass(c)} aria-sort={sort.sort === c.id ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                <button type="button" onClick={() => onSort({ sort: c.id, desc: sort.sort === c.id ? !sort.desc : false })}>{c.name}{sort.sort === c.id ? <span aria-hidden="true">{sort.desc ? ' ↓' : ' ↑'}</span> : null}</button>
              </th>
            ) : <th key={c.id} className={headClass(c)}>{c.name}</th>))}
          </tr>
        </thead>
        <tbody>
          {groups ? groups.list.map((g) => {
            const own = shown.filter((row) => groups.of(row) === g.id);
            if (g.hideEmpty && !own.length) return null;
            const open = !shut.includes(g.id) && own.length > 0;
            return (
              <Fragment key={g.id}>
                <tr className={`group${open ? ' unfolded' : ''}`}>
                  <td colSpan={span}>
                    <button type="button" aria-expanded={open} disabled={!own.length} onClick={() => setShut(open ? [...shut, g.id] : shut.filter((x) => x !== g.id))}>
                      <NavIcon name="next" />{g.mark}<b>{g.name}</b><span>{own.length}</span>
                    </button>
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
