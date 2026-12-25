## Visual check

622 shots (175 scenes) compared: **5 changed** in 2 scene(s), 7 new, 8 removed, 602 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `admin-id` | changed 3 of 4 | desktop: 218–32614 px, area 1351×633 at 43,267 (66% of the shot), in `span.absolute in region "Pekerjaan latar belakang"` / `list "Jalan terakhir dan berikutnya tiap peke…" (ul.grid)`<br>phone: 8213 px, area 325×454 at 31,325 (44.8% of the shot), in `list (ul.grid) in region "Perlu perhatian"` |
| `admin` | changed 2 of 4 | desktop: 197–201 px, area 725×283 at 439,499 (15.8% of the shot), in `span.absolute in region "Background jobs"` |
| `settings-assistant` | new 3 of 4 |  |
| `settings-investing` | new 2 of 3, removed 1 of 3 |  |
| `settings-maintenance` | new 1 of 3 |  |
| `settings` | new 1 of 4 |  |
| `settings-id` | removed 3 of 4 |  |
| `settings-preferences-id` | removed 3 of 4 |  |
| `settings-preferences` | removed 1 of 4 |  |

**Text changes**

`admin-id` (desktop dark):

```diff
- text: /tmp/pocket-demo-gBNTJK/storage
+ text: /tmp/pocket-demo-masked/storage
```

`admin-id` (desktop light):

```diff
- listitem:
- group: "1 jenis transaksi Trade Republic belum terpetakan Akun: demo@pocket.invalid"
```

`admin-id` (phone dark):

```diff
+ listitem:
+ group: "1 jenis transaksi Trade Republic belum terpetakan Akun: demo@pocket.invalid"
```
