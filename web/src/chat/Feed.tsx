import { pluginCode } from '../platform/PluginCode';
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { useT } from '../platform/i18n';
import type { ChatLine } from '../platform/api';

const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const FOLDED_ROWS = 8;
const WIDE_TABLE = 1100;
const NAMES_SHOWN = 4;
const CODE_FOLD_LINES = 14;
const LONG_ANSWER_CHARS = 1800;

const FoldedCode = ({ code, language }: { code: string; language?: string }) => <CodeBlock code={code} {...(language ? { language } : {})} size="sm" hasCopyButton isCollapsible collapsibleThreshold={CODE_FOLD_LINES} />;
const CHAT_PARTS = { ...MARKDOWN_PARTS, code: pluginCode(FoldedCode) };

export type Piece = { kind: 'text'; text: string } | { kind: 'table'; head: string[]; rows: string[][] };

const cellsOf = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
const startsTable = (line: string, next: string | undefined) => line.includes('|') && next !== undefined && next.includes('-') && (next.includes('|') || line.trim().startsWith('|')) && RULE.test(next);

function tableEnd(lines: string[], from: number): number {
  let end = from;
  while (lines[end]?.trim() && lines[end]?.includes('|')) end += 1;
  return end;
}

export function piecesOf(text: string): Piece[] {
  const lines = text.split('\n');
  const pieces: Piece[] = [];
  let prose: string[] = [];
  let fenced = false;
  const flush = () => { if (prose.join('').trim()) pieces.push({ kind: 'text', text: prose.join('\n') }); prose = []; };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced || !startsTable(line, lines[i + 1])) { prose.push(line); continue; }
    const end = tableEnd(lines, i + 2);
    flush();
    pieces.push({ kind: 'table', head: cellsOf(line), rows: lines.slice(i + 2, end).map(cellsOf) });
    i = end - 1;
  }
  flush();
  return pieces;
}

const plain = (cell: string) => cell.replace(/[*_`~[\]]/g, '').trim();
const amount = (cell: string) => { const text = plain(cell).replace(/[\s$€₽%,]/g, ''); return text && !Number.isNaN(Number(text)) ? Number(text) : null; };
function byColumn(col: number, down: boolean) {
  return (a: string[], b: string[]) => {
    const [x, y] = [a[col] ?? '', b[col] ?? ''];
    const [n, k] = [amount(x), amount(y)];
    const order = n !== null && k !== null ? n - k : plain(x).localeCompare(plain(y), undefined, { numeric: true });
    return down ? -order : order;
  };
}

interface Sorting { col: number; down: boolean }
interface GridProps { head: string[]; rows: string[][]; sorting?: Sorting | null; onSort?: (col: number) => void }
const Cell = ({ text }: { text: string }) => (text ? <Markdown display="inline" density="compact" components={MARKDOWN_PARTS}>{text}</Markdown> : null);

function Grid({ head, rows, sorting, onSort }: GridProps) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((name, col) => (
            <th key={col} aria-sort={sorting?.col === col ? (sorting.down ? 'descending' : 'ascending') : undefined}>
              {onSort
                ? <button className="chat-table-sort" onClick={() => onSort(col)}><Cell text={name} />{sorting?.col === col && <span aria-hidden="true">{sorting.down ? ' ↓' : ' ↑'}</span>}</button>
                : <Cell text={name} />}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => <tr key={r}>{head.map((_, col) => <td key={col}><Cell text={row[col] ?? ''} /></td>)}</tr>)}
      </tbody>
    </table>
  );
}

function WideTable({ head, rows, onClose }: { head: string[]; rows: string[][]; onClose: () => void }) {
  const t = useT();
  const [sorting, setSorting] = useState<Sorting | null>(null);
  const sorted = useMemo(() => (sorting ? [...rows].sort(byColumn(sorting.col, sorting.down)) : rows), [rows, sorting]);
  const sortBy = (col: number) => setSorting((now) => (now?.col !== col ? { col, down: false } : now.down ? null : { col, down: true }));
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={WIDE_TABLE} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.chat.tableTitle(rows.length)} subtitle={t.chat.tableSortHint} onOpenChange={onClose} />
      <div className="chat-table wide"><div className="chat-table-scroll"><Grid head={head} rows={sorted} sorting={sorting} onSort={sortBy} /></div></div>
    </Dialog>
  );
}

function ChatTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const [wide, setWide] = useState(false);
  const folds = rows.length > FOLDED_ROWS;
  return (
    <div className="chat-table">
      <div className="chat-table-scroll"><Grid head={head} rows={all ? rows : rows.slice(0, FOLDED_ROWS)} /></div>
      <div className="chat-table-foot">
        {folds && <Button variant="ghost" size="sm" label={all ? t.chat.tableFold : t.chat.tableAll(rows.length)} onClick={() => setAll(!all)} />}
        <span className="spacer" />
        <Button variant="ghost" size="sm" label={t.chat.tableOpen} onClick={() => setWide(true)} />
      </div>
      {wide && <WideTable head={head} rows={rows} onClose={() => setWide(false)} />}
    </div>
  );
}

export function AgentText({ text, past = false }: { text: string; past?: boolean }) {
  const t = useT();
  const pieces = useMemo(() => piecesOf(text), [text]);
  const long = past && text.length > LONG_ANSWER_CHARS;
  const [open, setOpen] = useState(false);
  return (
    <div className={`agent-text${long && !open ? ' folded' : ''}`}>
      <div className="agent-text-body">
        {pieces.map((piece, i) => (piece.kind === 'table'
          ? <ChatTable key={i} head={piece.head} rows={piece.rows} />
          : <Markdown key={i} density="compact" components={CHAT_PARTS}>{piece.text}</Markdown>))}
      </div>
      {long && <Button variant="ghost" size="sm" label={open ? t.chat.tableFold : t.chat.answerWhole} onClick={() => setOpen(!open)} />}
    </div>
  );
}

export type FeedItem = { kind: 'line'; line: ChatLine } | { kind: 'steps'; id: number; lines: ChatLine[] };

export function feedOf(lines: ChatLine[]): FeedItem[] {
  const feed: FeedItem[] = [];
  for (const line of lines) {
    const last = feed.at(-1);
    if (line.role !== 'tool') feed.push({ kind: 'line', line });
    else if (last?.kind === 'steps') last.lines.push(line);
    else feed.push({ kind: 'steps', id: line.id, lines: [line] });
  }
  return feed;
}

const nameOf = (text: string) => text.split(' ')[0] ?? '';

function ToolLine({ text }: { text: string }) {
  const [name, ...rest] = text.split(' ');
  return <div className="tool-line"><b>{name}</b><code>{rest.join(' ')}</code></div>;
}

export function Steps({ lines }: { lines: ChatLine[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [only] = lines;
  if (lines.length === 1 && only) return <ToolLine text={only.text} />;
  const names = [...new Set(lines.map((line) => nameOf(line.text)))];
  const listed = names.slice(0, NAMES_SHOWN).join(', ') + (names.length > NAMES_SHOWN ? '…' : '');
  return (
    <div className="steps">
      <button className="steps-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="steps-fold" aria-hidden="true">{open ? '▾' : '▸'}</span>
        <b>{t.chat.did(lines.length)}</b>
        {!open && <code>{listed}</code>}
      </button>
      {open && lines.map((line) => <ToolLine key={line.id} text={line.text} />)}
    </div>
  );
}
