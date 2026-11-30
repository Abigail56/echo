import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import { API_BASE_URL, apiWebSocketUrl, auth, echoes, request } from '../../../lib/api';
import { openMicrophone } from '../../../lib/media';
import type { Echo, Message } from '../../../types';
import type { Person } from '../../../components/WorldScene';

const WorldScene = dynamic(() => import('../../../components/WorldScene'), { ssr: false });

type PeerState = {
  connection: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  settingRemoteAnswer: boolean;
};

type RoomSignal =
  | { type: 'candidate'; candidate: RTCIceCandidateInit }
  | RTCSessionDescriptionInit;

type SpeechResult = { transcript: string };
type SpeechRecognitionResult = ArrayLike<SpeechResult> & { isFinal: boolean };
type SpeechRecognitionEvent = { resultIndex: number; results: ArrayLike<SpeechRecognitionResult> };
type SpeechRecognitionError = { error: string };
type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};
type MeetingNote = { id: string; summary: string; created_at: string };
type RoomMessage = {
  id: string;
  kind: 'text' | 'voice';
  name: string;
  text: string;
  audioUrl?: string;
  translation?: string;
  translationLanguage?: string;
  translationError?: string;
};
type RoomParticipant = Person & { camera_enabled?: boolean };
type VoiceRecordingState = {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  recognition: SpeechRecognitionLike | null;
  transcript: string[];
  audioBlob: Blob | null;
  audioReady: boolean;
  recognitionReady: boolean;
  mimeType: string;
  timer: number | null;
};

const roomTranslationLanguages = [
  { code: 'en-US', name: 'English' },
  { code: 'es-ES', name: 'Spanish' },
  { code: 'fr-FR', name: 'French' },
  { code: 'pt-BR', name: 'Portuguese' },
  { code: 'de-DE', name: 'German' },
  { code: 'it-IT', name: 'Italian' },
  { code: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'ja-JP', name: 'Japanese' },
  { code: 'ko-KR', name: 'Korean' },
  { code: 'ar-SA', name: 'Arabic' },
  { code: 'yo-NG', name: 'Yoruba' },
  { code: 'ig-NG', name: 'Igbo' },
  { code: 'ha-NG', name: 'Hausa' },
];

const maxVoiceMessageBytes = 786432;
const roomIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emptyRoomId = '00000000-0000-0000-0000-000000000000';

const rtcConfiguration: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function isValidRoomId(value: string): boolean {
  return value !== emptyRoomId && roomIdPattern.test(value);
}

function getWebSocketUrl(roomId: string): string {
  return apiWebSocketUrl(`/world/rooms/${roomId}/live`);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the voice recording.'));
        return;
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Could not read the voice recording.'));
    reader.readAsDataURL(blob);
  });
}

