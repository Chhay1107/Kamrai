// Speech-to-text adapter. One interface, two providers, chosen by STT_PROVIDER.
//   elevenlabs : ElevenLabs Scribe   (needs ELEVENLABS_API_KEY)
//   whisper    : any OpenAI-compatible /audio/transcriptions endpoint running a Whisper model
//                (OpenAI, Groq, or a self-hosted faster-whisper / vLLM server with a Khmer model)
// Keys come from the environment only. Audio is sent to the provider and not kept here.

export interface TranscribeResult { text: string; durationMs: number }

export interface SttProvider {
  readonly name: string;
  /** hintWords = the shop's item names/aliases, passed where the provider supports biasing. */
  transcribe(audio: Uint8Array, mimeType: string, hintWords: string[]): Promise<TranscribeResult>;
}

export type Env = Record<string, string | undefined>;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class SttError extends Error {
  provider: string;
  status: number | 'network' | 'bad_response';
  constructor(provider: string, status: number | 'network' | 'bad_response') {
    // Never include URLs, headers or bodies: they may carry API keys or customer speech.
    super(`${provider} transcription failed (${status})`);
    this.name = 'SttError';
    this.provider = provider;
    this.status = status;
  }
}

function extFor(mime: string): string {
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  return 'bin';
}

/** Unique, trimmed hint terms within a provider's limits. */
export function cleanHints(words: string[], opts: { maxCount: number; maxChars: number; maxWords: number; banned?: RegExp }): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of words) {
    const w = raw.replace(opts.banned ?? /$^/, ' ').replace(/\s+/g, ' ').trim();
    if (!w || w.length > opts.maxChars || w.split(' ').length > opts.maxWords) continue;
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
    if (out.length >= opts.maxCount) break;
  }
  return out;
}

// ------------------------------------------------------------------ ElevenLabs Scribe

export class ElevenLabsScribe implements SttProvider {
  readonly name = 'elevenlabs';
  private apiKey: string;
  private opts: { model?: string; language?: string; baseUrl?: string; fetchImpl?: FetchLike };
  constructor(apiKey: string, opts: { model?: string; language?: string; baseUrl?: string; fetchImpl?: FetchLike } = {}) {
    this.apiKey = apiKey;
    this.opts = opts;
  }

  async transcribe(audio: Uint8Array, mimeType: string, hintWords: string[]): Promise<TranscribeResult> {
    const form = new FormData();
    form.append('model_id', this.opts.model ?? 'scribe_v1');
    if (this.opts.language) form.append('language_code', this.opts.language);   // omit = auto-detect
    form.append('tag_audio_events', 'false');
    // keyterms: biases recognition towards the shop's own words (limits: 1000 terms, 50 chars, 5 words).
    for (const k of cleanHints(hintWords, { maxCount: 100, maxChars: 50, maxWords: 5, banned: /[<>{}[\]\\]/g })) {
      form.append('keyterms', k);
    }
    form.append('file', new Blob([audio as BlobPart], { type: mimeType }), `voice.${extFor(mimeType)}`);

    let res: Response;
    try {
      res = await (this.opts.fetchImpl ?? fetch)(`${this.opts.baseUrl ?? 'https://api.elevenlabs.io'}/v1/speech-to-text`, {
        method: 'POST', headers: { 'xi-api-key': this.apiKey }, body: form, signal: AbortSignal.timeout(45_000),
      });
    } catch { throw new SttError(this.name, 'network'); }
    if (!res.ok) throw new SttError(this.name, res.status);
    const body = await res.json().catch(() => null) as { text?: string; words?: { end?: number }[] } | null;
    if (!body || typeof body.text !== 'string') throw new SttError(this.name, 'bad_response');
    const lastEnd = body.words?.reduce((m, w) => Math.max(m, w.end ?? 0), 0) ?? 0;
    return { text: body.text.trim(), durationMs: Math.round(lastEnd * 1000) };
  }
}

// ------------------------------------------------------------------ Whisper (OpenAI-compatible)

export class WhisperCompatible implements SttProvider {
  readonly name = 'whisper';
  private cfg: { baseUrl: string; model: string; apiKey?: string; language?: string; fetchImpl?: FetchLike };
  constructor(cfg: { baseUrl: string; model: string; apiKey?: string; language?: string; fetchImpl?: FetchLike }) {
    this.cfg = cfg;
  }

  async transcribe(audio: Uint8Array, mimeType: string, hintWords: string[]): Promise<TranscribeResult> {
    const form = new FormData();
    form.append('model', this.cfg.model);
    form.append('response_format', 'verbose_json');                 // gives `duration`
    if (this.cfg.language) form.append('language', this.cfg.language);
    // Whisper has no keyword list; the `prompt` field primes spelling/vocabulary instead.
    const hints = cleanHints(hintWords, { maxCount: 60, maxChars: 40, maxWords: 5 });
    if (hints.length) form.append('prompt', hints.join(', '));
    form.append('file', new Blob([audio as BlobPart], { type: mimeType }), `voice.${extFor(mimeType)}`);

    let res: Response;
    try {
      res = await (this.cfg.fetchImpl ?? fetch)(`${this.cfg.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
        method: 'POST',
        headers: this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : undefined,
        body: form, signal: AbortSignal.timeout(60_000),
      });
    } catch { throw new SttError(this.name, 'network'); }
    if (!res.ok) throw new SttError(this.name, res.status);
    const body = await res.json().catch(() => null) as { text?: string; duration?: number } | null;
    if (!body || typeof body.text !== 'string') throw new SttError(this.name, 'bad_response');
    return { text: body.text.trim(), durationMs: Math.round((body.duration ?? 0) * 1000) };
  }
}

// ------------------------------------------------------------------ selection

export const STT_PROVIDER_NAMES = ['elevenlabs', 'whisper'] as const;

export function createSttProvider(env: Env, name: string | undefined = env.STT_PROVIDER, fetchImpl?: FetchLike): SttProvider {
  const language = env.STT_LANGUAGE || undefined;   // e.g. "km"; empty = auto-detect
  switch (name) {
    case 'elevenlabs':
      if (!env.ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY is not set');
      return new ElevenLabsScribe(env.ELEVENLABS_API_KEY, { model: env.ELEVENLABS_STT_MODEL, language, fetchImpl });
    case 'whisper':
      if (!env.WHISPER_BASE_URL || !env.WHISPER_MODEL) throw new Error('WHISPER_BASE_URL and WHISPER_MODEL must be set');
      return new WhisperCompatible({ baseUrl: env.WHISPER_BASE_URL, model: env.WHISPER_MODEL, apiKey: env.WHISPER_API_KEY, language, fetchImpl });
    default:
      throw new Error(`STT_PROVIDER must be one of: ${STT_PROVIDER_NAMES.join(', ')} (got "${name ?? ''}")`);
  }
}
