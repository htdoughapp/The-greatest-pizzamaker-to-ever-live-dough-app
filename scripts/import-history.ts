/**
 * One-off (re-runnable) history import: replays the owner's pre-app tracking
 * data through the REAL calculation engine and posts the exact payloads the
 * app itself would have sent, so past dates land in the dough sheet as if the
 * app had been in use all along.
 *
 * Recorded reality always wins over recomputation: counts, sales and the
 * batch direction actually made are written from the history file, and so is
 * the post-make final dough (`finalDough`) wherever it was recorded. The
 * engine fills only what was never written down: the two look-ups, the make,
 * the final make, and the after-gang dough of a night with no recorded final.
 * The AM / PM / All Day use tabs are the Dough Log's own — its script derives
 * them from these rows after every close, which is exactly why a date whose
 * final dough was never truly recorded (`finalDoughUnrecorded`) gets an
 * all-BLANK after-gang row: blank clears a figure an earlier import invented
 * and never creates a row, and a made-up number would poison the PM and
 * All Day points the self-building bible is fitted from.
 *
 * Run with tsx (fetched by npx on first use):
 *   npx tsx scripts/import-history.ts --json <history.json> --mode dry
 *   npx tsx scripts/import-history.ts --json <history.json> --mode live   --url <exec>
 *   npx tsx scripts/import-history.ts --json <history.json> --mode verify --url <exec>
 *
 * `dry` replays everything through the in-process Apps Script harness (the
 * real Code.gs) and diffs the resulting fake sheet against the history file —
 * run it before every `live`. The history file itself stays out of the repo.
 */
import { readFileSync } from 'node:fs';
import { get, loadScript, post } from '../apps-script/test/harness';
import { defaultConfig, type AppConfig } from '../src/config';
import { normalizeSales, runDoughCalculation, runEonCalculation } from '../src/core';
import type { BibleId, DoughDayRecord } from '../src/core/types';
import { bibles } from '../src/data/bibles';
import { emptyEonForm, type EonForm } from '../src/features/eon/formState';
import { parseCounts, toNumOrNull } from '../src/features/shared/counts';
import { emptyTwoPmForm, type TwoPmForm } from '../src/features/twoPm/formState';
import {
  AFTER_TAB,
  dayRecordToTabWrites,
  eonRecordToTabWrites,
  type TabWrite,
} from '../src/services/mapping';

// History is replayed under the rounding rules it was MADE under, not today's.
// Until v1.36.0 the bible rounded DOWN on a slow day (both forecasts under
// $13,000) and a round-down could drop up to $400; the app now rounds up unless
// tapped and caps a tapped round-down at $300. Replaying old nights under the
// new rules would write makes and after-gang figures nobody made — and the
// after-gang figure feeds the self-building bible. (The batch direction needs
// no such care: it is recovered from the batches actually made.)
const cfg: AppConfig = { ...defaultConfig, bibleRounding: { maxRoundDownGap: 400 } };
const OLD_SLOW_DAY_UNDER = 13000;

/** The forecast rounding an untapped night got before v1.36.0. */
function oldForecastRound(todayForecast: number, tomorrowForecast: number): 'down' | 'up' {
  const sales = (raw: number) => normalizeSales(raw, cfg.salesShorthand);
  return sales(todayForecast) < OLD_SLOW_DAY_UNDER && sales(tomorrowForecast) < OLD_SLOW_DAY_UNDER
    ? 'down'
    : 'up';
}

interface Sizes {
  indi: number;
  small: number;
  large: number;
  sic: number;
  boli: number;
}

interface HistoryEntry {
  twoPm?: {
    todayForecast: number;
    currentSales: number;
    tomorrowForecast: number;
    counts: Sizes;
    batchesMade: number;
    bible: BibleId;
    batchRounding: 'down' | 'up' | null;
    /** A forecast rounding the night's record carries as TAPPED; absent = auto. */
    forecastRounding?: 'down' | 'up' | null;
  };
  finalDough?: Sizes;
  finalDoughUnrecorded?: boolean;
  eon?: { finalSales: number | null; counts: Sizes | null };
}

