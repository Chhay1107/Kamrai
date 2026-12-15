# Kamrai — UX Redesign (Phase 1: review and direction)

Status: **approved 2026-12-13.** P0 and P1 implemented (tasks 1–9 below); P2 not started.

Scope reviewed: the live Telegram (connected) app — `src/components/ConnectedApp.tsx` →
`src/screens/ConnectedScreens.tsx` for Home, Guardian actions, Products, Reports, Records, Receipt, Settings,
and the shared `src/screens/SalesScreens.tsx` / `ExpenseScreens.tsx` for selling and expenses; onboarding in
`src/onboarding/`. Captured on a 360×740 Android-size viewport in Khmer with the e2e mock backend.
The legacy local-only screens (`HomeScreen`, `ProductScreens`, `ReportScreens`, `SettingsScreens`,
`TelegramScreens`) pick up the new tokens automatically but get no redesign work (see Open questions).

---

## 1. Problems found

### Shell and navigation
| # | Problem | Where |
|---|---|---|
| N1 | A green "all data saved" bar sits on top of every screen (≈32px) even when nothing is wrong. Status should only appear when it needs attention. | `RepositorySyncStatus` via `MiniAppSyncBar` |
| N2 | Tab roots (Home, Products, Reports) show an in-page back arrow; inside Telegram the native BackButton also exists. Two back controls, one that does nothing on a root. | `Frame` in `ConnectedScreens.tsx:25` always passes `onBack` |
| N3 | Settings, Records (sales history) and receipt customization have no nav entry. They are two buttons at the very bottom of Home, below a "Refresh" link. Shop customization is effectively undiscoverable. | `ConnectedHome` footer, `ConnectedSettings` |
| N4 | Shop name is the Home title, then repeated as grey subtitle on every other screen. Wasted line; titles don't say where you are. | `Frame` |
| N5 | Expenses have no home except a secondary button on Home. | `ConnectedHome` |

### Visual system
| # | Problem | Where |
|---|---|---|
| V1 | CSS variables exist but are unused; ~all colors are hard-coded hex (`#15803D`, `#64748B`, …) mixed with Tailwind `amber-50`. Onboarding uses Telegram theme vars; the app forces light `#F7F8FA`. Three color systems. | `index.css`, `ui.tsx`, every screen |
| V2 | Everything is a bordered white card (`panel`), including forms, lists and single buttons. Screens read as a stack of equal boxes; nothing leads. | `ConnectedScreens.tsx:23` |
| V3 | All products share the same grey box icon on POS and Products; items are hard to tell apart at a glance. | `ProductVisual` default |
| V4 | Fonts load from Google Fonts (Inter + Noto Sans Khmer) although Noto Sans Khmer is already bundled; slow/fragile on Cambodian mobile data, and the app and onboarding use different stacks. | `index.html`, `index.css`, `onboarding/screens.tsx` |

### Khmer readability
| # | Problem |
|---|---|
| K1 | Khmer text at 11–12px (nav labels, sync bar, helper text, Summary explanation, chips at 13px). Khmer subscripts and vowels need ≥13px and line-height ≥1.6 to stay legible. |
| K2 | Dates are raw ISO (`2026-12-12`) on Home, Receipt, Records, Review — not readable Khmer dates. |
| K3 | Long Khmer product names wrap inside tall POS tiles, so only ~6 products fit on screen. |

### Financial information
| # | Problem | Where |
|---|---|---|
| F1 | Home profit card gives equal weight to five numbers (sales, refunds, costs, expenses, gross) in a 2-column grid; the reader can't see *how* profit was reached. | `Summary` |
| F2 | Profit Guardian ("ការពារចំណេញ") items sit below the fold under the profit card and two action buttons; on a 740px screen the first issue is barely visible. Severity and money impact are not visually distinct. | `ConnectedHome` |
| F3 | Each Guardian item exposes "Dismiss" as an underlined link next to "Inspect" — easy to hit by accident. | `ConnectedHome:125` |
| F4 | Corrective-action confirmation is a generic dialog with a concatenated sentence. It doesn't show before → after, or clearly separate "future sales only" from "rewrites past records". | `useApproval`, `ActionEditor` |
| F5 | Reports needs two date inputs plus a "Refresh" submit to see anything; product profit is plain text rows with no ranking cue. | `ConnectedReports` |

