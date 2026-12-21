import type { Database, Statement } from 'bun:sqlite';
import { and, desc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db, orm } from './connection.js';
import { changes, type ChangeRow } from './schema/changes.js';
import { tasks } from './schema/tasks.js';
import { projects } from './schema/projects.js';

export type { ChangeRow };
import { actorKey, actorName, onRecorded, recordingNow, type ChangeNote, type Recording } from '../platform/command.js';
import { announce } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { isBookkeeping } from './settings.js';

export const CHANGES_KEPT_DAYS = 30;
const DAY_MS = 86_400_000;
const SUMMARY_FIELDS = 3;
const SHOWN_VALUE_CHARS = 80;
const UNDONE_BY_THEMSELVES = new Set(['pending_accepts']);
const UNRECORDED = new Set(['migration', 'changes', 'picture_readings', 'map_state', 'map_file', 'map_node', 'map_edge', 'map_change', 'map_seen', 'map_touch', 'map_lesson']);
const HISTORY_TABLES = new Set(['chat', 'chat_inputs', 'events', 'notices', 'deliveries', 'people_log', 'sessions', 'browser_keys', 'here_lines', 'agent_session_entries', 'skill_usage', 'webhook_deliveries', 'pull_seen', 'pull_sync', 'runs', 'prompts']);
const STAMP_FIELDS = new Set(['updated', 'changed', 'heartbeat', 'last_used']);
const LABEL_FIELDS = ['title', 'name', 'label', 'key'];
const WRITING = new Set<PropertyKey>(['run', 'all', 'get', 'values']);
const READING = /^\s*(select|pragma)\b/i;

const cell = z.union([z.string(), z.number(), z.null()]);
type Cell = z.infer<typeof cell>;
const fields = z.record(z.string(), cell);
type Fields = z.infer<typeof fields>;
const rowChange = z.object({ table: z.string(), key: fields, label: z.string(), before: fields.nullable(), after: fields.nullable() });
export type RowChange = z.infer<typeof rowChange>;
const rowChanges = z.array(rowChange);

interface Shape { columns: string[]; key: string[]; links: string[] }
const shapes = new Map<string, Shape>();
interface Logged { take: Statement; clear: Statement }
let logged: Logged | null = null;

const tableList = z.array(z.object({ name: z.string(), sql: z.string().nullable() }));
const columnList = z.array(z.object({ name: z.string(), type: z.string(), pk: z.number() }));
const linkList = z.array(z.object({ from: z.string() }));
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function once(client: Database, sql: string): unknown[] {
  const statement = client.prepare(sql);
  try { return statement.all(); } finally { statement.finalize(); }
}

function readShapes(client: Database): void {
  const tables = tableList.parse(once(client, "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"));
  const virtual = tables.filter((t) => /^CREATE VIRTUAL/i.test(t.sql ?? '')).map((t) => t.name);
  for (const table of tables) {
    if (UNRECORDED.has(table.name) || UNDONE_BY_THEMSELVES.has(table.name) || virtual.some((v) => table.name === v || table.name.startsWith(`${v}_`))) continue;
    const columns = columnList.parse(once(client, `PRAGMA table_info(${quoted(table.name)})`));
    const key = columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    if (!key.length || columns.some((c) => /BLOB/i.test(c.type))) continue;
    const links = linkList.parse(once(client, `PRAGMA foreign_key_list(${quoted(table.name)})`)).map((link) => link.from);
    shapes.set(table.name, { columns: columns.map((c) => c.name), key, links });
  }
}

const rowJson = (shape: Shape, from: 'NEW.' | 'OLD.' | '') => `json_object(${shape.columns.map((c) => `'${c}', ${from}${quoted(c)}`).join(', ')})`;

function addTriggers(client: Database): void {
  client.exec('CREATE TEMP TABLE IF NOT EXISTS change_on (rec INTEGER NOT NULL)');
  client.exec('CREATE TEMP TABLE IF NOT EXISTS change_log (seq INTEGER PRIMARY KEY, rec INTEGER NOT NULL, tbl TEXT NOT NULL, old TEXT, new TEXT)');
  for (const [table, shape] of shapes) {
    const when = `ON main.${quoted(table)} WHEN EXISTS (SELECT 1 FROM change_on)`;
    const log = (old: string, made: string) => `BEGIN INSERT INTO change_log (rec, tbl, old, new) SELECT rec, '${table}', ${old}, ${made} FROM change_on; END`;
    client.exec(`CREATE TEMP TRIGGER IF NOT EXISTS ${quoted(`change_add_${table}`)} AFTER INSERT ${when} ${log('NULL', rowJson(shape, 'NEW.'))}`);
    client.exec(`CREATE TEMP TRIGGER IF NOT EXISTS ${quoted(`change_set_${table}`)} AFTER UPDATE ${when} ${log(rowJson(shape, 'OLD.'), rowJson(shape, 'NEW.'))}`);
    client.exec(`CREATE TEMP TRIGGER IF NOT EXISTS ${quoted(`change_drop_${table}`)} AFTER DELETE ${when} ${log(rowJson(shape, 'OLD.'), 'NULL')}`);
  }
}

