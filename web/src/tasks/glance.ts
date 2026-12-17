interface Stamped { ts: number }
export interface GlanceReport {
  changed: { path: string; added: number | null; removed: number | null }[] | null;
  review: Stamped | null; claims: Stamped | null; shots: number;
  runs: { started: number; ended: number | null }[];
}
export type Glance =
  | { tab: 'report'; at: number }
  | { tab: 'diff'; files: number; added: number; removed: number }
  | { tab: 'diagrams' | 'shots'; count: number }
  | { tab: 'run'; count: number; at: number };

const sum = (files: NonNullable<GlanceReport['changed']>, pick: 'added' | 'removed') => files.reduce((n, f) => n + (f[pick] ?? 0), 0);

export function glanceOf(report: GlanceReport, diagrams: number): Glance[] {
  const said = [report.claims, report.review].flatMap((one) => (one ? [one.ts] : []));
  const files = report.changed ?? [];
  const last = report.runs.at(-1);
  const places: (Glance | null)[] = [
    said.length ? { tab: 'report', at: Math.max(...said) } : null,
    files.length ? { tab: 'diff', files: files.length, added: sum(files, 'added'), removed: sum(files, 'removed') } : null,
    diagrams ? { tab: 'diagrams', count: diagrams } : null,
    report.shots ? { tab: 'shots', count: report.shots } : null,
    last ? { tab: 'run', count: report.runs.length, at: last.started } : null,
  ];
  return places.filter((one): one is Glance => one !== null);
}
