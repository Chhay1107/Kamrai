# Voice benchmark — recording script

Purpose: collect real recordings to run `npm run benchmark:voice` (ship target: 90% correct or one-tap fix).
Khmer wording is developer-written; have a native speaker check it. Items below use the sample catalog (`samples/voice/catalog.json`). If you record in a real shop, replace the items with that shop's own and keep `catalog.json` and `expected.csv` in step.

## Who and how many
- **5 or more owners/staff**, mixed ages and voices. Each reads all 20 lines (about 10 minutes).
- Ideally **half in the real shop** (street noise, fan, customers) and half somewhere quiet.
- Use their **own phone**, held at normal distance, the way they would really send a voice message.

## Instructions for the reader (read these out)
1. Say each line once, naturally, like talking to a helper. Do not slow down or shout.
2. If you stumble, record that line again. Do not edit.
3. One recording per line. Wait a second before you speak and after you stop.
4. Do not say prices. Say only the items, how many, and cash or scan.

## File naming
`<speaker>_<line>.ogg` (or `.m4a`/`.mp3`), for example `a_r01.ogg`, `b_r01.ogg`.
Per speaker, copy the rows of `expected.csv` below with the file column prefixed (`a_r01`, `a_r02`, ...).
Optionally add `<file>.txt` with exactly what was said, so the benchmark can also report word accuracy.

## The 20 lines

Cash = សាច់ប្រាក់, KHQR = ស្កេន. A blank payment means the speaker does not say one.

### Khmer (12)
| Line | Say | Expected |
|---|---|---|
| r01 | កាហ្វេទឹកកក ពីរ សាច់ប្រាក់ | Iced Coffee ×2, cash |
| r02 | ក្រូសង់ បី ស្កេន | Croissant ×3, khqr |
| r03 | ទឹកដប មួយ សាច់ប្រាក់ | Bottled Water ×1, cash |
| r04 | គុយទាវ ពីរ ស្កេន | Noodle Soup ×2, khqr |
| r05 | បាយឆា មួយ សាច់ប្រាក់ | Fried Rice ×1, cash |
| r06 | កាហ្វេទឹកកក មួយ ក្រូសង់ មួយ សាច់ប្រាក់ | Iced Coffee ×1, Croissant ×1, cash |
| r07 | ទឹកដប បី គុយទាវ មួយ ស្កេន | Bottled Water ×3, Noodle Soup ×1, khqr |
| r08 | បាយឆា ពីរ ទឹកដប ពីរ សាច់ប្រាក់ | Fried Rice ×2, Bottled Water ×2, cash |
| r09 | គុយទាវ បួន | Noodle Soup ×4, no payment |
| r10 | កាហ្វេទឹកកក ប្រាំ ក្រូសង់ ពីរ ស្កេន | Iced Coffee ×5, Croissant ×2, khqr |
| r11 | កាហ្វេទឹកកក ២ ទឹកដប ១ សាច់ប្រាក់ | Iced Coffee ×2, Bottled Water ×1, cash |
| r12 | ក្រូសង់ ១ គុយទាវ ១ បាយឆា ១ ស្កេន | Croissant ×1, Noodle Soup ×1, Fried Rice ×1, khqr |

### English (4)
| Line | Say | Expected |
|---|---|---|
| r13 | Two iced coffee, cash | Iced Coffee ×2, cash |
| r14 | One croissant and one bottled water, KHQR | Croissant ×1, Bottled Water ×1, khqr |
| r15 | Three noodle soup, cash | Noodle Soup ×3, cash |
| r16 | Four fried rice and one iced coffee | Fried Rice ×4, Iced Coffee ×1, no payment |

### Mixed Khmer and English (4)
| Line | Say | Expected |
|---|---|---|
| r17 | iced coffee ពីរ cash | Iced Coffee ×2, cash |
| r18 | ក្រូសង់ two ស្កេន | Croissant ×2, khqr |
| r19 | water បី noodle soup មួយ | Bottled Water ×3, Noodle Soup ×1, no payment |
| r20 | fried rice មួយ coffee មួយ khqr | Fried Rice ×1, Iced Coffee ×1, khqr |

## `expected.csv` for one speaker (replace `a_` with the speaker's prefix)
```csv
file,item,qty,payment
a_r01,Iced Coffee,2,cash
a_r02,Croissant,3,khqr
a_r03,Bottled Water,1,cash
a_r04,Noodle Soup,2,khqr
a_r05,Fried Rice,1,cash
a_r06,Iced Coffee,1,cash
a_r06,Croissant,1,cash
a_r07,Bottled Water,3,khqr
a_r07,Noodle Soup,1,khqr
a_r08,Fried Rice,2,cash
a_r08,Bottled Water,2,cash
a_r09,Noodle Soup,4,
a_r10,Iced Coffee,5,khqr
a_r10,Croissant,2,khqr
a_r11,Iced Coffee,2,cash
a_r11,Bottled Water,1,cash
a_r12,Croissant,1,khqr
a_r12,Noodle Soup,1,khqr
a_r12,Fried Rice,1,khqr
a_r13,Iced Coffee,2,cash
a_r14,Croissant,1,khqr
a_r14,Bottled Water,1,khqr
a_r15,Noodle Soup,3,cash
a_r16,Fried Rice,4,
a_r16,Iced Coffee,1,
a_r17,Iced Coffee,2,cash
a_r18,Croissant,2,khqr
a_r19,Bottled Water,3,
a_r19,Noodle Soup,1,
a_r20,Fried Rice,1,khqr
a_r20,Iced Coffee,1,khqr
```

## Run it
```bash
npm run benchmark:voice -- --dir path/to/recordings --providers elevenlabs,whisper
```
Read the Khmer lines (r01–r12) separately from English (r13–r16) in the results: a pass overall can hide a Khmer failure.
