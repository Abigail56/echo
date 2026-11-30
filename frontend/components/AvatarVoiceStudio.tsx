import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Echo, LocalAvatarId, Message } from '../types';
import { API_BASE_URL, echoes } from '../lib/api';
import Human3D from './Human3D';
import AvatarCreator from './AvatarCreator';

type ChatTurn = Message;

const LOCAL_AVATARS: Array<{
  id: LocalAvatarId;
  name: string;
  type: string;
  color: string;
  initials: string;
}> = [
  { id: 'daniel', name: 'Daniel', type: 'Professional · masculine', color: '#91b5ff', initials: 'D' },
  { id: 'emily', name: 'Emily', type: 'Professional · feminine', color: '#f0a8c7', initials: 'E' },
  { id: 'alex', name: 'Alex', type: 'Neutral · default', color: '#63d8d0', initials: 'A' },
];

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

const VOICE_SAMPLE_RATE = 16_000;

function createPcmWav(samples: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  writeText(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, VOICE_SAMPLE_RATE, true);
  view.setUint32(28, VOICE_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function convertRecordingToWav(recording: Blob): Promise<Blob> {
  const decoder = new AudioContext();
  try {
    const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
    const frameCount = Math.ceil(decoded.duration * VOICE_SAMPLE_RATE);
    if (!frameCount || frameCount > 30 * VOICE_SAMPLE_RATE) {
      throw new Error('Keep voice recordings to 30 seconds or less.');
    }
    const mono = decoder.createBuffer(1, decoded.length, decoded.sampleRate);
    const monoSamples = mono.getChannelData(0);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const channelSamples = decoded.getChannelData(channel);
      for (let index = 0; index < channelSamples.length; index += 1) {
        monoSamples[index] += channelSamples[index] / decoded.numberOfChannels;
      }
    }
    const resampler = new OfflineAudioContext(1, frameCount, VOICE_SAMPLE_RATE);
    const source = resampler.createBufferSource();
    source.buffer = mono;
    source.connect(resampler.destination);
    source.start();
    const resampled = await resampler.startRendering();
    return createPcmWav(resampled.getChannelData(0));
  } finally {
    await decoder.close();
  }
}

export default function AvatarVoiceStudio() {
  const [echoList, setEchoList] = useState<Echo[]>([]);
  const [echoLoaded, setEchoLoaded] = useState(false);
  const [loadingEcho, setLoadingEcho] = useState(false);
  const [echoId, setEchoId] = useState('');
  const [level, setLevel] = useState(0);
  const [voice, setVoice] = useState('af_heart');
  const [question, setQuestion] = useState('');
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const [voiceInputSupported, setVoiceInputSupported] = useState(false);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [status, setStatus] = useState('Local 3D preview ready');
  const [error, setError] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [speechNeedsClick, setSpeechNeedsClick] = useState(false);
  const [avatarModelUrl, setAvatarModelUrl] = useState<string>();
  const [advancedToolsOpened, setAdvancedToolsOpened] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioFrameRef = useRef<number | null>(null);
  const animateSpeechRef = useRef<(() => void) | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const updateAvatarModelUrl = useCallback((url: string | undefined) => setAvatarModelUrl(url), []);
  const activeEcho = echoList.find(echo => echo.id === echoId);

  const refreshEchoProfiles = useCallback(async () => {
    setLoadingEcho(true);
    setError('');
    try {
      const items = await echoes.list();
      setEchoList(items);
      setEchoId(current => items.some(echo => echo.id === current) ? current : items[0]?.id || '');
      setEchoLoaded(true);
      setStatus(items.length ? 'Local ECHO ready' : 'Create an ECHO before starting a local conversation');
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setLoadingEcho(false);
    }
  }, []);

  useEffect(() => {
    void refreshEchoProfiles();
  }, [refreshEchoProfiles]);

  useEffect(() => {
    setVoiceInputSupported(
      typeof navigator.mediaDevices?.getUserMedia === 'function'
        && typeof MediaRecorder !== 'undefined',
    );
  }, []);

  useEffect(() => {
    if (!echoId) {
      setHistory([]);
      setHistoryLoading(false);
      return;
    }
    let active = true;
    setHistoryLoading(true);
    echoes.history(echoId)
      .then(turns => {
        if (!active) return;
        setHistory(turns.flatMap(turn => [
          { role: 'user' as const, content: turn.user_message },
          { role: 'assistant' as const, content: turn.assistant_message },
        ]).slice(-12));
      })
      .catch(cause => {
        if (active) setError(`Could not load saved ECHO conversation: ${messageFrom(cause)}`);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => { active = false; };
  }, [echoId]);

  async function chooseLocalAvatar(avatarId: LocalAvatarId) {
    if (!echoId || savingAvatar) return;
    setSavingAvatar(true);
    setError('');
    try {
      const updated = await echoes.setLocalAvatar(echoId, avatarId);
      setEchoList(current => current.map(echo => echo.id === updated.id ? updated : echo));
      setStatus(`${updated.name} is using ${LOCAL_AVATARS.find(avatar => avatar.id === avatarId)?.name ?? 'the selected avatar'}.`);
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setSavingAvatar(false);
    }
  }

  async function clearConversation() {
    stopAiSpeech();
    setHistory([]);
    if (!echoId) return;
    try {
      await echoes.clearHistory(echoId);
      setStatus('Saved conversation cleared');
    } catch (cause) {
      setError(`Could not clear saved ECHO conversation: ${messageFrom(cause)}`);
    }
  }

  async function transcribeVoiceRecording(recording: Blob) {
    setTranscribingVoice(true);
    setError('');
    try {
      const wav = await convertRecordingToWav(recording);
      const body = new FormData();
      body.append('audio', wav, 'voice.wav');
      const response = await fetch(`${API_BASE_URL}/avatar/transcribe`, {
        method: 'POST',
        credentials: 'include',
        body,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof result.detail === 'string' && result.detail
            ? result.detail
            : `Voice transcription failed (${response.status})`,
        );
      }
      if (typeof result.text !== 'string' || !result.text.trim()) {
        throw new Error('No speech was recognized. Try again or type your question.');
      }
      setQuestion(current => [current.trim(), result.text.trim()].filter(Boolean).join(' '));
      setStatus('Voice transcribed locally · review or edit the text, then ask ECHO');
    } catch (cause) {
      setError(messageFrom(cause));
      setStatus('Voice transcription failed · you can still type your question');
    } finally {
      setTranscribingVoice(false);
    }
  }

  function stopVoiceInput() {
    if (recordingTimerRef.current !== null) {
      window.clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') {
      recorder.stop();
      setVoiceRecording(false);
      setStatus('Recording stopped · transcribing locally…');
    }
  }

  async function startVoiceInput() {
    if (!voiceInputSupported || voiceRecording || transcribingVoice || aiBusy || aiSpeaking) return;
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recordingChunksRef.current = [];
      recorder.ondataavailable = event => {
        if (event.data.size) recordingChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        setVoiceRecording(false);
        if (recordingTimerRef.current !== null) {
          window.clearTimeout(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        const recording = new Blob(recordingChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        recordingChunksRef.current = [];
        if (recording.size) void transcribeVoiceRecording(recording);
        else {
          setError('No audio was recorded. Try again or type your question.');
          setStatus('No voice recording captured');
        }
      };
      recorder.start(250);
      setVoiceRecording(true);
      setStatus('Listening · speak in English, then stop to review the transcript');
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') stopVoiceInput();
      }, 30_000);
    } catch (cause) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      const denied = cause instanceof DOMException && cause.name === 'NotAllowedError';
      setError(denied
        ? 'Microphone access was denied. Allow microphone access in your browser, or type your question.'
        : `Could not start voice input: ${messageFrom(cause)}`);
      setStatus('Microphone unavailable · typing still works');
    }
  }

  const stopAiSpeech = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    if (audioFrameRef.current !== null) cancelAnimationFrame(audioFrameRef.current);
    audioFrameRef.current = null;
    animateSpeechRef.current = null;
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setAiBusy(false);
    setAiSpeaking(false);
    setSpeechNeedsClick(false);
    setLevel(0);
    setStatus('AI speech stopped');
  }, []);

  const playReadySpeech = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      const context = audioContextRef.current;
      if (context && context.state !== 'running') await context.resume();
      await audio.play();
      setSpeechNeedsClick(false);
      setError('');
      setAiBusy(false);
      setAiSpeaking(true);
      setStatus('AI speaking · synthetic voice');
      animateSpeechRef.current?.();
    } catch (cause) {
      setError(`Could not play ECHO's reply: ${messageFrom(cause)}`);
      setStatus('ECHO reply ready · playback still blocked');
    }
  }, []);

  useEffect(() => {
    return () => {
      requestRef.current?.abort();
      if (recordingTimerRef.current !== null) window.clearTimeout(recordingTimerRef.current);
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state === 'recording') recorder.stop();
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
      audioRef.current?.pause();
      if (audioFrameRef.current !== null) cancelAnimationFrame(audioFrameRef.current);
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        void audioContextRef.current.close();
      }
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  async function askEcho(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!echoId || !question.trim() || historyLoading || aiBusy || aiSpeaking || speechNeedsClick || voiceRecording || transcribingVoice) return;
    stopAiSpeech();
    setError('');
    const prompt = question.trim();
    setQuestion('');
    const controller = new AbortController();
    requestRef.current = controller;
    setAiBusy(true);
    setStatus('AI responding…');
    let stage: 'chat' | 'speech' | 'playback' = 'chat';
    try {
      const result = await echoes.chat(
        `/echoes/${encodeURIComponent(echoId)}/chat`,
        prompt,
        history,
        controller.signal,
        'local',
      );
      if (controller.signal.aborted) return;
      const userTurn: ChatTurn = { role: 'user', content: prompt };
      const assistantTurn: ChatTurn = { role: 'assistant', content: result.reply };
      const nextHistory: ChatTurn[] = [...history, userTurn, assistantTurn].slice(-12);
      setHistory(nextHistory);
      setStatus('ECHO replied · generating speech…');
      stage = 'speech';
      const response = await fetch(`${API_BASE_URL}/avatar/speech`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: result.reply, voice }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(
          typeof data.detail === 'string' && data.detail
            ? data.detail
            : `Speech request failed (${response.status})`,
        );
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      if (!blob.size) throw new Error('The speech service returned empty audio.');
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      stage = 'playback';
      audio.onended = () => {
        stopAiSpeech();
        setStatus('AI response finished');
      };
      audio.onerror = () => {
        stopAiSpeech();
        setError('The generated speech could not be played.');
      };
      const context = new AudioContext();
      audioContextRef.current = context;
      await context.resume();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaElementSource(audio).connect(analyser);
      analyser.connect(context.destination);
      const samples = new Uint8Array(analyser.fftSize);
      const animate = () => {
        if (audioRef.current !== audio || audio.paused) {
          audioFrameRef.current = null;
          return;
        }
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const value of samples) {
          const amplitude = (value - 128) / 128;
          energy += amplitude * amplitude;
        }
        setLevel(Math.min(1, Math.sqrt(energy / samples.length) * 7));
        audioFrameRef.current = requestAnimationFrame(animate);
      };
      animateSpeechRef.current = () => {
        if (audioFrameRef.current !== null) cancelAnimationFrame(audioFrameRef.current);
        audioFrameRef.current = requestAnimationFrame(animate);
      };
      await audio.play();
      setSpeechNeedsClick(false);
      setAiBusy(false);
      setAiSpeaking(true);
      setStatus('AI speaking · synthetic voice');
      animateSpeechRef.current();
    } catch (err) {
      if (!controller.signal.aborted) {
        if (stage === 'playback' && audioRef.current && audioUrlRef.current) {
          setSpeechNeedsClick(true);
          setError('Your browser blocked automatic audio playback. Click “Play ECHO response” to hear it.');
          setStatus('ECHO replied · click to play');
          setAiBusy(false);
          setAiSpeaking(false);
        } else {
          stopAiSpeech();
          setError(messageFrom(err));
          setStatus(stage === 'chat' ? 'Local ECHO response unavailable' : 'ECHO replied · speech unavailable');
          setAiBusy(false);
          setAiSpeaking(false);
        }
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }

  const mouthOpen = aiSpeaking ? level : 0;

  return <section className="voice-studio avatar-v3-tools" aria-label="Local avatar studio">
      <div className="local-engine-heading">
        <div>
          <span className="section-kicker">LOCAL ECHO ENGINE</span>
          <h3>Talk to your ECHO</h3>
          <p>Talk or type to your ECHO, hear clearer local neural speech, and preview its stylized browser 3D avatar.</p>
        </div>
        <span className="local-engine-badge">No HeyGen/Tavus credits</span>
      </div>
      <div className="studio-advanced-content local-engine-content">
        <div className="local-voice-demo">
          <Human3D
            talking={mouthOpen > 0.035}
            mouthOpen={mouthOpen}
            color={LOCAL_AVATARS.find(avatar => avatar.id === activeEcho?.local_avatar_id)?.color ?? '#63d8d0'}
            localAvatarId={activeEcho?.local_avatar_id ?? 'alex'}
            modelUrl={avatarModelUrl}
          />
          <div className="voice-status" role="status" aria-live="polite">
            <span className={aiSpeaking ? 'voice-indicator active' : 'voice-indicator'} />
            <span><strong>Status:</strong> {status}</span>
          </div>
        </div>

        <div className="voice-controls">
          <p className="muted">ECHO chat and neural speech run locally. Voice input is optional: recorded English audio is transcribed on this ECHO server and discarded; ECHO does not save the recording or send it to an avatar provider. Microphone access starts only when you choose voice input. Typing remains available. Local hardware, bandwidth, and your ECHO chat quota may still apply.</p>
          <label>ECHO identity
            <select value={echoId} onChange={event => { stopAiSpeech(); setEchoId(event.target.value); setHistory([]); }} disabled={!echoList.length || loadingEcho || aiBusy || aiSpeaking || voiceRecording || transcribingVoice}>
              {echoList.map(echo => <option key={echo.id} value={echo.id}>{echo.name}</option>)}
            </select>
          </label>
          {echoLoaded && echoList.length === 0
            ? <>
                <p className="muted" role="status">No ECHO profiles are available for this account. <Link className="text-link" href="/creator">Create an ECHO profile →</Link> If you just saved one, refresh the list.</p>
                <button className="button ghost" type="button" onClick={() => void refreshEchoProfiles()} disabled={loadingEcho}>
                  {loadingEcho ? 'Refreshing profiles…' : 'Refresh ECHO profiles'}
                </button>
              </>
            : null}
          <div className="local-avatar-gallery" role="group" aria-label="Choose a local starter avatar">
              {LOCAL_AVATARS.map(avatar => (
                <button
                  type="button"
                  className="local-avatar-choice"
                  key={avatar.id}
                  aria-pressed={activeEcho?.local_avatar_id === avatar.id}
                  onClick={() => void chooseLocalAvatar(avatar.id)}
                  disabled={!echoId || savingAvatar || loadingEcho}
                >
                  <span className="local-avatar-swatch" style={{ '--local-avatar-color': avatar.color } as React.CSSProperties}>{avatar.initials}</span>
                  <span className="local-avatar-choice-copy">
                    <strong>{avatar.name}</strong>
                    <small>{avatar.type}</small>
                    <small>Available · local 3D</small>
                  </span>
                  <span className="local-avatar-choice-action">
                    {activeEcho?.local_avatar_id === avatar.id ? 'Selected' : savingAvatar ? 'Saving…' : 'Choose'}
                  </span>
                </button>
              ))}
          </div>
          <label>AI voice
            <select value={voice} onChange={event => setVoice(event.target.value)}>
              <option value="af_heart">Heart · US English</option>
              <option value="af_bella">Bella · US English</option>
              <option value="am_michael">Michael · US English</option>
              <option value="bf_emma">Emma · UK English</option>
            </select>
          </label>
          {history.map((item, index) => <p className={`voice-chat ${item.role}`} key={`${index}-${item.role}`}><strong>{item.role === 'user' ? 'You' : 'ECHO (AI)'}:</strong> {item.content}</p>)}
          <div className="voice-input-actions">
            <button
              className="button ghost"
              type="button"
              onClick={voiceRecording ? stopVoiceInput : () => void startVoiceInput()}
              disabled={!voiceInputSupported || transcribingVoice || aiBusy || aiSpeaking || speechNeedsClick || !echoId}
              aria-pressed={voiceRecording}
            >
              {transcribingVoice ? 'Transcribing locally…' : voiceRecording ? 'Stop and transcribe' : 'Ask by voice'}
            </button>
            <span className="muted smallprint">
              {voiceInputSupported
                ? 'English · up to 30 seconds · transcript appears here for editing'
                : 'Voice needs microphone support on localhost or HTTPS; you can type instead.'}
            </span>
          </div>
          <form className="voice-prompt" onSubmit={event => void askEcho(event)}>
            <input aria-label="Ask ECHO" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Type or dictate a question…" maxLength={2000} disabled={!echoId || historyLoading || aiBusy || aiSpeaking || speechNeedsClick}/>
            <button className="button" type="submit" disabled={!echoId || !question.trim() || historyLoading || aiBusy || aiSpeaking || speechNeedsClick || loadingEcho || voiceRecording || transcribingVoice}>{historyLoading ? 'Loading conversation…' : loadingEcho ? 'Loading ECHOs…' : aiBusy ? 'Responding…' : 'Ask and speak'}</button>
          </form>
          <div className="voice-actions">
            {speechNeedsClick ? <button type="button" className="button" onClick={() => void playReadySpeech()}>Play ECHO response</button> : null}
            {aiSpeaking || aiBusy || speechNeedsClick ? <button type="button" className="button ghost" onClick={stopAiSpeech}>{speechNeedsClick ? 'Discard response' : 'Stop speaking'}</button> : null}
            <button type="button" className="button ghost" onClick={() => void clearConversation()} disabled={!echoId || voiceRecording || transcribingVoice}>Clear conversation</button>
          </div>
          <p className="muted smallprint">The synthetic voice does not imitate a user or custom voice.</p>
        </div>
      </div>
      <details className="studio-advanced-tools avatar-v3-local-demo" onToggle={event => {
        if (event.currentTarget.open) setAdvancedToolsOpened(true);
      }}>
        <summary><span><strong>My Digital Twin and premium avatar options</strong><small>Advanced setup · existing HeyGen and Tavus services remain available</small></span><i aria-hidden="true">+</i></summary>
        {advancedToolsOpened ? <div className="studio-advanced-content">
          <p className="muted">Manage custom GLB models and provider-backed avatars here. Starting a premium session is a separate, explicit action and may consume provider credits.</p>
          <AvatarCreator onModelUrl={updateAvatarModelUrl} />
        </div> : null}
      </details>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
