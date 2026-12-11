import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ElevenLabsScribe, WhisperCompatible, createSttProvider, cleanHints, SttError } from './stt.ts';

const audio = new Uint8Array([1, 2, 3]);

function capture(response: Response | Error) {
  const seen: { url: string; headers: any; form: FormData }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    seen.push({ url, headers: init?.headers, form: init?.body as FormData });
    if (response instanceof Error) throw response;
    return response;
  };
  return { seen, fetchImpl };
}

test('ElevenLabs: request shape, hint words as keyterms, duration from last word', async () => {
  const c = capture(Response.json({ text: ' two tea ', words: [{ end: 0.5 }, { end: 2.34 }] }));
  const p = new ElevenLabsScribe('KEY', { language: 'km', fetchImpl: c.fetchImpl });
  const r = await p.transcribe(audio, 'audio/ogg', ['Iced Coffee', 'iced coffee', 'កាហ្វេ', 'bad<>name', 'x'.repeat(60)]);
  assert.deepEqual(r, { text: 'two tea', durationMs: 2340 });
  const s = c.seen[0];
  assert.equal(s.url, 'https://api.elevenlabs.io/v1/speech-to-text');
  assert.equal(s.headers['xi-api-key'], 'KEY');
  assert.equal(s.form.get('model_id'), 'scribe_v1');
  assert.equal(s.form.get('language_code'), 'km');
  assert.deepEqual(s.form.getAll('keyterms'), ['Iced Coffee', 'កាហ្វេ', 'bad name']);   // deduped, sanitized, over-long dropped
  assert.equal((s.form.get('file') as File).name, 'voice.ogg');
});

test('Whisper-compatible: prompt carries hint words, duration from verbose_json', async () => {
  const c = capture(Response.json({ text: 'hello', duration: 3.2 }));
  const p = new WhisperCompatible({ baseUrl: 'http://stt.local/v1/', model: 'whisper-km', apiKey: 'K', language: 'km', fetchImpl: c.fetchImpl });
  const r = await p.transcribe(audio, 'audio/ogg', ['Tea', 'Noodles']);
  assert.deepEqual(r, { text: 'hello', durationMs: 3200 });
  const s = c.seen[0];
  assert.equal(s.url, 'http://stt.local/v1/audio/transcriptions');
  assert.equal(s.headers.Authorization, 'Bearer K');
  assert.equal(s.form.get('prompt'), 'Tea, Noodles');
  assert.equal(s.form.get('language'), 'km');
  assert.equal(s.form.get('model'), 'whisper-km');
});

test('errors never leak keys or URLs', async () => {
  const bad = new ElevenLabsScribe('SECRET-KEY', { fetchImpl: capture(new Response('nope', { status: 401 })).fetchImpl });
  await assert.rejects(bad.transcribe(audio, 'audio/ogg', []), (e: Error) => e instanceof SttError && !e.message.includes('SECRET') && e.message.includes('401'));
  const net = new WhisperCompatible({ baseUrl: 'http://secret-host/v1', model: 'm', fetchImpl: capture(new TypeError('connect ECONNREFUSED secret-host')).fetchImpl });
  await assert.rejects(net.transcribe(audio, 'audio/ogg', []), (e: Error) => !e.message.includes('secret-host') && e.message.includes('network'));
  const weird = new WhisperCompatible({ baseUrl: 'http://x', model: 'm', fetchImpl: capture(Response.json({ nope: 1 })).fetchImpl });
  await assert.rejects(weird.transcribe(audio, 'audio/ogg', []), /bad_response/);
});

test('createSttProvider selects by STT_PROVIDER and validates config', () => {
  assert.equal(createSttProvider({ STT_PROVIDER: 'elevenlabs', ELEVENLABS_API_KEY: 'k' }).name, 'elevenlabs');
  assert.equal(createSttProvider({ STT_PROVIDER: 'whisper', WHISPER_BASE_URL: 'http://x', WHISPER_MODEL: 'm' }).name, 'whisper');
  assert.throws(() => createSttProvider({ STT_PROVIDER: 'elevenlabs' }), /ELEVENLABS_API_KEY/);
  assert.throws(() => createSttProvider({ STT_PROVIDER: 'whisper' }), /WHISPER_BASE_URL/);
  assert.throws(() => createSttProvider({}), /STT_PROVIDER must be one of/);
});

test('cleanHints respects count limit', () => {
  assert.equal(cleanHints(Array.from({ length: 500 }, (_, i) => `item ${i}`), { maxCount: 100, maxChars: 50, maxWords: 5 }).length, 100);
});
