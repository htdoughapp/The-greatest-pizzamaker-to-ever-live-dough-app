/**
 * The composition root: the pure engine wired to real storage, a real network
 * and a real clock. Everything here is about turning what the owner typed into
 * the payloads the two notebooks expect — App.tsx below is only the screen.
 */
import { defaultConfig, type BibleId } from '../config';
import { runDoughCalculation, runEonCalculation, selectBibleId } from '../core';
import type { DoughDayRecord } from '../core/types';
import { bibles } from '../data/bibles';
import { emptyEonForm, type EonForm } from '../features/eon/formState';
import { keepTypedSplit, parseCounts, toNumOrNull } from '../features/shared/counts';
import type { Rounding } from '../features/twoPm/DaysWork';
import { emptyTwoPmForm, type TwoPmForm } from '../features/twoPm/formState';
import { postJson } from '../services/client';
import { syncBibles, type FetchedDay } from '../services/doughService';
import {
  clearEntry,
  freshMeta,
  listCachedDates,
  loadEntry,
  saveEntry,
  type DateEntry,
  type EonEntry,
} from '../services/local';
import {
  dayRecordToTabWrites,
  eonRecordToTabWrites,
  onlyTypedEonColumns,
  type TabWrite,
} from '../services/mapping';
import { DOUGH_URL, TEMPS_URL } from '../services/sheets';
import { createSyncEngine, type RecordType } from '../services/sync';
import { hasAnyReading, tempsEntryToPayload, type TempReadings } from '../services/tempsService';

const cfg = defaultConfig;

/**
 * The record types a dough-sheet fetch speaks for. Temps are deliberately not
 * here: they live in the other notebook, so a dough fetch must never clear them.
 */
export const DOUGH_SHEET_RECORDS = ['day', 'eon'] as const satisfies readonly RecordType[];

/** …and the one a Temp Log fetch speaks for — never the dough records. */
export const TEMPS_SHEET_RECORDS = ['temps'] as const satisfies readonly RecordType[];

/**
 * Write a Temp Log fetch into a date's entry. No edit stamps (`times: {}`):
 * that is what marks these slots as the sheet's own, so they are never sent
 * back (see tempsEntryToPayload). A date the Temp Log holds nothing for gets
 * no temps record at all — the fetch has already cleared the phone's copy.
 */
export function applyFetchedTemps(entry: DateEntry, readings: TempReadings): void {
  if (!hasAnyReading(readings)) return;
  entry.temps = { readings, times: {}, ...freshMeta(Date.now()) };
}

/** A record worth sending: at least one field the owner actually filled in. */
function formHasContent(form: Record<string, string>): boolean {
  return Object.values(form).some((v) => v.trim() !== '');
}

/**
 * The day record for a date, straight from form state (pure, blank-aware).
 * The two roundings go in as the owner's RAW taps — the engine resolves them,
 * so a night nobody tapped keeps re-resolving as the numbers change.
 */
export function buildDayRecord(
  date: string,
  form: TwoPmForm,
  rounding: Rounding,
  bibleOverride: BibleId | undefined,
  forecastRound: Rounding = null,
): DoughDayRecord {
  return runDoughCalculation(
    {
      date,
      counts: parseCounts(form),
      todayForecastRaw: toNumOrNull(form.todayForecast),
      currentSalesRaw: toNumOrNull(form.currentSales),
      tomorrowForecastRaw: toNumOrNull(form.tomorrowForecast),
      bibleOverride,
      forecastRound,
      batchRound: rounding,
    },
    bibles,
    cfg,
  );
}

/**
 * One edit to an EON record. A record born on this phone also notes the boxes
 * the edit touched, emptied ones included, so emptying a box still clears its
 * cell (see `EonEntry.typedKeys`). A record taken from the sheet has no list
 * and is never given one.
 */
export function applyEonEdit(rec: EonEntry, patch: Partial<EonForm>): void {
  rec.form = { ...emptyEonForm, ...rec.form, ...patch };
  if (rec.typedKeys) rec.typedKeys = [...new Set([...rec.typedKeys, ...Object.keys(patch)])];
}

/**
 * The EON save for a date: the closing count and the final sales. Nothing
 * from the afternoon goes (the Dough Log works out the night's use itself),
 * so no day record is needed to build it. A record born on this phone sends
 * only the columns behind the boxes typed into it (`onlyTypedEonColumns`); a
 * record taken from the sheet sends its whole row.
 */
export function eonPayload(
  date: string,
  eon: EonEntry | undefined,
): { type: 'eon'; date: string; tabs: TabWrite[] } | null {
  if (!eon || !formHasContent(eon.form)) return null;
  const eonForm = { ...emptyEonForm, ...eon.form };
  const record = runEonCalculation(
    { date, counts: parseCounts(eonForm), finalSalesRaw: toNumOrNull(eonForm.finalSales) },
    null,
    bibles,
    cfg,
  );
  const tabs = eonRecordToTabWrites(record);
  if (!eon.typedKeys) return { type: 'eon', date, tabs };
  const typed = onlyTypedEonColumns(tabs, eon.typedKeys);
  return typed ? { type: 'eon', date, tabs: typed } : null;
}

