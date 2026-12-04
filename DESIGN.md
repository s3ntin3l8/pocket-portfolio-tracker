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
  box-pad: "1.15rem"
  hit: "2.75rem"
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
  box-dark:
    backgroundColor: "{colors.surface-dark}"
    rounded: "{rounded.box}"
    padding: "{spacing.box-pad}"
  box-light:
    backgroundColor: "{colors.surface-light}"
    rounded: "{rounded.box}"
    padding: "{spacing.box-pad}"
  map-tile:
    rounded: "{rounded.tile}"
---

<!-- Recorded from the approved design sketches, before the build. Values are the sketches' values; re-run `/impeccable document` once the redesign is implemented to capture the real tokens and write the `.impeccable/design.json` sidecar. -->

# Design System: Pocket

## Overview

**Creative North Star: "The Catalog Sleeve"**

Pocket looks like the printed sleeve of a record catalogue: a neutral ground, plain type, and
colour used only where it carries a fact. The page's job is to answer "what do I own, and
where?" for a household with depots at several brokers, in two countries, owned by different
people. The answer is a map, not a dashboard of charts.

The system is dense on purpose. Figures are shown, not hidden behind hover or drill-down, and
the same page works on a phone and on a wide desktop with equal weight. Shapes are soft
(rounded boxes, pill controls); the ground is flat.

The two things this design refuses are a generic dashboard look (rows of identical stat cards
around a line chart) and any loss of density compared with the previous interface.

**Key Characteristics:**

- Neutral ground in both themes; colour appears only in the holdings map and the depot code.
- One typeface (Jost), light weight for the big figure, uppercase letter-spaced labels.
- Bento layout: boxes of unequal size on a shared grid, the holdings map in the centre.
- Every control is the same height (44px minimum) and pill shaped.
- Dark and light themes are equals; neither is the "real" one.

## Colors

Two neutral themes built from the same three steps (ground, surface, raised surface) and one
ink. Colour is reserved for two jobs: the gain or loss shade of a position, and the depot code.

### Primary

- **Ink** (`ink-dark` on dark, `ink-light` on light): text, icons, the selected state of a
  switch, and the primary button, which is ink filled with a label in the theme's lightest or darkest neutral (ground in the
  dark theme, surface white in the light theme). There is no
  brand accent colour.

### Secondary

- **Gain greens** (`heat-gain-1` to `heat-gain-5`): map tiles, the heat tab on a position row,
  the legend, and the month cells of the Insights Streaks heatmap (on its own monthly scale,
  `monthShade`, where a month of exactly 0 counts as a gain, as the positive-months count does). Five steps, light to strong. Tile text is ink in the light theme on every
  shade; in the dark theme it is light on steps 1 to 3 and on the loss shades, and dark on
  gain steps 4 and 5.
- **Loss reds** (`heat-loss-1` to `heat-loss-3`): the same places (the heatmap included), three
  steps.
- **Hatch** (`heat-hatch`): the stripe colour of the "valued at cost" hatch (a position with no
  measured gain), ink at reduced opacity drawn over the raised surface. Tile text on it is ink.
- **Gain and loss text** (`gain-text`, `loss-text`): signed figures in lists and the strip.
  These are separate from the tile shades so they meet text contrast on a surface.

### Tertiary

- **Depot code colours** (`code-yellow`, `code-blue`, `code-red`, `code-green`, `code-orange`,
  `code-grey`, plus ink): only inside the three-block depot code and its legend.

### Neutral

- **Ground** (`ground`): page background.
- **Surface** (`surface`): boxes, bottom navigation.
- **Raised surface** (`surface-raised`): depot header rows in the positions list, the strip
  under the map, the phone card, monogram badges.
- **Muted** (`muted`): secondary text and labels.
- **Lines** (`line`, `line-strong`): ink at reduced opacity. `line` divides rows and is
  decorative. `line-strong` outlines controls and is at least 3:1 against every background
  (about 3.6:1 light, 4:1 dark), because for a field or a picker the outline is the only
  boundary. The sketches drew it lighter; the stronger value is the one to build.
