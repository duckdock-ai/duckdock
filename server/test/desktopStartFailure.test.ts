import { expect, test } from 'bun:test';
import { RELEASES_PAGE, startFailureNotice } from '../../desktop/src/app/startFailure.js';
import { DESKTOP_TEXTS } from '../../desktop/src/app/texts.js';

const LONG_LOG = Array.from({ length: 40 }, (_, at) => `    at applyJournaled (migrate.ts:${at})`).join('\n');
const newer = { newerData: true, log: LONG_LOG };

test('data from a newer DuckDock is one plain sentence and a way to the releases, without the stack', () => {
  const notice = startFailureNotice(DESKTOP_TEXTS.en, newer, false);
  expect(notice.message).toBe('This data was made by a newer version of DuckDock. Install the newest version.');
  expect(notice.detail).toBe('');
  expect(notice.actions.map((action) => [action.kind, action.label])).toEqual([['releases', 'Open the releases page'], ['details', 'Show details'], ['quit', 'Quit DuckDock']]);
  expect(RELEASES_PAGE).toBe('https://github.com/duckdock-ai/duckdock/releases/latest');
});

test('Show details puts the server log under the sentence', () => {
  const notice = startFailureNotice(DESKTOP_TEXTS.en, newer, true);
  expect(notice.message).toBe('This data was made by a newer version of DuckDock. Install the newest version.');
  expect(notice.detail).toBe(LONG_LOG);
  expect(notice.actions.map((action) => action.kind)).toEqual(['releases', 'quit']);
});

test('the same notice in Russian', () => {
  const notice = startFailureNotice(DESKTOP_TEXTS.ru, newer, false);
  expect(notice.message).toBe('Эти данные созданы более новой версией DuckDock. Установите последнюю версию.');
  expect(notice.actions.map((action) => action.label)).toEqual(['Открыть страницу выпусков', 'Показать подробности', 'Выйти из DuckDock']);
});

test('any other failed start keeps the server log in the message', () => {
  const notice = startFailureNotice(DESKTOP_TEXTS.en, { newerData: false, log: 'boom' }, false);
  expect(notice.message).toBe('DuckDock did not start');
  expect(notice.detail).toBe('The DuckDock server did not answer. The last lines of its log:\n\nboom');
  expect(notice.actions.map((action) => action.kind)).toEqual(['quit']);
});
