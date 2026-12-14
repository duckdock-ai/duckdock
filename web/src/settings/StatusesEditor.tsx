import type { ReactNode } from 'react';
import { createReorderable } from '@astryxdesign/core';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { ColorPick } from '../platform/ColorPick';
import { Pick } from '../platform/Pick';
import { SettingGroup } from '../platform/SettingRows';
import { useT } from '../platform/i18n';
import { moved, REORDER_HANDLE, rowKey, useFocusNew } from '../platform/editList';
import { STATES, STATUS_COLORS, type ProjectStatus } from '../platform/api';

const STATUS_NAME_MAX = 40;

export function StatusesEditor({ statuses, onChange, rules }: { statuses: ProjectStatus[]; onChange: (next: ProjectStatus[]) => void; rules?: ReactNode }) {
  const t = useT();
  const patch = (i: number, f: Partial<ProjectStatus>) => onChange(statuses.map((s, j) => (j === i ? { ...s, ...f } : s)));
  const keys = statuses.map(rowKey);
  const reorderable = createReorderable({ onReorder: ({ key, to }) => onChange(moved(statuses, keys.indexOf(String(key)), to)), handle: REORDER_HANDLE });
  const focusNew = useFocusNew(statuses.length);
  const states = STATES.map((state) => ({ value: state, label: t.status[state].title }));
  return (
    <SettingGroup title={t.settings.statusesTitle} hint={t.settings.statusesHint} more={t.settings.statusesMore}>
      <List density="compact" edge="flush" reorderable={reorderable}>
        {statuses.map((s, i) => (
          <ListItem
            key={keys[i]} itemKey={keys[i]}
            startContent={<ColorPick tone="pip" colors={STATUS_COLORS} value={s.color} label={t.settings.optionColor} onChange={(color) => patch(i, { color })} />}
            label={<input ref={focusNew.at(i)} className="inline-name" value={s.name} maxLength={STATUS_NAME_MAX} placeholder={t.settings.statusName} aria-label={t.settings.statusName} title={s.name} onChange={(e) => patch(i, { name: e.target.value })} />}
            endContent={
              <span className="edit-row-end">
                <span className="quiet-pick"><Pick variant="ghost" label={t.settings.statusState} value={s.state} options={states} onChange={(next) => patch(i, { state: STATES.find((state) => state === next) ?? s.state })} /></span>
                <span className="row-remove"><IconButton size="sm" variant="ghost" label={t.common.delete} tooltip={t.common.delete} icon={<Icon icon="close" />} isDisabled={statuses.filter((x) => x.state === s.state).length < 2} onClick={() => onChange(statuses.filter((_, j) => j !== i))} /></span>
              </span>
            }
          />
        ))}
      </List>
      <button type="button" className="edit-list-add" onClick={() => { focusNew.expect(); onChange([...statuses, { id: '', name: '', color: 'gray', state: 'running' }]); }}>+ {t.settings.statusAdd}</button>
      {rules}
    </SettingGroup>
  );
}
