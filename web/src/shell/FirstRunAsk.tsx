import { useState } from 'react';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import type { Starter } from '../../../server/src/projects/starters.shared';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { useStarters } from '../chat/FirstAsks';
import { IntroRow } from './IntroRow';

const STARTER_ICON: Record<Starter, IconName> = { agents: 'fileText', tests: 'stepChecks', explain: 'memory', commit: 'branch', ci: 'stepCommand', readme: 'file', plan: 'board' };
const ANSWERS_ONLY: ReadonlySet<Starter> = new Set(['explain', 'commit']);
const SHOWS_DETAIL: ReadonlySet<Starter> = new Set(['tests', 'ci']);

export function AskScreen({ projectId, onAsk, onOwn }: { projectId: string; onAsk: (text: string) => Promise<void>; onOwn: () => void }) {
  const t = useT();
  const words = t.firstRun.firstAsk;
  const starters = useStarters(projectId);
  const [sending, setSending] = useState<Starter | null>(null);
  const pick = (kind: Starter, text: string) => { setSending(kind); onAsk(text).catch(() => setSending(null)); };
  return (
    <div className="intro-card intro-rows" role="list" aria-label={words.aria}>
      {!starters && <span className="intro-wait"><Spinner size="sm" /><Text color="secondary">{words.looking}</Text></span>}
      {(starters ?? []).map((one, n) => {
        const said = t.chat.firstSteps.starters[one.kind];
        return (
          <IntroRow
            key={one.kind}
            glyph={<span className="intro-source-glyph"><NavIcon name={STARTER_ICON[one.kind]} /></span>}
            name={said.label(one.detail)}
            line={[SHOWS_DETAIL.has(one.kind) ? one.detail : '', ANSWERS_ONLY.has(one.kind) ? words.answer : words.task].filter(Boolean).join(' · ')}
            state={{ use: n === 0 ? words.send : '', featured: n === 0, busy: sending === one.kind, isDisabled: sending !== null, n }}
            onPick={() => pick(one.kind, said.text(one.detail))}
          />
        );
      })}
      <span className="intro-rule" aria-hidden="true" />
      <IntroRow glyph={<span className="intro-source-glyph"><NavIcon name="chat" /></span>} name={words.own} line={words.ownLine} state={{ use: '', featured: false, busy: false, isDisabled: sending !== null, n: 0 }} onPick={onOwn} />
    </div>
  );
}
