## Visual check

265 shots (70 scenes) compared: **6 changed** in 2 scene(s), 10 new, 9 removed, 240 identical.

> **Health gate: 9 shot(s) with new findings** (0 new console error(s), 9 new or increased serious/critical axe rule(s)): `assistant-answer.desktop.dark.png`, `assistant-attachment.desktop.dark.png`, `assistant-history-off.desktop.dark.png`, `assistant-wide.wide.light.png`, `holdings-map-person.phone.dark.png`, `holdings-map-pinned.desktop.light.png`, `holdings.phone.light.png`, `instrument-bond.phone.dark.png`, `settings-connections.phone.light.png`. `--fail-on-health` fails on these.

| Scene | Result | Where and what |
| --- | --- | --- |
| `assistant-answer` | new 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (desktop dark) |
| `assistant-attachment` | new 1 of 4, removed 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (desktop dark) |
| `assistant-history-off` | new 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (desktop dark) |
| `assistant-wide` | new 1 of 2 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (wide light) |
| `holdings-map-person` | new 1 of 4, removed 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (phone dark) |
| `holdings-map-pinned` | new 1 of 2 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (desktop light) |
| `holdings` | new 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (phone light) |
| `instrument-bond` | new 1 of 4 | axe `label-content-name-mismatch` (serious): 0 → 1 nodes (phone dark) |
| `instrument-id` | changed 3 of 4, removed 1 of 4 | desktop: 511 px, area 886×766 at 443,134 (52.4% of the shot)<br>phone: 258–305 px, area 283×163 at 68,564 (14% of the shot) |
| `instrument` | changed 3 of 4, removed 1 of 4 | desktop: 510–546 px, area 894×766 at 448,134 (52.8% of the shot)<br>phone: 279 px, area 153×19 at 146,564 (0.9% of the shot) |
| `settings-connections` | new 2 of 4, removed 2 of 4 | axe `scrollable-region-focusable` (serious): 0 → 1 nodes (phone light) |
| `assistant-empty` | removed 1 of 4 |  |
| `holdings-map-id` | removed 1 of 4 |  |
| `holdings-tr-expired` | removed 1 of 4 |  |
