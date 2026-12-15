import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { KEY_SHAPES } from '../../../server/src/platform/secretShapes.shared';
import { api } from '../platform/api';
import { Duck } from '../platform/Duck';
import type { Dict } from '../platform/i18n';
import { SECOND_MS } from '../platform/units';

export interface MachineOpen { command: string; key_file: string }
type Stage = { kind: 'idle' } | { kind: 'opening' } | { kind: 'opened' } | { kind: 'refused'; why: string };

const MARK = 56;
const COPIED_MS = 1800;
const SIGNED_IN_CHECK_MS = 2 * SECOND_MS;
const SIGNED_IN_CHECKS = 60;
const looksLikeOtherKey = (text: string) => KEY_SHAPES.some((shape) => shape.pattern.test(text.trim()));

function useSignedInElsewhere(watching: boolean, onIn: () => void) {
  const signedIn = useEffectEvent(onIn);
  useEffect(() => {
    if (!watching) return undefined;
    let left = SIGNED_IN_CHECKS;
    const check = setInterval(() => {
      left -= 1;
      if (left <= 0) clearInterval(check);
      void api<{ signed_in: boolean }>('/session').then((session) => { if (session.signed_in) { clearInterval(check); signedIn(); } }, () => undefined);
    }, SIGNED_IN_CHECK_MS);
    return () => clearInterval(check);
  }, [watching]);
}

function useOpenBrowser(t: Dict['people']['machine'], onIn: () => void): [Stage, () => void] {
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  useSignedInElsewhere(stage.kind === 'opened', onIn);
  const press = () => {
    setStage({ kind: 'opening' });
    api<{ opened: boolean }>('/session/open-browser', 'POST', {}).then(
      (said) => setStage(said.opened ? { kind: 'opened' } : { kind: 'refused', why: t.noDesktop }),
      (e: Error) => setStage({ kind: 'refused', why: e.message }),
    );
  };
  return [stage, press];
}

function CommandLine({ t, command }: { t: Dict['people']['machine']; command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), COPIED_MS); });
  return (
    <div className="machine-step">
      <Text type="supporting" color="secondary">{t.command}</Text>
      <div className="machine-command">
        <Code>{command}</Code>
        <Button size="sm" variant="ghost" label={copied ? t.copied : t.copy} onClick={copy} />
      </div>
    </div>
  );
}

function KeyForm({ t, keyFile, onIn }: { t: Dict['people']['machine']; keyFile: string; onIn: () => void }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const typed = (value: string) => {
    if (looksLikeOtherKey(value)) { setKey(''); setError(t.notMachineKey); return; }
    setKey(value);
    setError('');
  };
  const open = () => api('/session/local', 'POST', { key: key.trim() }).then(onIn, (e: Error) => { setKey(''); setError(e.message); });
  return (
    <form className="machine-step" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void open(); }}>
      <Text type="supporting" color="secondary">{t.keyFrom}</Text>
      <Code>{keyFile}</Code>
      <div className="machine-key">
        <TextInput label={t.key} isLabelHidden placeholder={t.key} type="password" value={key} onChange={typed} status={error ? { type: 'error', message: error } : undefined} statusVariant="detached" />
        <Button type="submit" label={t.keyOpen} isDisabled={!key.trim()} />
      </div>
    </form>
  );
}

function Opened({ t }: { t: Dict['people']['machine'] }) {
  return (
    <div className="machine-opened" role="status">
      <span className="machine-opened-text"><Text weight="medium">{t.opened}</Text><Text type="supporting" color="secondary">{t.openedHint}</Text></span>
    </div>
  );
}

export function MachineEntrance({ t, open, onIn }: { t: Dict['people']['machine']; open: MachineOpen | undefined; onIn: () => void }) {
  const [stage, press] = useOpenBrowser(t, onIn);
  const [other, setOther] = useState(false);
  const pressed = stage.kind === 'opened' || stage.kind === 'refused';
  return (
    <div className="center">
      <main className="entrance machine-entrance">
        <header className="machine-head">
          <Duck size={MARK} />
          <h1 className="machine-title">DuckDock</h1>
          <Text color="secondary">{t.why}</Text>
        </header>
        <div className="machine-step">
          {stage.kind === 'opened' && <Opened t={t} />}
          {stage.kind === 'refused' && <div role="alert"><Text color="secondary">{stage.why}</Text></div>}
          <Button variant={pressed ? 'secondary' : 'primary'} size="lg" label={pressed ? t.again : t.open} isLoading={stage.kind === 'opening'} onClick={press} />
        </div>
        {open && (
          <Collapsible className="machine-other" trigger={<Text type="supporting" color="secondary">{t.other}</Text>} isOpen={other || stage.kind === 'refused'} onOpenChange={setOther}>
            <div className="machine-ways">
              <CommandLine t={t} command={open.command} />
              <KeyForm t={t} keyFile={open.key_file} onIn={onIn} />
            </div>
          </Collapsible>
        )}
      </main>
    </div>
  );
}