interface Payload {
  type: 'day' | 'eon';
  date: string;
  tabs: TabWrite[];
}

// ————— CLI —————

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const jsonPath = arg('json');
const mode = arg('mode');
if (!jsonPath || !mode || !['dry', 'live', 'verify'].includes(mode)) {
  console.error('usage: --json <history.json> --mode dry|live|verify [--url <exec>]');
  process.exit(2);
}
const history = JSON.parse(readFileSync(jsonPath, 'utf8')) as Record<string, HistoryEntry>;
const dates = Object.keys(history).sort();

// ————— build the payloads exactly the way App.tsx does —————

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

function buildDay(date: string, e: HistoryEntry): { record: DoughDayRecord; payload: Payload } | null {
  const t = e.twoPm;
  if (!t) return null;
  // The old system tracked whole-ball totals only, so counts import as
  // singles — the Have columns carry the truth either way.
  const form: TwoPmForm = {
    ...emptyTwoPmForm,
    todayForecast: str(t.todayForecast),
    currentSales: str(t.currentSales),
    tomorrowForecast: str(t.tomorrowForecast),
    indiSingles: str(t.counts.indi),
    smallSingles: str(t.counts.small),
    largeSingles: str(t.counts.large),
    sicSingles: str(t.counts.sic),
    boliSingles: str(t.counts.boli),
  };
  const inputs = {
    date,
    counts: parseCounts(form),
    todayForecastRaw: toNumOrNull(form.todayForecast),
    currentSalesRaw: toNumOrNull(form.currentSales),
    tomorrowForecastRaw: toNumOrNull(form.tomorrowForecast),
    bibleOverride: t.bible,
    // The forecast rounding moves the bible row, and with it every tray the
    // batch count is judged on. A recorded tap goes in exactly as it was; an
    // untapped night gets what the old slow-day rule gave it, written as a tap
    // so the app (which now defaults to up) reloads it on the row it used.
    forecastRound: t.forecastRounding ?? oldForecastRound(t.todayForecast, t.tomorrowForecast),
  };
  const base = runDoughCalculation(inputs, bibles, cfg);
  // The recorded rounding note wins; otherwise recover the choice from which
  // option's batch count matches what was actually made.
  const rounding =
    t.batchRounding ??
    (base.batchDown?.batches === t.batchesMade
      ? 'down'
      : base.batchUp?.batches === t.batchesMade
        ? 'up'
        : null);
  // A known direction goes IN as the night's batch rounding, so the record —
  // and its Batch Rounding column — says what was made. One that matches
  // neither option is not the engine's to guess: no direction, so the final
  // make and after-gang rows travel blank.
  const record: DoughDayRecord = rounding
    ? runDoughCalculation({ ...inputs, batchRound: rounding }, bibles, cfg)
    : { ...base, chosenBatchOption: null };
  const tabs = dayRecordToTabWrites(record).map((write) =>
    write.tab === AFTER_TAB ? { ...write, row: recordedAfterGang(date, e) ?? write.row } : write,
  );
  return { record, payload: { type: 'day', date, tabs } };
}

/**
 * The after-gang row as RECORDED, when the history knows better than the
 * engine: the real post-make figures, or all-blank for a night whose final
 * dough was never written down. Null leaves the engine's own figure.
 */
function recordedAfterGang(date: string, e: HistoryEntry): TabWrite['row'] | null {
  if (e.finalDoughUnrecorded) return { Date: date, Indi: '', Small: '', Large: '', Sic: '', Boli: '' };
  const fd = e.finalDough;
  if (!fd) return null;
  return { Date: date, Indi: fd.indi, Small: fd.small, Large: fd.large, Sic: fd.sic, Boli: fd.boli };
}

