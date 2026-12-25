import { EpicChecklist } from './EpicChecklist';
import { conversationEpics } from './epicSteps';
import { useConversationPictures } from './taskPictures';
import { PictureScope } from '../platform/pictureScope';
import { waitingNow } from './waitingLines';
import { MOD_KEY } from '../platform/modKey';
import { tasksForMe } from '../../../server/src/notify/projectState.shared';
import { useSnoozes } from '../platform/snoozes';
import { stopTrying, takeDraft, tryingIds, useDraftAsked, useTrying } from './trying';
import { SlashList, useSlash } from './SlashMenu';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { ranByPerson } from '../../../server/src/chat/ran.shared';
import { modelFailure } from '../../../server/src/agents/providers.shared';
import { showPage, showSection } from '../platform/route';
import { ContextChips, MentionList, useChatContext, useMention } from '../platform/ChatContext';
import { Button } from '@astryxdesign/core/Button';
import { VoiceWave, type WaveMode } from './VoiceWave';
import { ChatComposer, ChatDictationButton, ChatLayout, ChatMessage, ChatMessageBubble, ChatMessageList, ChatSystemMessage } from '@astryxdesign/core/Chat';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { glyphOf } from '../platform/icons';
import type { Section } from '../platform/route';
import { AgentText, feedOf, type FeedItem } from './Feed';
import { DecisionCard } from './DecisionCard';
import { useFeedWindow } from '../platform/useFeedWindow';
import { AnswerParts, LivePart } from './Answer';
import { WorkingLine } from './Working';
import { FollowAsked, JumpLatest, StickyPrompt } from './Navigation';
import { ModeSwitch, modeNamed, useLeadMode } from './ModeSwitch';
import { ContextPanel } from './ContextPanel';
import { useWidthOf } from './contextShown';
import { openPalette, useChatInPalette } from './CommandsPalette';
import type { SlashDeps } from './slashActions';
import { useConversation, type Conversation, type Queued, type Taken } from './conversation';
import { keepPrompt, usePromptHistory } from './promptHistory';
import { useAnsweredNotice } from './answered';
import type { DraftPart } from '../../../server/src/chat/turnParts.shared';
import { Text } from '@astryxdesign/core/Text';
import { api, type ChatLine, type Project, type State, type Task } from '../platform/api';
import { showTaskThread } from '../platform/taskTab';
import { FollowUpLine } from './FollowUpLine';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { isPictureName, isPictureType, MAX_ATTACHED, MAX_ATTACHED_BYTES, shownName } from '../../../server/src/chat/attached.shared';
import { sizeText } from '../platform/units';
import { inComposer } from '../platform/keys';
import { useVoice } from './useVoice';
import { draftKey, keepDraft, QuoteSelection, quoted, SaidText, useUnsent } from './composing';
import { Asides } from './Asides';
import { QuestionCard } from './QuestionCard';
import { TurnSummary } from './ContextMeter';
import { LineActions, RewoundNote, useBranching, type LineDoing } from './branching';
import { SavedLine } from './SavedLine';
import { pagesRead } from '../../../server/src/chat/reliedOn.shared';
import { CutTurnCard } from './CutTurnCard';
import { newRequestId, sendingOf, type Sending } from '../platform/requestId';
import { chatLineId, useShownLine } from '../platform/chatPlace';
import type { ListedPage } from '../platform/memoryList';
import { FirstAsks } from './FirstAsks';
import { Hint, useHint } from '../platform/Hint';

interface Attachment { type: string; data: string; url: string; name: string; size: number }
interface How { now?: boolean; after?: boolean }
const ASIDE_WORD = '/btw ';
const THUMB_KEY_CHARS = 40;

const readFile = (file: File) => new Promise<Attachment>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(reader.error);
  reader.onload = () => { const url = String(reader.result); resolve({ type: file.type, url, data: url.slice(url.indexOf(',') + 1), name: file.name, size: file.size }); };
  reader.readAsDataURL(file);
});
const BASE64_BYTES = 0.75;
const returnedOf = (back: { type: string; data: string; name?: string }): Attachment => ({ type: back.type, data: back.data, name: back.name ?? '', size: Math.round(back.data.length * BASE64_BYTES), url: `data:${back.type};base64,${back.data}` });

