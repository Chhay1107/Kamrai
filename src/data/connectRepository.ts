import { createClient as supabaseClient } from '@supabase/supabase-js';
import type { Database } from '../lib/database.types';
import { configureDb } from '../lib/db';
import { supabaseConfig, type Progress } from '../onboarding/api';
import { createPostgresRepository, type Repository } from '../data/repository';
import type { ShopState } from '../types/kamrai';
export type RepositoryBootstrap = { repository: Repository; state: ShopState };
/** Called only by the future agreed bootstrap integration; no direct RPCs or browser business store. */
export async function connectRepository(profile: { shop: NonNullable<Progress['shop']>; exchangeRate: number; ownerId: string; accessToken: () => Promise<string | null> }): Promise<RepositoryBootstrap> {
  const cfg = supabaseConfig();
  if (!cfg || !profile.ownerId || !profile.shop.id || profile.shop.role !== 'owner' || !profile.shop.completed || !Number.isFinite(profile.exchangeRate) || profile.exchangeRate <= 0) throw new Error('bad_input');
  const client = supabaseClient<Database>(cfg.url, cfg.anonKey, { accessToken: profile.accessToken, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  configureDb(client, { queueName: `kamrai-${profile.ownerId}-${profile.shop.id}` });
  const p = profile.shop;
  const state: ShopState = {
    shop: { name: p.name, currency: p.currency, language: p.language, businessType: p.type === 'drinks_food' ? 'food' : p.type === 'accessories_goods' ? 'clothing' : 'grocery', exchangeRate: profile.exchangeRate, onboardingComplete: true },
    products: [], sales: [], expenses: [], telegram: { connected: false, accountName: '', dailyReportEnabled: false, deliveryTime: `${String(p.report_hour).padStart(2, '0')}:00`, reportLanguage: p.language },
  };
  const repository = createPostgresRepository(p.id, state.shop);
  Object.assign(state, await repository.load());
  return { repository, state };
}
