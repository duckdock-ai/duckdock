import { stopTrying, takeDraft, tryingIds, useDraftAsked, useTrying } from './trying';
import { SlashList, useSlash } from './SlashMenu';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { PulseNote } from '../platform/PulseNote';
import type { Pulse } from '../../../server/src/agents/pulse.shared';
import { ranByPerson } from '../../../server/src/chat/ran.shared';
import { modelFailure } from '../../../server/src/agents/providers.shared';
import { showSection } from '../platform/route';
import { ContextChips, MentionList, useChatContext, useMention } from '../platform/ChatContext';
import { Button } from '@astryxdesign/core/Button';
import { VoiceWave, type WaveMode } from './VoiceWave';
import { ChatComposer, ChatDictationButton, ChatLayout, ChatSendButton, ChatMessage, ChatMessageBubble, ChatMessageList, ChatSystemMessage } from '@astryxdesign/core/Chat';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import type { Section } from '../platform/route';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { AgentText, feedOf, Steps } from './Feed';
import { LeadBlob } from '../agents/Blob';
import { Text } from '@astryxdesign/core/Text';
import { api, decisionOf, onChat, type ChatLine, type ChatQuestion, type Project, type State, type Task } from '../platform/api';
import { showTask } from '../platform/route';
import { useT } from '../platform/i18n';
import { useVoice } from './useVoice';
import { draftKey, keepDraft, QuoteSelection, quoted, SaidText, useUnsent } from './composing';
import { Asides, type Aside } from './Asides';
import { QuestionCard } from './QuestionCard';
import { TurnSummary } from './ContextMeter';
import { LineActions, RewoundNote, useBranching, type LineDoing } from './branching';

interface Attachment { type: string; data: string; url: string }
interface Queued { id: string; text: string; images: string[]; sender: string }
interface Fetched { messages: ChatLine[]; busy: boolean; question?: ChatQuestion | null; queued?: Queued[]; rewound?: boolean; conversation?: string; asides?: Aside[] }
const ASIDE_WORD = '/btw ';
const MAX_IMAGES = 6;
const MAX_BYTES = 5_242_880;
const THUMB_KEY_CHARS = 40;

const readImage = (file: File) => new Promise<Attachment>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(reader.error);
  reader.onload = () => { const url = String(reader.result); resolve({ type: file.type, url, data: url.slice(url.indexOf(',') + 1) }); };
  reader.readAsDataURL(file);
});

interface Live { text: string; tool: string; pulse: Pulse | null }
const IDLE: Live = { text: '', tool: '', pulse: null };

const THINKING_BLOB = 22;
function useConversation(projectId: string) {
  const path = `/projects/${projectId}/chat`;
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<Live>(IDLE);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [question, setQuestion] = useState<ChatQuestion | null>(null);
  const [queued, setQueued] = useState<Queued[]>([]);
  const [rewound, setRewound] = useState(false);
  const [conversation, setConversation] = useState('');
  const [asides, setAsides] = useState<Aside[]>([]);
  useEffect(() => {
    const fetchChat = () => api<Fetched>(path)
      .then((d) => { setLines(d.messages); setBusy(d.busy); setQuestion(d.question ?? null); setQueued(d.queued ?? []); setRewound(!!d.rewound); setConversation(d.conversation ?? ''); setAsides(d.asides ?? []); setState('ready'); })
      .catch(() => setState('failed'));
    void fetchChat();
    return onChat((s) => {
      if (s.type === 'chat_update') { if (s.message.project_id === projectId) setLines((l) => l.map((x) => (x.id === s.message.id ? s.message : x))); }
      else if (s.type === 'chat') { if (s.message.project_id === projectId) setRewound(false); if (s.message.project_id === projectId) setLines((l) => (l.some((x) => x.id === s.message.id) ? l : [...l, s.message])); }
      else if (s.project_id === projectId) {
        if (s.type === 'chat_busy') { setBusy(s.busy); if (!s.busy) setLive(IDLE); }
        else if (s.type === 'chat_draft') setLive({ text: s.text, tool: s.tool, pulse: s.pulse });
        else if (s.type === 'chat_question') setQuestion(s.question);
        else if (s.type === 'chat_aside') void api<Fetched>(path).then((d) => setAsides(d.asides ?? [])).catch(() => {});
        else if (s.type === 'chat_queue') void api<Fetched>(path).then((d) => setQueued(d.queued ?? [])).catch(() => {});
        else { setLines([]); setLive(IDLE); void fetchChat(); }
      }
    });
  }, [path, projectId]);
  return { path, lines, busy, setBusy, live, state, question, queued, rewound, conversation, asides };
}