function useAttachments(notify: (m: string) => void) {
  const t = useT();
  const [images, setImages] = useState<Attachment[]>([]);
  const addFiles = (files: Iterable<File>) => {
    const picked = [...files];
    if (!picked.length) return false;
    const tooBig = picked.filter((f) => f.size > MAX_ATTACHED_BYTES);
    if (tooBig.length) notify(t.chat.fileTooBig(tooBig.map((f) => f.name).join(', ')));
    if (images.length + picked.length > MAX_ATTACHED) notify(t.chat.fileLimit);
    void Promise.all(picked.filter((f) => f.size <= MAX_ATTACHED_BYTES).map(readFile))
      .then((added) => setImages((list) => [...list, ...added].slice(0, MAX_ATTACHED)))
      .catch((e) => notify(String(e?.message ?? e)));
    return true;
  };
  const removeAt = (i: number) => setImages((list) => list.filter((_, at) => at !== i));
  const clear = () => setImages([]);
  const putBack = (back: { type: string; data: string; name?: string }[]) => setImages((list) => [...list, ...back.map(returnedOf)].slice(0, MAX_ATTACHED));
  return { images, addFiles, removeAt, clear, putBack };
}

interface QueueActions { onNow: (id: string) => void; onCancel: (id: string) => void }
function QueuedMessages({ queued, held, onNow, onCancel }: { queued: Queued[]; held: boolean } & QueueActions) {
  const t = useT();
  return queued.map((q) => (
    <ChatMessage key={q.id} className="chat-line chat-pending" sender="user" name={held ? t.chat.queuedHeld : q.after ? t.chat.queuedAfter : t.chat.queued}>
      <ChatMessageBubble variant="filled">{q.text ? <SaidText text={q.text} /> : t.chat.queuedPicture}</ChatMessageBubble>
      <div className="chat-pending-actions">
        <Button size="sm" variant="secondary" label={t.chat.queuedNow} tooltip={t.chat.queuedNowHint} onClick={() => onNow(q.id)} />
        <Button size="sm" variant="ghost" label={t.chat.queuedCancel} tooltip={t.chat.queuedCancelHint} onClick={() => onCancel(q.id)} />
      </div>
    </ChatMessage>
  ));
}

interface Drafted { text: string; images: number; send: () => void; after: () => void }
interface QueueWiring { chat: Pick<Conversation, 'path' | 'queued' | 'busy'>; notify: (m: string) => void; drafted: Drafted; onBack: (taken: Taken) => void }
function useQueue({ chat, notify, drafted, onBack }: QueueWiring) {
  const failed = (e: Error) => notify(e.message);
  const actions: QueueActions = {
    onCancel: (id) => { api<Taken>(`${chat.path}/queue/${id}`, 'DELETE').then(onBack).catch(failed); },
    onNow: (id) => { api(`${chat.path}/queue/${id}/now`, 'POST').catch(failed); },
  };
  const stop = () => { api(`${chat.path}/stop`, 'POST').catch(failed); };
  const hasDraft = !!drafted.text.trim() || drafted.images > 0;
  const sendNow = () => { const [first] = chat.queued; if (hasDraft) drafted.send(); else if (first) actions.onNow(first.id); };
  const nowKey = (e: KeyboardEvent) => (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) || (e.key === 'Tab' && !e.shiftKey && !e.altKey && (hasDraft || chat.queued.length > 0));
  const onKey = (e: KeyboardEvent, talk: boolean) => {
    if (!chat.busy || e.defaultPrevented) return;
    if (nowKey(e)) { e.preventDefault(); sendNow(); }
    else if (e.key === 'Enter' && e.altKey && hasDraft) { e.preventDefault(); drafted.after(); }
    else if (e.key === 'Escape' && !talk) { e.preventDefault(); stop(); }
  };
  return { actions, stop, sendNow, sendAfter: drafted.after, onKey, offersNow: chat.busy && hasDraft };
}

function SendChoices({ shown, onNow, onAfter }: { shown: boolean; onNow: () => void; onAfter: () => void }) {
  const t = useT();
  if (!shown) return null;
  return (
    <>
      <Button size="sm" variant="ghost" label={t.chat.sendAfter} tooltip={t.chat.sendAfterHint} onClick={onAfter} />
      <Button size="sm" variant="secondary" label={t.chat.sendNow} tooltip={t.chat.sendNowHint} onClick={onNow} />
    </>
  );
}

