import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { SetupChecked, SetupFix, SetupItem, SetupStatus, SetupStep, SetupStepId } from '../../../server/src/admin/setup.shared';
import { RECHECK_QUERY, SETUP_STATE } from '../../../server/src/admin/setup.shared';
import { api } from './api';
import { useQuery } from '@tanstack/react-query';
import { LIST, listQuery, refreshList } from './lists';
import { NavIcon } from './icons';
import { useT } from './i18n';

const LATER = 'setup_later';
export const INTRO_AGAIN = 'duckdock-intro-again';
type Check = { at: 'running' } | { at: 'done'; result: SetupChecked };
export type SetupAction = { label: string; run: () => void } | null;

const setupQuery = (stamp: string) => listQuery(LIST.setup, [stamp], () => api<SetupStatus>('/setup').catch(() => null));
const reloadSetup = () => { void refreshList(LIST.setup); };
const recheckSetup = () => { api<SetupStatus>(`/setup?${RECHECK_QUERY}`).catch(() => null).finally(reloadSetup); };

export function useSetup(stamp: string) {
  const status = useQuery(setupQuery(stamp)).data ?? null;
  return { status, load: reloadSetup, recheck: recheckSetup };
}

export function useSetupOpen(stamp: string): number {
  const { status } = useSetup(stamp);
  return status ? status.steps.filter((step) => step.required && step.state !== SETUP_STATE.done).length : 0;
}

export const putIntroAway = (away: boolean) => api('/settings', 'PATCH', { [LATER]: away ? 'on' : 'off' });

function StepMark({ step, n }: { step: SetupStep; n: number }) {
  if (step.state === SETUP_STATE.done) return <span className="setup-mark done" aria-hidden="true"><NavIcon name="check" /></span>;
  return <span className={`setup-mark ${step.state}`} aria-hidden="true">{n}</span>;
}

function CommandFix({ command, label, onChecked }: { command: string; label: string; onChecked: () => void }) {
  const words = useT().setup;
  const [copied, setCopied] = useState(false);
  return (
    <div className="setup-fix">
      <span className="setup-fix-label">{label}</span>
      <div className="setup-command"><code>{command}</code><Button size="sm" variant="ghost" label={copied ? words.copied : words.copy} onClick={() => { void navigator.clipboard.writeText(command).then(() => setCopied(true)); }} /></div>
      <Button size="sm" variant="ghost" label={words.checkAgain} onClick={onChecked} />
    </div>
  );
}

function ActionFix({ label, act, onChecked }: { label: string; act: () => Promise<unknown>; onChecked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const go = () => { setBusy(true); setFailed(''); act().then(onChecked).catch((e: Error) => setFailed(e.message)).finally(() => setBusy(false)); };
  return (
    <div className="setup-fix">
      <Button size="sm" variant="primary" label={label} isLoading={busy} isDisabled={busy} onClick={go} />
      {failed && <span className="setup-result bad">{failed}</span>}
    </div>
  );
}

function Items({ items, onChecked }: { items: SetupItem[]; onChecked: () => void }) {
  const words = useT().setup;
  const [copied, setCopied] = useState('');
  return (
    <ul className="setup-items">
      {items.map((item) => (
        <li key={item.name} className={item.ready ? 'ready' : ''}>
          <span className="setup-item-name">{item.name}</span>
          {item.ready ? <span className="setup-item-ready"><NavIcon name="check" />{words.readyShort}</span> : <code>{item.command}</code>}
          {!item.ready && item.command && <Button size="sm" variant="ghost" label={copied === item.name ? words.copied : words.copy} onClick={() => { void navigator.clipboard.writeText(item.command).then(() => setCopied(item.name)); }} />}
        </li>
      ))}
      <li className="setup-items-foot"><Button size="sm" variant="ghost" label={words.checkAgain} onClick={onChecked} /></li>
    </ul>
  );
}

function Fix({ fix, onChecked }: { fix: SetupFix; onChecked: () => void }) {
  if (fix.kind === 'setting') return <ActionFix label={fix.label} act={() => api('/settings', 'PATCH', { [fix.key]: fix.value })} onChecked={onChecked} />;
  if (fix.kind === 'run') return <ActionFix label={fix.label} act={() => api(`/commands/${encodeURIComponent(fix.name)}`, 'POST', fix.input)} onChecked={onChecked} />;
  return <CommandFix command={fix.command} label={fix.label} onChecked={onChecked} />;
}

function StepRow({ step, n, check, action, onCheck, onChecked }: { step: SetupStep; n: number; check: Check | undefined; action: SetupAction; onCheck: () => void; onChecked: () => void }) {
  const words = useT().setup;
  const running = check?.at === 'running';
  return (
    <li className={`setup-step ${step.state}`} style={{ animationDelay: `calc(${n} * var(--setup-stagger))` }}>
      <StepMark step={step} n={n} />
      <div className="setup-text">
        <div className="setup-line">
          <span className="setup-name">{step.title}</span>
          {!step.required && <span className="setup-tag">{words.optional}</span>}
        </div>
        {step.benefit && <p className="setup-benefit">{step.benefit}</p>}
        <span className="setup-value">{step.value}</span>
        {step.hint && <p className="setup-hint">{step.hint}</p>}
        {step.fix && step.state !== SETUP_STATE.done && <Fix fix={step.fix} onChecked={onChecked} />}
        {step.items && <Items items={step.items} onChecked={onChecked} />}
        {check?.at === 'done' && <p className={`setup-result ${check.result.ok ? 'ok' : 'bad'}`}><span className="setup-dot" aria-hidden="true" />{check.result.detail}</p>}
      </div>
      <div className="setup-actions">
        {step.checkable && <Button variant="ghost" size="sm" label={running ? words.checking : words.check} isDisabled={running} onClick={onCheck} />}
        {action && step.state !== SETUP_STATE.done && <Button variant={step.state === SETUP_STATE.todo ? 'primary' : 'secondary'} size="sm" label={action.label} onClick={action.run} />}
      </div>
    </li>
  );
}

export function SetupChecklist({ steps, actions = {}, onChecked }: { steps: SetupStep[]; actions?: Partial<Record<SetupStepId, SetupAction>>; onChecked: () => void }) {
  const [checks, setChecks] = useState<Partial<Record<SetupStepId, Check>>>({});
  const check = (id: SetupStepId) => {
    setChecks((now) => ({ ...now, [id]: { at: 'running' } }));
    api<SetupChecked>('/setup/check', 'POST', { step: id })
      .catch((e: Error): SetupChecked => ({ ok: false, detail: e.message }))
      .then((result) => { setChecks((now) => ({ ...now, [id]: { at: 'done', result } })); onChecked(); });
  };
  return (
    <ol className="setup-steps">
      {steps.map((s, i) => <StepRow key={s.id} step={s} n={i + 1} check={checks[s.id]} action={actions[s.id] ?? null} onCheck={() => check(s.id)} onChecked={onChecked} />)}
    </ol>
  );
}
