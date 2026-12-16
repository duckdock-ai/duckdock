import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Text } from '@astryxdesign/core/Text';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { PullAccessStep, PullRemoteStep, PullSetup as Setup } from '../../../server/src/shapes/pulls.shared';
import { command } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

type Words = Dict['pulls']['setup'];
type Notify = (text: string, act?: () => void) => void;
export type ConnectGithub = (onClose: () => void) => ReactNode;
const COPIED_MS = 1800;
const OWNER_PLACEHOLDER = '/OWNER/';

export function usePullSetup(projectId: string, stamp: string): { setup: Setup | null; reload: () => void } {
  const [setup, setSetup] = useState<Setup | null>(null);
  const reload = useCallback(() => { command<Setup>('pull.setup', { project_id: projectId }).then(setSetup).catch(() => setSetup(null)); }, [projectId]);
  useEffect(() => { reload(); }, [reload, stamp]);
  return { setup, reload };
}

function CommandLine({ words, line }: { words: Words; line: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(line).then(() => { setCopied(true); setTimeout(() => setCopied(false), COPIED_MS); });
  return (
    <div className="pull-setup-command">
      <Code>{line}</Code>
      <Button size="sm" variant="ghost" label={copied ? words.copied : words.copy} onClick={copy} />
    </div>
  );
}

function RemoteStep({ words, step, place }: { words: Words; step: PullRemoteStep; place: number }) {
  return (
    <li className="pull-setup-step">
      <span className="pull-setup-place" aria-hidden>{place}</span>
      <div className="pull-setup-body">
        <Text weight="semibold">{words.remoteTitle}</Text>
        <Text color="secondary" wordBreak="break-word">{words.remoteText(step.folder)}</Text>
        {step.others.map((other) => <Text key={other.remote} type="supporting" color="secondary">{words.remoteOther(other.remote, other.host)}</Text>)}
        <Text type="supporting" className="pull-setup-label">{words.remoteHave}</Text>
        <CommandLine words={words} line={step.add} />
        {step.add.includes(OWNER_PLACEHOLDER) && <Text type="supporting" color="secondary">{words.ownerHint}</Text>}
        <Text type="supporting" className="pull-setup-label">{words.remoteCreate}</Text>
        <CommandLine words={words} line={step.create} />
      </div>
    </li>
  );
}

interface AccessProps { words: Words; step: PullAccessStep; place: number; busy: boolean; onConnect: () => void; onGh: () => void; onCheck: () => void }
function AccessStep({ words, step, place, busy, onConnect, onGh, onCheck }: AccessProps) {
  const gh = step.gh;
  return (
    <li className="pull-setup-step">
      <span className="pull-setup-place" aria-hidden>{place}</span>
      <div className="pull-setup-body">
        <Text weight="semibold">{words.accessTitle}</Text>
        <Text color="secondary">{gh ? words.accessText : words.accessMember}</Text>
        <div className="pull-setup-acts">
          <Button size="sm" variant="primary" label={words.connect} isDisabled={busy} onClick={onConnect} />
          {gh?.login && <Button size="sm" variant="secondary" label={words.useGh(gh.login)} isDisabled={busy} onClick={onGh} />}
        </div>
        {gh?.installed && !gh.login && (
          <>
            <Text type="supporting" className="pull-setup-label">{words.ghSignIn}</Text>
            <CommandLine words={words} line={gh.sign_in} />
            <div className="pull-setup-acts"><Button size="sm" variant="secondary" label={words.check} isDisabled={busy} onClick={onCheck} /></div>
          </>
        )}
      </div>
    </li>
  );
}

interface Props { setup: Setup; projectId: string; connect: ConnectGithub; onChanged: () => void; notify: Notify }
export function PullSetup({ setup, projectId, connect, onChanged, notify }: Props) {
  const t = useT();
  const words = t.pulls.setup;
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = () => command('pull.sync', { project_id: projectId }).finally(onChanged);
  const takeGh = () => {
    setBusy(true);
    command('host.cli_connect', { service: 'github' }).then(() => { notify(words.ghConnected); return changed(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <section className="home-none pull-setup">
      <span className="flow-icon"><NavIcon name="pulls" /></span>
      <b>{words.title}</b>
      <Text color="secondary">{words.line}</Text>
      <ol className="pull-setup-steps">
        {setup.steps.map((step, at) => (step.kind === 'remote'
          ? <RemoteStep key={step.kind} words={words} step={step} place={at + 1} />
          : <AccessStep key={step.kind} words={words} step={step} place={at + 1} busy={busy} onConnect={() => setConnecting(true)} onGh={takeGh} onCheck={onChanged} />))}
      </ol>
      {connecting && connect(() => { setConnecting(false); void changed(); })}
    </section>
  );
}
