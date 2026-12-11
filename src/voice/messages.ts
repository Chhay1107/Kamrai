// Fixed reply templates (km / en). No generated text.
// !! Khmer strings were written by a developer, not a native-speaker reviewer: have one check them. !!
import { formatMoney } from '../../supabase/functions/_shared/report.ts';
import type { Draft } from './draft.ts';

export type Lang = 'km' | 'en';

const T = {
  en: {
    notRegistered: 'Open Kamrai first to create your account and shop, then send the voice message again.',
    noShop: 'You are not in a shop yet. Create or join a shop in Kamrai first.',
    voiceOff: 'Voice entry is not turned on for your shop. Please use the Sell screen in the app.',
    tooLong: (s: number) => `Please keep the voice message under ${s} seconds.`,
    sttFailed: 'Sorry, I could not process that audio. Please try again, or use the Sell screen.',
    heardNothing: 'I could not hear anything. Please try again, or use the Sell screen.',
    nothingMatched: (heard: string) => `I did not recognise any item from your shop in: “${heard}”. Please use the Sell screen.`,
    header: '🎤 Draft sale — NOT saved yet',
    heard: 'I heard',
    total: 'Total',
    payment: 'Payment',
    pay: { cash: 'Cash', khqr: 'KHQR', other: 'Other' } as Record<string, string>,
    assumedCash: 'Cash (assumed — not mentioned)',
    notUnderstood: 'Not understood (not included)',
    footer: 'Check it, then tap Confirm to save.',
    confirm: '✅ Confirm', edit: '✏️ Edit', cancel: '✖ Cancel',
    saved: (total: string) => `✅ Saved. Total ${total}.`,
    alreadySaved: 'Already saved ✅',
    cancelled: 'Cancelled. Nothing was saved.',
    stale: 'This draft is no longer available.',
    notYours: 'This draft belongs to someone else.',
    saveFailed: 'Could not save the sale. Nothing was charged. Please try again or use the Sell screen.',
    cannotCancelSaved: 'Already saved. To undo, void the sale in the app.',
  },
  km: {
    notRegistered: 'សូមបើក កម្រៃ ជាមុនសិន ដើម្បីបង្កើតគណនី និងហាង រួចផ្ញើសារសំឡេងម្តងទៀត។',
    noShop: 'អ្នកមិនទាន់នៅក្នុងហាងណាមួយទេ។ សូមបង្កើត ឬចូលរួមហាងក្នុង កម្រៃ ជាមុន។',
    voiceOff: 'ហាងរបស់អ្នកមិនទាន់បើកមុខងារសំឡេងទេ។ សូមប្រើទំព័រលក់ក្នុងកម្មវិធី។',
    tooLong: (s: number) => `សូមផ្ញើសារសំឡេងមិនលើស ${s} វិនាទី។`,
    sttFailed: 'សូមទោស មិនអាចដំណើរការសំឡេងនេះបានទេ។ សូមព្យាយាមម្តងទៀត ឬប្រើទំព័រលក់។',
    heardNothing: 'មិនឮអ្វីទេ។ សូមព្យាយាមម្តងទៀត ឬប្រើទំព័រលក់។',
    nothingMatched: (heard: string) => `មិនស្គាល់ទំនិញណាមួយរបស់ហាងអ្នកក្នុង៖ “${heard}”។ សូមប្រើទំព័រលក់។`,
    header: '🎤 ការលក់ព្រាង — មិនទាន់រក្សាទុកទេ',
    heard: 'ខ្ញុំឮថា',
    total: 'សរុប',
    payment: 'ការទូទាត់',
    pay: { cash: 'សាច់ប្រាក់', khqr: 'KHQR', other: 'ផ្សេងៗ' } as Record<string, string>,
    assumedCash: 'សាច់ប្រាក់ (ទុកជាមុន — មិនបាននិយាយ)',
    notUnderstood: 'មិនយល់ (មិនបានដាក់បញ្ចូល)',
    footer: 'សូមពិនិត្យ រួចចុច បញ្ជាក់ ដើម្បីរក្សាទុក។',
    confirm: '✅ បញ្ជាក់', edit: '✏️ កែ', cancel: '✖ បោះបង់',
    saved: (total: string) => `✅ បានរក្សាទុក។ សរុប ${total}។`,
    alreadySaved: 'បានរក្សាទុករួចហើយ ✅',
    cancelled: 'បានបោះបង់។ មិនបានរក្សាទុកអ្វីទេ។',
    stale: 'ការលក់ព្រាងនេះលែងមានទៀតហើយ។',
    notYours: 'ការលក់ព្រាងនេះជារបស់អ្នកផ្សេង។',
    saveFailed: 'មិនអាចរក្សាទុកការលក់បានទេ។ សូមព្យាយាមម្តងទៀត ឬប្រើទំព័រលក់។',
    cannotCancelSaved: 'បានរក្សាទុករួចហើយ។ ដើម្បីលុបចោល សូមបោះបង់ការលក់ក្នុងកម្មវិធី។',
  },
} as const;

export const messages = (lang: Lang) => T[lang] ?? T.en;
export const langFromTelegram = (code?: string): Lang => (code?.toLowerCase().startsWith('km') ? 'km' : 'en');

export function draftCard(d: Draft, transcript: string, lang: Lang): string {
  const t = messages(lang);
  const out = [t.header, '', `${t.heard}: “${transcript}”`, ''];
  for (const l of d.lines) {
    out.push(`${l.qty} × ${l.name} — ${formatMoney(d.currency, l.lineTotalMinor)}${l.confidence < 0.9 ? ' ⚠️' : ''}`);
  }
  out.push('', `${t.total}: ${formatMoney(d.currency, d.totalMinor)}`);
  out.push(`${t.payment}: ${d.payment ? t.pay[d.payment] : t.assumedCash}`);
  if (d.unmatched.length) out.push('', `⚠️ ${t.notUnderstood}: ${d.unmatched.join(' · ')}`);
  out.push('', t.footer);
  return out.join('\n');
}
