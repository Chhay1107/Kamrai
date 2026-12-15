# Kamrai usability test — Maze plan (prototype stage)

Prototype: Figma file `gnuiGiCMddNlwjdFmupIX7`, page **Kamrai · Maze prototype**, flow **Kamrai usability test** (starts on `01 Today`).
29 screens, Khmer, 360 × 788 (Android phone with the mini-app header). Each screen is editable Figma layers: Noto Sans Khmer text, vector icons and frames. They were converted from the redesigned app (P0 + P1) running with fictional shop data, so they match what we built. Tap areas are transparent rectangles named `tap → …`, `nav → …` and `back` above each screen; if you move a button, move its tap area with it.

## Set up in Maze
1. Figma → **Share** → set link access to *Anyone with the link · can view* (Maze cannot import a private file).
2. Press ▶ on the flow **Kamrai usability test** → **Share prototype** → copy the link.
3. Maze → new maze → add a **Mission** block → paste the link. Maze imports all 29 screens. Choose a **mobile** device.
4. For every mission: start screen `01 Today`. Add the expected paths below. Add both paths for Mission 3.
5. Run a pilot with 1–2 people before sending the link out. Then send it to 5–8 shop owners per round (Telegram works well).

## Missions

| # | Mission (Khmer, shown to tester) | English | Expected path (frame names) |
|---|---|---|---|
| 1 | អតិថិជនម្នាក់ទិញ កាហ្វេទឹកដោះគោទឹកកក ១ និង ទឹកសុទ្ធ ១។ គាត់បង់ជាសាច់ប្រាក់។ សូមកត់ត្រាការលក់នេះ។ | A customer buys 1 iced milk coffee and 1 water and pays cash. Record the sale. | 01 → 02 → 03 → 04 → 05 → 06 → **07 Sale complete** |
| 2 | (Open question with an image of `01 Today`) តើថ្ងៃនេះហាងចំណេញប៉ុន្មាន? ហេតុអ្វីបានជាកម្មវិធីបង្ហាញដូច្នេះ? | How much profit did the shop make today? Why does the app show it this way? | Pass: says profit is not complete yet because one product (bread) has no cost |
| 3 | នំបុ័ងសាច់ មិនទាន់មានថ្លៃដើមនៅក្នុងកម្មវិធីទេ។ អ្នកទិញវាមកក្នុងតម្លៃ ២,០០០ រៀល ក្នុងមួយ។ សូមបញ្ចូលថ្លៃដើមនេះ។ | Meat bread has no cost in the app yet. You buy it for 2,000 riel each. Add this cost. | A: 01 → 08 → (09) → 10 → 11 → 12 → **13 Bread · cost saved** · B: 01 → 26 → 27 → 28 → **29 Today · cost saved** |
| 4 | ទឹកសុទ្ធជិតអស់ហើយ។ អ្នកទើបទិញទឹកសុទ្ធ ២៤ ដប អស់ ១២,០០០ រៀល។ សូមបញ្ចូលស្តុកនេះ។ | Water is running low. You bought 24 bottles for 12,000 riel in total. Add them to stock. | 01 → 08 → (14) → 15 → 16 → 17 → 18 → **19 Water · restocked** |
| 5 | តើក្នុង ៧ ថ្ងៃចុងក្រោយ អ្នកលក់បានប៉ុន្មាន? | How much did you sell in the last 7 days? | 01 → 20 → **21 Reports · 7 days**, then ask for the amount (answer: 176,500 ៛) |
| 6 | សូមប្ដូរពណ៌វិក្កយបត្ររបស់អ្នកទៅពណ៌ខៀវ ហើយរក្សាទុក។ | Change your receipt colour to blue and save it. | 01 → 22 → 23 → 24 → **25 Shop · receipt saved** |

After each mission, ask: **តើកិច្ចការនេះងាយ ឬពិបាក?** (1 = very hard … 7 = very easy).

Extra questions:
- After mission 3: បន្ទាប់ពីរក្សាទុក តើអ្នកគិតថានំបុ័ងដែលបានលក់រួចហើយ នឹងមានអ្វីកើតឡើង? *(What happens to bread you already sold?)* This checks whether testers understand the difference between future and past costs.
- After mission 5: តើទំនិញមួយណាធ្វើឱ្យអ្នកចំណេញច្រើនជាងគេ? *(Which product earns you the most?)* Answer: iced milk coffee.
- At the end: តើអ្វីដែលពិបាកយល់ជាងគេ? · តើអ្នកនឹងប្រើកម្មវិធីនេះនៅហាងរបស់អ្នកទេ? ហេតុអ្វី?

**Ask a native speaker to check the Khmer wording before launch.**

## What to watch
- **Mission success** and **time per mission**: is checkout (mission 1) fast enough for a busy counter?
- **Misclicks and heatmaps**: only the mission paths and the bottom nav are clickable. A cluster of taps elsewhere means testers expected something there.
- **Mission 3, path A vs B**: do testers use the Today warning card or go through Products?
- **Mission 2 answers**: do testers trust a profit figure that says it is not complete, or are they confused by it?

## Prototype limits (tell testers in the welcome screen)
- Typing is simulated. Tapping a field fills in the amount from the mission.
- In mission 1, coffee must be added before water. Tapping water first counts as a misclick.
- The shop, products and figures are made up. The date is fixed at Saturday 12 December.
- The top bar stands in for Telegram's header. Back (‹) works on every screen except the five tab screens.
- Scrolling works on long screens. The scroll position may reset after a field is filled.