function useAttachments(notify: (m: string) => void) {
  const t = useT();
  const [images, setImages] = useState<Attachment[]>([]);
  const addFiles = (files: Iterable<File>) => {
    const picked = [...files].filter((f) => f.type.startsWith('image/'));
    if (!picked.length) return false;
    if (picked.some((f) => f.size > MAX_BYTES)) notify(t.chat.imageTooBig);
    if (images.length + picked.length > MAX_IMAGES) notify(t.chat.imageLimit);
    void Promise.all(picked.filter((f) => f.size <= MAX_BYTES).map(readImage))
      .then((added) => setImages((list) => [...list, ...added].slice(0, MAX_IMAGES)))
      .catch((e) => notify(String(e?.message ?? e)));
    return true;
  };
  const removeAt = (i: number) => setImages((list) => list.filter((_, at) => at !== i));
  const clear = () => setImages([]);
  return { images, addFiles, removeAt, clear };
}

function QueuedMessages({ queued, onTake }: { queued: Queued[]; onTake: (id: string, edit: boolean) => void }) {
  const t = useT();
  if (!queued.length) return null;
  return (
    <div className="chat-queue" aria-label={t.chat.queued}>
      <Text type="supporting" color="secondary">{t.chat.queued}</Text>
      {queued.map((q) => (
        <div key={q.id} className="chat-queued">
          <span title={q.text}>{q.text || t.chat.queuedPicture}</span>
          <button type="button" onClick={() => onTake(q.id, true)}>{t.chat.queuedEdit}</button>
          <button type="button" aria-label={t.chat.queuedRemove} title={t.chat.queuedRemove} onClick={() => onTake(q.id, false)}>×</button>
        </div>
      ))}
    </div>
  );
}

function Attachments({ images, onRemove }: { images: Attachment[]; onRemove: (i: number) => void }) {
  const t = useT();
  if (!images.length) return null;
  return (
    <div className="chat-attachments">
      {images.map((image, i) => (
        <button key={image.url.slice(-THUMB_KEY_CHARS) + i} className="chat-thumb" title={t.chat.removeImage} aria-label={t.chat.removeImage} onClick={() => onRemove(i)}>
          <img src={image.url} alt="" />
        </button>
      ))}
    </div>
  );
}

interface ToolsProps { context: ReturnType<typeof useChatContext>; voice: ReturnType<typeof useVoice>; onAttach: () => void; onAside: () => void; onSettings: (s: Section) => void }
function ComposerTools({ context, voice, onAttach, onAside, onSettings }: ToolsProps) {
  const t = useT();
  const { dictation, talk } = voice;
  const voiceItem = (lang: string, label: string) => ({ label: `${voice.voice === lang ? '✓ ' : ''}${label}`, onClick: () => voice.setVoice(lang) });
  return (
    <>
      <DropdownMenu
        button={{ label: '+', 'aria-label': t.chat.add, variant: 'ghost', size: 'sm' }} hasChevron={false} placement="above" alignment="start" menuWidth={260}
        items={[
          { label: t.chat.attach, description: t.chat.attachHint, onClick: onAttach },
          { label: t.chat.aside.ask, description: t.chat.aside.hint, onClick: onAside },
          { label: `${context.tells ? '✓ ' : ''}${t.chat.tellScreen}`, description: t.chat.tellScreenHint, onClick: () => context.setTells(!context.tells) },
          { type: 'divider' },
          { label: t.services.title, onClick: () => onSettings('services') },
          { label: t.settings.skills, onClick: () => onSettings('skills') },
          { label: t.settings.project, onClick: () => onSettings('project') },
          { type: 'section', title: t.chat.voiceLanguage, items: [voiceItem('', t.chat.voiceAuto), voiceItem('ru-RU', 'Русский'), voiceItem('en-US', 'English')] },
        ]}
      />
      <ChatDictationButton dictation={dictation} size="sm" label={t.chat.dictate} isHiddenWhenUnsupported />
      {dictation.isSupported && voice.canSpeak && (
        <button type="button" className={`voice-btn${talk ? ' on' : ''}`} onClick={voice.toggleTalk} aria-pressed={talk} title={talk ? t.chat.voiceStop : t.chat.voiceMode} aria-label={talk ? t.chat.voiceStop : t.chat.voiceMode}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.5 6.5v3M5.25 4v8M8 2.5v11M10.75 4.5v7M13.5 6.5v3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
      )}
    </>
  );
}

