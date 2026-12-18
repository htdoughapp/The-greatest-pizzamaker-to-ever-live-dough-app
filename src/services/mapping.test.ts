import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config';
import { runDoughCalculation, runEonCalculation } from '../core';
import { bibles, counts } from '../core/testHelpers';
import {
  biblesToPayload,
  countsRowToFields,
  dayRecordToTabWrites,
  eonCountRowToFinalSales,
  eonRecordToTabWrites,
  hashString,
  onlyTypedEonColumns,
  salesRowToBible,
  salesRowToFields,
  summaryRowsToHistory,
  summaryRowToForecastRounding,
  summaryRowToRounding,
  tempsToPayload,
} from './mapping';

/**
 * The worked example: Jan 15, regular bible, owner tapped the batch pill UP.
 * The tap goes in as an INPUT — a record whose stamp and resolved direction
 * disagree could never come out of the engine, and the sheet columns are
 * written from the stamp.
 */
const pmInputs = {
  date: '2026-01-15',
  counts: counts({
    indiTrays: 1, indiSingles: 4, smallTrays: 5, smallSingles: 3,
    largeTrays: 4, largeSingles: 2, sicSingles: 1, boliTrays: 2, boliSingles: 1,
  }),
  todayForecastRaw: 7.2,
  currentSalesRaw: 4.5,
  tomorrowForecastRaw: 9.1,
  batchRound: 'up' as const,
};
const dayRecord = runDoughCalculation(pmInputs, bibles, defaultConfig);

const eonRecord = runEonCalculation(
  {
    date: '2026-01-15',
    counts: counts({
      indiTrays: 3, indiSingles: 1, smallTrays: 19, smallSingles: 4,
      largeTrays: 25, largeSingles: 4, sicSingles: 2, boliTrays: 6, boliSingles: 0,
    }),
    finalSalesRaw: 7.9,
  },
  dayRecord,
  bibles,
  defaultConfig,
);


describe('dayRecordToTabWrites — the whole afternoon, tab by tab', () => {
  it('writes the count, both bible lookups, the make and the batching', () => {
    const writes = dayRecordToTabWrites(dayRecord);
    // Every derived tab travels on EVERY save — with blanks where a figure is
    // unknowable — so a figure retracted on screen is retracted on the sheet.
    expect(writes.map((w) => w.tab)).toEqual([
      '2PM Dough Count',
      'Look up Dough Use for PM',
      'Look up Dough Use Tomorrow',
      'Dough Make (estimate)',
      'Final Make Amount',
      'Estimated Dough After Gang',
    ]);
    // Google truncates a tab name at 31 characters; two that truncate alike
    // silently collide, which is how the previous build lost a whole tab.
    writes.forEach((w) => expect(w.tab.length).toBeLessThanOrEqual(31));

    const row = (tab: string) => writes.find((w) => w.tab === tab)!.row;
    expect(row('2PM Dough Count')).toEqual({
      Date: '2026-01-15',
      "Today's Forecast": 7200,
      'Current Sales': 4500,
      'Sales Left': 2700,
      "Tomorrow's Forecast": 9100,
      'Indi Count': 15,
      'Small Count': 43,
      'Large Count': 26,
      'Sic Count': 1,
      'Boli Count': 13,
      Bible: 'regular',
      'Forecast Rounding': '', // untapped → blank, so the rule stays live on reload
      'Batch Rounding': 'up',
    });

    // Tonight's use and tomorrow's need are the engine's, not re-derived.
    expect(row('Look up Dough Use for PM')).toMatchObject({
      Indi: dayRecord.use.indi, Small: dayRecord.use.small, 'Sales Left': 2700,
    });
    expect(row('Look up Dough Use Tomorrow')).toMatchObject({
      Indi: dayRecord.need.indi, "Tomorrow's Forecast": 9100,
    });
    expect(row('Dough Make (estimate)')).toMatchObject({
      'Indi Trays': dayRecord.trays.indi,
      'Sic (balls)': dayRecord.sicBalls,
      'Boli Trays': dayRecord.boliTrays,
      'Trays Total': dayRecord.totalTrays,
      Batches: dayRecord.batchUp!.batches,
    });
    expect(row('Final Make Amount')).toMatchObject({
      'Small Trays': dayRecord.batchUp!.finalTraysToMake.small,
    });
    expect(row('Estimated Dough After Gang')).toMatchObject({
      Indi: dayRecord.batchUp!.finalDough.indiTotal,
      Boli: dayRecord.batchUp!.finalDough.boliTotal,
    });
  });

  it('a blank count stays an empty cell — never a fabricated zero', () => {
    const partial = runDoughCalculation(
      {
        date: '2026-01-15',
        counts: counts({ smallSingles: 40, sicSingles: 0 }),
        todayForecastRaw: 7.2,
        currentSalesRaw: 4.5,
        tomorrowForecastRaw: 9.1,
      },
      bibles,
      defaultConfig,
    );
    const row = dayRecordToTabWrites(partial)[0]!.row;
    expect(row['Small Count']).toBe(40);
    expect(row['Sic Count']).toBe(0); // a typed zero is a real zero
    expect(row['Indi Count']).toBe(''); // never counted → blank
  });

  it('a night with no batch direction RETRACTS the make: all-blank rows travel', () => {
    // Blank cells clear their sheet cells, so a make saved earlier tonight
    // and since un-decided cannot linger on the sheet — where the
    // self-building bible would read the stale after-gang figure as truth.
    // (The script skips an all-blank row for a date that has none, so this
    // never appends date-only clutter.)
    const writes = dayRecordToTabWrites({ ...dayRecord, chosenBatchOption: null });
    const blanksOnly = (tab: string) => {
      const row = writes.find((w) => w.tab === tab)!.row;
      const values = Object.entries(row).filter(([k]) => k !== 'Date').map(([, v]) => v);
      expect(values.every((v) => v === '')).toBe(true);
    };
    blanksOnly('Final Make Amount');
    blanksOnly('Estimated Dough After Gang');
    const make = writes.find((w) => w.tab === 'Dough Make (estimate)')!.row;
    expect(make.Batches).toBe(''); // trays are known; the batch count is not
    expect(make['Trays Total']).toBe(dayRecord.totalTrays);
  });

});