/**
 * Write a sheet fetch into a date's entry (form-shaped; blanks stay blank).
 * `typed` is the phone's copy from BEFORE the fetch replaced it: where its
 * trays and singles still add up to the sheet's totals, they are kept as typed.
 */
export function applyFetchedToEntry(
  entry: DateEntry,
  fetched: FetchedDay,
  date: string,
  typed: { day?: Record<string, string>; eon?: Record<string, string> } = {},
): void {
  const now = Date.now();
  const bpt = cfg.ballsPerTray;
  const overrideFrom = (bible: FetchedDay['bible']) =>
    bible && bible !== selectBibleId(date, cfg) ? bible : null;
  if (fetched.sales || fetched.counts || fetched.rounding || fetched.forecastRound) {
    entry.day = {
      form: {
        ...emptyTwoPmForm,
        ...keepTypedSplit(fetched.counts ?? {}, fetched.counts ? typed.day : undefined, bpt),
        ...(fetched.sales ?? {}),
      },
      rounding: fetched.rounding,
      forecastRound: fetched.forecastRound,
      bibleOverride: overrideFrom(fetched.bible),
      ...freshMeta(now),
    };
  }
  // The EON page's screen-only boxes (the closing Boli count, tomorrow's
  // forecast) have no column on the sheet, so no fetch can speak for them:
  // they ride through from the phone's copy. Without this, every re-read —
  // and since v1.32.0 the app re-reads each time it comes to the front —
  // would blank them mid-close.
  const screenOnly: Record<string, string> = {};
  for (const key of EON_SCREEN_ONLY) {
    const value = typed.eon?.[key] ?? '';
    if (value.trim() !== '') screenOnly[key] = value;
  }
  const sheetHasEon = !!fetched.eonCounts || (fetched.finalSales !== null && fetched.finalSales !== '');
  if (sheetHasEon || Object.keys(screenOnly).length > 0) {
    entry.eon = {
      form: {
        ...emptyEonForm,
        ...keepTypedSplit(fetched.eonCounts ?? {}, fetched.eonCounts ? typed.eon : undefined, bpt),
        finalSales: fetched.finalSales ?? '',
        ...screenOnly,
      },
      ...freshMeta(now),
    };
  }
}

/** The EON boxes the sheet has no column for. */
const EON_SCREEN_ONLY = ['boliTrays', 'boliSingles', 'manualTomorrowForecast'] as const;

/** A fetch that found no row for the date — the sheet's answer is "nothing". */
export const NOTHING_FETCHED: FetchedDay = {
  sales: null,
  counts: null,
  rounding: null,
  forecastRound: null,
  bible: null,
  eonCounts: null,
  finalSales: null,
};

/** The phone's typed forms for a date, read BEFORE a fetch replaces them. */
export function typedForms(date: string): { day?: Record<string, string>; eon?: Record<string, string> } {
  const entry = engine.getEntry(date);
  return { day: entry.day?.form, eon: entry.eon?.form };
}

export const engine = createSyncEngine({
  now: () => Date.now(),
  loadEntry,
  saveEntry,
  clearEntry,
  listDates: listCachedDates,
  buildPayload: (type, date, entry) => {
    if (type === 'day') {
      const day = entry.day;
      // A record is worth sending when the owner typed anything OR tapped
      // either rounding pill — both taps are decisions the other phone must
      // see, symmetrically (the forecast pill was once left out here, so a
      // tap-only day never posted).
      const tapped = day && (day.rounding !== null || (day.forecastRound ?? null) !== null);
      if (!day || (!formHasContent(day.form) && !tapped)) return null;
      const form = { ...emptyTwoPmForm, ...day.form };
      const record = buildDayRecord(date, form, day.rounding, day.bibleOverride ?? undefined, day.forecastRound ?? null);
      return { type: 'day', date, tabs: dayRecordToTabWrites(record) };
    }
    if (type === 'eon') return eonPayload(date, entry.eon);
    return entry.temps ? tempsEntryToPayload(date, entry.temps, cfg) : null;
  },
  post: (target, payload, opts) =>
    postJson(target === 'dough' ? DOUGH_URL : TEMPS_URL, payload, opts),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id),
});

/**
 * Push the two bible tables to their read-only mirror tabs, once per app start.
 *
 * This is not housekeeping. `refreshBibleBuild()` in the dough script gives up
 * silently when a mirror tab is empty, so after an Erase all data the
 * self-building bible would just stop suggesting with nothing to show why.
 * Sending them at boot makes the mirror heal itself; the script compares a
 * content hash and does nothing at all when they already match, so the standing
 * cost is one small request per start.
 */
export function mirrorBibles(): void {
  void syncBibles(bibles);
}