interface MessagesProps { project: Project; chat: ReturnType<typeof useConversation>; doing: LineDoing; onPost: (text: string) => void; notify: (m: string) => void }
function Messages({ project, chat, doing, onPost, notify }: MessagesProps) {
  const t = useT();
  const { lines, busy, live, state, question } = chat;
  const lastAsked = lines.findLast((line) => line.role === 'user')?.id ?? 0;
  return (
    <ChatMessageList density="compact" align="top">
      {state === 'ready' && !lines.length && (
        <div className="chat-empty">
          <Text type="supporting" color="secondary">{t.chat.empty}</Text>
          <Button size="sm" variant={project.pipeline_id ? 'secondary' : 'primary'} label={t.chat.setup.label} onClick={() => onPost(t.chat.setup.text)} />
          {t.chat.examples.map((q) => <Button key={q} size="sm" label={q} onClick={() => onPost(q)} />)}
        </div>
      )}
      {state === 'failed' && <ChatSystemMessage>{t.chat.failed}</ChatSystemMessage>}
      {feedOf(lines).map((item) => (item.kind === 'steps' ? <Steps key={item.id} lines={item.lines} /> : <Line key={item.line.id} line={item.line} doing={doing} past={item.line.id < lastAsked} />))}
      {busy && live.text && (
        <ChatMessage sender="assistant" name={t.chat.agent}>
          <ChatMessageBubble variant="ghost"><AgentText text={live.text} /></ChatMessageBubble>
        </ChatMessage>
      )}
      {question && <QuestionCard key={question.id} question={question} onAnswer={(answers) => { api(`${chat.path}/answer`, 'POST', { id: question.id, answers }).catch((e: Error) => notify(e.message)); }} onDismiss={() => { api(`${chat.path}/dismiss`, 'POST', { id: question.id }).catch((e: Error) => notify(e.message)); }} />}
      {busy && !question && <div className="tool-line working"><LeadBlob size={THINKING_BLOB} busy chatty="beside" saying={live.tool} /><code>{live.tool || (live.text ? t.chat.writing : t.chat.thinking)}</code><PulseNote pulse={live.pulse} /></div>}
    </ChatMessageList>
  );
}

const hasPicks = (...lists: (unknown[] | null)[]) => lists.some((list) => list !== null);
const hasContext = (context: { screen: unknown; silent: unknown; about: unknown[] }) => !!context.screen || !!context.silent || context.about.length > 0;

function TryingChip({ name }: { name: string }) {
  const t = useT();
  return <div className="chat-trying"><Text type="supporting">{t.chat.trying(name)}</Text><Button size="sm" variant="ghost" label={t.chat.stopTrying} onClick={stopTrying} /></div>;
}

