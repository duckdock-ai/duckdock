import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { signedReply } from '../services/serviceCommands.js';
import type { HostConnection } from './github.js';

const LINKED_READ = 10;
const ISSUE_OPEN = 'OPEN';

export async function commentOn(c: HostConnection, repo: string, number: number, body: string): Promise<boolean> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'POST', path: `/repos/${repo}/issues/${number}/comments`, body: JSON.stringify({ body }) });
  return reply.ok;
}

export async function closePull(c: HostConnection, repo: string, number: number): Promise<boolean> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'PATCH', path: `/repos/${repo}/pulls/${number}`, body: JSON.stringify({ state: 'closed' }) });
  return reply.ok;
}

export async function closeIssue(c: HostConnection, repo: string, number: number): Promise<boolean> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'PATCH', path: `/repos/${repo}/issues/${number}`, body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) });
  return reply.ok;
}

export interface LinkedIssue { repo: string; number: number }
const LINKED = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { closingIssuesReferences(first: ${LINKED_READ}) { nodes { number state repository { nameWithOwner } } } } } }`;
const linkedShape = z.object({ data: z.object({ repository: z.object({ pullRequest: z.object({ closingIssuesReferences: z.object({ nodes: z.array(z.object({ number: z.number(), state: z.string(), repository: z.object({ nameWithOwner: z.string() }) })) }) }).nullable() }).nullable() }).nullable().default(null) });

export async function linkedIssues(c: HostConnection, repo: string, number: number): Promise<LinkedIssue[]> {
  const [owner = '', name = ''] = repo.split('/');
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'POST', path: '/graphql', body: JSON.stringify({ query: LINKED, variables: { owner, name, number } }) });
  const parsed = reply.ok ? linkedShape.safeParse(readJson(reply.text, z.unknown(), null)) : null;
  const nodes = parsed?.success ? parsed.data.data?.repository?.pullRequest?.closingIssuesReferences.nodes ?? [] : [];
  return nodes.filter((one) => one.state === ISSUE_OPEN).map((one) => ({ repo: one.repository.nameWithOwner, number: one.number }));
}
