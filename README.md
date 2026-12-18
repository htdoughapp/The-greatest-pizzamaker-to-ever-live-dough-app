# Doughalulator — the Hot Tomato dough app

**Live at → https://htdoughapp.github.io/The-greatest-pizzamaker-to-ever-live-dough-app/**

It sits on the phone home screen as **Dough Tracker** (added through the browser's
"Add to Home Screen"). It works out how much dough to make tonight, checks that tomorrow is
covered, keeps the fridge temperatures, and writes all of it into two Google spreadsheets by
itself. There is nothing to press to save.

This page is the whole story: what the app does, how it is wired to Google, what every folder in
here holds, and what to do when something looks wrong.

---

## The three pages

| Page | What it's for |
| --- | --- |
| **2 PM** | The afternoon count. Type today's forecast, what's rung up so far, tomorrow's forecast, and what dough is on hand. It works out what tonight will use, what's left, what tomorrow needs, and how many trays to make — then rounds up to whole batches. **Round down is always there if you want less.** |
| **EON** | End of night. The closing count and the final sales figure. The outlook card then lays what's on hand beside what tomorrow needs, size by size, and tells you in trays and balls whether you're over or under. Tomorrow's forecast carries over from the 2 PM save; type in it and yours wins. |
| **STATION TEMPS** | The eight stations in walking order, three times a day — Morning, 2 PM, Night. The app suggests the right one by the clock, and checks again whenever you come back to it. |

That's the whole app. There is nothing to set up and nothing to connect — the two notebooks are
built in, so any phone that opens the page is already working.

### How the maths works, in ordinary words

1. **The bible.** A bible is a lookup table: a sales figure in, dough needed per size out. There
   are two — the regular one, and a peach-season one used July 1 through August 31. The app picks
   by the date; in peach season a toggle appears if you want to force the other one.
2. **Sales typed small mean thousands.** Type `11` and it reads $11,000. From 100 upward it is
   taken literally, so `100` is one hundred dollars. `0` stays `0`.
3. **Tonight's use** comes from the selling still to come — today's forecast minus what's rung up.
   **Tomorrow's need** comes from tomorrow's forecast. Both go through the bible.
4. **What to make** = what tomorrow needs, minus what will be left after tonight. If tonight is
   going to eat into dough you already have, that dough is flagged to **set out now**, and
   tomorrow's make replaces it — dough is never counted twice.
5. **Sicilian is the exception.** It is never set out and used the same day, so it just runs out:
   it never shows a negative, it is never in the set-out list, and tomorrow simply makes what
   tomorrow needs.
6. **Trays into batches.** One mixer run is 11 trays. The app always rounds UP to the next whole
   batch — those few extra trays are the cushion that keeps a busy night out of tomorrow's dough.
   **Round down is there when you want less**, and tapping it again hands the night back to round
   up. The tray difference is absorbed by Small and Large, leaning Large (60/40).
7. **The bible rounds up too.** Between two rows the app always takes the higher one — every night,
   whatever the forecast. **Round down** takes the row below instead, but never by more than $300,
   because that is more dough than one step should ever shed. The **Rounding** pair of buttons sits
   in two places — at the foot of the **Sales & Forecast** card, and in the **Dough Bible** drawer.
   They are one switch, not two: tap either and both move, because the same choice decides tonight's
   row and tomorrow's. Under **Sales left tonight** the card prints `BIBLE ROW` and the figure, so you
   can see which line of the book that money is looked up against. On a night when the $300 limit
   stops a round-down, that row simply stays *above* your sales-left figure — the number shows you
   the limit held, rather than the card telling you it rounded down when it didn't.
8. **Sicilian never drops to nothing.** If fewer than 8 are on hand, at least 1 gets made.
9. **Boli** is never in the bible. Its rule is simply: top the count back up to 6 trays.

Typing `0` for tomorrow's forecast means **closed tomorrow** — nothing to make. Leaving it blank
means *unknown*, which is not the same thing, and the app treats it that way throughout.

---

## The two Google notebooks

Both live in the owner's Google account.

1. **Hot Tomato Dough Log** — every 2 PM and end-of-night record, one row per day across ten
   record tabs, plus read-only copies of both bibles and the two self-building "New Bieblerb" tabs.
2. **Hot Tomato Temp Log** — an Overview of the latest temperatures, one tab per station, and a Log
   tab that keeps every reading ever taken, with clock times, forever — each reading once, plus
   every correction.

Each notebook has a small machine inside it: open the sheet → **Extensions → Apps Script**. That
code comes from the `apps-script/` folder in here.

- **There are no passwords**, and since August 2026 the two web addresses are **built into the app**
  rather than typed into it. That is why a new or wiped phone now just works. The trade you chose
  knowingly: those addresses are published in the app's code, so anyone who goes looking could read
  your recorded nights or write junk rows into them. Nobody can erase a whole log — see below.
- Because of that, **erasing a log is not reachable over the web**. It is the
  **Erase all data** item in the spreadsheet's own menu (**Dough Tools** / **Temp Tools**), which
  asks before it acts. A test in this repo checks that the scripts refuse an erase sent over the
  internet. **One exception, chosen in November 2026:** the app's two-tap **RESET** takes the open
  date — one day — out of the Dough Log, so a day typed by mistake can be undone from the phone.
  That means someone holding the address could clear days one at a time; the log's own version
  history (File → Version history) is the way back if that ever happens. Temperatures are never
  erased this way.
- Each script is **deployed as a web app** (Deploy → Manage deployments) with "Execute as: **Me**"
  and "Access: **Anyone**". That is what produces the two long `/exec` addresses.
- The `setup()` function inside each script builds any missing tabs. It is safe to run again
  anytime — for example after adding a station to the temps script's `STATIONS` list.
- **Dough Tools → Check the log** looks the whole notebook over and tells you in plain words if
  anything is off: a heading that has been moved or renamed, a day that has ended up with two rows
  (the app only ever reads the first, so the second is invisible to it), or a date cell it can't
  read. It only looks — it changes nothing. Worth running if a day ever seems not to save.

### Setting up a phone

Nothing to do. Open the web address, add it to the home screen, and it is connected — the two
notebooks are built into the app.

