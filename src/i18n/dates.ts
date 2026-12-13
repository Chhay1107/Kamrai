import type { Language } from '../types/kamrai';

const KM_DAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const khmerDigits = (n: number) => String(n).replace(/\d/g, d => '០១២៣៤៥៦៧៨៩'[Number(d)]);

/** Business date (YYYY-MM-DD) as a readable day: "ថ្ងៃសៅរ៍ ១២ ធ្នូ" / "Sat 12 Dec". Unknown input is returned as-is. */
export function formatBusinessDay(iso: string | null | undefined, lang: Language): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = date.getUTCDay(), month = date.getUTCMonth(), dd = date.getUTCDate();
  return lang === 'km' ? `ថ្ងៃ${KM_DAYS[day]} ${khmerDigits(dd)} ${KM_MONTHS[month]}` : `${EN_DAYS[day]} ${dd} ${EN_MONTHS[month]}`;
}