describe('eonRecordToTabWrites — the close', () => {
  it('writes the final count and nothing else — the use tabs and the Bieblerb pages are the Dough Log’s', () => {
    const writes = eonRecordToTabWrites(eonRecord);
    expect(writes.map((w) => w.tab)).toEqual(['EON Dough Count']);
    const eon = writes.find((w) => w.tab === 'EON Dough Count')!.row;
    expect(eon).toEqual({
      Date: '2026-01-15',
      'EON Sales': 7900,
      'EON Indi Count': 34,
      'EON Small Count': 156,
      'EON Large Count': 154,
      'EON Sic Count': 2,
    });
  });
});

describe('onlyTypedEonColumns — a box this phone never knew is never sent (v1.37.0)', () => {
  /** The close as the screen holds it: only what is listed was ever filled in. */
  const closeOf = (filled: Partial<Record<keyof ReturnType<typeof counts>, number>>, finalSalesRaw: number | null) =>
    eonRecordToTabWrites(
      runEonCalculation({ date: '2026-01-15', counts: counts(filled), finalSalesRaw }, null, bibles, defaultConfig),
    );

  it('a missed final sales typed before the night has loaded sends the sales and nothing else', () => {
    // The four count boxes are blank on screen, so the whole row would CLEAR them.
    const writes = closeOf({}, 7.9);
    expect(writes[0]!.row['EON Indi Count']).toBe('');
    expect(onlyTypedEonColumns(writes, ['finalSales'])).toEqual([
      { tab: 'EON Dough Count', row: { Date: '2026-01-15', 'EON Sales': 7900 } },
    ]);
  });

  it('a size goes when either of its boxes was typed, worked out from both', () => {
    expect(onlyTypedEonColumns(closeOf({ indiSingles: 4 }, null), ['indiSingles'])).toEqual([
      { tab: 'EON Dough Count', row: { Date: '2026-01-15', 'EON Indi Count': 4 } },
    ]);
    expect(onlyTypedEonColumns(closeOf({ sicSingles: 2 }, null), ['sicSingles'])).toEqual([
      { tab: 'EON Dough Count', row: { Date: '2026-01-15', 'EON Sic Count': 2 } },
    ]);
  });

  it('the boxes with no column (closing Boli, tomorrow\u2019s forecast) send nothing at all', () => {
    const writes = closeOf({ boliTrays: 6 }, null);
    expect(onlyTypedEonColumns(writes, ['boliTrays', 'boliSingles', 'manualTomorrowForecast'])).toBeNull();
  });

  it('a box typed and then emptied still clears its cell, but never on its own', () => {
    const writes = closeOf({}, 7.9);
    expect(onlyTypedEonColumns(writes, ['finalSales', 'largeTrays'])).toEqual([
      { tab: 'EON Dough Count', row: { Date: '2026-01-15', 'EON Sales': 7900, 'EON Large Count': '' } },
    ]);
    // Blanks alone are refused by the script, and an empty record sends nothing.
    expect(onlyTypedEonColumns(closeOf({}, null), ['largeTrays'])).toBeNull();
  });

  it('every box typed is the whole row, exactly as before', () => {
    const writes = eonRecordToTabWrites(eonRecord);
    const everyBox = ['finalSales', 'indiTrays', 'smallSingles', 'largeTrays', 'sicSingles'];
    expect(onlyTypedEonColumns(writes, everyBox)).toEqual(writes);
  });
});

