import { useEffect, useMemo, useState } from 'react';
import { api, command } from '../platform/api';
import { useT } from '../platform/i18n';
import { runShared, useSlashSources } from './SlashMenu';
import type { SlashDeps } from './slashActions';

const NO_PROJECT = '';

interface Listed { name: string; description: string }
export type ChatCommandGroup = 'chat' | 'commands';
export interface ChatCommand { id: string; label: string; about: string; group: ChatCommandGroup; act: 'run' | 'write'; run: () => void }

let offered: SlashDeps | null = null;
let opener: () => void = () => {};
const offer = (deps: SlashDeps) => { offered = deps; };
const withdraw = (deps: SlashDeps) => { if (offered === deps) offered = null; };
export const offeredChat = (): SlashDeps | null => offered;
export const setPaletteOpener = (open: () => void) => { opener = open; };
export const openPalette = () => opener();

export function useChatInPalette(deps: SlashDeps) {
  useEffect(() => {
    offer(deps);
    return () => withdraw(deps);
  });
}

function useRegistry(isOpen: boolean) {
  const [registry, setRegistry] = useState<Listed[]>([]);
  const [skills, setSkills] = useState<Listed[]>([]);
  useEffect(() => {
    if (!isOpen) return;
    api<Listed[]>('/commands').then(setRegistry).catch(() => setRegistry([]));
    command<Listed[]>('skill.list', {}).then(setSkills).catch(() => setSkills([]));
  }, [isOpen]);
  return { registry, skills };
}

export function useChatCommands(deps: SlashDeps | null, isOpen: boolean): ChatCommand[] {
  const t = useT();
  const { shared, lead } = useSlashSources(deps?.projectId ?? NO_PROJECT, isOpen && !!deps);
  const { registry, skills } = useRegistry(isOpen && !!deps);
  return useMemo((): ChatCommand[] => {
    if (!deps) return [];
    const fill = (text: string) => () => deps.setDraft(text);
    return [
      ...shared.map((one): ChatCommand => ({ id: `slash:${one.name}`, label: `/${one.name}${one.args ? ` ${one.args}` : ''}`, about: `${one.heading} · ${one.about}`, group: 'chat', act: one.takes ? 'write' : 'run', run: () => runShared(one, '', deps) })),
      ...lead.filter((one) => !shared.some((s) => s.name === one.name)).map((one): ChatCommand => ({ id: `lead:${one.name}`, label: `/${one.name}`, about: one.description, group: 'chat', act: 'write', run: fill(`/${one.name} `) })),
      ...skills.filter((one) => !lead.some((l) => l.name === one.name)).map((one): ChatCommand => ({ id: `skill:${one.name}`, label: `/${one.name}`, about: `${t.chat.paletteSkill} · ${one.description}`, group: 'chat', act: 'write', run: fill(`/${one.name} `) })),
      ...registry.map((one): ChatCommand => ({ id: `command:${one.name}`, label: one.name, about: one.description, group: 'commands', act: 'write', run: fill(t.chat.paletteRun(one.name)) })),
    ];
  }, [deps, shared, lead, skills, registry, t]);
}
