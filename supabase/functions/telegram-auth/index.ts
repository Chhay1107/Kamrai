// Deno entrypoint (Supabase Edge Function). Logic lives in handler.ts so it can be unit-tested.
import { handleTelegramAuth } from './handler.ts';

Deno.serve((req) => handleTelegramAuth(req, Deno.env.toObject()));