**If an address ever changes** — creating a *new* deployment gives a new `/exec` address, while
updating an existing one keeps the old address — the app has to be told. That is one line in
`src/services/sheets.ts`, changed and pushed like any other change. Until then the app would say
it can't reach the sheet.

### What the Dough Log holds

The app works out every number and writes it into the right tab. The notebook is a plain record —
it holds no formulas, so nothing in it can break.

**How it is laid out** (tidied in December 2026 — colour and layout only, no number was touched):

- **The tabs run in the order a day happens**, each group in its own colour: the six 2 PM tabs in
  blue, `EON Dough Count` in purple, the three use pages in green, then the two bibles and the two
  `New Bieblerb` pages in red. On every tab the heading row and the Date column stay put while you
  scroll, and each size's heading wears its colour from the app.
- **Every heading on the 2 PM, close, after-gang and use pages has a note** — hover over it (or tap
  it on a phone) for a line saying what the column means. The block at the far right of each
  `New Bieblerb` page is explained the same way.
- **Three colours explain the numbers.** They change only how a cell looks, never what it holds:
  - **Amber** — something missing on a day that was counted: a final sales figure left blank or 0,
    a size left blank beside sizes that were counted, or a 2 PM row with no sales. Each one costs
    the new bible that night's points — see *To add a missed final sales* below.
  - **Grey**, on the use pages — left out of the new bible. The whole row when that part of the day
    could not be measured (*no close yesterday*, *no after-gang figure*, *no takings*); one cell
    when the **Ignored** column names that size.
  - **Red** — a count that rose, written down as a negative figure (see below).
- **Rows are kept in date order.** Nothing depends on where a row sits — every read and every save
  finds its row by the date — so sorting a page by column A is safe whenever nobody is saving: not
  during the 2 PM count and not during the close. A RESET leaves an empty row where its day was; a
  sort sends it to the bottom.
- *Re-run setup* and every save leave this look alone. The one exception: the two bible pages are
  rewritten from scratch if a bible itself ever changes, and lose their colours then.

**What each page holds:**

- **The 2 PM save** fills `2PM Dough Count`, `Look up Dough Use for PM`,
  `Look up Dough Use Tomorrow`, `Dough Make (estimate)`, `Final Make Amount` and
  `Estimated Dough After Gang`.
- **The EON save** fills `EON Dough Count`.
- Change any one number and the whole day is worked out and saved again. Each number shows a small
  green **saved** tag once it has reached the notebook.
- **The notebook fills the three use pages itself** — `AM Dough Use`, `PM Dough Use` and
  `All Day Dough Use` — after every end-of-night save, for every recorded night, from the counts.
  The morning is the last close-count minus the 2 PM count, against the takings by 2 PM. The last
  close is usually last night's; **a Tuesday counts from Saturday's close**, across the closed
  Sunday and Monday (your choice, December 2026). Any other gap — an open day nobody closed out, a
  row on the Sunday or Monday, or a Saturday that typed tomorrow's forecast as 0 — leaves that
  morning out rather than guessing. The night is the after-gang dough minus the closing count,
  against the takings since 2 PM. All day is the two added, against the night's total. Every night
  gets a row on each page, and the **Ignored** column says in words what that night could not
  teach and why: *no close yesterday*, *no after-gang figure*, *no takings*, a size *not counted*,
  or a night far outside the usual dough-per-dollar (*outlier*). A count that rose is not left out:
  it is written as a negative figure and kept, because a tray miscounted one way is cancelled by
  trays miscounted the other way. The figures are always written down; only the line-fitting skips
  the left-out ones.
- **The new bible builds itself from all three pages together.** One line per size through every
  morning, night and whole day that has takings to sit against — three kinds of point, not one,
  which is why each size of the regular bible now rests on about two hundred points from some
  ninety nights (December 2026), and why a night whose morning was miscounted still counts for its
  evening. Three nights in it starts suggesting, and it sharpens from there with nothing to press.
  The block at the far right of each `New Bieblerb` page says how many points and nights each
  size's line rests on and how many were left out as outliers.
- **Correcting a number by hand: which ones stick.** Fix a **count or a sales figure** on
  `2PM Dough Count` or `EON Dough Count`, then open that date in the app and tap **LOAD FROM
  SHEET** — the app takes the correction and works the whole day out again from it. Those two tabs
  are the only ones it reads. Everything else is a *result*: the two look-ups, the make, the final
  make and the dough after gang are replaced the next time that date saves, and the three use pages
  and the two `New Bieblerb` pages are rewritten after every close. Correct the count, not the
  answer.
- A night whose end-of-night sales came in below the 2 PM figure has no takings since 2 PM to
  measure against: its PM row still shows the dough and says *no takings*.
- **The closing Boli count is on screen only.** The end-of-night page asks for it and the outlook
  card uses it, but `EON Dough Count` has no Boli column, so it is never written down: it stays
  on the phone that typed it and is blank on any other. That is deliberate — it keeps your Dough Log's layout exactly
  as you built it. Say the word and it can be recorded instead.

### The old tracker's history is in there too

In August 2026 the previous tracking spreadsheets were replayed into the Dough Log through the real
calculation engine, so past dates are filled in. Things worth knowing:

- Old counts were whole-ball totals, so the app shows them as full trays plus the loose balls
  left over — the sheet never knew how they were actually stacked.
- Some early dates carry no Final Dough row: the real post-make figure was never recorded then, and
  inventing one would corrupt the dough-use maths.
- Days missing a final sales figure or a 2 PM record were left out on purpose. If those numbers
  ever turn up, `scripts/import-history.ts` can be re-run (dry → live → verify) — saves merge by
  date, so re-importing is safe.

---

### The app's own accounts (moved November 2026)

The app no longer depends on anyone's personal sign-ins. Everything lives under the app's own
Google account and the `htdoughapp` GitHub account:

- **The code** is this repository, `htdoughapp/The-greatest-pizzamaker-to-ever-live-dough-app`,
  with the old repository's full history carried over. It publishes to
  `https://htdoughapp.github.io/The-greatest-pizzamaker-to-ever-live-dough-app/`.
- **The two notebooks** are copies made from the app's Google account, so they hold every night
  recorded before the move, and the script inside each one came with it. Each script was then
  deployed from that account (Web app, "Execute as: Me", "Access: Anyone"), and those two `/exec`
  addresses are the ones in `src/services/sheets.ts`.
