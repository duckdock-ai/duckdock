import { useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Text } from '@astryxdesign/core/Text';
import { conditionsIn, filterOf, groupOf, isGroup, jointOf, nodesOf, OPS_OF, RELATIVE_DAYS, UNARY, type Condition, type Filter, type FilterNode, type FilterOp, type InnerGroup, type Joint } from '../../../server/src/shapes/viewFilter.shared';
import { NavIcon } from '../platform/icons';
import { isIsoDate } from '../platform/SchemaForm';
import { useT } from '../platform/i18n';
import { choiceOp, isRelativeDay, listOf, type FilterField } from './filterFields';

const EDITOR_WIDTH = 760;
const EXACT = '$exact';

interface EditorProps { filter: Filter; fields: FilterField[]; onApply: (filter: Filter) => void; onClose: () => void }
export function FilterEditor({ filter, fields, onApply, onClose }: EditorProps) {
  const t = useT();
  const [draft, setDraft] = useState<Filter>(filter);
  const nodes = nodesOf(draft);
  const fresh = (): Condition => { const first = fields[0]; return { property: first?.id ?? '', op: OPS_OF[first?.kind ?? 'choice'][0] ?? 'is' }; };
  const put = (index: number, node: FilterNode | null) => setDraft(filterOf(jointOf(draft), nodes.flatMap((one, i) => (i !== index ? [one] : node ? [node] : []))));
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={EDITOR_WIDTH} maxHeight="86dvh" padding={4}>
      <DialogHeader title={t.filters.title} subtitle={t.filters.advancedHint} onOpenChange={onClose} />
      <section className="filter-editor">
        {!nodes.length && <Text type="supporting" color="secondary">{t.filters.empty}</Text>}
        {nodes.map((node, i) => (
          <div key={i} className="filter-line">
            <JointCell index={i} joint={jointOf(draft)} onJoint={(joint) => setDraft(filterOf(joint, nodes))} />
            {isGroup(node)
              ? <GroupBox group={node} fields={fields} fresh={fresh} onChange={(g) => put(i, g)} onRemove={() => put(i, null)} />
              : <ConditionRow condition={node} fields={fields} onChange={(c) => put(i, c)} onRemove={() => put(i, null)} />}
          </div>
        ))}
        <div className="filter-editor-adds">
          <Button variant="ghost" size="sm" label={t.filters.addCondition} onClick={() => setDraft(filterOf(jointOf(draft), [...nodes, fresh()]))} />
          <Button variant="ghost" size="sm" label={t.filters.addGroup} onClick={() => setDraft(filterOf(jointOf(draft), [...nodes, groupOf(jointOf(draft) === 'and' ? 'or' : 'and', [fresh()])]))} />
        </div>
      </section>
      <div className="row end">
        <Button variant="ghost" label={t.filters.clear} isDisabled={!nodes.length} onClick={() => setDraft(filterOf('and', []))} />
        <Button variant="primary" label={t.filters.apply} onClick={() => onApply(draft)} />
      </div>
    </Dialog>
  );
}

function JointCell({ index, joint, onJoint }: { index: number; joint: Joint; onJoint: (joint: Joint) => void }) {
  const t = useT();
  if (index === 0) return <Text type="supporting" color="secondary" className="filter-joint">{t.filters.where}</Text>;
  if (index > 1) return <Text type="supporting" color="secondary" className="filter-joint">{t.filters.joints[joint]}</Text>;
  return <Selector label={t.filters.joints[joint]} isLabelHidden size="sm" variant="ghost" options={(['and', 'or'] as const).map((one) => ({ value: one, label: t.filters.joints[one] }))} value={joint} onChange={(v) => (v === 'and' || v === 'or') && onJoint(v)} />;
}

function GroupBox({ group, fields, fresh, onChange, onRemove }: { group: InnerGroup; fields: FilterField[]; fresh: () => Condition; onChange: (g: InnerGroup) => void; onRemove: () => void }) {
  const t = useT();
  const list = conditionsIn(group);
  const joint = jointOf(group);
  const put = (index: number, c: Condition | null) => onChange(groupOf(joint, list.flatMap((one, i) => (i !== index ? [one] : c ? [c] : []))));
  return (
    <div className="filter-group">
      {list.map((c, i) => (
        <div key={i} className="filter-line">
          <JointCell index={i} joint={joint} onJoint={(next) => onChange(groupOf(next, list))} />
          <ConditionRow condition={c} fields={fields} onChange={(next) => put(i, next)} onRemove={() => put(i, null)} />
        </div>
      ))}
      <div className="filter-editor-adds">
        <Button variant="ghost" size="sm" label={t.filters.addCondition} onClick={() => onChange(groupOf(joint, [...list, fresh()]))} />
        <span className="spacer" />
        <Button variant="ghost" size="sm" label={t.filters.removeGroup} onClick={onRemove} />
      </div>
    </div>
  );
}

