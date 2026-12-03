## Pocket design system — conventions for building with it

Pocket is a household portfolio tracker (equities, gold, bonds, mutual funds, cash)
with two equal neutral themes, dark and light. `DESIGN.md` at the repo root is the
source of every colour, size and radius; read its named rules before composing. These are the real shadcn/ui + Radix primitives the Pocket app ships —
build screens out of them directly; don't invent lookalike markup.

### No wrapper required (one exception)

Every component here reads its color/spacing from CSS custom properties set on
`:root` / `.dark` in `styles.css` — there is no theme-context provider to mount.
Just render the component; it's styled.

**Exception — `DatePicker`** reads `next-intl`'s locale context (`useTranslations`,
`useLocale`) and throws outside it. Wrap any composition that uses it:

```tsx
<NextIntlClientProvider locale="en" messages={messages}>
  <DatePicker value={value} onChange={onChange} label="Ex-date" />
</NextIntlClientProvider>
```

`Toaster` reads `next-themes`' `useTheme()` but degrades gracefully outside a
`ThemeProvider` (falls back to `"system"`) — no wrapper needed.

### Styling idiom: Tailwind v4 utilities over semantic CSS variables

Never write raw hex colors or arbitrary pixel values for things the token set
already names — style with the same semantic utility classes the components
themselves use. The family below is real and verified against the compiled
stylesheet (`styles.css` → `_ds_bundle.css`):

| Purpose         | Classes                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface         | `bg-background` (ground), `bg-card` (surface), `bg-card-2` / `bg-muted` / `bg-secondary` (raised surface), `bg-popover`, `bg-accent`                                                                                                                                                                                                                     |
| Text            | `text-foreground` (ink), `text-muted-foreground` / `text-text-2` / `text-text-mute` (muted), `text-card-foreground`                                                                                                                                                                                                                                      |
| Ink / state     | `bg-primary` / `text-primary` are ink (no brand accent). Colour has two jobs only: gain/loss (`text-success` / `text-destructive`, map shades `bg-heat-gain-1..5`, `bg-heat-loss-1..3`, `bg-heat-cash`) and the depot code blocks (`bg-code-*`, blocks only, never text). Warning and info are ink. Tinted fills pair `/10` with the `-strong` text tier |
| Borders / lines | `border-border` / `border-line` (decorative row dividers), `line-strong` (control outlines, >= 3:1, drawn as `shadow-[inset_0_0_0_1px_var(--line-strong)]`)                                                                                                                                                                                              |
| Radius          | `rounded-box` (cards, dialogs), `rounded-pill` (every control: buttons, inputs, selects, switches, chips), `rounded-tile` (map tiles, logos), `rounded-cell` (tiny map cells)                                                                                                                                                                            |
| Elevation       | Flat: no resting shadows (`shadow-card` is empty). `shadow-modal` only for floating overlays                                                                                                                                                                                                                                                             |
| Numbers         | Tabular numerals are on app-wide; `tabular` re-applies them where needed. `font-mono` is Jost with tabular numerals (there is no mono face)                                                                                                                                                                                                              |
| Controls        | `h-hit` / `min-h-hit` / `size-hit` (44px, every control); `tracking-label` + `uppercase` for button and switch labels                                                                                                                                                                                                                                    |

Dark mode is a `.dark` class toggle on an ancestor (normally `<html>`), not a
separate component prop — every token above already has a `.dark` value, so
components re-theme automatically.

`Table`'s cell typography isn't baked into `TableCell` (weight/role varies by
column) — compose with the exported string constants: `TABLE_LABEL`,
`TABLE_SUBLABEL`, `TABLE_VALUE`, `TABLE_VALUE_STRONG`, `TABLE_SUBVALUE`. See
`Table.prompt.md` / the `Holdings` preview for the pattern.

### Where the truth lives

- `styles.css` (imports `_ds_bundle.css`) — the full compiled token set and every
  component's real Tailwind output. Read it before guessing a class exists.
- Each `components/<group>/<Name>/<Name>.prompt.md` — per-component API notes.
- One typeface, Jost (weights 300, 400, 500, 600), for everything; figures use
  tabular numerals. It loads via a Google Fonts `@import` in `styles.css`, and
  `--font-jost` is the variable `font-sans` and `font-mono` read.

### Building a screen: compose, don't reinvent

Real composition from this DS (a holdings card):

```tsx
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Badge,
  TABLE_VALUE,
  TABLE_VALUE_STRONG,
} from "pocket-ui";

<Card className="w-full">
  <CardHeader>
    <CardTitle>Holdings</CardTitle>
    <CardDescription>Across all portfolios, incl. cash</CardDescription>
  </CardHeader>
  <CardContent>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Instrument</TableHead>
          <TableHead>Class</TableHead>
          <TableHead className="text-right">Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell className="font-medium">Vanguard FTSE All-World</TableCell>
          <TableCell>
            <Badge variant="outline">Equities</Badge>
          </TableCell>
          <TableCell className={TABLE_VALUE_STRONG}>€20,663.20</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </CardContent>
</Card>;
```

Overlays (`Dialog`, `Sheet`, `DropdownMenu`, `Popover`) render inline in their own
portal — no separate mount point needed; just render them where the trigger lives.

### Which overlay: task tier, refinement tier, or chrome

Pick by what the overlay _is_, not by breakpoint — the breakpoint is handled inside
the primitive, not by choosing a different component per viewport:

- **Task tier** (forms, detail views, anything the user is "inside" for more than a
  glance — add/edit portfolio, add/edit holder, transaction detail, add-transaction) —
  `DialogContent` with a `size` (`sm` 480 / `md` 600 / `lg` 880 / `xl` 1080). One
  mounted tree: full-screen page below `md`, a centered card at `md:`+, switched in CSS
  (`max-md:`/`md:` classes on the same element), never `{isDesktop ? <A/> : <B/>}` — a
  JS branch on a media query unmounts one tree and mounts the other, which loses
  whatever the user typed the moment they resize or rotate across the breakpoint. Pass
  `mobileHeader={{ title }}` for the mobile back-chevron + title row, and `footer` for
  a pinned, non-scrolling action bar (accepts `true` for a bare portal slot when the
  form's own submit button self-portals via `useSheetFooter()`).
- **Refinement tier** (filters, quick pickers — a glance-and-dismiss, not a place you
  "are") — `Popover`/`DropdownMenu` on desktop, a compact `Sheet` on mobile. These _can_
  still pick their component via a `useMediaQuery` JS branch — losing an unsaved filter
  selection on resize isn't a real regression the way losing a half-typed form is.
- **Chrome** (contextual bars that coexist with app navigation, e.g. a selection-mode
  action bar) — not a `Dialog`/`Sheet` at all; register with
  `useFullScreenOverlayRegistration` so `BottomNav` hides itself while a task-tier
  overlay is open, without the bar itself trying to be a modal.

`Sheet` (built on `vaul`, not Radix Dialog — drag-to-close) is now refinement-tier
only; it's no longer the task-tier "mobile modal."