### Checkout (POS)
| # | Problem | Where |
|---|---|---|
| C1 | The "sale success" screen puts a full-width **red "Void sale"** button directly under the total — the most dangerous action is the most prominent, right after every sale. "New sale" is below it. | `ConnectedReceipt success` |
| C2 | Below-cost warning appears only at the payment step (after review). The merchant learns late; the fix path ("Fix sale") sends them back. | `PaymentMethodScreen`, `CheckoutSafety` |
| C3 | Three steps (cart review → payment → success) for a cash sale; on review, "Remove" is small red text, and the hint line "tap a product to start" permanently takes space above the nav. | `ReviewSaleScreen`, `PosScreen` |
| C4 | Tiles are tall (≈130px) with a stepper inside each card once added; the grid jumps in height as items are added. | `PosScreen` |

### Products and inventory
| # | Problem | Where |
|---|---|---|
| P1 | Product list is tall cards with "Price: … / Cost: … · Stock: …" sentences. No search, no filter, no flag for missing cost / low or negative stock, no margin. | `ConnectedProducts` |
| P2 | Product detail is five stacked panels, each with its own save button (name+price, cost, restock, count correction, look) plus a red Archive. Unclear which button saves what. | `ConnectedProduct` |
| P3 | No inventory view: stock is only visible per product. | — |

### Settings and customization
| # | Problem |
|---|---|
| S1 | Receipt customization is one secondary button inside Settings; editor opens with form fields first and the preview below the fold. |
| S2 | Settings mixes editable fields, read-only text (currency, rate) and a native `<select>` for language, with two separate save buttons. |

### Telegram Mini App
| # | Problem |
|---|---|
| T1 | Header/background forced to `#F7F8FA`; ignores Telegram dark theme (white flash in dark mode). |
| T2 | Bottom nav and sticky footers stay visible while the Android keyboard is open, squeezing forms on small phones. |
| T3 | No haptic feedback in the app (onboarding has `haptic()` already). |

---

## 2. Visual identity and design system

**Direction: "Forest ledger"** — calm, money-serious, Khmer-first. Forest green as brand and primary
action; money shown in near-black ink; green/red used only for *meaning* (gain/loss), never for decoration.

Recommended over the alternative (below) because Kamrai already ships green, merchants associate green
with money/profit, and it differentiates from blue POS/fintech apps.

### Color tokens (light)
| Token | Value | Use | Contrast on white |
|---|---|---|---|
| `brand` | `#166A45` forest | primary buttons, active tab, links | 6.6:1 |
| `brand-strong` | `#0F4F33` | pressed, header on brand | 9.6:1 |
| `brand-soft` | `#E6F2EB` | selected chips, tinted rows | — |
| `ink` | `#101814` | text, money figures | 18:1 |
| `ink-muted` | `#55635B` | secondary text | 6.3:1 |
| `line` | `#E2E7E4` | dividers, borders | — |
| `canvas` | `#F4F6F5` | app background | — |
| `surface` | `#FFFFFF` | grouped lists, sheets | — |
| `gain` | `#137A43` | positive deltas, "complete" | 5.4:1 |
| `loss` | `#B42318` | losses, destructive | 6.6:1 |
| `loss-soft` | `#FDECEA` | loss alert background | — |
| `warn` | `#8A5300` on `#FFF4DB` | missing data, pending sync | 5.8:1 |

Dark theme: same token names mapped from Telegram `themeParams` (`bg_color`, `text_color`,
`hint_color`, `secondary_bg_color`) with brand fixed. P2.

**Alternative considered:** Ink-navy brand (`#1B2A41`) with green reserved purely for profit (Revolut-style
neutral shell). Cleaner semantic separation, but loses the existing Kamrai identity and feels colder for
micro-retailers. Not recommended unless you want to reposition the brand.

### Typography
- One bundled family: **Noto Sans Khmer** (already in `public/assets/fonts`) for Khmer and Latin;
  `system-ui` fallback. Remove the Google Fonts request. Tabular figures for all money.
