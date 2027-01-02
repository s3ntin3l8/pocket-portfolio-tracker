## Visual check

427 shots (184 scenes) compared: **9 changed** in 6 scene(s), 0 new, 0 removed, 418 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `activity-detail-from-link` | same | axe `page-has-heading-one` fixed (1 nodes) (desktop dark) |
| `income-by-instrument` | changed 1 of 1 | desktop: 72 px, area 32×8 at 661,799 (0% of the shot), in `button "BC Bank Central Asia — 1 payment" (button.inline-flex)` |
| `income-pay-received` | changed 2 of 4 | desktop: 206–210 px, area 20×69 at 198,728 (0.1% of the shot), in `span.truncate in button "May 8 BB BBCA Dividend 1,100 IDR 240 ID…"` |
| `income-pay-upcoming` | changed 1 of 2 | desktop: 58 px, area 32×8 at 661,799 (0% of the shot), in `button "BC Bank Central Asia — 1 payment" (button.inline-flex)` |
| `income-tablet` | changed 1 of 2 | w768: 90 px, area 16×9 at 480,1003 (0% of the shot), in `button "BC Bank Central Asia — 1 payment" (button.inline-flex)` |
| `income` | changed 2 of 4 | desktop: 68–72 px, area 32×8 at 661,799 (0% of the shot), in `button "BC Bank Central Asia — 1 payment" (button.inline-flex)` |
| `tax-final-id-income` | changed 2 of 2 | desktop: 1216 px, area 1310×73 at 66,176 (10.5% of the shot), in `row "BBCA Dividend · 10% IDR 264,000 IDR 26,…" (tr.border-t)`<br>phone: 632 px, area 283×148 at 55,69 (12.7% of the shot), in `row "BBCA Dividend · 10% Gross IDR 264,000 T…" (tr.border-t)` |

**Text changes**

`income-by-instrument`:

```diff
- button "Bank Rakyat Indonesia — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
- /url: /en/instruments/b4844fac-67d5-4c8c-87d1-1f805d385b79
+ /url: /en/instruments/1be3689f-7bde-4de1-832a-0dc74952d392
- /url: /en/instruments/9a66be2a-2837-4102-b3e1-b117898daf63
+ /url: /en/instruments/61dd98a4-02c3-4493-8ab8-4ec8b94ca790
- /url: /en/instruments/2dd5099e-77cc-4805-aadf-1093699fcd25
+ /url: /en/instruments/8bcc6e4a-cce8-48b6-9e7d-f58e24bea93c
- /url: /en/instruments/fd63ad57-d4c5-465c-b034-6890cde70918
+ /url: /en/instruments/816633e1-c067-4ee0-8e17-55177ff8c19f
- /url: /en/instruments/76cd14ad-1ea2-48c5-a048-1054442fbe10
+ /url: /en/instruments/3f50333b-eebb-4c46-99d2-bd15df056387
… 22 more changed line(s)
```

`income-pay-received`:

```diff
- /url: /en/transactions/8b784ec7-e775-43fc-ae8b-e5022fa24533/edit
+ /url: /en/transactions/60b85e2f-d9b0-4539-be17-bdbbc3810f3e/edit
```

`income-tablet`:

```diff
- button "Bank Rakyat Indonesia — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
- /url: /en/income?pay=c-470caa80-af9f-46bd-b74d-8ecfaeb5a4f4-2026-10-30
+ /url: /en/income?pay=c-0fb82763-aa10-4898-adc0-0b06f16d65d8-2026-10-30
- /url: /en/income?pay=c-906267f5-a2f2-4ecd-94d3-cc8b63543c01-2026-10-30
+ /url: /en/income?pay=c-81c7f0d9-36ca-42c3-a3b0-0d1c717d6251-2026-10-30
- /url: /en/income?pay=c-b44a19d6-ba5d-4c40-aa88-037c8ffd0984-2026-10-30
+ /url: /en/income?pay=c-8f0ef2b6-1def-42c3-9c8c-f33703326512-2026-10-30
- /url: /en/income?pay=c-fd63ad57-d4c5-465c-b034-6890cde70918-2026-10-30
+ /url: /en/income?pay=c-816633e1-c067-4ee0-8e17-55177ff8c19f-2026-10-30
- /url: /en/income?pay=c-76cd14ad-1ea2-48c5-a048-1054442fbe10-2026-11-07
+ /url: /en/income?pay=c-3f50333b-eebb-4c46-99d2-bd15df056387-2026-11-07
… 22 more changed line(s)
```

`income`:

```diff
- button "Bank Rakyat Indonesia — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
- /url: /en/instruments/b4844fac-67d5-4c8c-87d1-1f805d385b79
+ /url: /en/instruments/1be3689f-7bde-4de1-832a-0dc74952d392
- /url: /en/instruments/9a66be2a-2837-4102-b3e1-b117898daf63
+ /url: /en/instruments/61dd98a4-02c3-4493-8ab8-4ec8b94ca790
- /url: /en/instruments/2dd5099e-77cc-4805-aadf-1093699fcd25
+ /url: /en/instruments/8bcc6e4a-cce8-48b6-9e7d-f58e24bea93c
- /url: /en/instruments/fd63ad57-d4c5-465c-b034-6890cde70918
+ /url: /en/instruments/816633e1-c067-4ee0-8e17-55177ff8c19f
- /url: /en/instruments/76cd14ad-1ea2-48c5-a048-1054442fbe10
+ /url: /en/instruments/3f50333b-eebb-4c46-99d2-bd15df056387
… 22 more changed line(s)
```

`tax-final-id-income` (desktop dark):

```diff
- row "BBRI Dividend · 10% IDR 120,000 IDR 12,000 you pay IDR 108,000":
- rowheader "BBRI"
- cell "Dividend · 10%"
- cell "IDR 120,000"
- cell "IDR 12,000 you pay"
- cell "IDR 108,000"
+ row "BBRI Dividend · 10% IDR 120,000 IDR 12,000 you pay IDR 108,000":
+ rowheader "BBRI"
+ cell "Dividend · 10%"
+ cell "IDR 120,000"
+ cell "IDR 12,000 you pay"
+ cell "IDR 108,000"
```

`tax-final-id-income` (phone dark):

```diff
- row "BBRI Dividend · 10% Gross IDR 120,000 Tax IDR 12,000 · you pay IDR 108,000":
- rowheader "BBRI"
- cell "Dividend · 10%"
- cell "Gross IDR 120,000"
- cell "Tax IDR 12,000 · you pay"
- cell "IDR 108,000"
+ row "BBRI Dividend · 10% Gross IDR 120,000 Tax IDR 12,000 · you pay IDR 108,000":
+ rowheader "BBRI"
+ cell "Dividend · 10%"
+ cell "Gross IDR 120,000"
+ cell "Tax IDR 12,000 · you pay"
+ cell "IDR 108,000"
```
