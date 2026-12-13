import { listAgents, updateAgent } from '../db.js';
import { messagesIn, type Language, type Messages } from '../platform/i18n.js';

const starterTexts = (words: Messages) => [
  { about: words.seedAbout.coder, prompt: words.seedCoder },
  { about: words.seedAbout.reviewer, prompt: words.seedReviewer },
  { about: words.seedAbout.researcher, prompt: words.seedResearcher },
];

export function starterAgentsFollow(from: Language, to: Language) {
  if (from === to) return;
  const before = starterTexts(messagesIn(from));
  const after = starterTexts(messagesIn(to));
  for (const agent of listAgents()) {
    const at = before.findIndex((text) => text.prompt === agent.prompt);
    const was = before[at];
    const now = after[at];
    if (!was || !now) continue;
    updateAgent(agent.id, { prompt: now.prompt, about: agent.about === was.about || agent.about === '' ? now.about : agent.about });
  }
}
