---
name: Pocket
description: A household's portfolio as a map of what is owned, by whom and where.
colors:
  ground-dark: "#0B0B0C"
  surface-dark: "#151517"
  surface-raised-dark: "#202023"
  ink-dark: "#F2F2EE"
  muted-dark: "#A9A9A4"
  gain-text-dark: "#3BD16F"
  loss-text-dark: "#FF6F5E"
  line-dark: "rgba(242,242,238,0.1)"
  line-strong-dark: "rgba(242,242,238,0.45)"
  ground-light: "#F2F2EE"
  surface-light: "#FFFFFF"
  surface-raised-light: "#EDEDE8"
  ink-light: "#0B0B0C"
  muted-light: "#5A5A56"
  gain-text-light: "#0F6B34"
  loss-text-light: "#B32C17"
  line-light: "rgba(11,11,12,0.1)"
  line-strong-light: "rgba(11,11,12,0.5)"
  row-hover-dark: "#1B1B1E"
  row-hover-light: "#F7F7F4"
  loss-fill: "#B32C17"
  on-loss-fill: "#FFFFFF"
  heat-gain-1-dark: "#17301F"
  heat-gain-2-dark: "#1B4A2C"
  heat-gain-3-dark: "#23743F"
  heat-gain-4-dark: "#2FA557"
  heat-gain-5-dark: "#3BD16F"
  heat-loss-1-dark: "#3A1B16"
  heat-loss-2-dark: "#64251B"
  heat-loss-3-dark: "#A63325"
  heat-cash-dark: "#2A2A2F"
  heat-hatch-dark: "rgba(242,242,238,0.3)"
  heat-gain-1-light: "#C2E6CC"
  heat-gain-2-light: "#A3D9B4"
  heat-gain-3-light: "#7CCB95"
  heat-gain-4-light: "#4FBB76"
  heat-gain-5-light: "#22A455"
  heat-loss-1-light: "#F5C9BF"
  heat-loss-2-light: "#F0AB9C"
  heat-loss-3-light: "#E9836F"
  heat-cash-light: "#DEDED8"
  heat-hatch-light: "rgba(11,11,12,0.4)"
  code-yellow-dark: "#F2C230"
  code-blue-dark: "#3D7BFF"
  code-red-dark: "#FF4D3D"
  code-green-dark: "#3BD16F"
  code-orange-dark: "#FF8A2B"
  code-grey-dark: "#8E8E88"
  code-yellow-light: "#E8B400"
  code-blue-light: "#2A62E8"
  code-red-light: "#E8402C"
  code-green-light: "#189447"
  code-orange-light: "#D2620C"
  code-grey-light: "#80807A"
typography:
  hero:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 300
    lineHeight: "2.5rem"
    letterSpacing: "-0.02em"
  display:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 300
    lineHeight: "2rem"
    letterSpacing: "-0.015em"
  heading:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 500
    lineHeight: "1.75rem"
  body:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: "1.375rem"
  body-sm:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: "1.1875rem"
  figure:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: "1.75rem"
  label:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: "1.1875rem"
    letterSpacing: "0.08em"
  micro:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: "0.9375rem"
rounded:
  cell: "2px"
  tile: "0.4rem"
  strip: "0.9rem"
  box: "1.15rem"
  pill: "99px"
spacing:
  gap: "0.75rem"
  box-pad: "1.125rem"
  hit: "2.75rem"
  box-pad-phone: "0.875rem"
  side-col: "22rem"
  side-col-tab: "18rem"
  side-overlay: "34rem"
  toast-max: "22rem"
  page-max: "1720px"
components:
  button-primary-dark:
    backgroundColor: "{colors.ink-dark}"
    textColor: "{colors.ground-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1.1rem"
  button-primary-light:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.surface-light}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1.1rem"
  button-outline-dark:
    textColor: "{colors.ink-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1.1rem"
  button-outline-light:
    textColor: "{colors.ink-light}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1.1rem"
  button-destructive:
    backgroundColor: "{colors.loss-fill}"
    textColor: "{colors.on-loss-fill}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1.1rem"
  pill-marked-dark:
    backgroundColor: "{colors.ink-dark}"
    textColor: "{colors.ground-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 0.9rem"
  pill-marked-light:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.surface-light}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 0.9rem"
  pill-dark:
    textColor: "{colors.muted-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 0.9rem"
  pill-light:
    textColor: "{colors.muted-light}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 0.9rem"
  input-dark:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1rem"
  input-light:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    padding: "0 1rem"
  box-dark:
    backgroundColor: "{colors.surface-dark}"
    rounded: "{rounded.box}"
    padding: "{spacing.box-pad}"
  box-light:
    backgroundColor: "{colors.surface-light}"
    rounded: "{rounded.box}"
    padding: "{spacing.box-pad}"
  box-side:
    rounded: "{rounded.box}"
    padding: "{spacing.box-pad}"
  toast-dark:
    backgroundColor: "{colors.surface-raised-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    width: "{spacing.toast-max}"
  toast-light:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "{spacing.hit}"
    width: "{spacing.toast-max}"
  details-overlay:
    width: "{spacing.side-overlay}"
  map-tile:
    rounded: "{rounded.tile}"
