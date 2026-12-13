import { useState, type ReactNode } from 'react';
import { DropdownMenu, type DropdownMenuItemData, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { conditionsIn, filterOf, isGroup, jointOf, NEGATIVE, nodesOf, OPS_OF, RELATIVE_DAYS, UNARY, type Condition, type Filter, type FilterNode, type FilterOp } from '../../../server/src/shapes/viewFilter.shared';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { choiceOp, flipped, listOf, valueText, type FilterField } from './filterFields';
import { FilterEditor } from './FilterEditor';

const MENU_MAX_HEIGHT = 420;
const MENU_WIDTH = 240;
const DATE_SHAPE_CHARS = 10;
const PICKED = <span className="filter-check">✓</span>;

interface BarProps { filter: Filter; fields: FilterField[]; onChange: (filter: Filter) => void; hidden: number; onClear: () => void }
export function FilterBar({ filter, fields, onChange, hidden, onClear }: BarProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const nodes = nodesOf(filter);
  const flat = jointOf(filter) === 'and';
  const put = (index: number, node: FilterNode | null) => onChange(filterOf(jointOf(filter), nodes.flatMap((one, i) => (i !== index ? [one] : node ? [node] : []))));
  const add = (c: Condition) => {
    if (flat) { onChange(filterOf('and', [...nodes, c])); return; }
    if (nodes.some(isGroup)) { setEditing(true); return; }
    onChange(filterOf('and', [{ or: nodes.flatMap((n) => (isGroup(n) ? [] : [n])) }, c]));
  };
  return (
    <>
      {flat
        ? nodes.map((node, i) => (isGroup(node)
          ? <GroupChip key={i} text={t.filters.group(jointOf(node), conditionsIn(node).length)} onOpen={() => setEditing(true)} onRemove={() => put(i, null)} />
          : <ConditionChip key={i} condition={node} field={fields.find((f) => f.id === node.property)} onChange={(c) => put(i, c)} onRemove={() => put(i, null)} onOpen={() => setEditing(true)} />))
        : nodes.length > 0 && <GroupChip text={t.filters.group('or', nodes.length)} onOpen={() => setEditing(true)} onRemove={() => onChange(filterOf('and', []))} />}
      <AddFilter fields={fields} onAdd={add} />
      <Button variant="ghost" size="sm" label={t.filters.advanced} tooltip={t.filters.advancedHint} onClick={() => setEditing(true)} />
      {hidden > 0 && <span className="filter-hidden"><Text type="supporting" color="secondary" hasTabularNumbers>{t.filters.hidden(hidden)}</Text><Button variant="ghost" size="sm" label={t.filters.clear} onClick={onClear} /></span>}
      {editing && <FilterEditor filter={filter} fields={fields} onApply={(next) => { onChange(next); setEditing(false); }} onClose={() => setEditing(false)} />}
    </>
  );
}

function GroupChip({ text, onOpen, onRemove }: { text: string; onOpen: () => void; onRemove: () => void }) {
  const t = useT();
  return (
    <span className="filter-chip">
      <button type="button" className="filter-chip-part filter-chip-name" onClick={onOpen}>{t.filters.where}</button>
      <button type="button" className="filter-chip-part filter-chip-value" onClick={onOpen}>{text}</button>
      <button type="button" className="filter-chip-part filter-chip-close" aria-label={t.filters.removeGroup} title={t.filters.removeGroup} onClick={onRemove}><NavIcon name="close" /></button>
    </span>
  );
}

interface ChipProps { condition: Condition; field: FilterField | undefined; onChange: (c: Condition) => void; onRemove: () => void; onOpen: () => void }
function ConditionChip({ condition, field, onChange, onRemove, onOpen }: ChipProps) {
  const t = useT();
  const name = field?.name ?? condition.property;
  return (
    <span className={`filter-chip${NEGATIVE.includes(condition.op) && !UNARY.includes(condition.op) ? ' excluding' : ''}`}>
      <span className="filter-chip-part filter-chip-name">{name}</span>
      <OpPart condition={condition} field={field} onChange={onChange} />
      {!UNARY.includes(condition.op) && <ValuePart condition={condition} field={field} onChange={onChange} onOpen={onOpen} />}
      <button type="button" className="filter-chip-part filter-chip-close" aria-label={t.filters.remove(name)} title={t.filters.remove(name)} onClick={onRemove}><NavIcon name="close" /></button>
    </span>
  );
}

function OpPart({ condition, field, onChange }: { condition: Condition; field: FilterField | undefined; onChange: (c: Condition) => void }) {
  const t = useT();
  const kind = field?.kind ?? 'text';
  const other = flipped(condition.op);
  const set = (op: FilterOp) => onChange(UNARY.includes(op) ? { property: condition.property, op } : { ...condition, op });
  if (other && (kind === 'choice' || kind === 'flag' || kind === 'text')) {
    return <button type="button" className="filter-chip-part filter-chip-op" title={t.filters.flip(t.filters.ops[other])} onClick={() => set(other)}>{t.filters.ops[condition.op]}</button>;
  }
  const items = OPS_OF[kind].map((op): DropdownMenuItemData => ({ id: op, label: t.filters.ops[op], onClick: () => set(op), ...(op === condition.op ? { endContent: PICKED } : {}) }));
  return <DropdownMenu items={items} menuWidth={MENU_WIDTH} renderTrigger={(props) => <button type="button" {...props} className="filter-chip-part filter-chip-op" aria-label={t.filters.chooseOp}>{t.filters.ops[condition.op]}</button>} />;
}

function choiceItems(condition: Condition, field: FilterField, onChange: (c: Condition) => void): DropdownMenuOption[] {
  const picked = listOf(condition);
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((v) => v !== id) : [...picked, id];
    onChange({ property: condition.property, op: choiceOp(condition.op, next.length), value: next.length === 1 ? next[0] ?? '' : next });
  };
  return field.options.map((o) => ({ id: o.id, label: o.name, hasCloseOnSelect: false, onClick: () => toggle(o.id), ...(picked.includes(o.id) ? { endContent: PICKED } : {}) }));
}

