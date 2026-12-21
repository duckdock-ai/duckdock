import type { DraftForm } from './draft.shared.js';

export const PROJECT_PARTS = ['basics', 'code', 'access', 'automation', 'spending', 'notices', 'fields', 'data'] as const;
export type ProjectPart = (typeof PROJECT_PARTS)[number];

export const SETTING_PARTS = {
  name: 'basics', icon: 'basics', slots: 'basics', base_branch: 'basics', pipeline_id: 'basics', archive_days: 'basics',
  prepare_command: 'code', check_command: 'code', commands: 'code', carried: 'code', gate: 'code', risk_paths: 'automation',
  place_id: 'access', isolation: 'access', hosts: 'access', repo_settings: 'access', environments: 'access',
  agents_start: 'automation', release: 'automation', triggers: 'automation', webhooks: 'automation',
  daily_budget_tokens: 'spending', weekly_budget_tokens: 'spending', task_budget_tokens: 'spending',
  notify: 'notices',
  statuses: 'fields', properties: 'fields', links: 'fields',
  copy_days: 'data', snapshots: 'data', process_file: 'data', export: 'data', remove: 'data',
} as const satisfies Record<string, ProjectPart>;

export const projectPartOf = (mark: string): ProjectPart | undefined => Object.entries(SETTING_PARTS).find(([key]) => key === mark)?.[1];
export function projectSettingsForm(marks: string[]): DraftForm {
  const part = marks.map(projectPartOf).find((found) => found !== undefined);
  return { place: { view: 'settings', section: 'project', ...(part ? { item: part } : {}) }, card: true };
}