function watchWrites(client: Database): void {
  const on = client.prepare('INSERT INTO temp.change_on (rec) VALUES (?)');
  const off = client.prepare('DELETE FROM temp.change_on');
  const during = <T>(work: () => T): T => {
    const now = recordingNow();
    if (!now) return work();
    on.run(now.id);
    try { return work(); } finally { off.run(); }
  };
  const watched = (stmt: Statement): Statement => new Proxy(stmt, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      const bound = (...args: unknown[]): unknown => Reflect.apply(value, target, args);
      return WRITING.has(key) ? (...args: unknown[]) => during(() => bound(...args)) : bound;
    },
  });
  const query = client.query.bind(client);
  Object.defineProperty(client, 'query', { value: (sql: string) => (READING.test(sql) ? query(sql) : watched(query(sql))) });
}

export function startRecording(client: Database): void {
  shapes.clear();
  readShapes(client);
  addTriggers(client);
  watchWrites(client);
  logged = { take: client.prepare('SELECT tbl, old, new FROM temp.change_log WHERE rec = ? ORDER BY seq'), clear: client.prepare('DELETE FROM temp.change_log WHERE rec = ?') };
  onRecorded(keepChange);
}

const logRows = z.array(z.object({ tbl: z.string(), old: z.string().nullable(), new: z.string().nullable() }));
const fieldsOf = (raw: string | null): Fields | null => (raw === null ? null : readJson(raw, fields, {}));
const pick = (row: Fields, names: string[]): Fields => Object.fromEntries(names.map((n) => [n, row[n] ?? null]));
const keyOf = (shape: Shape, row: Fields): Fields => pick(row, shape.key);
const OWNER_LABELS: { field: string; label: (id: string) => string | undefined }[] = [
  { field: 'task_id', label: (id) => orm.select({ title: tasks.title }).from(tasks).where(eq(tasks.id, id)).get()?.title },
  { field: 'project_id', label: (id) => orm.select({ name: projects.name }).from(projects).where(eq(projects.id, id)).get()?.name },
];
const ownerLabel = (row: Fields): string | undefined => OWNER_LABELS.map(({ field, label }) => { const id = row[field]; return typeof id === 'string' ? label(id) : undefined; }).find(Boolean);
const labelOf = (row: Fields): string => {
  const named = LABEL_FIELDS.map((f) => row[f]).find((v) => typeof v === 'string' && v.trim());
  return typeof named === 'string' ? named : ownerLabel(row) ?? m().changes.entity;
};

function merged(done: Recording): RowChange[] {
  if (!logged) return [];
  const raw = logRows.parse(logged.take.all(done.id));
  logged.clear.run(done.id);
  const rows = new Map<string, RowChange>();
  for (const one of raw) {
    const shape = shapes.get(one.tbl);
    const before = fieldsOf(one.old);
    const after = fieldsOf(one.new);
    const whole = after ?? before;
    if (!shape || !whole) continue;
    const key = keyOf(shape, whole);
    const id = `${one.tbl}:${JSON.stringify(key)}`;
    const seen = rows.get(id);
    rows.set(id, { table: one.tbl, key, label: labelOf(whole), before: seen ? seen.before : before, after });
  }
  return [...rows.values()].flatMap(narrowed);
}

const recordedFields = (table: string): ((field: string) => boolean) => {
  const links = HISTORY_TABLES.has(table) ? shapes.get(table)?.links ?? [] : null;
  return (field) => !STAMP_FIELDS.has(field) && (!links || links.includes(field));
};

function narrowed(row: RowChange): RowChange[] {
  const { before, after } = row;
  if (!before) return after && !HISTORY_TABLES.has(row.table) ? [row] : [];
  if (!after) return [row];
  const recorded = recordedFields(row.table);
  const differ = Object.keys(after).filter((f) => recorded(f) && before[f] !== after[f]);
  return differ.length ? [{ ...row, before: pick(before, differ), after: pick(after, differ) }] : [];
}

