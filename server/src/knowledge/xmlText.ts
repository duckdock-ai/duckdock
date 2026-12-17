import { posix } from 'node:path';

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', laquo: '\u00ab', raquo: '\u00bb', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', bull: '\u2022', middot: '\u00b7', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', times: '\u00d7', euro: '\u20ac', deg: '\u00b0', rarr: '\u2192', larr: '\u2190' };
const HEX = 16;
const DECIMAL = 10;
const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi;

function entity(whole: string, name: string): string {
  if (name.startsWith('#x') || name.startsWith('#X')) return String.fromCodePoint(Number.parseInt(name.slice(2), HEX) || 0);
  if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), DECIMAL) || 0);
  return NAMED[name.toLowerCase()] ?? whole;
}
export const decodeEntities = (text: string): string => text.replace(ENTITY, entity);

const escaped = (tag: string) => tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export interface Element { attributes: string; inner: string }
export function elements(xml: string, tag: string): Element[] {
  const name = escaped(tag);
  const found = new RegExp(`<${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${name}>)`, 'g');
  return [...xml.matchAll(found)].map((one) => ({ attributes: one[1] ?? '', inner: one[2] ?? '' }));
}
export function attribute(attributes: string, name: string): string {
  const found = new RegExp(`(?:^|\\s)${escaped(name)}="([^"]*)"`).exec(attributes);
  return found?.[1] === undefined ? '' : decodeEntities(found[1]);
}
export const textsOf = (xml: string, tag: string): string => elements(xml, tag).map((one) => decodeEntities(one.inner)).join('');

export interface Relation { type: string; target: string }
export function relations(xml: string, from: string): Map<string, Relation> {
  const folder = posix.dirname(posix.dirname(from));
  return new Map(elements(xml, 'Relationship').map((one) => {
    const target = attribute(one.attributes, 'Target');
    const path = target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(folder, target));
    return [attribute(one.attributes, 'Id'), { type: attribute(one.attributes, 'Type').split('/').at(-1) ?? '', target: path }];
  }));
}
export const relationsFile = (part: string) => posix.join(posix.dirname(part), '_rels', `${posix.basename(part)}.rels`);