function buildEon(date: string, e: HistoryEntry, dayRecord: DoughDayRecord | null): Payload | null {
  // An entry with neither sales nor counts would post a date-only row, which
  // the backend terminally rejects — App.tsx guards the same case.
  if (!e.eon || (e.eon.finalSales === null && !e.eon.counts)) return null;
  const form: EonForm = {
    ...emptyEonForm,
    finalSales: str(e.eon.finalSales),
    indiSingles: str(e.eon.counts?.indi),
    smallSingles: str(e.eon.counts?.small),
    largeSingles: str(e.eon.counts?.large),
    sicSingles: str(e.eon.counts?.sic),
    boliSingles: str(e.eon.counts?.boli),
  };
  const record = runEonCalculation(
    {
      date,
      counts: parseCounts(form),
      finalSalesRaw: toNumOrNull(form.finalSales),
      manualTomorrowForecastRaw: toNumOrNull(form.manualTomorrowForecast),
      bibleOverride: e.twoPm?.bible,
    },
    dayRecord,
    bibles,
    cfg,
  );
  return {
    type: 'eon',
    date,
    tabs: eonRecordToTabWrites(record),
  };
}

const payloads: Payload[] = [];
for (const date of dates) {
  const e = history[date]!; // dates IS Object.keys(history)
  const day = buildDay(date, e);
  if (day) payloads.push(day.payload);
  const eon = buildEon(date, e, day?.record ?? null);
  if (eon) payloads.push(eon);
}
console.log(`built ${payloads.length} payloads across ${dates.length} dates`);

// ————— shared verification: diff sheet rows against the history file —————

type SheetDate = Record<string, Record<string, string> | null>;

function near(a: string | undefined, b: number | null): boolean {
  if (b === null) return !a || a === '';
  return a !== undefined && Math.abs(Number(a) - b) < 0.005;
}

function diffDate(date: string, e: HistoryEntry, sheet: SheetDate | null): string[] {
  const bad: string[] = [];
  const day = sheet ? sheet['2PM Dough Count'] : null;
  const eon = sheet ? sheet['EON Dough Count'] : null;

  if (e.twoPm) {
    const t = e.twoPm;
    if (!day) {
      bad.push(`${date}: missing the 2 PM row`);
    } else {
      const cols: [string, number][] = [
        ['Indi Count', t.counts.indi], ['Small Count', t.counts.small],
        ['Large Count', t.counts.large], ['Sic Count', t.counts.sic], ['Boli Count', t.counts.boli],
        ["Today's Forecast", t.todayForecast], ['Current Sales', t.currentSales],
        ["Tomorrow's Forecast", t.tomorrowForecast],
      ];
      cols.forEach(([key, want]) => {
        if (!near(day[key], want)) bad.push(`${date} ${key}: ${day[key]} != ${want}`);
      });
      if (day['Bible'] !== t.bible) bad.push(`${date} bible: ${day['Bible']} != ${t.bible}`);
    }
  }

  const after = sheet ? sheet[AFTER_TAB] : null;
  if (e.finalDoughUnrecorded) {
    const invented = after && ['Indi', 'Small', 'Large', 'Sic', 'Boli'].some((k) => (after[k] ?? '') !== '');
    if (invented) bad.push(`${date}: after-gang figures present, but the final dough was never recorded`);
  } else if (e.finalDough) {
    const fd = e.finalDough;
    const cols: [string, number][] = [
      ['Indi', fd.indi], ['Small', fd.small], ['Large', fd.large], ['Sic', fd.sic], ['Boli', fd.boli],
    ];
    if (!after) bad.push(`${date}: missing the after-gang row`);
    else cols.forEach(([key, want]) => {
      if (!near(after[key], want)) bad.push(`${date} after-gang ${key}: ${after[key]} != ${want}`);
    });
  }

  if (e.eon) {
    if (!eon) {
      bad.push(`${date}: missing the EON row`);
    } else {
      if (!near(eon['EON Sales'], e.eon.finalSales)) {
        bad.push(`${date} EON sales: ${eon['EON Sales']} != ${e.eon.finalSales}`);
      }
      if (e.eon.counts) {
        // No Boli column here on purpose: the closing Boli count is
        // screen-only by the owner's choice — `EON Dough Count` never holds
        // it, so verifying it would flag every real night as a mismatch.
        const cols: [string, number][] = [
          ['EON Indi Count', e.eon.counts.indi], ['EON Small Count', e.eon.counts.small],
          ['EON Large Count', e.eon.counts.large], ['EON Sic Count', e.eon.counts.sic],
        ];
        cols.forEach(([key, want]) => {
          if (!near(eon[key], want)) bad.push(`${date} ${key}: ${eon[key]} != ${want}`);
        });
      }
    }
  }
  return bad;
}

