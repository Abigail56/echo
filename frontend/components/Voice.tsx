import { useEffect, useRef, useState } from 'react';
import { synthesizeVoice } from '../lib/api';
import {
  MAX_SPEECH_CHUNKS,
  MAX_SPEECH_TEXT_LENGTH,
  readVoicePreference,
} from '../lib/voice';

type PlaybackPhase = 'idle' | 'loading' | 'playing' | 'error';

function splitForSpeech(text: string): string[] {
  const remaining = text.trim();
  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < remaining.length) {
    let end = Math.min(cursor + MAX_SPEECH_TEXT_LENGTH, remaining.length);
    if (end < remaining.length) {
      const paragraphBreak = remaining.lastIndexOf('\n', end);
      const sentenceBreak = Math.max(
        remaining.lastIndexOf('. ', end),
        remaining.lastIndexOf('? ', end),
        remaining.lastIndexOf('! ', end),
      );
      const wordBreak = remaining.lastIndexOf(' ', end);
      const preferredBreak = Math.max(sentenceBreak > cursor ? sentenceBreak + 1 : -1, paragraphBreak, wordBreak);
      if (preferredBreak > cursor + MAX_SPEECH_TEXT_LENGTH * 0.6) end = preferredBreak;
    }

    const chunk = remaining.slice(cursor, end).trim();
    if (chunk) chunks.push(chunk);
    cursor = end;
    while (remaining[cursor] === ' ' || remaining[cursor] === '\n') cursor += 1;
  }
  return chunks;
}

function SpeakerIcon({ playing }: { playing: boolean }) {
  return playing
    ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
    : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 10v4h4l5 4V6l-5 4H4Z" />
      <path d="M17 9a5 5 0 0 1 0 6m2.5-8.5a8.5 8.5 0 0 1 0 11" />
    </svg>;
}

function playAudio(
  blob: Blob,
  signal: AbortSignal,
  setPhase: (phase: PlaybackPhase) => void,
  setAudio: (audio: HTMLAudioElement | null) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    let settled = false;
    audio.preload = 'auto';

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      setAudio(null);
      setPhase('idle');
      URL.revokeObjectURL(url);
    };
    const finish = (cause?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (cause) reject(cause);
      else resolve();
    };
    const onAbort = () => finish(new DOMException('Playback stopped.', 'AbortError'));

    audio.onended = () => finish();
    audio.onerror = () => finish(new Error('The generated audio could not be played.'));
    signal.addEventListener('abort', onAbort, { once: true });
    setAudio(audio);
    setPhase('playing');
    audio.play().catch(() => finish(new Error('Audio playback was blocked by the browser. Try again.')));
  });
}

export default function Voice({
  speakText,
  privateChat = false,
}: {
  speakText: string;
  privateChat?: boolean;
}) {
  const [phase, setPhase] = useState<PlaybackPhase>('idle');
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => {
    controllerRef.current?.abort();
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);

  function stopPlayback() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
    setPhase('idle');
  }

  function playBrowserSpeech(text: string, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!('speechSynthesis' in window)) {
        reject(new Error('Speech playback is not supported in this browser.'));
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = navigator.language || 'en-US';
      utterance.rate = 0.96;
      utterance.onend = () => resolve();
      utterance.onerror = event => {
        if (event.error === 'canceled' || event.error === 'interrupted') resolve();
        else reject(new Error('Browser speech could not play this reply.'));
      };
      signal.addEventListener('abort', () => window.speechSynthesis.cancel(), { once: true });
      setPhase('playing');
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    });
  }

  async function playResponse() {
    if (phase === 'loading' || phase === 'playing') {
      stopPlayback();
      return;
    }
    if (!speakText.trim()) return;

    setError('');
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      if (!privateChat) {
        await playBrowserSpeech(speakText, controller.signal);
        if (!controller.signal.aborted) setPhase('idle');
        return;
      }

      const chunks = splitForSpeech(speakText);
      if (chunks.length > MAX_SPEECH_CHUNKS) {
        throw new Error('This reply is too long to play at once. Ask ECHO for a shorter response.');
      }

      const voice = readVoicePreference();
      for (const chunk of chunks) {
        if (controller.signal.aborted) return;
        setPhase('loading');
        const audio = await synthesizeVoice(chunk, voice, controller.signal);
        if (controller.signal.aborted) return;
        await playAudio(audio, controller.signal, setPhase, value => {
          audioRef.current = value;
        });
      }
      if (!controller.signal.aborted) setPhase('idle');
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not play this response.');
        setPhase('error');
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  return <div className="echo-speech-control">
    <button
      type="button"
      className="echo-speech-button"
      aria-label={phase === 'loading' ? 'Preparing response audio' : phase === 'playing' ? 'Stop response audio' : 'Play response audio'}
      aria-pressed={phase === 'playing'}
      aria-busy={phase === 'loading'}
      title={phase === 'loading' ? 'Preparing audio' : phase === 'playing' ? 'Stop audio' : 'Listen to this response'}
      onClick={() => void playResponse()}
      disabled={!speakText.trim()}
    >
      <SpeakerIcon playing={phase === 'playing'} />
      {phase === 'loading' ? <span className="echo-speech-button-label">Preparing…</span> : null}
    </button>
    {error ? <span className="echo-speech-error" role="alert">{error}</span> : null}
  </div>;
}
