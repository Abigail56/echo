export const VOICE_OPTIONS = [
  { id: 'af_heart', name: 'US English · Heart' },
  { id: 'af_bella', name: 'US English · Bella' },
  { id: 'am_michael', name: 'US English · Michael' },
  { id: 'bf_emma', name: 'UK English · Emma' },
] as const;

export type VoiceId = typeof VOICE_OPTIONS[number]['id'];
export const DEFAULT_VOICE_ID: VoiceId = 'af_heart';
export const VOICE_PREFERENCE_KEY = 'echo-voice-preference';
export const VOICE_SAMPLE_RATE = 16_000;
export const MAX_VOICE_RECORDING_SECONDS = 30;
export const MAX_VOICE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_SPEECH_TEXT_LENGTH = 2_000;
export const MAX_SPEECH_CHUNKS = 8;

const RECORDING_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm',
];

export type DecodedAudioBuffer = {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  getChannelData(channel: number): Float32Array;
};

export function isVoiceId(value: string): value is VoiceId {
  return VOICE_OPTIONS.some(option => option.id === value);
}

export function readVoicePreference(): VoiceId {
  if (typeof window === 'undefined') return DEFAULT_VOICE_ID;
  const saved = window.localStorage.getItem(VOICE_PREFERENCE_KEY);
  return saved && isVoiceId(saved) ? saved : DEFAULT_VOICE_ID;
}

export function writeVoicePreference(value: VoiceId): void {
  if (typeof window === 'undefined') throw new Error('Voice settings are only available in a browser.');
  window.localStorage.setItem(VOICE_PREFERENCE_KEY, value);
}

export function selectRecordingMimeType(
  isTypeSupported: (mimeType: string) => boolean,
): string | undefined {
  return RECORDING_MIME_TYPES.find(isTypeSupported);
}

export function encodeMonoPcmWav(audio: DecodedAudioBuffer): Blob {
  if (
    !Number.isFinite(audio.sampleRate)
    || audio.sampleRate <= 0
    || !Number.isInteger(audio.numberOfChannels)
    || audio.numberOfChannels < 1
    || audio.length < 1
  ) {
    throw new Error('The recorded audio could not be decoded. Please try recording again.');
  }

  const duration = audio.length / audio.sampleRate;
  if (duration > MAX_VOICE_RECORDING_SECONDS + 0.05) {
    throw new Error(`Keep voice recordings to ${MAX_VOICE_RECORDING_SECONDS} seconds or less.`);
  }

  const frameCount = Math.min(
    Math.floor(audio.length * VOICE_SAMPLE_RATE / audio.sampleRate),
    MAX_VOICE_RECORDING_SECONDS * VOICE_SAMPLE_RATE,
  );
  if (frameCount < 1) throw new Error('No audio was captured. Try again or type your message.');

  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
  const pcm = new Int16Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const sourcePosition = frame * audio.sampleRate / VOICE_SAMPLE_RATE;
    const before = Math.floor(sourcePosition);
    const after = Math.min(before + 1, audio.length - 1);
    const fraction = sourcePosition - before;
    let mixed = 0;

    for (const channel of channels) {
      const sample = channel[before] * (1 - fraction) + channel[after] * fraction;
      mixed += Number.isFinite(sample) ? sample : 0;
    }

    const mono = Math.max(-1, Math.min(1, mixed / channels.length));
    pcm[frame] = mono < 0 ? Math.round(mono * 0x8000) : Math.round(mono * 0x7fff);
  }

  const dataLength = pcm.length * 2;
  const wav = new ArrayBuffer(44 + dataLength);
  const view = new DataView(wav);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };

  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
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
  view.setUint32(40, dataLength, true);
  new Int16Array(wav, 44).set(pcm);

  return new Blob([wav], { type: 'audio/wav' });
}