const isDeletion = (row: RowChange) => row.before !== null && row.after === null;
const named = (rows: RowChange[]) => rows.filter((r) => !HISTORY_TABLES.has(r.table));
export const deletedOf = (rows: RowChange[]): RowChange[] => named(rows).filter(isDeletion);

const SETTINGS_TABLE = 'settings';
const settingText = (row: RowChange): string => m().changes.changedSetting(m().changes.settings[String(row.key.key ?? '')] ?? m().changes.someSetting);

export const fieldText = (field: string): string => m().changes.fields[field] ?? m().changes.someField;

function changedText(row: RowChange): string {
  const known = [...new Set(Object.keys(row.after ?? {}).flatMap((field) => m().changes.fields[field] ?? []))];
  if (!known.length) return m().changes.changedEntity(m().changes.entities[row.table] ?? m().changes.entity, row.label);
  return m().changes.changed(known.slice(0, SUMMARY_FIELDS).join(', '), row.label);
}

const soleKey = (row: RowChange): Cell | undefined => { const values = Object.values(row.key); return values.length === 1 ? values[0] : undefined; };
const madeOrGone = (row: RowChange): Fields | null => (row.before && row.after ? null : row.after ?? row.before);

export function wholesOf(rows: RowChange[]): RowChange[] {
  const shown = named(rows);
  const keys = new Map(shown.flatMap((row) => { const key = soleKey(row); return madeOrGone(row) && typeof key === 'string' ? [[key, row.table] as const] : []; }));
  const partOfAnother = (row: RowChange): boolean => {
    const whole = madeOrGone(row);
    const own = soleKey(row);
    return !!whole && Object.values(whole).some((value) => typeof value === 'string' && value !== own && keys.has(value) && keys.get(value) !== row.table);
  };
  return shown.filter((row) => !partOfAnother(row));
}

const entityOf = (row: RowChange): string | undefined => m().changes.entities[row.table];
function rowText(row: RowChange): string {
  const entity = entityOf(row);
  if (row.table === SETTINGS_TABLE) return settingText(row);
  if (!row.before) return entity ? m().changes.createdEntity(entity, row.label) : m().changes.created(row.label);
  if (!row.after) return entity ? m().changes.deletedEntity(entity, row.label) : m().changes.deleted(row.label);
  return changedText(row);
}

export function summaryOf(rows: RowChange[]): string {
  const wholes = wholesOf(rows);
  const first = wholes[0];
  if (!first) return '';
  return wholes.length > 1 ? m().changes.more(rowText(first), wholes.length - 1) : rowText(first);
}

function keepChange(done: Recording): ChangeNote | null {
  const rows = merged(done);
  if (!named(rows).length) return null;
  const trash = done.kind === 'do' && done.effect === 'destructive' && named(rows).some(isDeletion);
  const saved = orm.insert(changes).values({ created: Date.now(), command: done.command, effect: done.effect, kind: done.kind, by: actorKey(done.actor), by_name: actorName(done.actor), rows: JSON.stringify(rows), action: done.action, trash: trash ? 1 : 0, reverts: done.reverts }).returning({ id: changes.id }).get();
  if (done.reverts !== null) orm.update(changes).set({ reverted_by: saved.id }).where(eq(changes.id, done.reverts)).run();
  forgetOld();
  announce('changeKept', { id: saved.id, command: done.command, by: actorName(done.actor), tables: [...new Set(rows.map((row) => row.table))] });
  return { id: saved.id, summary: done.action ?? summaryOf(rows) };
}

export const rowsOf = (change: Pick<ChangeRow, 'rows'>): RowChange[] => readJson(change.rows, rowChanges, []);
export const whatOf = (change: Pick<ChangeRow, 'rows' | 'action'>): string => change.action ?? summaryOf(rowsOf(change));
export const recordedBookkeeping = (change: Pick<ChangeRow, 'rows'>): boolean => rowsOf(change).some((row) => row.table === SETTINGS_TABLE && isBookkeeping(String(row.key.key ?? '')));
export const changeById = (id: number): ChangeRow | undefined => orm.select().from(changes).where(eq(changes.id, id)).get();
export const lastUndoable = (by: string): ChangeRow | undefined => orm.select().from(changes).where(and(eq(changes.by, by), inArray(changes.kind, ['do', 'redo']), isNull(changes.reverted_by))).orderBy(desc(changes.id)).limit(1).get();
export function lastRedoable(by: string): ChangeRow | undefined {
  const undo = orm.select().from(changes).where(and(eq(changes.by, by), eq(changes.kind, 'undo'), isNull(changes.reverted_by))).orderBy(desc(changes.id)).limit(1).get();
  if (!undo) return undefined;
  const later = orm.select({ id: changes.id }).from(changes).where(and(eq(changes.by, by), eq(changes.kind, 'do'), gt(changes.id, undo.id))).limit(1).get();
  return later ? undefined : undo;
}
export const recentChanges = (limit: number, by?: string): ChangeRow[] => orm.select().from(changes).where(by ? eq(changes.by, by) : undefined).orderBy(desc(changes.id)).limit(limit).all();
export const trashed = (): ChangeRow[] => orm.select().from(changes).where(and(eq(changes.trash, 1), isNull(changes.reverted_by))).orderBy(desc(changes.id)).all();

