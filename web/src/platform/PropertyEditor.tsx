import { useState } from 'react';
import { createReorderable } from '@astryxdesign/core';
import { Button } from '@astryxdesign/core/Button';
import { Collapsible, CollapsibleGroup } from '@astryxdesign/core/Collapsible';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ColorPick } from './ColorPick';
import { Pick } from './Pick';
import { useT } from './i18n';
import { NavIcon, type IconName } from './icons';
import { OPTION_COLORS, PROPERTY_TYPES, TYPE, type Property, type PropertyOption, type PropertyType } from './props';
import { moved, REORDER_HANDLE, rowKey, useFocusNew } from './editList';

const PREVIEW_CHOICES = 4;
const KIND_ICONS: Record<PropertyType, IconName> = { select: 'list', text: 'text', number: 'hash', date: 'calendar', checkbox: 'checkbox' };

interface Flow { id: string; name: string }
interface Props { props: Property[]; onChange: (next: Property[]) => void; flows?: Flow[]; usedBy?: (id: string) => string; locked?: Property[] }

export function PropertyEditor({ props, onChange, flows, usedBy, locked = [] }: Props) {
  const t = useT();
  const [open, setOpen] = useState(() => { const unnamed = props.findIndex((p) => !p.name); return unnamed < 0 ? '' : String(unnamed); });
  const patch = (i: number, next: Property) => onChange(props.map((p, j) => (j === i ? next : p)));
  const add = () => { onChange([...props, { id: '', name: '', type: 'select', options: [] }]); setOpen(String(props.length)); };
  const remove = (i: number) => { onChange(props.filter((_, j) => j !== i)); setOpen(''); };
  return (
    <div className="prop-list">
      {props.length === 0 && locked.length === 0 && <div className="prop-empty"><Text type="supporting" color="secondary">{t.settings.propsEmpty}</Text></div>}
      <CollapsibleGroup value={open} onChange={(next) => setOpen(typeof next === 'string' ? next : '')} hasDividers>
        {props.map((p, i) => (
          <Collapsible key={i} value={String(i)} trigger={<PropertyRow prop={p} meta={usedBy && p.id ? usedBy(p.id) : ''} />}>
            <PropertyForm prop={p} flows={flows} onChange={(next) => patch(i, next)} onRemove={() => remove(i)} />
          </Collapsible>
        ))}
      </CollapsibleGroup>
      {locked.map((p) => <div key={p.id} className="prop-locked"><PropertyRow prop={p} meta={t.settings.propFromPlugin(p.plugin ?? '')} /></div>)}
      <button type="button" className="edit-list-add" onClick={add}>+ {t.settings.propAdd}</button>
    </div>
  );
}

function PropertyRow({ prop, meta }: { prop: Property; meta: string }) {
  const t = useT();
  const options = prop.options ?? [];
  const facts = [t.settings.propTypes[prop.type], prop.type === 'select' ? t.settings.propChoices(options.length) : '', meta].filter(Boolean).join(' · ');
  return (
    <span className="prop-row">
      <span className="prop-kind"><NavIcon name={KIND_ICONS[prop.type]} /></span>
      <span className="prop-row-name" title={prop.name}><Text weight="medium" maxLines={1} color={prop.name ? undefined : 'secondary'}>{prop.name || t.settings.propUnnamed}</Text></span>
      <span className="prop-row-preview">
        {options.slice(0, PREVIEW_CHOICES).map((o, k) => <span key={k} className={`chip chip-${o.color}`} title={o.name}>{o.name}</span>)}
      </span>
      <span className="prop-row-facts"><Text type="supporting" color="secondary" maxLines={1}>{facts}</Text></span>
    </span>
  );
}

