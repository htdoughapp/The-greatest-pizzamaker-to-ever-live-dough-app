/**
 * Pure record → spreadsheet-row mapping. No I/O here — these functions turn
 * engine records into the exact rows each sheet tab expects, and back again
 * for loading. The Apps Script merges each row into its tab by Date, writing
 * ONLY the columns present in the payload. Blanks travel as EMPTY CELLS —
 * never fabricated zeros. The two Rounding columns carry the owner's TAP
 * (blank = auto), never the direction the night resolved to.
 */
import type { AppConfig } from '../config';
import type { Bibles, DoughDayRecord, EonRecord, Maybe } from '../core/types';

/** One tab's worth of a save: the row is merged into the tab by Date. */
export interface TabWrite {
  tab: string;
  row: Record<string, string | number>;
}

/** Blank cell for unknowns — the sheet mirrors "not entered", never a fake 0. */
function cellOf(value: Maybe): string | number {
  return value === null ? '' : value;
}

/** The tabs the app writes. It works out every number in them. */
export const DAY_TAB = '2PM Dough Count';
export const EON_TAB = 'EON Dough Count';
const PM_LOOKUP_TAB = 'Look up Dough Use for PM';
const TOMORROW_LOOKUP_TAB = 'Look up Dough Use Tomorrow';
const MAKE_TAB = 'Dough Make (estimate)';
const FINAL_MAKE_TAB = 'Final Make Amount';
export const AFTER_TAB = 'Estimated Dough After Gang';
// The three use tabs (AM, PM, All Day) and the two New Bieblerb tabs are the
// Dough Log's own: its script derives every night's use from the recorded
// counts after each close and rewrites them in full. The app writes none of
// them (v1.30.0) — a phone-local morning figure once vanished on a second
// phone, and the fit now eats three kinds of point the app never held.

/**
 * Everything the 2 PM save writes: the counts as typed, then each step of the
 * afternoon's maths in its own tab, ending with the dough that will be
 * standing after the dough gang has made it.
 */
export function dayRecordToTabWrites(record: DoughDayRecord): TabWrite[] {
  const d = record.date;
  const chosen =
    record.chosenBatchOption === 'down'
      ? record.batchDown
      : record.chosenBatchOption === 'up'
        ? record.batchUp
        : null;

  const writes: TabWrite[] = [
    {
      tab: DAY_TAB,
      row: {
        Date: d,
        "Today's Forecast": cellOf(record.todayForecast),
        'Current Sales': cellOf(record.currentSales),
        'Sales Left': cellOf(record.salesLeft),
        "Tomorrow's Forecast": cellOf(record.tomorrowForecast),
        'Indi Count': cellOf(record.have.indi),
        'Small Count': cellOf(record.have.small),
        'Large Count': cellOf(record.have.large),
        'Sic Count': cellOf(record.have.sic),
        'Boli Count': cellOf(record.have.boli),
        Bible: record.bibleUsed,
        'Forecast Rounding': stampedForecastRound(record),
        'Batch Rounding': stampedBatchRound(record),
      },
    },
    {
      tab: PM_LOOKUP_TAB,
      row: {
        Date: d,
        Bible: record.bibleUsed,
        'Forecast Rounding': stampedForecastRound(record),
        'Sales Left': cellOf(record.salesLeft),
        Indi: cellOf(record.use.indi),
        Small: cellOf(record.use.small),
        Large: cellOf(record.use.large),
        Sic: cellOf(record.use.sic),
      },
    },
    {
      tab: TOMORROW_LOOKUP_TAB,
      row: {
        Date: d,
        Bible: record.bibleUsed,
        'Forecast Rounding': stampedForecastRound(record),
        "Tomorrow's Forecast": cellOf(record.tomorrowForecast),
        Indi: cellOf(record.need.indi),
        Small: cellOf(record.need.small),
        Large: cellOf(record.need.large),
        Sic: cellOf(record.need.sic),
      },
    },
    {
      tab: MAKE_TAB,
      row: {
        Date: d,
        'Indi Trays': cellOf(record.trays.indi),
        'Small Trays': cellOf(record.trays.small),
        'Large Trays': cellOf(record.trays.large),
        'Sic (balls)': cellOf(record.sicBalls),
        'Boli Trays': cellOf(record.boliTrays),
        'Batch Rounding': stampedBatchRound(record),
        'Trays Total': cellOf(record.totalTrays),
        Batches: chosen === null ? '' : chosen.batches,
      },
    },
  ];

  // The make and the resulting dough exist as soon as there is a batch
  // direction — and one always exists: up unless Round down is tapped. When
  // the inputs are UNKNOWN (no direction because nothing can be worked out),
  // the rows still travel — as ALL-BLANK cells. Blanks clear: a make saved
  // earlier tonight and then un-decided must not survive on the sheet, where
  // the self-building bible would read the stale after-gang figure as
  // tonight's truth. The script skips an all-blank row for a date that has
  // none (blank rows clear, they never create), so this costs no clutter.
  //
  // NOTHING TO MAKE is a different case, and a known one (v1.33.0): closed
  // tomorrow, or enough of everything already. There is no direction because
  // there are no batches — but the make is exactly zero and the dough standing
  // afterwards is exactly the count. Left blank, that night's evening use was
  // lost and the Dough Log's unbroken run of days stopped there.
  const nothingMade = !chosen && record.totalTrays === 0;
  const made = chosen
    ? { ...chosen.finalTraysToMake, sic: record.sicBalls }
    : nothingMade
      ? { ...record.trays, sic: record.sicBalls, boli: record.boliTrays }
      : null;
  const standing = chosen
    ? {
        indi: chosen.finalDough.indiTotal,
        small: chosen.finalDough.smallTotal,
        large: chosen.finalDough.largeTotal,
        sic: chosen.finalDough.sicTotal,
        boli: chosen.finalDough.boliTotal,
      }
    : nothingMade
      ? record.have
      : null;
  writes.push(
    {
      tab: FINAL_MAKE_TAB,
      row: {
        Date: d,
        'Indi Trays': cellOf(made ? made.indi : null),
        'Small Trays': cellOf(made ? made.small : null),
        'Large Trays': cellOf(made ? made.large : null),
        'Sic (balls)': cellOf(made ? made.sic : null),
        'Boli Trays': cellOf(made ? made.boli : null),
      },
    },
    {
      tab: AFTER_TAB,
      row: {
        Date: d,
        Indi: cellOf(standing ? standing.indi : null),
        Small: cellOf(standing ? standing.small : null),
        Large: cellOf(standing ? standing.large : null),
        Sic: cellOf(standing ? standing.sic : null),
        Boli: cellOf(standing ? standing.boli : null),
      },
    },
  );

  return writes;
}

