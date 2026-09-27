---
name: Kiss
description: Set a kiss at your liquidation price.
colors:
  ground: "#0e0f11"
  panel: "#17191c"
  panel-2: "#1d2024"
  rung: "#26292e"
  rung-strong: "#353a41"
  ink: "#ebe8e3"
  ink-2: "#b4b8be"
  ink-3: "#8a9098"
  kiss-red: "#ff5a5f"
  kiss-red-ink: "#ff7b7f"
  bar: "#3a3f46"
  ok: "#7fd4a3"
  warn: "#e8b54d"
  ground-day: "#f6f5f2"
  panel-day: "#ffffff"
  panel-2-day: "#f0eeea"
  rung-day: "#e2dfda"
  rung-strong-day: "#cfcbc4"
  ink-day: "#16171a"
  ink-2-day: "#454a51"
  ink-3-day: "#60666f"
  kiss-red-day: "#d8323a"
  kiss-red-ink-day: "#c0272f"
  bar-day: "#c9c5bf"
  ok-day: "#1f7a4d"
  warn-day: "#8a5a00"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.5
  status:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    letterSpacing: "0.02em"
  figure:
    fontFamily: "Geist Mono, ui-monospace, SF Mono, Menlo, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    fontFeature: "tnum"
rounded:
  hairline: "1px"
  sm: "4px"
  md: "6px"
  lg: "10px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.ink-2}"
    textColor: "{colors.ground}"
  button-secondary:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-quiet:
    textColor: "{colors.ink-2}"
    padding: "0 8px"
    height: "36px"
  input:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.figure}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "36px"
  segment-checked:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    height: "32px"
  rung:
    textColor: "{colors.ink-2}"
    typography: "{typography.figure}"
    padding: "0 12px"
    height: "30px"
  rung-spot:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
  rung-trigger:
    textColor: "{colors.kiss-red-ink}"
  offers-panel:
    backgroundColor: "{colors.ground}"
    rounded: "{rounded.md}"
    padding: "12px"
  proof-card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: "24px"
  notice:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
---

# Design System: Kiss

## Overview

**Creative North Star: "The Depth Ladder"**

Kiss is a trading instrument, read at a desk at night beside a terminal. Its one screen idea is an
order-book ladder turned into a risk ladder. Prices run down the rungs, each rung carries the
modelled chance of the price touching it, and the makers' signed offers post onto the trigger rung
the way bids post onto a book. Everything else is quiet so that the ladder, the live price and the
trigger can be read at a glance.

The surfaces are near-black and flat, separated by hairline rules rather than boxes or shadows.
Density is that of a trading tool: 30 px rungs, 36 px controls, 14 px body, and every number in
tabular figures so columns never shimmer as prices tick. Colour is almost absent. The one accent,
Kiss red, belongs to the live price and the trigger, so the eye goes to the only two numbers that
matter.

Every figure says where it came from: a mainnet position, a cover read from the cover cluster, a
maker's signed quote, or the model. The label sits beside the number in the tertiary ink, never in
a tooltip.

**Key Characteristics:**
- Night-desk dark by default, with a daylight variant built from the same roles.
- One accent (Kiss red) for the spot price, the trigger and the proof. Nothing else is red.
- Hairline rules and tonal steps instead of cards and shadows.
- Tabular figures everywhere; Geist Mono for prices, amounts and addresses.
- Native controls (radios, fieldsets, buttons) styled, never re-implemented.

## Colors

A graphite night palette with a single warm red, and a paper-white daylight twin with the same roles.

### Primary
- **Kiss Red** (`kiss-red`): the spot marker, the trigger rung's bar and hairlines, and the
  proof card's border (mixed down with the rung colour). It is never used as a large fill.
- **Kiss Red Ink** (`kiss-red-ink`): red text. The trigger price, the headline chance, the cover
  page's trigger and the proven price. It is lighter than Kiss Red so small text holds 6.5:1 or more
  on every dark surface.
- **Trigger Wash** (Kiss Red at 10%, 8% by day): the trigger rung and the offers panel under it,
  the only tinted area on any screen.

### Neutral
- **Ground** (`ground`): the page. Also the background of inputs and the offers panel, so fields
  read as cut into the surface.
- **Panel** (`panel`) and **Panel 2** (`panel-2`): one and two steps up. They mark the spot rung,
  hover rows, the proof card, notices and the checked segment.
- **Rung** (`rung`) and **Rung Strong** (`rung-strong`): hairline rules between rows (rung) and
  the borders of controls (rung strong).
- **Ink** (`ink`), **Ink 2** (`ink-2`), **Ink 3** (`ink-3`): primary text, secondary text and
  labels, source notes. Ink 3 is the floor. By day it is `ink-3-day` so it holds 4.7:1 even on the
  trigger wash.
