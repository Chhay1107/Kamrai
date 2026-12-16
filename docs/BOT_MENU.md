# Telegram bot main menu (branch `feat/bot-menu`)

The bot works like a small business dashboard: one menu message that the owner moves through with inline
buttons. The message is edited in place, so the chat does not fill up. Anything that changes data (a sale, a
product, restocking, settings) opens the Mini App. The menu itself only reads.

Built on `feat/capture-to-entries` (it uses the notebook capture pipeline). Cloud (Supabase) shops only. Chats
linked to a legacy shop keep the old commands.

## How it works

| Part | Where |
|---|---|
| Screens, buttons, Khmer/English text, callback routing, capture photo state | `server/bot-menu.mjs` |
| Bot wiring: `/start`, `/menu`, `/help`, plain text, button presses, photos | `server/telegram.mjs` |
| Database access (service role, two functions only) | `server/menu-store.mjs` |
| Figures and language switch | `supabase/migrations/20260101000017_bot_menu.sql`: `bot_menu`, `bot_set_language`, `bot_owner_shop` |
| "Saved" message after a notebook page: refreshed figures and a Main Menu button | `server/index.mjs` notify route, through `bot.savedExtras` |
| Main Menu button under every final capture reply; capture uses the menu's language | `server/capture-bot.mjs` |
| New Mini App launch targets `sell`, `products`, `settings` | `src/data/launchTarget.ts` |

**Security**
- The shop is found in SQL from the Telegram user id in the update. No shop id ever comes from the chat.
- Only private chats are served. A button press is ignored unless it comes from that chat's own user.
- `bot_menu` and `bot_set_language` are granted to `service_role` only; owners cannot call them from the app.
- Errors show a plain "try again" message with a Main Menu button. Logs carry fixed codes only.

**Figures**
They are the same as the Mini App's, and the SQL tests check this:
- `profit_summary_internal`, in the shop's base currency only, as Home does.
- Voided sales are left out.
- Profit is shown as "not available yet" when a sold product has no cost, never as 0.
- Payments are KHQR versus cash; other methods count as cash, as Home does.
- Low stock comes from `low_stock_items` and the item's own threshold, out of stock first.
- Week starts on Monday, and "This month" is the last 30 days. Both match the Mini App's Reports.
- Top products are ranked by quantity sold.

## Navigation and callback data

```
Main menu (/start, /menu, /help, any text; also Back and "🏠 Main Menu")
├─ 🛒 New Sale ............ web_app ?go=sell
├─ 📸 Capture Entries ..... menu:capture  -> "send a photo" + [❌ Cancel = capture:cancel]
├─ 💰 Today's Sales ....... menu:sales    -> [📄 All Sales ?go=sales] [⬅️ menu:home]
├─ 📦 Stock ............... menu:stock    -> [➕ <product> ?go=item:<id>] ×≤3 [📋 All Stock ?go=products] [⬅️]
├─ 📊 Reports ............. menu:reports  -> [Today reports:today] [This Week reports:week] [This Month reports:month]
│                                            [📈 Detailed Reports ?go=reports] [⬅️]
├─ 🧾 Products ............ web_app ?go=products
├─ ⚙️ Settings ............ menu:settings -> [🏪 Shop Information ?go=settings] [💱 Exchange Rate ?go=settings]
│                                            [🔔 Notifications ?go=telegram] [⬅️]
├─ 🌐 Language ............ menu:language -> [ភាសាខ្មែរ lang:km] [English lang:en] [⬅️]
└─ 🏪 Open Kamrai ......... web_app ?go=home
Photo sent without tapping 📸 -> "Read this photo as a notebook page?" [📸 Read this page = capture:read] [❌ Cancel = menu:home]
```

**Navigation rules**
- Every press is acknowledged first (`answerCallbackQuery`), then the same message is edited.
- An edit that would change nothing is skipped. If the message can no longer be edited, a new one is sent.
- Updates are handled one at a time, so repeated taps cannot overlap.
- Nothing in the menu writes sales or stock, so a repeated tap cannot duplicate anything.

## Mini App route mapping

The Mini App has no URL paths: the bot opens screens with `?go=`.

| Asked for | Used | Screen |
|---|---|---|
| `/sale` | `?go=sell` (new) | New sale (POS) |
| `/products` | `?go=products` (new) | Products |
| `/sales?date=today` | `?go=sales` | Sales history |
| `/stock` | `?go=products` | Products: each shows its stock; there is no separate stock screen |
| `/stock/restock` | `?go=item:<id>` | That product's screen, where **Restock** is |
| `/reports` | `?go=reports` | Reports |
| `/settings/shop`, `/settings/exchange-rate` | `?go=settings` (new) | Settings: shop details and the exchange rate are in its first card |
| `/settings/notifications` | `?go=telegram` | Telegram report settings |
| Home | `?go=home` | Home |

## Translation keys

These live in `server/bot-menu.mjs` as `TEXT.km` and `TEXT.en`, following the existing bot pattern (`capture-bot.mjs`):
- `menu.*`: newSale, capture, todaySales, stock, reports, products, settings, language, openApp
- `common.*`: back, home, cancel
- `home.*`: hello, intro, snapshot, firstSale, profitMissing, noShop, error
- `profitMissing`
- `sales.*`: title, total, count, profit, byPayment, cash, khqr, recent, none, viewAll
- `stock.*`: title, low, out, left, more, healthy, restockHint, restock, viewAll
- `reports.*`: title, period, today, week, month, revenue, profit, count, top, noSales, details
- `capture.*`: title, prompt, hint, again, received, unavailable, confirm, read
- `settings.*`: title, body, shop, exchangeRate, notifications
- The language screen is bilingual by design.

Dynamic values are passed to functions such as `snapshot(count, sales, profit)`. Shop and product names are
HTML-escaped.

## Limits and open dependencies

- **Premium:** nothing is locked, and no `premium.upgrade` key was added. The code has plans (a 30-day `plus` trial, then `free`, via `effective_plan`), but no feature checks them anywhere. The spec says not to add new restrictions. Locking needs a product decision on what Premium covers.
- **No restock or stock screen:** restocking is on each product's screen. The Stock menu therefore offers the 3 most urgent products as buttons, and "All Stock" opens Products.
- **Shop information and Exchange rate open the same Settings screen**, because both are in its first card.
- **No currency-paid breakdown** (the spec's "USD: $37.50"). Every sale is in the shop's currency. The currency a customer paid cash in is not revenue, and adding it would count twice.
- **Sales made in the Mini App do not push a refreshed snapshot.** The app has no completion event for sales, and a chat message per sale would flood the chat. The menu re-reads figures on every tap and on `/menu`. Saved notebook pages do push the refreshed figures.
- **Photo behaviour changed:** a photo sent without tapping 📸 is no longer read straight away. The bot asks once ("Read this page"), so that Cancel really stops reading.
- **Memory-only state:** the "send a photo" state and an unasked photo are kept in memory. A restart clears them, and the owner taps 📸 again.
- **Language for people without a shop** is kept in memory only. Owners' language is saved as the shop language, which the Mini App uses too.
- The bot's command list (`/menu`, `/app`, `/help`) has one bilingual description; Telegram shows it per app, not per user.

## Manual test in Telegram (staging)

These are the founder checks M-1 to M-14 in [FOUNDER_TESTING.md](FOUNDER_TESTING.md#bot-main-menu-checks).
