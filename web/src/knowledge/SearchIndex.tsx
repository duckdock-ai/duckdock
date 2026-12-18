import { useCallback, useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { showSection } from '../platform/route';

export const INDEX_CHANGED = 'duckdock-knowledge-index';
interface Status { chunks: number; embedded: number; refused: number; termed: number; model: string; filling: boolean; error: string; termsModel: string; termsFilling: boolean; termsError: string; flagged: { ref: string; title: string; flag: string }[] }

export function useIndexStatus(projectId: string): Status | null {
  const [status, setStatus] = useState<Status | null>(null);
  const load = useCallback(() => { api<Status>(`/projects/${projectId}/memory/index`).then(setStatus).catch(() => setStatus(null)); }, [projectId]);
  useEffect(() => {
    load();
    window.addEventListener(INDEX_CHANGED, load);
    window.addEventListener('duckdock-memory', load);
    return () => { window.removeEventListener(INDEX_CHANGED, load); window.removeEventListener('duckdock-memory', load); };
  }, [load]);
  return status;
}

export function SearchIndex({ status }: { status: Status }) {
  const words = useT().memory.index;
  const failed = Boolean(status.error || status.termsError);
  const filling = status.filling || status.termsFilling;
  if (!failed && !filling) return null;
  const done = status.model ? Math.min(status.termed, status.embedded) : status.termed;
  return (
    <button type="button" className={`index-pill ${failed ? 'failed' : 'filling'}`} title={words.open} onClick={() => showSection('knowledge')}>
      <span className="index-dot" aria-hidden="true" />
      <span>{failed ? words.needsLook : words.preparing(done, status.chunks)}</span>
    </button>
  );
}

export function SearchProblems({ status }: { status: Status }) {
  const words = useT().memory.index;
  const lines = [
    status.termsError ? words.termsFailed(status.termsError) : '',
    status.error ? words.failed(status.error) : '',
    status.refused > 0 ? words.refused(status.refused) : '',
  ].filter(Boolean);
  if (!lines.length && !status.flagged.length) return null;
  return (
    <div className="memory-note warn">
      {lines.map((line) => <Text key={line}>{line}</Text>)}
      {status.flagged.length > 0 && <><Text>{words.flagged}</Text><ul className="index-flagged">{status.flagged.map((f) => <li key={`${f.ref}:${f.flag}`}><code>{f.title}</code> · {f.flag}</li>)}</ul></>}
    </div>
  );
}
