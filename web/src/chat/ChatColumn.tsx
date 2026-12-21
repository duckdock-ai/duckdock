import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { FileScopeProvider } from '../platform/FileRef';
import { PluginSlot } from '../platform/slots';
import { Text } from '@astryxdesign/core/Text';
import type { Project, State, Task } from '../platform/api';
import { Conversations } from './Conversations';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { MainChat } from './MainChat';
import { ModelMenu } from './ModelMenu';
import { Resizer } from '../platform/Resizer';
import type { Section } from '../platform/route';
import { LeadBlob } from '../agents/Blob';
import { GoalStrip, projectGoals } from './LeadGoal';
import { ContextToggle } from './ContextPanel';

const LEAD_SIZE = 24;
const CHAT_WIDTH = 400;
const CHAT_MIN = 280;
const CHAT_MAX = 1600;
interface ChatColumnProps {
  me: string | null;
  project: Project; state: State; tasks: Task[];
  onSettings: (s: Section) => void; notify: (m: string) => void;
  onPanel?: () => void;
  onHide?: () => void;
  footer: (controls: ReactNode) => ReactNode;
  waiting?: ReactNode;
  across?: ReactNode;
  canStart: boolean;
}
export function ChatColumn({ me, project, state, tasks, onSettings, notify, onPanel, onHide, footer, waiting, across, canStart }: ChatColumnProps) {
  const t = useT();
  const scope = useMemo(() => ({ projectId: project.id, copy: '' }), [project.id]);
  const [working, setWorking] = useState(false);
  return (
    <FileScopeProvider value={scope}>
    <section className="chat-col" aria-label={t.chat.agent}>
      <div className="chat-head">
        <span className="chat-title"><LeadBlob size={LEAD_SIZE} busy={working} still /><Text weight="semibold">{t.chat.tab}</Text></span>
        <Conversations key={project.id} projectId={project.id} canStart={canStart} notify={notify} />
        {across}
        <ContextToggle />
        {onPanel && <button type="button" className="icon-btn" aria-label={t.app.panelOpen} title={t.app.panelOpen} onClick={onPanel}><NavIcon name="split" /></button>}
        {onHide && <button type="button" className="icon-btn tip chat-hide" aria-label={t.chat.hide} onClick={onHide}><NavIcon name="collapse" /></button>}
      </div>
      <div className="chat-strips">{waiting}<GoalStrip goals={projectGoals(state, project.id, me)} /></div>
      <PluginSlot name="chat:top" props={{ project }} />
      <MainChat key={project.id} me={me} project={project} state={state} tasks={tasks} onSettings={onSettings} notify={notify} onBusy={setWorking} />
      <PluginSlot name="chat:bottom" props={{ project }} />
      {footer(<ModelMenu model={state.chat_model} effort={state.chat_effort} notify={notify} />)}
      <Resizer name="chat" edge="end" initial={CHAT_WIDTH} min={CHAT_MIN} max={CHAT_MAX} />
    </section>
    </FileScopeProvider>
  );
}
