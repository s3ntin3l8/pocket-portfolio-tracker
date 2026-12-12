## Visual check

612 shots (171 scenes) compared: **12 changed** in 4 scene(s), 0 new, 0 removed, 600 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `admin-id` | changed 2 of 4 | desktop: 408–417 px, area 847×223 at 260,537 (14.6% of the shot), in `div.relative in region "Pekerjaan latar belakang"` |
| `admin` | changed 2 of 4 | desktop: 407–417 px, area 890×253 at 260,499 (17.4% of the shot), in `div.relative in region "Background jobs"` |
| `instrument-id` | changed 4 of 4 | desktop: 428–459 px, area 173×343 at 615,134 (4.6% of the shot), in `span.tabular in region "Riwayat harga"`<br>phone: 37–38 px, area 7×9 at 131,597 (0% of the shot), in `span.tabular in region "Riwayat harga"` |
| `instrument` | changed 4 of 4 | desktop: 312–329 px, area 133×343 at 580,134 (3.5% of the shot), in `span.tabular in region "Price history"`<br>phone: 190–247 px, area 155×19 at 145,564 (0.9% of the shot), in `span.tabular in region "Price history"` |

**Text changes**

`admin-id`:

```diff
- list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.18 sampai 22.18":
+ list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.17 sampai 22.17":
```

`admin`:

```diff
- list "Last and next run of each job, from yesterday 10:18 to 22:18":
+ list "Last and next run of each job, from yesterday 10:17 to 22:17":
```

`instrument-id` (desktop dark, desktop light):

```diff
- paragraph: Harga terakhir US$441,77 +US$0,17 · +0,04% hari ini
+ paragraph: Harga terakhir US$442,00 +US$0,40 · +0,09% hari ini
- paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$441,77, Terendah: US$352,83, Tertinggi:…
- paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,63% perubahan harga"
+ paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$442,00, Terendah: US$352,83, Tertinggi:…
+ paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,58% perubahan harga"
- definition: 23,05
+ definition: 23,06
- definition: 18,25
+ definition: 18,26
- definition: 7.571.610
+ definition: 8.555.468
… 14 more changed line(s)
```

`instrument-id` (phone dark, phone light):

```diff
- paragraph: Harga terakhir US$441,89 +US$0,29 · +0,07% hari ini
+ paragraph: Harga terakhir US$441,89 +US$0,29 · +0,06% hari ini
- definition: 23,05
+ definition: 23,06
- definition: 18,25
+ definition: 18,26
- definition: 7.571.610
+ definition: 8.555.468
```

`instrument` (desktop dark, desktop light):

```diff
- paragraph: Last price $441.71 +$0.11 · +0.02% today
+ paragraph: Last price $441.85 +$0.25 · +0.06% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.71, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.64% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $441.85, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.61% price change"
- definition: "23.05"
+ definition: "23.06"
- definition: "18.25"
+ definition: "18.26"
- definition: 7,571,610
+ definition: 8,555,468
… 14 more changed line(s)
```

`instrument` (phone dark):

```diff
- paragraph: Last price $441.71 +$0.11 · +0.02% today
+ paragraph: Last price $441.85 +$0.25 · +0.06% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.71, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.64% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $441.85, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.61% price change"
- definition: "23.05"
+ definition: "23.06"
- definition: "18.25"
+ definition: "18.26"
- definition: 7,571,610
+ definition: 8,555,468
```

`instrument` (phone light):

```diff
- paragraph: Last price $441.77 +$0.17 · +0.04% today
+ paragraph: Last price $442.00 +$0.40 · +0.09% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.77, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.63% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $442.00, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.58% price change"
- definition: "23.05"
+ definition: "23.06"
- definition: "18.25"
+ definition: "18.26"
- definition: 7,571,610
+ definition: 8,555,468
```