function PropertyForm({ prop, flows, onChange, onRemove }: { prop: Property; flows: Flow[] | undefined; onChange: (next: Property) => void; onRemove: () => void }) {
  const t = useT();
  const options = prop.options ?? [];
  const kinds = PROPERTY_TYPES.map((type) => ({ value: type, label: t.settings.propTypes[type] }));
  const named = options.filter((o) => o.name.trim());
  return (
    <div className="prop-form">
      <div className="prop-form-head">
        <TextInput label={t.settings.propName} value={prop.name} onChange={(name) => onChange({ ...prop, name })} placeholder={t.settings.propUnnamed} hasAutoFocus={!prop.name} />
        <Selector label={t.settings.propKind} value={prop.type} options={kinds} onChange={(next) => { const type = PROPERTY_TYPES.find((x) => x === next) ?? prop.type; onChange({ ...prop, type, options: type === 'select' ? options : undefined }); }} />
      </div>
      {prop.type === 'select' && <ChoiceList options={options} onChange={(next) => onChange({ ...prop, options: next })} />}
      {flows && prop.id === TYPE && named.length > 0 && <TypeFlows options={options} flows={flows} onChange={(next) => onChange({ ...prop, options: next })} />}
      <div className="prop-form-foot"><Button size="sm" variant="ghost" label={t.settings.propDelete} onClick={onRemove} /></div>
    </div>
  );
}

function ChoiceList({ options, onChange }: { options: PropertyOption[]; onChange: (next: PropertyOption[]) => void }) {
  const t = useT();
  const patch = (k: number, f: Partial<PropertyOption>) => onChange(options.map((o, n) => (n === k ? { ...o, ...f } : o)));
  const keys = options.map(rowKey);
  const reorderable = createReorderable({ onReorder: ({ key, to }) => onChange(moved(options, keys.indexOf(String(key)), to)), handle: REORDER_HANDLE });
  const focusNew = useFocusNew(options.length);
  const add = () => { focusNew.expect(); onChange([...options, { id: '', name: '', color: OPTION_COLORS[options.length % OPTION_COLORS.length] ?? 'gray' }]); };
  return (
    <div className="prop-section">
      <Text type="label">{t.settings.propChoicesTitle}</Text>
      {options.length === 0 && <Text type="supporting" color="secondary">{t.settings.choicesEmpty}</Text>}
      <List density="compact" edge="flush" reorderable={reorderable}>
        {options.map((o, k) => (
          <ListItem
            key={keys[k]} itemKey={keys[k]}
            startContent={<ColorPick tone="chip" colors={OPTION_COLORS} value={o.color} label={t.settings.optionColor} onChange={(color) => patch(k, { color })} />}
            label={<input ref={focusNew.at(k)} className="inline-name" value={o.name} placeholder={t.settings.optionName} aria-label={t.settings.optionName} title={o.name} onChange={(e) => patch(k, { name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && k === options.length - 1 && o.name.trim()) add(); }} />}
            endContent={<span className="row-remove"><IconButton size="sm" variant="ghost" label={t.common.delete} tooltip={t.common.delete} icon={<Icon icon="close" />} onClick={() => onChange(options.filter((_, n) => n !== k))} /></span>}
          />
        ))}
      </List>
      <button type="button" className="edit-list-add" onClick={add}>+ {t.settings.optionAdd}</button>
    </div>
  );
}

function TypeFlows({ options, flows, onChange }: { options: PropertyOption[]; flows: Flow[]; onChange: (next: PropertyOption[]) => void }) {
  const t = useT();
  const choices = [{ value: '', label: t.settings.typeFlowProject }, ...flows.map((f) => ({ value: f.id, label: f.name }))];
  const setFlow = (k: number, flow: string) => onChange(options.map((x, n) => (n === k ? { id: x.id, name: x.name, color: x.color, ...(flow ? { flow } : {}) } : x)));
  return (
    <div className="prop-section">
      <Text type="label">{t.settings.typeFlowTitle}</Text>
      <Text type="supporting" color="secondary">{t.settings.typeFlowHint}</Text>
      <div className="type-flows" role="table" aria-label={t.settings.typeFlowTitle}>
        <div role="row" className="type-flows-head"><span role="columnheader">{t.settings.typeFlowType}</span><span role="columnheader">{t.settings.typeFlowColumn}</span></div>
        {options.map((o, k) => o.name.trim() && (
          <div role="row" key={k}>
            <span role="cell"><span className={`chip chip-${o.color}`} title={o.name}>{o.name}</span></span>
            <span role="cell"><Pick label={t.settings.typeFlow(o.name)} value={o.flow ?? ''} options={choices} onChange={(flow) => setFlow(k, flow)} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}
