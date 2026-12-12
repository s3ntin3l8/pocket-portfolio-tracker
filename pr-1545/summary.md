## Visual check

612 shots (171 scenes) compared: **12 changed** in 4 scene(s), 0 new, 0 removed, 600 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `admin-id` | changed 2 of 4 | desktop: 690–705 px, area 859×283 at 329,537 (18.8% of the shot), in `div.relative in region "Pekerjaan latar belakang"` |
| `admin` | changed 2 of 4 | desktop: 788–810 px, area 939×313 at 249,499 (22.7% of the shot), in `div.relative in region "Background jobs"` |
| `instrument-id` | changed 4 of 4 | desktop: 1195–1228 px, area 882×766 at 442,134 (52.1% of the shot), in `span.tabular in region "Riwayat harga"`<br>phone: 778–787 px, area 207×44 at 31,564 (2.8% of the shot), in `span.tabular in region "Riwayat harga"` |
| `instrument` | changed 4 of 4 | desktop: 1077–1122 px, area 316×766 at 447,134 (18.7% of the shot), in `span.tabular in region "Price history"`<br>phone: 647–729 px, area 206×21 at 144,564 (1.3% of the shot), in `span.tabular in region "Price history"` |

**Text changes**

`admin-id`:

```diff
- list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.17 sampai 22.17":
+ list "Jalan terakhir dan berikutnya tiap pekerjaan, dari kemarin 10.16 sampai 22.16":
```

`admin`:

```diff
- list "Last and next run of each job, from yesterday 10:17 to 22:17":
+ list "Last and next run of each job, from yesterday 10:16 to 22:16":
```

`instrument-id` (desktop dark, desktop light):

```diff
- paragraph: Harga terakhir US$441,83 +US$0,23 · +0,05% hari ini
+ paragraph: Harga terakhir US$440,43 -US$1,17 · -0,26% hari ini
- paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$441,83, Terendah: US$352,83, Tertinggi:…
- paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,61% perubahan harga"
+ paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$440,43, Terendah: US$352,83, Tertinggi:…
+ paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,90% perubahan harga"
- definition: US$3,28 T
+ definition: US$3,27 T
- definition: 23,06
+ definition: 22,99
- definition: 18,24
+ definition: 18,2
… 16 more changed line(s)
```

`instrument-id` (phone dark, phone light):

```diff
- paragraph: Harga terakhir US$442,00 +US$0,40 · +0,09% hari ini
+ paragraph: Harga terakhir US$440,40 -US$1,20 · -0,27% hari ini
- paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$442,00, Terendah: US$352,83, Tertinggi:…
- paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,58% perubahan harga"
+ paragraph: "Riwayat harga: Ringkasan deret — Pertama: US$483,47, Terakhir: US$440,40, Terendah: US$352,83, Tertinggi:…
+ paragraph: "Rentang 1T: US$352,83 – US$555,80 · -8,91% perubahan harga"
- definition: US$3,28 T
+ definition: US$3,27 T
- definition: 23,06
+ definition: 22,99
- definition: 18,24
+ definition: 18,2
… 2 more changed line(s)
```

`instrument` (desktop dark, desktop light):

```diff
- paragraph: Last price $441.86 +$0.26 · +0.06% today
+ paragraph: Last price $440.41 -$1.19 · -0.27% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.86, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.61% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $440.41, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.91% price change"
- definition: $3.28T
+ definition: $3.27T
- definition: "23.06"
+ definition: "22.99"
- definition: "18.24"
+ definition: "18.2"
… 16 more changed line(s)
```

`instrument` (phone dark):

```diff
- paragraph: Last price $441.86 +$0.26 · +0.06% today
+ paragraph: Last price $440.41 -$1.19 · -0.27% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.86, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.61% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $440.41, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.91% price change"
- definition: $3.28T
+ definition: $3.27T
- definition: "23.06"
+ definition: "22.99"
- definition: "18.24"
+ definition: "18.2"
… 2 more changed line(s)
```

`instrument` (phone light):

```diff
- paragraph: Last price $441.83 +$0.23 · +0.05% today
+ paragraph: Last price $440.43 -$1.17 · -0.26% today
- paragraph: "Price history: Series summary — First: $483.47, Last: $441.83, Lowest: $352.83, Highest: $555.80."
- paragraph: "Range 1Y: $352.83 – $555.80 · -8.61% price change"
+ paragraph: "Price history: Series summary — First: $483.47, Last: $440.43, Lowest: $352.83, Highest: $555.80."
+ paragraph: "Range 1Y: $352.83 – $555.80 · -8.90% price change"
- definition: $3.28T
+ definition: $3.27T
- definition: "23.06"
+ definition: "22.99"
- definition: "18.24"
+ definition: "18.2"
… 2 more changed line(s)
```
