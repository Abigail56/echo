import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiResponseError } from '../lib/api';

const LOCAL_VOICES = [
  { id: 'af_heart', name: 'US English · Heart' },
  { id: 'af_bella', name: 'US English · Bella' },
  { id: 'am_michael', name: 'US English · Michael' },
  { id: 'bf_emma', name: 'UK English · Emma' },
] as const;

type LocalVoice = typeof LOCAL_VOICES[number]['id'];
type RecognitionEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  const speechWindow = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
}

function isLocalVoice(value: string): value is LocalVoice {
  return LOCAL_VOICES.some(voice => voice.id === value);
}

export default function Voice({
  onTranscript,
  speakText,
  privateChat = false,
}: {
  onTranscript: (text: string) => void;
  speakText: string;
  privateChat?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [voice, setVoice] = useState<LocalVoice>('af_heart');
  const [speechLoading, setSpeechLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSupported(Boolean(recognitionConstructor()));
  }, []);

  useEffect(() => () => {
    requestRef.current?.abort();
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, []);

  function listen() {
    const Ctor = recognitionConstructor();
    if (!Ctor) return;
    const recognition = new Ctor();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = false;
    recognition.onresult = event => onTranscript(event.results[0][0].transcript);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    setListening(true);
    recognition.start();
  }

  function releaseAudio() {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }

  function stopSpeaking() {
    requestRef.current?.abort();
    requestRef.current = null;
    window.speechSynthesis?.cancel();
    releaseAudio();
    setSpeechLoading(false);
    setSpeaking(false);
  }

  async function speak() {
    if (speechLoading || speaking) {
      stopSpeaking();
      return;
    }
    if (!speakText.trim()) return;

    setSpeechError('');
    if (!privateChat) {
      if (!('speechSynthesis' in window)) {
        setSpeechError('Speech playback is not supported by this browser.');
        return;
      }
      const utterance = new SpeechSynthesisUtterance(speakText);
      utterance.lang = navigator.language || 'en-US';
      utterance.rate = 0.96;
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = event => {
        setSpeaking(false);
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          setSpeechError('Browser speech could not play this reply.');
        }
      };
      window.speechSynthesis.cancel();
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
      return;
    }

    const controller = new AbortController();
    requestRef.current = controller;
    setSpeechLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/avatar/speech`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: speakText, voice }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw await apiResponseError(response, 'Local voice generation failed');
      }
      const audioUrl = URL.createObjectURL(await response.blob());
      const audio = new Audio(audioUrl);
      audioRef.current = audio;
      audioUrlRef.current = audioUrl;
      audio.onended = () => {
        releaseAudio();
        setSpeaking(false);
      };
      audio.onerror = () => {
        releaseAudio();
        setSpeaking(false);
        setSpeechError('The generated voice could not be played.');
      };
      await audio.play();
      setSpeaking(true);
    } catch (cause) {
      releaseAudio();
      if (!controller.signal.aborted) {
        setSpeechError(cause instanceof Error ? cause.message : 'Local voice generation failed.');
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      setSpeechLoading(false);
    }
  }

  function changeVoice(value: string) {
    if (isLocalVoice(value)) setVoice(value);
  }

  return <div className="voice-tools">
    <button
      type="button"
      className="button ghost small"
      onClick={listen}
      disabled={!supported || listening}
    >
      {listening ? 'Listening…' : 'Speak'}
    </button>
    {privateChat ? <label className="voice-picker">
      AI voice
      <select value={voice} onChange={event => changeVoice(event.target.value)} disabled={speechLoading || speaking}>
        {LOCAL_VOICES.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label> : null}
    <button
      type="button"
      className="button ghost small"
      onClick={() => void speak()}
      disabled={!speakText.trim()}
    >
      {speechLoading ? 'Preparing voice…' : speaking ? 'Stop reading' : 'Read reply'}
    </button>
    {speechError
      ? <span className="error" role="alert">{speechError}</span>
      : <span className="muted">
        {privateChat
          ? 'Local neural voice · choose the sound that suits you.'
          : 'Browser speech tools; voices and recognition depend on your browser.'}
      </span>}
  </div>;
}