/** Everything the EON save writes: the final count. The night's use is the Dough Log's to derive. */
export function eonRecordToTabWrites(record: EonRecord): TabWrite[] {
  const d = record.date;
  return [
    {
      tab: EON_TAB,
      row: {
        Date: d,
        'EON Sales': cellOf(record.finalSales),
        'EON Indi Count': cellOf(record.eonHave.indi),
        'EON Small Count': cellOf(record.eonHave.small),
        'EON Large Count': cellOf(record.eonHave.large),
        'EON Sic Count': cellOf(record.eonHave.sic),
      },
    },
  ];
}

/**
 * The EON boxes behind each `EON Dough Count` column. The closing Boli count
 * and tomorrow's forecast have no column: they are screen-only.
 */
const EON_COLUMN_BOXES: Record<string, readonly string[]> = {
  'EON Sales': ['finalSales'],
  'EON Indi Count': ['indiTrays', 'indiSingles'],
  'EON Small Count': ['smallTrays', 'smallSingles'],
  'EON Large Count': ['largeTrays', 'largeSingles'],
  'EON Sic Count': ['sicSingles'],
};

/**
 * An EON save cut down to the Date and the columns behind the boxes typed on
 * this phone (v1.37.0). The script writes only the columns a row carries, so
 * a missed final sales typed before the night's counts have loaded fills in
 * the sales and leaves the counts alone; sent whole, the four boxes still
 * blank on screen would have cleared the night's closing count.
 *
 * Null when nothing kept has a value: the script refuses a save of blanks
 * alone, and the app already sends nothing for an empty record. RESET is how
 * a night is taken back.
 */
export function onlyTypedEonColumns(writes: TabWrite[], typedKeys: readonly string[]): TabWrite[] | null {
  const typed = new Set(typedKeys);
  let anyValue = false;
  const kept = writes.map(({ tab, row }) => {
    const out: TabWrite['row'] = { Date: row.Date ?? '' };
    for (const [column, boxes] of Object.entries(EON_COLUMN_BOXES)) {
      const value = row[column];
      if (value === undefined || !boxes.some((box) => typed.has(box))) continue;
      out[column] = value;
      if (value !== '') anyValue = true;
    }
    return { tab, row: out };
  });
  return anyValue ? kept : null;
}

/**
 * What the owner TAPPED, not what the night resolved to — blank means "auto".
 * Writing the resolved direction instead would freeze tonight's answer into the
 * record, so a reloaded night would stop re-resolving as its inputs change.
 */
function stampedForecastRound(record: DoughDayRecord): string {
  return record.rounding.forecastAuto ? '' : record.rounding.forecast;
}

function stampedBatchRound(record: DoughDayRecord): string {
  return record.rounding.batchesAuto ? '' : (record.rounding.batches ?? '');
}