describe('what the app leaves to the Dough Log', () => {
  it('never writes a use tab or a Bieblerb page — the script derives those from the counts', () => {
    const theirs = ['AM Dough Use', 'PM Dough Use', 'All Day Dough Use', 'New Bieblerb', 'New Peach Bieblerb'];
    const tabs = [...dayRecordToTabWrites(dayRecord), ...eonRecordToTabWrites(eonRecord)].map((w) => w.tab);
    for (const tab of theirs) expect(tabs).not.toContain(tab);
  });
});

describe('bible mirror payload + hash gate', () => {
  it('is deterministic and carries the full tables', () => {
    const a = biblesToPayload(bibles);
    expect(a.hash).toBe(biblesToPayload(bibles).hash);
    expect(a.bibles.dough.rows).toHaveLength(27);
    expect(a.bibles.peach.rows).toHaveLength(30);
    expect(a.bibles.dough.rows[0]).toEqual([3750, 11, 52, 44, 2]);
  });

  it('the hash changes when any number changes', () => {
    const tampered = structuredClone(bibles);
    tampered.regular.rows[0]!.small = 53;
    expect(biblesToPayload(tampered).hash).not.toBe(biblesToPayload(bibles).hash);
  });

  it('hashString is stable', () => {
    expect(hashString('dough')).toBe(hashString('dough'));
    expect(hashString('dough')).not.toBe(hashString('douhg'));
  });
});

describe('temps mapping', () => {
  const payload = tempsToPayload(
    '2026-07-29',
    '14:05',
    'midday',
    { 'Pizza 1': '38.5', Freezer: '-4', Salad: '   ', 'Walk-In': 'abc' },
    defaultConfig,
  );

  it('skips empty and junk stations, uses the display slot name', () => {
    expect(payload.slot).toBe('2 PM');
    expect(payload.readings).toEqual([
      { station: 'Pizza 1', temp: 38.5 },
      { station: 'Freezer', temp: -4 },
    ]);
  });
});

describe('a night with nothing to make is a known night, not a blank one (v1.33.0)', () => {
  const row = (record: ReturnType<typeof runDoughCalculation>, tab: string) =>
    dayRecordToTabWrites(record).find((write) => write.tab === tab)!.row;

  it('closed tomorrow: the make is zero and the dough standing is exactly the count', () => {
    const closed = runDoughCalculation({ ...pmInputs, tomorrowForecastRaw: 0, batchRound: null }, bibles, defaultConfig);
    expect(closed.totalTrays).toBe(0);
    expect(row(closed, 'Final Make Amount')).toEqual({
      Date: '2026-01-15', 'Indi Trays': 0, 'Small Trays': 0, 'Large Trays': 0, 'Sic (balls)': 0, 'Boli Trays': 0,
    });
    // 1 tray + 4, 5 trays + 3, 4 trays + 2, 1 ball, 2 trays + 1 — what was counted.
    expect(row(closed, 'Estimated Dough After Gang')).toEqual({
      Date: '2026-01-15', Indi: 15, Small: 43, Large: 26, Sic: 1, Boli: 13,
    });
  });

  it('an UNKNOWN night still travels blank — nothing is invented', () => {
    const unknown = runDoughCalculation({ ...pmInputs, tomorrowForecastRaw: null, batchRound: null }, bibles, defaultConfig);
    expect(unknown.totalTrays).toBeNull();
    expect(row(unknown, 'Estimated Dough After Gang')).toEqual({
      Date: '2026-01-15', Indi: '', Small: '', Large: '', Sic: '', Boli: '',
    });
    expect(row(unknown, 'Final Make Amount')['Small Trays']).toBe('');
  });
});

