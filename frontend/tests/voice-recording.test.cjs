const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const modulePath = path.resolve(__dirname, '../lib/voice.ts');
const source = fs.readFileSync(modulePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const loadedModule = { exports: {} };
new Function('exports', 'require', 'module', '__filename', '__dirname', compiled)(
  loadedModule.exports,
  require,
  loadedModule,
  modulePath,
  path.dirname(modulePath),
);
const voice = loadedModule.exports;

test('selects the first browser-supported recording format', () => {
  assert.equal(
    voice.selectRecordingMimeType(type => type === 'audio/mp4'),
    'audio/mp4',
  );
  assert.equal(voice.selectRecordingMimeType(() => false), undefined);
});

test('converts decoded audio to a mono 16 kHz PCM WAV', async () => {
  const channel = Float32Array.from([-1, -0.5, 0.5, 1]);
  const wav = voice.encodeMonoPcmWav({
    numberOfChannels: 1,
    length: channel.length,
    sampleRate: 32_000,
    getChannelData: () => channel,
  });
  const bytes = await wav.arrayBuffer();
  const header = new DataView(bytes);

  assert.equal(wav.type, 'audio/wav');
  assert.equal(wav.size, 48);
  assert.equal(header.getUint32(24, true), 16_000);
  assert.equal(header.getUint16(22, true), 1);
  assert.equal(header.getUint16(34, true), 16);
  assert.equal(header.getInt16(44, true), -32_768);
  assert.equal(header.getInt16(46, true), 16_384);
});

test('rejects decoded recordings longer than the local transcription limit', () => {
  assert.throws(
    () => voice.encodeMonoPcmWav({
      numberOfChannels: 1,
      length: 16_000 * 31,
      sampleRate: 16_000,
      getChannelData: () => new Float32Array(),
    }),
    /30 seconds or less/,
  );
});
