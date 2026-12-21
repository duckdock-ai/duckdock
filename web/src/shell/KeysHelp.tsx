import { useEffect, useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { DialogHeader } from '@astryxdesign/core/Dialog';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Text } from '@astryxdesign/core/Text';
import { useT, type Dict } from '../platform/i18n';
import { inComposer, layerOpen, typingIn } from '../platform/keys';
import { viewLabels } from '../platform/viewLabels';
import { GO_VIEWS, goKeysOf } from './goKeys';
import { MAP_SHORTCUTS } from '../review/mapTools';

const HELP_KEY = '?';
const DIALOG_WIDTH = 640;

interface KeyRow { keys: string[]; what: string }
interface KeyGroup { title: string; rows: KeyRow[] }

function keyGroups(t: Dict): KeyGroup[] {
  const k = t.keysHelp;
  return [
    { title: k.chat, rows: [
      { keys: ['enter'], what: k.send }, { keys: ['shift+enter'], what: k.newLine }, { keys: ['shift+tab'], what: k.mode },
      { keys: ['up'], what: k.earlier }, { keys: ['/'], what: k.commands }, { keys: ['@'], what: k.mention }, { keys: ['!'], what: k.run }, { keys: [HELP_KEY], what: k.help },
    ] },
    { title: k.busy, rows: [
      { keys: ['enter'], what: k.nextStep }, { keys: ['tab', 'mod+enter'], what: k.now }, { keys: ['alt+enter'], what: k.afterTurn }, { keys: ['esc'], what: k.stop },
    ] },
    { title: k.asks, rows: [{ keys: ['1'], what: k.pickFirst }, { keys: ['2'], what: k.pickSecond }, { keys: ['3'], what: k.pickThird }, { keys: ['esc'], what: k.deny }] },
    { title: k.goTo, rows: GO_VIEWS.flatMap((view) => { const keys = goKeysOf(view); return keys ? [{ keys: [keys], what: viewLabels(t)[view] }] : []; }) },
    { title: k.tasks, rows: [{ keys: ['alt+up', 'alt+down'], what: k.nextTask }, { keys: ['esc'], what: k.closeTask }] },
    { title: t.review.map, rows: MAP_SHORTCUTS.map((shortcut) => ({ keys: [shortcut.combo], what: t.review.mapKeys[shortcut.act] })) },
    { title: k.elsewhere, rows: [{ keys: ['mod+k'], what: k.findAnything }, { keys: ['mod+p'], what: k.findFile }, { keys: ['mod+z'], what: k.undo }, { keys: ['shift+mod+z'], what: k.redo }] },
  ];
}

const emptyComposer = (target: EventTarget | null) => inComposer(target) && target instanceof HTMLElement && !(target instanceof HTMLTextAreaElement ? target.value : target.textContent ?? '').trim();

export function KeysHelp() {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== HELP_KEY || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || layerOpen()) return;
      if (typingIn(e.target) && !emptyComposer(e.target)) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  if (!open) return null;
  return (
    <Dialog isOpen onOpenChange={setOpen} width={DIALOG_WIDTH} padding={4}>
      <DialogHeader title={t.keysHelp.title} subtitle={t.keysHelp.subtitle} onOpenChange={setOpen} />
      <div className="keys-help">
        {keyGroups(t).map((group) => (
          <section key={group.title} className="keys-group" aria-label={group.title}>
            <Text weight="semibold">{group.title}</Text>
            <dl>
              {group.rows.map((row) => (
                <div key={row.what} className="keys-row">
                  <dt>{row.keys.map((one, i) => <span key={one} className="keys-one">{i > 0 && <Text type="supporting" color="secondary">{t.keysHelp.or}</Text>}<Kbd keys={one} /></span>)}</dt>
                  <dd><Text type="supporting" color="secondary">{row.what}</Text></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
