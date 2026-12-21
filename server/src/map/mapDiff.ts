import { changesAt, type MapChangeStored } from '../db.js';
import { git } from '../platform/git.js';
import { CHANGE } from '../models/codeGraph.shared.js';
import { areaOf } from '../models/codeMap.shared.js';
import { fitList } from './budget.js';

const MAX_SYMBOLS = 20;
const MAX_SAMPLES = 3;
const SHARES = 3;

export interface DiffAsk { projectId: string; root: string; since: string; until: string; firstHead: string; budget: number; ids?: boolean }
const MAX_IDS = 5000;
const FILE_ID = 'file:';
const NAME_MARK = '#';
interface AreaDiff { id: string; added: number; changed: number; removed: number; files: Set<string>; sample: { id: string; change: string }[] }

const lines = (text: string) => text.split('\n').map((one) => one.trim()).filter(Boolean);
const isAncestor = (root: string, ancestor: string, descendant: string) => git(root, 'merge-base', '--is-ancestor', ancestor, descendant).then(() => true, () => false);

function areasOf(rows: MapChangeStored[], files: string[]): AreaDiff[] {
  const areas = new Map<string, AreaDiff>();
  const touch = (area: string) => { const found = areas.get(area) ?? { id: area, added: 0, changed: 0, removed: 0, files: new Set<string>(), sample: [] }; areas.set(area, found); return found; };
  for (const file of files) touch(areaOf(file).id).files.add(file);
  for (const row of rows) {
    const area = touch(row.area);
    area[row.change] += 1;
    if (area.sample.length < MAX_SAMPLES) area.sample.push({ id: row.node_id, change: row.change });
  }
  return [...areas.values()].sort((a, b) => b.files.size - a.files.size);
}

export async function diffOf(ask: DiffAsk) {
  const commits = lines(await git(ask.root, 'rev-list', `${ask.since}..${ask.until}`));
  const files = lines(await git(ask.root, 'diff', '--name-only', ask.since, ask.until));
  const inFiles = new Set(files);
  const covered = ask.firstHead !== '' && await isAncestor(ask.root, ask.firstHead, ask.since);
  const latest = new Map<string, MapChangeStored>();
  for (const row of (covered ? changesAt(ask.projectId, commits) : []).sort((a, b) => a.at - b.at)) if (inFiles.has(row.file)) latest.set(row.node_id, row);
  const rows = [...latest.values()];
  const areas = areasOf(rows, files);
  const room = ask.budget / SHARES;
  const areaPart = fitList(areas.map((area) => ({ ...area, files: area.files.size })), room);
  const added = fitList(rows.filter((row) => row.change === CHANGE.added).map((row) => row.node_id).slice(0, MAX_SYMBOLS), room / 2);
  const removed = fitList(rows.filter((row) => row.change === CHANGE.removed).map((row) => row.node_id).slice(0, MAX_SYMBOLS), room / 2);
  const kept = rows.filter((row) => row.change !== CHANGE.removed).map((row) => row.node_id);
  const told = new Set(kept.map((id) => id.slice(0, id.lastIndexOf(NAME_MARK))));
  const ids = ask.ids ? [...kept, ...files.filter((file) => !told.has(file)).map((file) => `${FILE_ID}${file}`)].slice(0, MAX_IDS) : null;
  return { since: ask.since, until: ask.until, commits: commits.length, files: files.length, files_only: !covered, areas: areaPart.kept, symbols: { added: added.kept, removed: removed.kept }, cut: areaPart.cut + added.cut + removed.cut, ...(ids ? { ids } : {}) };
}
