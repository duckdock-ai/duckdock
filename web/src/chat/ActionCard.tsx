import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { actionItemName, actionOf, type ActionItem, type LeadAction } from '../../../server/src/chat/action.shared';
import type { PointKind } from '../../../server/src/platform/pointer.shared';
import type { ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { showPage, showProjectSettings, showTask, showTaskBeside, showView } from '../platform/route';
import { ProjectBadge } from '../platform/projectBadge';

const ICON: Partial<Record<PointKind, IconName>> = { task: 'board', page: 'memory', agent: 'agents', step: 'pipelines', setting: 'settings' };
const OPENS: Partial<Record<PointKind, (project: string, item: ActionItem) => void>> = {
  task: (project, item) => (item.project ? showTaskBeside(item.id) : showTask(project, item.id)),
  page: (project, item) => showPage(item.project ?? project, item.id),
  agent: (_, item) => showView('agents', item.id),
  step: () => showView('pipelines'),
  setting: (project) => showProjectSettings(project),
};
const OPENS_ALL: Partial<Record<PointKind, (project: string) => void>> = {
  task: () => showView('board'),
  page: () => showView('memory'),
  agent: () => showView('agents'),
  step: () => showView('pipelines'),
  setting: (project) => showProjectSettings(project),
};

function Header({ action }: { action: LeadAction }) {
  const t = useT();
  const done = t.chat.actionDone[action.act] ?? action.act;
  const what = action.items.length > 1 ? t.chat.actionMany[action.kind](action.items.length) : t.app.didKinds[action.kind] ?? action.kind;
  return <Text type="supporting" color="secondary">{[`${done} ${what}`, action.by ? t.chat.actionFor(action.by) : ''].filter(Boolean).join(' · ')}</Text>;
}

export function ActionCard({ line }: { line: ChatLine }) {
  const t = useT();
  const action = actionOf(line.text);
  const [first, ...rest] = action?.items ?? [];
  if (!action || !first) return null;
  const open = OPENS[action.kind];
  const openAll = OPENS_ALL[action.kind];
  const icon = ICON[action.kind];
  const many = rest.length > 0;
  const nameOf = (item: ActionItem) => actionItemName(action.kind, item, t.flow.params.names);
  return (
    <div id={chatLineId(line.id)} className={`action-card${many ? ' many' : ''}`}>
      {icon && <span className="action-card-icon" aria-hidden="true"><NavIcon name={icon} /></span>}
      <span className="action-card-text">
        <Header action={action} />
        {!many && nameOf(first) && <span className="action-card-title"><Text wordBreak="break-word">{nameOf(first)}</Text><ProjectBadge id={first.project} home={line.project_id} /></span>}
        {many && (
          <ul className="action-card-items">
            {action.items.map((item) => (
              <li key={item.id}>
                {open ? <button type="button" className="link" onClick={() => open(line.project_id, item)}>{nameOf(item)}</button> : <Text wordBreak="break-word">{nameOf(item)}</Text>}
                <ProjectBadge id={item.project} home={line.project_id} />
              </li>
            ))}
          </ul>
        )}
      </span>
      {!many && open && <Button variant="ghost" size="sm" label={t.chat.actionOpen} onClick={() => open(line.project_id, first)} />}
      {many && openAll && <Button variant="ghost" size="sm" label={t.chat.actionOpen} onClick={() => openAll(line.project_id)} />}
    </div>
  );
}
