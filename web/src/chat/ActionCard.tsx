import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { actionOf, type ActionTouch } from '../../../server/src/chat/action.shared';
import type { PointKind } from '../../../server/src/platform/pointer.shared';
import type { ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { showPage, showProjectSettings, showTask, showView } from '../platform/route';

const CARD_LINES = 2;
const ICON: Partial<Record<PointKind, IconName>> = { task: 'board', page: 'memory', agent: 'agents', step: 'pipelines', setting: 'settings' };
const OPENS: Partial<Record<PointKind, (project: string, touch: ActionTouch) => void>> = {
  task: (project, touch) => showTask(project, touch.id),
  page: (project, touch) => showPage(project, touch.id),
  agent: (_, touch) => showView('agents', touch.id),
  step: () => showView('pipelines'),
  setting: (project) => showProjectSettings(project),
};

export function ActionCard({ line }: { line: ChatLine }) {
  const t = useT();
  const action = actionOf(line.text);
  const touch = action?.touches[0];
  if (!action || !touch) return null;
  const open = OPENS[touch.kind];
  const icon = ICON[touch.kind];
  return (
    <div id={chatLineId(line.id)} className="action-card">
      {icon && <span className="action-card-icon" aria-hidden="true"><NavIcon name={icon} /></span>}
      <Text maxLines={CARD_LINES}>
        {t.chat.actionDone[touch.act] ?? touch.act} {t.app.didKinds[touch.kind] ?? touch.kind}{action.title && <> {t.app.didTitled(action.title)}</>}
      </Text>
      {open && <Button variant="ghost" size="sm" label={t.chat.actionOpen} onClick={() => open(line.project_id, touch)} />}
    </div>
  );
}
