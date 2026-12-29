// Your voice: records, measures how much you really spoke, and turns it into text.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import type { Settings, VoiceStatus } from '../../shared/schema.ts';
import { api, wait } from './api.ts';
import { stopSaying } from './say.ts';

export type Take = { blob: Blob; url: string; seconds: number; spoken: number; pauses: number; transcript: string; heard: boolean };
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null };

const Recognizer = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition as (new () => Recognition) | undefined;
export const browserCanTranscribe = !!Recognizer;
const LONG_PAUSE = 2;

/** 16 kHz mono samples of 16 bits, what the offline transcriber expects. */
async function pcm16k(blob: Blob): Promise<Int16Array<ArrayBuffer>> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * 16_000)), 16_000), source = offline.createBufferSource();
    source.buffer = audio; source.connect(offline.destination); source.start();
    return Int16Array.from((await offline.startRendering()).getChannelData(0), v => Math.max(-1, Math.min(1, v)) * 32767);
  } finally { void context.close(); }
}
export const transcribeLocally = async (blob: Blob) => (await api<{ text: string }>('/voice/transcribe', { body: (await pcm16k(blob)).buffer, type: 'application/octet-stream' })).text;

function listen(lang: string, told: { /** everything so far, after each new word */ words?: (text: string) => void; failed?: (why: string) => void } = {}) {
  let text = '', live = true, partial = '', failed = false, ended = () => {}, heardAt = -Infinity, began = 0, short = 0;
  const first = performance.now();
  const r = new Recognizer!(), begin = () => { began = performance.now(); r.start(); };
  r.lang = lang; r.continuous = true; r.interimResults = true;
  r.onresult = (e: any) => { heardAt = performance.now(); partial = ''; for (let i = e.resultIndex; i < e.results.length; i++) e.results[i].isFinal ? (text += `${e.results[i][0].transcript.trim()} `) : (partial += e.results[i][0].transcript); told.words?.(`${text}${partial}`.trim()); };
  r.onerror = (e: any) => { if (/not-allowed|service-not-allowed|network|audio-capture|language/.test(e.error)) { failed = true; live = false; told.failed?.(e.error); } };
  // Browsers stop listening after a silence. While the learner is still thinking, start again.
  r.onend = () => {
    short = performance.now() - began < 400 ? short + 1 : 0;
    if (short > 4 && live) { failed = true; live = false; told.failed?.(''); } // it ends as soon as it starts: this device does not want to. The learner types instead.
    if (live) try { begin(); } catch { /* already running */ } else ended();
  };
  try { begin(); } catch { failed = true; }
  return {
    /** Words arrived just now. */ busy: () => performance.now() - heardAt < 900,
    /** seconds without a new word */ quiet: () => (performance.now() - Math.max(heardAt, first)) / 1000,
    cancel: () => { live = false; r.abort(); },
    finish: async () => {
      live = false;
      if (!failed) { const end = new Promise<void>(res => { ended = res; }); r.stop(); await Promise.race([end, wait(1800)]); }
      return `${text}${partial}`.trim();
    },
  };
}

