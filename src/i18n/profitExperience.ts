import type { Language } from '../types/kamrai.ts';
const en = {
  badRange: 'Choose a valid start and end date, with no more than 400 days between them.',
  reviewFailed: 'Review rejected drafts', removeDraft: 'Remove draft', removeDraftBody: 'This draft was rejected and is not in your shop records. Check it against your notes before removing it.', retryDraft: 'Retry this draft',
  missingItem: 'A product is no longer available. Return to the sale and check the items.', insufficientCash: 'Cash received is less than the sale total.', discountTooLarge: 'The discount cannot exceed the sale total.', invalidQuantity: 'Enter a whole quantity within the allowed range.', noteTooLong: 'Keep the note within 200 characters.',
  guardian: 'Check before selling', belowCost: 'Below product cost', loss: 'Loss after discount', unknown: 'Product cost is unknown. Profit will be incomplete.',
  sellAnyway: 'Sell anyway', acknowledge: 'I understand; continue', edit: 'Edit sale', stock: 'Check your stock count', stockBody: 'This sale needs more stock than is recorded. Count the stock and correct it before continuing.',
  counted: 'Counted quantity', correct: 'Confirm stock correction', onlineOnly: 'Connect to the internet to correct stock.',
  saving: 'Saving…', pending: 'Saved on this device · waiting to sync', failed: 'Some entries were not accepted. They are not saved to your shop.', saved: 'All queued entries synced', retry: 'Try again',
  error: 'Could not save. Your entries are still here. Check your connection and try again.',
  withdrawal: 'Owner withdrawal', withdrawalNote: 'Recorded separately. This does not reduce business profit.',
  futureDate: 'Choose today or an earlier date.', invalidAmount: 'Enter a positive amount in whole riel or USD cents.',
  voidExpense: 'Void expense', voidBody: 'Exclude this expense from profit? The original record is kept.',
  confirmExpense: 'Confirm expense', confirmExpenseBody: 'Save this amount and category to your shop records?',
  loading: 'Loading your shop…', loadError: 'Your shop could not be loaded. Check your connection or reopen Kamrai from Telegram.',
  unavailable: 'This view is not available yet', unavailableBody: 'Continue recording sales and expenses. Your saved records stay in your shop.',
  sell: 'Sell', expenses: 'Expenses', products: 'Products', provisional: 'Waiting to sync · receipt total is provisional',
  voidSameDay: 'Only sales from today can be voided.', saleNotSynced: 'This sale is still waiting to sync. Try again once it is saved.',
  financialPending: 'Profit is not available for this receipt yet.', historyPending: 'Earlier sales are not loaded in this view yet.',
};
const km: typeof en = {
  badRange: 'សូមជ្រើសរើសថ្ងៃចាប់ផ្ដើម និងថ្ងៃបញ្ចប់ត្រឹមត្រូវ ដែលមានចន្លោះមិនលើស ៤០០ ថ្ងៃ។',
  reviewFailed: 'ពិនិត្យទិន្នន័យដែលមិនត្រូវបានទទួល', removeDraft: 'លុបទិន្នន័យបណ្ដោះអាសន្ន', removeDraftBody: 'ទិន្នន័យនេះមិនត្រូវបានទទួល ហើយមិនមានក្នុងកំណត់ត្រាហាងទេ។ សូមផ្ទៀងផ្ទាត់នឹងកំណត់ត្រារបស់អ្នក មុនលុប។', retryDraft: 'ផ្ញើទិន្នន័យនេះម្ដងទៀត',
  missingItem: 'ទំនិញមួយមិនអាចលក់បានទៀត។ សូមត្រឡប់ទៅពិនិត្យទំនិញក្នុងការលក់។', insufficientCash: 'ប្រាក់ទទួលបានតិចជាងទឹកប្រាក់លក់សរុប។', discountTooLarge: 'ការបញ្ចុះតម្លៃមិនអាចលើសទឹកប្រាក់លក់សរុប។', invalidQuantity: 'សូមបញ្ចូលចំនួនពេញតាមកម្រិតដែលបានកំណត់។', noteTooLong: 'សូមសរសេរកំណត់សម្គាល់មិនលើស ២០០ តួអក្សរ។',
  guardian: 'ពិនិត្យមុនពេលលក់', belowCost: 'ទាបជាងថ្លៃដើមទំនិញ', loss: 'ខាតបន្ទាប់ពីបញ្ចុះតម្លៃ', unknown: 'មិនទាន់មានថ្លៃដើមទំនិញ។ ចំណេញមិនទាន់គ្រប់ទិន្នន័យ។',
  sellAnyway: 'បន្តលក់', acknowledge: 'ខ្ញុំយល់ព្រម បន្ត', edit: 'កែការលក់', stock: 'ពិនិត្យចំនួនស្តុក', stockBody: 'ការលក់នេះត្រូវការស្តុកច្រើនជាងចំនួនដែលបានកត់ត្រា។ សូមរាប់ និងកែចំនួនស្តុកមុនបន្ត។',
  counted: 'ចំនួនដែលបានរាប់', correct: 'បញ្ជាក់ការកែស្តុក', onlineOnly: 'សូមភ្ជាប់អ៊ីនធឺណិតដើម្បីកែស្តុក។',
  saving: 'កំពុងរក្សាទុក…', pending: 'បានរក្សាក្នុងឧបករណ៍នេះ · កំពុងរង់ចាំផ្ញើ', failed: 'មានទិន្នន័យមួយចំនួនមិនត្រូវបានទទួល។ មិនទាន់បានរក្សាទុកក្នុងហាងទេ។', saved: 'ទិន្នន័យរង់ចាំទាំងអស់បានផ្ញើ', retry: 'សាកល្បងម្ដងទៀត',
  error: 'មិនអាចរក្សាទុកបាន។ ទិន្នន័យដែលបញ្ចូលនៅដដែល។ សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកល្បងម្ដងទៀត។',
  withdrawal: 'ប្រាក់ម្ចាស់ដក', withdrawalNote: 'កត់ត្រាដោយឡែក។ មិនកាត់បន្ថយចំណេញអាជីវកម្មទេ។',
  futureDate: 'សូមជ្រើសរើសថ្ងៃនេះ ឬថ្ងៃមុន។', invalidAmount: 'សូមបញ្ចូលទឹកប្រាក់វិជ្ជមាន ជារៀលពេញ ឬសេនដុល្លារ។',
  voidExpense: 'លុបចោលចំណាយ', voidBody: 'មិនរាប់ចំណាយនេះក្នុងចំណេញ? កំណត់ត្រាដើមនៅតែរក្សាទុក។',
  confirmExpense: 'បញ្ជាក់ចំណាយ', confirmExpenseBody: 'រក្សាទុកទឹកប្រាក់ និងប្រភេទនេះក្នុងកំណត់ត្រាហាង?',
  loading: 'កំពុងទាញយកទិន្នន័យហាង…', loadError: 'មិនអាចទាញយកទិន្នន័យហាងបាន។ សូមពិនិត្យអ៊ីនធឺណិត ឬបើក កម្រៃ ឡើងវិញពី Telegram។',
  unavailable: 'ទំព័រនេះមិនទាន់អាចប្រើបាន', unavailableBody: 'សូមបន្តកត់ត្រាការលក់ និងចំណាយ។ កំណត់ត្រាដែលបានរក្សាទុកនៅក្នុងហាងរបស់អ្នក។',
  sell: 'លក់', expenses: 'ចំណាយ', products: 'ទំនិញ', provisional: 'កំពុងរង់ចាំផ្ញើ · ទឹកប្រាក់វិក្កយបត្រជាបណ្ដោះអាសន្ន',
  voidSameDay: 'អាចលុបចោលបានតែការលក់ថ្ងៃនេះប៉ុណ្ណោះ។', saleNotSynced: 'ការលក់នេះកំពុងរង់ចាំផ្ញើ។ សូមសាកម្ដងទៀត បន្ទាប់ពីរក្សាទុករួច។',
  financialPending: 'មិនទាន់អាចបង្ហាញចំណេញសម្រាប់វិក្កយបត្រនេះ។', historyPending: 'មិនទាន់ទាញយកការលក់ពីមុនក្នុងទំព័រនេះ។',
};
export const experience = (language: Language) => language === 'km' ? km : en;
export function writeError(error: unknown, language: Language): string {
  const key = error instanceof Error ? error.message.split(/[\s:]/)[0] : '';
  if (key === 'bad_range') return experience(language).badRange;
  if (key === 'item_not_found') return experience(language).missingItem;
  if (key === 'insufficient_payment') return experience(language).insufficientCash;
  if (key === 'discount_exceeds_total') return experience(language).discountTooLarge;
  if (key === 'bad_qty') return experience(language).invalidQuantity;
  if (key === 'text_too_long') return experience(language).noteTooLong;
  if (key === 'future_date') return experience(language).futureDate;
  if (key === 'void_only_same_day') return experience(language).voidSameDay;
  if (key === 'sale_not_found') return experience(language).saleNotSynced;
  if (['bad_amount', 'bad_price', 'insufficient_payment', 'discount_exceeds_total'].includes(key)) return experience(language).invalidAmount;
  if (['not_authenticated', 'not_a_member', 'not_the_owner', 'consent_required'].includes(key)) return experience(language).loadError;
  return experience(language).error;
}