describe('reverse mapping (loading)', () => {
  it('a 2 PM row hydrates back into the form — counts land as ball totals', () => {
    const row = dayRecordToTabWrites(dayRecord)[0]!.row;
    const fields = countsRowToFields(row, defaultConfig.ballsPerTray);
    // The sheet never knew the tray/singles split, so a total comes back the
    // way a count is read: full trays, then the loose balls (43 Small = 5 × 8 + 3).
    expect(fields.smallTrays).toBe('5');
    expect(fields.smallSingles).toBe('3');
    expect(fields.sicSingles).toBe('1');
    expect(salesRowToFields(row)).toEqual({
      todayForecast: '7200', currentSales: '4500', tomorrowForecast: '9100',
    });
    expect(salesRowToBible(row)).toBe('regular');
    // Nothing was tapped on this record, so the sheet records "auto" (blank)
    // and it reads back as auto — the rules stay live on the next load.
    // The batch pill was tapped, so it round-trips; the forecast was left on
    // auto, so it records blank and reads back as auto — the rule stays live.
    expect(summaryRowToRounding(row)).toBe('up');
    expect(summaryRowToForecastRounding(row)).toBeNull();
  });

  it('a TAPPED rounding round-trips through the sheet as itself', () => {
    const stamped = runDoughCalculation(
      { ...pmInputs, forecastRound: 'up', batchRound: 'down' },
      bibles,
      defaultConfig,
    );
    const row = dayRecordToTabWrites(stamped)[0]!.row;
    expect(row['Forecast Rounding']).toBe('up');
    expect(row['Batch Rounding']).toBe('down');
    expect(summaryRowToForecastRounding(row)).toBe('up');
    expect(summaryRowToRounding(row)).toBe('down');
  });

  it('an EON row hydrates back through the EON prefix', () => {
    const row = eonRecordToTabWrites(eonRecord)[0]!.row;
    const eonFields = countsRowToFields(row, defaultConfig.ballsPerTray, 'EON ');
    expect([eonFields.largeTrays, eonFields.largeSingles]).toEqual(['25', '4']); // 154 = 25 × 6 + 4
    expect(eonCountRowToFinalSales(row)).toBe('7900');
  });

  it('a blank count stays blank and an odd one is left alone, never forced into trays', () => {
    const fields = countsRowToFields(
      { 'Indi Count': '', 'Small Count': '0', 'Large Count': '12.5', 'Boli Count': '36' },
      defaultConfig.ballsPerTray,
    );
    expect([fields.indiTrays, fields.indiSingles]).toEqual(['', '']);
    expect([fields.smallTrays, fields.smallSingles]).toEqual(['0', '0']);
    expect([fields.largeTrays, fields.largeSingles]).toEqual(['', '12.5']);
    expect([fields.boliTrays, fields.boliSingles]).toEqual(['6', '0']);
  });

  it('unknown bible / rounding cells read as nothing rather than guessing', () => {
    expect(salesRowToBible({})).toBeNull();
    expect(summaryRowToRounding({})).toBeNull();
    expect(salesRowToBible({ Bible: 'peach' })).toBe('peach');
  });

  it('recent fetch → history lines, newest first', () => {
    const history = summaryRowsToHistory({
      '2026-07-28': {
        'Dough Make (estimate)': { Batches: 4 },
        'EON Dough Count': { 'EON Sales': 8200 },
      },
      '2026-07-29': {
        'Dough Make (estimate)': { Batches: 5 },
        'EON Dough Count': null,
      },
      '2026-07-30': null,
    });
    expect(history.map((h) => h.date)).toEqual(['2026-07-29', '2026-07-28']);
    expect(history[0]).toMatchObject({ batchesMade: '5', finalSales: '' });
    expect(history[1]).toMatchObject({ batchesMade: '4', finalSales: '8200' });
  });
});


