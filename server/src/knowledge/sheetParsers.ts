import { basename, extname } from 'node:path';
import type { DocumentParser, ParsedDocument, Skipped } from './documentShapes.shared.js';
import { attribute, decodeEntities, elements, relations, relationsFile, textsOf } from './xmlText.js';
import { readZip, zipText } from './zip.js';

export const MAX_SHEET_ROWS = 2000;
export const MAX_SHEET_COLUMNS = 60;
const LETTERS = 26;
const A = 'A'.charCodeAt(0);
const WORKBOOK = 'xl/workbook.xml';
const SHARED = 'xl/sharedStrings.xml';

type Grid = string[][];
const cell = (value: string) => value.replace(/\r?\n/g, ' ').replaceAll('|', '\\|').trim();
function tableOf(grid: Grid): string {
  const rows = grid.filter((row) => row.some((value) => value.trim()));
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (!rows.length || !width) return '';
  const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(row[i] ?? '')).join(' | ')} |`;
  const [head = [], ...body] = rows;
  return [line(head), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n');
}

function limited(grid: Grid, name: string, skipped: Skipped[]): Grid {
  const tooLong = grid.length > MAX_SHEET_ROWS;
  const tooWide = grid.some((row) => row.length > MAX_SHEET_COLUMNS);
  if (tooLong || tooWide) skipped.push({ where: { at: 'sheet', n: 0, name }, why: 'limit' });
  return grid.slice(0, MAX_SHEET_ROWS).map((row) => row.slice(0, MAX_SHEET_COLUMNS));
}

const columnOf = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((sum, ch) => sum * LETTERS + ch.charCodeAt(0) - A + 1, 0) - 1;
function valueOf(attributes: string, inner: string, shared: string[]): string {
  const type = attribute(attributes, 't');
  if (type === 'inlineStr') return textsOf(inner, 't');
  const raw = decodeEntities(elements(inner, 'v')[0]?.inner ?? '');
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  return raw;
}
function sheetGrid(xml: string, shared: string[]): Grid {
  const grid: Grid = [];
  for (const row of elements(xml, 'row')) {
    if (grid.length > MAX_SHEET_ROWS) break;
    const values: string[] = [];
    for (const one of elements(row.inner, 'c')) {
      const ref = attribute(one.attributes, 'r');
      const column = ref ? columnOf(ref) : values.length;
      if (column <= MAX_SHEET_COLUMNS) values[column] = valueOf(one.attributes, one.inner, shared);
    }
    grid.push(Array.from(values, (v) => v ?? ''));
  }
  return grid;
}

async function xlsxTables(bytes: Uint8Array): Promise<ParsedDocument> {
  const zip = readZip(bytes);
  const shared = elements(zipText(zip, SHARED), 'si').map((si) => textsOf(si.inner, 't'));
  const rels = relations(zipText(zip, relationsFile(WORKBOOK)), relationsFile(WORKBOOK));
  const skipped: Skipped[] = [];
  const parts = elements(zipText(zip, WORKBOOK), 'sheet').map((sheet) => {
    const name = attribute(sheet.attributes, 'name');
    const target = rels.get(attribute(sheet.attributes, 'r:id'))?.target ?? '';
    const table = tableOf(limited(sheetGrid(zipText(zip, target), shared), name, skipped));
    return table ? `## ${name}\n\n${table}` : '';
  });
  return { kind: 'markdown', text: parts.filter(Boolean).join('\n\n'), skipped };
}
export const sheetParser: DocumentParser = { id: 'xlsx', name: 'Excel (XLSX)', extensions: ['.xlsx', '.xlsm'], mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], parse: xlsxTables };

const QUOTE = '"';
function csvRows(text: string, separator: string): Grid {
  const rows: Grid = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (quoted) {
      if (ch === QUOTE && text[i + 1] === QUOTE) { value += QUOTE; i++; } else if (ch === QUOTE) quoted = false; else value += ch;
    } else if (ch === QUOTE && !value) quoted = true;
    else if (ch === separator) { row.push(value); value = ''; }
    else if (ch === '\n') { row.push(value.replace(/\r$/, '')); rows.push(row); row = []; value = ''; }
    else value += ch;
  }
  if (value || row.length) rows.push([...row, value]);
  return rows;
}
const SEPARATORS = [',', ';', '\t'];
function separatorOf(name: string, text: string): string {
  if (extname(name).toLowerCase() === '.tsv') return '\t';
  const first = text.split('\n', 1)[0] ?? '';
  return SEPARATORS.reduce((best, one) => (first.split(one).length > first.split(best).length ? one : best), ',');
}
async function csvTable(bytes: Uint8Array, name: string): Promise<ParsedDocument> {
  const text = new TextDecoder().decode(bytes).replace(/^﻿/, '');
  const skipped: Skipped[] = [];
  const table = tableOf(limited(csvRows(text, separatorOf(name, text)), basename(name), skipped));
  return { kind: 'markdown', text: table, skipped };
}
export const csvParser: DocumentParser = { id: 'csv', name: 'CSV and TSV tables', extensions: ['.csv', '.tsv'], mimeTypes: ['text/csv', 'text/tab-separated-values'], parse: csvTable };