- **Bar** (`bar`): the chance bars on every rung except the trigger's.
- **Ok** (`ok`) and **Warn** (`warn`): the Tripped status and warning notices. They always come
  with a word, never alone.

### Named Rules
**The One Accent Rule.** Kiss red marks the live price and the trigger, and through the trigger
the offers and the proof. If something else wants red, it is not important enough.

**The Word Beats the Hue Rule.** Status is carried by its word (ARMED, TRIPPED, EXPIRED) and a
shape (an outlined, filled or dashed square). Colour only reinforces it.

## Typography

**Body Font:** Geist (with ui-sans-serif, system-ui)
**Figure Font:** Geist Mono (with ui-monospace, SF Mono, Menlo)

**Character:** A neutral grotesque for words and a matching mono for numbers. Numbers look like
data, words look like a calm voice, and neither shouts.

### Hierarchy
- **Display** (600, 2rem, 1.2): the How it works page title. The cover page's title uses the same
  size at 500, with the trigger price inside the sentence in Kiss Red Ink mono.
- **Headline** (500, 1.5rem, 1.25rem under 900 px, 1.2): the ticket's risk sentence, "13.5%
  chance SOL touches $116.86 in the next 24 h". The chance is set in Kiss Red Ink.
- **Title** (600, 1rem–1.25rem, 1.2): section titles, such as "The vault, from chain" and "Quoting
  now".
- **Body** (400, 0.875rem, 1.5): all running text; reading columns stop at 68ch.
- **Label** (500, 0.8125rem): field labels in Ink 2. Hints and source notes drop to 0.75rem in
  Ink 3.
- **Status** (600, 0.75rem, 0.02em, uppercase): the cover status words, with a 7 px square mark.
- **Figure** (Geist Mono, 0.8125rem, tabular): rung prices, chances, amounts, addresses and inputs.

### Named Rules
**The Tabular Rule.** Every number on every screen uses tabular figures (`font-variant-numeric:
tabular-nums` on the body), so digits never move sideways as prices tick.

**The Plain Words Rule.** The wordplay lives in the wordmark and the tagline only. Controls,
statuses, amounts and errors use plain trading language: cover, trigger, window, payout, premium.
Never "insurance".

## Layout

The cover page is a two-column desk inside a 1320 px frame. The ladder takes the left 7 fr and the
ticket the right 5 fr (at least 320 px), 32 px apart. The ticket is sticky 16 px from the top, and
a 1 px rule divides the columns. The ticket comes first in the DOM, so on phones and for keyboard
and screen-reader users the risk sentence leads. Grid puts the ladder on the left only on wide
screens.

Under 900 px everything is one column, ticket then ladder, with 16 px gutters. Wide tables (the
makers table, the model table on How it works) scroll inside their own box. Page grids use
`minmax(0, 1fr)` tracks so a wide child can never widen the page. Under 640 px the rung grid
tightens to 70 px | 1 fr | 96 px, and My covers turns its table rows into two-column cards.

Spacing runs on a 4 px base: 4, 8, 12, 16, 24, 32, 48. Rows and fields use 8–12 px, groups 24 px,
sections 32–48 px. Reading pages (How it works, the cover page) cap at 760–920 px.

## Elevation & Depth

Kiss is flat. Depth comes from tonal steps (ground → panel → panel 2) and hairline rules, never from
shadows. There are two exceptions, both functional. The wallet dialog floats over a dimmed backdrop
with one deep shadow. The checked segment carries an inset 1 px ring instead of a border, so it
doesn't shift its neighbours.

### Shadow Vocabulary
- **Dialog lift** (`box-shadow: 0 24px 48px -12px rgb(0 0 0 / 0.55)`): the wallet dialog only,
  over a `rgb(8 9 10 / 0.6)` backdrop.
- **Segment ring** (`box-shadow: inset 0 0 0 1px var(--rung-strong)`): the checked segment only.

### Named Rules
**The Hairline Rule.** Separate with a 1 px rule in the rung colour before reaching for a box. A
box is for things that act together (the offers panel, the proof card, a notice), not for layout.

## Shapes

Corners are small and consistent. Controls, notices and the offers panel are gently squared (6 px).
Segments sit inside their track at 4 px. The two objects that stand alone (the proof card and the
wallet dialog) are 10 px. Marks are nearly square: the status square at 1 px, chance bars at 1 px,
skeletons at 3 px. The rung list is a column of full-width rows with square ends; the trigger rung
adds an accent hairline above and below it.

## Components

