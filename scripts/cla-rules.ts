export const SIGNATURE_SENTENCE = 'I have read the contributor licence agreement and I agree to it.';
export const RECHECK_COMMAND = '/cla-check';
export const COMMENT_MARKER = '<!-- duckdock:cla-check -->';
export const AGREEMENT_PATH = 'CONTRIBUTOR_LICENSE_AGREEMENT.md';
export const DESCRIPTION_MAX = 140;

const SIGNATURE = /^i have read the contributor licen[cs]e agreement and i agree to it\.?$/;
const SHORT_SHA = 7;

export type Account = { id: number; login: string; bot: boolean };
export type CommitAuthor = { sha: string; name: string; account: Account | null };
export type Standing = 'exempt' | 'signed' | 'missing';
export type Signers = { accounts: Account[]; unlinked: CommitAuthor[] };
export type Verdict = { state: 'success' | 'failure'; description: string; comment: string };

export const isSignature = (body: string): boolean => SIGNATURE.test(body.trim().replace(/\s+/g, ' ').toLowerCase());

export const whoMustSign = (opener: Account, commits: CommitAuthor[]): Signers => {
  const accounts = new Map<number, Account>();
  const unlinked: CommitAuthor[] = [];
  for (const account of [opener, ...commits.map((commit) => commit.account)]) {
    if (account && !account.bot) accounts.set(account.id, account);
  }
  for (const commit of commits) if (!commit.account) unlinked.push(commit);
  return { accounts: [...accounts.values()], unlinked };
};

const missingPart = (missing: Account[]): string[] => missing.length === 0 ? [] : [
  'To sign, post a comment on this pull request with exactly this sentence:',
  '',
  `> ${SIGNATURE_SENTENCE}`,
  '',
  `Not signed yet: ${missing.map((one) => `@${one.login}`).join(', ')}.`,
  '',
];

const unlinkedPart = (unlinked: CommitAuthor[]): string[] => unlinked.length === 0 ? [] : [
  `The author email of ${unlinked.map((one) => `\`${one.sha.slice(0, SHORT_SHA)}\` (${one.name})`).join(', ')} is not linked to a GitHub account, so nobody can sign for it.`,
  'Add that email to your GitHub account (Settings, Emails), or rewrite the commits with an email that is linked, then push again.',
  '',
];

const description = (missing: number, unlinked: number): string => {
  if (missing > 0) return `${missing} author${missing === 1 ? '' : 's'} still to sign the contributor licence agreement`;
  if (unlinked > 0) return `${unlinked} commit${unlinked === 1 ? ' has an author' : 's have authors'} not linked to a GitHub account`;
  return 'Every author has signed the contributor licence agreement';
};

export const verdict = (standings: Map<Account, Standing>, unlinked: CommitAuthor[], agreementUrl: string): Verdict => {
  const missing = [...standings].filter(([, standing]) => standing === 'missing').map(([account]) => account);
  const passed = missing.length === 0 && unlinked.length === 0;
  const lines = passed
    ? [COMMENT_MARKER, '### Contributor licence agreement', '', 'Every author of this pull request has signed the agreement. Thank you.']
    : [
      COMMENT_MARKER,
      '### Contributor licence agreement',
      '',
      `Thank you for the pull request. Before it can be merged, every author of its commits signs the [contributor licence agreement](${agreementUrl}) once. The contribution stays yours; the agreement lets the project publish it under its licences.`,
      '',
      ...missingPart(missing),
      ...unlinkedPart(unlinked),
      `The check runs again after a signature and after every push. Comment \`${RECHECK_COMMAND}\` to run it by hand.`,
    ];
  return { state: passed ? 'success' : 'failure', description: description(missing.length, unlinked.length).slice(0, DESCRIPTION_MAX), comment: lines.join('\n') };
};
