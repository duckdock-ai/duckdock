import { listChat, type Conversation } from '../db.js';
import { personOf, type Actor } from '../platform/command.js';
import { signedBy } from '../people/people.ee.js';
import { asidesOf } from './aside.js';
import { chatBusy, chatHeld, chatQueue } from './chat.js';
import { chatQuestion } from './chatQuestions.js';
import { openDraft } from './drafts.js';
import { liveTurnOf } from './liveTurn.js';

export const conversationShown = (open: Conversation, actor: Actor) => ({ messages: listChat(open.id), busy: chatBusy(open.id), question: chatQuestion(open.id), queued: chatQueue(open.id), held: chatHeld(open.id), rewound: open.rewound > 0, conversation: open.id, mode: open.mode, shared: open.shared === 1, mine: open.person_id === signedBy(personOf(actor)), asides: asidesOf(open.id), live: liveTurnOf(open.id), draft: openDraft(open.id) });