---

<!-- Recorded from the shipped build (feat/redesign: globals.css tokens, components/ui, the settings and report frames, the top bar and bottom nav, the holdings map). The code is the source of truth; where this file and the code disagree, fix one of them in the same change. The sidecar is .impeccable/design.json. -->

# Design System: Pocket

## Overview

**Creative North Star: "The Catalog Sleeve"**

Pocket looks like the printed sleeve of a record catalogue: a neutral ground, plain type, and
colour used only where it carries a fact. The page's job is to answer "what do I own, and
where?" for a household with depots at several brokers, in two countries, owned by different
people. The answer is a map, not a dashboard of charts.

The system is dense on purpose. Figures are shown, not hidden behind hover or drill-down, and
the same page works on a phone and on a wide desktop with equal weight. Shapes are soft
(rounded boxes, pill controls); the ground is flat. Every page is built from the same few
pieces: two page grids, one box, one pill, one toast, one details overlay.

The two things this design refuses are a generic dashboard look (rows of identical stat cards
around a line chart) and any loss of density compared with the previous interface.

**Key Characteristics:**

- Neutral ground in both themes; colour only for money earned or lost, for the depot code, and
  (the one exception) the loss red on destructive confirmations and errors.
- One typeface (Jost), light weight for the big figure, uppercase letter-spaced labels.
- Two page grids: the bento (Holdings, Instrument, Insights) and the frame (Settings, Accounts,
  Admin, Reports: a main column and a 22rem side column).
- Every control is at least 44px tall and pill shaped.
- Dark and light themes are equals; neither is the "real" one.

## Colors

Two neutral themes built from the same three steps (ground, surface, raised surface) and one
ink. Colour does two jobs: money earned or lost, and the depot code.

### Primary

- **Ink** (`ink-dark` on dark, `ink-light` on light): text, icons, the selected state of a
  switch or pill, and the primary button, which is ink filled with a label in the theme's
  lightest or darkest neutral (ground in the dark theme, surface white in the light theme).
  Links are ink and underlined. There is no brand accent colour.

### Secondary

- **Gain and loss text** (`gain-text`, `loss-text`): signed figures in lists, strips and
  charts. These are separate from the map shades so they meet 4.5:1 on every surface. Zero and
  unknown stay ink.
- **Gain greens** (`heat-gain-1` to `heat-gain-5`): map tiles, the heat tab on a position row,
  the legend, and the month cells of the Insights Streaks heatmap (on its own monthly scale,
  `monthShade`, where a month of exactly 0 counts as a gain, as the positive-months count
  does). Five steps, light to strong. Tile text is ink in the light theme on every shade; in
  the dark theme it is light on steps 1 to 3 and on the loss shades, and dark on gain steps 4
  and 5.
- **Loss reds** (`heat-loss-1` to `heat-loss-3`): the same places (the heatmap included), three
  steps.
- **Hatch** (`heat-hatch`): the stripe colour of the "valued at cost" hatch (a position with no
  measured gain), ink at reduced opacity drawn over the raised surface. Tile text on it is ink.
- **Loss fill** (`loss-fill`, white text on it): the destructive button, in both themes. It is
  the light theme's loss text used as a fill.

### Tertiary

- **Depot code colours** (`code-yellow`, `code-blue`, `code-red`, `code-green`, `code-orange`,
  `code-grey`, plus ink): only inside the three-block depot code and its legend.

### Neutral

- **Ground** (`ground`): page background, and the pinned jump-pill row (so nothing shows
  through it).
- **Surface** (`surface`): boxes, the headline strip, menu tiles, dialogs, the bottom
  navigation. In the light theme also popovers, menus and the toast.
- **Raised surface** (`surface-raised`): depot header rows in the positions list, the strip
  under the map, the phone card, monogram badges. In the dark theme also popovers, menus and
  the toast.
- **Row hover** (`row-hover`): the hover fill of a clickable row.
- **Muted** (`muted`): secondary text and labels.
- **Lines** (`line`, `line-strong`): ink at reduced opacity. `line` divides rows, outlines the
  quiet side box and is decorative. `line-strong` outlines controls and is at least 3:1 against
  every background (about 3.6:1 light, 4:1 dark), because for a field or a picker the outline
  is the only boundary.
- **Cash** (`heat-cash`): cash tiles on the map. Cash has no gain, so it is neutral.
- **Chart ramp and neutral steps**: charts that are not about money use a neutral lightness
  ramp of ink (six steps, no hues); a stacked bar of kinds uses ink at 100, 62, 40, 24 and 12%
  (`NEUTRAL_STEPS`, `lib/reports/report-colour.ts`), mixed toward transparent so it reads the
  same on a box and on the ground. Share bars on Holdings use their own ink steps (100, 75, 55,
  40, 28, 18%).

### Named Rules

