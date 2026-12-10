// Deno entrypoint (Supabase Edge Function). Logic lives in handler.ts so it can be unit-tested.
import { handleNightlyReport } from './handler.ts';

Deno.serve((req) => handleNightlyReport(req, Deno.env.toObject()));
