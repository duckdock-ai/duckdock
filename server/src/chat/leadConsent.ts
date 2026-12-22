import { ASK_CHOICES, getAsk, getProject, type Ask, type AskChoice, type Project } from '../db.js';
import { commandNamed, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { members } from '../people/people.ee.js';
import { answerAsk, openAsk, optionsOf, parkAsk, patternsOf, personKey, toldOf } from '../flows/asks.js';
import { decide, type Asking } from '../flows/permissions.js';
import { reasonOf } from '../flows/askReason.js';
import { asking, settleQuestion, type Lane } from './chatQuestions.js';
import { sendChat } from './chat.js';

export interface ConsentPlace { project: Project; asked: boolean; sender?: PersonRef | undefined; signal: AbortSignal; conversationId: string }
export interface Consent { command: string; shown: string; about: string; lasting: boolean }

const APP = 'app';
const ONLY_ONCE: AskChoice[] = ['once', 'refuse'];
const shownOnScreen = new Map<string, Lane>();

const askingOf = (place: ConsentPlace, command: string): Asking => ({
  kind: APP, subject: command, where: { folder: place.project.repo_path, boxed: false },
  scoped: { project: place.project.id, person: personKey(place.sender?.id), step: '', agent: '', task: '', session: place.conversationId },
});
export const leadAllowed = (place: ConsentPlace, command: string): boolean => decide(askingOf(place, command)).effect === 'allow';

const FIRST_SENTENCE = /^(.+?)[.:](\s|$)/;
const lowered = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
function actOf(command: string): string {
  const named = Object.entries(m().leadActs).find(([name]) => name === command)?.[1];
  if (named) return named;
  const description = commandNamed(command)?.description ?? '';
  return lowered(FIRST_SENTENCE.exec(description)?.[1] ?? description) || command;
}
const consentQuestion = (consent: Pick<Consent, 'command' | 'shown'>): string => m().leadAsks(actOf(consent.command), consent.shown);
const consentWhat = (consent: Pick<Consent, 'command' | 'shown'>): string => { const act = actOf(consent.command); return `${act.charAt(0).toUpperCase()}${act.slice(1)}${consent.shown ? `: ${consent.shown}` : ''}`; };

const LEAD_WORDS: Record<string, () => string> = { once: () => m().leadAllow, refuse: () => m().leadDeny };
function labelOf(ask: Ask, choice: string): string {
  const own = Object.entries(LEAD_WORDS).find(([key]) => key === choice)?.[1];
  if (own) return own();
  const choices = m().ask.buttons;
  const named = Object.entries(choices).find(([key]) => key === choice)?.[1] ?? choice;
  return choice === 'project' || choice === 'always' ? `${named}: ${patternsOf(ask).join(', ')}` : named;
}
const refusalOf = (ask: Ask): string | null => (ask.choice !== 'refuse' ? null : ask.note ? m().leadRefusedWhy(ask.note) : m().leadRefused);

async function onScreen(place: ConsentPlace, ask: Ask, consent: Consent): Promise<string | null> {
  const labels = optionsOf(ask).map((choice) => ({ label: labelOf(ask, choice), choice }));
  const question = consentQuestion(consent);
  const lane: Lane = { projectId: place.project.id, conversationId: place.conversationId };
  shownOnScreen.set(ask.id, lane);
  try {
    const reply = await asking(lane, { questions: [{ question, header: m().leadAsksHeader, multiSelect: false, options: labels.map(({ label }) => ({ label, description: '' })) }] }, place.signal, { ...reasonOf(ask), project_id: ask.project_id });
    const now = getAsk(ask.id);
    if (now?.status === 'answered') return refusalOf(now);
    const said = reply.answers?.[question];
    if (!said) return m().ask.nobodyHere;
    const picked = labels.find(({ label }) => label === said)?.choice;
    const choice = ASK_CHOICES.find((one) => one === picked);
    return refusalOf(answerAsk(ask.id, choice ?? 'refuse', choice ? '' : said, { kind: 'operator', person: place.sender }));
  } finally {
    shownOnScreen.delete(ask.id);
  }
}

export async function leadConsent(place: ConsentPlace, consent: Consent): Promise<string | null> {
  const decision = decide(askingOf(place, consent.command));
  if (decision.effect === 'deny') return decision.reason;
  if (decision.effect === 'allow') return null;
  const ask = openAsk({
    kind: APP, asker: 'lead', subject: consent.command, input: { shown: consent.shown }, risk: consent.about, why: consentWhat(consent), place: place.project.repo_path,
    project_id: place.project.id, conversation_id: place.conversationId, agent: '', person: place.sender?.id ?? null,
    patterns: consent.lasting ? [consent.command] : null, cause_rule_id: decision.rule, ...(consent.lasting ? {} : { options: ONLY_ONCE }),
  });
  if (!place.asked) { parkAsk(ask); return m().ask.nobodyHere; }
  const refusal = await onScreen(place, ask, consent);
  if (refusal === m().ask.nobodyHere) parkAsk(ask);
  if (refusal === null) decide(askingOf(place, consent.command));
  return refusal;
}

function afterAnswer(askId: string): void {
  const lane = shownOnScreen.get(askId);
  if (lane) { settleQuestion(lane, { answers: null, why: 'replaced' }); return; }
  const ask = getAsk(askId);
  if (!ask || ask.asker !== 'lead' || ask.status !== 'answered' || !ask.choice || !getProject(ask.project_id)) return;
  const sender = members().find((person) => person.id === ask.person);
  sendChat(ask.project_id, toldOf(ask, ask.choice, ask.note), { sender, conversationId: ask.conversation_id ?? undefined });
}
when('askAnswered', ({ askId }) => afterAnswer(askId));