**The Two Jobs Rule.** Colour means money earned or lost, or it is part of a depot code.
Green and red are for realized and unrealized gains and losses and for income received
(income is money earned, so its bars are green; an income amount is unsigned, so its text stays
ink). This year's projected income is the same green, hatched. Everything else is neutral:
contributions, values, costs, tax, allowances, coverage, forecasts, announced-but-unpaid
payments and projections (a projection is not money earned, so a projected value is ink at low
opacity, never green or red). No coloured buttons, headers, icons, decorative charts or brand
accents. Company and broker logos are shown in greyscale for the same reason.

**The Loss Red Exception Rule.** The loss red has one job outside money: danger. It fills the
`destructive` button, used for the confirm step of a delete and for a one-click irreversible
action (clearing a stored credential, revoking a token), and it colours error text and an
invalid field's outline. A button or menu row that only starts a delete or a disconnect (it
opens the confirm step) is neutral: an outline or ghost button, or a plain menu row, with its
icon and label, never red text or a red tint. It is never used for status, attention or decoration: a warning, an
alert icon (on a pill too), the FX-missing banner, "needs attention" marks, a failed job or
connection test and the Activity "needs review" badge are ink, and the icon, shape and wording
carry them. The failure toast's icon follows the toast, not this exception: it is ink.

**The Blocks Only Rule.** Depot code colours are never text and never a fill under text. They
appear only as the small blocks of the code, and the code is never the only carrier of its
meaning: the depot's name is always printed beside it, and owner and country are printed
wherever a depot is listed. Depot colours only identify a depot; they are never a series colour
for something else. Measured against all three backgrounds (ground, surface, raised surface):
in the dark theme every block is at least 4.2:1; in the light theme every block except yellow
is at least 3.2:1, and yellow is about 1.6:1 to 1.9:1. Yellow is the one accepted exception,
because the code is redundant to printed text. One compact exception: an instrument search
result names only the first depot that holds the match and shows further ones as their blocks;
their names and holders stay in the row's accessible name. Bare blocks are allowed there only as
a secondary hint, because the first depot is named in the same row and the next step (the form's
depot picker) names the depot in full. In this one place a yellow block has no printed fallback,
so redundant text does not cover the low-contrast exception for yellow there. This is not a
precedent for other compact lists. Any change to these colours keeps the other
blocks at 3.2:1 or more on the raised surface, the weakest case.

**The No Tell Rule.** No cyan, magenta or violet anywhere, flat or in a gradient. They read as a
generated palette.

**The Basis Rule.** Every gain figure and every colour scale names its basis ("vs cost",
"today", "this year", "vs net contributed"). A position valued at cost, or without an exchange
rate, has no measured gain: it is hatched and neutral on the map and "—" in a list, never a
green "+0.00".

## Typography

**Display Font:** Jost (with system-ui, sans-serif)
**Body Font:** Jost (with system-ui, sans-serif)

There is no separate mono face: `font-mono` resolves to Jost, and every figure in the app uses
tabular numerals (set on `body`). Jost is loaded at 300, 400, 500 and 600 only; the bold utility
(`font-bold`) is not used, so the browser never synthesises a faux bold: emphasis is `font-medium`,
labels `font-semibold`, hero and display figures `font-light`.

**Character:** One geometric sans for everything. Size and weight do the work: a light, large
total; regular body; small uppercase labels with wide tracking. Figures use tabular numerals so
columns line up.

### Hierarchy

- **Hero** (300, 2.25rem, 2.5rem line, -0.02em): the one total on a page (household, person or
  depot) and the lead figure of a report's headline strip.
- **Display** (300, 1.75rem, 2rem line): large figures below the hero, such as the value in a
  zoomed map cell or a section total.
- **Heading** (500, 1.375rem, 1.75rem line): page titles.
  The top-level pages (Holdings, Activity, Reports, Insights) draw none: the top bar and tab bar
  already mark them, so their `<h1>` is for screen readers only (`PageHeader titleHidden`) and
  content starts right under the top bar. Every page reached from another one keeps its title.
- **Figure** (500, 1.25rem, 1.75rem line): the supporting figures of a report's headline strip.
- **Body** (400, 0.9375rem, 1.375rem line): names, values, rows, the toast. Emphasis is weight
  500, not bold.
- **Body small** (400, 0.8125rem, 1.1875rem line): secondary lines, figure labels in the strip,
  map tile text. Never below 12px on screen.
- **Label** (600, 0.8125rem, 0.08em tracking, uppercase): box headings, column headings, menu
  tile titles, buttons, switches and pills.
- **Micro** (500, 0.6875rem, 0.9375rem line): chart axis ticks, badges, and the parent's name
  above a title on a phone sub-page ("Reports", uppercase like a label). Not used for anything a
  reader has to read on the map or in a list.

Map tiles scale their figures with the tile (container units), from body small up to hero
size; they never go below body small. Links that sit in running text are sentence case, not
label style.

### Named Rules

**The Whole Pixel Rule.** Every line box is a whole number of pixels. The type tokens are rem
values that are whole pixels at the 16px root, and a component's own leading must be too
(`text-xs leading-5`, not `leading-relaxed`; a ratio only where size times ratio is whole). A
fractional line box puts text on a half pixel, where rendering differs between runs.
`apps/web/test/type-scale.test.ts` checks the tokens and every class string. Letter-spacing is
exempt: it moves glyphs sideways, not the baseline.

