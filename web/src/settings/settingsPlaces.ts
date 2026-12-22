import type { Dict } from '../platform/i18n';
import type { IconName } from '../platform/icons';
import type { Section } from '../platform/route';
import { SETTINGS_SECTIONS, settingsParts } from '../platform/settingsParts';
import { MODEL_CHECKER_MARK } from '../platform/ModelTool';
import { PROJECT_PARTS, projectPartOf, SETTING_PARTS, type ProjectPart } from '../../../server/src/platform/settingPlaces.shared';

export { PROJECT_PARTS, type ProjectPart };
export const partOf = (text: string | null): ProjectPart | null => PROJECT_PARTS.find((part) => part === text) ?? null;

export const PART_ICONS: Record<ProjectPart, IconName> = { basics: 'settings', code: 'code', access: 'lock', automation: 'play', spending: 'coins', notices: 'bell', fields: 'list', data: 'archive' };

type ProjectGroup = keyof Dict['settings']['projectGroups'];
export const PROJECT_GROUPS: { id: ProjectGroup; parts: ProjectPart[] }[] = [
  { id: 'project', parts: ['basics', 'data'] },
  { id: 'work', parts: ['code', 'automation', 'fields'] },
  { id: 'access', parts: ['access'] },
  { id: 'attention', parts: ['spending', 'notices'] },
];

export const PROJECTS_ROWS = 'projects';
type AppGroup = keyof Dict['settings']['appGroups'];
export const APP_GROUPS: { id: AppGroup; sections: Section[] | typeof PROJECTS_ROWS }[] = [
  { id: 'you', sections: ['general', 'notifications', 'trash'] },
  { id: 'projects', sections: PROJECTS_ROWS },
  { id: 'team', sections: ['people', 'accounts', 'permissions'] },
  { id: 'models', sections: ['models', 'knowledge', 'services', 'skills', 'plugins'] },
];

export const SECTION_ICONS: Record<Section, IconName> = { project: 'folder', general: 'settings', notifications: 'bell', people: 'mine', accounts: 'lock', models: 'model', knowledge: 'memory', services: 'link', skills: 'star', plugins: 'customize', permissions: 'lock', trash: 'trash' };

export const sectionTitle = (t: Dict, section: Section): string => ({ project: t.settings.projectSettings, general: t.settings.general, notifications: t.notify.title, people: t.people.title, accounts: t.accounts.title, models: t.settings.models, knowledge: t.settings.knowledge.title, services: t.services.title, skills: t.settings.skills, plugins: t.plugins.title, permissions: t.permissions.title, trash: t.trash.title })[section];

export interface SettingMark { mark: string; section: Section; part?: ProjectPart; label: (t: Dict) => string; words?: (t: Dict) => string }
export const SETTING_MARKS: SettingMark[] = [
  { mark: 'name', section: 'project', part: SETTING_PARTS.name, label: (t) => t.common.name },
  { mark: 'slots', section: 'project', part: SETTING_PARTS.slots, label: (t) => t.project.slots },
  { mark: 'base_branch', section: 'project', part: SETTING_PARTS.base_branch, label: (t) => t.settings.baseBranch },
  { mark: 'pipeline_id', section: 'project', part: SETTING_PARTS.pipeline_id, label: (t) => t.settings.defaultPipeline },
  { mark: 'archive_days', section: 'project', part: SETTING_PARTS.archive_days, label: (t) => t.settings.archiveDays },
  { mark: 'copy_days', section: 'project', part: SETTING_PARTS.copy_days, label: (t) => t.copies.title },
  { mark: 'prepare_command', section: 'project', part: SETTING_PARTS.prepare_command, label: (t) => t.settings.projectPrepare },
  { mark: 'check_command', section: 'project', part: SETTING_PARTS.check_command, label: (t) => t.settings.projectCheck },
  { mark: 'commands', section: 'project', part: SETTING_PARTS.commands, label: (t) => t.commands.title },
  { mark: 'carried', section: 'project', part: SETTING_PARTS.carried, label: (t) => t.carried.title },
  { mark: 'place_id', section: 'project', part: SETTING_PARTS.place_id, label: (t) => t.places.whereAgentsWork },
  { mark: 'isolation', section: 'project', part: SETTING_PARTS.isolation, label: (t) => t.isolation.title },
  { mark: 'repo_settings', section: 'project', part: SETTING_PARTS.repo_settings, label: (t) => t.repoSettings.title },
  { mark: 'environments', section: 'project', part: SETTING_PARTS.environments, label: (t) => t.env.title },
  { mark: 'agents_start', section: 'project', part: SETTING_PARTS.agents_start, label: (t) => t.agentsStart.title },
  { mark: 'release', section: 'project', part: SETTING_PARTS.release, label: (t) => t.release.title },
  { mark: 'triggers', section: 'project', part: SETTING_PARTS.triggers, label: (t) => t.triggers.title },
  { mark: 'webhooks', section: 'project', part: SETTING_PARTS.webhooks, label: (t) => t.webhooks.title },
  { mark: 'daily_budget_tokens', section: 'project', part: SETTING_PARTS.daily_budget_tokens, label: (t) => t.spend.title },
  { mark: 'notify', section: 'project', part: SETTING_PARTS.notify, label: (t) => t.notices.rulesTitle },
  { mark: 'statuses', section: 'project', part: SETTING_PARTS.statuses, label: (t) => t.settings.statusesTitle },
  { mark: 'properties', section: 'project', part: SETTING_PARTS.properties, label: (t) => t.settings.propsTitle },
  { mark: 'links', section: 'project', part: SETTING_PARTS.links, label: (t) => t.settings.linksTitle },
  { mark: 'snapshots', section: 'project', part: SETTING_PARTS.snapshots, label: (t) => t.settings.snapshotsTitle },
  { mark: 'export', section: 'project', part: SETTING_PARTS.export, label: (t) => t.settings.exportTitle },
  { mark: 'remove', section: 'project', part: SETTING_PARTS.remove, label: (t) => t.settings.removeProject },
  { mark: 'theme', section: 'general', label: (t) => t.settings.theme },
  { mark: 'start_at_login', section: 'general', label: (t) => t.settings.startAtLogin },
  { mark: 'draft_pace', section: 'general', label: (t) => t.drafts.pace },
  { mark: 'updates', section: 'general', label: (t) => t.updates.title },
  { mark: 'about_you', section: 'general', label: (t) => t.settings.leadTitle },
  { mark: 'introduction', section: 'general', label: (t) => t.firstRun.settingsTitle },
  { mark: 'leftovers', section: 'general', label: (t) => t.leftovers.title },
  { mark: 'api_tokens', section: 'accounts', label: (t) => t.apiTokens.title },
  { mark: 'service_models', section: 'models', label: (t) => t.serviceModels.title },
  { mark: MODEL_CHECKER_MARK, section: 'models', label: (t) => t.steps.modelTool.title, words: (t) => t.steps.modelTool.words },
];

export function settingPart(mark: string): ProjectPart | undefined {
  const named = projectPartOf(mark);
  if (named) return named;
  const added = SETTINGS_SECTIONS.find((section) => settingsParts(section).some((part) => part.id === mark));
  return added ? partOf(added) ?? undefined : undefined;
}
