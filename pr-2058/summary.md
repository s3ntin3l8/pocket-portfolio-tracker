## Visual check

430 shots (185 scenes) compared: **1 changed** in 1 scene(s), 0 new, 0 removed, 429 identical.

| Scene | Result | Where and what |
| --- | --- | --- |
| `activity-detail-from-link-id` | same | axe `page-has-heading-one` (moderate): 0 → 1 nodes |
| `savings-targets` | changed 1 of 1 | desktop: 10632 px, area 466×129 at 935,175 (4.6% of the shot), in `div.flex in dialog "Set targets · Stockbit — IDX Equities"` |

**Text changes**

`savings-targets`:

```diff
- text: BYON
- spinbutton "BYON"
- text: "%"
- paragraph: Total 0.0% · must equal 100%
- button "Cancel"
- button "Save targets" [disabled]
+ status "Loading…"
```
