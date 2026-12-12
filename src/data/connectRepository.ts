import { createClient as supabaseClient } from '@supabase/supabase-js';
import type { Database } from '../lib/database.types';
import { configureDb, getShopBootstrap, getShopCustomization, type ShopBootstrap } from '../lib/db';
import { supabaseConfig, type Progress, type Client, type SupabaseConfig } from '../onboarding/api';
import { createPostgresRepository, type Repository } from '../data/repository';
import type { InvoiceTemplate, ShopState } from '../types/kamrai';
export type RepositoryBootstrap = { repository: Repository; state: ShopState; bootstrap?: ShopBootstrap };
/** Adapter used after verified bootstrap; no legacy business store. */
export async function connectRepository(profile: { shop: NonNullable<Progress['shop']>; exchangeRate: number; ownerId: string; accessToken: () => Promise<string | null>; businessDate?: string; digestEnabled?: boolean }): Promise<RepositoryBootstrap> {
  const cfg = supabaseConfig();
  if (!cfg || !profile.ownerId || !profile.shop.id || profile.shop.role !== 'owner' || !profile.shop.completed || !Number.isFinite(profile.exchangeRate) || profile.exchangeRate <= 0) throw new Error('bad_input');
  const client = supabaseClient<Database>(cfg.url, cfg.anonKey, { accessToken: profile.accessToken, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  configureDb(client, { queueName: `kamrai-${profile.ownerId}-${profile.shop.id}` });
  const p = profile.shop;
  const state: ShopState = {
    shop: { name: p.name, currency: p.currency, language: p.language, businessType: p.type === 'drinks_food' ? 'food' : p.type === 'accessories_goods' ? 'clothing' : 'grocery', exchangeRate: profile.exchangeRate, onboardingComplete: true },
    products: [], sales: [], expenses: [], telegram: { connected: false, accountName: '', dailyReportEnabled: profile.digestEnabled ?? false, deliveryTime: `${String(p.report_hour).padStart(2, '0')}:00`, reportLanguage: p.language },
  };
  const repository = createPostgresRepository(p.id, state.shop, undefined, profile.businessDate);
  const [loaded, custom] = await Promise.all([repository.load(), getShopCustomization(p.id).catch(() => null)]);
  Object.assign(state, loaded);
  // Saved receipt appearance; on failure the editors re-read it from the server before saving.
  if (custom?.invoice_template) state.shop.invoiceTemplate = custom.invoice_template as unknown as InvoiceTemplate;
  return { repository, state };
}

/** Normal Telegram launch: identity and money settings come only from verified APIs. */
export async function openOwnerRepository(cfg: SupabaseConfig, identity: Client): Promise<RepositoryBootstrap & { bootstrap: ShopBootstrap }> {
  const accessToken = () => identity.accessToken();
  configureDb(supabaseClient<Database>(cfg.url, cfg.anonKey, { accessToken, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }), { queueName: 'kamrai-bootstrap' });
  const b = await getShopBootstrap();
  if (!b || !b.onboarding_completed || b.role !== 'owner') throw new Error('not_the_owner');
  const connected = await connectRepository({ ownerId: b.user_id, exchangeRate: b.default_exchange_rate, accessToken,
    businessDate: b.business_date, digestEnabled: b.digest_enabled,
    shop: { id: b.shop_id, name: b.name, type: b.shop_type as NonNullable<Progress['shop']>['type'],
      currency: b.base_currency, language: b.language, role: b.role, report_hour: b.report_hour, completed: b.onboarding_completed, trial_ends_at: b.plan_expires_at } });
  return { ...connected, bootstrap: b };
}
