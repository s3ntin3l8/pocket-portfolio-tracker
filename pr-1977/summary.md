## Visual check

427 shots (184 scenes) compared: **9 changed** in 6 scene(s), 0 new, 0 removed, 418 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `income-by-instrument` | changed 1 of 1 | desktop: 384 px, area 618×33 at 75,798 (1.6% of the shot), in `div.flex in region "Payment calendar"` |
| `income-pay-received` | changed 2 of 4 | desktop: 1440–1532 px, area 203×729 at 145,127 (11.4% of the shot), in `div.grid` |
| `income-pay-upcoming` | changed 1 of 2 | desktop: 324 px, area 617×33 at 76,798 (1.6% of the shot), in `div.flex in region "Payment calendar"` |
| `income-tablet` | changed 1 of 2 | w768: 180 px, area 421×9 at 75,1003 (0.5% of the shot), in `button "MI Microsoft — 1 payment" (button.inline-flex)` |
| `income` | changed 2 of 4 | desktop: 384–396 px, area 618×33 at 75,798 (1.6% of the shot), in `div.flex in region "Payment calendar"` |
| `tax-final-id-income` | changed 2 of 2 | desktop: 1216 px, area 1310×73 at 66,176 (10.5% of the shot), in `row "BBCA Dividend · 10% IDR 264,000 IDR 26,…" (tr.border-t)`<br>phone: 632 px, area 283×148 at 55,217 (12.7% of the shot), in `row "BBCA Dividend · 10% Gross IDR 264,000 T…" (tr.border-t)` |

**Text changes**

`income-by-instrument`:

```diff
- button "Vanguard S&P 500 — 1 payment"
+ button "Vanguard S&P 500 — 1 payment"
- button "Bank Rakyat Indonesia — 1 payment"
- button "Microsoft — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
+ button "Microsoft — 1 payment"
- /url: /en/instruments/81aca5be-ddbe-469f-8e22-35f24fb3780a
+ /url: /en/instruments/f1f0f8d7-86f9-47b6-97e7-0ac2694abe15
- /url: /en/instruments/3e2939d5-6168-404d-b6cc-1b997b233edc
+ /url: /en/instruments/ff8541af-b48c-40db-bfe0-ccd742e1d2c8
- /url: /en/instruments/dafc1b42-172e-43c1-b4e3-f927563801ba
+ /url: /en/instruments/175fe1b3-652e-48ae-b581-26d1a2c146ab
… 36 more changed line(s)
```

`income-pay-received`:

```diff
- /url: /en/transactions/90e6d40d-f8f1-4db6-a421-1f2915a54e42/edit
+ /url: /en/transactions/b5f0a1af-8344-4222-8c6d-05519730ffbd/edit
```

`income-tablet`:

```diff
- button "Vanguard S&P 500 — 1 payment"
+ button "Vanguard S&P 500 — 1 payment"
- button "Bank Rakyat Indonesia — 1 payment"
- button "Microsoft — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
+ button "Microsoft — 1 payment"
- /url: /en/income?pay=c-1db65e6f-447e-4cef-9a0e-1398ffab2815-2026-10-30
+ /url: /en/income?pay=c-15de7c85-43f4-4f62-8ad6-057fbdaa8223-2026-10-30
- /url: /en/income?pay=c-ac89316e-5aea-4578-b885-64b916835416-2026-10-30
+ /url: /en/income?pay=c-b2460641-36a0-4c30-a45f-0f9c26955874-2026-10-30
- /url: /en/income?pay=c-53d3eb8e-177d-42e6-a732-4805e5450f23-2026-10-30
+ /url: /en/income?pay=c-bc6ccaf3-e291-494c-93b0-07de756aaa3f-2026-10-30
… 42 more changed line(s)
```

`income`:

```diff
- button "Vanguard S&P 500 — 1 payment"
+ button "Vanguard S&P 500 — 1 payment"
- button "Bank Rakyat Indonesia — 1 payment"
- button "Microsoft — 1 payment"
+ button "Bank Rakyat Indonesia — 1 payment"
+ button "Microsoft — 1 payment"
- /url: /en/instruments/81aca5be-ddbe-469f-8e22-35f24fb3780a
+ /url: /en/instruments/f1f0f8d7-86f9-47b6-97e7-0ac2694abe15
- /url: /en/instruments/3e2939d5-6168-404d-b6cc-1b997b233edc
+ /url: /en/instruments/ff8541af-b48c-40db-bfe0-ccd742e1d2c8
- /url: /en/instruments/dafc1b42-172e-43c1-b4e3-f927563801ba
+ /url: /en/instruments/175fe1b3-652e-48ae-b581-26d1a2c146ab
… 42 more changed line(s)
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
