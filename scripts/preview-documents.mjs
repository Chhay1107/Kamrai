import { writeFileSync, mkdirSync } from 'node:fs';
import { invoiceDocument, reportDocument } from '../src/utils/documents.ts';
import { renderPdf } from '../server/pdf.mjs';

mkdirSync('output/pdf', { recursive: true });
mkdirSync('tmp/pdfs', { recursive: true });
const shop = { name: 'ម៉ាត សុខា', currency: 'USD', exchangeRate: 4000, invoiceTemplate: {
  businessName: 'ម៉ាត សុខា / Sokha Mart', phone: '', footer: 'សូមអរគុណសម្រាប់ការគាំទ្រ។', accent: 'green', showSignature: true, language: 'km',
} };
const sale = { id: 'PREVIEW-1001', createdAt: '2026-12-10T06:52:00Z', status: 'completed', paymentMethod: 'khqr', subtotal: 7, discount: 0, total: 7,
  items: [{ name: 'Eggs, pack', nameKm: 'ពងទា (១ កញ្ចប់)', unitPrice: 2, unitCost: 1.5, quantity: 2 },
    { name: 'Iced coffee', nameKm: 'កាហ្វេទឹកកក', unitPrice: 1.25, unitCost: 0.6, quantity: 1 },
    { name: 'Coca-Cola', nameKm: 'កូកាកូឡា', unitPrice: .75, unitCost: .4, quantity: 1 },
    { name: 'Bottled water', nameKm: 'ទឹកសុទ្ធ', unitPrice: .5, unitCost: .25, quantity: 2 }] };
writeFileSync('output/pdf/invoice-template-preview.pdf', await renderPdf(invoiceDocument(shop, sale)));
const sales = Array.from({ length: 24 }, (_, i) => ({ ...sale, id: `PREVIEW-${i + 1}` }));
for (const period of ['daily', 'weekly']) writeFileSync(`output/pdf/${period}-report-preview.pdf`, await renderPdf(
  reportDocument(shop, sales, [{ amount: 8, date: '2026-12-10' }], period, '2026-12-10', 'km', '2026-12-10T07:00:00Z')));
const longSale = { ...sale, items: Array.from({ length: 100 }, (_, i) => ({ ...sale.items[i % 4],
  nameKm: 'ទំនិញឈ្មោះវែងសម្រាប់ពិនិត្យការបំបែកបន្ទាត់ និងទំព័រ' })) };
longSale.subtotal = longSale.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
longSale.total = longSale.subtotal;
writeFileSync('tmp/pdfs/long-invoice.pdf', await renderPdf(invoiceDocument(shop, longSale)));
console.log('Generated Khmer invoice, daily/weekly reports, and multi-page test documents.');