export function MainChat({ project, state: dock, tasks, onSettings, notify }: { project: Project; state: State; tasks: Task[]; onSettings: (s: Section) => void; notify: (m: string) => void }) {
  const t = useT();
  const context = useChatContext(project, dock, tasks);
  const chat = useConversation(project.id);
  const { busy } = chat;
  const unsent = useUnsent(draftKey(project.id, chat.conversation));
  const { draft, setDraft } = unsent;
  const attachments = useAttachments(notify);
  const { images, addFiles } = attachments;
  const picker = useRef<HTMLInputElement>(null);
  const branching = useBranching({ path: chat.path, busy, notify, onBack: (text, files, branch) => { if (branch) keepDraft(draftKey(project.id, branch), text); else if (text) setDraft(text); addFiles(files); } });
  const takeQueued = (id: string, edit: boolean) => {
    api<{ text: string }>(`${chat.path}/queue/${id}`, 'DELETE')
      .then((taken) => { if (edit) setDraft((d) => (d.trim() ? `${d}\n${taken.text}` : taken.text)); })
      .catch((e: Error) => notify(e.message));
  };
  const voice = useVoice({
    projectId: project.id, busy, notify,
    onPhrase: (phrase) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${phrase.trim()}` : phrase.trim())),
    onPause: () => send(draft),
  });
  const { dictation, talk } = voice;
  const onPaste = (e: ClipboardEvent) => { if (addFiles(e.clipboardData.files)) e.preventDefault(); };
  const onDrop = (e: DragEvent) => { if (addFiles(e.dataTransfer.files)) e.preventDefault(); };

  const post = (text: string, attached: Attachment[]) =>
    api(chat.path, 'POST', { text, images: attached.map(({ type, data }) => ({ type, data })), looking: context.payload(), trying: tryingIds() }).catch((e) => notify(e.message));
  function send(text: string) {
    const whole = text.trim();
    if (!whole && !images.length) return;
    voice.stopHearing();
    if (talk) chat.setBusy(true);
    void post(whole, images);
    unsent.clear(); attachments.clear();
  }
  const trial = useTrying();
  const asked = useDraftAsked();
  useEffect(() => { const taken = asked ? takeDraft() : ''; if (taken) setDraft(taken); }, [asked, setDraft]);
  const mention = useMention(draft, setDraft, context);
  const slash = useSlash(draft, setDraft, project.id, notify);
  const waveMode: WaveMode | null = !talk ? null : voice.speaking > 0 ? 'speaking' : busy ? 'thinking' : 'listening';
  const talkState = waveMode ? { speaking: t.chat.voiceSpeaking, thinking: t.chat.voiceThinking, listening: t.chat.voiceListening }[waveMode] : '';

  return (
    <div className="mainchat" onKeyDownCapture={(e) => { slash.onKey(e); if (!e.defaultPrevented) mention.onKey(e); }} onPaste={onPaste} onDrop={onDrop} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}>
      <ChatLayout
        key={chat.conversation}
        density="compact"
        composer={
          <ChatComposer
            density="compact"
            value={dictation.isListening && dictation.interimTranscript ? `${draft} ${dictation.interimTranscript}`.trimStart() : draft}
            onChange={setDraft}
            onSubmit={send}
            isStopShown={busy}
            onStop={() => { api(`${chat.path}/stop`, 'POST').catch((e) => notify(e.message)); }}
            placeholder={t.chat.placeholder}
            sendButton={<span className="chat-send"><ChatSendButton /></span>}
            drawer={trial || waveMode || images.length || hasPicks(mention.found, slash.found) || hasContext(context) || chat.queued.length || chat.rewound || chat.asides.length ? (
              <>
              {trial && <TryingChip name={trial.name} />}
              {waveMode && <VoiceWave mode={waveMode} label={talkState} />}
              <Asides asides={chat.asides} path={chat.path} notify={notify} />
              {chat.rewound && <RewoundNote onRestore={branching.restore} />}
              <QueuedMessages queued={chat.queued} onTake={takeQueued} />
              <SlashList slash={slash} />
              <MentionList mention={mention} />
              <ContextChips context={context} />
              <Attachments images={images} onRemove={attachments.removeAt} />
              </>
            ) : undefined}
            footerActions={<ComposerTools context={context} voice={voice} onAttach={() => picker.current?.click()} onAside={() => setDraft((d) => (d.startsWith(ASIDE_WORD) ? d : `${ASIDE_WORD}${d}`))} onSettings={onSettings} />}
          />
        }
      >
        <Messages project={project} chat={chat} doing={branching} onPost={(text) => void post(text, [])} notify={notify} />
      </ChatLayout>
      <div className={`chat-under${talk ? ' talking' : ''}`} aria-live="polite">
        {talkState && <Text type="supporting" color="secondary" maxLines={1}>{talkState}</Text>}
      </div>
      <QuoteSelection onQuote={(text) => setDraft((d) => `${d.trim() ? `${d.trimEnd()}\n\n` : ''}${quoted(text)}`)} />
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = ''; }} />
    </div>
  );
}

function DecisionCard({ line }: { line: ChatLine }) {
  const t = useT();
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState('');
  const decision = decisionOf(line);
  if (!decision) return null;
  const pick = (option: number) => {
    setSending(option); setError('');
    api(`/projects/${line.project_id}/chat/decide`, 'POST', { message_id: line.id, option })
      .catch((e: Error) => setError(e.message)).finally(() => setSending(null));
  };
  const decided = decision.chosen !== null || decision.outdated === true;
  return (
    <div className={`ask decision${decided ? ' decided' : ''}`}>
      <div className="decision-head"><span className="chip">{decision.outdated ? t.chat.decisionOutdated : t.chat.decision}</span><button type="button" className="link" onClick={() => showTask(line.project_id, decision.task_id)}>{t.chat.decisionTask}</button></div>
      <Markdown density="compact" components={MARKDOWN_PARTS}>{decision.summary}</Markdown>
      {decision.options.map((o, i) => (
        <button type="button" key={i} className={`ask-option${decision.chosen === i ? ' on' : ''}`} disabled={decided || sending !== null} onClick={() => pick(i)}>
          <span className="ask-mark" aria-hidden="true">{i + 1}</span>
          <span><b>{o.label}{i === 0 && !decided ? <em className="decision-first">{t.chat.decisionAdvised}</em> : null}</b><small>{t.chat.decisionActions[o.action] ?? o.action}{o.comment ? `: ${o.comment}` : ''}</small></span>
        </button>
      ))}
      {error && !decision.outdated && <span className="decision-error" role="alert">{error}</span>}
      {decision.outdated && <Text type="supporting" color="secondary">{t.chat.decisionOutdatedHint}</Text>}
      {decided && decision.result && <Text type="supporting" color="secondary">{decision.result}</Text>}
    </div>
  );
}

function FailureLine({ line }: { line: ChatLine }) {
  const t = useT();
  const failure = modelFailure(line.text);
  if (!failure) return null;
  const words = t.models.failures[failure.reason];
  return (
    <div className="ran-line failed">
      <Text weight="semibold">{t.chat.leadFailed(words.label)}</Text>
      <Text type="supporting">{words.fix}</Text>
      <pre>{failure.detail}</pre>
      <div className="row"><Button size="sm" variant="primary" label={t.chat.openModels} onClick={() => showSection('models')} /></div>
    </div>
  );
}

const MS_IN_SECOND = 1000;

function RanLine({ line }: { line: ChatLine }) {
  const t = useT();
  const ran = ranByPerson(line.text);
  if (!ran) return null;
  const seconds = (ran.ms / MS_IN_SECOND).toFixed(1);
  return (
    <div className={`ran-line ${ran.ok ? '' : 'failed'}`}>
      <div className="row"><code>{ran.command}</code><span className="spacer" /><Text type="supporting" color="secondary">{ran.ok ? t.chat.ranOk(seconds) : t.chat.ranFailed(seconds)}</Text></div>
      <pre>{ran.output || t.chat.ranEmpty}</pre>
    </div>
  );
}

function Line({ line, doing, past = false }: { line: ChatLine; doing: LineDoing; past?: boolean }) {
  const t = useT();
  if (line.role === 'tool') return <Steps lines={[line]} />;
  if (line.role === 'system') return <ChatSystemMessage>{line.text}</ChatSystemMessage>;
  if (line.role === 'decision') return <DecisionCard line={line} />;
  if (line.role === 'shell') return <RanLine line={line} />;
  if (line.role === 'failure') return <FailureLine line={line} />;
  if (line.role === 'summary') return <TurnSummary line={line} />;
  const time = new Date(line.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  const mine = line.role === 'user';
  const images = JSON.parse(line.images || '[]') as string[];
  return (
    <ChatMessage className="chat-line" sender={mine ? 'user' : 'assistant'} name={`${mine ? t.chat.you : t.chat.agent} · ${time}`}>
      <ChatMessageBubble variant={mine ? 'filled' : 'ghost'}>
        {images.length > 0 && (
          <span className="chat-images">
            {images.map((name) => <a key={name} href={`/api/chat-images/${name}`} target="_blank" rel="noreferrer"><img src={`/api/chat-images/${name}`} alt="" loading="lazy" /></a>)}
          </span>
        )}
        {mine ? <SaidText text={line.text} /> : <AgentText text={line.text} past={past} />}
      </ChatMessageBubble>
      <LineActions line={line} doing={doing} />
    </ChatMessage>
  );
}
