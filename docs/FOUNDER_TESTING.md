# Founder test — Telegram Mini App staging

**No standalone Android app is needed.** Use Telegram on your physical Android phone. This is founder testing, not permission to invite merchants.

Open [@KamraiiBot](https://t.me/KamraiiBot) → **Open Kamrai**. Use only this staging bot (double “i”), not the production bot. Name your shop `FOUNDER TEST <date>`; use invented products and amounts. Never transfer money or scan/pay a real KHQR. Keep Telegram reports muted; do not request a live test digest.

**Current status: not performed by founder.** Record phone model ___; Android ___; Telegram version ___; build/test date ___; reviewer ___. For every row enter **PASS / FAIL / BLOCKED / NOT RUN**, plus a short note. Desktop/browser simulations cannot sign off the physical rows.

## Physical Android checks — all rows require your phone

| ID | Do this | Expected result | Result |
|---|---|---|---|
| P1 | Launch from the staging bot, accept consent, create your test shop. Close/reopen the Mini App. | Sign-in succeeds without a second legacy invitation/login; the same shop reopens. | Not run |
| P2 | Visit Today, Sell, Products, Reports and Shop/Telegram. Scroll long content. | No clipped Khmer, horizontal scrolling, hidden controls or content under Telegram/system bars. Check top and bottom safe areas. | Not run |
| P3 | Edit a price/expense with the numeric keyboard open; scroll to the save control. | Input and confirmation stay reachable. Closing the keyboard keeps input. Android Back first dismisses the keyboard without saving a record. | Not run |
| P4 | Use Telegram Back and Android Back through cart, payment and an approval dialog. Cancel an approval. Try closing with a cart/pending entry. | Predictable return, no unintended sale/edit, no duplicate save, no lost pending entry; closing confirmation appears when appropriate. | Not run |
| P5 | Repeat P2–P4 with Telegram light and dark appearance, including switching while open. | Text, error/warning states and dialogs remain legible; headers/navigation and keyboard transitions are consistent. Record mismatches; do not approve solely from light mode. | Not run |
| P6 | With POS already loaded, enable airplane mode, record one familiar sale. | Clearly provisional/waiting to sync; it must not look server-saved or show confident updated profit. | Not run |
| P7 | Reconnect, wait for synced status, then close/reopen. Check history and stock. | Exactly one queued sale appears, stock changes once, profit agrees, no duplicate receipt. Cold launch without network may show retry rather than a usable shop. | Not run |
| P8 | Complete the merchant workflow below, including cancel then confirm on a real change. | Financial figures and approval boundaries match; no change happens merely by reading an action. | Not run |
| P9 | Download invoice and daily report; save/open the files on the phone. | Both PDFs open, show the saved shop appearance and stored amounts; no internal costs on the customer invoice. | Ready after the next staging deploy. Path: Sales history → sale → Download invoice PDF; Reports → Download daily report PDF |
| P10 | Change shop/receipt appearance, photo/category and product details; close/reopen. | Saved values persist; a failed save retains input and does not claim success. | Ready after the next staging deploy. Paths: Today → Shop and Telegram (shop name, language, Receipt appearance); Products → product → Category and photo |
| P11 | Mute Telegram insight and change hour, confirming the dialog. Reopen. | Settings persist; no notification is sent by saving. Leave muted after testing. | Not run |
| P12 | Open review/actions/product destinations from available in-app links, then Back. | Correct shop and destination; unknown targets return to Today. If a real Telegram deep link is unavailable, mark that part Not run; do not send a digest to manufacture one. | Not run |

P6/P11 also have locally tested fixes awaiting staging release; obtain the updated staging build before signing those rows off. P9/P10 are known retained-functionality dependencies, not phone-setup errors. Do not count their backend API checks as merchant UI passes.

## One complete merchant workflow

1. Add three test products: **Tea** price 5,000៛ / cost 3,000៛ / stock 10; **Loss item** price 2,500៛ / cost 3,000៛ / stock 5; **Unknown item** price 5,000៛ / cost blank / stock 5. Setup practice sales must not enter real totals.
2. Sell **2 Tea**, apply **1,000៛ total discount** and record cash. Receipt total **9,000៛**, Tea stock **8**. Add **1,000៛ operating expense**. Estimated profit **2,000៛** (9,000 − 6,000 − 1,000).
3. Sell one **Loss item**. See a **500៛ loss** warning before save. Cancel once, then explicitly choose to sell anyway; use merchant-confirmed KHQR only as a test record. Daily estimated profit becomes **1,500៛**.
4. On Today, inspect the below-cost issue. Propose **3,500៛** selling price. Cancel first: price unchanged. Confirm next: new sale uses 3,500៛, old sale stays 2,500៛. After that new sale, daily estimated profit returns to **2,000៛**.
5. Sell one **Unknown item**. A distinct unknown-cost warning appears. The headline becomes **Profit incomplete**, not a numeric estimate. Review the affected sale, explicitly backfill **3,000៛** for it. Daily estimate becomes **4,000៛**. Do not assume a past-cost fix also sets future catalogue cost.
6. Review the day, confirming sales/expense completeness only after checking the records. Confirmed review persists. Repeat the offline/reconnect test separately; its additional sale changes these totals.

Do not clear or delete test data to “fix” a mismatch. Record the sale/time and stop the affected workflow.

## Repair checks (2026-12-16, branch `fix/mvp-audit-repairs`)

Run these after the branch is deployed to staging. Each one fixes a defect found in the 2026-12-16 audit.

| # | Do this on the phone | Pass | Fail |
|---|---|---|---|
| R-1 | In the bot chat, open the **/** command menu | Only **/app** and **/help** are listed | /profit, /daily, /weekly, /invoice or /stop still listed (the server did not restart with Supabase set) |
| R-2 | Type `/profit`, `/daily`, `/weekly`, `/invoice 1`, `/stop`, `/help`, one at a time | Each reply has a **បើក កម្រៃ** button; it opens Home, Reports, Reports, Sales history, Telegram settings and Home | Any reply asks you to "connect your shop", or `/stop` says reports were stopped |
| R-3 | Open a sale from an earlier day in Sales history | No **Void** button | Void shown (or it fails with a generic error) |
| R-4 | Open one of today's sales, tap **Void**, confirm | Sale shows as voided; totals drop | Error, or the sale stays completed |
| R-5 | Finish onboarding with a new test account | Done screen has no **Invite staff** button | Invite button shown |
| R-6 | Airplane mode, sell one item, open it from Sales history | Invoice **Download PDF** is greyed out with "waiting to sync" | Button active, or tapping shows "PDF failed" |
| R-7 | Turn airplane mode off, wait for "All queued entries synced", tap Download PDF | The PDF downloads | Button stays grey, or download fails |
| R-8 | Telegram Desktop or web.telegram.org: download an invoice PDF | The file downloads | Nothing happens, or an error appears |
| R-9 | Leave Kamrai open (minimised) across midnight Phnom Penh time, then return to it | Reports' PDF panel shows the new date | It still shows yesterday |
| R-10 | Choose report hour 18 in onboarding (test account), then open Settings → Telegram | **18:00** shows selected | No hour selected |

## Notebook capture checks (2026-12-16, branch `feat/capture-to-entries`)

Staging deployment `dde36ac9` (commit `2311121`), with the API key set. C-2 no longer applies (it checked the
"not available right now" reply before the key was set): skip it.
Use the staging bot with your owner test shop. Before C-3, note Home's **Today** sales and expenses.

| # | Do this on the phone | Pass | Fail |
|---|---|---|---|
| C-1 | Send `/help` | The help text mentions sending a photo of a notebook page | No mention |
| C-2 | (Before the API key is set) send any notebook photo | "Not available right now"; nothing else happens | Crash, silence, or entries appear |
| C-3 | Send one clear photo of a notebook page **written in your shop's currency, dated today** | "Reading your page…", then within about a minute a summary (counts, totals) with **Review entries** | No reply after 2 minutes, or a summary of things not on the page |
| C-4 | Tap **Review entries** | The review screen opens with the photo, each row, and "Check" marks on unsure rows; **Save X entries** is disabled until they are checked | Screen fails to open, another shop's page, or Save enabled with unchecked rows |
| C-5 | Tap the photo | It opens large and can be zoomed | Photo missing or broken |
| C-6 | Correct one row (price or name), confirm each "Check" row, delete one row, add one missing expense | Totals update after each change; Save shows the new count | Totals wrong or the count does not change |
| C-7 | Tap **Save X entries**, then confirm | "X entries saved" with counts and totals; a Telegram message "Saved X entries…" with **Open Kamrai** arrives | Error, double counts, or no Telegram message |
| C-8 | Tap **Go to Home** | Today's sales and expenses rose by exactly the saved totals; the sales appear under Recent sales | Figures unchanged or different |
| C-9 | Open Products: the stock of any matched product | Unchanged (imports never change stock) | Stock went down |
| C-10 | Send the **same photo** again | "This page is already saved. It will not be added twice." with what was saved (counts, totals) and **View saved entries** | It is read again or entries double |
| C-11 | Open the old **Review entries** button from C-3 again | The saved view is shown; nothing can be saved twice | Review screen with a Save button |
| C-12 | Send a very blurry photo, then a photo of a blank page | "Too hard to read" with how to retake; then "No sales or expenses found" | Entries invented from either photo |
| C-13 | Send two photos at once (album) | One reply: "one page at a time"; nothing read | Both read, or several replies |
| C-14 | Send a page with a riel row (dollar shop) and open it | That row is marked Incomplete: "This shop records in dollars…" | It saves in riel |

With the bot menu (branch `feat/bot-menu`), tap **📸** first, or tap **Read this page** after sending the photo.

## Bot main menu checks

Branch `feat/bot-menu` (see [BOT_MENU.md](BOT_MENU.md)). Use the staging bot with your owner test shop. Before
M-2, note Home's **Today** figures.

| # | Do this on the phone | Pass | Fail |
|---|---|---|---|
| M-1 | Send `/start` | One message, in Khmer: greeting, your shop name, "ថ្ងៃនេះ: លក់ N ដង · total · ចំណេញ …", 9 buttons in 2 columns and Open Kamrai | English, no figures, or a second message |
| M-2 | Compare the figures with Home | Same number of sales, same total, same profit (or "not available" when Home warns about missing costs) | Any difference |
| M-3 | Tap **💰 ការលក់ថ្ងៃនេះ**, then **⬅️** | The same message changes to today's sales (payments, 5 recent sales), then back to the menu | A new message appears, or wrong figures |
| M-4 | Tap **💰** quickly 3 times | Nothing changes; no extra messages | Duplicate messages |
| M-5 | Tap **📦 ស្តុក** | Low products, out of stock first; tapping a ➕ product opens its screen with **Restock** | Healthy products listed, or the wrong screen |
| M-6 | Tap **📊**, then **សប្តាហ៍នេះ** and **ខែនេះ** | Same message updates; ✓ moves; figures match Reports for the same period | Figures differ from Reports |
| M-7 | Tap **🛒 លក់ថ្មី**, **🧾 ទំនិញ**, **🏪 បើក Kamrai** and each **⚙️** button | New sale, Products, Home, Settings (×2), Telegram reports open | Another screen |
| M-8 | Tap **🌐**, then **English** | The menu redraws in English at once; later screens and capture replies are English; the Mini App opens in English | Mixed languages |
| M-9 | After the bot restarts (any redeploy), send `/menu` | Still English. Switch back to Khmer | Khmer again |
| M-10 | Tap **📸**, then **❌ បោះបង់**, then send a notebook photo | Cancel shows the menu; the photo is **not** read: the bot asks "Read this page?" | The photo is read straight away |
| M-11 | Tap **📸 អានទំព័រនេះ** | "Reading your page…", then the summary with **Review entries** and **🏠 Main Menu** | Nothing, or no Main Menu button |
| M-12 | Tap **📸** in the menu and send a photo | Read straight away | Asks again |
| M-13 | Save the page in the review screen | The "Saved" message shows today's new figures and **🏠 Main Menu** | Old figures, or no button |
| M-14 | From another Telegram account with no shop, send `/start` | Welcome with only Open Kamrai and Language; no figures | Another shop's figures |

## Native Khmer review

Give [KHMER_REVIEW.md](KHMER_REVIEW.md) to a native Khmer retailer/reviewer. Review the exact on-screen wording and generated digest samples; supply corrections by source key. No native approval has been received. The samples are generated locally and are not live Telegram messages.

## Send back this result

```text
Device / Android / Telegram / date:
P1–P12: PASS / FAIL / BLOCKED / NOT RUN (each)
Merchant workflow step and actual vs expected figures:
Offline: count before / queued / after reconnect / after reopen:
PDF and customization results:
Light/dark, keyboard or Back problems:
Khmer reviewer / approved keys / exact corrections:
C-1–C-14: PASS / FAIL / BLOCKED / NOT RUN (each), with screenshots of any FAIL:
```

Omit tokens, Telegram sign-in codes and real merchant information. Final pilot GO requires the failed/blocked gates to clear; an unperformed test remains unperformed.