export function useRecorder(o: { lang: string; settings: Settings; voice: VoiceStatus; transcribe?: boolean }) {
  const [status, setStatus] = useState<'idle' | 'starting' | 'recording' | 'working'>('idle'), [error, setError] = useState(''), [elapsed, setElapsed] = useState(0), [silent, setSilent] = useState(0), [waiting, setWaiting] = useState(0);
  const level = useRef(0), live = useRef<{ stop: () => Promise<Take>; cancel: () => void } | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; live.current?.cancel(); live.current = null; }; }, []);

  const wanted = o.transcribe === false ? 'none' : o.settings.transcriber;
  // "auto" keeps the audio on this computer as soon as the offline transcriber is installed.
  const useLocal = o.voice.transcribe && (wanted === 'local' || wanted === 'auto');
  const useBrowser = browserCanTranscribe && !useLocal && (wanted === 'auto' || wanted === 'browser');

  const start = useCallback(async () => {
    if (live.current) return;
    stopSaying(); setError(''); setElapsed(0); setSilent(0); setWaiting(0); setStatus('starting');
    let stream: MediaStream;
    try {
      if (!navigator.mediaDevices) throw new DOMException('', 'InsecureContext');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = (e as DOMException).name;
      if (alive.current) {
        setStatus('idle');
        setError(name === 'NotAllowedError' ? t('The browser blocked the microphone. Allow it in the address bar, then try again.') : name === 'NotFoundError' ? t('No microphone found. Plug one in, then try again.')
          : name === 'InsecureContext' ? t('Browsers only open the microphone on this computer or over HTTPS.') : t('The microphone did not start. Close other apps that use it, then try again.'));
      }
      return;
    }
    if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return; }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x)) ?? '';
    const media = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks: Blob[] = [];
    const context = new AudioContext(), analyser = context.createAnalyser(), samples = new Float32Array(1024);
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const words = useBrowser ? listen(o.lang) : null, began = performance.now();
    let spoken = 0, pauses = 0, quiet = 0, floor = 0.01, loudest = 0, last = began, started = false;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0; for (const x of samples) sum += x * x;
      const rms = Math.sqrt(sum / samples.length), now = performance.now(), step = (now - last) / 1000;
      last = now; loudest = Math.max(loudest, rms);
      floor = rms < floor ? rms * 0.5 + floor * 0.5 : floor * 1.002; // follows the room noise
      // Some phones give the microphone to only one listener. When the recording gets pure silence, the arriving words tell that somebody speaks.
      const deaf = loudest < 1e-5, talking = deaf ? !!words?.busy() : rms > Math.max(0.008, floor * 2.6);
      if (talking) { if (started && quiet > LONG_PAUSE) pauses++; started = true; quiet = 0; spoken += step; }
      else { quiet += step; if (started && quiet < 0.35) spoken += step; } // short gaps between words still count as speech
      level.current = deaf && talking ? 0.3 : Math.min(1, rms * 7);
      setElapsed((now - began) / 1000); setSilent(started ? quiet : 0); setWaiting(started ? 0 : quiet);
    }, 60);
    const close = () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); void context.close(); level.current = 0; };
    media.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    media.start(1000);
    live.current = {
      cancel: () => { words?.cancel(); if (media.state !== 'inactive') media.stop(); close(); },
      stop: async () => {
        const seconds = (performance.now() - began) / 1000, stopped = new Promise<void>(r => { media.onstop = () => r(); });
        media.stop(); close();
        const [, fromBrowser] = await Promise.all([stopped, words?.finish() ?? '']);
        const blob = loudest < 1e-5 ? new Blob() : new Blob(chunks, { type: media.mimeType || 'audio/webm' }); // nobody needs a recording of nothing
        let transcript = fromBrowser;
        if (useLocal && blob.size && spoken > 0.3) transcript = await transcribeLocally(blob).catch(() => '');
        return { blob, url: blob.size ? URL.createObjectURL(blob) : '', seconds, spoken: Math.min(spoken, seconds), pauses, transcript, heard: started };
      },
    };
    setStatus('recording');
  }, [o.lang, useBrowser, useLocal]);

  const stop = useCallback(async (): Promise<Take | null> => {
    const current = live.current;
    if (!current) return null;
    live.current = null; setStatus('working');
    try { return await current.stop(); } finally { if (alive.current) setStatus('idle'); }
  }, []);
  const cancel = useCallback(() => { live.current?.cancel(); live.current = null; setStatus('idle'); }, []);
  return { status, error, elapsed, /** seconds of silence after the first word */ silent, /** seconds without a first word */ waiting, level, start, stop, cancel, transcribes: useBrowser || useLocal };
}

/** Writes what somebody says into a text field, word by word. The browser listens, because our own transcriber only knows English. */
export function useDictation(lang: string, onText: (text: string) => void) {
  const [on, setOn] = useState(false), [error, setError] = useState(''), live = useRef<{ stop: () => Promise<string>; cancel: () => void } | null>(null), write = useRef(onText);
  write.current = onText;
  useEffect(() => () => { live.current?.cancel(); live.current = null; }, []);
  /** Everything that is in the field now. */
  const stop = useCallback(async () => { const current = live.current; live.current = null; const text = await current?.stop() ?? ''; setOn(false); return text; }, []);
  const start = useCallback((before: string) => {
    if (live.current) return;
    stopSaying(); setError(''); setOn(true);
    const field = (said: string) => { const text = `${before.trim()} ${said}`.trim(); write.current(text); return text; };
    const words = listen(lang, { words: said => { if (live.current) field(said); }, failed: why => {
      clearInterval(watch); live.current = null; setOn(false);
      setError(/allowed/.test(why) ? t('The browser blocked the microphone. Allow it in the address bar, then try again.') : why === 'audio-capture' ? t('No microphone found. Plug one in, then try again.') : t('This browser could not write down what you say. Type it instead.'));
    } });
    const watch = setInterval(() => { if (words.quiet() > 12) void stop(); }, 1000); // nobody should find out later that it was still listening
    live.current = { cancel: () => { clearInterval(watch); words.cancel(); }, stop: async () => { clearInterval(watch); return field(await words.finish()); } };
  }, [lang, stop]);
  return { on, error, start, stop };
}

/** Bars for drawing a recording. */
export async function peaks(url: string, bars = 110): Promise<{ bars: number[]; seconds: number }> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await (await fetch(url)).arrayBuffer()), data = audio.getChannelData(0), size = Math.max(1, Math.floor(data.length / bars));
    const out = Array.from({ length: bars }, (_, i) => { let sum = 0; for (let j = i * size; j < (i + 1) * size && j < data.length; j++) sum += data[j] ** 2; return Math.sqrt(sum / size); });
    const top = Math.max(...out, 0.001);
    return { bars: out.map(v => v / top), seconds: audio.duration };
  } finally { void context.close(); }
}
