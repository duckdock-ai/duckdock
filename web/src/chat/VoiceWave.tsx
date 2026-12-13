import { useEffect, useRef } from 'react';

const COLUMNS = 56;
const ROWS = 7;
const DOT = 2;
const HALF = 2;
const CENTRE = 0.5;
const FFT = 256;
const QUIET = 0.12;
const SPEAKING_SWING = 0.75;
const THINKING_SWING = 0.3;
const WAVE_SPEED = 0.004;
const WAVE_STEP = 0.32;
const SECOND_WAVE = 2.3;
const EASE = 0.25;
const MID_BYTE = 128;
const FAINT = 0.22;
const LOUDNESS = 3;

export type WaveMode = 'listening' | 'speaking' | 'thinking';

function useMicLevels(on: boolean) {
  const levels = useRef<Float32Array>(new Float32Array(COLUMNS));
  useEffect(() => {
    if (!on || !navigator.mediaDevices) return;
    const heard = levels.current;
    let stream: MediaStream | undefined;
    let audio: AudioContext | undefined;
    let frame = 0;
    let alive = true;
    navigator.mediaDevices.getUserMedia({ audio: true }).then((got) => {
      if (!alive) { got.getTracks().forEach((track) => track.stop()); return; }
      stream = got;
      audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = FFT;
      audio.createMediaStreamSource(got).connect(analyser);
      const wave = new Uint8Array(analyser.fftSize);
      const read = () => {
        analyser.getByteTimeDomainData(wave);
        const per = Math.floor(wave.length / COLUMNS);
        for (let column = 0; column < COLUMNS; column++) {
          let peak = 0;
          for (let i = 0; i < per; i++) peak = Math.max(peak, Math.abs((wave[column * per + i] ?? MID_BYTE) - MID_BYTE) / MID_BYTE);
          heard[column] = Math.min(1, peak * LOUDNESS);
        }
        frame = requestAnimationFrame(read);
      };
      read();
    }).catch(() => undefined);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      void audio?.close();
      heard.fill(0);
    };
  }, [on]);
  return levels;
}

const drawn = (mode: WaveMode, column: number, now: number, heard: number): number => {
  if (mode === 'listening') return Math.max(QUIET, heard);
  const swing = mode === 'speaking' ? SPEAKING_SWING : THINKING_SWING;
  const wave = Math.sin(column * WAVE_STEP - now * WAVE_SPEED) + Math.sin(column * WAVE_STEP * SECOND_WAVE + now * WAVE_SPEED);
  return QUIET + swing * Math.abs(wave) / HALF;
};

export function VoiceWave({ mode, label }: { mode: WaveMode; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const levels = useMicLevels(mode === 'listening');
  useEffect(() => {
    const surface = canvas.current;
    const pen = surface?.getContext('2d');
    if (!surface || !pen) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shown = new Float32Array(COLUMNS);
    let frame = 0;
    const paint = (now: number) => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = surface.getBoundingClientRect();
      if (surface.width !== Math.round(width * ratio)) { surface.width = Math.round(width * ratio); surface.height = Math.round(height * ratio); }
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = getComputedStyle(surface).color;
      const middle = (ROWS - 1) / HALF;
      for (let column = 0; column < COLUMNS; column++) {
        const target = drawn(mode, column, still ? 0 : now, levels.current[column] ?? 0);
        shown[column] = (shown[column] ?? 0) + (target - (shown[column] ?? 0)) * EASE;
        const reach = (shown[column] ?? 0) * middle;
        for (let row = 0; row < ROWS; row++) {
          const away = Math.abs(row - middle);
          pen.globalAlpha = away <= reach ? 1 : away <= reach + 1 ? FAINT : 0;
          pen.fillRect(((column + CENTRE) * width) / COLUMNS, ((row + CENTRE) * height) / ROWS, DOT, DOT);
        }
      }
      if (!still) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [mode, levels]);
  return <canvas ref={canvas} className={`voice-wave ${mode}`} role="img" aria-label={label} />;
}