function ValuePart({ condition, field, onChange, onOpen }: { condition: Condition; field: FilterField | undefined; onChange: (c: Condition) => void; onOpen: () => void }) {
  const t = useT();
  const text = valueText(t, condition, field) || t.filters.pick;
  const trigger = (props: object) => <button type="button" {...props} className="filter-chip-part filter-chip-value" title={text}>{text}</button>;
  if (!field || condition.op === 'between') return trigger({ onClick: onOpen });
  switch (field.kind) {
    case 'choice': case 'flag': {
      const items = field.kind === 'flag' ? field.options.map((o) => ({ id: o.id, label: o.name, onClick: () => onChange({ ...condition, value: o.id }), ...(listOf(condition)[0] === o.id ? { endContent: PICKED } : {}) })) : choiceItems(condition, field, onChange);
      return <DropdownMenu items={items.length ? items : [{ label: t.filters.none, isDisabled: true }]} menuMaxHeight={MENU_MAX_HEIGHT} menuWidth={MENU_WIDTH} renderTrigger={trigger} />;
    }
    case 'date': return <DateMenu condition={condition} onChange={onChange} trigger={trigger} />;
    default: return <InlineValue condition={condition} numeric={field.kind === 'number'} onChange={onChange} />;
  }
}

function DateMenu({ condition, onChange, trigger }: { condition: Condition; onChange: (c: Condition) => void; trigger: (props: object) => ReactNode }) {
  const t = useT();
  const now = listOf(condition)[0] ?? '';
  const items = RELATIVE_DAYS.map((day) => ({ id: day, label: t.filters.days[day], onClick: () => onChange({ ...condition, value: day }), ...(now === day ? { endContent: PICKED } : {}) }));
  const exact = now.length === DATE_SHAPE_CHARS ? now : '';
  const header = <label className="filter-date"><Text type="supporting" color="secondary">{t.filters.exact}</Text><input type="date" className="prop-input" value={exact} onChange={(e) => e.target.value && onChange({ ...condition, value: e.target.value })} /></label>;
  return <DropdownMenu items={items} header={header} menuMaxHeight={MENU_MAX_HEIGHT} menuWidth={MENU_WIDTH} renderTrigger={trigger} />;
}

function InlineValue({ condition, numeric, onChange }: { condition: Condition; numeric: boolean; onChange: (c: Condition) => void }) {
  const t = useT();
  const stored = listOf(condition)[0] ?? '';
  const [draft, setDraft] = useState(stored);
  const commit = () => { if (draft.trim() !== stored) onChange({ ...condition, value: draft.trim() }); };
  return (
    <input
      className="filter-chip-part filter-chip-input" value={draft} size={Math.max(draft.length, t.filters.value.length)} inputMode={numeric ? 'decimal' : 'text'}
      aria-label={t.filters.value} placeholder={t.filters.value} autoFocus={!stored}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
}

function AddFilter({ fields, onAdd }: { fields: FilterField[]; onAdd: (c: Condition) => void }) {
  const t = useT();
  const items = fields.map((field): DropdownMenuItemData => {
    const empty: DropdownMenuOption[] = [{ type: 'divider' }, { id: 'is_empty', label: t.filters.ops.is_empty, onClick: () => onAdd({ property: field.id, op: 'is_empty' }) }, { id: 'is_not_empty', label: t.filters.ops.is_not_empty, onClick: () => onAdd({ property: field.id, op: 'is_not_empty' }) }];
    switch (field.kind) {
      case 'choice': return { id: field.id, label: field.name, items: [...field.options.map((o) => ({ id: o.id, label: o.name, onClick: () => onAdd({ property: field.id, op: 'is', value: o.id }) })), ...empty] };
      case 'flag': return { id: field.id, label: field.name, items: field.options.map((o) => ({ id: o.id, label: o.name, onClick: () => onAdd({ property: field.id, op: 'is', value: o.id }) })) };
      case 'date': return { id: field.id, label: field.name, items: [...RELATIVE_DAYS.map((day) => ({ id: day, label: t.filters.days[day], onClick: () => onAdd({ property: field.id, op: 'is', value: day }) })), ...empty] };
      default: return { id: field.id, label: field.name, onClick: () => onAdd({ property: field.id, op: OPS_OF[field.kind][0] ?? 'is', value: '' }) };
    }
  });
  return <DropdownMenu button={{ label: t.filters.add, variant: 'ghost', size: 'sm' }} hasChevron={false} items={items} menuMaxHeight={MENU_MAX_HEIGHT} menuWidth={MENU_WIDTH} />;
}
