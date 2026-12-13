export const UNIT_KIND = { function: 'function', method: 'method', class: 'class', built: 'built', value: 'value', top: 'top' } as const;
export type UnitKind = (typeof UNIT_KIND)[keyof typeof UNIT_KIND];
export const CHANGE = { added: 'added', changed: 'changed', removed: 'removed', same: 'same' } as const;
export type Change = (typeof CHANGE)[keyof typeof CHANGE];
export interface CodeUnit { id: string; file: string; name: string; kind: UnitKind; line: number; end: number; head: string; entry: boolean }
export interface CodeUse { from: string; to: string }
export interface CodeGraph { units: CodeUnit[]; uses: CodeUse[]; analysed: boolean; missing: string[] }
export const PLANNED = { none: 'none', done: 'done', waiting: 'waiting', extra: 'extra' } as const;
export type Planned = (typeof PLANNED)[keyof typeof PLANNED];
export const PROOF = { none: 'none', test: 'test', model: 'model', both: 'both' } as const;
export type Proof = (typeof PROOF)[keyof typeof PROOF];
export interface ChangedUnit extends CodeUnit { change: Change; patch: string[]; planned: Planned; why: string; proof: Proof | null }
export interface ChangeMap { units: ChangedUnit[]; uses: CodeUse[]; analysed: boolean; missing: string[]; hidden: number; unread: string[]; plan: number; bare: number }

export const FINDING = { loop: 'loop', ring: 'ring', upside: 'upside', hub: 'hub', wide: 'wide', unused: 'unused', large: 'large' } as const;
export type FindingKind = (typeof FINDING)[keyof typeof FINDING];
export interface Finding { kind: FindingKind; ids: string[]; count: number; via?: CodeUse[]; tested?: boolean }
export interface ProjectGraph extends CodeGraph { findings: Finding[]; hidden: Record<FindingKind, number> }
