import { describe, expect, test } from 'bun:test';
import { referenceMentions, scannedFile } from '../../scripts/reference-names.js';

describe('reference names in the repository', () => {
  test('a planted mention of a studied product is found with its line', () => {
    expect(referenceMentions('The canvas.\nSteps are grouped as in OpenClaw and n8n.')).toEqual([
      { line: 2, name: 'OpenClaw' },
      { line: 2, name: 'n8n' },
    ]);
  });

  test('an integration cited as a design reference is found', () => {
    expect(referenceMentions('Filters show as chips, like Linear.').map(({ name }) => name)).toEqual(['like Linear']);
    expect(referenceMentions('The list is cut as Codex does.').map(({ name }) => name)).toEqual(['as Codex does']);
    expect(referenceMentions('Like Codex, nothing runs in the background.').map(({ name }) => name)).toEqual(['Like Codex']);
    expect(referenceMentions('Codex keeps the same set in front.').map(({ name }) => name)).toEqual(['Codex keeps']);
    expect(referenceMentions("The patch is Codex's format.").map(({ name }) => name)).toEqual(["Codex's"]);
  });

  test('an integration named as a service or a runtime passes', () => {
    expect(referenceMentions('Connect Linear, Jira and Notion, or sign in to Codex. Some services (such as Linear) offer OAuth.')).toEqual([]);
  });

  test('a model id that carries a product name passes', () => {
    expect(referenceMentions('{"nousresearch/hermes-4-405b":{"context":131072}}')).toEqual([]);
  });

  test('the legal notices and binary files are not scanned', () => {
    expect(scannedFile('THIRD_PARTY.md')).toBe(false);
    expect(scannedFile('web/public/icon.png')).toBe(false);
    expect(scannedFile('docs/architecture.md')).toBe(true);
  });
});
