import { test } from 'node:test';
import assert from 'node:assert/strict';
import { experience, writeError } from './profitExperience.ts';

test('bad_range gives a localized date correction rather than a connection retry', () => {
  for (const lang of ['en', 'km'] as const) {
    const message = writeError(new Error('bad_range: rejected by profit_summary'), lang);
    assert.notEqual(message, experience(lang).error);
    assert.ok(!message.includes('bad_range'));
    assert.match(message, lang === 'en' ? /date|range/i : /ថ្ងៃ/);
  }
});

test('void rejections from the server get specific messages', () => {
  assert.equal(writeError(new Error('void_only_same_day: use refund_sale'), 'en'), experience('en').voidSameDay);
  assert.equal(writeError(new Error('sale_not_found'), 'km'), experience('km').saleNotSynced);
});
