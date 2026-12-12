# Kamrai MVP plan

**Status:** Proposed; awaiting founder approval. **Date:** 2026-12-12.

## 1. Product decision

Build **a daily profit check with one useful next action**, supported by a fast POS. The promise: “Know what your shop earned from the records you entered, catch avoidable losses, and know what to fix.”

Start with owner-operated Cambodian shops selling packaged goods, roughly 10–50 frequently sold products, mostly immediate cash/KHQR payments, and one active selling device. This is a pilot segment hypothesis, not validated demand. Recipes, substantial customer credit, and multiple cashiers create different accounting and workflow needs; exclude them initially.

The existing POS, expenses, cost snapshots, Khmer/English UI, and Telegram reports are a useful foundation. The home screen already leads with estimated profit. The missing product loop is **record → trust the result → understand a problem → fix it → check subsequent results**. More charts or an AI chat box will not repair incomplete inputs.

Differentiation to validate: Khmer-first, cost-aware guidance delivered through the merchant’s existing Telegram habit, with evidence and a direct corrective action. Do not claim competitor uniqueness or guaranteed profit improvement.

## 2. Candidate decisions

| Candidate | Decision | Value, simplicity, and feasibility |
|---|---|---|
| Profit Guardian | **Core, narrowly defined** | Prevent below-cost checkout and surface missing costs. A few deterministic rules can explain each result; avoid a general anomaly engine. |
| Actionable recommendations | **Core, combined with Guardian** | Show the affected sale/product, the arithmetic, and one editable action. Data repair comes before pricing advice. Never change a price automatically. |
| Telegram Co-Pilot | **A guided daily check** | One private digest with buttons opening the relevant Mini App screen. Reuse delivery infrastructure; defer free-form chat and voice entry. |
| Business Time Machine | **Defer** | Historical replay can illustrate arithmetic, but cannot predict demand after a price change. Reconsider only after reliable records and repeated merchant requests for pricing help. |
| Shopify-inspired customization | **Retain existing basics only** | Shop identity, product photos/categories, and receipt appearance support recognition. Themes, page builders, public storefronts, delivery, and checkout customization do not solve the immediate management problem. |

Better additions than simulation or themes: **simple restock cost capture and a daily completeness check**. Both improve the evidence behind every recommendation. Defer cash-drawer reconciliation, forecasting, supplier management, credit, partial returns, multi-shop, and staff roles. Support full-sale void/reversal; revisit partial returns before recruiting shops that need them routinely. Keep existing PDFs available without expanding them.

## 3. Priorities and acceptance criteria

P0 is the complete trial pilot, built in the order below. Effort is relative; the data foundation is the largest dependency. No delivery dates are assumed.

| Priority / effort | Deliverable | Acceptance criteria |
|---|---|---|
| P0.1 / High | One trusted record | Follow the audit’s Postgres recommendation. POS, products, expenses, costs, reversals, and Telegram read the same records and calculation rules. Rehearse import on a copy; reconcile sale counts, totals, currencies, voids, and cost snapshots before cutover. Reopening and offline retry preserve each transaction exactly once. Unknown or unmappable data blocks silent migration. |
| P0.2 / Medium | Fast capture | A returning owner records a familiar cash or merchant-confirmed KHQR sale in a median ≤15 seconds in pilot observation. Preserve the existing cart and product UI. An expense needs amount/category, with date defaulted and note optional. Saving/offline/failed states persist visibly; failure never looks saved. KHQR selection records the merchant’s confirmation, not bank verification. |
| P0.3 / Medium | Cost and restock basics | Setup records opening quantity and unit purchase cost, or explicitly “unknown.” Restock needs quantity and total purchase cost; calculate weighted-average on-hand cost and snapshot it on subsequent sales. For example, 10 units at 3,000៛ plus 10 at 4,000៛ gives 3,500៛. Unknown opening cost keeps the average unknown until explicitly resolved. Restock cash outflow is separate from operating expense, preventing double counting. Block a tracked-stock sale exceeding available quantity and offer a stock correction; never silently clamp stock to zero. |
| P0.4 / Medium | Honest daily profit | Net sales minus snapshotted goods cost minus recorded operating expenses; allocate discounts across sale lines and exclude reversed sales. With any unknown sale cost, replace the headline net figure with “Profit incomplete,” show known contribution and affected sales separately, and offer cost entry. Show expense-confirmation and sync status alongside results. Never substitute zero for unknown. |
| P0.5 / Medium | Guardian and action queue | Warn before confirmation whenever a known-cost line sells below cost after discount; show the loss, allow editing or explicit “Sell anyway.” Unknown-cost checkout gets a distinct prompt. On Home, show at most three actions, ranking missing-cost repair before known loss amounts. Each includes source records, period, explanation, and a fix or dismiss option. Re-evaluate after the fix; dismissing cannot hide incomplete-profit status. |
| P0.6 / Medium | Daily review in app and Telegram | Owner checks sales completeness, adds missed expenses or explicitly confirms none, and sees the estimate and highest-priority action. Send at most one scheduled digest per shop/day in Phnom Penh time, with sync timestamp and one action deep link. Disclose that delivery retries can rarely duplicate messages. If data is stale/incomplete, request review instead of presenting a confident profit claim. Owner can change time, mute, or stop; bot and app agree on the same records. |
| P1 / Medium | Paid rollout gate | Add the weekly review of open/addressed issues and observed subsequent margins, one Plus entitlement, and Stars checkout. Verified payment activates once; failed/duplicate payment events do not grant duplicate periods. Expiry stops paid monitoring without deleting or locking transaction records. Provide payment support and refunds. No charging before these checks pass. |

