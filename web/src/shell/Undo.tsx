import { useEffect } from 'react';
import { CHANGE_EVENT, command, type ChangeDone, type ChangeNoted } from '../platform/api';
import { useT } from '../platform/i18n';
import { layerOpen, typingIn } from '../platform/keys';

export interface ToastAction { label: string; run: () => void }
type Notify = (text: string, act?: () => void, action?: ToastAction) => void;
const UNDO_KEY = 'z';
const noted = (event: Event): ChangeNoted | null => (event instanceof CustomEvent && event.detail && typeof event.detail === 'object' && 'id' in event.detail ? event.detail as ChangeNoted : null);

export function useUndoKeys(notify: Notify, offersUndo: boolean) {
  const t = useT();
  useEffect(() => {
    const failed = (e: Error) => notify(e.message);
    const undo = (id?: number) => { command<ChangeDone>('change.undo', id ? { id } : {}).then((done) => notify(done.summary, undefined, { label: t.changes.redo, run: redo })).catch(failed); };
    const redo = () => { command<ChangeDone>('change.redo').then((done) => notify(done.summary, undefined, { label: t.changes.undo, run: () => undo() })).catch(failed); };
    const changed = (event: Event) => { const change = noted(event); if (offersUndo && change?.summary) notify(change.summary, undefined, { label: t.changes.undo, run: () => undo(change.id) }); };
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== UNDO_KEY || !(e.metaKey || e.ctrlKey) || e.altKey || e.defaultPrevented) return;
      if (typingIn(e.target) || layerOpen()) return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    window.addEventListener(CHANGE_EVENT, changed);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener(CHANGE_EVENT, changed); window.removeEventListener('keydown', key); };
  }, [notify, t, offersUndo]);
}
