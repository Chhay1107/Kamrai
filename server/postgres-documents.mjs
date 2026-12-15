import { DOCUMENT_ACCENTS } from '../src/utils/documents.ts';
const fail = (message, status) => Object.assign(new Error(message), { status });
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** User JWT is verified by PostgREST; SQL assert_owner checks the requested shop.
 * Never use a service key here: it would remove the user's RLS/auth context. */
export function createPostgresDocuments({ url, anonKey, fetchImpl = fetch }) {
  if (Boolean(url) !== Boolean(anonKey)) throw new Error('Set both SUPABASE_URL and SUPABASE_ANON_KEY for documents.');
  if (!url || !anonKey) return null;
  const endpoint = new URL('/rest/v1/rpc/owner_document', url);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(endpoint.hostname))) {
    throw new Error('Supabase document URL must use HTTPS.');
  }
  return async (credential, kind, input) => {
    if (!credential) throw fail('not_authenticated', 401);
    if (!['invoice','daily','weekly'].includes(kind)) throw fail('document_not_found', 404);
    if (!input || !uuid(input.shopId) || (kind === 'invoice' && !uuid(input.saleId))
      || Object.keys(input).some(key => !['shopId','saleId','date','nativeDownload'].includes(key))
      || (input.nativeDownload !== undefined && typeof input.nativeDownload !== 'boolean')
      || (input.date !== undefined && (typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)))) throw fail('bad_input', 400);
    let response;
    try {
      response = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { apikey: anonKey, authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_shop_id: input.shopId, p_kind: kind,
          ...(kind === 'invoice' ? { p_sale_id: input.saleId } : {}), ...(input.date ? { p_date: input.date } : {}) }) });
    } catch { throw fail('document_service_unavailable', 503); }
    if (!response.ok) {
      // Upstream text may contain credentials or SQL details. Return fixed codes only.
      if (response.status === 401) throw fail('not_authenticated', 401);
      if (response.status === 403) throw fail('not_the_owner', 403);
      if (response.status === 400) throw fail('bad_document_request', 400);
      throw fail('document_service_unavailable', 503);
    }
    let data;
    try { data = await response.json(); } catch { throw fail('document_service_unavailable', 503); }
    if (!data || data.kind !== kind || data.shop?.shop_id !== input.shopId
      || (kind === 'invoice' && (data.sale?.id !== input.saleId || data.sale?.shop_id !== input.shopId))) throw fail('document_service_unavailable', 503);
    return postgresDocumentModel(data);
  };
}