function base64AudioUrl(audio: string, mimeType: string): string {
  const binary = window.atob(audio);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

function RoomCameraTile({
  name,
  stream,
  enabled,
  local = false,
}: {
  name: string;
  stream: MediaStream | null;
  enabled: boolean;
  local?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
    return () => {
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [stream]);

  return <article className={`immersive-v6-camera-tile${local ? ' is-local' : ''}`}>
    {stream
      ? <video ref={videoRef} autoPlay playsInline muted aria-label={`Live camera video from ${name}`} />
      : <div className="immersive-v6-camera-placeholder" aria-hidden="true">
        <span>{name.trim().charAt(0).toUpperCase() || 'E'}</span>
      </div>}
    <div className="immersive-v6-camera-label">
      <strong>{name}{local ? ' (you)' : ''}</strong>
      <span>{stream ? 'Camera on' : enabled ? 'Connecting camera…' : 'Camera off'}</span>
    </div>
  </article>;
}

export default function Immersive() {
  const router = useRouter();
  const { id } = router.query;
  const [people, setPeople] = useState<RoomParticipant[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [joinReady, setJoinReady] = useState(false);
  const [roomOwner, setRoomOwner] = useState(false);
  const [text, setText] = useState('');
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [roomReconnectKey, setRoomReconnectKey] = useState(0);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('Voice off');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Record<string, MediaStream>>({});
  const [worldSceneOpen, setWorldSceneOpen] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [microphoneId, setMicrophoneId] = useState('');
  const [echoMode, setEchoMode] = useState(false);
  const [echoesList, setEchoesList] = useState<Echo[]>([]);
  const [echoId, setEchoId] = useState('');
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [agentSpeaker, setAgentSpeaker] = useState('');
  const [notesRequested, setNotesRequested] = useState(false);
  const [notesReady, setNotesReady] = useState(false);
  const [notesCaptureReady, setNotesCaptureReady] = useState(false);
  const [notesConsent, setNotesConsent] = useState(false);
  const [transcriptionActive, setTranscriptionActive] = useState(false);
  const [noteParticipants, setNoteParticipants] = useState<Array<{ name: string; consented: boolean; transcribing: boolean }>>([]);
  const [noteTranscript, setNoteTranscript] = useState<Array<{ name: string; text: string }>>([]);
  const [savedNotes, setSavedNotes] = useState<MeetingNote[]>([]);
  const [notesError, setNotesError] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [translationConsent, setTranslationConsent] = useState(false);
  const [speechLanguage, setSpeechLanguage] = useState('en-US');
  const [translationLanguage, setTranslationLanguage] = useState('en-US');
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceFinishing, setVoiceFinishing] = useState(false);
  const [speakingToChat, setSpeakingToChat] = useState(false);
  const [voiceChatError, setVoiceChatError] = useState('');
  const [error, setError] = useState('');

  const socket = useRef<WebSocket | null>(null);
  const roomReconnectAttempts = useRef(0);
  const roomReconnectTimer = useRef<number | null>(null);
  const roomReconnectResetTimer = useRef<number | null>(null);
  const self = useRef('');
  const pos = useRef({ x: 0, z: 0 });
  const peers = useRef(new Map<string, PeerState>());
  const micStream = useRef<MediaStream | null>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const cameraRequest = useRef(false);
  const aiStream = useRef<MediaStream | null>(null);
  const micContext = useRef<AudioContext | null>(null);
  const micFrame = useRef<number | null>(null);
  const audioElements = useRef(new Map<string, HTMLAudioElement>());
  const audioContainer = useRef<HTMLDivElement>(null);
  const aiAudio = useRef<HTMLAudioElement | null>(null);
  const aiUrl = useRef<string | null>(null);
  const aiRequest = useRef<AbortController | null>(null);
  const noteRecognition = useRef<SpeechRecognitionLike | null>(null);
  const voiceState = useRef({ speaking: false, muted: false });
  const voiceRecordingRef = useRef<VoiceRecordingState | null>(null);
  const speechChatRecognition = useRef<SpeechRecognitionLike | null>(null);
  const speechChatParts = useRef<string[]>([]);
  const speechChatTimer = useRef<number | null>(null);
  const voiceAudioUrls = useRef(new Set<string>());

  useEffect(() => {
    if (typeof id !== 'string') return;
    roomReconnectAttempts.current = 0;
    setJoinReady(false);
    setAuthenticated(null);
    setRoomOwner(false);
    setNotesRequested(false);
    setNotesReady(false);
    setNotesCaptureReady(false);
    setNotesConsent(false);
    setNoteTranscript([]);
    setMessages([]);
    setCameraActive(false);
    setCameraStarting(false);
    setCameraError('');
    setTranslationConsent(false);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const invite = fragment.get('invite') || '';
    setInviteCode(invite);
    const SpeechRecognitionCtor = (window as SpeechRecognitionWindow).SpeechRecognition
      || (window as SpeechRecognitionWindow).webkitSpeechRecognition;
    setSpeechSupported(Boolean(SpeechRecognitionCtor));
    const browserLanguage = navigator.language.toLowerCase();
    const preferredLanguage = roomTranslationLanguages.find(language =>
      language.code.toLowerCase() === browserLanguage
      || language.code.split('-')[0].toLowerCase() === browserLanguage.split('-')[0]);
    if (preferredLanguage) {
      setSpeechLanguage(preferredLanguage.code);
      setTranslationLanguage(preferredLanguage.code);
    }
    auth.me()
      .then(user => {
        setAuthenticated(true);
        setGuestName(user.name);
        setJoinReady(true);
      })
      .catch(() => {
        setAuthenticated(false);
        setJoinReady(false);
      });
  }, [id]);

  function joinAsGuest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inviteCode || guestName.trim().length < 2) return;
    setJoinReady(true);
    setConnectionStatus('connecting');
    setError('');
  }

  const send = useCallback((payload: object) => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    send({
      type: 'translation-settings',
      enabled: translationConsent,
      language: translationLanguage,
    });
  }, [connected, send, translationConsent, translationLanguage]);

  useEffect(() => () => {
    voiceAudioUrls.current.forEach(url => URL.revokeObjectURL(url));
    voiceAudioUrls.current.clear();
  }, []);

  useEffect(() => {
    const activeUrls = new Set(messages.map(message => message.audioUrl).filter((url): url is string => Boolean(url)));
    voiceAudioUrls.current.forEach(url => {
      if (!activeUrls.has(url)) {
        URL.revokeObjectURL(url);
        voiceAudioUrls.current.delete(url);
      }
    });
  }, [messages]);

  const finishVoiceRecording = useCallback((recording: VoiceRecordingState) => {
    if (!recording.audioReady || !recording.recognitionReady || voiceRecordingRef.current !== recording) return;
    voiceRecordingRef.current = null;
    if (recording.timer !== null) window.clearTimeout(recording.timer);
    recording.stream.getTracks().forEach(track => track.stop());
    setVoiceRecording(false);
    setVoiceFinishing(false);
    const blob = recording.audioBlob;
    if (!blob?.size) {
      setVoiceChatError('The voice recording was empty. Please try again.');
      return;
    }
    if (blob.size > maxVoiceMessageBytes) {
      setVoiceChatError('That voice message is too large. Keep recordings shorter and try again.');
      return;
    }
    const transcript = recording.transcript.join(' ').trim().slice(0, 2000);
    void blobToBase64(blob).then(audioBase64 => {
      if (socket.current?.readyState !== WebSocket.OPEN) {
        throw new Error('Room connection ended before the voice message could be sent.');
      }
      send({
        type: 'voice-chat',
        audio_base64: audioBase64,
        mime_type: blob.type || recording.mimeType,
        text: transcript,
      });
    }).catch(cause => {
      setVoiceChatError(cause instanceof Error ? cause.message : 'Could not send the voice recording.');
    });
  }, [send]);

  const stopVoiceRecording = useCallback(() => {
    const recording = voiceRecordingRef.current;
    if (!recording) return;
    setVoiceFinishing(true);
    if (recording.timer !== null) window.clearTimeout(recording.timer);
    recording.timer = window.setTimeout(() => {
      if (voiceRecordingRef.current !== recording) return;
      if (!recording.audioReady && recording.recorder.state === 'inactive') {
        recording.audioBlob = new Blob(recording.chunks, { type: recording.recorder.mimeType || recording.mimeType });
        recording.audioReady = true;
      }
      if (!recording.recognitionReady) {
        recording.recognitionReady = true;
        try {
          recording.recognition?.abort();
        } catch (cause) {
          setVoiceChatError(`Speech recognition did not stop cleanly: ${cause instanceof Error ? cause.message : 'unknown error'}`);
        }
      }
      finishVoiceRecording(recording);
    }, 5000);
    if (recording.recorder.state !== 'inactive') {
      try {
        recording.recorder.stop();
      } catch (cause) {
        setVoiceChatError(`Could not finish the voice recording: ${cause instanceof Error ? cause.message : 'unknown error'}`);
        recording.audioBlob = new Blob(recording.chunks, { type: recording.recorder.mimeType || recording.mimeType });
        recording.audioReady = true;
      }
    }
    if (recording.recognition) {
      try {
        recording.recognition.stop();
      } catch (cause) {
        setVoiceChatError(`Could not stop speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
        recording.recognitionReady = true;
        finishVoiceRecording(recording);
      }
    } else {
      recording.recognitionReady = true;
      finishVoiceRecording(recording);
    }
  }, [finishVoiceRecording]);

  const discardVoiceRecording = useCallback(() => {
    const recording = voiceRecordingRef.current;
    if (!recording) return;
    voiceRecordingRef.current = null;
    if (recording.timer !== null) window.clearTimeout(recording.timer);
    try {
      recording.recognition?.abort();
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'InvalidStateError')) {
        setVoiceChatError(`Could not cancel speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
      }
    }
    try {
      if (recording.recorder.state !== 'inactive') recording.recorder.stop();
    } catch (cause) {
      setVoiceChatError(`Could not cancel the voice recording: ${cause instanceof Error ? cause.message : 'unknown error'}`);
    } finally {
      recording.stream.getTracks().forEach(track => track.stop());
    }
    setVoiceRecording(false);
    setVoiceFinishing(false);
  }, []);

  const startVoiceRecording = useCallback(async () => {
    if (voiceRecordingRef.current || speakingToChat || transcriptionActive) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceChatError('Voice recordings are not supported in this browser.');
      return;
    }
    setVoiceChatError('');
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneId ? { deviceId: { exact: microphoneId }, echoCancellation: true, noiseSuppression: true } : true,
        video: false,
      });
      const supportedTypes = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported(type)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const recording: VoiceRecordingState = {
        recorder,
        stream,
        chunks: [],
        recognition: null,
        transcript: [],
        audioBlob: null,
        audioReady: false,
        recognitionReady: true,
        mimeType: mimeType || recorder.mimeType || 'audio/webm',
        timer: null,
      };
      const SpeechRecognitionCtor = (window as SpeechRecognitionWindow).SpeechRecognition
        || (window as SpeechRecognitionWindow).webkitSpeechRecognition;
      if (SpeechRecognitionCtor) {
        const recognition = new SpeechRecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.lang = speechLanguage;
        recording.recognition = recognition;
        recording.recognitionReady = false;
        recognition.onresult = event => {
          for (let index = event.resultIndex; index < event.results.length; index += 1) {
            const result = event.results[index];
            const transcript = result?.[0]?.transcript?.trim();
            if (result?.isFinal && transcript) recording.transcript.push(transcript);
          }
        };
        recognition.onerror = event => {
          setVoiceChatError(`Speech recognition error: ${event.error}. The recording can still be sent without a transcript.`);
        };
        recognition.onend = () => {
          recording.recognitionReady = true;
          finishVoiceRecording(recording);
        };
      } else {
        setVoiceChatError('This browser can record voice, but does not support speech recognition for the transcript or translation.');
      }
      recorder.ondataavailable = event => {
        if (event.data.size) recording.chunks.push(event.data);
      };
      recorder.onstop = () => {
        recording.audioBlob = new Blob(recording.chunks, { type: recorder.mimeType || recording.mimeType });
        recording.audioReady = true;
        finishVoiceRecording(recording);
      };
      recorder.onerror = () => {
        setVoiceChatError('The audio recorder reported an error. The voice message may be incomplete.');
        stopVoiceRecording();
      };
      voiceRecordingRef.current = recording;
      recorder.start(250);
      if (recording.recognition) {
        try {
          recording.recognition.start();
        } catch (cause) {
          recording.recognitionReady = true;
          recording.recognition = null;
          setVoiceChatError(`Speech recognition could not start: ${cause instanceof Error ? cause.message : 'unknown error'}. The recording can still be sent.`);
        }
      }
      setVoiceRecording(true);
      recording.timer = window.setTimeout(stopVoiceRecording, 30000);
    } catch (cause) {
      const currentRecording = voiceRecordingRef.current;
      const cleanupErrors: string[] = [];
      if (currentRecording?.stream === stream) {
        voiceRecordingRef.current = null;
        try {
          currentRecording.recognition?.abort();
        } catch (cleanupCause) {
          if (!(cleanupCause instanceof DOMException && cleanupCause.name === 'InvalidStateError')) {
            cleanupErrors.push('Could not cancel speech recognition.');
          }
        }
        try {
          if (currentRecording.recorder.state !== 'inactive') currentRecording.recorder.stop();
        } catch {
          cleanupErrors.push('Could not stop the recorder cleanly.');
        } finally {
          currentRecording.stream.getTracks().forEach(track => track.stop());
        }
      } else {
        stream?.getTracks().forEach(track => track.stop());
      }
      setVoiceRecording(false);
      const startError = cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access and try again.'
        : `Could not start voice recording: ${cause instanceof Error ? cause.message : 'unknown error'}`;
      setVoiceChatError([startError, ...cleanupErrors].join(' '));
    }
  }, [finishVoiceRecording, microphoneId, speakingToChat, speechLanguage, stopVoiceRecording, transcriptionActive]);

  const toggleSpeechToChat = useCallback(() => {
    const activeRecognition = speechChatRecognition.current;
    if (activeRecognition) {
      try {
        activeRecognition.stop();
      } catch (cause) {
        setVoiceChatError(`Could not finish speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
      }
      return;
    }
    if (voiceRecordingRef.current || transcriptionActive) return;
    const SpeechRecognitionCtor = (window as SpeechRecognitionWindow).SpeechRecognition
      || (window as SpeechRecognitionWindow).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setVoiceChatError('This browser does not support speech-to-text chat. You can still send a voice recording.');
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    speechChatParts.current = [];
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = speechLanguage;
    recognition.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript?.trim();
        if (result?.isFinal && transcript) speechChatParts.current.push(transcript);
      }
    };
    recognition.onerror = event => setVoiceChatError(`Speech recognition error: ${event.error}.`);
    recognition.onend = () => {
      if (speechChatRecognition.current !== recognition) return;
      speechChatRecognition.current = null;
      if (speechChatTimer.current !== null) window.clearTimeout(speechChatTimer.current);
      speechChatTimer.current = null;
      setSpeakingToChat(false);
      const transcript = speechChatParts.current.join(' ').trim().slice(0, 2000);
      if (transcript) {
        send({ type: 'voice-chat', text: transcript, audio_base64: '' });
        setVoiceChatError('');
      } else {
        setVoiceChatError('No speech was recognized. Try again or send a voice recording.');
      }
    };
    speechChatRecognition.current = recognition;
    try {
      recognition.start();
      setSpeakingToChat(true);
      setVoiceChatError('');
      speechChatTimer.current = window.setTimeout(() => recognition.stop(), 30000);
    } catch (cause) {
      speechChatRecognition.current = null;
      setVoiceChatError(`Could not start speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
    }
  }, [send, speechLanguage, transcriptionActive]);

  const cancelSpeechToChat = useCallback(() => {
    const recognition = speechChatRecognition.current;
    speechChatRecognition.current = null;
    if (speechChatTimer.current !== null) window.clearTimeout(speechChatTimer.current);
    speechChatTimer.current = null;
    setSpeakingToChat(false);
    if (!recognition) return;
    recognition.onend = null;
    try {
      recognition.abort();
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'InvalidStateError')) {
        setVoiceChatError(`Could not stop speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
      }
    }
  }, []);

  const changeTranslationConsent = useCallback((enabled: boolean) => {
    setTranslationConsent(enabled);
  }, []);

  function speakTranslation(message: RoomMessage) {
    if (!message.translation) return;
    if (!('speechSynthesis' in window)) {
      setVoiceChatError('Spoken translations are not supported in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.translation);
    utterance.lang = message.translationLanguage || translationLanguage;
    window.speechSynthesis.speak(utterance);
  }

  useEffect(() => {
    if (translationConsent) return;
    window.speechSynthesis?.cancel();
  }, [translationConsent]);

  const stopMeetingTranscription = useCallback(() => {
    const recognition = noteRecognition.current;
    noteRecognition.current = null;
    setTranscriptionActive(false);
    send({ type: 'note-capture', active: false });
    if (!recognition) return;
    recognition.onend = null;
    try {
      recognition.abort();
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'InvalidStateError')) {
        setNotesError(`Could not stop speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
      }
    }
  }, []);

  const startMeetingTranscription = useCallback(() => {
    if (noteRecognition.current) return;
    if (voiceRecordingRef.current || speechChatRecognition.current) {
      setNotesError('Stop voice chat recognition before starting meeting-note recognition.');
      return;
    }
    if (!notesReady || (!roomOwner && !notesConsent)) {
      setNotesError('Speech recognition can start only after all attendees consent.');
      return;
    }
    const SpeechRecognitionCtor = (window as SpeechRecognitionWindow).SpeechRecognition
      || (window as SpeechRecognitionWindow).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setNotesError('This browser does not support speech recognition. Notes cannot capture your voice here.');
      return;
    }
    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = navigator.language || 'en-US';
      recognition.onresult = event => {
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript?.trim();
          if (result?.isFinal && transcript) send({ type: 'note-transcript', text: transcript });
        }
      };
      recognition.onerror = event => setNotesError(`Speech recognition error: ${event.error}. You can still participate, but your speech may not appear in the notes.`);
      recognition.onend = () => {
        if (noteRecognition.current === recognition) {
          noteRecognition.current = null;
          setTranscriptionActive(false);
          send({ type: 'note-capture', active: false });
          setNotesError('Speech recognition ended. Stop and restart note-taking if you want to continue capturing speech.');
        }
      };
      noteRecognition.current = recognition;
      recognition.start();
      send({ type: 'note-capture', active: true });
      setTranscriptionActive(true);
      setNotesError('');
    } catch (cause) {
      noteRecognition.current = null;
      setNotesError(`Could not start speech recognition: ${cause instanceof Error ? cause.message : 'unknown error'}`);
      send({ type: 'notes-consent', consented: false });
      setNotesConsent(false);
    }
  }, [notesConsent, notesReady, roomOwner, send]);

  useEffect(() => {
    if (!notesReady || (!roomOwner && !notesConsent)) stopMeetingTranscription();
  }, [notesReady, notesConsent, roomOwner, stopMeetingTranscription]);

  const publishVoiceState = useCallback((speaking: boolean, isMuted: boolean) => {
    if (voiceState.current.speaking === speaking && voiceState.current.muted === isMuted) return;
    voiceState.current = { speaking, muted: isMuted };
    send({ type: 'voice-state', speaking, muted: isMuted });
  }, [send]);

  const addLocalTracks = useCallback((peer: PeerState) => {
    const streams = [micStream.current, cameraStream.current, aiStream.current]
      .filter((stream): stream is MediaStream => stream !== null);
    for (const stream of streams) {
      for (const track of stream.getTracks()) {
        const senders = peer.connection.getSenders();
        if (senders.some(sender => sender.track?.id === track.id)) continue;
        const endedSender = senders.find(sender => sender.track?.kind === track.kind && sender.track.readyState === 'ended');
        if (endedSender) {
          void endedSender.replaceTrack(track).catch(cause => {
            setError(`Could not switch outgoing ${track.kind} track: ${cause instanceof Error ? cause.message : 'unknown error'}`);
          });
        } else {
          peer.connection.addTrack(track, stream);
        }
      }
    }
  }, []);

  const createPeer = useCallback((participantId: string): PeerState => {
    const existing = peers.current.get(participantId);
    if (existing) return existing;

    const connection = new RTCPeerConnection(rtcConfiguration);
    const state: PeerState = {
      connection,
      polite: self.current.localeCompare(participantId) > 0,
      makingOffer: false,
      ignoreOffer: false,
      settingRemoteAnswer: false,
    };
    peers.current.set(participantId, state);
    addLocalTracks(state);

    connection.onicecandidate = event => {
      if (event.candidate) {
        send({
          type: 'voice-signal',
          target: participantId,
          signal: { type: 'candidate', candidate: event.candidate.toJSON() },
        });
      }
    };
    connection.ontrack = event => {
      if (event.track.kind === 'video') {
        const stream = new MediaStream([event.track]);
        setRemoteVideoStreams(current => ({ ...current, [participantId]: stream }));
        event.track.onended = () => {
          setRemoteVideoStreams(current => {
            const next = { ...current };
            delete next[participantId];
            return next;
          });
        };
        return;
      }
      let audio = audioElements.current.get(participantId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.dataset.participant = participantId;
        audioContainer.current?.appendChild(audio);
        audioElements.current.set(participantId, audio);
      }
      audio.srcObject = event.streams[0] || new MediaStream([event.track]);
      void audio.play().catch(() => setVoiceStatus('Voice connected · click the page to enable remote audio'));
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed' || connection.connectionState === 'closed') {
        connection.close();
        peers.current.delete(participantId);
        const audio = audioElements.current.get(participantId);
        audio?.remove();
        audioElements.current.delete(participantId);
        setRemoteVideoStreams(current => {
          const next = { ...current };
          delete next[participantId];
          return next;
        });
      }
      setVoiceConnected([...peers.current.values()].some(peer => peer.connection.connectionState === 'connected'));
    };
    connection.onnegotiationneeded = async () => {
      try {
        state.makingOffer = true;
        await connection.setLocalDescription();
        send({ type: 'voice-signal', target: participantId, signal: connection.localDescription });
      } catch (cause) {
        setError(`Could not establish voice connection: ${cause instanceof Error ? cause.message : 'negotiation failed'}`);
      } finally {
        state.makingOffer = false;
      }
    };
    return state;
  }, [addLocalTracks, send]);

  const closePeers = useCallback(() => {
    peers.current.forEach(peer => peer.connection.close());
    peers.current.clear();
    audioElements.current.forEach(audio => {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
    });
    audioElements.current.clear();
    setVoiceConnected(false);
    setRemoteVideoStreams({});
  }, []);

  const stopMicrophone = useCallback(async (status = 'Voice off') => {
    if (micFrame.current !== null) cancelAnimationFrame(micFrame.current);
    micFrame.current = null;
    micStream.current?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
    micStream.current = null;
    if (micContext.current && micContext.current.state !== 'closed') await micContext.current.close();
    micContext.current = null;
    setMicActive(false);
    setMuted(false);
    setMicLevel(0);
    if (!aiSpeaking) publishVoiceState(false, false);
    setVoiceStatus(status);
  }, [aiSpeaking, publishVoiceState]);

  const stopAi = useCallback(() => {
    aiRequest.current?.abort();
    aiRequest.current = null;
    aiAudio.current?.pause();
    aiAudio.current = null;
    aiStream.current?.getTracks().forEach(track => track.stop());
    aiStream.current = null;
    if (aiUrl.current) URL.revokeObjectURL(aiUrl.current);
    aiUrl.current = null;
    setAiBusy(false);
    setAiSpeaking(false);
    setAgentSpeaker('');
    send({ type: 'agent-state', speaking: false });
    publishVoiceState(false, voiceState.current.muted);
    setVoiceStatus('AI speech stopped');
  }, [publishVoiceState, send]);

  const stopCamera = useCallback((status = '') => {
    const stream = cameraStream.current;
    cameraStream.current = null;
    stream?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
    setCameraActive(false);
    send({ type: 'camera-state', enabled: false });
    if (status) setCameraError(status);
  }, [send]);

  const closeVoice = useCallback(() => {
    stopAi();
    stopCamera();
    void stopMicrophone();
    closePeers();
  }, [closePeers, stopAi, stopCamera, stopMicrophone]);

  const listMicrophones = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      setMicrophones((await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'audioinput'));
    } catch (cause) {
      setError(`Unable to list audio devices: ${cause instanceof Error ? cause.message : 'unknown error'}`);
    }
  }, []);

  const startMicrophone = useCallback(async (deviceId = microphoneId) => {
    setError('');
    if (echoMode) {
      setError('Switch to live voice mode before starting the microphone.');
      return;
    }
    await stopMicrophone('Requesting microphone permission…');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture requires a supported browser and a secure context (HTTPS or localhost).');
      setVoiceStatus('Microphone unavailable');
      return;
    }
    try {
      const capture = await openMicrophone(deviceId);
      const stream = capture.stream;
      if (capture.deviceId) setMicrophoneId(capture.deviceId);
      micStream.current = stream;
      const context = new AudioContext();
      micContext.current = context;
      await context.resume();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let lastSent = 0;
      const update = (now: number) => {
        if (micStream.current !== stream) return;
        analyser.getByteTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length);
        const level = Math.min(1, rms * 7);
        setMicLevel(stream.getAudioTracks()[0]?.enabled ? level : 0);
        if (now - lastSent > 250) {
          const speaking = level > 0.035 && Boolean(stream.getAudioTracks()[0]?.enabled);
          publishVoiceState(speaking, !stream.getAudioTracks()[0]?.enabled);
          lastSent = now;
        }
        micFrame.current = requestAnimationFrame(update);
      };
      micFrame.current = requestAnimationFrame(update);
      stream.getAudioTracks().forEach(track => {
        track.onended = () => { void stopMicrophone('Microphone disconnected'); };
      });
      peers.current.forEach(addLocalTracks);
      setMicActive(true);
      setMuted(false);
      setVoiceStatus(capture.usedFallback
        ? `Microphone active · using ${capture.label} · direct peer-to-peer voice`
        : 'Microphone active · direct peer-to-peer voice');
      await listMicrophones();
    } catch (cause) {
      await stopMicrophone();
      const name = cause instanceof DOMException ? cause.name : '';
      setError(name === 'NotAllowedError'
        ? 'Microphone permission denied. Allow access in browser settings and retry.'
        : name === 'NotFoundError'
          ? 'No microphone found. Connect a microphone and retry.'
          : `Could not start microphone: ${cause instanceof Error ? cause.message : 'unknown error'}`);
    }
  }, [addLocalTracks, echoMode, listMicrophones, microphoneId, publishVoiceState, stopMicrophone]);

  const startCamera = useCallback(async () => {
    if (!connected || cameraStream.current || cameraRequest.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access requires HTTPS and a supported browser.');
      return;
    }
    cameraRequest.current = true;
    setCameraStarting(true);
    setCameraError('');
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error('No camera track was returned by the browser.');
      if (socket.current?.readyState !== WebSocket.OPEN) {
        stream.getTracks().forEach(mediaTrack => mediaTrack.stop());
        return;
      }
      cameraStream.current = stream;
      track.onended = () => {
        if (cameraStream.current === stream) stopCamera('The camera disconnected.');
      };
      peers.current.forEach(addLocalTracks);
      setCameraActive(true);
      send({ type: 'camera-state', enabled: true });
    } catch (cause) {
      stream?.getTracks().forEach(track => track.stop());
      const name = cause instanceof DOMException ? cause.name : '';
      setCameraError(name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in browser settings and retry.'
        : name === 'NotFoundError'
          ? 'No camera was found. Connect a camera and retry.'
          : `Could not start the camera: ${cause instanceof Error ? cause.message : 'unknown error'}`);
    } finally {
      cameraRequest.current = false;
      setCameraStarting(false);
    }
  }, [addLocalTracks, connected, send, stopCamera]);

  useEffect(() => {
    if (typeof id !== 'string' || !isValidRoomId(id) || !joinReady) return;
    let disposed = false;
    const ws = new WebSocket(getWebSocketUrl(id));
    socket.current = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'join',
        invite_code: inviteCode,
        display_name: guestName.trim(),
      }));
    };
    ws.onclose = event => {
      if (disposed) return;
      setConnected(false);
      setNotesRequested(false);
      setNotesReady(false);
      setNotesCaptureReady(false);
      stopMeetingTranscription();
      discardVoiceRecording();
      cancelSpeechToChat();
      closeVoice();
      setPeople([]);
      if (event.code === 1008) {
        setConnectionStatus('disconnected');
        setVoiceStatus('Room access rejected');
        setError(previous => previous || 'This room rejected the connection. Check the invitation and account access.');
        return;
      }
      if (roomReconnectAttempts.current >= 5) {
        setConnectionStatus('disconnected');
        setVoiceStatus('Room connection lost · reconnect attempts exhausted');
        setError('Room connection failed after five retries. Check the network and reload to try again.');
        return;
      }
      roomReconnectAttempts.current += 1;
      const attempt = roomReconnectAttempts.current;
      setConnectionStatus('connecting');
      setVoiceStatus(`Room connection interrupted · retrying (${attempt}/5)…`);
      roomReconnectTimer.current = window.setTimeout(() => {
        roomReconnectTimer.current = null;
        setRoomReconnectKey(current => current + 1);
      }, Math.min(1000 * (2 ** (attempt - 1)), 10000));
    };
    ws.onerror = () => {
      if (!disposed) setError('Unable to connect to the authorized room signaling service.');
    };
    ws.onmessage = event => {
      if (disposed || socket.current !== ws) return;
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        setError('Received invalid room data.');
        return;
      }
      if (message.type === 'room-error') {
        setConnectionStatus('disconnected');
        setError(typeof message.message === 'string' ? message.message : 'This room is unavailable.');
        return;
      }
      if (message.type === 'welcome' && typeof message.participant_id === 'string') {
        if (roomReconnectResetTimer.current !== null) window.clearTimeout(roomReconnectResetTimer.current);
        roomReconnectResetTimer.current = window.setTimeout(() => {
          roomReconnectAttempts.current = 0;
          roomReconnectResetTimer.current = null;
        }, 30000);
        self.current = message.participant_id;
        setConnected(true);
        setConnectionStatus('connected');
        setRoomOwner(message.is_owner === true);
        setError('');
        const participants = Array.isArray(message.participants) ? message.participants as RoomParticipant[] : [];
        setPeople(participants);
        participants.filter(person => person.id !== self.current).forEach(person => createPeer(person.id));
        if (message.is_owner === true) {
          void request<MeetingNote[]>(`/world/rooms/${encodeURIComponent(id)}/notes`)
            .then(setSavedNotes)
            .catch(cause => setNotesError(cause instanceof Error ? cause.message : 'Could not load saved meeting notes.'));
        }
      } else if (message.type === 'join') {
        const participant = message.participant as RoomParticipant;
        if (participant?.id && participant.id !== self.current) {
          setPeople(current => [...current.filter(person => person.id !== participant.id), participant]);
          createPeer(participant.id);
        }
      } else if (message.type === 'leave' && typeof message.id === 'string') {
        setPeople(current => current.filter(person => person.id !== message.id));
        setRemoteVideoStreams(current => {
          const next = { ...current };
          delete next[message.id as string];
          return next;
        });
        const peer = peers.current.get(message.id);
        peer?.connection.close();
        peers.current.delete(message.id);
        audioElements.current.get(message.id)?.remove();
        audioElements.current.delete(message.id);
      } else if (message.type === 'move' && typeof message.id === 'string') {
        setPeople(current => current.map(person => person.id === message.id
          ? { ...person, x: Number(message.x), z: Number(message.z) }
          : person));
      } else if (message.type === 'voice-state' && typeof message.id === 'string') {
        setPeople(current => current.map(person => person.id === message.id
          ? { ...person, speaking: message.speaking === true, muted: message.muted === true }
          : person));
      } else if (message.type === 'camera-state' && typeof message.id === 'string') {
        setPeople(current => current.map(person => person.id === message.id
          ? { ...person, camera_enabled: message.enabled === true }
          : person));
      } else if (message.type === 'notes-requested') {
        const stopped = message.stopped === true;
        setNotesRequested(!stopped);
        if (stopped) {
          setNotesReady(false);
          setNotesCaptureReady(false);
          setNotesConsent(false);
          setNoteTranscript([]);
        }
      } else if (message.type === 'notes-state') {
        setNotesRequested(message.requested === true);
        setNotesReady(message.ready === true);
        setNotesCaptureReady(message.capture_ready === true);
        if (Array.isArray(message.participants)) {
          setNoteParticipants(message.participants.filter((person): person is { name: string; consented: boolean; transcribing: boolean } =>
            typeof person === 'object' && person !== null
            && typeof (person as { name?: unknown }).name === 'string'
            && typeof (person as { consented?: unknown }).consented === 'boolean'
            && typeof (person as { transcribing?: unknown }).transcribing === 'boolean'));
        }
      } else if (message.type === 'note-transcript' && typeof message.name === 'string' && typeof message.text === 'string') {
        const line = { name: message.name, text: message.text };
        setNoteTranscript(current => {
          const next = [...current, line];
          let size = next.reduce((total, item) => total + item.name.length + item.text.length + 2, 0);
          while (next.length > 1 && size > 20000) {
            const removed = next.shift();
            if (removed) size -= removed.name.length + removed.text.length + 2;
          }
          return next;
        });
      } else if (message.type === 'agent-state') {
        setAgentSpeaker(message.speaking === true && typeof message.name === 'string' ? message.name : '');
      } else if (message.type === 'voice-signal' && typeof message.from === 'string') {
        const peer = createPeer(message.from);
        const signal = message.signal as RoomSignal;
        void (async () => {
          try {
            if (signal.type === 'candidate') {
              await peer.connection.addIceCandidate(signal.candidate);
              return;
            }
            const description = signal as RTCSessionDescriptionInit;
            const collision = description.type === 'offer'
              && (peer.makingOffer || peer.connection.signalingState !== 'stable');
            peer.ignoreOffer = !peer.polite && collision;
            if (peer.ignoreOffer) return;
            peer.settingRemoteAnswer = description.type === 'answer';
            await peer.connection.setRemoteDescription(description);
            peer.settingRemoteAnswer = false;
            if (description.type === 'offer') {
              addLocalTracks(peer);
              await peer.connection.setLocalDescription();
              send({ type: 'voice-signal', target: message.from, signal: peer.connection.localDescription });
            }
          } catch (cause) {
            if (!peer.ignoreOffer) setError(`Voice signaling failed: ${cause instanceof Error ? cause.message : 'unknown error'}`);
          }
        })();
      } else if (message.type === 'voice-chat') {
        const audio = typeof message.audio_base64 === 'string' ? message.audio_base64 : '';
        const mimeType = typeof message.mime_type === 'string' ? message.mime_type : 'audio/webm';
        let audioUrl: string | undefined;
        if (audio) {
          try {
            audioUrl = base64AudioUrl(audio, mimeType);
            voiceAudioUrls.current.add(audioUrl);
          } catch {
            setVoiceChatError('A voice message could not be played in this browser.');
          }
        }
        setMessages(current => [...current.slice(-29), {
          id: typeof message.id === 'string' ? message.id : `${Date.now()}-${Math.random()}`,
          kind: 'voice',
          name: String(message.name || 'Participant'),
          text: typeof message.text === 'string' ? message.text : '',
          ...(audioUrl ? { audioUrl } : {}),
        }]);
      } else if (message.type === 'voice-translation' && typeof message.id === 'string' && typeof message.text === 'string') {
        setMessages(current => current.map(item => item.id === message.id
          ? {
            ...item,
            translation: message.text as string,
            translationLanguage: typeof message.language === 'string' ? message.language : undefined,
            translationError: undefined,
          }
          : item));
      } else if (message.type === 'voice-translation-error' && typeof message.id === 'string') {
        setMessages(current => current.map(item => item.id === message.id
          ? { ...item, translationError: String(message.message || 'Translation is temporarily unavailable.') }
          : item));
      } else if (message.type === 'voice-error') {
        setVoiceChatError(String(message.message || 'Voice chat could not be sent.'));
      } else if (message.type === 'chat') {
        setMessages(current => [...current.slice(-29), {
          id: `${Date.now()}-${Math.random()}`,
          kind: 'text',
          name: String(message.name || 'Participant'),
          text: String(message.message || ''),
        }]);
      }
    };
    return () => {
      disposed = true;
      if (roomReconnectTimer.current !== null) {
        window.clearTimeout(roomReconnectTimer.current);
        roomReconnectTimer.current = null;
      }
      if (roomReconnectResetTimer.current !== null) {
        window.clearTimeout(roomReconnectResetTimer.current);
        roomReconnectResetTimer.current = null;
      }
      if (socket.current === ws) socket.current = null;
      if (ws.readyState < WebSocket.CLOSING) ws.close(1000, 'Room page closed');
      stopMeetingTranscription();
      discardVoiceRecording();
      cancelSpeechToChat();
      closeVoice();
    };
  }, [id, joinReady, inviteCode, guestName, roomReconnectKey, addLocalTracks, cancelSpeechToChat, closeVoice, createPeer, discardVoiceRecording, send, stopMeetingTranscription]);

  useEffect(() => {
    if (!echoMode || !roomOwner) return;
    let active = true;
    echoes.list().then(items => {
      if (!active) return;
      setEchoesList(items);
      setEchoId(items[0]?.id || '');
    }).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not load ECHOs'));
    return () => { active = false; };
  }, [echoMode, roomOwner]);

  async function toggleMute() {
    const track = micStream.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
    publishVoiceState(false, !track.enabled);
    setVoiceStatus(track.enabled ? 'Microphone active' : 'Microphone muted');
  }

  async function askEcho(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roomOwner || !echoId || !question.trim() || aiBusy || aiSpeaking) return;
    const prompt = question.trim();
    setQuestion('');
    const controller = new AbortController();
    aiRequest.current = controller;
    setAiBusy(true);
    setError('');
    setVoiceStatus('AI responding…');
    try {
      const result = await request<{ echo_name: string; reply: string }>(`/world/rooms/${encodeURIComponent(String(id))}/agent-response`, {
        method: 'POST',
        body: JSON.stringify({ echo_id: echoId, message: prompt }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const response = await fetch(`${API_BASE_URL}/avatar/speech`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: result.reply, voice: 'en-us' }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || `Speech request failed (${response.status})`);
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      aiUrl.current = url;
      const audio = new Audio(url);
      aiAudio.current = audio;
      const captureAudio = audio as HTMLAudioElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const captureStream = captureAudio.captureStream || captureAudio.mozCaptureStream;
      if (!captureStream) {
        throw new Error('This browser cannot share AI-generated audio with other room participants.');
      }
      const stream = captureStream.call(audio);
      aiStream.current = stream;
      peers.current.forEach(addLocalTracks);
      audio.onended = () => {
        publishVoiceState(false, muted);
        setAiSpeaking(false);
        setAgentSpeaker('');
        send({ type: 'agent-state', speaking: false });
        setVoiceStatus('AI speech finished');
        stream.getTracks().forEach(track => track.stop());
        aiStream.current = null;
        if (aiUrl.current) URL.revokeObjectURL(aiUrl.current);
        aiUrl.current = null;
      };
      await audio.play();
      setAiBusy(false);
      setAiSpeaking(true);
      setAgentSpeaker(`${result.echo_name} · AI`);
      send({ type: 'agent-state', speaking: true, name: `${result.echo_name} · AI` });
      publishVoiceState(true, false);
      setVoiceStatus('AI speaking · transmitted to room participants');
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'AI speech unavailable');
        setVoiceStatus('AI speech unavailable');
      }
      setAiBusy(false);
      setAiSpeaking(false);
      setAgentSpeaker('');
      send({ type: 'agent-state', speaking: false });
    } finally {
      if (aiRequest.current === controller) aiRequest.current = null;
    }
  }

  function startRoomNotes() {
    if (!speechSupported) {
      setNotesError('Speech recognition is not available in this browser. Try a browser with built-in speech recognition.');
      return;
    }
    setNotesError('');
    setNoteTranscript([]);
    setNotesConsent(true);
    send({ type: 'notes-start' });
  }

  function respondToNotesRequest(consented: boolean) {
    if (!consented) stopMeetingTranscription();
    setNotesConsent(consented);
    setNotesError('');
    send({ type: 'notes-consent', consented });
  }

  function stopRoomNotes() {
    send({ type: 'notes-stop' });
    setNotesRequested(false);
    setNotesReady(false);
    setNotesCaptureReady(false);
    setNotesConsent(false);
    setNoteTranscript([]);
  }

  async function saveMeetingSummary() {
    if (!notesCaptureReady || !noteTranscript.length || typeof id !== 'string') return;
    setNotesError('');
    setSavingNotes(true);
    try {
      const transcript = noteTranscript.map(line => `${line.name}: ${line.text}`).join('\n');
      const note = await request<MeetingNote>(`/world/rooms/${encodeURIComponent(id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ transcript }),
      });
      setSavedNotes(current => [note, ...current]);
      stopRoomNotes();
      setNotesError('');
    } catch (cause) {
      setNotesError(cause instanceof Error ? cause.message : 'Could not save meeting notes.');
    } finally {
      setSavingNotes(false);
    }
  }

  const agentVisible = notesRequested || Boolean(agentSpeaker);
  const roomPeople = [
    ...people,
    ...(agentVisible ? [{
      id: 'echo-meeting-agent',
      name: agentSpeaker || 'ECHO AI note-taker',
      x: 0,
      z: 0,
      color: '#b998f3',
    } as Person] : []),
  ];

  function move(dx: number, dz: number) {
    pos.current = {
      x: Math.max(-20, Math.min(20, pos.current.x + dx)),
      z: Math.max(-20, Math.min(20, pos.current.z + dz)),
    };
    send({ type: 'move', ...pos.current });
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connected || !text.trim()) return;
    send({ type: 'chat', message: text.slice(0, 500) });
    setText('');
  }

  if (authenticated === null) {
    return <Layout><main className="container narrow"><p className="muted" role="status">Checking meeting access…</p></main></Layout>;
  }
  if (typeof id === 'string' && !isValidRoomId(id)) {
    return <Layout><main className="container narrow">
      <h1>Invalid meeting link</h1>
      <p className="muted">This room link does not contain a valid room ID. Ask the host for a fresh invitation link.</p>
      <Link className="button" href="/world/rooms">Browse available rooms</Link>
    </main></Layout>;
  }
  if (!authenticated && !inviteCode) {
    return <Layout><main className="container narrow">
      <h1>Join this ECHO meeting</h1>
      <p className="muted">Sign in, or ask the host for a room invitation link.</p>
      <Link className="button" href="/login">Sign in to ECHO</Link>
    </main></Layout>;
  }
  if (!authenticated && !joinReady) {
    return <Layout><main className="container narrow room-guest-join">
      <span className="section-kicker">INVITED TO ECHO WORLD</span>
      <h1>Join the meeting</h1>
      <p className="muted">Choose the name others will see. Your invite grants access to this room; only share it with people you trust.</p>
      <form onSubmit={joinAsGuest}>
        <label htmlFor="guest-display-name">Your name</label>
        <input id="guest-display-name" value={guestName} minLength={2} maxLength={50} required onChange={event => setGuestName(event.target.value)} />
        <button className="button" type="submit" disabled={!guestName.trim() || !inviteCode}>Join meeting</button>
      </form>
      <p className="muted smallprint">You do not need an ECHO account. This link works only while you can access the network hosting this ECHO site.</p>
    </main></Layout>;
  }

  return <Layout loggedIn={authenticated}>
    <Head><title>Live Room | ECHO World</title><meta name="description" content="Join an ECHO World room for live conversation, optional peer voice and an accessible 3D scene." /></Head>
    <main className="container immersive-room immersive-v6">
      <header className="immersive-v6-hero">
        <div><span className="section-kicker">ECHO WORLD / MEETING</span><h1>Live meeting</h1></div>
        <div className={`immersive-v6-connection ${connectionStatus === 'connected' ? 'is-online' : ''}`} role="status" aria-live="polite">
          <span className="immersive-v6-connection-dot" /> {connectionStatus === 'connected' ? 'Room connected' : connectionStatus === 'connecting' ? 'Connecting to room…' : 'Connection lost'}
        </div>
        <Link className="button button-outline small" href="/world/rooms">Leave meeting</Link>
      </header>
      {connectionStatus === 'disconnected' && joinReady ? <div className="immersive-v6-disconnected" role="alert">
        <div><strong>Room connection ended.</strong><p>The invite may be invalid or expired, or the live connection was interrupted. Your microphone and peer connections have been stopped.</p></div>
        <button className="button" type="button" onClick={() => window.location.reload()}>Reconnect to room ↻</button>
      </div> : null}
      <div className="immersive-v6-main-grid">
        <section className="immersive-v6-stage" aria-label="Room stage">
          <div className="immersive-v6-stage-top"><span>CAMERAS</span><span>{people.length + (connected ? 1 : 0) + (agentVisible ? 1 : 0)} {people.length + (connected ? 1 : 0) + (agentVisible ? 1 : 0) === 1 ? 'participant' : 'participants'} online</span></div>
          <div className="immersive-v6-camera-grid" aria-label="Meeting camera videos">
            {connected ? <RoomCameraTile name="You" stream={cameraStream.current} enabled={cameraActive} local /> : null}
            {people.filter(person => person.id !== self.current).map(person => <RoomCameraTile
              key={person.id}
              name={person.name}
              stream={person.camera_enabled ? remoteVideoStreams[person.id] || null : null}
              enabled={person.camera_enabled === true}
            />)}
          </div>
          <details className="immersive-v6-world" onToggle={event => setWorldSceneOpen(event.currentTarget.open)}>
            <summary>Shared 3D space <span>Optional</span></summary>
            {worldSceneOpen ? <>
              <WorldScene people={roomPeople}/>
              <div className="immersive-v6-stage-bottom"><span>Drag to orbit · Scroll to zoom</span><span>Optional shared scene</span></div>
              <div className="immersive-v6-movement">
                <span className="section-kicker">MOVE IN WORLD</span>
                <div className="immersive-v6-pad">
                  <button type="button" onClick={() => move(0, -1)} disabled={!connected} aria-label="Move forward">↑</button>
                  <div><button type="button" onClick={() => move(-1, 0)} disabled={!connected} aria-label="Move left">←</button><button type="button" onClick={() => move(0, 1)} disabled={!connected} aria-label="Move backward">↓</button><button type="button" onClick={() => move(1, 0)} disabled={!connected} aria-label="Move right">→</button></div>
                </div>
              </div>
            </> : null}
          </details>
        </section>
        <aside className="immersive-v6-participants" aria-label="Room participants">
          <div className="immersive-v6-aside-head"><span className="section-kicker">PEOPLE HERE</span><strong>{people.length + (connected ? 1 : 0) + (agentVisible ? 1 : 0)}</strong></div>
          <div className="immersive-v6-participant-list">
            {connected ? <div className="immersive-v6-person"><span className="immersive-v6-person-avatar">Y</span><div><strong>You</strong><small>{micActive ? muted ? 'Microphone muted' : 'Microphone on' : 'Microphone off'}</small></div><span className="immersive-v6-presence-dot" /></div> : null}
            {people.map(person => <div className="immersive-v6-person" key={person.id}>
              <span className="immersive-v6-person-avatar">{person.name.trim().charAt(0).toUpperCase() || 'E'}</span>
              <div><strong>{person.name}</strong><small>{person.muted ? 'Muted' : person.speaking ? 'Speaking' : 'In the room'}</small></div>
              <span className={`immersive-v6-presence-dot ${person.speaking ? 'is-speaking' : ''}`} />
            </div>)}
            {agentVisible ? <div className="immersive-v6-person">
              <span className="immersive-v6-person-avatar">AI</span>
              <div><strong>{agentSpeaker || 'ECHO AI note-taker'}</strong><small>{agentSpeaker ? 'AI voice response' : notesReady ? 'Taking notes with consent' : 'Waiting for attendee consent'}</small></div>
              <span className={`immersive-v6-presence-dot ${agentSpeaker ? 'is-speaking' : ''}`} />
            </div> : null}
            {!connected && !people.length ? <p className="muted">Waiting for room participants…</p> : null}
          </div>
        </aside>
      </div>

      <section className="card voice-controls immersive-v6-voice" aria-label="Room voice controls">
        <div className="immersive-v6-controls-heading">
          <div><span className="section-kicker">MEETING CONTROLS</span><h2>Call controls</h2></div>
          <p role="status" aria-live="polite">{voiceStatus} · {voiceConnected ? 'Audio connected' : 'Waiting for audio peers'}</p>
        </div>
        <div className="voice-actions immersive-v6-call-actions">
          {!micActive
            ? <button className="button" type="button" disabled={!connected} onClick={() => void startMicrophone()}>Turn microphone on</button>
            : <button className="button" type="button" onClick={() => void stopMicrophone()}>Turn microphone off</button>}
          <button className="button ghost" type="button" disabled={!micActive} onClick={() => void toggleMute()}>{muted ? 'Unmute' : 'Mute'}</button>
          {cameraActive
            ? <button className="button ghost" type="button" onClick={() => stopCamera()}>Turn camera off</button>
            : <button className="button" type="button" disabled={!connected || cameraStarting} onClick={() => void startCamera()}>
              {cameraStarting ? 'Starting camera…' : 'Turn camera on'}
            </button>}
        </div>
        <details className="immersive-v6-advanced">
          <summary>Microphone and camera settings <span>Optional</span></summary>
          <label>Microphone
            <select value={microphoneId} onChange={event => {
              setMicrophoneId(event.target.value);
              if (micActive) void startMicrophone(event.target.value);
            }}>
              <option value="">Default microphone</option>
              {microphones.map((device, index) => <option key={device.deviceId || index} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
            </select>
          </label>
          <p className="muted smallprint">Camera and microphone start off. Video and voice go directly to room peers and are not recorded by ECHO.</p>
        </details>
        {cameraError ? <p className="error" role="alert">{cameraError}</p> : null}
        <details className="immersive-v6-advanced">
          <summary>ECHO voice assistant <span>Optional</span></summary>
          <p className="muted smallprint">The host can enable AI voice responses. Chat generation needs available API credits; local eSpeak-NG speaks the reply. ECHO identifies its speech as AI and uses only the selected profile’s public knowledge.</p>
          {roomOwner ? <div className="voice-actions">
            <button className="button ghost" type="button" onClick={() => {
              const enableEcho = !echoMode;
              setEchoMode(enableEcho);
              if (enableEcho) {
                void stopMicrophone('AI mode selected');
              } else {
                stopAi();
              }
            }}>{echoMode ? 'Switch to live voice' : 'Let ECHO Speak'}</button>
            {(aiSpeaking || aiBusy) ? <button className="button ghost" type="button" onClick={stopAi}>Stop AI speech</button> : null}
          </div> : null}
          {echoMode && <>
            <label>ECHO identity
              <select value={echoId} onChange={event => setEchoId(event.target.value)}>
                {echoesList.map(echo => <option key={echo.id} value={echo.id}>{echo.name}</option>)}
              </select>
            </label>
            <form className="voice-prompt" onSubmit={event => void askEcho(event)}>
              <input aria-label="Ask ECHO" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask your ECHO…" maxLength={2000}/>
              <button className="button" type="submit" disabled={!echoId || !question.trim() || aiBusy || aiSpeaking}>{aiBusy ? 'Responding…' : 'Ask and speak'}</button>
            </form>
          </>}
        </details>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <details className="card immersive-v6-notes" aria-labelledby="room-notes-heading" open={notesRequested || notesConsent}>
        <summary><span className="section-kicker">OPTIONAL AI</span><strong id="room-notes-heading">Meeting notes</strong><span>{notesRequested ? 'Consent requested or notes active' : 'Off'}</span></summary>
        <div className="immersive-v6-notes-content">
        <p className="muted">No audio or transcript is stored by ECHO. Every attendee must opt in before speech recognition starts. Your browser’s speech service may process audio; ECHO sends the transcript to its AI provider only when the host saves a summary.</p>
        {roomOwner ? <>
          <div className="voice-actions">
            {!notesRequested
              ? <button className="button" type="button" disabled={!connected || !speechSupported} onClick={startRoomNotes}>Start AI note-taking</button>
              : <button className="button ghost" type="button" onClick={stopRoomNotes}>Stop without saving</button>}
            {notesReady ? <button className="button ghost" type="button" disabled={!speechSupported} onClick={transcriptionActive ? stopMeetingTranscription : startMeetingTranscription}>
              {transcriptionActive ? 'Stop my speech recognition' : 'Start my speech recognition'}
            </button> : null}
            {notesCaptureReady && noteTranscript.length ? <button className="button" type="button" disabled={savingNotes} onClick={() => void saveMeetingSummary()}>{savingNotes ? 'Preparing summary…' : 'End and save summary'}</button> : null}
          </div>
          {!speechSupported ? <p className="error" role="status">This browser does not support speech recognition. Use a supported browser to take voice notes.</p> : null}
          {notesRequested ? <div className="room-notes-status" role="status" aria-live="polite">
            <p>{!notesReady ? 'Waiting for every attendee to opt in. Note-taking will not begin until all have consented.' : notesCaptureReady ? 'All attendees consented and started speech recognition.' : 'Everyone consented. Each attendee must now start speech recognition on their own device.'}</p>
            <ul>{noteParticipants.map((participant, index) => <li key={`${participant.name}-${index}`}>{participant.name}: {participant.consented ? participant.transcribing ? 'transcribing' : 'consented · not transcribing yet' : 'waiting for consent'}</li>)}</ul>
          </div> : null}
          {noteTranscript.length ? <div className="room-note-transcript" aria-label="Unstored live transcript">
            <strong>Live transcript · not saved by ECHO</strong>
            {noteTranscript.map((line, index) => <p key={`${index}-${line.name}`}>{line.name}: {line.text}</p>)}
          </div> : null}
          {savedNotes.length ? <div className="room-saved-notes">
            <h3>Saved summaries · visible only to you</h3>
            {savedNotes.map(note => <article key={note.id}>
              <time dateTime={note.created_at}>{new Date(note.created_at).toLocaleString()}</time>
              <pre>{note.summary}</pre>
            </article>)}
          </div> : null}
        </> : notesRequested ? <>
          <p role="status">The host is requesting consent to transcribe speech for meeting notes. You can continue in the room without enabling your microphone.</p>
          {!speechSupported ? <p className="error">Your browser does not support speech recognition, so you cannot opt in to voice notes here.</p> : null}
          <div className="voice-actions">
            {!notesConsent ? <>
              <button className="button" type="button" disabled={!speechSupported} onClick={() => respondToNotesRequest(true)}>I consent to speech transcription</button>
              <button className="button ghost" type="button" onClick={() => respondToNotesRequest(false)}>Decline</button>
            </> : !notesReady ? <button className="button ghost" type="button" onClick={() => respondToNotesRequest(false)}>Withdraw consent</button> : null}
          </div>
          {notesConsent && notesReady ? <div className="voice-actions">
            <p className="room-notes-status" role="status">{transcriptionActive ? 'Your speech recognition is active.' : 'Everyone consented. Start speech recognition on your device to contribute spoken notes.'}</p>
            <button className="button" type="button" disabled={!speechSupported} onClick={transcriptionActive ? stopMeetingTranscription : startMeetingTranscription}>
              {transcriptionActive ? 'Stop my speech recognition' : 'Start my speech recognition'}
            </button>
            <button className="button ghost" type="button" onClick={() => respondToNotesRequest(false)}>Withdraw consent</button>
          </div> : null}
        </> : <p className="muted">The host has not started note-taking. Voice is not transcribed unless all attendees explicitly opt in.</p>}
        {notesError ? <p className="error" role="alert">{notesError}</p> : null}
        </div>
      </details>

      <section className="immersive-v6-chat" aria-label="Room text conversation">
        <div className="immersive-v6-chat-head"><div><span className="section-kicker">LIVE CONVERSATION</span><h2>Room chat</h2></div><span>{connected ? "Connected" : "Offline"}</span></div>
        <details className="immersive-v6-chat-advanced" open={voiceRecording || voiceFinishing || speakingToChat}>
          <summary>Voice messages and translation <span>Optional</span></summary>
          <div className="immersive-v6-voice-chat-tools">
          <div className="immersive-v6-translation-settings">
            <label htmlFor="room-speech-language">I will speak</label>
            <select id="room-speech-language" value={speechLanguage} onChange={event => setSpeechLanguage(event.target.value)}>
              {roomTranslationLanguages.map(language => <option key={language.code} value={language.code}>{language.name}</option>)}
            </select>
            <label htmlFor="room-translation-language">Translate voice chat into</label>
            <select id="room-translation-language" value={translationLanguage} onChange={event => setTranslationLanguage(event.target.value)}>
              {roomTranslationLanguages.map(language => <option key={language.code} value={language.code}>{language.name}</option>)}
            </select>
          </div>
          <label className="immersive-v6-translation-consent">
            <input type="checkbox" checked={translationConsent} onChange={event => changeTranslationConsent(event.target.checked)} />
            <span>I agree to send my recognized voice-chat text to ECHO's configured AI provider for translation, and to receive other attendees' translations.</span>
          </label>
          <p className="muted smallprint">Speech recognition runs in your browser and its speech service may process audio. Recognized text is shared in this room; voice clips are relayed through ECHO in memory and not saved. Text reaches ECHO's AI provider for translation only when both speaker and recipient opt in. Use “Speak to chat” for speech-to-text, or record a voice message to send playable audio with its transcript.</p>
          <div className="voice-actions">
            <button className="button" type="button" disabled={!connected || !speechSupported || voiceRecording || voiceFinishing || (transcriptionActive && !speakingToChat)} onClick={toggleSpeechToChat}>
              {speakingToChat ? 'Stop and send speech' : 'Speak to chat'}
            </button>
            <button className="button ghost" type="button" disabled={!connected || voiceFinishing || (!voiceRecording && (speakingToChat || transcriptionActive))} onClick={voiceRecording ? stopVoiceRecording : () => void startVoiceRecording()}>
              {voiceFinishing ? 'Sending voice message…' : voiceRecording ? 'Stop and send voice message' : 'Record voice message'}
            </button>
          </div>
          {translationConsent && !speechSupported ? <p className="error">This browser can send voice recordings, but does not support speech recognition for translated text.</p> : null}
          {voiceChatError ? <p className="error" role="alert">{voiceChatError}</p> : null}
          </div>
        </details>
        <div className="room-messages" aria-label="Room messages" role="log" aria-live="polite" aria-relevant="additions">
          {messages.length ? messages.map(message => <article className="room-message" key={message.id}>
            <strong>{message.name}</strong>
            {message.kind === 'text' ? <p>{message.text}</p> : <>
              {message.text ? <p><span className="room-message-label">Voice transcript:</span> {message.text}</p> : <p className="muted">Voice message</p>}
              {message.audioUrl ? <audio controls preload="none" src={message.audioUrl}>Your browser cannot play this voice message.</audio> : null}
              {message.translation ? <div className="room-message-translation">
                <strong>Translation</strong>
                <p>{message.translation}</p>
                <button className="button ghost small" type="button" onClick={() => speakTranslation(message)}>Speak translation</button>
              </div> : null}
              {message.translationError ? <p className="error" role="status">{message.translationError}</p> : null}
            </>}
          </article>) : <p className="muted">Messages will appear here when someone starts a conversation.</p>}
        </div>
        <form className="actions immersive-v6-chat-form" onSubmit={sendMessage}>
          <input value={text} maxLength={500} onChange={event => setText(event.target.value)} aria-label="Room message" placeholder="Write a message…"/>
          <button className="button" type="submit" disabled={!connected || !text.trim()}>Send message ↗</button>
        </form>
      </section>
      <div ref={audioContainer} aria-hidden="true" style={{ display: 'none' }}/>
      <p className="muted smallprint">Peer-to-peer video and voice are intended for small groups. ECHO does not join external meeting apps.</p>
    </main>
  </Layout>;
}