function forget(gone: ChangeRow[]): void {
  if (!gone.length) return;
  orm.delete(changes).where(inArray(changes.id, gone.map((c) => c.id))).run();
  for (const change of gone.filter((c) => c.trash === 1 && c.reverted_by === null)) {
    const deleted = rowsOf(change).filter(isDeletion);
    for (const table of new Set(deleted.map((r) => r.table))) announce('rowsForgotten', { table, rows: deleted.flatMap((r) => (r.table === table && r.before ? [r.before] : [])) });
  }
}

function forgetOld(): void {
  const before = Date.now() - CHANGES_KEPT_DAYS * DAY_MS;
  forget(orm.select().from(changes).where(lt(changes.created, before)).all());
}

export const emptyTrash = (ids?: number[]): number => {
  const gone = trashed().filter((c) => !ids || ids.includes(c.id));
  forget(gone);
  return gone.length;
};

const where = (key: Fields) => Object.keys(key).map((k) => `${quoted(k)} IS ?`).join(' AND ');
function current(table: string, key: Fields): Fields | null {
  const shape = shapes.get(table);
  if (!shape) return null;
  const found = db.query(`SELECT ${rowJson(shape, '')} AS row FROM main.${quoted(table)} WHERE ${where(key)}`).get(...Object.values(key));
  const row = z.object({ row: z.string() }).safeParse(found);
  return row.success ? fieldsOf(row.data.row) : null;
}

export interface Blocker { row: RowChange; field: string | null; now: Cell; gone: boolean }

function blockersOfRow(row: RowChange): Blocker[] {
  const now = current(row.table, row.key);
  if (!row.after) return now ? [{ row, field: null, now: null, gone: false }] : [];
  if (!now) return [{ row, field: null, now: null, gone: true }];
  return Object.entries(row.after).filter(([f, v]) => f in now && !STAMP_FIELDS.has(f) && now[f] !== v).map(([f]) => ({ row, field: f, now: now[f] ?? null, gone: false }));
}

export const blockersOf = (change: ChangeRow): Blocker[] => rowsOf(change).flatMap(blockersOfRow);

export function laterChangeOf(change: ChangeRow, blocker: Blocker): ChangeRow | undefined {
  const later = orm.select().from(changes).where(gt(changes.id, change.id)).orderBy(desc(changes.id)).all();
  return later.find((one) => rowsOf(one).some((r) => r.table === blocker.row.table && JSON.stringify(r.key) === JSON.stringify(blocker.row.key) && (!blocker.field || !r.before || !r.after || blocker.field in r.after)));
}

const clipped = (text: string) => (text.length > SHOWN_VALUE_CHARS ? `${text.slice(0, SHOWN_VALUE_CHARS)}…` : text);
export const shownValue = (value: Cell): string => (value === null ? '—' : typeof value === 'string' ? `"${clipped(value)}"` : String(value));

function putBack(row: RowChange): void {
  const columns = shapes.get(row.table)?.columns ?? [];
  const table = `main.${quoted(row.table)}`;
  if (!row.before) { db.query(`DELETE FROM ${table} WHERE ${where(row.key)}`).run(...Object.values(row.key)); return; }
  const set = Object.entries(row.before).filter(([f]) => columns.includes(f));
  if (!row.after) { db.query(`INSERT INTO ${table} (${set.map(([f]) => quoted(f)).join(', ')}) VALUES (${set.map(() => '?').join(', ')})`).run(...set.map(([, v]) => v)); return; }
  if (set.length) db.query(`UPDATE ${table} SET ${set.map(([f]) => `${quoted(f)} = ?`).join(', ')} WHERE ${where(row.key)}`).run(...set.map(([, v]) => v), ...Object.values(row.key));
}

export function putBefore(change: ChangeRow): void {
  db.transaction(() => {
    db.query('PRAGMA defer_foreign_keys = ON').run();
    for (const row of rowsOf(change).reverse()) putBack(row);
  })();
}
