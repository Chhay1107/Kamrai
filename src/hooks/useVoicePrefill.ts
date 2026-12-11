import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { getMiniApp } from '../services/miniapp';
import { fetchVoiceDraft, isUuid, mapDraftToProducts, supabaseConfig, toCartDraft, VoiceDraftError } from '../services/voice';
import { t } from '../i18n/translations';

/**
 * The bot's "Edit" button opens the Mini App at /?voice=<entryId>. Once the shop is ready, load that draft,
 * fill the cart with the matching products and open the review screen. Runs once per entry id.
 */
export function useVoicePrefill() {
  const { shop, products, cart, prefillCartFromVoice, navigate, showToast } = useApp();
  const handled = useRef<string | null>(null);
  const ready = shop.onboardingComplete;

  useEffect(() => {
    if (!ready) return;
    const id = new URLSearchParams(window.location.search).get('voice');
    if (!isUuid(id) || handled.current === id) return;
    const app = getMiniApp();
    const cfg = supabaseConfig();
    if (!app || !cfg) return;                       // Telegram-only feature; needs the Supabase env vars
    handled.current = id;
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);   // consume: a refresh must not re-apply it
    const tr = t(shop.language);

    if (cart.length > 0) { showToast(tr.voiceBusy, 'info'); return; }
    void (async () => {
      try {
        const draft = await fetchVoiceDraft(cfg, app.initData, id);
        const mapped = mapDraftToProducts(draft, products);
        if (mapped.matched.length === 0) {
          showToast(tr.voiceSkipped.replace('{names}', mapped.unmapped.map((u) => u.name).join(', ')), 'error');
          return;
        }
        prefillCartFromVoice(toCartDraft(draft, mapped), mapped.matched);
        navigate('review-sale');
        showToast(tr.voiceLoaded, 'success');
        if (mapped.unmapped.length) {
          showToast(tr.voiceSkipped.replace('{names}', mapped.unmapped.map((u) => `${u.qty} × ${u.name}`).join(', ')), 'info');
        }
      } catch (e) {
        const gone = e instanceof VoiceDraftError && (e.code === 'not_found' || e.code === 'not_draft');
        showToast(gone ? tr.voiceGone : tr.voiceError, 'error');
      }
    })();
  }, [ready, shop.language, products, cart.length, prefillCartFromVoice, navigate, showToast]);
}
