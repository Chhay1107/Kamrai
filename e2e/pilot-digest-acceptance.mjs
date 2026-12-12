// Formats an actual isolated SQL journey payload. There is deliberately no network transport.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatReport, digestTarget } from '../supabase/functions/_shared/report.ts';

const payload = JSON.parse(readFileSync(0, 'utf8'));
const khr = payload.summary.find(row => row.currency === 'KHR');
assert.equal(khr.net_sales_minor, 6000);
assert.equal(khr.estimated_profit_minor, 0);
assert.equal(payload.reviewed, true);
assert.equal(payload.recipients.length, 1);
const english = formatReport(payload, 'en');
const khmer = formatReport(payload, 'km');
assert.match(english, /Estimated profit: 0៛/);
assert.match(english, /Gross profit: 0៛/);
assert.match(english, /6,000៛/);
assert.match(khmer, /ចំណេញប៉ាន់ស្មាន៖ 0៛/);
assert.equal(digestTarget(payload), 'item:13000000-0000-0000-0000-0000000000c1');
console.log('ok - actual SQL journey payload formats in English/Khmer with an owner-only insight; no send');
