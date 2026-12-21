import { useEffect, useEffectEvent } from 'react';
import type { PanelView } from '../../../server/src/platform/screens.shared';
import { layerOpen, typingIn } from '../platform/keys';
import type { Dict } from '../platform/i18n';

export const GO_KEY = 'g';
const GO_WAIT_MS = 1500;

export const GO_VIEWS: readonly PanelView[] = ['mine', 'board', 'live', 'memory', 'agents', 'pipelines', 'state', 'week', 'review', 'pulls', 'evals', 'customize', 'settings'];
const GO_KEYS: Partial<Record<PanelView, string>> = {
  mine: 'f', board: 'b', live: 'l', memory: 'k', agents: 'a', pipelines: 'p',
  state: 's', week: 'w', review: 'r', pulls: 'u', evals: 'e', customize: 'c', settings: ',',
};

export const goSaid = (t: Dict, view: PanelView): string | undefined => { const key = GO_KEYS[view]; return key ? t.keysHelp.goThen(key) : undefined; };
export const goKeysOf = (view: PanelView): string | undefined => { const key = GO_KEYS[view]; return key ? `${GO_KEY} ${key}` : undefined; };

const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !typingIn(e.target) && !layerOpen();

export function useGoKeys(go: (view: PanelView) => void) {
  const onGo = useEffectEvent(go);
  useEffect(() => {
    let armed = 0;
    const key = (e: KeyboardEvent) => {
      if (!plain(e)) return;
      const pressed = e.key.toLowerCase();
      if (armed && Date.now() - armed < GO_WAIT_MS) {
        armed = 0;
        const view = GO_VIEWS.find((one) => GO_KEYS[one] === pressed);
        if (view) { e.preventDefault(); onGo(view); }
        return;
      }
      armed = pressed === GO_KEY && !e.shiftKey ? Date.now() : 0;
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
}
