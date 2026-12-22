import { useEffect, useState } from 'react';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { api, command } from '../platform/api';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { useConfigValues } from './useConfigValues';

interface MachineStatus { mem_free: number; machine_slots: number; machine_taken: number; memory_floor: number }
const STATUS_EVERY_MS = 5_000;
const MB_PER_GB = 1024;
const BYTES_PER_GB = 1_073_741_824;
const MAX_SLOTS = 64;
const MAX_OWN_STEPS = 128;
const MAX_CHECKS = 64;
const FLOOR_STEP_GB = 0.5;
const SLOTS = 'machine_slots';
const OWN_STEPS = 'machine_own_steps';
const CHECKS = 'machine_checks';
const FLOOR = 'memory_floor_mb';
const HOLD_REPEATS = 'hold_repeat_limit';
const MAX_HOLD_REPEATS = 20;

function useMachineStatus(): MachineStatus | null {
  const [status, setStatus] = useState<MachineStatus | null>(null);
  useEffect(() => {
    const load = () => { command<MachineStatus>('machine.status').then(setStatus).catch(() => setStatus(null)); };
    load();
    const timer = setInterval(load, STATUS_EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  return status;
}

export function MachineSettings({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const words = t.machine;
  const [values, setValues] = useConfigValues(notify);
  const status = useMachineStatus();
  const tenths = (value: number) => value.toLocaleString(t.time.locale, { maximumFractionDigits: 1 });
  const gb = (bytes: number) => tenths(bytes / BYTES_PER_GB);
  const chosen = (key: string): number | null => (values[key] ? Number(values[key]) : null);
  const save = (key: string, value: number | null) => {
    const text = value !== null && Number.isFinite(value) && value > 0 ? String(Math.round(value)) : '';
    setValues((all) => ({ ...all, [key]: text }));
    (text ? api(`/config/${key}`, 'PUT', { value: text }) : api(`/config/${key}`, 'DELETE')).catch((e: Error) => notify(e.message));
  };
  const floorMb = chosen(FLOOR);
  return (
    <SettingGroup mark="machine" title={words.title} hint={status ? words.now(status.machine_taken, status.machine_slots, gb(status.mem_free)) : words.hint}>
      <SettingRow mark={SLOTS} label={words.slots} hint={chosen(SLOTS) === null && status ? words.byMemory(status.machine_slots) : undefined}>
        <NumberInput label={words.slots} isLabelHidden value={chosen(SLOTS)} onChange={(v) => save(SLOTS, v)} min={1} max={MAX_SLOTS} isIntegerOnly hasClear placeholder={status ? String(status.machine_slots) : ''} />
      </SettingRow>
      <SettingRow mark={OWN_STEPS} label={words.ownSteps} hint={chosen(OWN_STEPS) === null ? words.ownStepsDefault : undefined}>
        <NumberInput label={words.ownSteps} isLabelHidden value={chosen(OWN_STEPS)} onChange={(v) => save(OWN_STEPS, v)} min={1} max={MAX_OWN_STEPS} isIntegerOnly hasClear />
      </SettingRow>
      <SettingRow mark={CHECKS} label={words.checks} hint={words.checksHint}>
        <NumberInput label={words.checks} isLabelHidden value={chosen(CHECKS)} onChange={(v) => save(CHECKS, v)} min={1} max={MAX_CHECKS} isIntegerOnly hasNumberSteppers />
      </SettingRow>
      <SettingRow mark={FLOOR} label={words.floor} hint={floorMb === null && status ? words.floorDefault(gb(status.memory_floor)) : undefined}>
        <NumberInput label={words.floor} isLabelHidden value={floorMb === null ? null : floorMb / MB_PER_GB} onChange={(v) => save(FLOOR, v === null ? null : v * MB_PER_GB)} min={0} step={FLOOR_STEP_GB} formatValue={tenths} units={words.gb} hasClear />
      </SettingRow>
      <SettingRow mark={HOLD_REPEATS} label={words.holdRepeats}>
        <NumberInput label={words.holdRepeats} isLabelHidden value={chosen(HOLD_REPEATS)} onChange={(v) => save(HOLD_REPEATS, v)} min={1} max={MAX_HOLD_REPEATS} isIntegerOnly hasNumberSteppers />
      </SettingRow>
    </SettingGroup>
  );
}