export function hashString(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export interface BiblesPayload {
  type: 'bibles';
  hash: string;
  bibles: {
    dough: { name: string; season: string; notes: string; rows: (string | number)[][] };
    peach: { name: string; season: string; notes: string; rows: (string | number)[][] };
  };
}

/** The read-only bible mirror for the sheet, with a content hash gate. */
export function biblesToPayload(bibles: Bibles): BiblesPayload {
  const table = (bible: Bibles['regular']) => ({
    name: bible.name,
    season: `${bible.season.start} – ${bible.season.end}`,
    notes: bible.notes,
    rows: bible.rows.map((r) => [r.sales, r.indi, r.small, r.large, r.sic]),
  });
  const body = { dough: table(bibles.regular), peach: table(bibles.peach) };
  return { type: 'bibles', hash: hashString(JSON.stringify(body)), bibles: body };
}

// ————— Temps —————

export interface TempsReading {
  station: string;
  temp: number;
}

export interface TempsPayload {
  type: 'temps';
  date: string;
  time: string;
  /** Display name of the slot column, e.g. "2 PM". */
  slot: string;
  readings: TempsReading[];
}

/**
 * A temps submission: only stations with a value are included — empty
 * stations are simply skipped. The script appends every reading to Log
 * (full audit trail) and merges each into its station tab by date.
 */
export function tempsToPayload(
  date: string,
  time: string,
  slot: 'morning' | 'midday' | 'night',
  values: Record<string, string>,
  config: AppConfig,
): TempsPayload {
  const slotName = {
    morning: config.tempSlots.names.morning,
    midday: config.tempSlots.names.midday,
    night: config.tempSlots.names.night,
  }[slot];
  const readings = config.stations
    .filter((station) => (values[station] ?? '').trim() !== '')
    .map((station) => ({ station, temp: Number(values[station]) }))
    .filter((r) => Number.isFinite(r.temp));
  return { type: 'temps', date, time, slot: slotName, readings };
}

// ————— Reverse mapping (loading a saved day back into the app) —————

type SheetRow = Record<string, string | number>;

/** Sheet cell → form string. Blanks stay blank; a stored 0 comes back as '0'. */
function cell(row: SheetRow, key: string): string {
  const v = row[key];
  return v === undefined || v === null ? '' : String(v);
}

/**
 * The count tabs hold whole-ball totals per size — the sheet never knew the
 * tray/singles split — so a loaded total is shown the way a count is normally
 * read: full trays, then the loose balls left over (176 Small → 22 trays, 0
 * singles). Sicilian is balls only. A total that is not a whole number stays
 * in Singles untouched rather than being forced into trays.
 */
export function countsRowToFields(
  row: SheetRow,
  ballsPerTray: { indi: number; small: number; large: number; boli: number },
  prefix = '',
): Record<string, string> {
  const split = (size: string, perTray: number): [string, string] => {
    const text = cell(row, `${prefix}${size} Count`).trim();
    if (!/^\d+$/.test(text)) return ['', text];
    const total = Number(text);
    return [String(Math.floor(total / perTray)), String(total % perTray)];
  };
  const [indiTrays, indiSingles] = split('Indi', ballsPerTray.indi);
  const [smallTrays, smallSingles] = split('Small', ballsPerTray.small);
  const [largeTrays, largeSingles] = split('Large', ballsPerTray.large);
  const [boliTrays, boliSingles] = split('Boli', ballsPerTray.boli);
  return {
    indiTrays,
    indiSingles,
    smallTrays,
    smallSingles,
    largeTrays,
    largeSingles,
    sicSingles: cell(row, `${prefix}Sic Count`),
    boliTrays,
    boliSingles,
  };
}

/** 2 PM row → the three sales strings the form holds. */
export function salesRowToFields(row: SheetRow): {
  todayForecast: string;
  currentSales: string;
  tomorrowForecast: string;
} {
  return {
    todayForecast: cell(row, "Today's Forecast"),
    currentSales: cell(row, 'Current Sales'),
    tomorrowForecast: cell(row, "Tomorrow's Forecast"),
  };
}

/** 2 PM row → which bible the record used. */
export function salesRowToBible(row: SheetRow): 'regular' | 'peach' | null {
  const v = cell(row, 'Bible').toLowerCase();
  return v === 'peach' ? 'peach' : v === 'regular' ? 'regular' : null;
}

/** 2 PM row → the tapped batch-rounding choice. Blank = auto, so null. */
export function summaryRowToRounding(row: SheetRow): 'down' | 'up' | null {
  const v = cell(row, 'Batch Rounding').toLowerCase();
  return v === 'up' ? 'up' : v === 'down' ? 'down' : null;
}

/** 2 PM row → the tapped forecast-rounding choice. Blank = auto, so null. */
export function summaryRowToForecastRounding(row: SheetRow): 'down' | 'up' | null {
  const v = cell(row, 'Forecast Rounding').toLowerCase();
  return v === 'up' ? 'up' : v === 'down' ? 'down' : null;
}

/** EON row → the EON form's final-sales string. */
export function eonCountRowToFinalSales(row: SheetRow): string {
  return cell(row, 'EON Sales');
}

/** History-card lines from a `recent` fetch. Newest first. */
export interface HistorySummary {
  date: string;
  finalSales: string;
  batchesMade: string;
}

export function summaryRowsToHistory(
  dates: Record<string, Record<string, SheetRow | null> | null>,
): HistorySummary[] {
  return Object.entries(dates)
    .filter((entry): entry is [string, Record<string, SheetRow | null>] => entry[1] !== null)
    .map(([date, tabs]) => {
      const eon = tabs[EON_TAB];
      const make = tabs[MAKE_TAB];
      return {
        date,
        finalSales: eon ? cell(eon, 'EON Sales') : '',
        batchesMade: make ? cell(make, 'Batches') : '',
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}
