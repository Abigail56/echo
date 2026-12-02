import { useEffect, useRef, useState } from 'react';
import { transcribeVoiceRecording } from '../lib/api';
import {
  encodeMonoPcmWav,
  MAX_VOICE_RECORDING_SECONDS,
  MAX_VOICE_UPLOAD_BYTES,
  selectRecordingMimeType,
} from '../lib/voice';

export type VoiceRecorderPhase = 'idle' | 'requesting' | 'recording' | 'transcribing' | 'ready' | 'error';

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainder = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder}`;
}

async function normalizeRecording(recording: Blob): Promise<Blob> {
  const AudioContextConstructor = window.AudioContext
    || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) {
    throw new Error('Audio conversion is not supported in this browser. You can still type your message.');
  }

  const context = new AudioContextConstructor();
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer());
    return encodeMonoPcmWav(decoded);
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes('30 seconds')) throw cause;
    throw new Error('This browser could not decode the recording. Try again or type your message.');
  } finally {
    await context.close();
  }
}

function MicrophoneIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
  </svg>;
}

export default function VoiceRecorder({
  disabled,
  onTranscript,
  onPhaseChange,
  resetKey,
  expanded = false,
}: {
  disabled: boolean;
  onTranscript: (transcript: string) => void;
  onPhaseChange?: (phase: VoiceRecorderPhase) => void;
  resetKey: number;
  expanded?: boolean;
}) {
  const [phase, setPhase] = useState<VoiceRecorderPhase>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const stopButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const chunksRef = useRef<Blob[]>([]);
  const transcriptionRef = useRef<AbortController | null>(null);
  const intervalRef = useRef<number | null>(null);
  const limitTimerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);
  const cancelledRef = useRef(false);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [onPhaseChange, phase]);

  useEffect(() => {
    if (phase === 'requesting' || phase === 'transcribing') cancelButtonRef.current?.focus();
    if (phase === 'recording') stopButtonRef.current?.focus();
    if (phase === 'error') retryButtonRef.current?.focus();
  }, [phase]);

  function clearTimers() {
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    if (limitTimerRef.current !== null) window.clearTimeout(limitTimerRef.current);
    intervalRef.current = null;
    limitTimerRef.current = null;
  }

  function stopTracks(stream = streamRef.current) {
    stream?.getTracks().forEach(track => track.stop());
    if (stream === streamRef.current) streamRef.current = null;
  }

  function cancelRecording() {
    requestIdRef.current += 1;
    cancelledRef.current = true;
    transcriptionRef.current?.abort();
    transcriptionRef.current = null;
    clearTimers();

    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
      recorderRef.current = null;
    }

    chunksRef.current = [];
    stopTracks();
    setElapsedSeconds(0);
    setError('');
    setPhase('idle');
    window.requestAnimationFrame(() => startButtonRef.current?.focus());
  }

  async function transcribeRecording(recording: Blob, requestId: number) {
    if (!recording.size) {
      setError('No audio was captured. Try again or type your message.');
      setPhase('error');
      return;
    }
    if (recording.size > MAX_VOICE_UPLOAD_BYTES) {
      setError('This recording is too large to upload. Try again or type your message.');
      setPhase('error');
      return;
    }

    const controller = new AbortController();
    transcriptionRef.current = controller;
    try {
      const wav = await normalizeRecording(recording);
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;
      if (wav.size > MAX_VOICE_UPLOAD_BYTES) {
        throw new Error('This recording is too large to upload. Try a shorter recording.');
      }

      const transcript = await transcribeVoiceRecording(wav, controller.signal);
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;
      onTranscript(transcript);
      setError('');
      setPhase('ready');
    } catch (cause) {
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : 'Transcription failed. Try again or type your message.');
      setPhase('error');
    } finally {
      if (transcriptionRef.current === controller) transcriptionRef.current = null;
    }
  }

  function stopRecording() {
    clearTimers();
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    setPhase('transcribing');
    recorder.stop();
  }

  async function startRecording() {
    if (disabled || phase === 'requesting' || phase === 'recording' || phase === 'transcribing') return;
    setError('');
    setElapsedSeconds(0);
    setPhase('requesting');
    cancelledRef.current = false;
    const requestId = ++requestIdRef.current;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported in this browser. You can still type your message.');
      setPhase('error');
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (requestId !== requestIdRef.current || cancelledRef.current) {
        stopTracks(stream);
        return;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = typeof MediaRecorder.isTypeSupported === 'function'
        ? selectRecordingMimeType(type => MediaRecorder.isTypeSupported(type))
        : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        clearTimers();
        recorder.onstop = null;
        recorderRef.current = null;
        chunksRef.current = [];
        stopTracks(stream);
        setError('Recording stopped unexpectedly. Try again or type your message.');
        setPhase('error');
      };
      recorder.onstop = () => {
        const recording = new Blob(chunksRef.current, {
          type: recorder.mimeType || chunksRef.current[0]?.type || 'application/octet-stream',
        });
        chunksRef.current = [];
        recorderRef.current = null;
        stopTracks(stream);
        if (cancelledRef.current || requestId !== requestIdRef.current) return;
        void transcribeRecording(recording, requestId);
      };

      recorder.start();
      recordingStartedAtRef.current = Date.now();
      setPhase('recording');
      intervalRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
      }, 250);
      limitTimerRef.current = window.setTimeout(stopRecording, MAX_VOICE_RECORDING_SECONDS * 1000);
    } catch (cause) {
      stopTracks(stream);
      if (requestId !== requestIdRef.current || cancelledRef.current) return;
      const denied = cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'PermissionDeniedError');
      setError(denied
        ? 'Microphone permission was denied. Allow access in your browser settings or type your message.'
        : cause instanceof Error
          ? cause.message
          : 'Could not start microphone recording. You can still type your message.');
      setPhase('error');
    }
  }

  useEffect(() => {
    setPhase('idle');
    setElapsedSeconds(0);
    setError('');
  }, [resetKey]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    transcriptionRef.current?.abort();
    clearTimers();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    stopTracks();
  }, []);

  return <div className={`echo-voice-recorder ${expanded ? 'is-expanded' : ''}`}>
    {phase === 'requesting' ? <div className="echo-recorder-status" role="status">
      <span>Waiting for microphone permission…</span>
      <button ref={cancelButtonRef} type="button" className="echo-composer-text-button" onClick={cancelRecording}>Cancel</button>
    </div> : null}
    {phase === 'recording' ? <>
      <span className="echo-visually-hidden" role="status">Recording started. Press Stop to transcribe or Cancel to discard.</span>
      <div className="echo-recorder-status is-recording" aria-live="off">
        <span className="echo-recording-dot" aria-hidden="true" />
        <span>Recording {formatTime(elapsedSeconds)}</span>
        <button ref={stopButtonRef} type="button" className="echo-recorder-icon-button" aria-label="Stop voice recording" title="Stop recording" onClick={stopRecording}>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
        </button>
        <button ref={cancelButtonRef} type="button" className="echo-composer-text-button" onClick={cancelRecording}>Cancel</button>
      </div>
    </> : null}
    {phase === 'transcribing' ? <div className="echo-recorder-status" role="status">
      <span>Transcribing audio…</span>
      <button ref={cancelButtonRef} type="button" className="echo-composer-text-button" onClick={cancelRecording}>Cancel</button>
    </div> : null}
    {phase === 'ready' ? <span className="echo-transcript-ready" role="status">Transcript added. Review and edit before sending.</span> : null}
    {phase === 'error' ? <div className="echo-recorder-error" role="alert">
      <span>{error}</span>
      <button ref={retryButtonRef} type="button" className="echo-composer-text-button" onClick={() => void startRecording()}>Try again</button>
    </div> : null}
    {phase !== 'requesting' && phase !== 'recording' && phase !== 'transcribing' ? <button
      type="button"
      className="echo-recorder-icon-button"
      ref={startButtonRef}
      aria-label="Start voice recording"
      title="Record a message"
      disabled={disabled}
      onClick={() => void startRecording()}
    >
      <MicrophoneIcon />
    </button> : null}
  </div>;
}
