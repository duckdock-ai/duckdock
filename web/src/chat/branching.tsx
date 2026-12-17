import { shownName } from '../../../server/src/chat/attached.shared';
import { api, type ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { ask } from '../platform/confirm';

export interface LineDoing { busy: boolean; rewind: (line: ChatLine) => Promise<void>; fork: (line: ChatLine) => Promise<void>; copied: () => void }
interface Back { text: string; images: string[]; id?: string }
interface Branching { path: string; busy: boolean; onBack: (text: string, files: File[], conversation?: string) => void; notify: (m: string) => void }

const fileOf = (name: string) => fetch(`/api/chat-images/${name}`).then((r) => r.blob()).then((blob) => new File([blob], shownName(name), { type: blob.type }));

export function useBranching({ path, busy, onBack, notify }: Branching): LineDoing & { restore: () => void } {
  const t = useT();
  const failed = (e: Error) => notify(e.message);
  const back = (action: 'rewind' | 'fork', said?: string) => async (line: ChatLine) => {
    if (!(await ask(t.chat.confirm[action], t.chat.confirmed[action]))) return;
    api<Back>(`${path}/${action}`, 'POST', { message_id: line.id })
      .then(async (got) => { onBack(got.text, await Promise.all(got.images.map(fileOf)), got.id); if (said) notify(said); })
      .catch(failed);
  };
  return { busy, rewind: back('rewind'), fork: back('fork', t.chat.forked), copied: () => notify(t.chat.copied), restore: () => { api(`${path}/restore`, 'POST').catch(failed); } };
}

interface ActProps { icon: IconName; label: string; disabled?: boolean; onClick: () => void }
function Act({ icon, label, disabled, onClick }: ActProps) {
  return <button type="button" className="line-act" title={label} aria-label={label} disabled={disabled} onClick={onClick}><NavIcon name={icon} /></button>;
}

export function LineActions({ line, doing }: { line: ChatLine; doing: LineDoing }) {
  const t = useT();
  const mine = line.role === 'user';
  if (mine && !line.uuid) return null;
  return (
    <div className={`line-actions${mine ? ' mine' : ''}`}>
      {mine
        ? <Act icon="edit" label={t.chat.rewind} disabled={doing.busy} onClick={() => void doing.rewind(line)} />
        : <Act icon="copy" label={t.chat.copyAnswer} onClick={() => { void navigator.clipboard.writeText(line.text).then(doing.copied); }} />}
      <Act icon="branch" label={t.chat.fork} disabled={doing.busy} onClick={() => void doing.fork(line)} />
    </div>
  );
}

export function RewoundNote({ onRestore }: { onRestore: () => void }) {
  const t = useT();
  return (
    <div className="chat-rewound">
      <span>{t.chat.rewound}</span>
      <button type="button" onClick={onRestore}>{t.chat.restore}</button>
    </div>
  );
}