**The Compact Money Rule.** On the map, amounts are compact (€8.5k; Indonesian: €8,5 rb).
Everywhere else amounts are exact. The map has its own formatter (compact from 1,000, one
decimal, "k" in English and "rb" in Indonesian); the compact formatter that starts at one
million is not reused for it.

## Layout

Content is a centred column capped at 1720px, with 1rem side padding on phones and 1.5rem from
640px. Boxes sit on a 0.75rem gap. Breakpoints: phone below 760px (`tab`), desktop from 1200px
(`desk`); overlays switch at 768px (`md`, see Components).

**The bento** (Holdings, Instrument, Insights). Boxes of unequal size on a 14-column grid once
the content column is 72rem wide (a container query, so a docked assistant narrows it), two
columns from 760px, one column on phones.

- **Holdings, desktop:** left rail (total, needs attention, people), the holdings map in the
  middle, a ranked panel on the right, then currencies and asset types, then the full-width
  positions list.
- **Holdings, tablet:** two columns; the map spans both.
- **Holdings, phone:** one column in this order: total, alert, map, needs attention, positions,
  people, currencies, asset types.
- **The Holdings Total box on phones** is kept short so the map starts on the first screen. The
  box heading ("Depot total") is for screen readers only; the depot's code and name take its row
  with "Depot settings" at the right, and "Owner · Country" sits right under the name (a missing
  country is left out). The value, the gain with its basis and today's change are one block
  without gaps, the explainer an info icon (44px target) beside the basis label. Positions, cash
  and last update are one row of figures, each label above its value. A person's or the
  household's box has the same block with its counts line under it, then the country split. From
  760px the heading shows and every part has its own row.

The right panel ranks one level below the current scope: household shows depots, one person
shows that person's depots with their positions (nested only up to three depots; with more, the
panel ranks the depots alone so it does not repeat the positions list), one depot shows its
positions. A box that would hold a single row (one person, one currency, one asset type) is
left out. With one or two positions there is no right panel and the map is a slim band.

**The frame** (Settings, Accounts, Admin and every report). One page of sections on one grid
(`SettingsFrame`, `SettingsSection`, `SettingsColumns`):

- **Two columns from 1200px:** a main column (`minmax(0,1fr)`) and a side column of exactly
  22rem, 0.75rem apart. Every side box on every frame page shares one left and one right edge.
  No section sizes its own side column.
- **Below 1200px** the side content stacks under its main content. Exceptions, each a prop of
  the one component: Settings keeps an 18rem side column from 760px (`sideFrom="tab"`); reports
  put side boxes two across between 760 and 1199px (`sideTwoUp`, a lone box spans both);
  Savings dissolves both columns into one ordered sequence so its settings sit right under the
  chart (`interleave`).
- **Full width:** pure data spans both columns, from the main column's left edge to the side
  column's right edge: Admin's attention strip, jobs, storage usage and users; a report's
  headline strip and ledger.

**The Side Column Rule.** The main column holds what the user works with or reads at width:
lists, editors, forms, switches, charts. The side column holds what configures or explains
it: a short explanation, status and counts, links out, small forms (a report's projection
settings or loss carry-forward). The side column is never its own scroll container (no max
height, no overflow) and is not taller than the main column beside it. It sticks under the
pinned pills only where it fits (Settings, measured and re-checked); Accounts, Admin and
reports leave it in the flow.

**Sections, pills and the phone menu.** A frame page is one scrolling page of sections, not
tabs.

