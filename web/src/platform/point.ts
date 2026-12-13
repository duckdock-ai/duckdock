export type RefKind = 'task' | 'agent' | 'flow' | 'page' | 'file' | 'code';
export interface Ref { kind: RefKind; id: string; title: string }

let hears: ((ref: Ref) => void) | null = null;
export const pointAt = (ref: Ref): void => { hears?.(ref); };
export const onPoint = (hear: (ref: Ref) => void) => { hears = hear; return () => { if (hears === hear) hears = null; }; };