**Financial boundaries:** This is an estimate from recorded activity, before unrecorded costs, tax, and owner pay; it is not available cash. Expense recognition follows the entered expense date, so monthly rent can make one day negative; disclose this rather than introduce allocations in MVP. Record owner withdrawals separately from operating expenses. Product cost edits affect future sales; repairing a past unknown cost requires explicit selection/confirmation and an audit trail. Never overwrite an existing historical cost silently.

**Required validation before a pilot:** A sale of two items at 5,000៛ each, a 1,000៛ discount, cost of 3,000៛ each, and 1,000៛ operating expense yields 2,000៛ estimated profit. Removing a cost makes profit incomplete; reversing the sale removes its revenue/cost and restores stock once. A 5,000៛ item costing 3,000៛ with a 2,500៛ discount triggers a 500៛ loss warning. Verify USD/KHR precision and saved exchange rates, offline retries, day boundaries, and identical app/bot totals. Verify owner isolation and backup restoration. Retire the parallel reporting path after reconciliation; do not run competing totals.

## 4. User flows and frontend scope

Keep **Home / Sell / Products / Reports** and the existing visual system. Home answers three questions in order: what was recorded, how complete is the profit estimate, and what needs attention? Use plain Khmer labels reviewed with merchants, currency-labelled numeric keyboards, large tap targets, and text alongside warning colours. Validate on a small Android phone inside Telegram; avoid a new dashboard or separate “AI” destination.

1. **First useful result:** Open bot → consent → shop/currency → add a few real products with price, cost, and opening stock → practice sale clearly excluded from real totals → record first real sale → see its margin and daily estimate. Offer the digest after value is visible. Photos and receipt styling remain optional; a user who skips costs sees why profit is incomplete.
2. **Prevent a loss:** Sell → discount → “This sale loses 500៛ on product cost” → edit discount/price or confirm exception → save → receipt. The warning uses final discounted prices and appears before saving the sale.
3. **Keep costs current:** Products → Restock → quantity/total cost → review calculated unit cost → save → stock and future-sale costs update together. A mistaken entry has an auditable correction.
4. **End the day:** Home or digest → review recorded sales → add missing sale/expense → confirm completeness → read estimated profit and one action. An unsynced device shows pending work; the bot cannot declare that day complete.
5. **Act and follow through:** “Three sales have no cost” → affected lines → confirm their costs → see recalculated estimate. For a below-cost product, review recent loss-making sales → edit its future price or correct its cost → confirm. Mark the action addressed; later summaries show observed subsequent margins, without calling hypothetical savings recovered cash.

## 5. Revenue and validation

The proposal’s free/Premium model is a reasonable hypothesis. Change its boundary: **do not paywall expense entry, basic profit visibility, safety warnings, or access/export of a merchant’s own history**. These establish trust. Drop the 30-day history lock and avoid product-limit upgrade work during the pilot.

Test one **Plus plan around the proposal’s $5/month target**, with a 30-day trial: proactive Telegram monitoring, prioritised loss review, and a weekly follow-up on actions. Free retains basic POS, costs/expenses, daily profit, transaction access/export, and checkout warnings. Use deterministic rules and existing infrastructure to control service costs; no paid LLM or transcription dependency. Automation’s willingness-to-pay is unproven; do not assume that a useful free tool creates a paid business.

Subscriptions sold inside Telegram must use Stars. Test the actual merchant price and net developer receipts rather than treating $5 gross as $5 revenue; physical shop sales recorded as cash/KHQR are separate. Confirm usable payout economics before charging. See [Telegram’s digital-service payment rules](https://core.telegram.org/bots/payments-stars) (checked 2026-12-12).

After founder approval, recruit **10 qualifying shops for four weeks of use**, then observe paid conversion through day 37, after the 30-day trial. Begin with observed setup and daily bookkeeping comparison. These are proposed go/no-go thresholds, not existing results:

- At least 8 record a first real sale and understand the profit/completeness state without assistance after setup.
- At least 7 use Kamrai on ≥5 open days in week four and capture ≥90% of sales against an independent merchant tally; cost-known sales represent ≥95% of net sales value. Also check unknown line counts so zero-price sales do not disappear from completeness checks.
- At least 6 can explain the difference between sales, estimated profit, and cash, and complete one evidence-backed correction without help. Track weekly review usage even when a shop has no loss alert.
- At least 3 actually buy Plus after trial through a verified payment flow. Track net receipts minus hosting, messaging, payment/refund costs, and support time, including the cost of serving free shops; target ≥70% contribution margin at 100 paying shops, explicitly treating that scale estimate as unproven.

If capture fails, simplify input before adding intelligence. If reliable users will not pay, revisit the paid outcome or segment before building a simulator or adding AI. If a large share needs credit/partial returns, reconsider the segment rather than quietly expanding this MVP.

## 6. Founder approval required

Approve or amend: **target segment; daily-profit/Guardian scope and exclusions; Postgres cutover prerequisite; free/Plus boundary and pricing experiment; pilot thresholds**. No implementation or paid rollout is authorised by this document. Investor demonstration and pitching remain deferred.

**Source basis:** [Claude’s technical audit](MVP_AUDIT.md) is the technical baseline; this plan does not re-audit it. Proposal reference: [Kamrai Business Model.pdf](</Users/khovkimchhay/Downloads/Telegram Download/Kamrai Business Model.pdf>), all 11 pages read, especially plans on pp. 2–5 and upgrade/data policies on pp. 8–10. Founder confirmation that this is the intended original proposal is pending. Source inspection was limited to `HomeScreen.tsx` and `BottomNav.tsx` to anchor frontend scope; the README supplied product context, not implementation authority.
