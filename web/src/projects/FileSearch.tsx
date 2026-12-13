import { useEffect, useRef, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { listKeys } from '../platform/ChatContext';
import { onSeekFile, takeSought } from '../platform/FileRef';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { run, sourceInput, type Source } from './codeApi';

const SEARCH_DELAY_MS = 120;
const QUICK_KEY = 'p';
export const MAC_KEYS = /Mac|iPhone|iPad/.test(navigator.platform);

const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName));

export interface FileQuery { query: string; setQuery: (query: string) => void; field: React.RefObject<HTMLInputElement | null> }
export function useFileQuery(): FileQuery {
  const [query, setQuery] = useState(() => takeSought() ?? '');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => onSeekFile(() => { const asked = takeSought(); if (asked !== null) { setQuery(asked); field.current?.focus(); } }), []);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      const quick = e.key.toLowerCase() === QUICK_KEY && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
      if (quick || (e.key === '/' && !typing(e))) { e.preventDefault(); field.current?.focus(); field.current?.select(); }
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  return { query, setQuery, field };
}

function useFound(source: Source, query: string, notify: (m: string) => void): string[] | null {
  const [found, setFound] = useState<{ query: string; files: string[] } | null>(null);
  useEffect(() => {
    if (!query.trim()) return;
    let alive = true;
    const later = setTimeout(() => {
      run<{ files: string[] }>('project.search_files', { ...sourceInput(source), query })
        .then((answer) => { if (alive) setFound({ query, files: answer.files }); })
        .catch((e: Error) => notify(e.message));
    }, SEARCH_DELAY_MS);
    return () => { alive = false; clearTimeout(later); };
  }, [source, query, notify]);
  return found?.query === query ? found.files : null;
}

interface SearchProps { value: string; onChange: (query: string) => void; field: React.RefObject<HTMLInputElement | null>; onKey: (e: React.KeyboardEvent) => void }
export function FileSearchField({ value, onChange, field, onKey }: SearchProps) {
  const t = useT();
  return (
    <label className="code-search">
      <NavIcon name="search" />
      <input ref={field} type="search" value={value} placeholder={t.code.findFile} aria-label={t.code.findFile} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} />
      {!value && <kbd aria-hidden="true">{t.code.findKey(MAC_KEYS)}</kbd>}
    </label>
  );
}

interface ResultsProps { source: Source; query: string; picked: string; at: number; onPick: (path: string) => void; notify: (m: string) => void; onFound: (files: string[] | null) => void }
export function FileResults({ source, query, picked, at, onPick, notify, onFound }: ResultsProps) {
  const t = useT();
  const files = useFound(source, query, notify);
  useEffect(() => { onFound(files); }, [files, onFound]);
  if (!files) return <div className="code-found-note"><Text type="supporting" color="secondary">{t.code.finding}</Text></div>;
  if (!files.length) return <div className="code-found-note"><Text type="supporting" color="secondary">{t.code.foundNone}</Text></div>;
  return (
    <>
      {files.map((path, i) => {
        const cut = path.lastIndexOf('/');
        return (
          <button key={path} type="button" role="option" aria-selected={i === at} className={`code-row code-found${i === at ? ' at' : ''}${path === picked ? ' active' : ''}`} onClick={() => onPick(path)}>
            <span className="code-name">{path.slice(cut + 1)}</span>
            {cut > 0 && <span className="code-where">{path.slice(0, cut)}</span>}
          </button>
        );
      })}
    </>
  );
}

export function useFileSearch({ query, setQuery, field }: FileQuery, onPick: (path: string) => void) {
  const [at, setAt] = useState(0);
  const [files, setFiles] = useState<string[] | null>(null);
  const change = (next: string) => { setQuery(next); setAt(0); };
  const pick = (path: string) => { change(''); onPick(path); };
  const onKey = listKeys({ found: query ? files : null, index: at, setAt, pick, shut: () => change('') });
  return { query, change, field, at, pick, onKey, onFound: setFiles };
}
