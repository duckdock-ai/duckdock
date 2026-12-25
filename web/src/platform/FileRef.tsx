import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Code } from '@astryxdesign/core/Code';
import { fileRef, looksLikeFile } from '../../../server/src/projects/fileLinks.shared';
import { api } from './api';
import { useT } from './i18n';

export { filePlace, fileRef, type FilePlace } from '../../../server/src/projects/fileLinks.shared';

const FILE_SHOWN = 'duckdock-show-file';
const FILES_SOUGHT = 'duckdock-seek-file';
export interface FileScope { projectId: string; copy: string }
export interface ShownFile { ref: string; copy: string }
const Scope = createContext<FileScope | null>(null);
export const FileScopeProvider = Scope.Provider;
export const useFileScope = (): FileScope | null => useContext(Scope);

export const showFile = (ref: string, copy = '') => window.dispatchEvent(new CustomEvent<ShownFile>(FILE_SHOWN, { detail: { ref, copy } }));
export function onShowFile(open: (shown: ShownFile) => void): () => void {
  const heard = (e: Event) => open((e as CustomEvent<ShownFile>).detail);
  window.addEventListener(FILE_SHOWN, heard);
  return () => window.removeEventListener(FILE_SHOWN, heard);
}

let sought: string | null = null;
export const seekFile = (query: string, copy = '') => { sought = query; showFile('', copy); window.dispatchEvent(new Event(FILES_SOUGHT)); };
export const takeSought = (): string | null => { const query = sought; sought = null; return query; };
export function onSeekFile(heard: () => void): () => void {
  window.addEventListener(FILES_SOUGHT, heard);
  return () => window.removeEventListener(FILES_SOUGHT, heard);
}

interface Found { path: string; from: number; to: number; matches: string[] }
const asked = new Map<string, Promise<Found | null>>();
function found(scope: FileScope, ref: string): Promise<Found | null> {
  const key = `${scope.projectId}\n${scope.copy}\n${ref}`;
  const known = asked.get(key) ?? api<{ output: Found }>('/commands/project.find_file', 'POST', { project_id: scope.projectId, ...(scope.copy ? { task_id: scope.copy } : {}), ref }).then((r) => r.output, () => null);
  asked.set(key, known);
  return known;
}

function useFound(ref: string): { scope: FileScope; found: Found } | null {
  const scope = useContext(Scope);
  const [got, setGot] = useState<{ ref: string; found: Found | null }>({ ref: '', found: null });
  const likely = !!scope && looksLikeFile(ref);
  useEffect(() => {
    if (!scope || !likely) return;
    let alive = true;
    void found(scope, ref).then((answer) => { if (alive) setGot({ ref, found: answer }); });
    return () => { alive = false; };
  }, [scope, likely, ref]);
  return scope && got.ref === ref && got.found?.matches.length ? { scope, found: got.found } : null;
}

function open(scope: FileScope, at: Found): void {
  const only = at.matches.length === 1 ? at.matches[0] : undefined;
  if (only) showFile(fileRef(only, at.from, at.to), scope.copy); else seekFile(at.path, scope.copy);
}

export function FileLink({ target, children }: { target: string; children: ReactNode }) {
  const t = useT();
  const known = useFound(target);
  if (!known) return <>{children}</>;
  return <button type="button" className="file-ref" title={t.code.open(target)} onClick={() => open(known.scope, known.found)}>{children}</button>;
}

export function InlineCode({ children }: { children: string }) {
  return <FileLink target={children}><Code>{children}</Code></FileLink>;
}

const WEB = /^(https?:|mailto:|#)/i;
export function MarkdownLink({ href, children }: { href: string; children: ReactNode }) {
  const known = useFound(WEB.test(href) ? '' : decodeURI(href));
  if (known) return <button type="button" className="file-ref text" onClick={() => open(known.scope, known.found)}>{children}</button>;
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
