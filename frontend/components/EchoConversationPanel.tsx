import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiResponseError, echoes } from '../lib/api';
import { pcm24kBytes } from '../lib/live-avatar-lite';
import type { Echo, Message } from '../types';

type ConversationTurn = Message & { sources?: Array<{ id: string; title: string }> };
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string };
type SpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognition;
  webkitSpeechRecognition?: new () => SpeechRecognition;
};

type Props = {
  active: boolean;
  echoProfiles: Echo[];
  echoId: string;
  onEchoChange: (id: string) => void;
  onSpeak: (audio: Uint8Array) => Promise<void>;
  onError: (message: string) => void;
  speakerMuted: boolean;
  onSpeakerMutedChange: (muted: boolean) => void;
};

export default function EchoConversationPanel({
  active,
  echoProfiles,
  echoId,
  onEchoChange,
  onSpeak,
  onError,
  speakerMuted,
  onSpeakerMutedChange,
}: Props) {
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const turnHistory = useRef<ConversationTurn[]>([]);

  useEffect(() => {
    const host = window as SpeechRecognitionWindow;
    setSpeechSupported(Boolean(host.SpeechRecognition || host.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    turnHistory.current = turns;
  }, [turns]);

  useEffect(() => {
    if (active) return;
    requestRef.current?.abort();
    requestRef.current = null;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
    setSending(false);
  }, [active]);

  useEffect(() => () => {
    requestRef.current?.abort();
    recognitionRef.current?.stop();
  }, []);

  const sendMessage = useCallback(async (value: string) => {
    const message = value.trim();
    if (!active || !echoId || !message || sending) return;
    const userTurn: ConversationTurn = { role: 'user', content: message };
    const history = turnHistory.current.slice(-10);
    turnHistory.current = [...history, userTurn];
    setTurns(turnHistory.current);
    setDraft('');
    setSending(true);
    onError('');

    const controller = new AbortController();
    requestRef.current?.abort();
    requestRef.current = controller;
    try {
      const response = await echoes.chat(
        `/echoes/${encodeURIComponent(echoId)}/chat`,
        message,
        history,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const assistantTurn: ConversationTurn = {
        role: 'assistant',
        content: response.reply,
        sources: response.sources,
      };
      turnHistory.current = [...turnHistory.current, assistantTurn];
      setTurns(turnHistory.current);

      const speechResponse = await fetch(`${API_BASE_URL}/avatar/speech`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: response.reply }),
        signal: controller.signal,
      });
      if (!speechResponse.ok) throw await apiResponseError(speechResponse, 'ECHO speech could not be generated');
      const blob = await speechResponse.blob();
      const audioContext = new AudioContext();
      try {
        const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
        const mono = new Float32Array(decoded.length);
        for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
          const samples = decoded.getChannelData(channel);
          for (let index = 0; index < samples.length; index += 1) mono[index] += samples[index] / decoded.numberOfChannels;
        }
        await onSpeak(pcm24kBytes(mono, decoded.sampleRate).bytes);
      } finally {
        await audioContext.close();
      }

    } catch (cause) {
      if (controller.signal.aborted) return;
      onError(cause instanceof Error ? cause.message : 'ECHO could not complete this conversation turn.');
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  }, [active, echoId, onError, onSpeak, sending, speakerMuted]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  function toggleVoiceInput() {
    if (listening) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    const host = window as SpeechRecognitionWindow;
    const Constructor = host.SpeechRecognition || host.webkitSpeechRecognition;
    if (!Constructor) {
      onError('Voice input is not supported in this browser. Type your message instead.');
      return;
    }
    const recognition = new Constructor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = navigator.language || 'en-US';
    recognition.onresult = event => {
      const text = Array.from({ length: event.results.length - event.resultIndex }, (_, index) => {
        const result = event.results[event.resultIndex + index];
        return result.isFinal ? result[0].transcript : '';
      }).join(' ').trim();
      if (text) void sendMessage(text);
    };
    recognition.onerror = event => {
      setListening(false);
      recognitionRef.current = null;
      onError(event.error === 'not-allowed'
        ? 'Microphone access was denied. Allow microphone access in browser site settings, or type your message.'
        : `Browser speech recognition failed: ${event.error}. You can type your message instead.`);
    };
    recognition.onend = () => {
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      onError('');
    } catch (cause) {
      recognitionRef.current = null;
      setListening(false);
      onError(cause instanceof Error ? cause.message : 'Could not start browser speech recognition.');
    }
  }

  return <section className="echo-conversation" aria-labelledby="echo-conversation-title">
    <header className="echo-conversation-header">
      <div>
        <h3 id="echo-conversation-title">Talk with ECHO</h3>
        <p>Replies use this profile's approved knowledge and are animated by LiveAvatar.</p>
      </div>
      <label>ECHO profile
        <select value={echoId} onChange={event => onEchoChange(event.target.value)} disabled={!active || sending || !echoProfiles.length}>
          {echoProfiles.map(echo => <option key={echo.id} value={echo.id}>{echo.name}</option>)}
          {!echoProfiles.length ? <option value="">No ECHO profiles</option> : null}
        </select>
      </label>
    </header>
    {!active ? <p className="muted" role="status">Start the LiveAvatar ECHO voice session to begin chatting.</p> : null}
    {active && !echoProfiles.length ? <p className="warning-badge" role="status">Create an ECHO profile in Studio before starting a conversation.</p> : null}
    <div className="echo-transcript" aria-live="polite" aria-label="Conversation transcript">
      {turns.length === 0
        ? <p className="muted">Your conversation will appear here.</p>
        : turns.map((turn, index) => <article className={`echo-turn ${turn.role}`} key={`${index}-${turn.role}`}>
            <strong>{turn.role === 'user' ? 'You' : 'ECHO'}</strong>
            <p>{turn.content}</p>
            {turn.sources?.length ? <small>Knowledge used: {turn.sources.map(source => source.title).join(', ')}</small> : null}
          </article>)}
    </div>
    <form className="echo-composer" onSubmit={handleSubmit}>
      <label className="visually-hidden" htmlFor="echo-message">Message ECHO</label>
      <textarea
        id="echo-message"
        value={draft}
        onChange={event => setDraft(event.target.value)}
        placeholder="Ask your ECHO a question…"
        maxLength={2000}
        rows={2}
        disabled={!active || sending || !echoId}
      />
      <div className="echo-composer-actions">
        <div>
          {speechSupported ? <button className="button ghost" type="button" onClick={toggleVoiceInput} disabled={!active || sending || !echoId}>
            {listening ? 'Stop speaking' : 'Speak'}
          </button> : <span className="muted smallprint">Voice input unavailable; type to chat.</span>}
          <button className="button ghost" type="button" onClick={() => onSpeakerMutedChange(!speakerMuted)} disabled={!active}>
            {speakerMuted ? 'Unmute replies' : 'Mute replies'}
          </button>
        </div>
        <button className="button" type="submit" disabled={!active || sending || !echoId || !draft.trim()}>
          {sending ? 'ECHO is replying…' : 'Send'}
        </button>
      </div>
    </form>
    <p className="muted smallprint">Voice input is transcribed by your browser's speech service. ECHO receives the recognized text; its synthetic voice audio is also sent to LiveAvatar for lip-synced animation. Original microphone passthrough is off.</p>
  </section>;
}