function money(value, currency) {
  if (!Number.isSafeInteger(value) || !['USD','KHR'].includes(currency)) throw new Error('Invalid authoritative document money');
  return currency === 'USD' ? `$${(value / 100).toFixed(2)}` : `${value.toLocaleString('en-US')} ៛`;
}
/** Presentation only: all financial values below come from the owner_document SQL result. */
export function postgresDocumentModel(data) {
  const shop = data.shop, template = shop.invoice_template;
  const lang = template.language, km = lang === 'km';
  const label = (en, kh) => km ? kh : en;
  const incomplete = label('Profit incomplete', 'ចំណេញមិនទាន់ពេញលេញ');
  const base = { kind: data.kind, language: lang, businessName: template.businessName.trim() || shop.name,
    phone: template.phone, accent: DOCUMENT_ACCENTS[template.accent], footer: template.footer || label('Thank you for your business.', 'សូមអរគុណសម្រាប់ការគាំទ្រ។'),
    showSignature: template.showSignature, signatureLabels: [label('Merchant signature','ហត្ថលេខាអ្នកលក់'), label('Customer signature','ហត្ថលេខាអ្នកទិញ')], notes: [] };
  if (data.kind === 'invoice') {
    const sale = data.sale, fmt = n => money(n, sale.currency);
    return { ...base, title: label('Invoice','វិក្កយបត្រ'), reference: sale.id, date: sale.business_date,
      status: sale.status === 'voided' ? label('VOIDED','បានបោះបង់') : sale.status === 'refunded' ? label('REFUNDED','បានសងប្រាក់') : label('PAID','បានបង់ប្រាក់'),
      columns: [{ label: label('Item','មុខទំនិញ'), weight: 4 }, { label: label('Qty','ចំនួន'), weight: 1, align: 'right' },
        { label: label('Unit price','តម្លៃរាយ'), weight: 2, align: 'right' }, { label: label('Discount','បញ្ចុះតម្លៃ'), weight: 2, align: 'right' }, { label: label('Amount','សរុប'), weight: 2, align: 'right' }],
      rows: sale.lines.map(line => [line.name, String(line.qty), fmt(line.unit_price_minor), fmt(line.discount_minor), fmt(line.line_net_minor)]),
      totals: [{ label: label('Discount','បញ្ចុះតម្លៃ'), value: fmt(sale.discount_minor) },
        { label: label('Total paid','សរុបបង់ប្រាក់'), value: fmt(sale.total_minor), emphasis: true },
        { label: label('Payment','វិធីបង់ប្រាក់'), value: sale.payment_method === 'khqr' ? 'KHQR' : label('Cash','សាច់ប្រាក់') },
        ...(sale.payment_method !== 'cash' || sale.paid_minor == null ? [] : [{ label: label('Cash received','ប្រាក់ទទួលបាន'), value: money(sale.paid_minor, sale.currency_paid) }]),
        ...(sale.payment_method !== 'cash' || sale.change_currency == null || sale.change_minor == null ? [] : [{ label: label('Change','ប្រាក់អាប់'), value: money(sale.change_minor, sale.change_currency) }])],
    };
  }
  const totals = [];
  for (const row of data.summary) {
    const fmt = n => money(n, row.currency), suffix = ` · ${row.currency}`;
    totals.push(
      { label: label('Net sales','ការលក់សុទ្ធ') + suffix, value: fmt(row.net_sales_minor) },
      { label: label('Refunds','ប្រាក់សង') + suffix, value: fmt(row.refunds_minor) },
      { label: label('Known goods costs','ថ្លៃដើមទំនិញដែលដឹង') + suffix, value: fmt(row.known_cost_minor) },
      { label: label('Business expenses','ចំណាយហាង') + suffix, value: fmt(row.operating_expenses_minor) },
      { label: label('Gross profit','ចំណេញដុល') + suffix, value: row.profit_complete ? fmt(row.gross_profit_minor) : incomplete },
      { label: label('Estimated operating profit','ចំណេញប៉ាន់ស្មាន') + suffix, value: row.profit_complete ? fmt(row.estimated_profit_minor) : incomplete, emphasis: true });
    if (!row.profit_complete) {
      totals.push({ label: label('Contribution from known costs','ចំណេញពីថ្លៃដើមដែលដឹង') + suffix, value: fmt(row.known_contribution_minor) });
      base.notes.push(`${incomplete} · ${row.currency}: ${row.unknown_cost_lines} ${label('sale lines without cost','មុខទំនិញលក់ដែលខ្វះថ្លៃដើម')}`);
    }
  }
  base.notes.push(label('Estimate from recorded sales and expenses; not cash in hand.', 'ការប៉ាន់ស្មានពីការលក់ និងចំណាយដែលបានកត់ត្រា មិនមែនសាច់ប្រាក់ក្នុងដៃទេ។'));
  base.notes.push(`${label('Generated','បានបង្កើត')}: ${data.generated_at}`);
  const weekly = data.kind === 'weekly', from = typeof data.from === 'string' ? data.from : data.date;
  // Caption: each currency the shop actually sold in (all rows if none), straight from the SQL rows.
  const active = data.summary.filter(row => row.sales_count > 0 || row.net_sales_minor !== 0);
  const figures = (active.length ? active : data.summary).flatMap(row => {
    const fmt = n => money(n, row.currency), suffix = ` · ${row.currency}`;
    return [`${label('Net sales','ការលក់សុទ្ធ')}${suffix}: ${fmt(row.net_sales_minor)}`,
      `${label('Estimated operating profit','ចំណេញប៉ាន់ស្មាន')}${suffix}: ${row.profit_complete ? fmt(row.estimated_profit_minor) : incomplete}`];
  });
  const title = weekly ? label('Weekly sales report','របាយការណ៍ប្រចាំសប្ដាហ៍') : label('Daily sales report','របាយការណ៍ប្រចាំថ្ងៃ');
  const date = weekly ? `${from} – ${data.date}` : data.date;
  // Not rendered: who the gateway may send this to (the signed-in owner) and the Telegram caption.
  const delivery = { recipient: Number.isSafeInteger(data.recipient_telegram_id) ? data.recipient_telegram_id : null,
    caption: [title, base.businessName, date, ...figures].join('\n') };
  return { ...base, delivery, title, reference: weekly ? `WEEK-${from}-${data.date}` : `DAY-${data.date}`, date,
    columns: [{ label: label('Order','វិក្កយបត្រ'), weight: 5 }, { label: label('Status','ស្ថានភាព'), weight: 2 }, { label: label('Currency','រូបិយប័ណ្ណ'), weight: 1 }, { label: label('Recorded total','សរុបបានកត់ត្រា'), weight: 3, align: 'right' }],
    rows: data.sales.map(sale => [sale.id, sale.status, sale.currency, money(sale.total_minor, sale.currency)]), totals };
}