- **760px and up:** a row of uppercase pills under the title (on the Reports overview, which has
  no title row, it comes first and carries the page's Export, an icon button, at its right end).
  On Settings,
  Accounts and Admin
  they are jump links (`JumpPills`): pinned under the top bar on the ground colour, a click marks
  its pill and holds it until the user scrolls by hand, otherwise the section whose top passed
  24px under the row is marked (the last one at the page end), the hash is written with
  `replaceState`, and a section lands 16px under the row. Reports use the same pill look as
  route links between sibling reports (`RoutePills`, `aria-current="page"`, not pinned).
- **Phones:** no pill row. The landing page is a menu of tiles (Settings, Admin; the Reports
  overview is its own menu), and each sub-page has a back link in its header (`PageHeader`
  with `backHref`). Every report except the overview carries "Reports" above its title on
  phones ("Reports · Tax" on a report's own sub-page, whose back link goes to that report).

**The Stable Box Rule.** Interaction never changes the size of a box. The strip under the map
has a fixed height, the map box is the same size zoomed and unzoomed, and zooming out returns
the page to its previous scroll position.

## Elevation & Depth

Flat. Depth is tonal: ground, surface, raised surface. There are no resting shadows; the
shadow tokens for cards and hairlines are deliberately empty.

### Shadow Vocabulary

- **Floating** (`0 12px 32px rgba(0,0,0,.4)` plus a 1px inset `line` outline, `shadow-modal`):
  things that float over the page without a scrim: the save toast, popovers and menus. The
  phone card beside a tapped map tile uses the same drop shadow with a stronger `line-strong`
  inset, written as a literal in `holdings-map/details.tsx`.
- **Sheet up** (`0 -12px 32px`, 0.22 light, 0.5 dark, `shadow-sheet-up`): a sheet rising from
  the bottom edge.
- **Everything else is flat.** A surface over a scrim (a dialog, the add-flow and report side
  panels, the full-height sheet) takes no shadow: the scrim separates it. The command palette is
  the exception: it keeps Floating over its scrim, as a search popover. A floating surface
  without a scrim (tooltip, a row being dragged, the phone selection bar) uses Floating. The switch thumb is separated by
  its track and contrast, the sticky desktop selection bar by `material-chrome` and its border.
  `test/shadow-vocabulary.test.ts` fails on
  `shadow-sm|md|lg|xl|2xl` in `src`.

### Materials

Anything that blurs what is behind it (the top bar, the bottom bar, the selection bar, sticky
list headers, a sheet's scrim) carries `material-chrome` (a surface that holds content: it goes
solid under `prefers-reduced-transparency` and gets a defined edge under `prefers-contrast:
more`) or `material-blur` (a scrim: it only loses the blur). `test/material-chrome.test.ts`
fails a file that blurs without one. A new interactive blurred layer also needs
`useRepaintOnResume`.

## Shapes

Soft and consistent. Boxes, menu tiles, the headline strip and dialogs have large corners
(1.15rem); controls, pills, fields, the toast and chips are pills (99px); map tiles and logos
have small corners (0.4rem), and map cells under 22px shrink to 2px so they stay rectangles. A
full-height surface (the details overlay, a phone page) has no corners. Outlines are drawn as
inset lines, never as borders that change an element's size. Logos and monograms sit in
rounded squares, never circles.

## Components

### Buttons

- **Shape:** pill, at least 44px tall (2.75rem), on desktop too. The press gives a slight
  scale-down.
- **Primary:** ink fill, uppercase label in the opposite neutral (`button-primary-dark`,
  `button-primary-light`).
- **Outline:** transparent with an inset 1px `line-strong` outline, same label style.
- **Secondary / ghost:** the raised surface, or no fill until hover.
- **Destructive:** the loss fill with a white label (`button-destructive`), only as the Loss Red
  Exception Rule allows.
- **Link:** sentence case, ink, underlined at rest.
- **Icon button:** round, 44px; the add button is a plus, not a word.
- **Focus:** 2px ink outline, 2px offset, on every control.

### Pills (the uppercase pill)

One pill look for every row of choices that is not a form field: the jump pills, the report
pills, and a trailing link set apart at the row's right end (Settings' "Admin"). At rest:
muted uppercase label in an inset `line-strong` outline (`pill-dark`, `pill-light`). Marked:
the ink pill of the segmented switch (`pill-marked-dark`, `pill-marked-light`). 44px tall.
An alert on a pill is an icon plus words in its accessible name.

### Switches and pickers

- **Segmented switch:** a pill outline holding uppercase options; the selected option is an ink
  pill, inset 3px so the switch stays 44px. From 760px.
- **Picker** (`ui/picker.tsx`): below 760px each segmented switch is a 44px pill showing the
  selected label and a chevron, opening the app's own menu (the same `DropdownMenu` as the depot
  picker and scope switcher) with one radio item per option and a check mark on the selected one.
  The menu is at least as wide as the pill, at most the viewport minus 16px, scrolls inside itself
  beyond 60% of the viewport height and uses the `pop-in` / `pop-out` tokens. It is a button named
  by its label and the current value; arrow keys, Home/End, type-ahead, Enter and Escape work and
  focus returns to the pill on close. A native select would open the phone's system menu, which
  the page cannot style or time. Native selects stay in forms (Add transaction, the admin AI
  section, the import map dialog, `ui/select.tsx`), where the option lists are long and the system
  picker is the better control. Three page-level groups are also still native: the Insights
  composition view picker, the Reports Documents ledger Year/Depot filters and the Accounts dialogs.
- **On/off switch:** a small track (ink when on) that is always named by its label. The drawn
  track stays 20×36px; the `Switch` primitive itself carries a 44×44px target (`touch-target`),
  and `ToggleRow` is at least 44px tall so that target stays inside its row. On touch screens the
  button is itself 44×44px, with negative margins so it still takes up 36×20px. In forced colors
  the track keeps an outline and the thumb takes system colours.
- **Field:** a pill on the surface with an inset `line-strong` outline, 16px text on phones (no
  zoom on focus); invalid is a 2px loss-red inset outline with the error text under the field.