function Attachments({ images, onRemove }: { images: Attachment[]; onRemove: (i: number) => void }) {
  const t = useT();
  if (!images.length) return null;
  return (
    <div className="chat-attachments">
      {images.map((image, i) => (isPictureType(image.type)
        ? <button key={image.url.slice(-THUMB_KEY_CHARS) + i} className="chat-thumb" title={t.chat.removeImage} aria-label={t.chat.removeImage} onClick={() => onRemove(i)}><img src={image.url} alt="" /></button>
        : <button key={image.name + i} className="chat-file" title={t.chat.removeFile(image.name)} aria-label={t.chat.removeFile(image.name)} onClick={() => onRemove(i)}><NavIcon name="fileText" /><span className="chat-file-name">{image.name}</span><span className="chat-file-size">{sizeText(t.common.sizes, image.size)}</span></button>))}
    </div>
  );
}

const PlusGlyph = glyphOf('plus');
const VoiceGlyph = glyphOf('voice');

interface ToolsProps { context: ReturnType<typeof useChatContext>; voice: ReturnType<typeof useVoice>; onAttach: () => void; onAside: () => void; onSettings: (s: Section) => void }
function ComposerTools({ context, voice, onAttach, onAside, onSettings }: ToolsProps) {
  const t = useT();
  const { dictation, talk } = voice;
  return (
    <>
      <DropdownMenu
        button={{ label: t.chat.add, icon: <Icon icon={PlusGlyph} size="md" />, isIconOnly: true, variant: 'ghost' }} hasChevron={false} placement="above" alignment="start" menuWidth={260}
        items={[
          { label: t.chat.attach, description: t.chat.attachHint, onClick: onAttach },
          { label: t.chat.aside.ask, description: t.chat.aside.hint, onClick: onAside },
          { label: `${context.tells ? '✓ ' : ''}${t.chat.tellScreen}`, description: t.chat.tellScreenHint, onClick: () => context.setTells(!context.tells) },
          { type: 'divider' },
          { label: t.services.title, onClick: () => onSettings('services') },
          { label: t.settings.skills, onClick: () => onSettings('skills') },
          { label: t.settings.project, onClick: () => onSettings('project') },
        ]}
      />
      <ChatDictationButton dictation={dictation} label={t.chat.dictate} isHiddenWhenUnsupported />
      {dictation.isSupported && voice.canSpeak && (
        <ToggleButton label={talk ? t.chat.voiceStop : t.chat.voiceMode} isPressed={talk} onPressedChange={voice.toggleTalk} icon={<Icon icon={VoiceGlyph} size="md" />} isIconOnly />
      )}
    </>
  );
}

const textOfAnswer = (item: Extract<FeedItem, { kind: 'answer' }>) => item.parts.flatMap((part) => (part.kind === 'text' ? [part.line.text] : [])).join('\n\n');

function ReliedOn({ item, pages, projectId }: { item: Extract<FeedItem, { kind: 'answer' }>; pages: ListedPage[] | null; projectId: string }) {
  const t = useT();
  const read = pagesRead(item.parts.flatMap((part) => (part.kind === 'steps' ? part.lines : [])), pages ?? []);
  if (!read.length) return null;
  return (
    <p className="relied-on">
      <span>{t.chat.reliedOn}</span>
      {read.map((page) => <button key={page.id} type="button" className="link" onClick={() => showPage(projectId, page.id)}>{page.title}</button>)}
    </p>
  );
}

