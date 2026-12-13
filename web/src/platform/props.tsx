import { Pick } from './Pick';
import type { Project, Task } from './api';

export type PropertyType = 'select' | 'text' | 'number' | 'date' | 'checkbox';
export interface PropertyOption { id: string; name: string; color: string; flow?: string }
export const TYPE = 'type';
export interface Property { id: string; name: string; type: PropertyType; options?: PropertyOption[]; plugin?: string }
export type PropertyValue = string | number | boolean;
export const PROPERTY_TYPES: PropertyType[] = ['select', 'text', 'number', 'date', 'checkbox'];
export const OPTION_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];

export function schemaOf(project: Project | undefined): Property[] {
  try { const v = JSON.parse(project?.properties || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function valuesOf(task: Task): Record<string, PropertyValue> {
  try { const v = JSON.parse(task.props || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function sortKey(prop: Property, value: PropertyValue | undefined): number | string {
  if (value === undefined) return prop.type === 'select' || prop.type === 'number' ? Number.MAX_SAFE_INTEGER : '￿';
  if (prop.type === 'select') { const at = prop.options?.findIndex((o) => o.id === value) ?? -1; return at < 0 ? Number.MAX_SAFE_INTEGER : at; }
  if (prop.type === 'number') return Number(value);
  if (prop.type === 'checkbox') return value ? 0 : 1;
  return String(value).toLowerCase();
}

export function OptionChip({ prop, value }: { prop: Property; value: PropertyValue | undefined }) {
  const option = prop.options?.find((o) => o.id === value);
  return option ? <span className={`chip chip-${option.color}`}>{option.name}</span> : null;
}

export function PropValue({ prop, value }: { prop: Property; value: PropertyValue | undefined }) {
  if (value === undefined) return null;
  if (prop.type === 'select') return <OptionChip prop={prop} value={value} />;
  if (prop.type === 'checkbox') return <span aria-label={prop.name}>✓</span>;
  return <span>{String(value)}</span>;
}

export function PropField({ prop, value, onChange, empty }: { prop: Property; value: PropertyValue | undefined; onChange: (v: PropertyValue | null) => void; empty: string }) {
  if (prop.type === 'select') {
    const current = prop.options?.find((o) => o.id === value);
    return (
      <span className={`prop-select${current ? ` chip chip-${current.color}` : ''}`}>
        <Pick variant="ghost" label={prop.name} value={current?.id ?? ''} options={[{ value: '', label: empty }, ...(prop.options ?? []).map((o) => ({ value: o.id, label: o.name }))]} onChange={(next) => onChange(next || null)} />
      </span>
    );
  }
  if (prop.type === 'checkbox') return <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked ? true : null)} aria-label={prop.name} />;
  return (
    <input
      className="prop-input" type={prop.type === 'number' ? 'number' : prop.type === 'date' ? 'date' : 'text'} aria-label={prop.name} placeholder={empty}
      defaultValue={value === undefined ? '' : String(value)} key={String(value)}
      onBlur={(e) => { const next = e.target.value.trim(); if (next !== (value === undefined ? '' : String(value))) onChange(next === '' ? null : prop.type === 'number' ? Number(next) : next); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}