function ConditionRow({ condition, fields, onChange, onRemove }: { condition: Condition; fields: FilterField[]; onChange: (c: Condition) => void; onRemove: () => void }) {
  const t = useT();
  const field = fields.find((f) => f.id === condition.property);
  const kind = field?.kind ?? 'text';
  const pickField = (id: string | null) => { const next = fields.find((f) => f.id === id); if (next) onChange({ property: next.id, op: OPS_OF[next.kind][0] ?? 'is' }); };
  const pickOp = (op: FilterOp) => onChange(UNARY.includes(op) ? { property: condition.property, op } : op === 'between' || condition.op === 'between' ? { property: condition.property, op } : { ...condition, op });
  return (
    <div className="filter-row">
      <Selector label={t.filters.field} isLabelHidden size="sm" hasSearch options={fields.map((f) => ({ value: f.id, label: f.name }))} value={condition.property} onChange={pickField} />
      <Selector label={t.filters.op} isLabelHidden size="sm" options={OPS_OF[kind].map((op) => ({ value: op, label: t.filters.ops[op] }))} value={condition.op} onChange={(v) => { const op = OPS_OF[kind].find((one) => one === v); if (op) pickOp(op); }} />
      {UNARY.includes(condition.op) || !field ? <span /> : <ValueEditor condition={condition} field={field} onChange={onChange} />}
      <button type="button" className="icon-btn filter-row-remove" aria-label={t.filters.removeCondition} title={t.filters.removeCondition} onClick={onRemove}><NavIcon name="close" /></button>
    </div>
  );
}

function ValueEditor({ condition, field, onChange }: { condition: Condition; field: FilterField; onChange: (c: Condition) => void }) {
  const t = useT();
  const values = listOf(condition);
  const set = (value: string | string[]) => onChange({ ...condition, value });
  const pair = (index: number, value: string) => { const next = [values[0] ?? '', values[1] ?? '']; next[index] = value; set(next); };
  switch (field.kind) {
    case 'choice':
      return <MultiSelector label={t.filters.value} isLabelHidden size="sm" triggerDisplay="labels" placeholder={t.filters.pick} options={field.options.map((o) => ({ value: o.id, label: o.name }))} value={values} onChange={(next) => onChange({ property: condition.property, op: choiceOp(condition.op, next.length), value: next.length === 1 ? next[0] ?? '' : next })} />;
    case 'flag':
      return <Selector label={t.filters.value} isLabelHidden size="sm" options={field.options.map((o) => ({ value: o.id, label: o.name }))} value={values[0]} onChange={(v) => { if (v) set(v); }} />;
    case 'date':
      return condition.op === 'between'
        ? <span className="filter-pair"><DayPicker value={values[0] ?? ''} onChange={(v) => pair(0, v)} /><DayPicker value={values[1] ?? ''} onChange={(v) => pair(1, v)} /></span>
        : <DayPicker value={values[0] ?? ''} onChange={set} />;
    default:
      return condition.op === 'between'
        ? <span className="filter-pair"><TextInput label={t.filters.from} isLabelHidden size="sm" placeholder={t.filters.from} value={values[0] ?? ''} onChange={(v) => pair(0, v)} /><TextInput label={t.filters.to} isLabelHidden size="sm" placeholder={t.filters.to} value={values[1] ?? ''} onChange={(v) => pair(1, v)} /></span>
        : <TextInput label={t.filters.value} isLabelHidden size="sm" placeholder={t.filters.value} value={values[0] ?? ''} onChange={set} />;
  }
}

function DayPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  const [exact, setExact] = useState(isIsoDate(value));
  const options = [...RELATIVE_DAYS.map((day) => ({ value: day, label: t.filters.days[day] })), { type: 'divider' as const }, { value: EXACT, label: t.filters.exact }];
  const picked = exact || isIsoDate(value) ? EXACT : isRelativeDay(value) ? value : null;
  return (
    <span className="filter-pair">
      <Selector label={t.filters.value} isLabelHidden size="sm" placeholder={t.filters.pick} options={options} value={picked ?? undefined} onChange={(v) => { if (v === EXACT) { setExact(true); return; } setExact(false); if (v) onChange(v); }} />
      {picked === EXACT && <DateInput label={t.filters.exact} isLabelHidden value={isIsoDate(value) ? value : undefined} onChange={(v) => v && onChange(v)} />}
    </span>
  );
}