### Buttons
Quiet and square-shouldered; the primary is inverted ink, not a colour.
- **Shape:** 6 px corners, 36 px tall (44 px for the ticket's main action), 16 px side padding.
- **Primary:** Ink background with Ground text, used for one action per view (Get offers, the
  best offer's Buy).
- **Secondary:** Panel 2 with a Rung Strong border; the border lifts to Ink 3 on hover.
- **Quiet:** transparent, Ink 2 text brightening to Ink on hover; for Disconnect and in-line
  actions.
- **Disabled:** Ink 3 text on a Rung border; a primary drops back to Panel 2. The cursor says
  not-allowed.
- **Focus:** a 2 px Ink outline, offset 2 px, on every focusable element.

### Segmented control
Native radios in a fieldset, styled as a track of segments (What to cover, market, side, window).
- **Track:** Ground, 1 px Rung border, 2 px padding.
- **Segment:** 32 px, Label type in Ink 2. When checked, it becomes Panel 2 in Ink with the inset
  ring. Focus is a 2 px outline on the segment.

### Inputs / Fields
- **Style:** Ground background, 1 px Rung Strong border, 6 px corners, 36 px tall, Geist Mono with
  tabular figures, the unit (USDC, $) set inside the field in Ink 3.
- **Focus:** the global 2 px Ink outline at 0 offset.
- **Error:** the border turns Warn and the hint below explains the problem in words.

### Navigation
The wordmark (three rungs with the middle one in Kiss Red, then "kiss") and four text tabs (Cover,
My covers, Makers, How it works) in Ink 2. The current tab is Ink on Panel 2. On phones the tabs
drop to their own row, stay on one line and scroll sideways if they must. The right side says
where numbers come from ("covers devnet · positions mainnet") and holds the wallet button.

### The Ladder (signature component)
A fieldset of native radios, one per rung. The browser supplies arrow keys and skips rungs that
can't be picked.
- **Rung:** 30 px row, hairline below. Columns: price (Figure, right-aligned), marks (Spot,
  Trigger, Liquidation, Entry, with their distance from spot in Ink 3), and a 6 px chance bar with
  the percentage.
- **Spot rung:** Panel background, a small Kiss Red triangle and "Spot 122.94" in Kiss Red Ink. It
  can't be picked.
- **Trigger rung:** the Trigger Wash with Kiss Red hairlines above and below. The price, chance
  and bar turn red, and the chance is computed at the exact trigger, as the headline is.
- **Offers panel:** a sibling of the trigger rung that continues its wash. Inside is a Ground panel
  with a Kiss-Red-tinted border listing each maker's signed offer: premium, σ, and a countdown to
  valid_until. The cheapest is marked "best" and gets the primary Buy.

### Proof card (signature component)
The hero of a tripped cover: Panel background, 10 px corners, a Kiss-Red-tinted border, 24 px
padding. It holds a plain-language lead ("Pyth published SOL/USD at $121.80…") and a hairline
grid of facts: feed, the proven price ± confidence to two significant figures, when Pyth published
it, the window, verification level, and the proving transaction.

### Status
Uppercase Status type with a 7 px square. Armed is an outlined square in Ink, Tripped a filled
square in Ok, Expired a dashed square in Ink 3.

### Notices
Panel background, Rung Strong border, 6 px corners, body text in Ink 2 with a bold lead in Ink.
Warnings tint the border towards Warn and set the lead in Warn.

## Do's and Don'ts

### Do:
- **Do** label every number with its source (mainnet position, the cover cluster, a signed quote,
  or model σ and "no drift") in Ink 3 beside it.
- **Do** keep Kiss red for the spot price, the trigger and the proof. The One Accent Rule.
- **Do** use native controls (radio, fieldset, button, dialog) and style them; keep the 2 px Ink
  focus outline visible.
- **Do** separate rows with 1 px rung-colour rules and step surfaces ground → panel → panel 2.
- **Do** give page grids `minmax(0, 1fr)` tracks and let wide tables scroll in their own box, so
  nothing scrolls the page sideways at 375 px.
- **Do** keep every text pairing at 4.5:1 or better. Ink 3 is the lightest text allowed on any
  surface in either theme.

### Don't:
- **Don't** use gradients, glows, drop shadows on cards, or decorative motion. Transitions are
  colour and background only, 120–160 ms on `cubic-bezier(0.16, 1, 0.3, 1)`. The one animation is
  the loading skeleton's slow opacity pulse, and all motion stops under `prefers-reduced-motion`.
- **Don't** put a second accent colour on screen, or colour a status without its word.
- **Don't** nest interactive controls inside a ladder rung. Offers sit beside the trigger rung so
  that pressing Buy can never move the trigger.
- **Don't** call a cover "insurance", or put the brand wordplay into controls, statuses or errors.
- **Don't** show a premium from anything but the maker's signed quote, decoded and checked in the
  browser.
