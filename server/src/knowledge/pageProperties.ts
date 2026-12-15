import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { getMemory, listMemory, setPageData, type MemoryEntry } from '../db.js';
import { m } from '../platform/i18n.js';
import { changeProps, parseProperties, readableProps, taskProps, type Property, type TaskProps } from '../fields/properties.js';

export const areaProperties = (area: Pick<MemoryEntry, 'properties'>): Property[] => parseProperties(area.properties);
export const pageProps = (page: Pick<MemoryEntry, 'props'>): TaskProps => taskProps(page);
export function collectionOf(page: MemoryEntry): MemoryEntry | undefined {
  const parent = page.parent_id ? getMemory(page.parent_id) : undefined;
  return parent?.kind === 'area' && areaProperties(parent).length ? parent : undefined;
}

export function describeCollection(e: MemoryEntry): string {
  const area = collectionOf(e);
  if (area) {
    const values = Object.entries(readableProps(areaProperties(area), pageProps(e))).map(([name, v]) => `${name}: ${v}`);
    return values.length ? `Properties: ${values.join('; ')}` : '';
  }
  if (e.kind !== 'area') return '';
  const schema = areaProperties(e);
  return schema.length ? `Pages under this one have properties: ${schema.map((p) => (p.options ? `${p.name} (${p.options.map((o) => o.name).join(' | ')})` : `${p.name} (${p.type})`)).join('; ')}. Set them with memory_props.` : '';
}
export function collectionTable(area: MemoryEntry): string {
  const schema = areaProperties(area);
  return listMemory(area.project_id).filter((x) => x.parent_id === area.id && x.status === 'active').sort((a, b) => a.position - b.position)
    .map((x) => [`[${x.id}] ${x.title}`, ...Object.entries(readableProps(schema, pageProps(x))).map(([name, v]) => `${name}: ${v}`)].join(' | ')).join('\n');
}

export const areaPropertiesSet = define({
  name: 'page.properties.set',
  effect: 'write',
  description: 'Set the properties the pages of a knowledge area have: the whole list of { id?, name, type (select, text, number, date, checkbox), options? }. Keep the id of a property to keep its values.',
  input: z.object({ id: z.string(), properties: z.array(z.unknown()) }),
  run: ({ id, properties }) => {
    const area = getMemory(id);
    if (!area) throw new CommandError('not_found', m().memoryNothing);
    if (area.kind !== 'area') throw new CommandError('invalid', m().propsAreaOnly);
    const schema = parseProperties(properties);
    setPageData(id, { properties: JSON.stringify(schema) });
    return schema;
  },
  touches: ({ id }) => [{ kind: 'page', id, act: 'changes' }],
});

export const pagePropsSet = define({
  name: 'page.props.set',
  effect: 'write',
  description: 'Set property values of a knowledge page that lies under an area with properties: { "Property name": value }; null clears one.',
  input: z.object({ id: z.string(), props: z.record(z.string(), z.unknown()) }),
  run: ({ id, props }) => {
    const page = getMemory(id);
    if (!page) throw new CommandError('not_found', m().memoryNothing);
    const area = collectionOf(page);
    if (!area) throw new CommandError('invalid', m().propsNoArea);
    const schema = areaProperties(area);
    let next: TaskProps;
    try { next = changeProps(schema, pageProps(page), props); } catch (e) { throw new CommandError('invalid', e instanceof Error ? e.message : String(e)); }
    setPageData(id, { props: JSON.stringify(next) });
    return readableProps(schema, next);
  },
  touches: ({ id }) => [{ kind: 'page', id, act: 'changes' }],
});