- All switches, pickers, search fields and buttons share the 44px control height: their pointer
  target is at least 44px, whatever the drawn size (the on/off switch's track is smaller).

### Boxes

- **Main box** (`BentoBox`): surface, 1.15rem corners, no border, no shadow. Rows inside are
  divided by a 1px `line`.
- **Side box** (`BentoBox tone="side"`): the quiet secondary box, no fill and a 1px inset `line`
  outline. For the side column and for a report's breakdowns.
- **Heading:** a label (uppercase, muted) at the top left; an aside (a count or a control) on
  the right.
- **Internal padding:** 0.875rem on phones, 1.125rem from 760px (whole pixels).

### Report skeleton

Every report page has the same order (`ReportFrame` plus the slots in
`components/reports/frame/report-slots.tsx`); the slots are layout only, the page formats and
colours its own values.

1. **Header:** title, an optional subtitle (a tagline is hidden on phones unless it states
   something), view-state controls (scope, period, cost method, holder: they never save) and
   actions (Export, Upload). Then the report pills from 760px. The overview is the exception:
   no title or subtitle row, its actions sit at the right end of the pill row (Export as an icon
   button, as on Holdings and Activity), and on phones a labelled full-width Export follows the
   report tiles.
2. **Headline strip** (full width): one lead figure in hero size and one to five supporting
   figures. Desktop: one row with a hairline before each figure; 760 to 1199px: the lead on its
   own row; phones: the lead first, the rest two across.
3. **Lead box** (main column): the one chart or table that answers the page's question.
4. **Breakdowns** (main column, two across from 760px): quiet side boxes.
5. **Side column:** context and small forms.
6. **Ledger** (full width, always last): the full list, its filters in a toolbar.

Render the frame in every state of a page (data, empty, error, loading) so the pill row never
blinks out.

### Dialogs and the details overlay

All three are the one dialog primitive (focus trap, Escape, scrim, motion tokens), restyled by
CSS on one tree, never a second component swapped in on a media query. They switch at 768px.

- **Confirm** (`ConfirmActionDialog`): a centred box with an optional chip naming the object
  (a pill outlined in `line-strong`); on phones it can be a bottom sheet with full-width
  buttons. A destructive confirm's action is the destructive button.
- **Create** (`CreateDialog`): a centred box on desktop; a full-screen page on phones with a
  back button and a footer (Cancel and the primary action). Its fields are a form, so Enter
  submits.
- **Details overlay** (`ReportDetailOverlay`): a 34rem panel along the right edge from 768px,
  a full-height page below; a header with the title and a close button, a scrolling body and an
  optional pinned footer. It is driven by one search param per kind of detail (`?pay=`,
  `?trade=`, `?plan=`, `?doc=`, …): opening from the page pushes one shallow history entry, so
  Back closes it; closing after such an open goes back over that entry; closing a deep link
  removes the param in place. An unknown id leaves it closed. The page already holds the rows
  it shows.

### Save toast

One toast for every save (`useSaveToast`), on the shared toaster, bottom centre.

- **Look:** a pill on the floating surface (`toast-dark`, `toast-light`), 44px tall, a check
  icon and the message on the left, one text action on the right. Neutral colours, including
  the failure toast (an alert icon in ink, no red fill). Full width minus margins above the
  phone bottom bar; at most 22rem from 760px.
- **The save rule:** settings save as they change (a switch, picker, segmented choice or
  reorder at once; a text or number field on Enter or blur, only if changed and valid) and
  confirm with "Saved" plus Undo. A failure rolls the control back and shows "Could not save"
  with Retry. Forms (create, credentials, connections, anything valid only as a whole) keep a
  button and Cancel, then show the same toast without Undo where undo is impossible ("Token
  created"). Destructive actions confirm first, then toast. View state (filters, periods,
  cost method, projections) never toasts.
- **Behaviour:** a new toast replaces the old one; success closes after 4s, failure after 8s
  and is announced assertively; the timer pauses on hover and on focus.
- No per-section "Saved" lines, unsaved-changes bars or dots.

### Selection bar

The shared contextual bar (`SelectionBarShell`) is used by Activity and Import history. On
desktop it is an inline, sticky card under the top bar with the actions right-aligned on one
line. On phones it replaces the bottom nav as a fixed bottom bar: the close **X** stays an
icon-only 44px button carrying its accessible name (the bar's dismiss label), and the actions
wrap onto as many lines as they need rather than scrolling sideways, so no action or label is
ever clipped off screen. Every action is at least 44px tall. Below `sm`, Activity shortens
“Confirm selected” and “Discard selected” to **Confirm** and **Discard** while keeping the
full label as each button's accessible name. A loading select-all keeps its spinner in the
button while the server matching set is fetched.

### Navigation

- **Desktop and tablet (760px and up):** one top bar, 62px, with wordmark, destinations
  (Holdings, Activity, Reports, Insights, Settings, and Admin for an admin), scope picker,
  search, the assistant button, add and theme. It never wraps: the destinations fold into a
  "More" menu by the bar's own width, not the window's (a docked assistant narrows the bar), and
  from a 1200px window without the dock all of them fit. More also holds sign-out and the
  version, so it is always present. The scope picker is the one item that truncates. On phones
  its sheet rows are in the body size.
- **Scrolled-away back control (every width):** while a second-level page's own back control is
  scrolled out of view, the bar carries the same control in the wordmark's place. The wordmark
  turns invisible but keeps its box, so nothing in the bar moves or resizes, and focus moves
  with the control; the page's one is inert meanwhile. No slide. A back control the layout does
  not draw at a width gets no stand-in.
- **Phone:** bottom bar of icon plus label: the five destinations around the central add
  button, each a plain link; Settings carries a gear. The current destination is ink and
  heavier, the others muted. Admin, sign-out and the version are on the Settings page; Settings
  is the current tab on the Admin pages too.
- **Current destination:** marked `aria-current="page"`; on the top bar, when it is folded into
  More, the More trigger carries the marker instead.
- **Menu rows** (More, dropdowns) keep the 44px height.

### Menu tile (phones)

A whole-box link on the surface: a label-style title, a value line, an optional status line
(with an ink alert icon when it needs attention; the status words say why) and a chevron. An
action in the same list (Sign out) is a box with one centred icon and label, no chevron.

### Holdings map

The signature component: a nested treemap. Groups (depots, people or asset types) are sized by
value; inside a group every position is its own cell, sized by value and shaded by gain or loss.

- **Group switch:** Depot, Person, Type. **Colour switch:** Vs cost, Today, This year.
- **Labels:** a cell shows what fits: nothing, ticker, ticker plus value and gain, or ticker,
  name, value and gain. Cells are never merged into "+N".
- **Small groups:** a group too narrow or too short for its name gets a full-width row at the
  bottom; small groups share that row when each still has room for its name. The cells in such a
  row are at least 28px tall. When that minimum makes the row larger than the group's share of
  value, the group is drawn larger than its share and says so: its name row carries a "not to
  scale" note in its tooltip and accessible name.
- **Zoom:** a group's name row is a button. Activating it lets that group fill the map; the row
  then reads "‹ All · name · subtotal" and zooms back out. Escape also zooms out. On touch, a
  cell smaller than 44px zooms into its group instead of opening the card. On zoom the name
  row is brought into view. There is no free wheel or pinch zoom.
- **Details, desktop:** hovering a cell previews it in the strip under the map; a click pins
  it, another click releases it. The strip starts empty with a hint.
- **Keyboard:** Tab reaches each group's name row, then that group's cells as one stop; arrow
  keys move between the cells of a group. Focusing a cell previews it in the strip exactly as
  hover does, Enter or Space pins it, and the same keys on a name row zoom. Each cell's own
  accessible name carries ticker, name, value and gain with its basis, so moving focus
  announces nothing extra: the strip is silent on preview and announces only when a cell is
  pinned or released. Its "Open position" action is the next Tab stop after the map.
- **Details, phone:** a tap opens a card beside the cell, placed fully on screen.
- **Cash** is a neutral cell. **Valued at cost** is hatched and neutral.
- **Motion:** the zoom morphs over about a quarter second and is instant under reduced motion.

### The landing's brand panel

The sign-in page is split: a brand panel (always dark, `bg-brand-panel`, in both themes) and the
sign-in half. The panel shows the product instead of decoration: logo, headline and sub-line,
then a static holdings map (`LandingMap`), then the "Total portfolio value" card.

- **The map** is the real map's layout (`layoutMap`, `layoutCells`) over hard-coded synthetic
  positions: invented generic tickers grouped under the three brokers the card names. It is a
  server component (no data fetching, no client code), `aria-hidden`, with nothing focusable and
  no motion. It is computed at one nominal size and drawn in percentages, so it fills the height
  the panel leaves; gaps, corners and name rows are fixed pixels, and each cell is a size
  container that shows its ticker (and below it, its share) only when the cell as drawn has room.
- **Colour:** cells are greyscale steps of the panel (white at 6 to 18%), never a gain or loss
  shade. The card's signed gain stays the panel's one coloured figure.
- **Sizes:** the map shows from the tablet layout (`md`) up, on a window at least 48rem tall.
  On phones the panel stays the compact band above the form, and on a short window (a phone
  held sideways, a small laptop) the map is left out, so it never pushes the form down.
- **Dark theme:** the sign-in half sits on the raised surface (`muted`), not the ground, so the
  two halves stay clearly apart when the panel and the page are both dark. Its fields keep the
  surface fill and their `line-strong` ring.

### Depot code

Three small blocks before a depot's name, read left to right: owner, country, depot. Depots of
the same owner share the first block, depots in the same country share the second, and the
third tells that owner's depots in that country apart. The legend sits under the map. The code
appears wherever a depot is named and on map cells when the map is not grouped by depot.

### Position row

Logo or monogram with the gain shade as a tab on its left edge, then ticker and name, quantity
and price, value, gain, share. Company logos are greyscale; instruments without a logo get a
two-letter monogram, cash its currency sign.

### Activity

When unconfirmed non-sync import drafts exist in the current scope, a **Waiting for review**
`BentoBox` sits at the top of Activity above the summary, filters and ledger. Each row shows a
filled neutral pill for the origin ("Assistant" with the assistant icon for `ai`, or the source
label for file imports), the title, draft count, depot (`DepotName` or "Depot chosen in review"),
date, and **Review** / two-step **Discard** actions; more than three collapse behind "Show all N".
No colour outside the depot code and the destructive confirm step.

On phone and desktop, the tag line of a draft row starts with a filled neutral **Draft** pill.
Assistant drafts also show the outlined **Assistant** tag. **Archived** and **Cash-neutral** use
the same outline. Once a draft is confirmed, the row keeps its source chip. When the
user reached Activity from the chat's Review draft and the last draft of that proposal is
confirmed or discarded, the assistant opens again over Activity.

On phones, Type and Year default to **All types** and **All years**. When drafts exist or the
draft filter is active, the 44px **Drafts (N)** toggle shares the first row with the pickers.
It sets or clears `?status=draft` and uses the filled neutral pill when pressed. Search and its
actions occupy the second row in either state. From a 672px content width, Type uses a
segmented switch whose neutral option is **All**, with Year and the draft toggle inline.

Selection on phones starts with a long press on a row. A selected row and a draft row's tint
carry `rounded-tile` corners and `px-3` side padding inside the fill, so the checkbox and
amount never touch its edge; the fill's left and right edges line up with the month header.
Under **Drafts only**, **Select all** asks the server for every matching draft in one action
(the bar's count is that matched total, with no second "Select all N matching" step); in the
unfiltered list it selects the loaded rows first and then offers the matching total, which
stays on screen at phone width. Confirming or discarding drafts batch-resolves them and shows
one result toast: how many were confirmed or discarded, and when drafts remain, how many are
left from the server's draft count ("32 confirmed · 12 drafts left").

### Motion

Short and functional: overlays fade and pop in (150 to 220ms, a quint ease-out), the details
overlay slides in from the right, a phone page rises 8px, route changes cross-fade. Every
animation is a `--animate-*` token in a plain `@theme` block (never `@theme inline`, which would
bake the value into the utility out of the reduced-motion override's reach), overlay enter and
exit are keyed on Radix `data-[state=…]` in the `ui/` primitives, and under
`prefers-reduced-motion` every token is `none` (the skeleton shimmer included) and view
transitions are instant. `test/motion-tokens.test.ts` checks that each `animate-*` class there
resolves to a token, that the reduced-motion blocks zero every token, and that no `--animate-*`
token sits in `@theme inline`. The segmented switches' selected pill slides under the
`--transition-segment-slide` token, held to the same rules; under reduced motion it jumps, and the
options' own colour transition is off too. Collapsible sections animate their height under the
`--transition-collapsible` token: native `<details class="collapsible">` through
`::details-content` and the state-driven `ui/collapsible.tsx` wrapper through
`[data-collapsible-panel]`, both using `interpolate-size: allow-keywords` with a discrete
`content-visibility` flip and an instant fallback where unsupported. The panel clips with
`overflow: hidden` only while closed or moving; `--transition-collapsible-unclip` flips it back to
`visible` when the opening transition ends, so a settled open section does not clip focus outlines
at its edge. Under reduced motion both tokens are `none` and sections open and close instantly.

### Zoom

The installed app has no pinch or double-tap zoom (`touch-action: pan-x pan-y` on the root,
inside `display-mode: standalone` only), so a stray pinch cannot leave the shell scaled. A
browser tab keeps zoom, and the viewport meta never locks the scale. In the installed app text
size follows the system setting. `test/pinch-zoom.test.ts` guards the scope.

## Do's and Don'ts

### Do:

- **Do** keep every interactive control at least 44px tall, on desktop too.
- **Do** name the basis next to every gain figure and colour scale.
- **Do** put configuring and explaining content in the 22rem side column and pure data full
  width.
- **Do** confirm every save with the one toast, and give a form a button.
- **Do** open a detail in the overlay through its URL param.
- **Do** keep line boxes whole pixels.
- **Do** show both themes and both languages (English, Indonesian) in every visual check;
  Indonesian labels are longer.
- **Do** keep the map box and the strip the same size through every interaction.
- **Do** use tabular numerals for all figures.

### Don't:

- **Don't** colour anything that is not money earned or lost, a depot code, or a destructive or
  error state.
- **Don't** colour costs, tax, contributions, forecasts or projections green or red.
- **Don't** use the loss red for status, attention or decoration.
- **Don't** use cyan, magenta or violet.
- **Don't** let the side column scroll on its own, or size a side column per section.
- **Don't** add a second toast, grid, pill row, dialog or overlay.
- **Don't** merge small positions into a "+N" tile.
- **Don't** show a green "+0.00" for a position valued at cost or without an exchange rate.
- **Don't** put logos on the map, or show a logo in colour.
- **Don't** build a row of identical stat cards.
- **Don't** let a control or label wrap to a second line in the top bar.
- **Don't** blur a surface without `material-chrome` or `material-blur`.

## Known deviations

Places where the shipped code does not yet follow this file. Each is a bug in the code, not an
exception to the rule; remove the entry when it is fixed.

- **Two grid triggers:** the frame grid switches at the 1200px viewport, the bento at a 72rem
  content width, so with the assistant docked they collapse at different window widths.
- **Two ink step scales:** Holdings share bars (100/75/55/40/28/18%) and report kinds
  (`NEUTRAL_STEPS`, 100/62/40/24/12%).
