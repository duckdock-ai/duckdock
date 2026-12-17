import { useEffect, useMemo, useState } from 'react';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { Text } from '@astryxdesign/core/Text';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { api, command } from '../platform/api';
import { useT } from '../platform/i18n';
import { inComposer, layerOpen } from '../platform/keys';
import { lookingAt } from '../platform/route';
import { runShared, useSlashSources } from './SlashMenu';
import type { SlashDeps } from './slashActions';

const PALETTE_KEY = 'k';
const FILE_KEY = 'p';
const KEEPS_OWN = { [PALETTE_KEY]: 'settings', [FILE_KEY]: 'code' } as Record<string, string>;
const PALETTE_WIDTH = 680;
const SHARED = 'slash:';

interface Listed { name: string; description: string }
interface PaletteItem { id: string; label: string; auxiliaryData: { about: string; fill: string } }

export function usePaletteKeys(setOpen: (open: boolean) => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const word = e.key.toLowerCase();
      const mod = word === PALETTE_KEY ? e.metaKey || e.ctrlKey : word === FILE_KEY && e.ctrlKey && !e.metaKey;
      if (!mod || e.defaultPrevented || e.altKey || e.shiftKey || layerOpen()) return;
      if (lookingAt().view === KEEPS_OWN[word] && !inComposer(e.target)) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setOpen]);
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

export function CommandsPalette({ isOpen, onClose, deps }: { isOpen: boolean; onClose: () => void; deps: SlashDeps }) {
  const t = useT();
  const { shared, lead } = useSlashSources(deps.projectId, isOpen);
  const { registry, skills } = useRegistry(isOpen);
  const items = useMemo((): PaletteItem[] => [
    ...shared.map((one) => ({ id: `${SHARED}${one.name}`, label: `/${one.name}${one.args ? ` ${one.args}` : ''}`, auxiliaryData: { about: `${one.heading} · ${one.about}`, fill: '' } })),
    ...lead.filter((one) => !shared.some((s) => s.name === one.name)).map((one) => ({ id: `lead:${one.name}`, label: `/${one.name}`, auxiliaryData: { about: one.description, fill: `/${one.name} ` } })),
    ...skills.filter((one) => !lead.some((l) => l.name === one.name)).map((one) => ({ id: `skill:${one.name}`, label: `/${one.name}`, auxiliaryData: { about: `${t.chat.paletteSkill} · ${one.description}`, fill: `/${one.name} ` } })),
    ...registry.map((one) => ({ id: `command:${one.name}`, label: one.name, auxiliaryData: { about: one.description, fill: t.chat.paletteRun(one.name) } })),
  ], [shared, lead, skills, registry, t]);
  const source = useMemo(() => createStaticSource(items, { keywords: (item) => [item.auxiliaryData.about] }), [items]);
  const choose = (value: string) => {
    const entry = value.startsWith(SHARED) ? shared.find((one) => `${SHARED}${one.name}` === value) : undefined;
    if (entry) runShared(entry, '', deps);
    else { const fill = items.find((item) => item.id === value)?.auxiliaryData.fill; if (fill) deps.setDraft(fill); }
    onClose();
  };
  return (
    <CommandPalette
      isOpen={isOpen} onOpenChange={(open) => { if (!open) onClose(); }} searchSource={source} width={PALETTE_WIDTH} label={t.chat.paletteLabel}
      emptySearchText={t.chat.nothingFound}
      onValueChange={choose}
      renderItem={(item) => <span className="palette-row"><span className="slash-name">{item.label}</span><Text type="supporting" color="secondary" maxLines={1}>{item.auxiliaryData.about}</Text></span>}
    />
  );
}
