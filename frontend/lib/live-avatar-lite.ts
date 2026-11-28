export function pcm24kBytes(input: Float32Array, inputRate: number): { bytes: Uint8Array; rms: number } {
  const ratio = inputRate / 24000;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const bytes = new Uint8Array(length * 2);
  const view = new DataView(bytes.buffer);
  let energy = 0;
  for (let index = 0; index < length; index += 1) {
    const position = index * ratio;
    const leftIndex = Math.min(input.length - 1, Math.floor(position));
    const rightIndex = Math.min(input.length - 1, leftIndex + 1);
    const fraction = position - leftIndex;
    const sample = input[leftIndex] * (1 - fraction) + input[rightIndex] * fraction;
    energy += sample * sample;
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return { bytes, rms: Math.sqrt(energy / length) };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x4000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x4000)));
  }
  return btoa(binary);
}

export function speakEventId(message: { event_id?: string; source_event_id?: string }): string {
  return message.source_event_id || message.event_id || '';
}
