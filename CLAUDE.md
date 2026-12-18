# CLAUDE.md — Doughalulator

A live dough-planning app for a pizzeria, in daily use. This file is the technical working
picture: how the code is organised, what every rule protects, and the decisions already made.
`README.md` is the plain-words companion — the app, the two Google notebooks and every folder.
Keep both true.

Guiding principle for every change: **clean seams and ruthless simplicity. When in doubt,
build less.**

## Working rules

1. **All work happens directly on `main`** (owner's choice, July 2026): commit there and
   `git push origin main` — no feature branches, no pull requests unless asked. The deploy
   workflow re-runs lint + tests + build on every push and publishes only green builds, so a bad
   push cannot take down the live site.
2. Never push with a failing gate: `npm run typecheck && npm run lint && npm test && npm run build`.
3. Finish work completely, keep the tests green, and add a plain-words row to the version history
   in `README.md`.
4. **If the working tree looks stale or wrong, `git fetch origin && git checkout -B main
   origin/main` — the remote is the source of truth.** Nothing is ever lost; it just needs
   restoring.
5. Two documents, and only two: this file and `README.md`. No further markdown in the repo —
   knowledge goes in whichever of these two owns it.
6. **The repo is public. Real sales figures never enter a test fixture.** Backend fixtures use the
   100-ball / 1% arithmetic in `fullDay`; any check against the owner's real nights is a one-off
   replay in the scratchpad, never committed.

## Folder rules

- `src/app/` — the shell. `App.tsx` holds only the header band (date, status, mode nav), the
  form state + engine wiring, and WHICH tab is showing; each tab's feature folder owns its whole
  page top to bottom (v1.25.0, owner's ask: "easy to differentiate between this tab and the
  others") — `twoPm/TwoPmPage` ends with History, the Dough Bible and the comparison graph,
  `eon/EonPage` with History and the Dough Bible, `temps/TempsPage` with its own TempHistory and
  the temp graph. `engine.ts` is the composition root that wires the pure engine to real
  storage, network and clock; `main.tsx` is the entry; `styles.css` is the whole design system.
  `ErrorBoundary.tsx` (v1.27.0) is the deliberate one class component: a render crash shows a
  styled "nothing typed has been lost — reload" card instead of a blank page, because the screen
  is rebuilt from phone storage on every open and a malformed cached entry must not read as "the
  app is gone".
- `src/core/` — pure calculation logic ONLY. No React, no I/O, no `Date.now()` inside; dates and
  data are passed in as arguments. Every core function is tested.
- `src/config/` — every tunable constant (balls per tray, batch size, season dates, rounding rules,
  station list…). Change numbers here, never in core.
- `src/data/` — the two bibles (`doughBible.json`, `peachBible.json`) plus `bibles.ts`, the single
  place that loads them. Real data — **never alter a number**.
- `src/features/<feature>/` — UI, one folder per page or piece. Two folders draw — `graphs/`
  (the bible comparison) and `temps/` (the temp line graph) — both hand-rolled SVG, no
  charting library, no CDN, sharing `graphs/chartMath.ts` for scales and ticks. The bible
  chart's geometry lives in `chartMath.ts` (pure, tested) so the curve's one guarantee is
  provable rather than eyeballed: the smoothing is **monotone cubic**, which cannot overshoot
  between two thresholds — an ordinary spline draws dough no threshold asks for and dips below
  zero at the bottom end.
- **The temp graph is a line graph, at the owner's explicit ask (Aug 2026)** — it REPLACED the
  v1.21.0 dot rows. X is TIME: the last 3 (date, slot) moments any station was read, labeled
  slot-over-date; the shaping is `temps/tempChart.ts` (pure, tested). Y is a FIXED 28–50 °F
  scale split at 40 — 28–40 GOOD wash, 40–50 DANGER ZONE wash — the owner's own thresholds,
  re-chosen v1.26.0 (their freezer runs ~32 °F, their word, so it fits the same scale). A
  reading past 50 draws as an accent arrow out the top AND raises a red `.setout` box above
  the chart ("Too high — check foods · check chicken", station: figure slot date) — words were
  moved OFF the plot because data lines crossed them; the box fires for hot readings on
  UNSELECTED stations too (`overLimitReadings`), a food-safety fact never hides behind a pill.
  Below 28 mirrors quietly in ink with its figure. STRAIGHT segments — a missed slot breaks
  the line, never interpolates. **No tap readout and no crosshair** (owner removed them,
  v1.26.0): the graph is for shape, History for numbers. The station pills above it
  multi-select, persist per phone (`temppicks`), and colour lines by PICK ORDER from four
  measured hues (large blue → boli purple → warn ochre → small red; worst pair ΔE 18.8 CVD /
  19.6 normal on paper) — eight per-station hues were measured and don't exist: every teal
  collides with the Large blue. The pill wears its line's dot, so the pills are the legend.
  The tab's History card (`temps/TempHistory.tsx`) shows each station's LAST temp only, one
  line each (owner's ask — last-3 wrapped and read as clutter), sharing the graph's phone
  cache. `Today's temps` opens by default (`defaultOpen` on `Collapsible`; a session's own
  tap still wins). Each temp input wears a save chip driven by
  `engine.recordStatus(date, 'temps')` — the temps record's OWN state, never the whole
  date's, or a busy dough side makes a saved temperature look unsaved (it did). The dough
  pages follow the same rule (v1.31.0): the 2 PM page's "saved" tags read
  `recordStatus(date, 'day')`, the EON page's `recordStatus(date, 'eon')`. The header pill
  is the one place that speaks for the whole date.
- **The Graphs drawer stays SIMPLE (owner's choice, Aug 2026).** A Gap view, a Table view and a
  one-sentence summary were built, shipped in v1.18.0, and removed at the owner's ask in
  v1.19.0 — one chart, the pill rows and the tap readout are the whole surface. Don't re-add
  views to this card without being asked. (For the record, should a diverging view ever come
  back: red/green measured ΔE 7.2 under colour blindness — use red/blue at 21.2.)
- **The graph's two lines were re-coloured against a measured floor, not by eye** (v1.17.0).
  The reference line is `--ink`, NOT `--ink-mute`: against the warm size hues the grey scored
  ΔE 11.9–14.8 for ordinary colour vision (floor 15) and as low as 5.2 for colour-blind readers
  (floor 8) — three of five views genuinely unreadable. `--ink` scores 26.8 worst case. If a
  size hue ever changes, re-run the check before shipping; don't re-pick by taste.
- `src/services/` — Google Sheets clients, transport, phone storage, the sync engine, the mapping
  layer, and `sheets.ts` (the two `/exec` addresses). **Core never imports services.**
- `apps-script/` — `dough/Code.gs` and `temps/Code.gs` are the real code inside the two
  spreadsheets; `test/` holds the in-process fake Google that runs those exact files.
- `design/` — the four original screenshots. They are the record of layout and wording only; the
  visual ground truth is now the token block at the top of `src/app/styles.css`.

## Domain glossary

- **Sizes** — the five dough sizes: **Indi** (individual), **Small**, **Large**, **Sic** (Sicilian), **Boli**.
- **Ball** — one lump of dough, ready to become one pizza.
- **Tray** — a tray of dough balls. Balls per tray: Indi 11, Small 8, Large 6, Boli 6.
- **Singles** — loose balls not on a full tray. **Sicilian is counted as singles only** (no trays in inventory); its *make*-tray holds 3 balls and it is always *displayed* as balls.
- **Sicilian never goes negative same-day** (owner's rule, Aug 2026): it is never set out and used the same day, so it simply runs out. Its `left` floors at 0, it is never in `setOutTrays`/`shortageSizes`, and tomorrow's make is the plain need — NOT the need plus a shortfall that was never covered. Every other size still sets out and still replaces its shortfall. The EON outlook clamps it the same way, for the same reason — being short of TOMORROW cannot mean dipping into same-day dough, which is what its summary line describes.
- **Boli** — special dough, never in the bible. Rule: always top the count back up to 6 trays.
- **Batch** — one mixer run of dough = 11 trays.
- **Bible** — the lookup table mapping a sales figure to dough needed per size. Regular bible Sept 1 – June 30; **peach bible July 1 – Aug 31** (peach season), chosen by the record's date.
- **Shorthand sales** — sales typed small mean thousands: an entry **under 100** is multiplied by 1,000 (2.2 → 2,200; 99 → 99,000); 100 and above is literal; 0 stays 0. (v1.13.0 — matched to the owner's other app, which has always used this cutoff.)
- **2 PM session** — the afternoon count + calculation: what we have, what tonight will use, what tomorrow needs, what to make, and the batch count (always rounded UP to whole batches unless Round down is tapped, v1.36.0).
- **salesLeft** — today's forecast − current sales: the selling still to come tonight.
- **EON session** — End Of Night: final count + final sales, and the outlook against tomorrow's need — all five sizes, Boli against its 36-ball target (0 when closed tomorrow).
- **EON outlook** (`record.outlook`, ported from the owner's other app so the two match): per size, `diff` = have − need in balls and `trays` = the NEAREST tray, signed — `sign(diff) × round(|diff| ÷ perTray) || 0`, where the `|| 0` kills the `-0` a sub-tray shortage would otherwise produce. Sicilian is balls-only on screen and clamped at 0. PM sales is not on screen (the owner asked for it gone) and not computed in the app at all: the Dough Log derives it for the `PM Dough Use` tab.
- **Tomorrow's forecast on the EON page overrides the 2 PM one.** The box shows the afternoon's figure as its PLACEHOLDER until something is typed (v1.31.0 — as the box's value it snapped back the moment it was backspaced to empty, so it could never be cleared and retyped); a typed figure wins (`needSource: 'manualForecast'`), and clearing it hands back. It is screen-only, like the EON Boli count: the sheet holds neither, so both live on the phone that typed them (a re-read keeps them, v1.32.0; another phone never sees them).
- **PM use** — dough used since 2 PM = Estimated Dough After Gang − EON count. A count that ROSE reads as a NEGATIVE figure (v1.33.0 — it read blank before; see the audit note under Storage & sync). **`deriveUse` in `dough/Code.gs` is the ONE definition** of PM, AM and All Day use (v1.30.0); the app's own copies (`pmUse`, `computeAmUse`) were removed in v1.31.0 once nothing read them. The app writes none of the three use tabs.
- **AM use** — dough used before 2 PM = the previous close's EON count − this afternoon's 2 PM count. The previous close is yesterday's, or for a Tuesday, Saturday's across the empty closed Sunday and Monday (`previousClose`, v1.37.0 — owner's choice Dec 2026, replacing "yesterday exactly"; see Storage & sync). Blank when there is no such close. Recorded on `AM Dough Use` by the Dough Log, same as PM.
- **All Day use** (v1.30.0) — AM + PM for the same date, both halves known, against the night's takings; the `All Day Dough Use` tab. With both halves it is simply close-to-close — the 2 PM count cancels out of the sum. The self-building bible learns from all three kinds of point together.
- **Stations** (walking order, for the temps page): Pizza 1, Pizza Lowboy, Pizza 2, Slice, Salad, Reach-In, Walk-In, Freezer.
- **Temp slots** — before 11:00 → Morning; 11:00–17:00 → 2 PM; after → Night.
- **Past midnight** (v1.27.0) — a close finished after 12:00 AM belongs to the evening that just
  ended, i.e. YESTERDAY's date, but a fresh open lands on the new calendar day. Before
  `smallHours.before` (05:00, in config) the date card says "Past midnight — still closing out
  last night? … tap ◀" and leaves the choice to the person; in the small hours the app moves
  NOTHING by itself, date or temp slot.
- **Coming back to the app** (v1.31.0, owner re-chose Oct 2026) — a phone that keeps the app in
  memory used to come back the next afternoon still on yesterday's date and the morning's temp
  slot, so today's numbers filed under yesterday and 2 PM temps overwrote the morning's. Now the
  `visibilitychange` → visible path re-asks the clock (`onReturn` in `App.tsx`), but only after
  05:00 and only for what the CLOCK put there: the slot moves if the clock's slot changed since
  it last picked one (a slot tapped by hand in the same period stays), and the date moves to
  today only if it is one the clock vouched for — `clockDays`, which at an open in the small
  hours holds both the calendar day and last night, so stepping ◀ to close last night still
  moves on next afternoon. A date picked by hand stays put. Small hours: touch nothing, not even
  the remembered values, or a 1 AM wake would forget what to move that afternoon (and a Morning
  slot under last night's date would file 12:30 AM readings into last night's Morning).

## Design system (v1.5.0 — ported from the owner's other app)

- **The tokens at the top of `src/app/styles.css` are the ground truth.** Palette: page `--bg
  #f3ece0`, cards `--paper #fbf7ee`, fields `--input #f1eadb`, ink `#1f1b15`, accent (burnt red)
  `#b3321b`; sizes Indi `#2f6b3a`, Small `#b3321b`, Large `#1b6fa8`, Sic `#c94a7a`, Boli `#7a3b8e`.
- **Type:** Fraunces (headings, the batch numeral), Inter Tight (words), JetBrains Mono (every
  figure and micro-label) — self-hosted latin subsets via Fontsource, imported in `src/app/main.tsx`.
  No CDN.
- **One flat background, and it must stay that way.** `--bg` is painted on `html`, `body` and
  `.page`, with `color-scheme: light` declared on `html` and in `index.html`. Without that
  declaration a phone's auto-dark-theme inverts bands of the page — that is what the black strips
  were. No gradients anywhere (the count-card wash is a single `color-mix()` background colour).
- **Home-screen identity is deliberate** (v1.27.0): `public/manifest.webmanifest` (standalone
  display, the paper colours) plus `apple-touch-icon.png` / `icon-512.png` rendered from
  `favicon.svg`. Without them iOS tiles a grey screenshot and Android keeps browser chrome.
  There is NO service worker, on purpose: the sync engine already owns offline for DATA, and a
  hand-rolled shell cache is exactly the kind of silent-staleness machinery this app avoids —
  the one cost is that a cold open needs signal once per browser-cache lifetime.
- One global stylesheet of tokens + component classes; no framework, and **no inline `style=`
  except to pass a `--size` value**. Numbered badges are one global sequence (00 date, 01 sales,
  02 counts, 03 day's work, 04 by size, 08 EON outlook, 09 temps).
- **The FINAL SALES card blinks while the sales are owed** (v1.37.0, owner's choice). When any
  count box is filled and final sales is blank, `finalSalesMissing(form)` in
  `features/eon/formState.ts` puts `needs-sales` on the card: a 2px `--accent` outline on the
  `outline-blink` keyframe, held steady under `prefers-reduced-motion`. The rule is the same
  tonight and on a past night opened from the sheet. Why: a night with no final sales loses its
  PM and All Day points for good. The Dough Log marks the same cell amber.

## Storage & sync facts

- **No save buttons.** `src/services/sync.ts` is a local-first autosave engine (dependency-injected,
  fully tested): every edit persists the raw FORM state to the phone (v2-prefixed localStorage via
  `src/services/local.ts`), a debounce flushes to the sheets, with online / page-hide / page-show /
  boot retry triggers, per-record ack-hash dedupe and single-flight flushes. `src/app/engine.ts` is
  where it gets its real dependencies.
- **A failed send has a clock behind it** (v1.10.0): a network-class failure arms a backoff ladder —
  10s doubling to a 5-minute ceiling — cleared the moment any send succeeds. A *rejection* never
  gets one (retrying a refusal teaches nobody anything), and a keepalive flush neither arms nor
  clears it. `offlineTargets` is per NOTEBOOK, so an unreachable temp log cannot make the dough log
  read OFFLINE — and so is the in-flight flag (v1.27.0), so SYNCING is only ever claimed about
  the notebook actually mid-send.
- **Each record's payload is its own content only** (v1.31.0). Since 1.30.0 the EON save carries
  just the closing count and final sales, so the old `DEPENDENTS` rule (a 2 PM edit re-dirtying
  the EON record) could only ever rebuild an identical payload the ack-hash then skipped — it was
  removed, and `engine.ts` no longer builds a day record for the EON payload. Verified byte for
  byte: every payload the app sends was identical before and after.
- **The temp Log logs a reading only when it is NEW or CHANGED** (v1.31.0). Every temps save
  carries the WHOLE day (all three slots — the dedupe hash needs a stable payload), and the
  script once appended every reading it carried: 16 readings became 136 Log rows, each copy
  stamped with that slot's latest edit time, and the graph's last-3-per-station read
  [2 PM, Morning, 2 PM]. `doPost` now reads each station tab's row FIRST and logs only readings
  that differ from what the tab already holds for that date and slot — which also absorbs
  resends after a timeout, a keepalive, or the 20 s lock wait outliving the app's 15 s timeout.
  A correction is a change, so it still lands as the newer entry. Don't "simplify" the app into
  sending one slot: the per-slot stamps and the whole-day payload are what keep the hash stable.
- **`action: 'recent'` on the TEMPS script** (`recentReadings` in `temps/Code.gs`) serves the temp
  graph: the last n (default 3, cap 10) Log entries per station, oldest first, read from the
  Log's tail with `getDisplayValues()` — this script never sees a Date object, and that stays
  true. Same deployment rule as the dough script: paste, then UPDATE THE EXISTING deployment.
- **`action: 'bibles'`** (`readBibleBuilds` in `dough/Code.gs`) is the only read that reaches the
  `New Bieblerb` tabs — `loadTabIndex()` walks `TABS`, which excludes them and the bible mirrors.
  It pairs each threshold's current value with its suggestion. A size under the gate (three
  distinct nights with a usable point, v1.30.0) is written `''` up there and MUST come back `null`: `Number('')` is 0, which would draw a
  suggestion of "make none" instead of "nothing to suggest yet". Adding a read action needs the
  owner to paste the script in and **update the EXISTING deployment** — a new deployment mints a
  new `/exec` address and the app loses the sheet on the spot.
- **`getLastRow()` counts content in ANY column**, so a stray note far down a sheet would push the
  next append past a gap of blank rows. `upsertRow` appends after the last row with a DATE in
  column A, worked out from the block it has already read.
- **`Check the log`** (Dough Tools menu, `checkLog`/`logProblems` in `dough/Code.gs`) reports in
  plain words what nothing else would notice: a moved heading, a day with more than one row (the app
  reads only the first, so the rest are invisible to it), and date cells it cannot read. Read-only —
  it writes nothing and adds no tab. Read-after-write verification was considered here and
  deliberately skipped: once the date match is timezone-safe and the headings are verified, its
  extra catch is small and it doubles the Sheets calls on every save.
- **Dates older than `KEEP_DAYS` (90) are dropped from the phone at boot** — but only when every
  record on them is confirmed and unrejected. `datesToPrune` is pure and tested; only the storage
  walk around it isn't, because vitest runs in `node` with no localStorage.
- **Three-outcome transport** (`src/services/client.ts`, never throws): ok · retryable
  (offline/timeout/HTTP/lock-busy) · rejected (script `ok:false` — parks that one record red with
  the reason, never blocks others, cleared by the next edit). Phone-write failures fall back to
  memory + network; both failing raises the red "not saved anywhere" state.
- **Blank ≠ zero end to end**: `toNumOrNull` in forms, `Maybe` in core, empty cells in payloads
  (they CLEAR sheet cells), blanks hydrate back as blanks on load.
- Saves are **merge-upserts by Date**, and since v1.27.0 **blank rows clear, they never create**:
  the derived tabs (`Final Make Amount`, `Estimated Dough After Gang`) travel on EVERY save —
  all-blank when their figure is unknowable — so a make
  saved earlier and then un-decided is RETRACTED from the sheet rather than left for the
  self-building bible to read as truth. The script skips an all-blank row for a date that has
  none, so this never appends date-only clutter.
- **The app is the only calculator.** The Dough Log holds no formulas — every number is worked out
  here and written into place. The one exception is the self-building bible, and since v1.30.0
  **the three use tabs are the script's**: after every EON save, `rebuildBibleHistories()` in
  `dough/Code.gs` runs `deriveUse()` over the recorded tabs (`2PM Dough Count`, `Estimated Dough
  After Gang`, `EON Dough Count` — never the use tabs themselves) and rewrites `AM Dough Use`,
  `PM Dough Use` and `All Day Dough Use` in full, one row per recorded night, then refits. The app
  writes NONE of those three tabs and no `New Bieblerb` row (a phone-local morning once vanished
  on a second phone or after a wipe and understated the day). Three kinds of point per night per
  size: AM = the PREVIOUS CLOSE's EON count − 2 PM count against the 2 PM row's Current Sales
  (yesterday's close, or Saturday's for a Tuesday — `previousClose`, v1.37.0; any other gap
  abstains); PM = Estimated Dough After Gang −
  EON count against EON Sales − Current Sales; All Day = the two added against EON Sales. A half
  drops on its own (no row or a blank count; a count that ROSE stays in as a negative,
  v1.33.0); the All Day point needs both halves; each point needs takings on its own scale, so a morning still counts on a
  night whose sales were never typed. Then per (bible, size, kind) an outlier rule: dough per
  $1,000 outside 1.5× the middle spread past the quartiles (`outlierFences`, median-of-halves;
  needs ≥ 4 points and a spread > 0 — a spread of zero cannot pick an outlier, and Sicilian is
  often 0). ONE pooled Theil–Sen per bible per size over every surviving point of all three kinds
  — the owner's words: "am pm and all day all as separate data and all together". Gate: ≥ 3
  distinct nights with a usable point. Every measured value is written; outliers are only marked.
  The `Ignored` column carries the reasons in words (row-level first — no close yesterday, no
  after-gang figure, no takings — then per size: Large not counted, Indi outlier). Bucket from the 2 PM row's Bible cell, falling back to the date rule. A stats block
  from column X of each build tab records Points / Nights / AM / PM / All Day / Ignored per size.
  Measured on the real log before shipping: whole-day-only left the regular bible 4–5 nights and a
  NEGATIVE Small slope; pooled gives 23–26 points from 15–18 nights (peach 53–61 from 29–31),
  mean |suggested − hand bible| Small 1.9% / Large 9.6% / Indi 17% / Sic 30% (peach 5.6 / 13.9 /
  19.8 / 38%). A common-slope model was tried and is worse on regular. Known and accepted:
  half-day points pull the LOW end down (peach Indi 10 at $3,000 vs the book's 20) because a
  half-day's baseline use is half a day's — the graph shows that gap; don't "fix" it by dropping
  half-days. `action=bibles` and the graph are unchanged. OLD PHONES still post `AM Dough Use`,
  `PM Dough Use` and `New Bieblerb` A–F rows: `headersFor` keeps validating them (the A–F
  slice(0,6); the 8-column use headers are supersets), they are never rejected, and the next
  rebuild overwrites them. `writeUseTab` rewrites each use tab's headings on every rebuild, which
  is what heals a notebook from before the `Ignored` column — until the first rebuild after a
  paste, a 7-heading tab would refuse an old phone's row (and with it that whole two-phase 2 PM
  save), so the README runbook is: paste → Re-run setup → Refresh new-bible suggestions →
  update the EXISTING deployment. Rebuild runs on EON saves and the menu item only: a 2 PM save
  flushes many times an afternoon, and the rebuild walks the whole log every time, so a
  never-closed night's morning is picked up at the next close. A consequence made deliberate:
  Erase all data empties the three use tabs and the fit history on the next refresh. **Watch
  item:** the rebuild runs inside every EON save, under the script lock, and Theil–Sen is O(n²)
  in points (~1.5 per night) — fine at today's size, but a few years in an EON save could
  approach the app's 15 s timeout. If saves ever slow, cap the fit to recent nights first.
- **The bible's SHAPE comes from the partials, its HEIGHT from the totals** (v1.33.0, audited
  Nov 2026 on the real log — 105 working days). The tank equation is the whole method, at four
  lengths: a morning, an evening, a whole day, and a whole unbroken run. The first three are the
  points the line is drawn through (they are what gives real use at SMALL sales figures — owner's
  words: "use totals but let's also use partials"). The fourth is `runTotals()` in
  `dough/Code.gs`: first close + everything made − last close, against the final sales of the
  days between. Every count in the middle cancels, so a miscounted tray cannot move it;
  `refreshBibleBuild` then scales the line by ONE factor so that, summed over those run days,
  it equals the dough really used (needs ≥ `MIN_RUN_DAYS` 10; the stats block shows `Run days`,
  `Per $1,000`, `Levelled by`). Why: the line through single days read Large and Indi 6–8% HIGH
  against the totals. Three causes were measured. (1) `half()` used to drop a morning whose count
  ROSE — 30% of Indi mornings, 37% Sicilian — which kept only the miscounts that went the other
  way; it now returns the signed figure, and the use tabs show the negative. (2) Medians of noisy
  single days, on a selected set of days (no Tuesdays, no risen mornings). (3) A closed-tomorrow
  night wrote a blank after-gang row, losing its evening and breaking the run —
  `dayRecordToTabWrites` now writes the counts as the after-gang figure and zero trays whenever
  `totalTrays === 0`. "Made" in a run is after-gang − that day's 2 PM count, the same definition
  the evening use rests on. A day with no row is shut on `CLOSED_WEEKDAYS` (Sun/Mon, owner) or
  when the last recorded day typed tomorrow's forecast 0; otherwise it is a working day nobody
  recorded and the run stops. A line with a slope not above zero publishes nothing. **Forecasts
  are never used here — only current sales and final sales** (owner's instruction). Tested and
  deliberately left alone, don't re-litigate: the Tuesday rule below (the owner chose it in Dec
  2026 over the Aug 2026 "yesterday exactly", which this audit had measured as moving no
  suggestion by more than a ball either way); the ratio outlier rule (drops high
  nights more than low, but removing it moves the answer ≤ 2%); pooling the three kinds; no "ran
  out" rule (only Sicilian ever closes at zero); rows above the highest recorded day ($16.2k)
  are an extension of the line; the suggestion is TYPICAL use, like the hand bible (owner). The
  evening figure rests on the gang making exactly the FINAL trays — owner confirmed they do
  (the exception is a "closed tomorrow" Saturday — see the Tuesday rule).
- **A Tuesday morning counts from Saturday's close** (v1.37.0, owner's choice Dec 2026, replacing
  the Aug 2026 "yesterday exactly"; 1.20.0 once reached back up to a week over ANY gap, which is
  not this). `previousClose(index, date)` in `dough/Code.gs`: yesterday's EON row as before;
  otherwise it walks back over `CLOSED_WEEKDAYS` (`isClosedWeekday`, now shared with
  `runTotals`) holding NO 2 PM, after-gang or EON row, at most 7 steps, to the last close. It
  returns nothing when (a) the walk meets an open weekday with no close; (b) a closed day holds a
  row — somebody worked it, so dough moved unmeasured (the stray Aug 16 copy blocks Aug 18 until
  it is RESET); or (c) the walked-to close's 2 PM row typed tomorrow's forecast 0. "Closed
  tomorrow" plans no make, and the one such Saturday with counts (Sep 2026) shows the gang made
  Tuesday's dough anyway, off the record: its evening reads far too low and is marked an outlier.
  Made before the close, the close counted it; made on the Tuesday morning, it would hide that
  morning's use. Nobody wrote down which, so it abstains. Yesterday's own close is NOT checked
  for tomorrow-0 (unchanged). Replayed on the real log (scratchpad, Dec 2026): regular +21–24
  points per size (to 209–219 from 91–95 nights), peach +4–7. Within recorded sales no
  suggestion moved more than a ball; the most was 2, at $17,750, past the highest night.
  `Levelled by` moved 0.04 at most (regular Sic). The Ignored text stays *no close yesterday*, because the sheet's
  grey rule matches it. `runTotals` is unchanged and still crosses a closed-tomorrow Saturday, so
  an off-record make there understates that run (known, small). README tells the owner to type
  Tuesday's forecast on Saturdays. Tests: `closedTomorrow()` in `backend.test.ts`; the two
  levelling tests' heavy Tuesdays now sit behind such Saturdays, so they stay off the line.
- **The Dough Log's look was applied by hand, through the Sheets connection** (v1.37.0, Dec 2026).
  No code writes it and none needs to.
  - What it is: tab order and colours by group (2 PM blue, close purple, use green, bibles red —
    the app's palette); the header row and Date column frozen; tinted, wrapped headings with each
    size in its colour; paper banding; column widths; one-line notes on the headings (2 PM, EON,
    after-gang, the use tabs, the New Bieblerb stats block).
  - 22 conditional-format rules. They change colour only; their formulas live inside the rules,
    never in cells. Grey = left out of the fit: the whole row for a row-level Ignored reason, one
    cell for a size-named one. Red = a negative use. Grey comes first, so it wins. Amber on EON
    marks a counted night's blank or 0 sales and a blank size beside counted ones. Amber on 2 PM
    marks a blank size and a blank Current Sales.
  - NO number formats on the record tabs: the app reads display values (Google rule 5).
  - The script keeps all of it. `clearContent` and the headings' `setValues` keep formats and
    notes, and `setFrozenRows(1)` leaves the frozen column. The exception is `writeBibles`'
    `clear()`: it strips the two mirrors' cell styling whenever the bibles change. Tab colour,
    widths and freezes survive even that.
  - The seven app-written tabs were sorted by date (Dec 18, outside save windows; values verified
    identical before and after). Sorting is safe because every read and write finds its row by
    date (`prepareUpsert`, `loadTabIndex`, `rebuildBibleHistories`). Never sort mid-save:
    `prepareUpsert` reads a row's position and writes to it a moment later.
- **A blank the phone never knew is never sent** (EON, v1.37.0).
  - The rule: an EON record BORN on this phone carries `typedKeys`. Born here means created by
    typing, or the blank record RESET leaves (`emptyEon()` in `sync.ts`). The list holds every
    box typed into it, emptied ones included (`applyEonEdit` in `engine.ts`). Its payload is
    Date plus the columns behind those boxes only (`eonPayload` → `onlyTypedEonColumns` in
    `mapping.ts`), or null when every kept column is blank.
  - A record TAKEN FROM THE SHEET has no list and sends the whole row, as before: the phone has
    seen every value, so its blank is a real blank. `applyFetchedToEntry` builds a fresh record,
    which is how a fetch drops the list. Entries saved before 1.37.0 have no list either.
  - Why (found Dec 2026): open a past night on a phone with no copy of it, and the form is blank
    until the date fetch lands (~0.6–2 s). Typing a missed final sales in that window rightly
    discards the fetch (`changeSeq`). But the whole-form payload then sent the four counts as
    blanks, and blanks CLEAR cells, so the night's closing counts were wiped from the Dough Log.
  - It needs no script change, because the merge-upsert is partial: `validateSave` checks, and
    `prepareUpsert` writes, only the keys a row carries.
  - A box typed and then emptied stays listed, so emptying it still clears the cell. RESET is
    still the way to take a whole night back. Typing only the closing Boli or tomorrow's forecast
    on a born-here record now sends nothing; before, it sent an all-blank row that the script
    refused as an empty save.
  - Known and left alone: the 2 PM page has the same window in principle, but its save also
    carries the derived make and after-gang tabs. A partial form works those out as blank and
    would retract them, so a column filter cannot fix it. It is rare (a past night, no phone copy,
    typing within ~2 s) and a separate job if the owner asks.
  - Don't "simplify" the list away, and never give a fetched record one.
- **No secrets** (v1.4.0, owner's explicit request), and since v1.12.0 **no Settings page either**:
  both `/exec` addresses are constants in `src/services/sheets.ts`. A per-device Settings page meant
  a wiped phone silently lost its connection and read "can't reach the spreadsheet" — which is
  exactly what happened to the owner's phone in Aug 2026. Built in, every device is already
  connected. **The addresses are therefore PUBLIC** — public repo, public site — so anyone who finds
  them can read or write those notebooks. That trade was made knowingly (Aug 2026) and is settled;
  the addresses are not secrets and must not be handled as though they were. Erasing a whole
  log stays unreachable over HTTP (the guarded **Erase all data** menu item); since v1.32.0 ONE
  date can be cleared (the app's RESET — see below), so the worst case is snooping, mess, or days
  cleared one at a time, recoverable from the sheet's version history. A test asserts the scripts
  refuse erase types over the web.
- Two-phone rules: date navigation paints the phone copy then background-fetches the sheet; dirty
  local wins, clean local is replaced; typing OR a confirmed save mid-fetch discards the fetch
  (`changeSeq`, v1.31.0 — the sheet may have answered from before a save that was already in
  flight; once it confirmed, the record looked clean and the OLDER sheet copy replaced the newer
  numbers, and the next keystroke pushed them back up); LOAD FROM SHEET is a force-pull with a
  dirty double-tap, the same `changeSeq` guard, and a drop if the date changed while it loaded.
- **RESET clears the open date on the phone AND in the Dough Log** (v1.32.0, owner's choice,
  Nov 2026). Before, the sheet kept the numbers and the next visit handed them back, and clearing
  every box sends nothing (an empty record builds no payload) — a mistaken day could not be undone
  from the app at all. `handleReset` calls `clearDateOnSheet` DIRECTLY (not through the sync
  engine: one deliberate tap, its answer shown on screen); the script's `type: 'clear'` →
  `clearDate()` is two-phase like a save, clears EVERY row carrying the date in every `TABS` tab
  with `clearContent` (never `deleteRow`), then rebuilds the use tabs. An old script answers
  `unknown type`, which the app turns into "the Dough Log needs its update". Temps are a
  food-safety record in the other notebook and are NEVER cleared by RESET. **This is the one
  erase reachable over the web — one date at a time; `wipeAllData` stays menu-only.**
- **The open date is re-read on every return to the app** (v1.32.0, `returns` in `App.tsx`) —
  since v1.34.0 from BOTH notebooks, the Temp Log's read under `TEMPS_SHEET_RECORDS` so neither
  fetch can clear the other's records — same guards as a date change, and silent when the phone copy is kept. A fetch that answers "no row"
  now CLEARS a clean phone copy (`NOTHING_FETCHED`) — that is a day the other phone reset; unsent
  edits stay. Because re-reads are now frequent, `applyFetchedToEntry` carries two things through
  from the phone's pre-fetch copy (`typedForms`): the tray/singles split wherever it still adds
  up to the sheet's total (`keepTypedSplit`, pure, tested), and the EON screen-only boxes
  (`EON_SCREEN_ONLY`: closing Boli, tomorrow's forecast) — no fetch can speak for those, and
  blanking them on every unlock mid-close would be a regression. A phone with no copy shows a
  sheet total as full trays + leftover singles (`countsRowToFields`, owner's choice).
- **A cleared temperature is a removal, and the Temp Log hears it** (v1.32.0). A box typed in and
  then emptied keeps its key with `''`; `tempsEntryToPayload` sends those as `removed: [{slot,
  station, time}]` beside `items`. The script empties the station cell, appends a Log line whose
  Temp is the word `removed` (the original line is never erased), blanks the Overview row if it
  was showing that reading, and `recentReadings` skips every earlier entry for that
  station/date/slot. A removal of something the tab never held is a no-op, so it can ride every
  save of the day. An old script ignores `removed` (and refuses a removal-only save as empty).
- **Values are checked, not trusted** (v1.32.0): `validateSave` takes a number (or numeric string)
  in every column except `TEXT_COLUMNS`, where a string must not start with `= + - @`; the temps
  script checks station names and clock times the same way. The addresses are public.
- **A payload that cannot be BUILT parks that record** (`DAMAGED_REASON` in `sync.ts`) instead of
  throwing out of the flush and stalling every later date.

## Things a review already found — don't reintroduce them

- **Every tab that carries Sales Left must allow a negative** (`NEGATIVE_OK` in `dough/Code.gs`).
  A lunch rush — sales by 2 PM already past the day's forecast — gives a negative sales-left,
  and the app writes it to `2PM Dough Count` AND `Look up Dough Use for PM`. Only the first was
  allowed, so the whole two-phase 2 PM save was refused on exactly those days (v1.31.0). The test
  posts the app's REAL `dayRecordToTabWrites` output, not a hand-built row — the hand-built one
  only ever hit the first tab, which is how it passed.
- **The importer's recorded figures win** (`scripts/import-history.ts`, v1.31.0). A recorded
  `finalDough` is written as the after-gang row; `finalDoughUnrecorded` writes an all-BLANK row
  (clears an invented figure, never creates one). Since 1.30.0 the after-gang figure feeds the
  PM and All Day points, so an engine-invented one would poison the self-building bible on a
  re-run. Run it with `npx tsx` (vite-node no longer ships with Vitest). A history entry may
  carry `forecastRounding` (v1.32.1) — the night's TAPPED forecast direction, passed to the engine
  as `forecastRound`; without it an imported night could land on a different bible row than it
  used. **Since v1.36.0 the importer replays under the rules history was made under**, not the
  app's: its own `cfg` keeps the $400 cap, and an untapped night gets the old slow-day direction
  (`oldForecastRound`), passed as a tap so the app — which now defaults to up — reloads it on the
  row it really used. In the old system's workbook an EON Sales of 0 means "not recorded" (blank), and its
  "Final Dough Amount at 2pm" is count + exact balls needed, NOT whole trays — an estimate, so
  the owner chose the engine's whole-tray after-gang figure for imported nights (Nov 2026).

- **The two 2 PM cards must read their trays from ONE place** (`twoPm/trayPlan.ts`, pure and
  tested). They worked it out separately once and drifted: the Day's Work pills showed the trays
  AFTER the batch rounding while the By Size table showed the plain bible plan, so a night that
  rounded up read "LG 16" on one card and "LG 15" on the next with nothing to join them (owner's
  screenshot, Aug 2026). The table now draws all three parts — PLAN, ROUND, FINAL — and FINAL is
  the tinted column, the same figure the pills show. `round` is measured as **final − plan**, never
  the option's requested delta: `buildBatchOption` floors Small and Large at zero trays, so a deep
  round-down can move less than it asked to, and reporting the request would promise a trim that
  never happened.
- **The forecast rounding is ONE switch drawn in two places** (v1.29.0): the foot of the Sales card
  and the Dough Bible drawer. Both mount `RoundingPills` against the same `record.rounding.forecast`
  / `forecastAuto` and the same `onForecastRound`, and neither owns any state — the direction is
  still resolved once per record before both lookups. Do not give the Sales card a `salesLeftRound`
  of its own: tonight's use and tomorrow's need would round opposite ways and every tray after them
  is judged on the mixture. The card's `BIBLE ROW n` reads `record.tonightRowMatched`, never a fresh
  `lookupBibleRow` — the engine returns null there whenever `salesLeft` is null or ≤ 0, while the
  raw lookup happily clamps 0 to the book's first row and would print a confident figure for a night
  nobody has counted. The wording is flat on purpose: the lookup only SOMETIMES rounds — an exact
  row does not move, both ends clamp, and a tapped round-down over `maxRoundDownGap` ($300) stays
  on the row ABOVE (about half of the between-row regular-bible figures, ≈40% of peach — the
  regular rows sit $400–$900 apart). "ROUNDED DOWN TO" would be a lie on all three; "BIBLE ROW" is
  true on every night, and the row sitting above sales-left is what shows the cap bit.
- **The two rounding pills are one either/or box** (`.rounding-row .pills`). Left loose in the row
  they wrap independently, because `.rounding-row .label` carries `margin-right: auto` and eats the
  free space: the Day's Work row really did drop "Round down" onto a line of its own, where it read
  as an unrelated button. The Graphs drawer's rows hold their pills directly and are deliberately
  outside that selector.
- **A total summed from `?? 0` is not the same as an answer.** `totalTrays` stays `null` until at
  least one size is counted: with every size contributing zero, "nothing to make" reads as a
  finished decision when the truth is "nobody has counted yet". Any new roll-up needs the same care.
- **A sheet fetch must clear what it speaks for before applying — and touch NOTHING else**
  (`takeFromSheet` in `services/sync.ts`, `DOUGH_SHEET_RECORDS` in `app/engine.ts`). The fetch
  only writes back records the sheet actually holds, so without clearing, a record the sheet
  lacks survives on screen *and* gets stamped synced. The sheet-truth stamp lands ONLY on the
  replaced types (v1.27.0): stamping every type once marked a dirty, unsent temp reading synced
  during a dough force-load, silently standing its retry down. Same scoping on the dirty guard:
  only dirt on the replaced types blocks a background merge, so a half-typed temperature never
  freezes the dough side, and `isDirty(date, types)` lets LOAD FROM SHEET warn only about edits
  it would actually replace. Both rounding TAPS count as record content, symmetrically — a
  forecast-round-only day must sync like a batch-round-only day does.
- **`mirrorBibles()` runs at boot for a reason.** `refreshBibleBuild()` gives up silently when a
  bible mirror tab is empty, so without a re-send the self-building bible would just stop after an
  Erase all data. The script no-ops on an unchanged hash.
- **A night's bible bucket is the script's call, not the app's** (v1.30.0). `eonRecordToTabWrites`
  no longer picks a Bieblerb tab at all; `deriveUse` buckets every night from the 2 PM row's Bible
  cell, falling back to the date rule — which is the same answer the app gave, and one place
  instead of two. A night with no 2 PM row falls to the date rule.
- **A keepalive flush confirms nothing, and must not be allowed to say otherwise.** It fires into a
  page that is going away and never hears back, so it may not mark a record synced (it already
  didn't), may not clear the offline flags, and may not stand down a pending retry. Any new
  post-flush bookkeeping needs the same `if (!opts.keepalive)` guard.
- **Setup mistakes must be told, not retried.** A typo'd address, a 404, or an HTML page instead of
  JSON are all `rejected` with plain-words reasons — retrying those forever just shows
  OFFLINE — WILL RETRY and teaches the owner nothing. Note `new URL('htps://…')` PARSES: a shape
  check alone waves a bad scheme through to fail at the network, which reads as network-class and
  (since v1.10.0) repeats on the ladder for ever. `addressProblem()` in `services/client.ts` guards
  both verbs — https anywhere, http only against localhost so the app can be tested.

- **The line-by-line review of v1.35.0** — what it found and fixed, so none of it returns:
  - **An edit's stamp is strictly newer than every stamp its record carries**
    (`edit` in `services/sync.ts`: `max(now, updatedAt + 1, syncedAt + 1)`). Dirty is
    `updatedAt > syncedAt`, and `Date.now()` can step backward or repeat a millisecond while a
    send is in the air; a plain `now` once let such an edit read as sent and never go. The sync
    tests' clock can now be set (`setClock`), backward included.
  - **A close is never answered "retry" for the rebuild that follows it** (`refreshAfterSave` in
    `dough/Code.gs`, also used by RESET's clear). The save has landed; a rebuild fault is
    recorded in the `rebuildProblem` script property, reported by *Check the log*, and cleared
    by the next good rebuild. The menu's Refresh still throws, so the full error is one tap away.
  - **The `bibles` save is validated like any other** (`biblesProblem`): a hex hash and, per
    bible, 1–200 rows of exactly five non-negative numbers. It `clear()`s both mirrors, so
    before this any text — a formula included — reached the notebook from the public address.
    The harness now models Google RUNNING `=`-text as a formula, so a test can see one land.
  - **Saves and clears must be dated 2020–2099, and every row must carry its save's own date**
    (`plausibleYear`). `runTotals` walks every calendar day from the first record to the last,
    so one public post dated 9999 would have made every close walk millions of days.
  - **The `date` read loads only `DATE_READ_TABS` (2PM + EON), `recent` only
    `RECENT_READ_TABS`** (+ Dough Make). Every tab KEY is still in the answer, null when not
    read. Anything needing another tab reads `range` — the importer's dry run does now, and so
    do the backend tests via `allTabs()`. Measured before: ~2.2 s per date read vs ~0.6 s ping.
  - **The warning box goes by the LATEST entry per station, date and slot**
    (`overLimitReadings`), the same rule `stationSeries` draws the line by. The Log keeps a
    corrected reading's original line, and the box kept warning about it.
  - **RESET reads the date's temps straight back** (`pullTemps` in `App.tsx`, shared with the
    date fetch). RESET never erases temperatures; blanking them until the next return made
    them look un-reset when they reappeared.
  - Considered and deliberately left: the temps `day` read is 2 Sheets calls per station
    (~2.3 s) — background-only, and halving it would cost the owner a Temp Log re-paste for
    ~0.7 s; the EON page's screen-only boxes (Boli, tomorrow's forecast) wear the same "saved"
    chip though the sheet never holds them (owner's design — ask before changing);
    `user-scalable=no` in `index.html` blocks pinch-zoom (likely there to stop iOS zooming
    into a tapped box — ask before changing).

## Seven Google rules learned the hard way — do not relearn them

1. **A tab name is capped at 31 characters.** Google truncates longer ones, and two names that
   truncate alike collide silently: the second tab quietly becomes `Sheet2` and everything written
   to it vanishes. That cost an entire rebuild. `makeTab()` now throws if Google hands back a
   different name than asked for, and a test asserts every name fits.
2. **`getValues()` returns real `Date` objects** from date-formatted columns, not the text that was
   written. Anything matching rows by date must go through `normalizeDate`, which handles all three
   shapes — matching on the raw value silently appends a duplicate row on every save instead of
   merging. The test harness models this quirk deliberately, so the bug fails loudly.
3. **The spreadsheet's timezone is NOT the script project's** (v1.14.0). A date-only cell holds
   midnight *in the sheet's* zone; asking the `Date` object for `getFullYear/getMonth/getDate`
   answers in the *script's* zone, so a sheet running AHEAD of the script reads every date as the
   day before. The damage is not a wrong date on screen: the incoming payload's date is a plain
   STRING (never shifted) while the stored cell is a Date (shifted), so `upsertRow` stops
   recognising its own row and appends a fresh one on EVERY save, in silence. `normalizeDate` in
   `dough/Code.gs` therefore renders Date objects with `Utilities.formatDate(value, ssTimeZone(),
   'yyyy-MM-dd')`. A sheet running BEHIND the script is naturally safe, which is exactly why this
   hides. `temps/Code.gs` needs no such fix and must not be "corrected" into one: it matches dates
   on `getDisplayValues()`, so it never sees a Date object at all.
4. **Nothing but `assertHeaders` ever checks the columns are where the app thinks.** Every write maps
   a column NAME to a POSITION from this script's own header list; `validateSave` compares the
   payload against that same list, so both sides of that check are the app. `prepareUpsert` reads
   its block from **row 1, not row 2** — the same single `getRange`, no extra call — and refuses
   the save in plain words when a heading has moved. Since v1.27.0 saves are TWO-PHASE: every
   tab's block is read and its headings checked before the first write, so a refusal can never
   leave a half-written day. The temps script carries the same guards now (station tabs, Log,
   Overview incl. its positional station-name column, and last-DATED-row appends) — only the
   timezone rule stays dough-only, see rule 3. And the refusal/retry split is explicit
   (`refuse()` in both scripts): OUR OWN guards answer terminally in plain words; any OTHER
   throw (a transient Google service error) answers `retryable: true`, because a red
   "SHEET REFUSED" over Google's own hiccup is a message nobody can act on — the app's backoff
   ladder is the right tool there.
5. **The read path uses `getDisplayValues()`** — what a cell LOOKS like, not what it holds. Nothing
   in either notebook is formatted today (setup only sets a date format on column A), so this costs
   nothing, but a number column given a comma or a currency symbol would come back as `"$11,000"`
   and load as blank. The guard is a line in README telling the owner not to format those columns,
   deliberately in place of code: a converter would be a new function and a new code path for
   something that has never happened. If it ever DOES happen, strip the symbols in `cell()` in
   `services/mapping.ts` — do not reach for it before then.
6. **A range past the sheet's edge THROWS — rows AND columns.** A new tab stops at row 1000 and
   column Z (26); `ensureRows`/`ensureCols` grow it first. The 1.30.0 stats block runs X..AD, and
   with no column guard every EON save threw AFTER saving, answered "retry", and sat on OFFLINE —
   WILL RETRY for ever. The harness models both edges (and that a zero-row range throws), so a
   write past either fails in the tests; it once let column AD through in silence.

7. **Google reads the text "2 PM" as a TIME and shows it as "2:00 PM"** (v1.33.3) — in a heading
   as much as in a data cell. The Temp Log writes that slot name as a station-tab heading, a Log
   entry and an Overview cell. The app has always known (`normalizeSlot` in
   `temps/tempChart.ts`); the script's heading check (added 1.27.0) did not, so on the real sheet
   it refused EVERY temperature save straight after the `setup()` that had written the heading —
   unnoticed for months because no reading was saved in between, and invisible in the tests
   because the fake Google kept the text as text. The harness now models it (`CLOCK_TEXT` in
   `apps-script/test/harness.ts`), and `asWritten()` in `temps/Code.gs` turns what a cell shows
   back into what was written before any comparison. Tolerate how Google shows it; don't fight
   the cell format — a tab already in that state then needs no repair and Re-run setup cannot
   put it back. Anything new that compares a SHOWN value with written text needs `asWritten`.
   And a lesson about deployments from the same week: **archiving a deployment switches its
   address OFF (404)**. The owner archived the ones the app used; `sheets.ts` had to follow.

## Engine facts worth remembering

- **`bibleCompare.ts` is for the GRAPH, not for a night.** `traysForNeeds`/`batchesForNeeds`
  divide PLAINLY — need ÷ balls-per-tray, fractions kept — and assume nothing on hand. That is
  the owner's own definition (Aug 2026) and it is the only footing on which two bibles compare;
  it is deliberately NOT a night's make, which rounds each size up to a whole tray and subtracts
  what is left. Peach's `trays`/`batches` JSON columns stay UNUSED: they are binder reference,
  they disagree with the app's own tray maths (17 where the app says 17.98), and regular has no
  such columns at all — using them would make the two books incomparable. Don't "fix" this.
- `runDoughCalculation(inputs, bibles, config)` → `DoughDayRecord`;
  `runEonCalculation(eonInputs, dayRecord | null, bibles, config)` → `EonRecord`. Both pure;
  bibles and config are always passed in; blank inputs are `null` and stay null.
- **Under 11 trays the batch count still runs the mixer once.** `batchDown` floors at 1 batch, so
  a round DOWN can ADD trays; the Day's Work chip says "one-batch minimum" there (v1.31.0), never
  "rounded up" under a lit Round down pill.
- **Bible lookup** (v1.36.0): exact row wins; outside the range clamp to the nearest end; between
  rows it rounds **UP** — every night, unless Round down is tapped (`forecastRound ?? 'up'` in
  `core/dough.ts`). A tapped round-down takes the row below, never by more than `maxRoundDownGap`
  ($300); a wider gap stays on the row above. The direction is resolved ONCE per record, before
  both lookups, because it shifts the use and the need and with them every tray after. There is
  no slow day any more: until 1.36.0 both forecasts under $13,000 rounded down on their own (the
  owner's other app still does) — see owner default #7 for why it went.
- **Sicilian minimum** (v1.13.0): `make` floors at `sicMinimum.make` (1) unless `sicMinimum.waiverAt`
  (8) or more are already on hand — and only when Sicilian was actually counted, so a blank size
  still makes nothing. Moot on a closed tomorrow.
- **The batch rounds UP** (v1.36.0): to the next whole batch whatever the remainder, unless Round
  down is tapped (`batchRound ?? 'up'`); tapping the pill already in force hands the night back to
  up. Both `batchDown` and `batchUp` are still built so either pill can be tapped. (The remainder
  rule — down at 1–2 over, 1–5 on a slow day — is gone; see owner default #7.)
- **Tray adjustment leans LARGE**: `LG = ceil(0.6 × n)`, Small takes the rest, so Large is strictly
  ahead at every delta (2 → 0 SM / 2 LG; 4 → 1/3; 7 → 2/5). A round-down mirrors it.
- Tomorrow forecast typed 0 = **closed tomorrow**: zero need/make everywhere including Boli, no
  batch choice. Blank tomorrow = unknown, not zero.
- `left` keeps raw negatives; the shortfall is a per-size **set-out** (whole trays) and tomorrow's
  make = need − left replaces it (dough conserves). salesLeft 0 → use 0; negative → use 0 +
  `negativeSalesLeft`.
- Boli top-up counts trays AND singles toward 36 balls; the EON check includes Boli vs that target.
- Batch round-down floors at 1 batch when there is dough to make; the tray adjustment leans LARGE
  (`LG = ceil(0.6 × n)`), never below 0, whole delta to the only counted one of the pair.
- `npm run dev` starts the preview. The four gates are wired into CI.

**Owner-chosen defaults (don't change without asking):**
1. The EON check INCLUDES Boli against its 36-ball target (0 on a closed tomorrow).
7. **Everything rounds UP; rounding down is a tap** (Dec 2026, v1.36.0). The bible lookups and the
   batch count both round up unless Round down is tapped; the tapped bible round-down is capped at
   $300. This REPLACED the slow-day rule and the batch remainder rule (Aug 2026, from the owner's
   other app), which in turn had replaced "the owner taps one, the engine never picks". Why: the
   shop was dipping into same-day dough (an EON close below what 2 PM made) on most nights, and a
   scratchpad replay of 25 real nights through the engine put most of it on those two round-downs
   — every winter day counted as slow. Always-up cut the replay's negative nights by about 40%
   with the same total batches: tomorrow's make subtracts whatever is left, so rounding only moves
   dough a day earlier. A 70/30 tray split was tried with it and scored worse; the split stays
   60/40. Accepted consequences: a past night opened in the app recalculates under these rules on
   screen (the Dough Log keeps what was made), and one that is EDITED re-sends its make and
   after-gang figures under them; the app no longer matches the other app on slow days. A
   direction still always exists, so `Final Make Amount` and `Estimated Dough After Gang` (and,
   derived from the latter by the script, the PM use) fill without a tap. That supersedes the old
   default #3 below.
2. Night temps slot stays "after 17:00".
5. **Temps are typed, never copied forward** (Aug 2026). LOAD LAST TEMPS was removed: it wrote the
   previous readings straight into the current slot with the current clock time, i.e. it filed
   measurements nobody took. Pre-filled temperature logs are records falsification and are what an
   inspector looks for. Do not re-add a "copy last readings" affordance in any form — ghost text,
   placeholder, autofill — without the owner asking for it explicitly. NOT the same thing, and
   allowed (v1.34.0): a date's OWN readings read back from the Temp Log and shown under that same
   date and slot (`fetchDayTemps` → `action: 'day'`), as the dough side shows the Dough Log's row.
   Before, temps existed only on the phone that typed them, so the move to the new web address
   (fresh phone storage) showed every past date blank. A loaded slot carries no `times` stamp, and
   `tempsEntryToPayload` sends ONLY stamped slots — a loaded reading is never re-filed as a new
   measurement, nor pushed back over a correction the other phone made since. Editing a loaded slot
   stamps it and it goes whole, as always (the script logs only what changed). Don't "simplify"
   the stamp check away, and don't give a fetch a `times` value.
6. **The closing Boli count stays off the sheet** (Aug 2026). `EON Dough Count` has no Boli column
   and `PM Dough Use` no Boli use, so the EON Boli count is screen-only: it feeds the outlook and
   the phone; it survives re-reads on that phone (v1.32.0) and is blank on any other. The owner chose to keep the Dough Log's
   layout untouched over recording it. Written down in README so it can't surprise anyone.
3. ~~Sheet columns depending on the tapped batch choice stay blank until a choice is tapped.~~
   SUPERSEDED by #7 — a direction always resolves now, so those columns always fill. What DOES
   stay blank is the two **Rounding** columns: they carry the owner's TAP (blank = up), never the
   resolved direction, or a reloaded night would freeze tonight's answer and stop re-resolving.
4. Sicilian never goes negative anywhere: no same-day set-out at 2 PM (`left` floors at 0) and its
   outlook diff clamps at 0 too. Separate from the v1.13.0 minimum, which floors the MAKE at 1. This REPLACED an earlier default that had EON Sicilian shortfalls
   reporting at full strength — superseded Aug 2026 by the owner's rule and by their other app,
   which clamps it identically.