- **Cash** (`heat-cash`): cash tiles on the map. Cash has no gain, so it is neutral.

### Named Rules

**The Two Jobs Rule.** Colour means gain or loss on the map, or it is part of a depot code.
Nothing else is coloured: no coloured buttons, headers, icons, charts-for-decoration or
brand accents. Company logos are shown in greyscale for the same reason.

**The Blocks Only Rule.** Depot code colours are never text and never a fill under text. They
appear only as the small blocks of the code, and the code is never the only carrier of its
meaning: the depot's name is always printed beside it, and owner and country are printed
wherever a depot is listed. Measured against all three backgrounds (ground, surface, raised surface): in the dark theme
every block is at least 4.2:1; in the light theme every block except yellow is at least 3.2:1,
and yellow is about 1.6:1 to 1.9:1. Yellow is the one accepted exception, because the code is
redundant to printed text. Any change to these colours keeps the other blocks at 3.2:1 or more
on the raised surface, the weakest case.

**The No Tell Rule.** No cyan, magenta or violet anywhere, flat or in a gradient. They read as a
generated palette.

**The Basis Rule.** Every gain figure and every colour scale names its basis ("vs cost",
"today", "this year"). A position valued at cost, or without an exchange rate, has no measured
gain: it is hatched and neutral, never green.

## Typography

**Display Font:** Jost (with system-ui, sans-serif)
**Body Font:** Jost (with system-ui, sans-serif)

Jost replaces both typefaces the app ships today, Plus Jakarta Sans and DM Mono. There is no
separate mono face: figures are Jost with tabular numerals. The design-sync font configuration
follows in the tokens step.

**Character:** One geometric sans for everything. Size and weight do the work: a light, large
total; regular body; small uppercase labels with wide tracking. Figures use tabular numerals so
columns line up.

### Hierarchy

- **Hero** (300, 2.25rem, 2.5rem line, -0.02em): the one total on a page (household, person or depot).
- **Display** (300, 1.75rem, 2rem line): large figures below the hero, such as the value in a
  zoomed map cell or a section total.
- **Heading** (500, 1.375rem, 1.75rem line): page titles.
- **Body** (400, 0.9375rem, 1.375rem line): names, values, rows. Emphasis is weight 500, not bold.
- **Body small** (400, 0.8125rem, 1.1875rem line): secondary lines, map tile text. Never below
  12px on screen.
- **Label** (600, 0.8125rem, 0.08em tracking, uppercase): box headings, column headings,
  buttons and switches. The tracking widens from today's 0.04em.
- **Micro** (500, 0.6875rem, 0.9375rem line): chart axis ticks and badges only. Not used for
  anything a reader has to read on the map or in a list.

Map tiles scale their figures with the tile (container units), from body small up to hero
size; they never go below body small.

### Named Rules

**The Whole Pixel Rule.** Sizes and line heights are rem values that are whole pixels at a 16px
root, as the repo's type-scale test requires. The sketches used a fluid root size; the app
keeps the 16px root.

**The Compact Money Rule.** On the map, amounts are compact (€8.5k; Indonesian: €8,5 rb).
Everywhere else amounts are exact. The map has its own formatter (compact from 1,000, one
decimal, "k" in English and "rb" in Indonesian); the existing compact formatter, which starts
at one million, is not reused for it.

## Layout

Content is a bento: boxes on a shared grid with a 0.75rem gap, capped at 1720px and centred on
wider screens.

- **Desktop (1200px and up):** a 14-column grid. Left rail (total, needs attention, people),
  the holdings map in the middle, a ranked panel on the right, then currencies and asset
  types, then the full-width positions list. Navigation is a top bar that never wraps.
- **Tablet (760 to 1199px):** two columns; the map spans both.
- **Phone (below 760px):** one column in this order: total, alert, map, needs attention,
  positions, people, currencies, asset types. Navigation is a fixed bottom bar with the add
  button in the centre. Switches become native select pickers so the system picker opens.

The right panel ranks one level below the current scope: household shows depots, one person
shows that person's depots with their positions (nested only up to three depots; with more, the
panel ranks the depots alone so it does not repeat the positions list), one depot shows its positions. A box that
would hold a single row (one person, one currency, one asset type) is left out. With one or
two positions there is no right panel and the map is a slim band.

