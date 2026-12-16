import { afterAll, beforeEach, expect, test } from 'bun:test';
import { forgetSetting, getSetting, setSetting } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import { configGet, configSet, languageFollow } from '../src/settings/config.js';

const operator = { kind: 'operator' } as const;
const member: Actor = { kind: 'operator', person: { id: 'p1', name: 'Anna', manage: false, effects: ['read', 'write'] } };
const LANGUAGE = 'language';
const CHOSEN = 'language_chosen';
const startedIn = getLanguage();
const storedAtStart = getSetting(LANGUAGE);

beforeEach(() => { forgetSetting(CHOSEN); setSetting(LANGUAGE, 'en'); setLanguage('en'); });
afterAll(() => { forgetSetting(CHOSEN); if (storedAtStart) setSetting(LANGUAGE, storedAtStart); setLanguage(startedIn); });

test('until someone picks a language, DuckDock speaks the language of the browser that opened it', () => {
  expect(run(languageFollow, { locale: 'ru-RU' }, operator)).toEqual({ language: 'ru', followed: true });
  expect(getLanguage()).toBe('ru');
  expect(getSetting(LANGUAGE)).toBe('ru');
  expect(run(configGet, { key: LANGUAGE }, operator)[0]).toMatchObject({ key: LANGUAGE, value: '' });
  expect(run(languageFollow, { locale: 'en-GB' }, operator)).toEqual({ language: 'en', followed: true });
  expect(getLanguage()).toBe('en');
});

test('a picked language stays whatever the browser says, even when it was the one already shown', () => {
  run(languageFollow, { locale: 'ru' }, operator);
  run(configSet, { key: LANGUAGE, value: 'ru' }, operator);
  expect(run(configGet, { key: LANGUAGE }, operator)[0]).toMatchObject({ value: 'ru' });
  expect(run(languageFollow, { locale: 'en-US' }, operator)).toEqual({ language: 'ru', followed: false });
  expect(getLanguage()).toBe('ru');
});

test('the browser of someone who does not manage DuckDock leaves its language alone', () => {
  expect(() => run(languageFollow, { locale: 'ru-RU' }, member)).toThrow();
  expect(getLanguage()).toBe('en');
});
