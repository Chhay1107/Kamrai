# Kamrai Telegram Mini App pilot

Open [@kamrAibot](https://t.me/kamrAibot) in Telegram. Press **Start**, then **បើក កម្រៃ**. If the button is not visible, send `/app` and tap its launch button. Enter the private invitation code supplied by the Kamrai team.

Each Telegram account has a separate shop. Choose your own shop name and business category. New accounts start with no products or orders. Use **Settings → Invoice template** to set the business name, phone number, footer, document language, and signature spaces.

## First test

Use test transactions alongside your existing bookkeeping process.

1. Create a product with cost **$0.25** and selling price **$0.50**.
2. Sell **2** units. Sales should be **$1.00**, product cost **$0.50**, and gross profit **$0.50**.
3. Add a **$0.10** business expense. Estimated net profit should now be **$0.40**.
4. Open the order details. Preview and download its invoice. The customer invoice should show the items and total, with no internal profit figures.
5. Customize the invoice in Settings, then preview it again. Check your business name, phone, and signature spaces.
6. Connect Telegram reports and request `/daily` and `/weekly` from the bot. Verify the PDF totals against the app.
7. Wait for **បានរក្សាទុក / Saved**, close the Mini App, and reopen it. Products, sales, expenses, and customization should remain.
8. Open Kamrai with a second Telegram account. It should have its own shop and should not show the first owner's products or sales.

## During testing

- The header shows whether changes are saved, saving, or waiting for connectivity. Keep the app open until changes are saved.
- Use one device at a time per shop. If another device changes the shop, the app stops stale writes and offers to download the unsynced copy before loading the latest data.
- Report problems through **Settings → ផ្ញើមតិយោបល់សម្រាប់ការសាកល្បង / Send pilot feedback**. Describe what you were trying to do, what happened, and which screen you used. Do not include passwords or bot tokens.
- KHQR entries still require checking the banking app; the pilot does not automatically verify bank payments.
- Weekly reports cover Monday through the current day, using Phnom Penh time. Daily report delivery defaults to 8 PM and can be changed in Telegram report settings.

The website at [the pilot HTTPS address](https://kamrai-production.up.railway.app) directs normal browser visitors to Telegram. Open from the bot's menu to provide Telegram sign-in.