- **The old repository and the old notebooks are no longer used.** Nothing writes to them. Keep
  them read-only for a week or two as a fallback, then remove the app's account from their
  sharing or delete them.

GitHub Pages must be set to **Settings → Pages → Source: GitHub Actions**. The workflow in
`.github/` builds the site; "Deploy from a branch" would publish the raw source instead.

After the move, re-add the app on each phone: open the new link, Add to Home Screen, and delete
the old tile.

## Everyday things worth knowing

- **The app saves by itself.** Every number typed is kept on the phone instantly and sent to Google
  a couple of seconds later. There are no Save buttons.
- **The coloured dot** at the top left tells the truth: NEW NIGHT (nothing typed) → SAVED ON PHONE →
  SYNCING → SYNCED. OFFLINE — WILL RETRY means it is trying by itself — after ten seconds, then
  twenty, then forty, easing off to once every five minutes until it gets through. It also tries
  the moment the signal returns and the moment you come back to the app. A red dot means the sheet
  refused a save, or nothing could be saved anywhere.
- **LOAD FROM SHEET** brings a saved date back into the form — from the Dough Log on the 2 PM and EON
  pages, from the Temp Log on the Station Temps page. Any past date's temperatures also show up by
  themselves when you open that date, on any phone.
- **The Graphs drawer** (bottom of the 2 PM page) is the only place the self-building bible is visible. It loads nothing until you tap the button, so it costs a normal night nothing.
- **Every temperature gets typed.** There is no way to copy the last readings forward, on purpose:
  a temperature log is a record of measurements actually taken, and filling one in with yesterday's
  numbers is the exact thing a health inspector looks for. Opening a PAST date shows that date's
  own readings, in their own slots, as the Temp Log recorded them — that is reading the record, not
  filling one in, and those readings are never sent back unless one is changed.
- The **◀ ▶** arrows step a day at a time, and the date itself opens a calendar.
- **To add a missed final sales:** pick the night with ◀ or the calendar, open **EON**, and type
  it into **FINAL SALES**. The card blinks with a red outline whenever counts are in and the final
  sales is still blank, so a forgotten one is hard to miss. It is safe even before that night's
  numbers have come back from the notebook: a box you never typed in is never sent, so the
  closing counts already in the Dough Log stay as they are. Saving it counts as an end-of-night
  save, so that night's evening and whole-day figures join the new bible straight away.
- **On a Saturday, type Tuesday's forecast as tomorrow's**, not 0. A 0 tells the app the shop is
  closed tomorrow, so it plans no dough at all — and the dough the gang makes for Tuesday anyway
  goes unrecorded. That Saturday's evening then reads far too low, and the Tuesday morning after it
  is left out of the new bible.
- **Closing out after midnight?** The calendar has already turned, so a fresh open lands on the
  new day. Until 5 AM the date card reminds you: last night is yesterday's date — tap ◀ before
  entering the close. The app never changes the date in the small hours.
- **Coming back to the app on a later day** (it was left open in the background) moves it to
  today — after 5 AM only, and only if it was showing the date it picked for you; a date you chose
  yourself stays put. The temperature slot is re-picked by the clock the same way.
- **The first open needs signal.** Once loaded, everything typed keeps working offline and syncs
  itself later — but the page itself comes from the web, so a phone that has never opened it (or
  cleared its browser) needs a connection that first time.
- **Don't rename** the spreadsheets' tabs, their column headers, or the station tabs. The app finds
  everything by those exact names.
- **Don't reformat the number columns** either — no commas, no dollar signs. The app reads a cell
  the way it looks, so `$11,000` comes back as words rather than a number and that day would load
  blank. Leave the numbers plain and everything stays readable to it.
- The bibles the app calculates from live in this repo (`src/data/`). The bible tabs in the
  spreadsheet are a read-only mirror.

## If something looks wrong

- **Stuck on "will sync":** it is trying by itself and will get through when the connection comes
  back — nothing is lost in the meantime. If it stays stuck with good signal, the notebook's web
  address may have changed (see *Setting up a phone* above).
- **"This app isn't verified"** from Google during a re-setup is normal for personal scripts:
  Advanced → Go to… → Allow.
- **Anything bigger:** `CLAUDE.md` in this repo holds the whole technical working picture —
  start there.

---

## What's in this repo

Everything is in a folder. Only the two documents and the tool files sit loose at the top.

| Folder | What's in it |
| --- | --- |
| `src/app/` | The shell — the page itself (`App.tsx`), the wiring that turns typing into saves (`engine.ts`), the entry point, and the one stylesheet holding the entire design. |
| `src/core/` | The calculation brain. Pure maths, no screen and no internet — every function tested. |
| `src/config/` | Every tunable number in one place: balls per tray, batch size, season dates, rounding rules, the station list. Change numbers here, never in `core`. |
| `src/data/` | The two real bibles as data, plus the one file that loads them. **Never alter a number in these.** |
| `src/features/` | The screen, one folder per page or piece: `twoPm`, `eon`, `temps`, `graphs`, `history`, `bibleViewer`, plus `shell` and `shared`. Each of the three tabs owns its whole page in its own folder. |
| `src/services/` | Talking to Google: the autosave engine, the phone's own storage, the transport, and the mapping that turns a record into sheet rows. |
| `apps-script/` | The code that lives inside the two spreadsheets (`dough/Code.gs`, `temps/Code.gs`) and, in `test/`, a fake Google that runs those real files in-process so they can be tested here. |
| `scripts/` | The one-off history importer. |
| `design/` | The four original screenshots — the record of what goes on each page and how it's worded. Their colours and fonts are superseded; the design now lives in the tokens at the top of `src/app/styles.css`. |
| `public/` | The app icon. |
| `.github/` | The robot that tests and publishes every change. |

## Making changes

Any change pushed to the `main` branch is tested by GitHub and, only if everything passes,
published to the live address. Nobody ever uploads files by hand.

```bash
npm install     # once
npm run dev     # preview it locally

npm run typecheck && npm run lint && npm test && npm run build   # the four gates
```

All four must pass before a push — they are the same four the robot runs.

## Version history

