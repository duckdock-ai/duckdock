import { lazy, Suspense, type ComponentProps } from 'react';

export type { LinkTarget, Mentions } from './EditorBody';

const Body = lazy(() => import('./EditorBody').then((m) => ({ default: m.EditorBody })));

export function KnowledgeEditor(props: ComponentProps<typeof Body>) {
  return <Suspense fallback={<div className="editor-loading" aria-busy="true" />}><Body {...props} /></Suspense>;
}
