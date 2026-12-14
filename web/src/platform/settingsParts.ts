import type { ComponentType } from 'react';
import type { Project, State } from './api';

export interface SettingsPartProps { project: Project; state: State; notify: (m: string) => void }
export const SETTINGS_SECTIONS = ['automation', 'code'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
interface SettingsPart { id: string; section: SettingsSection; component: ComponentType<SettingsPartProps> }

const parts: SettingsPart[] = [];
export const addSettingsPart = (part: SettingsPart) => { parts.push(part); };
export const settingsParts = (section: SettingsSection): SettingsPart[] => parts.filter((part) => part.section === section);
