import { useEffect, useState } from 'react';
import { DropdownMenu, type DropdownMenuItemData, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { effortOf, type Effort } from '../../../server/src/platform/effort.shared';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

interface ModelOption { id: string; name: string; description: string; tier: 'main' | 'more'; standard?: boolean; efforts?: Effort[] }
const MENU_WIDTH = 300;
const MENU_MAX_HEIGHT = 640;

const picked = (on: boolean) => (on ? { endContent: <span className="model-check">✓</span> } : {});

function effortItems(t: Dict, effort: Effort | undefined, levels: readonly Effort[], pick: (v: string) => void): DropdownMenuOption[] {
  return [
    { type: 'section', title: t.chat.effortHint, items: [
      { label: t.chat.effortAuto, description: t.chat.effortAutoHint, onClick: () => pick(''), ...picked(!effort) },
      ...levels.map((level): DropdownMenuItemData => ({ label: t.chat.efforts[level], ...(level === 'max' ? { description: t.chat.effortMaxHint } : {}), onClick: () => pick(level), ...picked(effort === level) })),
    ] },
  ];
}

export function ModelMenu({ model, effort: storedEffort, notify }: { model: string; effort: string; notify: (m: string) => void }) {
  const t = useT();
  const [models, setModels] = useState<ModelOption[]>([]);
  useEffect(() => { api<ModelOption[]>('/chat/models').then(setModels).catch(() => setModels([])); }, []);
  const save = (patch: Record<string, string>) => { api('/settings', 'PATCH', patch).catch((e: Error) => notify(e.message)); };
  const standard = models.find((x) => x.standard);
  const current = model ? models.find((x) => x.id === model) : standard;
  const effort = effortOf(storedEffort);
  const levels = current?.efforts ?? [];
  const main = models.filter((x) => x.tier === 'main' && !x.standard);
  const more = models.filter((x) => x.tier === 'more');
  const modelItem = (x: ModelOption): DropdownMenuItemData => ({ id: x.id, label: x.name, description: x.description, onClick: () => save({ chat_model: x.id }), ...picked(x.id === model) });
  const items: DropdownMenuOption[] = [
    { id: 'standard', label: t.agents.modelDefault, description: standard?.description ?? t.chat.modelDefaultHint, onClick: () => save({ chat_model: '' }), ...picked(!model) },
    ...main.map(modelItem),
    ...(levels.length ? [{ type: 'divider' } as const, { id: 'effort', label: t.chat.effort, endContent: <span className="model-side">{effort ? t.chat.efforts[effort] : t.chat.effortAuto}</span>, items: effortItems(t, effort, levels, (v) => save({ chat_effort: v })) }] : []),
    ...(more.length ? [{ type: 'divider' } as const, { id: 'more', label: t.chat.moreModels, items: more.map((x) => ({ ...modelItem(x), description: undefined })) }] : []),
  ];
  const name = model ? (models.find((x) => x.id === model)?.name ?? model) : t.agents.modelDefault;
  return (
    <DropdownMenu
      placement="above" alignment="end" menuWidth={MENU_WIDTH} menuMaxHeight={MENU_MAX_HEIGHT} items={items}
      renderTrigger={(props) => (
        <button type="button" {...props} className="model-pick" aria-label={t.chat.model}>
          <span>{name}</span><span className="model-pick-effort">{effort ? t.chat.efforts[effort] : t.chat.effortAuto}</span>
        </button>
      )}
    />
  );
}
