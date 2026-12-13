import { describe, expect, test } from 'bun:test';
import { COMMENT_MARKER, DESCRIPTION_MAX, SIGNATURE_SENTENCE, isSignature, verdict, whoMustSign, type Account, type CommitAuthor, type Standing } from '../../scripts/cla-rules.js';

const ada: Account = { id: 1, login: 'ada', bot: false };
const lin: Account = { id: 2, login: 'lin', bot: false };
const dependabot: Account = { id: 3, login: 'dependabot[bot]', bot: true };
const commit = (sha: string, account: Account | null, name = account?.login ?? 'someone'): CommitAuthor => ({ sha, name, account });
const URL = 'https://example.invalid/cla';

describe('the contributor licence agreement check', () => {
  test('the published sentence signs, with any spacing, case or final dot', () => {
    expect(isSignature(SIGNATURE_SENTENCE)).toBe(true);
    expect(isSignature('  i have read the contributor licence agreement\nand I agree to it  ')).toBe(true);
    expect(isSignature('I have read the contributor license agreement and I agree to it.')).toBe(true);
  });

  test('a sentence inside other text or a different sentence does not sign', () => {
    expect(isSignature(`Sure. ${SIGNATURE_SENTENCE}`)).toBe(false);
    expect(isSignature('I have read the contributor licence agreement')).toBe(false);
    expect(isSignature('/cla-check')).toBe(false);
  });

  test('the opener and every commit author sign once each, bots never', () => {
    const signers = whoMustSign(ada, [commit('a1', ada), commit('b2', lin), commit('c3', lin), commit('d4', dependabot)]);
    expect(signers.accounts.map((one) => one.login)).toEqual(['ada', 'lin']);
    expect(signers.unlinked).toEqual([]);
  });

  test('a commit whose author has no GitHub account is named apart', () => {
    const signers = whoMustSign(ada, [commit('e5f6a7b8c9', null, 'Somebody')]);
    expect(signers.accounts).toEqual([ada]);
    expect(signers.unlinked.map((one) => one.sha)).toEqual(['e5f6a7b8c9']);
  });

  test('everyone signed or exempt passes and thanks the authors', () => {
    const result = verdict(new Map<Account, Standing>([[ada, 'signed'], [lin, 'exempt']]), [], URL);
    expect(result.state).toBe('success');
    expect(result.comment.startsWith(COMMENT_MARKER)).toBe(true);
    expect(result.comment).toContain('Thank you');
  });

  test('a missing signature fails and tells who signs and how', () => {
    const result = verdict(new Map<Account, Standing>([[ada, 'signed'], [lin, 'missing']]), [], URL);
    expect(result.state).toBe('failure');
    expect(result.description).toBe('1 author still to sign the contributor licence agreement');
    expect(result.comment).toContain(`> ${SIGNATURE_SENTENCE}`);
    expect(result.comment).toContain('@lin');
    expect(result.comment).not.toContain('@ada');
    expect(result.comment).toContain(URL);
  });

  test('an unlinked commit fails even when every account signed', () => {
    const result = verdict(new Map<Account, Standing>([[ada, 'signed']]), [commit('e5f6a7b8c9', null, 'Somebody')], URL);
    expect(result.state).toBe('failure');
    expect(result.comment).toContain('`e5f6a7b` (Somebody)');
    expect(result.comment).not.toContain(SIGNATURE_SENTENCE);
    expect(result.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
});