- Scale (size/line-height, px): Money hero 34/44 bold · Title 20/32 bold · Body 16/26 · Label 14/22 medium ·
  Caption 13/20. **Nothing below 13px** (nav labels 12/18 is the single exception, Latin-free tested).
- Dates: Khmer format `ថ្ងៃសុក្រ ១២ ធ្នូ` (weekday + day + month), Latin digits kept for money to match POS
  receipts and KHQR.

### Layout and components
- 4px grid; screen padding 16px; section gap 24px; radii 12 (controls) / 20 (sheets).
- Touch targets ≥48px; primary buttons 52px; POS tiles ≥64px.
- **Fewer cards:** grouped lists (inset rows with dividers) replace stacked `panel` boxes. Cards only for
  the money hero and Guardian alerts.
- Reusable primitives to add to `src/components/ui.tsx` (extend, don't replace):
  `AppShell` (header + content + nav + keyboard handling), `Section`, `ListRow`, `MoneyHero`,
  `ProfitBreakdown` (equation list), `StatusChip` (gain/loss/warn/neutral), `AlertCard`,
  `ApprovalSheet` (before→after, scope badge, verb-labelled confirm), `StickyFooter`, `EmptyState`,
  `ProductAvatar` (colored initial when no icon/photo).
- Implement tokens with Tailwind v4 `@theme` in `index.css` so classes read `bg-brand`, `text-ink-muted`.

---

## 3. Information architecture and navigation

Five bottom tabs (≈72px each at 360px):

| Tab | Khmer | Contains |
|---|---|---|
| Today | ថ្ងៃនេះ | profit hero, Profit Guardian, end-of-day review |
| Sell | លក់ | POS → checkout → receipt; quick sale; recent sales |
| Products | ទំនិញ | product list with Stock filter (= inventory), add, detail, restock, count |
| Reports | របាយការណ៍ | period profit, breakdown, product profit, sales records, expenses, PDF |
| Shop | ហាង | shop profile, **receipt customization**, daily Telegram report, language, currency |

- Tab roots: no back arrow; inner screens use Telegram BackButton inside Telegram, in-page back outside.
- Sync status: hidden when saved; a small header dot + text only for saving/offline/conflict; full banner only
  for conflict/expired (existing behaviour kept).
- Expenses live under Reports (records) with a shortcut on Today.

---

## 4. Screen-by-screen direction

1. **Onboarding** — keep the 7-step flow and Telegram MainButton. Apply tokens and type scale; replace
   ISO/plain number previews with formatted money; make the template step show product avatars. No step changes.
2. **Today (Home)** — header: shop name + Khmer date. `MoneyHero`: "Estimated profit today" big, one line
   below (sales · number of sales), `StatusChip` "complete" or "missing cost for 2 items". Immediately below:
   **Profit Guardian** alerts (max 3, then "See all"), sorted by money impact. Then one primary "Sell"
   and a secondary "Add expense". End-of-day review as a row at the bottom. Remove Refresh (reload on focus /
   pull), Records and Settings buttons (now tabs).
3. **Navigation** — section 3. Cart badge on Sell kept.
4. **POS and checkout** — denser 2-column tiles (avatar, name max 2 lines, price) ~96px; quantity shown as a
   badge on the tile, steppers only in the cart. Sticky search + category chips. Sticky cart bar:
   "2 items · Charge 4,500 ៛". Cart sheet shows lines with inline **below-cost** chip (warning moves earlier,
   same `checkoutWarnings` logic). Payment: amount due hero, method tiles, cash received with quick-amount
   chips and change due. Success: check mark, total, change due, primary **New sale**, secondary
   **Receipt PDF**. **Void moves to the sale detail screen**, under a secondary "More" area with
   `ApprovalSheet`. Existing step screens and accessible names kept where tests depend on them.
5. **Products** — `ListRow`s: avatar, name, price, margin % chip, stock count; flags for missing cost /
   negative / low stock. Search + filter chips (All · Missing cost · Low stock). "+" in header for add.
6. **Inventory** — Products "Stock" filter sorts by stock ascending with a Restock row action. Product detail
   top summary: price, cost, margin, stock. Below, grouped rows that each open a sheet: *Name & price*,
   *Cost*, *Restock (purchase)*, *Count correction*, *Look & category*. Archive as a danger row at the bottom.
   Same APIs and calculations (`weightedAverageCost`, `restockItem`, `correctStock`).
7. **Profit Guardian** — `AlertCard`: plain-language headline ("Selling below cost"), product, impact in `loss`
   color, period, single "Review & fix" button. Dismiss moves inside the fix sheet as a secondary text action
   with confirmation.
8. **Merchant-approved corrective actions** — one `ApprovalSheet` pattern everywhere real records change
   (price, cost, back-fill, stock, void, archive, day review, shop name, digest):
   title verb · before → after table · scope badge (**Future sales only** / **Changes N past sales**) ·
   evidence list collapsed · confirm button that names the change ("Set price to 3,500 ៛") · blocked with a
   clear reason when offline or unsynced (existing guards kept).
9. **Shop and receipt customization** — Shop tab opens with a live receipt preview card ("Your receipt") +
   "Customize" (Shopify-style). Editor: preview pinned on top, controls in grouped rows below, sticky Save.
   Reuses `InvoiceTemplateScreen` / `PaperPreview` and the same template fields.
10. **Reports** — period chips (Today · Yesterday · 7 days · This month · Custom) driving the existing
    from/to range; `MoneyHero` profit; `ProfitBreakdown` as an equation: Sales − Refunds − Cost of goods −
    Expenses = Profit, with "unknown cost" called out. Product profit ranked with a thin bar. Records,
    Expenses and Daily PDF as rows.
11. **Settings (in Shop tab)** — grouped rows: Shop name, Language (segmented km/en), Currency & rate
    (read-only, explained), Daily report (switch + hour), each saving through its own sheet. One save per
    change; no mixed forms.

Every list/read: skeleton loading, empty state with one action, inline error with Retry, toast on success.

---

## 5. Telegram Mini App rules
- `setHeaderColor`/`setBackgroundColor` follow the active token theme; respect `colorScheme`.
- Use `viewportStableHeight` + content safe-area (already) ; hide bottom nav and lift sticky footer when an
  input is focused.
- Native BackButton on inner screens, hidden on tab roots (already partly in `useMiniAppChrome`).
- Closing confirmation while unsaved (kept). `HapticFeedback` on add-to-cart, sale success, error.
- Keep in-page primary buttons in the app (MainButton would collide with the tab bar); MainButton stays in
  onboarding.

---

## 6. Prioritized implementation tasks

**P0 — before merchant testing**
1. Tokens (`@theme`), bundled font, type scale; replace hard-coded hex in `ui.tsx` and connected screens.
2. App shell: 5 tabs, no back on roots, quiet sync status, keyboard-aware nav/footer.
3. `ApprovalSheet` and migrate every `useApproval` call to it.
4. Today screen + Profit Guardian alert cards.
5. POS density, cart warnings earlier, success screen without Void; Void in sale detail.

**P1**
6. Products list + filters (incl. Stock view) and product detail regrouping.
7. Reports period chips, breakdown, product ranking.
8. Shop tab: receipt preview entry, customization editor layout, settings rows.
9. Khmer date formatting helper used everywhere.

**P2**
10. Onboarding token alignment.
11. Telegram dark theme.
12. Haptics.

**Regression gates (every task):** `npm run build`, `npm run test:all`, `npx playwright test`
(connected-journey, pilot-acceptance, onboarding), the onboarding `checkLayout` overflow/tap-target check
extended to all connected screens at 360×640 and 320×568, before/after screenshots in Khmer and English.
No changes to `server/`, `supabase/`, `src/lib/`, `src/data/`, or money/profit calculations.

---

## 7. Open questions for the founder
1. Approve **forest green** direction (vs. ink-navy alternative)?
2. Approve **5 tabs with a "Shop" tab** (vs. keeping 4 tabs and putting Shop behind a header icon)?
3. Is the **legacy local-only mode** still shipped to merchants? If not, its screens get tokens only.
4. Is moving **Void** off the success screen into sale detail acceptable for the pilot?