function report(problems: string[]): never {
  if (problems.length === 0) {
    console.log('verification clean: every imported value matches the history file');
    process.exit(0);
  }
  console.error(`${problems.length} mismatches:`);
  problems.slice(0, 40).forEach((p) => console.error('  ' + p));
  process.exit(1);
}

// ————— modes —————

async function main() {
  if (mode === 'dry') {
    const script = loadScript('dough');
    script.fns.setup();
    for (const p of payloads) {
      const answer = post(script, p);
      if (answer.ok !== true) {
        console.error(`REJECTED ${p.type} ${p.date}: ${String(answer.error)}`);
        process.exit(1);
      }
    }
    console.log(`dry run: all ${payloads.length} payloads accepted by the real backend code`);
    // The same 'range' read verify uses: it returns every tab, while the
    // app's 'date' read returns only the two tabs the app looks at.
    const from = dates[0] ?? '';
    const to = dates[dates.length - 1] ?? '';
    const answer = get(script, { action: 'range', from, to });
    const sheet = answer.ok === true ? (answer.dates as Record<string, SheetDate>) : {};
    report(dates.flatMap((date) => diffDate(date, history[date]!, sheet[date] ?? null)));
  }

  const url = arg('url');
  if (!url) {
    console.error(`mode ${mode} needs --url`);
    process.exit(2);
  }

  if (mode === 'live') {
    let done = 0;
    for (const p of payloads) {
      let sent = false;
      for (const wait of [0, 2000, 4000, 8000, 16000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try {
          const res = await fetch(url, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(p),
          });
          if (!res.ok) continue; // HTTP-level hiccup: retry
          const answer = (await res.json()) as { ok?: boolean; retryable?: boolean; error?: string };
          if (answer.ok === true) {
            sent = true;
            break;
          }
          if (answer.retryable) continue; // lock busy: retry
          console.error(`REJECTED ${p.type} ${p.date}: ${answer.error}`);
          process.exit(1);
        } catch {
          continue; // network hiccup: retry
        }
      }
      if (!sent) {
        console.error(`gave up on ${p.type} ${p.date} after retries — re-run live mode to resume (merge-upsert makes it safe)`);
        process.exit(1);
      }
      done++;
      if (done % 10 === 0 || done === payloads.length) console.log(`posted ${done}/${payloads.length}`);
    }
    console.log('live import complete — now run --mode verify');
  }

  if (mode === 'verify') {
    const from = dates[0];
    const to = dates[dates.length - 1];
    if (!from || !to) {
      console.error('history file holds no dates — nothing to verify');
      process.exit(2);
    }
    const u = new URL(url);
    u.searchParams.set('action', 'range');
    u.searchParams.set('from', from);
    u.searchParams.set('to', to);
    const res = await fetch(u, { redirect: 'follow' });
    const answer = (await res.json()) as { ok?: boolean; dates?: Record<string, SheetDate>; error?: string };
    if (answer.ok !== true || !answer.dates) {
      console.error(`range read failed: ${answer.error}`);
      process.exit(1);
    }
    const problems = dates.flatMap((date) => diffDate(date, history[date]!, answer.dates![date] ?? null));
    report(problems);
  }
}

void main();
