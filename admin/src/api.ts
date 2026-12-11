import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/lib/database.types';

export type Shop = Database['public']['Functions']['admin_shops']['Returns'][number];
export type VoiceEntry = Database['public']['Functions']['admin_voice_entries']['Returns'][number];
export type AuditRow = Database['public']['Functions']['admin_audit_log']['Returns'][number];

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = Boolean(url && anon);

// Anon key only: every admin action is a database function that checks the signed-in user is in admin_users.
export const sb: SupabaseClient<Database> = createClient<Database>(url ?? 'http://localhost', anon ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});

function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const isAdmin = async () => check(await sb.rpc('is_admin')) === true;
export const listShops = async () => check(await sb.rpc('admin_shops'));
export const setVoice = async (shopId: string, enabled: boolean) =>
  check(await sb.rpc('admin_set_voice_enabled', { p_shop_id: shopId, p_enabled: enabled }));
export const listVoice = async (shopId?: string) =>
  check(await sb.rpc('admin_voice_entries', { p_shop_id: shopId, p_limit: 100 }));
export const auditLog = async () => check(await sb.rpc('admin_audit_log', { p_limit: 100 }));

export const fmtUsd = (minor: number) => `$${(minor / 100).toFixed(2)}`;
export const fmtKhr = (minor: number) => `${minor.toLocaleString('en-US')} ៛`;
export const fmtPct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
