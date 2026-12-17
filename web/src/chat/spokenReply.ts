interface Signal { type: string; message?: { conversation_id?: string | null; role: string; text: string } }

export const spokenReply = (s: Signal, conversation: string): string | null =>
  s.type === 'chat' && s.message && conversation !== '' && s.message.conversation_id === conversation && s.message.role === 'agent' ? s.message.text : null;
