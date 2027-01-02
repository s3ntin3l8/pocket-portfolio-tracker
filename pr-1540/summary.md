## Visual check

604 shots (169 scenes) compared: **14 changed** in 5 scene(s), 0 new, 1 removed, 589 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `admin-id` | changed 2 of 4 | desktop: 2331–2359 px, area 940×313 at 248,537 (22.7% of the shot), in `div.relative in region "Pekerjaan latar belakang"` |
| `admin-jobs-all` | changed 2 of 2 | desktop: 51–52 px, area 166×423 at 676,140 (5.4% of the shot), in `list "Last and next run of each job, from yes…" (ul.grid)` |
| `admin` | changed 2 of 4 | desktop: 2148–2179 px, area 940×314 at 248,498 (22.8% of the shot), in `div.relative in region "Background jobs"` |
| `instrument-id` | changed 4 of 4 | desktop: 5263–5520 px, area 886×766 at 442,134 (52.4% of the shot), in `path#recharts-area-_r_o_ in region "Riwayat harga"` / `path#recharts-area-_r_1d_ in region "Riwayat harga"`<br>phone: 813–821 px, area 292×189 at 60,564 (16.8% of the shot), in `p.flex in region "Riwayat harga"` |
| `instrument` | changed 4 of 4 | desktop: 5218–5439 px, area 894×766 at 447,134 (52.8% of the shot), in `path#recharts-area-_r_1e_ in region "Price history"` / `path#recharts-area-_r_o_ in region "Price history"`<br>phone: 726–736 px, area 283×169 at 69,563 (14.5% of the shot), in `p.flex in region "Price history"` |
| `settings-preferences` | removed 1 of 4 |  |

**Text changes**

`admin-id`:

```diff
- list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.16 sampai 22.16":
+ list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.20 sampai 22.20":
```

`admin-jobs-all`:

```diff
- list "Last and next run of each job, from yesterday 10:16 to 22:16":
+ list "Last and next run of each job, from yesterday 10:20 to 22:20":
- text: every 5 min · not running Never ran Next 10:20
+ text: every 5 min · not running Never ran Next 10:25
```

`admin`:

```diff
- list "Last and next run of each job, from yesterday 10:16 to 22:16":
+ list "Last and next run of each job, from yesterday 10:19 to 22:19":
```

`instrument-id` (desktop dark, desktop light):

```diff
- paragraph: Harga terakhir US$441,60 -US$16,29 · -3,56% hari ini
+ paragraph: Harga terakhir US$439,48 -US$2,12 · -0,48% hari ini
- paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$441,60, Terendah: US$352,83, Tertinggi:…
- paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,66% perubahan harga"
+ paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$439,48, Terendah: US$352,83, Tertinggi:…
+ paragraph: "Rentang 1T: US$352,83 – US$555,80 · -9,10% perubahan harga"
- definition: US$3,28 T
+ definition: US$3,26 T
- definition: 23,05
+ definition: 22,93
- definition: 18,23
+ definition: 18,13
… 20 more changed line(s)
```

`instrument-id` (phone dark, phone light):

```diff
- paragraph: Harga terakhir US$441,60 -US$16,29 · -3,56% hari ini
+ paragraph: Harga terakhir US$439,42 -US$2,18 · -0,49% hari ini
- paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$441,60, Terendah: US$352,83, Tertinggi:…
- paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,66% perubahan harga"
+ paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$439,42, Terendah: US$352,83, Tertinggi:…
+ paragraph: "Rentang 1T: US$352,83 – US$555,80 · -9,11% perubahan harga"
- definition: US$3,28 T
+ definition: US$3,26 T
- definition: 23,05
+ definition: 22,93
- definition: 18,23
+ definition: 18,13
… 6 more changed line(s)
```

`instrument` (desktop dark, desktop light):

```diff
- paragraph: Last price $441.60 -$16.29 · -3.56% today
+ paragraph: Last price $439.27 -$2.33 · -0.53% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.60, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.66% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $439.27, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -9.14% price change"
- definition: $3.28T
+ definition: $3.26T
- definition: "23.05"
+ definition: "22.93"
- definition: "18.23"
+ definition: "18.13"
… 20 more changed line(s)
```

`instrument` (phone dark):

```diff
- paragraph: Last price $441.60 -$16.29 · -3.56% today
+ paragraph: Last price $439.27 -$2.33 · -0.53% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.60, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.66% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $439.27, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -9.14% price change"
- definition: $3.28T
+ definition: $3.26T
- definition: "23.05"
+ definition: "22.93"
- definition: "18.23"
+ definition: "18.13"
… 6 more changed line(s)
```

`instrument` (phone light):

```diff
- paragraph: Last price $441.60 -$16.29 · -3.56% today
+ paragraph: Last price $439.48 -$2.12 · -0.48% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.60, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.66% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $439.48, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -9.10% price change"
- definition: $3.28T
+ definition: $3.26T
- definition: "23.05"
+ definition: "22.93"
- definition: "18.23"
+ definition: "18.13"
… 6 more changed line(s)
```
