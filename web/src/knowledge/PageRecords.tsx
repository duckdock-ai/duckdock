import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { PropertyEditor } from '../platform/PropertyEditor';
import { PropField, PropValue, sortKey, type Property, type PropertyValue } from '../platform/props';
import { RecordTable, type Column, type TableSort } from '../platform/RecordTable';

export interface RecordPage { id: string; title: string; icon: string; status: string; parent_id: string | null; position: number; updated: number; properties: string; props: string }

function parsed<T>(raw: string, empty: T): T {
  try { const v: unknown = JSON.parse(raw || 'null'); return v && typeof v === 'object' ? v as T : empty; } catch { return empty; }
}
export const schemaOfArea = (area: Pick<RecordPage, 'properties'> | undefined): Property[] => (area ? parsed<Property[]>(area.properties, []) : []);
const valuesOfPage = (page: Pick<RecordPage, 'props'>) => parsed<Record<string, PropertyValue>>(page.props, {});

export function PageProps({ page, schema, onChanged, notify }: { page: RecordPage; schema: Property[]; onChanged: () => void; notify: (m: string) => void }) {
  const t = useT();
  const values = valuesOfPage(page);
  return (
    <dl className="page-props">
      {schema.map((p) => (
        <div key={p.id}>
          <dt>{p.name}</dt>
          <dd><PropField prop={p} value={values[p.id]} empty={t.table.empty} onChange={(v) => { api(`/memory/${page.id}/props`, 'PATCH', { [p.id]: v }).then(onChanged).catch((e: Error) => notify(e.message)); }} /></dd>
        </div>
      ))}
    </dl>
  );
}

const byPlace = (a: RecordPage, b: RecordPage) => a.position - b.position;
interface AreaProps { area: RecordPage; pages: RecordPage[]; onOpen: (id: string) => void; onChanged: () => void; notify: (m: string) => void }
export function AreaRecords({ area, pages, onOpen, onChanged, notify }: AreaProps) {
  const t = useT();
  const schema = schemaOfArea(area);
  const [editing, setEditing] = useState<Property[] | null>(null);
  const [sort, setSort] = useState<TableSort>({ sort: '', desc: false });
  const fail = (e: Error) => notify(e.message);
  const save = () => { if (editing) api(`/memory/${area.id}/properties`, 'PUT', { properties: editing.filter((p) => p.name.trim()) }).then(() => { setEditing(null); onChanged(); }).catch(fail); };
  const rows = pages.filter((p) => p.parent_id === area.id && p.status === 'active');
  const columns: Column<RecordPage>[] = [
    { id: 'title', name: t.memory.titleLabel, key: (x) => x.title.toLowerCase(), className: () => 'area-table-title', cell: (x) => <>{x.icon && <span aria-hidden="true">{x.icon} </span>}{x.title}</> },
    ...schema.map((p): Column<RecordPage> => ({ id: p.id, name: p.name, key: (x) => sortKey(p, valuesOfPage(x)[p.id]), cell: (x) => <PropValue prop={p} value={valuesOfPage(x)[p.id]} /> })),
    { id: 'updated', name: t.table.updated, dim: true, key: (x) => x.updated, cell: (x) => new Date(x.updated).toLocaleDateString(t.time.locale, { dateStyle: 'medium' }) },
  ];
  return (
    <section className="area-records">
      <div className="row">
        <Text type="label" color="secondary">{t.memory.records(rows.length)}</Text>
        <span className="spacer" />
        {!editing && <Button variant="ghost" size="sm" label={schema.length ? t.memory.propsEdit : t.memory.propsAdd} onClick={() => setEditing(schema.length ? schema : [{ id: '', name: '', type: 'select', options: [] }])} />}
      </div>
      {editing && (
        <div className="area-props-edit">
          <Text type="supporting" color="secondary">{t.memory.propsHint}</Text>
          <PropertyEditor props={editing} onChange={setEditing} />
          <div className="row"><Button size="sm" variant="primary" label={t.common.save} onClick={save} /><Button size="sm" variant="ghost" label={t.common.cancel} onClick={() => setEditing(null)} /></div>
        </div>
      )}
      {schema.length > 0 && rows.length > 0 && <RecordTable rows={rows} columns={columns} idOf={(x) => x.id} sort={sort} onSort={setSort} open={null} onOpen={onOpen} none={t.table.none} tie={byPlace} />}
    </section>
  );
}