**The Stable Box Rule.** Interaction never changes the size of a box. The strip under the map
has a fixed height, the map box is the same size zoomed and unzoomed, and zooming out returns
the page to its previous scroll position.

## Elevation & Depth

Flat. Depth is tonal: ground, surface, raised surface. There are no resting shadows.

### Shadow Vocabulary

- **Floating card** (`0 12px 32px rgba(0,0,0,.4)` plus a 1px inset outline): only the phone
  card that opens beside a tapped map tile, and overlays of the same kind.

## Shapes

Soft and consistent. Boxes have large corners (1.15rem), controls are pills (99px), map tiles
have small corners (0.4rem) and cells under 22px shrink to 2px so they stay rectangles.
Outlines are drawn as inset lines, never as borders that change an element's size. Logos and
monograms sit in rounded squares, never circles.

## Components

### Buttons

- **Shape:** pill, 44px minimum height (2.75rem).
- **Primary:** ink fill, uppercase label in the opposite neutral (see `button-primary-dark` and
  `button-primary-light`).
- **Outline:** transparent with an inset 1px `line-strong` outline, same label style. The
  token schema has no outline property, so the outline colour is specified here, not in the
  frontmatter.
- **Icon button:** round, 44px; the add button is a plus, not a word.
- **Focus:** 2px ink outline, 2px offset.

### Switches and pickers

- **Segmented switch:** a pill outline holding uppercase options; the selected option is an ink
  pill. From 760px up.
- **Picker:** below 760px each switch is a native select styled as a pill, so phones show their
  own picker.
- All switches, pickers, search fields and buttons share the 44px height.

### Boxes

- **Corner Style:** 1.15rem.
- **Background:** surface. No border, no shadow. Rows inside a box are divided by a 1px `line`.
- **Heading:** a label (uppercase, muted) at the top left.
- **Internal Padding:** 1.15rem; 0.875rem on phones.

### Navigation

- **Desktop and tablet (760px and up):** one top bar with wordmark, destinations, scope
  picker, search, the assistant button, add and theme. It never wraps: the destinations fold
  into a "More" menu by the bar's own width, not the window's (a docked assistant narrows the
  bar), and from a 1200px window without the dock all of them fit. More also holds sign-out
  and the version, so it is always present. The scope picker is the one item that truncates.
- **Phone:** bottom bar of icon plus label: four destinations, the central add button, then
  More holding the remaining destinations, sign-out and the version (five destinations plus
  add plus More do not fit at 360px in Indonesian). The current destination is ink and
  heavier, the others muted.
- **Current destination:** marked `aria-current="page"`; when it is folded into More, the More
  trigger carries the marker instead.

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

### Depot code

Three small blocks before a depot's name, read left to right: owner, country, depot. Depots of
the same owner share the first block, depots in the same country share the second, and the
third tells that owner's depots in that country apart. The legend sits under the map. The code
appears wherever a depot is named and on map cells when the map is not grouped by depot.

### Position row

Logo or monogram with the gain shade as a tab on its left edge, then ticker and name, quantity
and price, value, gain, share. Company logos are greyscale; instruments without a logo get a
two-letter monogram, cash its currency sign.

## Do's and Don'ts

### Do:

- **Do** keep every interactive control at least 44px tall, on desktop too.
- **Do** name the basis next to every gain figure and colour scale.
- **Do** show both themes and both languages (English, Indonesian) in every visual check;
  Indonesian labels are longer.
- **Do** keep the map box and the strip the same size through every interaction.
- **Do** use tabular numerals for all figures.

### Don't:

- **Don't** add colour outside the map and the depot code.
- **Don't** use cyan, magenta or violet.
- **Don't** merge small positions into a "+N" tile.
- **Don't** show a green "+0.00" for a position valued at cost or without an exchange rate.
- **Don't** put logos on the map.
- **Don't** build a row of identical stat cards.
- **Don't** let a control or label wrap to a second line in the top bar.