interface AnswerProps { item: Extract<FeedItem, { kind: 'answer' }>; live: DraftPart[]; running: boolean; past: boolean; shown: number | null; doing: LineDoing; root: string; pages: ListedPage[] | null; projectId: string }
function AnswerMessage({ item, live, running, past, shown, doing, root, pages, projectId }: AnswerProps) {
  const t = useT();
  const time = new Date(item.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  const last = item.parts.findLast((part) => part.kind === 'text');
  const lit = item.parts.some((part) => part.kind !== 'steps' && part.line.id === shown);
  return (
    <ChatMessage className={`chat-line chat-answer${lit ? ' chat-line-shown' : ''}`} sender="assistant" name={`${t.chat.agent} · ${time}`}>
      <ChatMessageBubble variant="ghost">
        <div className="answer">
          <AnswerParts parts={item.parts} running={running} past={past} root={root} />
          {live.map((part) => <LivePart key={part.key} part={part} />)}
        </div>
      </ChatMessageBubble>
      {!running && <ReliedOn item={item} pages={pages} projectId={projectId} />}
      {last?.kind === 'text' && !running && <LineActions line={{ ...last.line, text: textOfAnswer(item) }} doing={doing} />}
    </ChatMessage>
  );
}

function LiveAnswer({ parts }: { parts: DraftPart[] }) {
  const t = useT();
  return (
    <ChatMessage className="chat-line chat-answer" sender="assistant" name={t.chat.agent}>
      <ChatMessageBubble variant="ghost"><div className="answer">{parts.map((part) => <LivePart key={part.key} part={part} />)}</div></ChatMessageBubble>
    </ChatMessage>
  );
}

const holds = (item: FeedItem, id: number) => (item.kind === 'line' ? item.line.id === id : item.parts.some((part) => (part.kind === 'steps' ? part.lines.some((line) => line.id === id) : part.line.id === id)));

const lastFailure = (lines: ChatLine[]): number | null => {
  const at = lines.findLastIndex((line) => line.role === 'user');
  return lines.slice(at + 1).findLast((line) => line.role === 'failure')?.id ?? null;
};

function ChatEmpty({ project, tasks, onPost }: { project: Project; tasks: Task[]; onPost: (text: string) => void }) {
  const t = useT();
  const fresh = tasks.length === 0;
  return (
    <div className="chat-empty">
      <Text type="supporting" color="secondary">{t.chat.empty}</Text>
      {fresh && <FirstAsks projectId={project.id} onPost={onPost} />}
      <Button size="sm" variant={fresh ? 'ghost' : project.pipeline_id ? 'secondary' : 'primary'} label={t.chat.setup.label} onClick={() => onPost(t.chat.setup.text)} />
      {!fresh && t.chat.examples.map((q) => <Button key={q} size="sm" label={q} onClick={() => onPost(q)} />)}
    </div>
  );
}

const onlyGreeted = (chat: Conversation, asked: ChatLine | undefined, tasks: Task[]) => chat.state === 'ready' && chat.lines.length > 0 && !asked && !chat.busy && !tasks.length;

interface MessagesProps { project: Project; chat: Conversation; doing: LineDoing; pages: ListedPage[] | null; shown: number | null; onPost: (text: string) => void; onRetry: () => void; notify: (m: string) => void; queue: QueueActions; tasks: Task[]; me: string | null }
function Messages({ project, chat, doing, pages, shown, onPost, onRetry, notify, queue, tasks, me }: MessagesProps) {
  const t = useT();
  const { lines, busy, live, state, question } = chat;
  const asked = lines.findLast((line) => line.role === 'user');
  const lastAsked = asked?.id ?? 0;
  const items = feedOf(lines);
  const feed = useFeedWindow(items, shown === null ? -1 : items.findIndex((item) => holds(item, shown)));
  const tail = items.at(-1);
  const current = busy && tail?.kind === 'answer' && tail.id > lastAsked ? tail.id : null;
  const failure = busy ? null : lastFailure(lines);
  const greeted = onlyGreeted(chat, asked, tasks);
  const waiting = useMemo(() => waitingNow(lines), [lines]);
  const entry = (item: FeedItem) => {
    if (item.kind === 'answer') return <AnswerMessage key={`answer:${item.id}`} item={item} live={item.id === current ? live.parts : []} running={item.id === current} past={item.id < lastAsked} shown={shown} doing={doing} root={project.repo_path} pages={pages} projectId={project.id} />;
    if (item.line.role === 'follow_up') return <FollowUpLine key={item.line.id} line={item.line} tasks={tasks} notify={notify} />;
    if (item.line.role === 'waiting') return item.line.id === waiting?.at ? <WaitingLine key={item.line.id} line={item.line} tasks={tasks} me={me} /> : null;
    if (item.line.role === 'interrupted') return <CutTurnCard key={item.line.id} line={item.line} path={chat.path} notify={notify} />;
    return <Line key={item.line.id} line={item.line} doing={doing} pages={pages} shown={item.line.id === shown} past={item.line.id < lastAsked} onRetry={item.line.id === failure ? onRetry : undefined} />;
  };
  return (
    <ChatMessageList density="compact" align="top" isStreaming={busy}>
      <StickyPrompt line={asked} />
      <FollowAsked line={asked} />
      {state === 'ready' && !lines.length && <ChatEmpty project={project} tasks={tasks} onPost={onPost} />}
      {state === 'failed' && <ChatSystemMessage>{t.chat.failed}</ChatSystemMessage>}
      {feed.top}
      {feed.shown.map(entry)}
      {busy && current === null && live.parts.length > 0 && <LiveAnswer parts={live.parts} />}
      {question && <QuestionCard key={question.id} question={question} onAnswer={(answers) => { api(`${chat.path}/answer`, 'POST', { id: question.id, answers }).catch((e: Error) => notify(e.message)); }} onDismiss={() => { api(`${chat.path}/dismiss`, 'POST', { id: question.id }).catch((e: Error) => notify(e.message)); }} />}
      {conversationEpics(tasks, chat.conversation).map((epic) => <EpicChecklist key={epic.id} epic={epic} tasks={tasks} />)}
      {busy && !question && <WorkingLine live={live} lines={lines} />}
      {greeted && <div className="chat-empty"><FirstAsks projectId={project.id} onPost={onPost} /></div>}
      <QueuedMessages queued={chat.queued} held={chat.held} {...queue} />
    </ChatMessageList>
  );
}

const hasPicks = (...lists: (unknown[] | null)[]) => lists.some((list) => list !== null);
const hasContext = (context: { screen: unknown; silent: unknown; about: unknown[] }) => !!context.screen || !!context.silent || context.about.length > 0;

const placeholderOf = (t: Dict, busy: boolean, said: boolean) => (busy ? t.chat.busyKeys(MOD_KEY) : said ? t.chat.placeholder : t.chat.firstPlaceholder);

function TryingChip({ name }: { name: string }) {
  const t = useT();
  return <div className="chat-trying"><Text type="supporting">{t.chat.trying(name)}</Text><Button size="sm" variant="ghost" label={t.chat.stopTrying} onClick={stopTrying} /></div>;
}

export function MainChat({ me, project, state: dock, tasks, onSettings, notify, onBusy }: { me: string | null; project: Project; state: State; tasks: Task[]; onSettings: (s: Section) => void; notify: (m: string) => void; onBusy: (busy: boolean) => void }) {
  const t = useT();
  const context = useChatContext(project, dock, tasks);
  const chat = useConversation(project.id, me, putBack);
  const shown = useShownLine(chat.conversation, chat.lines);
  const { busy } = chat;
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  const unsent = useUnsent(draftKey(project.id, chat.conversation));
  const { draft, setDraft } = unsent;
  const attachments = useAttachments(notify);
  const { images, addFiles } = attachments;
  const picker = useRef<HTMLInputElement>(null);
  function putBack(taken: Taken) { if (taken.text) setDraft((d) => (d.trim() ? `${d.trimEnd()}\n${taken.text}` : taken.text)); attachments.putBack(taken.images); }
  const branching = useBranching({ path: chat.path, busy, notify, onBack: (text, files, branch) => { if (branch) keepDraft(draftKey(project.id, branch), text); else if (text) setDraft(text); addFiles(files); } });
  const queue = useQueue({ chat, notify, drafted: { text: draft, images: images.length, send: () => send(draft, { now: true }), after: () => send(draft, { after: true }) }, onBack: putBack });
  const history = usePromptHistory(project.id, draft, setDraft);
  useAnsweredNotice(project, busy, chat.lines);
  const pictures = useConversationPictures(chat.lines, tasks, project.repo_path, notify);
  const retry = () => { api(`${chat.path}/retry`, 'POST').catch((e: Error) => notify(e.message)); };
  const voice = useVoice({
    conversation: chat.conversation, busy, notify,
    onPhrase: (phrase) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${phrase.trim()}` : phrase.trim())),
    onPause: () => send(draft),
  });
  const { dictation, talk } = voice;
  const onPaste = (e: ClipboardEvent) => { if (addFiles(e.clipboardData.files)) e.preventDefault(); };
  const onDrop = (e: DragEvent) => { if (addFiles(e.dataTransfer.files)) e.preventDefault(); };

  const unsentSend = useRef<Sending | null>(null);
  function post(text: string, attached: Attachment[], how: How = {}) {
    const body = { text, images: attached.map(({ type, data, name }) => ({ type, data, name })), trying: tryingIds(), now: how.now === true, after: how.after === true };
    const sending = sendingOf(unsentSend.current, JSON.stringify(body), newRequestId);
    unsentSend.current = sending;
    return api(chat.path, 'POST', { ...body, looking: context.payload(), request_id: sending.id })
      .then(() => { if (unsentSend.current === sending) unsentSend.current = null; })
      .catch((e: Error) => { notify(e.message); putBack({ text, images: body.images }); });
  }
  function send(text: string, how: How = {}) {
    const whole = text.trim();
    if (!whole && !images.length) return;
    if (!images.length && slash.run(whole)) return;
    voice.stopHearing();
    if (talk) chat.setBusy(true);
    keepPrompt(project.id, whole);
    void post(whole, images, how);
    unsent.clear(); attachments.clear();
  }
  const trial = useTrying();
  const modeHint = useHint('modes');
  const asked = useDraftAsked();
  useEffect(() => { const taken = asked ? takeDraft() : ''; if (taken) setDraft(taken); }, [asked, setDraft]);
  const mention = useMention(draft, setDraft, context);
  const lead = useLeadMode(project.id, chat.conversation, notify);
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  useWidthOf(row);
  const slashDeps: SlashDeps = {
    t, projectId: project.id, conversationId: chat.conversation, path: chat.path, tasks, setDraft, notify, post: (text) => void post(text, []),
    lastAnswer: () => chat.lines.findLast((line) => line.role === 'agent')?.text ?? '',
    rewind: () => { const line = chat.lines.findLast((one) => one.role === 'user'); if (line) void branching.rewind(line); },
    takeQueued: () => { const last = chat.queued.at(-1); if (last) queue.actions.onCancel(last.id); },
    setMode: (word) => { const mode = modeNamed(t, word); if (mode) lead.pick(mode); else lead.cycle(); },
    openPalette,
  };
  useChatInPalette(slashDeps);
  const slash = useSlash(draft, slashDeps);
  const cycleMode = (e: KeyboardEvent) => { if (!e.defaultPrevented && e.key === 'Tab' && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && inComposer(e.target)) { e.preventDefault(); lead.cycle(); } };
  const waveMode: WaveMode | null = !talk ? null : voice.speaking > 0 ? 'speaking' : busy ? 'thinking' : 'listening';
  const drawerShown = [modeHint.shown, trial, waveMode, images.length, hasPicks(mention.found, slash.found), hasContext(context), chat.rewound, chat.asides.length].some(Boolean);
  const talkState = waveMode ? { speaking: t.chat.voiceSpeaking, thinking: t.chat.voiceThinking, listening: t.chat.voiceListening }[waveMode] : '';

  return (
    <div className="mainchat-row" ref={setRow}>
    <div className="mainchat" onKeyDownCapture={(e) => { slash.onKey(e); if (!e.defaultPrevented) mention.onKey(e); cycleMode(e); history.onKey(e); queue.onKey(e, talk); }} onPaste={onPaste} onDrop={onDrop} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}>
      <ChatLayout
        key={chat.conversation}
        density="compact"
        scrollButton={<JumpLatest count={feedOf(chat.lines).length} />}
        composer={
          <ChatComposer
            density="compact"
            value={dictation.isListening && dictation.interimTranscript ? `${draft} ${dictation.interimTranscript}`.trimStart() : draft}
            onChange={setDraft}
            onSubmit={send}
            isStopShown={busy}
            onStop={queue.stop}
            sendActions={<SendChoices shown={queue.offersNow} onNow={queue.sendNow} onAfter={queue.sendAfter} />}
            placeholder={placeholderOf(t, busy, chat.lines.length > 0)}
            drawer={drawerShown ? (
              <>
              {modeHint.shown && <Hint id="modes" onDismiss={modeHint.dismiss} />}
              {trial && <TryingChip name={trial.name} />}
              {waveMode && <VoiceWave mode={waveMode} label={talkState} />}
              <Asides asides={chat.asides} path={chat.path} notify={notify} />
              {chat.rewound && <RewoundNote onRestore={branching.restore} />}
              <SlashList slash={slash} />
              <MentionList mention={mention} />
              <ContextChips context={context} />
              <Attachments images={images} onRemove={attachments.removeAt} />
              </>
            ) : undefined}
            footerActions={<ComposerTools context={context} voice={voice} onAttach={() => picker.current?.click()} onAside={() => setDraft((d) => (d.startsWith(ASIDE_WORD) ? d : `${ASIDE_WORD}${d}`))} onSettings={onSettings} />}
            headerActions={<ModeSwitch lead={lead} conversation={chat.conversation} />}
          />
        }
      >
        <PictureScope value={pictures}>
          <Messages project={project} chat={chat} doing={branching} pages={context.listed} shown={shown} onPost={(text) => void post(text, [])} onRetry={retry} notify={notify} queue={queue.actions} tasks={tasks} me={me} />
        </PictureScope>
      </ChatLayout>
      <div className={`chat-under${talk ? ' talking' : ''}`} aria-live="polite">
        {talkState && <Text type="supporting" color="secondary" maxLines={1}>{talkState}</Text>}
      </div>
      <QuoteSelection onQuote={(text) => setDraft((d) => `${d.trim() ? `${d.trimEnd()}\n\n` : ''}${quoted(text)}`)} />
      <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = ''; }} />
    </div>
    <ContextPanel project={project} state={dock} me={me} lines={chat.lines} mode={lead.mode} tasks={tasks} onCompose={setDraft} notify={notify} />
    </div>
  );
}

export function FailureLine({ line, onRetry }: { line: ChatLine; onRetry?: (() => void) | undefined }) {
  const t = useT();
  const failure = modelFailure(line.text);
  if (!failure) return null;
  const words = { ...t.models.failures, ...t.chat.turnFailures }[failure.reason];
  return (
    <div className="ran-line failed">
      <Text weight="semibold">{t.chat.leadFailed(words.label)}</Text>
      <Text type="supporting">{words.fix}</Text>
      <pre>{failure.detail}</pre>
      <div className="row">
        {onRetry && <Button size="sm" variant="primary" label={t.chat.retry} tooltip={t.chat.retryHint} onClick={onRetry} />}
        {failure.reason !== 'unknown' && <Button size="sm" variant={onRetry ? 'secondary' : 'primary'} label={t.chat.openModels} onClick={() => showSection('models')} />}
      </div>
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

function WaitingLine({ line, tasks: now, me }: { line: ChatLine; tasks: Task[]; me: string | null }) {
  const t = useT();
  const { isSnoozed } = useSnoozes();
  const tasks = tasksForMe(now, me, 'mine', isSnoozed);
  if (!tasks.length) return null;
  return (
    <ChatSystemMessage>
      <span className="waiting-line">
        {t.chat.waitingYou(tasks.length)}
        {tasks.map((task) => <button key={task.id} type="button" className="link" title={task.waiting ? t.mine.kinds[task.waiting.kind].title : ''} onClick={() => showTaskThread(line.project_id, task.id)}>{task.title}</button>)}
      </span>
    </ChatSystemMessage>
  );
}

interface LineProps { line: ChatLine; doing: LineDoing; pages: ListedPage[] | null; shown: boolean; past?: boolean; onRetry?: (() => void) | undefined }
function Line({ line, doing, pages, shown, past = false, onRetry }: LineProps) {
  const t = useT();
  if (line.role === 'system') return <ChatSystemMessage>{line.text}</ChatSystemMessage>;
  if (line.role === 'decision') return <DecisionCard line={line} />;
  if (line.role === 'knowledge') return <SavedLine line={line} pages={pages} />;
  if (line.role === 'shell') return <RanLine line={line} />;
  if (line.role === 'failure') return <FailureLine line={line} onRetry={onRetry} />;
  if (line.role === 'summary') return <TurnSummary line={line} />;
  const time = new Date(line.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  const mine = line.role === 'user';
  const images = JSON.parse(line.images || '[]') as string[];
  return (
    <ChatMessage id={chatLineId(line.id)} className={`chat-line${shown ? ' chat-line-shown' : ''}`} sender={mine ? 'user' : 'assistant'} name={`${mine ? t.chat.you : t.chat.agent} · ${time}`}>
      <ChatMessageBubble variant={mine ? 'filled' : 'ghost'}>
        {images.length > 0 && (
          <span className="chat-images">
            {images.map((name) => <a key={name} href={`/api/chat-images/${name}`} target="_blank" rel="noreferrer" className={isPictureName(name) ? undefined : 'chat-file'}>{isPictureName(name) ? <img src={`/api/chat-images/${name}`} alt="" loading="lazy" /> : <><NavIcon name="fileText" /><span className="chat-file-name">{shownName(name)}</span></>}</a>)}
          </span>
        )}
        {mine ? <SaidText text={line.text} /> : <AgentText text={line.text} past={past} />}
      </ChatMessageBubble>
      <LineActions line={line} doing={doing} />
    </ChatMessage>
  );
}
