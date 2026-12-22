import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Duck } from '../platform/Duck';
import { useT } from '../platform/i18n';
import type { State } from '../platform/api';
import type { Section } from '../../../server/src/platform/screens.shared';

const DUCK_SIZE = 56;

export function NoProject({ state, onAddProject, onSettings, onSettingsHome, onAgents }: { state: State; onAddProject: () => void; onSettings: (section: Section) => void; onSettingsHome: () => void; onAgents: () => void }) {
  const words = useT().firstRun;
  const connected = state.connections.some((c) => c.ok);
  return (
    <main className="no-project">
      <EmptyState
        headingLevel={1}
        icon={<Duck size={DUCK_SIZE} />}
        title={words.none.title}
        description={words.none.line}
        actions={(
          <>
            <Button variant="primary" label={words.none.add} onClick={onAddProject} />
            {!connected && <Button variant="secondary" label={words.none.model} onClick={() => onSettings('models')} />}
            <Button variant="ghost" label={words.none.agents} onClick={onAgents} />
            <Button variant="ghost" label={words.none.settings} onClick={onSettingsHome} />
          </>
        )}
      />
    </main>
  );
}