| | |
| --- | --- |
| **1.37.0** | **A tidier Dough Log, more dough-use points, and a safe way to add a missed final sales.** (1) **The notebook is easier to read.** The tabs now run in the order a day happens, each group in its own colour. Headings and dates stay in view, and every heading on the 2 PM, close, after-gang and use pages has a note saying what it means. Amber marks something missing on a counted day, grey marks what the new bible left out, and red marks a count that rose. The record pages are back in date order (the April–August history had been sitting under November). Not one number changed: every date was read back before and after and they match. (2) **Tuesdays count now.** A Tuesday morning is measured from Saturday's close, across the closed Sunday and Monday. Before, every Tuesday morning and every Tuesday whole day was left out. Replayed on your real log, that adds 21–24 points to each size of the regular bible (the peach bible gains 4–7). Within the sales you have actually had, no suggestion moves by more than one ball; the most is two, at $17,750, above your busiest night. A Saturday that typed tomorrow's forecast as 0, or any row on the Sunday or Monday, still leaves that Tuesday morning out. (3) **Missed final sales.** The FINAL SALES card blinks red while counts are in and the sales are blank. Typing a missed figure on a past night is now safe even before that night has loaded, because the app sends only the boxes you typed in. Before, a figure typed in the first second or two could send that night's closing counts as blanks and wipe them from the Dough Log. **The Dough Log script should be updated once, for the Tuesday rule.** Open the Dough Data sheet → Extensions → Apps Script → paste in `apps-script/dough/Code.gs` → Save → Deploy → **Manage deployments** → pencil → Version: *New version* → Deploy. Then run **Dough Tools → Refresh new-bible suggestions** once. Do not use "New deployment". The other two changes need nothing. |
| **1.36.0** | **Everything rounds up now; rounding down is your call.** We were dipping into tomorrow's dough on too many nights, and a replay of recent real nights showed why: two rules were rounding DOWN on their own. A "quiet day" (both forecasts under $13,000) rounded the bible down — and every winter day counted as quiet — and the batch count shed up to five trays past a whole batch. Both rules are gone. The bible always takes the higher row and the batch always rounds up to the next whole batch; the **Round down** buttons are still there, and the bible's round-down now stops at $300 (it was $400). It does not mean making more dough: tomorrow's make takes off whatever is left, so it only means the dough is made a day before it is needed, and a few more trays are on hand at close. Past nights opened in the app now show the new rounding on screen — the Dough Log keeps what was really made — and the history importer still replays old nights under the old rules. |
| **1.35.0** | **A full line-by-line review of the whole app, in four parts** (the two Google notebooks, the dough maths, the saving machinery, and the screen). The dough maths came through with nothing wrong. **Fixed:** (1) an edit could be kept on the phone and never sent if the phone's clock ever stepped backward (a time correction, or a clock set by hand) — every edit is now stamped strictly newer than the last save; (2) the red "Too high — check foods" box kept warning about a temperature that had been corrected (a typo of 52 fixed to 35 still showed 52) — it now goes by the latest reading, exactly as the graph line does; (3) RESET left a date's temperatures blank until you next came back to the app, and then they reappeared — they are read straight back now (RESET has never erased temperatures); (4) in the Dough Log, a fault in the new-bible suggestions after a close made the phone show OFFLINE — WILL RETRY for ever although the close had saved — the close is now kept and *Check the log* says what went wrong; (5) the bible-mirror save, the one save the Dough Log never checked, now refuses anything but plain numbers (anyone holding the public address could otherwise have written a formula into the notebook), and a save dated year 9999 or filed under a different date than its own is refused. **Faster:** opening a date or coming back to the app reads 2 of the Dough Log's 10 pages instead of all 10 (the read took about 2.2 seconds). **Tidier:** each count box is named by its size for screen readers, drawer headings stay on one line, and three unused helpers were removed. **The Dough Log script should be updated once** (the app keeps working until you do): open the Dough Data sheet → Extensions → Apps Script → paste in `apps-script/dough/Code.gs` → Save → Deploy → **Manage deployments** → pencil → Version: *New version* → Deploy. Do not use "New deployment", and do not archive the one that is there. The Temp Log script needs nothing. |
| **1.34.0** | **Past temperatures show again, on any phone.** Open Station Temps and step back to an earlier date: its Morning, 2 PM and Night readings now come straight from the Temp Log, just as the 2 PM and EON pages always loaded their numbers from the Dough Log. Before, a temperature only ever showed on the phone that typed it — so after the move to the new web address (which starts every phone with empty storage), or on a new phone, or in a private window, every past date looked blank. Nothing was ever missing from the sheet. LOAD FROM SHEET on the Station Temps page now pulls the Temp Log too, and a "Loaded from the sheet" message no longer follows you onto another page. Readings loaded this way are never sent back as new measurements; changing one sends just that time slot, and the Temp Log records only the change. No script update needed — the Temp Log already knew how to answer. |
| **1.33.4** | **Moved to the app's own accounts.** The code now lives on the `htdoughapp` GitHub account and the two notebooks are copies owned by the app's Google account, with their scripts deployed from there. The app talks only to the new notebooks. Every past night came across in the copies. Re-add the app to each phone's home screen from the new link. |
| **1.33.3** | **Temperatures can be saved again.** The Temp Log's script was refusing every temperature save. The cause was Google itself: the script writes the column heading "2 PM", Google reads that as a time of day and shows it as "2:00 PM", and the script's own safety check then decided the heading had been moved. Nothing you did caused it, and Re-run setup could not fix it (it writes the same heading again). The script now reads the heading the way Google shows it. No readings were lost or changed. **This needs the Temp Log script updated once more:** open the Station Temps sheet → Extensions → Apps Script → paste in `apps-script/temps/Code.gs` → Save → Deploy → **Manage deployments** → pencil → Version: *New version* → Deploy. Do not use "New deployment", and do not archive the one that is there — that is the address the app uses. |
| **1.33.2** | Same fix for the Temp Log: the app now talks to its new web address too, so temperatures save again. |
| **1.33.1** | The app now talks to the Dough Log's new web address. While updating the script a new deployment was made and the old ones archived; archiving switches an address off, so for a short while the app could not reach the Dough Log at all. Nothing typed was lost — it stays on the phone and goes up on the next edit. **Worth remembering:** in Apps Script, never archive the deployment the app is using. To update a script, use Deploy → Manage deployments → pencil → *New version* on the existing one, which keeps the address. |
| **1.33.0** | **The new-bible suggestion is now built on totals, and it reads lower for Large and Indi.** A full check of the dough-use maths against your real log found the suggestion running 6–8% high on Large and Indi. The fix is the way a tank is measured: dough at the first close, plus everything made, minus dough at the last close, over all the sales in between. Every count in the middle cancels out, so one miscounted tray can no longer move the answer. That total now sets the *height* of the suggestion; the mornings, evenings and whole days still set its *shape*, which is what gives real use at small sales figures. Three things were dragging it off: mornings where the count came out higher than the night before were being thrown away (they are now kept, and show as a negative number on the use tabs, so miscounts cancel); a closed-tomorrow night was saved without its "dough after the gang" figure even though it is known exactly; and nothing stopped a line that sloped the wrong way from being published. On your log the suggestion now says, at $9,000 / $13,000: Indi 20 / 29, Small 120 / 174, Large 120 / 175 — so Small agrees with your bible, Large runs about 3–5% above it, and Indi about a fifth below. Forecasts are not used anywhere in this — only current sales and final sales. The bible-building tabs gain three columns showing what the height rests on (run days, balls per $1,000, and the levelling factor). **This needs the Dough Log script updated** — the same paste as before (open the sheet → Extensions → Apps Script → paste in `apps-script/dough/Code.gs` → Save → **Dough Tools → Re-run setup** → **Refresh new-bible suggestions** → Deploy → Manage deployments → pencil → *New version* → Deploy, the **existing** deployment). Until then the sheet keeps showing the old figures. |
| **1.32.1** | **The Dough Log is current through Nov 14.** The 53 working days from Sept 2 to Nov 14 that were kept in the old system were typed into the app itself, one day at a time, and each was read back from the sheet and checked against the old workbook before the next went in — counts, sales, rounding taps and batch counts all match. Final sales for Sept 2 – Nov 7 are the actual figures from the weekly DOR emails, which also filled four older nights that had a count but no sales (Aug 26, 27, 28 and Sept 1). Nov 13 has no final sales yet (that week's DOR hasn't been sent) and Nov 5 has no count in the old workbook, so it was left out. Still waiting on the Dough Log's script update: the AM / PM use tabs for these days fill in the first time **Refresh new-bible suggestions** runs on the new script, and the test entries on Aug 30, Aug 31 and Nov 15 can be removed with RESET once it is in. One small code change: the history importer now carries a night's tapped *forecast* rounding. |
| **1.32.0** | Six holes closed, found by testing the app against a stand-in sheet. **RESET now clears the sheet too:** tapping RESET twice takes the open date out of the Dough Log as well as off the phone, and tells you so — before, the sheet kept the numbers and handed them straight back, so a day typed by mistake could not be undone from the app. (Temperatures are never erased this way.) **Your trays stay your trays:** the sheet only stores ball totals, so reopening the app used to turn "22 trays" into "176 singles". The phone that typed a count now keeps it exactly as typed; another phone shows full trays plus the leftover balls. **The other phone's numbers show up:** the open date is re-read from the sheet every time you come back to the app, never over something you haven't sent yet — and the end-of-night Boli count and tomorrow's forecast now survive that re-read. **A temperature in the wrong box can be taken back:** clear the box and the station's cell empties, and the Log gains a line saying the reading was removed and when (nothing in the Log is ever erased). **One damaged day can't hold up the rest**, and **the notebooks refuse anything that isn't a number in a number column.** **This one needs both notebooks updated** — until then the app works as before, RESET just says the Dough Log needs its update: in each sheet → Extensions → Apps Script → paste in the new `Code.gs` (`apps-script/dough/` for the Dough Log, `apps-script/temps/` for the Temp Log) → Save → Deploy → Manage deployments → pencil → *New version* → Deploy — the **existing** deployment, so the address stays the same. |
| **1.31.1** | A tidy-up of the count cards. On **Current Dough Counts** the TRAYS and SINGLES labels now sit right on their boxes, the Sicilian card drops its "balls only" and "BALLS" wording (the box speaks for itself), and Boli reads *6 / tray · target 36* so the tray size leads like every other card. The little *saved* tag moved to the bottom edge of each count box so it no longer needs a gap under the label. On **By Size**, the set-out box says **Indi**, the same name the table uses. Behind the scenes a few unused bits of code were cleared out — nothing about the numbers or the sheets changed, and neither notebook needs updating. |
| **1.31.0** | Fixes from a full review of the app. **A busy lunch no longer loses the 2 PM save:** when sales by 2 PM were already past the day's forecast, the Dough Log refused the whole save (counts, make and all) — it now accepts it. **The Temp Log stops repeating itself:** every save carries the whole day, and the Log used to write all of it down again each time, so 16 readings came out as 136 rows with clock times nobody read them at, which also muddled the temp graph. Now each reading is written once, and a correction still shows as a new line. Rows already repeated stay where they are (the Log is never edited); the graph clears itself as new readings come in. **End-of-night saves won't get stuck on "OFFLINE — WILL RETRY":** the new-bible stats block runs past column Z, which a fresh Google tab doesn't have, so the notebook now adds the columns it needs. **Your numbers can't be swapped back for older ones:** if the app fetched a day from the sheet while one of your saves was still on its way, the older copy could replace what you'd typed — it now throws that fetch away. **Coming back to the app on a new day** moves it to today and to the right temperature slot (never before 5 AM, never a date you picked yourself) — before, a phone left open could file today's numbers under yesterday or 2 PM temps under Morning. Smaller things: each page's *saved* tags speak only for that page; the EON tomorrow-forecast box can be cleared and retyped (the 2 PM figure shows faintly until you do); a night under 11 trays says *one-batch minimum* instead of *rounded up* under a lit Round down; LOAD FROM SHEET can't paint one date's numbers onto another; the history importer now keeps your recorded after-gang figures; and code that 1.30.0 left unused is gone (nothing sent to the sheets changed — checked byte for byte). **This one needs both notebooks updated**, same dance as before, in each: open the sheet → Extensions → Apps Script → paste in the new `Code.gs` (`apps-script/dough/` for the Dough Log, `apps-script/temps/` for the Temp Log) → Save → Deploy → Manage deployments → pencil → *New version* → Deploy — the **existing** deployment, so the address stays the same. Then in the Dough Log, **Dough Tools → Refresh new-bible suggestions** once (and if you never did the 1.30.0 steps, **Dough Tools → Re-run setup** first). |
| **1.30.0** | The Dough Log gained an **All Day Dough Use** page, and the notebook now fills it and the **AM** and **PM** pages itself after every close, for every night on record, straight from the counts — so a morning no longer goes missing when the close was typed on one phone and the 2 PM count on another. Each row has an **Ignored** column that says in words what that night could not teach and why (a day after a closed day, no after-gang figure, no takings, a size not counted, a count that rose overnight, or a night far outside the usual dough-per-dollar). The **new bible now learns from all three pages together** — every morning, night and whole day is its own point — and skips the outliers and the miscounts. On the regular bible that took the Small line from a nonsense downward slope to within 2% of the hand bible, and gave every size twenty-odd points where it had four or five. Half-day points pull the very low end of a line down a little (peach Indi reads 10 at $3,000 against the book's 20); the graph shows exactly that gap and is otherwise unchanged. **This one needs the one-off update inside the Dough Log**, in this order: open the sheet → Extensions → Apps Script → paste in the new `Code.gs` → Save; back in the sheet, **Dough Tools → Re-run setup** (adds the All Day page and the Ignored headings), then **Dough Tools → Refresh new-bible suggestions** (fills the three pages for every recorded night); then Deploy → Manage deployments → pencil → *New version* → Deploy — the **existing** deployment, so the address stays the same. |
| **1.29.0** | The **Rounding** buttons are now on the **Sales & Forecast** card as well as in the Dough Bible drawer, and **Sales left tonight** shows the bible line it is read against — *BIBLE ROW 6,000*. It is one switch in two places, not two switches: tap either pair and both move. The wording is deliberately flat — never *rounded up* or *rounded down* — because the look-up does not always round: a figure sitting exactly on a row does not move, the ends of the book clamp both ways, and a round-down of more than $400 quietly takes the row above. Printing the row is true on all of those nights, and it finally shows why a tapped **Round down** sometimes changes nothing. The two buttons also stopped splitting across two lines, on this card and on **The Day's Work**, where *Round down* had been dropping onto a line of its own and reading as an unrelated button. |
| **1.28.3** | The bible's name (*Peach Dough Bible* / *Bible '26*) now sits **centred** over its table instead of tucked against the left edge, so it reads as the title of the book below it. |
| **1.28.2** | The rounding colours were backwards and are now switched: **rounding up reads green** and **rounding down reads red**, on both the batch chip and the ROUND column. Up means extra dough on the bench; down sheds trays the plan asked for, which is the one that can leave you short — so that is the one that speaks up. It also matches the rest of the app, where the EON outlook already shows a surplus in green and a shortfall in red. |
| **1.28.1** | The **By Size** table was hard to read across — eight right-aligned figures with nothing between them ran together. Every other column (USE, NEED, PLAN) now carries a very light **steel** stripe, header included, so the eye can follow a row straight across. The colour is deliberately a desaturated blue-grey, well clear of the five dough colours, so a stripe can never be mistaken for a size. |
| **1.28.0** | The **By Size** table now shows its work. It used to end in one TRAYS column holding the plain bible plan, while the pills on the card above showed the trays after the batch rounding — so a night that rounded up read *LG 16* on one card and *LG 15* on the next, with nothing on screen to join them. That column is now three: **PLAN** (what the bible asked for), **ROUND** (what the batch rule added or trimmed to reach whole mixer runs — red when it adds, green when it takes away, 0 when it left that size alone), and **FINAL**, which is the highlighted coloured box and the number you actually make. FINAL always matches the pills above it now, because both cards read the same worked-out figures instead of each doing the sum themselves. |
| **1.27.0** | The production-readiness pass, done after a full line-by-line review. **Four real fixes:** a force-load can no longer quietly mark an unsent temperature as saved; "Up to date ✓" now also compares the forecast-rounding tap, so a tap made on the other phone loads properly; a rounding tap alone now counts as something worth saving (both pills, symmetrically); and a half-typed temperature no longer blocks the dough side from refreshing. **The notebooks got tougher:** a save now checks every page's headings before writing anything, so a moved heading can never leave a half-saved day; a make that gets un-decided is now cleared off the sheet instead of lingering where the self-building bible would read it; Google's own hiccups now retry quietly instead of showing a red refusal nobody can act on; and the Temp Log got the same protections the Dough Log already had (moved headings refused, stray notes unable to derail saves or the graph). **New on screen:** a reminder on the date card after midnight (last night is yesterday's date — tap ◀), and if the app ever crashes it now shows a calm "nothing typed has been lost — reload" card instead of a blank page. **Under the hood, for whoever maintains this next:** proper home-screen icons and app identity (no more grey screenshot tile on iPhone), the whole toolchain brought current (React 19, Vite 8, Vitest 4, TypeScript 5.9, pinned to Node 22), stricter compiler and lint settings that read the actual types, dead styles and dead code removed, the one-off importer's stale Boli check fixed, and a step-by-step list added above for the day you move the app onto its own Gmail and GitHub account. All 310 tests pass. |
| **1.26.1** | Breathing room between the station buttons and the red too-high box on the temp graph. And both of the repo's documents — this page and `CLAUDE.md` — were trimmed to hold only information about the app and its code: stale references cleaned out, the folder list corrected. |
| **1.26.0** | The temps tab cleaned up on your marked screenshots. The graph's **danger zone is now 40–50** (the scale tops out at 50), and anything above 50 shows as an arrow out the top plus a **red warning box above the graph** — same style as the set-out dough alert — naming the station, the figure and when ("Pizza 1: 66° Night 8/20"). The words no longer sit inside the graph where lines crossed them out. The tap-to-read line is gone — **History now simply shows each station's last known temp**, one clean line each — and the temperature entry rows sit tighter so the list reads as one card. |
| **1.25.0** | The Station Temps tab got four asks in one go. **Every temp now wears its own save tag**: type or change a reading and its little chip goes *saving…* then *saved* the moment the Temp Log has it — before this, the tag watched the whole day including the dough numbers, so a saved temperature could sit there looking unsaved just because the dough side was busy. **History on this tab is now temp history**: each station's last three readings in plain words, newest in bold — the same figures the graph draws. **Today's temps starts open** — no tap to reach the boxes. And behind the scenes, each tab's code now lives fully in its own folder (2 PM, EON, Temps each own their whole page), so future changes to one tab can't trip over another. |
| **1.24.1** | Found by filling the log with your three nights of sample data: Google quietly reads the words "2 PM" in the log as a clock time and hands them back as "2:00 PM", which knocked that column out of order on the new graph. The graph now recognises both spellings, so the afternoon column sits where it belongs — between Morning and Night — and is labeled 2 PM. |
| **1.24.0** | The temp graph is now a **simple line graph**, replacing the dot rows. Time runs along the bottom — the last three reading moments, each labeled with its slot and date ("2 PM / 8/16") — and degrees run up the side on a fixed scale: **28–40 shaded GOOD, 40–60 shaded DANGER ZONE**. A bar of station buttons above it lets you draw one or more stations at once; your picks are remembered on your phone. A reading hotter than 60 becomes a red arrow pointing out the top with its real number and the warning **"Check foods / Check chicken"**. Tap the graph to read every shown station at that moment. |
| **1.23.0** | Little arrows in the **Dough Bible** table now point at the rows the night is standing on, just like your old app: **←TONIGHT** is the row for today's whole forecast, **←LEFT** is the row for the selling still to come (the exact row the maths reads for tonight's use), and **←TMRW** — in red, with the strongest highlight — is the row tomorrow's need comes from. They follow your rounding choice, share a row when the figures land together, and disappear on a day with nothing typed. |
| **1.22.0** | The forecast **Rounding** buttons moved off the sales card and into the **Dough Bible** drawer, where your other app has always kept them — rounding decides which bible row a look-up lands on, so it belongs with the bible. The little tag beside them now carries the rule itself (*AUTO · SLOW DAY = DOWN*), and the sentence that used to explain it under the sales fields is gone. |
| **1.21.1** | Tidy-ups, measured rather than eyeballed. The two graph drawers now sit **last on their pages** — Bible comparison after History and the Dough Bible on the 2 PM page, Temp graph after History on the temps page. Every card now sits exactly the same distance from the next (the Dough Bible card used to sit half as far from whatever followed it). And the small corner notes beside the section titles hold one line on a phone instead of wrapping — the sales one now just says *TOMORROW 0 = CLOSED*, since the $-shorthand teaches itself as you type. |
| **1.21.0** | A **Temp graph** drawer on the Station Temps page, shut until opened. Tap LOAD GRAPH and each station gets a row on one °F scale: its last three readings as dots — paler for older, solid for the newest, with the newest figure printed at the row's end — straight off the Log, so corrections show as the newer entry they are. Tap a row to read all three with their time slots and dates. The freezer's below-zero readings sit left of an emphasised 0° line. **Needs its own one-off update, this time in the Temp Log** — same dance as the Dough Log's: paste the script, update the existing deployment. Three days of made-up sample readings were written into the log at your ask so the graph had something to show; they fall out of view after one real day of readings. |
| **1.20.1** | Tightened before it ever reached your notebook: the morning figure now comes from **the day before only**. If the previous close isn't from yesterday exactly — a closed day in between, a gap in the record — that day is simply left out of the new bible, no guessing. Your call, to be extra safe, and it matches how the app itself works out the morning on screen. |
| **1.20.0** | More days now feed the new bible, and every one of them is a *whole* day. Before, the morning-plus-night sum was worked out on whichever phone saved the night — so if the closing count was entered on one phone and the next afternoon on another, or a phone was wiped, the morning silently went missing and the evening got recorded as if it were the whole day, dragging the suggestion low. Now the notebook works it out itself from what's already written in it: last night's close minus the 2 PM count for the morning (reaching back over closed days up to a week, so Tuesdays after a closed Monday count too), the after-gang dough minus the closing count for the night. A day it can only half-see is left out instead of under-counted. **Needs the one-off spreadsheet update** — paste the script and update the existing deployment, then run *Refresh new-bible suggestions* once from the Dough Tools menu. |
| **1.19.0** | The graph slimmed back down, at your ask. The Gap and Table buttons and the sentence under the chart are gone, along with the "05 Graphs" heading over the drawer — one graph, nothing extra. What stayed: the two bible buttons, the size buttons, tapping the graph to read a figure, and the labels. The chart itself got a light polish — slightly bigger axis numbers, a touch more height, and the suggested line drawn a shade heavier than the dashed bible line so the eye goes to the right one. |
| **1.18.0** | The graph now answers the question instead of leaving you to work it out. A **Gap** button draws just the difference between the two bibles against a zero line — red where your nights say make more, blue where they say make less — so you can see at a glance where the two part company, instead of trying to judge the distance between two lines running side by side. Under every view there is now **one sentence** saying what it means, e.g. *"Your nights say make more Small below $11,500 and less above it — biggest gap 46 fewer at $20,750."* Tapping the graph also shows the difference **as a percentage**, which matters for the small counts: 3 Sicilian off 7 is a big change, 3 Small off 276 is not. Red and blue, not red and green — the obvious pair is the one colour-blind eyes can't separate. |
| **1.17.0** | The graph, made readable. The two lines were genuinely hard to tell apart — not a matter of taste: measured against the standard for how far apart two colours have to be, three of the five views failed, and two failed the colour-blind test as well. The bible you have now is drawn in **black dashes**, the suggested one in the size's own colour, and the gap between them is **shaded in** so you can see at a glance where they part company. **Labels added**: the bottom says SALES $, the side says whether you're looking at balls or batches, and each line's last figure is printed at its end. The bottom axis now starts and ends just outside your bible instead of running from zero, so the lines fill the box. **Tap anywhere on the graph** and it tells you the sales figure, both numbers and the difference. And a **Table** button lists every row as plain figures for when you want to read rather than look. |
| **1.16.0** | A **Graphs** drawer at the bottom of the 2 PM page, shut until you open it. Tap **LOAD GRAPH** and it draws the bible you have now against the one your own nights have been quietly building in the Dough Log — sales along the bottom, and buttons to switch between the regular and peach books and between Indi, Small, Large, Sic and Batches. The dashed grey line is the bible as it stands; the coloured one is what your nights suggest. It remembers the last load, so it opens instantly and still draws with no signal. A book with fewer than three finished nights has nothing to suggest yet and says so. **This one needed a change inside the Dough Log** — the app had never been able to read those suggested numbers. |
| **1.15.1** | Two tidy-ups on the set-out box and the Boli row. The red **SET OUT NOW** heading now stays on one line instead of spilling onto two — it reads as a banner again rather than a paragraph, and it holds that line on any phone. And **whole trays only** has gone from the Boli row: the row already shows it. **not counted** still appears there when you haven't counted Boli, because that one is worth knowing — it means Boli is left out of tonight's batch total. |
| **1.15.0** | Four small things on the 2 PM page, brought back from your other app. The rounding line under the batch number now tells you what actually moved — **▴ rounded up · +2 trays · +2 LG** instead of just "rounded up from 41" — in red when it rounds up and green when it rounds down. The **Planned** line drops the "· 3.7 batches" decimal and just says the trays. The **set-out** box says what the old one said — *Set out now — tonight dips into same-day dough*, then plainly *Small: 3 trays* — and the sentence underneath it is gone. And the **Boli** row now reads in balls all the way across (HAVE 24 · TARGET 36 · MAKE 12) with its tray count moved out to the right, lined up under the TRAYS column — so reading straight down that column gives trays for Indi, Small, Large and Boli, and Sicilian is the only one in balls. |
| **1.14.0** | Housekeeping you'll never see, on the machine inside the Dough Log. Three things that could have gone wrong silently now can't. **The date matching is timezone-proof:** if the spreadsheet's time zone had ever drifted from the script's, every save would have quietly added a *new* row for the same day instead of updating the old one, for ever — that's now impossible. **The app refuses to write if a heading has been moved:** rename or reorder a column and it stops and tells you, instead of putting numbers in the wrong place and reporting success. **A stray note typed far down a page** can no longer push the next night's row into a gap. Plus a new **Check the log** item in the Dough Tools menu that looks the whole notebook over and reports anything odd in plain words. |
| **1.13.0** | The maths now matches your other app, night for night. The bible rounds **up** between rows as it always did there — except on a quiet day (both forecasts under $13,000), when it rounds down to the row below, but never shedding more than $400. **Sicilian never drops to nothing:** under 8 on hand and at least 1 gets made. The app now **picks the batch count itself** — a couple of trays past a whole batch rounds down instead of firing up the mixer again, up to five on a quiet day — with Round up / Round down always there to overrule it, plus a new pair for the forecast rounding. Extra trays lean to Large. And sales typed small mean thousands up to 99, not 50, so 75 reads as $75,000. |
| **1.12.0** | The two spreadsheet addresses are now built into the app, and the SETTINGS page is gone. Your phone had stopped working because those addresses were kept on each device separately, and the phone's had been lost — so it said it couldn't reach the spreadsheet while the laptop was fine. Now any phone that opens the app is already connected, with nothing to set up. The trade, chosen knowingly: the addresses are readable in the app's published code, so someone who went looking could read your recorded nights or write junk rows. Nobody can erase anything — that is still a menu item inside the spreadsheet. |
| **1.11.1** | A fix for something 1.11.0 introduced: typing a sheet address into Settings by hand (rather than pasting it) turned the dot red saying the address was wrong — moments after it had been typed correctly — and it stayed red until you touched a dough number. The app no longer tries to save while you are still typing an address. |
| **1.11.0** | LOAD LAST TEMPS is gone. Tapping it didn't just show you the last readings — it filed them as today's, with the current time on them, about a second later. A temperature log has to be measurements actually taken, so every reading is now typed. Also: a mistyped sheet address is told to you in plain words instead of being retried for ever, and the README now says which hand-corrections in the notebook stick (counts and sales) and which get overwritten (the worked-out results). |
| **1.10.0** | OFFLINE — WILL RETRY now means it. Before, a save that failed while your phone still had signal just sat there until you typed something else — the app only ever tried again when you nudged it. It now keeps trying on its own: ten seconds later, then twenty, then forty, easing off to once every five minutes until it gets through, and it stops the moment one lands. It also has a go the moment you come back to the app. Two smaller things: a temperature that can't save no longer makes the dough side look broken, and dates older than three months are cleared off the phone — but only ones the spreadsheet has already confirmed. |
| **1.9.0** | The end-of-night page got the card you asked for: what you have beside what tomorrow needs, size by size, in trays and balls, with a plain-words verdict at the bottom. PM sales is off the screen (still recorded in the sheet). History now shows the last 3 nights instead of 30. |
| **1.8.3** | Sicilian never goes negative on the 2 PM page any more. It is never set out and used the same day, so it just runs out — no negative, nothing in the set-out list, and tomorrow makes plainly what tomorrow needs. |
| **1.8.2** | Checked the app against your real Dough Log for the first time: every tab, every column and every self-building-bible number lines up exactly. Added a test proving "Re-run setup" can never touch a recorded night. |
| **1.8.1** | Tidying up: the leftover branch is gone, so `main` is the only one, and the end-of-night page now says "1 ball" instead of "1 balls". |
| **1.8.0** | A second read-through, aimed at the parts the first one covered least. One real bug: an end-of-night entry on a day with no 2 PM record was filed under the wrong dough bible during peach season. |
| **1.7.0** | A full read-through of every line, and the four real bugs it turned up: the Day's Work card claiming "nothing to make" before anything was counted; LOAD FROM SHEET keeping numbers the sheet doesn't have and marking them saved; a mistyped sheet address hanging Test Connection for ever; and the bible mirror never being sent, which could quietly stall the self-building bible. |
| **1.6.0** | The repo tidied: everything in folders, the finished build's paperwork removed, duplicate code collapsed, this page written. |
| **1.5.0** | The look — the Mise en Place design ported in, on one flat background that a phone's dark mode can't invert. |
| **1.4.0** | Passwords dropped at the owner's request, and the erase button taken off the internet with them. |
| **1.3.0** | The Dough Log rebuilt to the owner's own layout, the app made the only calculator, and the self-building bible added. 36 nights imported. |
| **1.1–1.2** | First two attempts at the owner's sheet layout, ending with the app doing all the maths. |
| **1.0** | Autosave replacing every Save button, blank-vs-zero end to end, the History card, and the offline behaviour. |
| **0.x** | The original build: the engine, the three pages, the two spreadsheets, and going live. |
