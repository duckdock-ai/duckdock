import { useCallback, useEffect, useRef, useState } from 'react';
import { useSpeechRecognition } from '@astryxdesign/core/Chat';
import { onChat } from '../platform/api';
import { useT } from '../platform/i18n';
import { spokenReply } from './spokenReply';

const SPEECH_PAUSE = 1400;
const SPOKEN_CHARS = 220;
const LISTEN_AGAIN_MS = 350;
const VOICE_KEY = 'duckdock.voice';

export function speakable(markdown: string): string[] {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/[`*_#>~]/g, '')
    .replace(/\s+/g, ' ').trim();
  const parts: string[] = [];
  for (const sentence of plain.match(/[^.!?…]+[.!?…]*\s*/g) ?? []) {
    const last = parts[parts.length - 1];
    if (last !== undefined && last.length + sentence.length <= SPOKEN_CHARS) parts[parts.length - 1] = last + sentence; else parts.push(sentence);
  }
  return parts.map((x) => x.trim()).filter(Boolean);
}

interface VoiceOptions {
  conversation: string;
  busy: boolean;
  onPhrase: (phrase: string) => void;
  onPause: () => void;
  notify: (m: string) => void;
}

export function useVoice({ conversation, busy, onPhrase, onPause, notify }: VoiceOptions) {
  const t = useT();
  const [voice, setVoiceState] = useState(localStorage.getItem(VOICE_KEY) ?? '');
  const setVoice = (lang: string) => { localStorage.setItem(VOICE_KEY, lang); setVoiceState(lang); };
  const [talk, setTalk] = useState(false);
  const [speaking, setSpeaking] = useState(0);
  const pause = useRef(0);
  const pauseEnd = useRef(onPause);
  useEffect(() => { pauseEnd.current = onPause; });
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const dictation = useSpeechRecognition({
    lang: voice || (t.time.locale === 'ru' ? 'ru-RU' : 'en-US'), continuous: true, interimResults: true,
    onTranscript: (_, isFinal) => { if (!isFinal) window.clearTimeout(pause.current); },
    onResult: (phrase) => {
      onPhrase(phrase);
      if (talk) { window.clearTimeout(pause.current); pause.current = window.setTimeout(() => pauseEnd.current(), SPEECH_PAUSE); }
    },
    onError: (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { notify(t.chat.micDenied); setTalk(false); } },
  });
  const { isListening, start, stop, abort } = dictation;
  const say = useCallback((text: string) => {
    const lang = voice || (/[а-яё]/i.test(text) ? 'ru-RU' : 'en-US');
    for (const part of speakable(text)) {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = lang;
      u.onend = u.onerror = () => setSpeaking((n) => Math.max(0, n - 1));
      setSpeaking((n) => n + 1);
      window.speechSynthesis.speak(u);
    }
  }, [voice]);
  useEffect(() => {
    if (!talk) return;
    return onChat((s) => { const reply = spokenReply(s, conversation); if (reply !== null) say(reply); });
  }, [talk, conversation, say]);
  const quiet = () => { window.clearTimeout(pause.current); if (canSpeak) window.speechSynthesis.cancel(); setSpeaking(0); };
  const toggleTalk = () => {
    quiet();
    if (talk) abort(); else if (!isListening) start();
    setTalk(!talk);
  };
  useEffect(() => {
    if (!talk) return;
    if (busy || speaking > 0) { if (isListening) abort(); return; }
    if (isListening) return;
    const timer = window.setTimeout(() => start(), LISTEN_AGAIN_MS);
    return () => window.clearTimeout(timer);
  }, [talk, busy, speaking, isListening, start, abort]);
  useEffect(() => () => { window.clearTimeout(pause.current); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }, []);
  const stopHearing = () => {
    window.clearTimeout(pause.current);
    if (isListening) { if (talk) abort(); else stop(); }
  };
  return { voice, setVoice, talk, toggleTalk, speaking, canSpeak, dictation, stopHearing };
}
