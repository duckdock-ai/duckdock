import { afterAll, expect, test } from 'bun:test';
import { getSetting, setSetting } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { configGet, configSet, keptSettings, machineSettings, settingValue } from '../src/settings/config.js';
import { THEME_SETTING } from '../src/platform/theme.shared.js';

const operator = { kind: 'operator' } as const;
afterAll(() => { setSetting('machine_slots', ''); setSetting(THEME_SETTING, 'system'); });

test('a stored value that fails its check is kept as it is while DuckDock uses the default', () => {
  setSetting('machine_slots', 'lots');
  expect(machineSettings().slots).toBeNull();
  expect(getSetting('machine_slots')).toBe('lots');
  expect(run(configGet, { key: 'machine_slots' }, operator)[0]).toMatchObject({ key: 'machine_slots', value: '', kept: 'lots' });
  expect(keptSettings()).toContainEqual({ key: 'machine_slots', kept: 'lots', value: '' });

  setSetting(THEME_SETTING, 'purple');
  expect(settingValue(THEME_SETTING)).toBe('system');
  expect(getSetting(THEME_SETTING)).toBe('purple');
});

test('setting a valid value clears the kept one', () => {
  setSetting('machine_slots', 'lots');
  run(configSet, { key: 'machine_slots', value: '3' }, operator);
  expect(machineSettings().slots).toBe(3);
  expect(run(configGet, { key: 'machine_slots' }, operator)[0]?.kept).toBeUndefined();
  expect(keptSettings().some((one) => one.key === 'machine_slots')).toBe(false);
});
