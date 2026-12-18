/**
 * Backend tests: both Code.gs files run in-process against the stubbed
 * SpreadsheetApp/LockService world from harness.ts.
 */
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../src/config';
import { runDoughCalculation } from '../../src/core';
import { bibles, counts } from '../../src/core/testHelpers';
import type { TempsEntry } from '../../src/services/local';
import { biblesToPayload, dayRecordToTabWrites } from '../../src/services/mapping';
import { dayGridToReadings, tempsEntryToPayload } from '../../src/services/tempsService';
import { get, loadScript, post, type LoadedScript } from './harness';


function freshDough(): LoadedScript {
  const script = loadScript('dough');
  script.fns.setup();
  return script;
}

function freshTemps(): LoadedScript {
  const script = loadScript('temps');
  script.fns.setup();
  return script;
}

/** Every tab's row for one date — the 'range' read, which (unlike the app's 'date' read) covers all ten tabs. */
function allTabs(script: LoadedScript, date: string): Record<string, Record<string, string> | null> {
  const dates = get(script, { action: 'range', from: date, to: date }).dates as Record<
    string,
    Record<string, Record<string, string> | null>
  >;
  return dates[date] ?? {};
}

function dayPayload(date: string) {
  return {
    type: 'day',
    date,
    tabs: [
      {
        tab: '2PM Dough Count',
        row: {
          Date: date,
          "Today's Forecast": 7200,
          'Current Sales': 4500,
          'Sales Left': 2700,
          "Tomorrow's Forecast": 9100,
          'Indi Count': 34,
          'Small Count': 156,
          'Large Count': 154,
          'Sic Count': 2,
          'Boli Count': 36,
          Bible: 'regular',
          'Batch Rounding': 'up',
        },
      },
    ],
  };
}

describe('dough script — lock (§7)', () => {
  it('acquires and releases the script lock around every post', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    expect(script.world.lock.acquired).toBe(1);
    expect(script.world.lock.released).toBe(1);
  });

  it('a busy lock answers retryable-shaped — the client treats it as network-class', () => {
    const script = freshDough();
    script.world.lock.busy = true;
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: false, retryable: true });
  });
});

/** Every cell of every tab, straight from the fake grid. */
function allCells(script: LoadedScript): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [name, sheet] of script.world.ss.sheets) {
    const cells: Record<string, string> = {};
    for (const [key, value] of sheet.grid) {
      cells[key] = value instanceof Date ? `D:${value.toISOString().slice(0, 10)}` : String(value);
    }
    out[name] = cells;
  }
  return out;
}

describe('setup() on a notebook that already holds real records', () => {
  // The owner clicks Dough Tools -> Re-run setup after pasting a new version of
  // this script, on a log holding months of real nights. Nothing it does may
  // touch a single recorded cell.
  it('re-running it changes nothing at all', () => {
    const script = freshDough();
    for (const date of ['2026-05-13', '2026-06-11', '2026-07-10']) {
      expect(post(script, dayPayload(date)).ok).toBe(true);
      expect(post(script, {
        type: 'eon', date,
        tabs: [{ tab: 'EON Dough Count', row: { Date: date, 'EON Sales': 11622, 'EON Indi Count': 63 } }],
      }).ok).toBe(true);
    }

    const before = allCells(script);
    script.fns.setup();
    expect(allCells(script)).toEqual(before);
  });
});

describe('dough script — validation', () => {
  it('erasing is NOT reachable over the web — with no key it would be a public delete button', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    ['wipe', 'retire'].forEach((type) => {
      const answer = post(script, { type, confirm: 'WIPE ALL DATA' });
      expect(answer.ok).toBe(false);
      expect(String(answer.error)).toContain('unknown type');
    });
    // …and the day survived the attempts.
    expect(script.world.ss.getSheetByName('2PM Dough Count')!.getLastRow()).toBe(2);
  });

  it('a save needs no password at all', () => {
    const script = freshDough();
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: true, saved: 'day' });
    expect(get(script, { action: 'ping' })).toMatchObject({ ok: true, sheet: 'dough' });
  });

  it('rejects a missing or mangled date', () => {
    const script = freshDough();
    expect(post(script, dayPayload('not-a-date')).ok).toBe(false);
    expect(String(post(script, dayPayload('')).error)).toContain('invalid date');
  });

  it('accepts every tab the app fills, and refuses one it does not know', () => {
    const script = freshDough();
    expect(post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: 'Final Make Amount', row: { Date: '2026-08-01', 'Indi Trays': 3 } }],
    }).ok).toBe(true);
    expect(String(post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: 'Made Up Tab', row: { Date: '2026-08-01', Whatever: 3 } }],
    }).error)).toContain('unknown tab');
  });

  it('refuses a column the tab does not have, instead of dropping it in silence', () => {
    // upsertRow looks a column up by heading and skips what it cannot find. A
    // heading renamed on one side only would otherwise just stop recording,
    // with no error anywhere — the same quiet failure mode as a tab-name clash.
    const script = freshDough();
    const answer = post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: 'Final Make Amount', row: { Date: '2026-08-01', 'Indi Trayz': 3 } }],
    });
    expect(answer.ok).toBe(false);
    expect(String(answer.error)).toContain('unknown column');
    // and nothing was written on the way to finding out
    expect(script.world.ss.getSheetByName('Final Make Amount')!.getLastRow()).toBe(1);
  });

  it('rejects an empty save and nonsensical negatives, but allows a negative sales-left', () => {
    const script = freshDough();
    expect(String(post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-08-01' } }],
    }).error)).toContain('empty save');

    expect(String(post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-08-01', 'Indi Count': -2 } }],
    }).error)).toContain('negative value');

    expect(post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-08-01', 'Sales Left': -300 } }],
    }).ok).toBe(true);
  });
});

describe('dough script — merge-upsert + tolerant dates (§7)', () => {
  it('upserts by date: a second save updates the same row, never a duplicate', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-08-01', "Today's Forecast": 8000 } }],
    });
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    expect(sheet.getLastRow()).toBe(2); // header + one data row
    expect(sheet.getCell(2, 2)).toBe(8000); // updated in place
    expect(sheet.getCell(2, 6)).toBe(34); // merge kept the untouched column
  });

  it('matches hand-typed sheet dates in common formats (M/D/YY)', () => {
    const script = freshDough();
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    sheet.setCell(2, 1, '8/1/26');
    post(script, dayPayload('2026-08-01'));
    expect(sheet.getLastRow()).toBe(2); // merged into the hand-typed row
  });

  it('normalizeDate handles ISO, M/D/YYYY, 2-digit years, and real date cells', () => {
    const script = freshDough();
    const norm = script.fns.normalizeDate as (v: unknown) => string;
    expect(norm('2026-08-01')).toBe('2026-08-01');
    expect(norm('8/1/2026')).toBe('2026-08-01');
    expect(norm('8/1/26')).toBe('2026-08-01');
    expect(norm(new Date(2026, 7, 1))).toBe('2026-08-01');
    expect(norm('Aug 1')).toBe('');
  });

  it('blank payload cells clear their sheet cells (blank ≠ zero end to end)', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    post(script, {
      type: 'day', date: '2026-08-01',
      // A save always carries the whole row, so a cleared field travels
      // alongside the fields that still have numbers.
      tabs: [{
        tab: '2PM Dough Count',
        row: { Date: '2026-08-01', "Today's Forecast": '', 'Current Sales': 4500 },
      }],
    });
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    expect(sheet.getCell(2, 2)).toBe('');
    expect(sheet.getCell(2, 3)).toBe(4500);
  });

  it('an EON save lands in its own tab, untouched by the 2 PM save', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    post(script, {
      type: 'eon', date: '2026-08-01',
      tabs: [{ tab: 'EON Dough Count', row: { Date: '2026-08-01', 'EON Sales': 9100, 'EON Indi Count': 20 } }],
    });
    expect(script.world.ss.getSheetByName('EON Dough Count')!.rowByIndex(2, 3))
      .toEqual(['2026-08-01', '9100', '20']);
    expect(script.world.ss.getSheetByName('2PM Dough Count')!.getCell(2, 6)).toBe(34);
  });
});

describe('dough script — a plain record, no formulas to break', () => {
  it('setup builds every tab of the layout with headers only', () => {
    const script = freshDough();
    const ss = script.world.ss;

    expect(ss.getSheetByName('2PM Dough Count')!.headerRow(13)).toEqual([
      'Date', "Today's Forecast", 'Current Sales', 'Sales Left', "Tomorrow's Forecast",
      'Indi Count', 'Small Count', 'Large Count', 'Sic Count', 'Boli Count',
      'Bible', 'Forecast Rounding', 'Batch Rounding',
    ]);
    expect(ss.getSheetByName('EON Dough Count')!.headerRow(6)).toEqual([
      'Date', 'EON Sales', 'EON Indi Count', 'EON Small Count', 'EON Large Count', 'EON Sic Count',
    ]);
    expect(ss.getSheetByName('Dough Make (estimate)')!.headerRow(9)).toEqual([
      'Date', 'Indi Trays', 'Small Trays', 'Large Trays', 'Sic (balls)', 'Boli Trays',
      'Batch Rounding', 'Trays Total', 'Batches',
    ]);
    expect(ss.getSheetByName('Estimated Dough After Gang')!.headerRow(6)[0]).toBe('Date');
    // Every tab name has to survive Google's 31-character cap.
    for (const name of ss.sheets.keys()) expect(name.length).toBeLessThanOrEqual(31);
    expect(ss.getSheetByName('AM Dough Use')!.headerRow(8)[2]).toBe('AM Indi Use');
    expect(ss.getSheetByName('AM Dough Use')!.headerRow(8)[7]).toBe('Ignored');
    expect(ss.getSheetByName('PM Dough Use')!.headerRow(8)[2]).toBe('PM Indi Use');
    expect(ss.getSheetByName('PM Dough Use')!.headerRow(8)[7]).toBe('Ignored');
    expect(ss.getSheetByName('All Day Dough Use')!.headerRow(8)).toEqual([
      'Date', 'All Day Sales $', 'All Day Indi Use', 'All Day Small Use', 'All Day Large Use',
      'All Day Sic Use', 'Bible Used', 'Ignored',
    ]);
    // The app is the only calculator: nothing in this sheet computes anything.
    for (const sheet of ss.sheets.values()) {
      expect(sheet.formulas.size).toBe(0);
    }
    expect(ss.getSheetByName('Bible Lookup (auto)')).toBeNull();
  });

  it('a save lands each number in its own tab, all in one post', () => {
    const script = freshDough();
    post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [
        ...dayPayload('2026-08-01').tabs,
        { tab: 'Dough Make (estimate)',
          row: { Date: '2026-08-01', 'Indi Trays': 4, 'Trays Total': 78, Batches: 8 } },
        { tab: 'Estimated Dough After Gang',
          row: { Date: '2026-08-01', Indi: 64, Small: 378 } },
      ],
    });
    expect(script.world.ss.getSheetByName('Dough Make (estimate)')!
      .rowByIndex(2, 9)[8]).toBe('8');
    expect(script.world.ss.getSheetByName('Estimated Dough After Gang')!
      .getCell(2, 2)).toBe(64);
  });

  it('the retired layout can be cleared away from the menu', () => {
    const script = freshDough();
    script.world.ss.insertSheet('Summary');
    script.world.ss.insertSheet('Dough Use');
    expect(script.fns.removeRetiredTabs()).toBe(2);
    expect(script.world.ss.getSheetByName('Summary')).toBeNull();
  });
});

describe('dough script — fitted bibles (§8)', () => {
  it('Theil–Sen resists an outlier night', () => {
    const script = freshDough();
    const theilSen = script.fns.theilSen as (
      pts: [number, number][],
    ) => { slope: number; intercept: number };
    const fit = theilSen([[4000, 40], [6000, 60], [8000, 80], [10000, 100], [7000, 500]]);
    expect(fit.slope).toBeCloseTo(0.01, 3);
    expect(Math.abs(fit.intercept)).toBeLessThan(5);
  });
});

describe('bible tripwire — app JSON vs the mirror the script writes', () => {
  it('the mirror tabs hold exactly the numbers in src/data', () => {
    const script = freshDough();
    expect(post(script, { ...biblesToPayload(bibles) }))
      .toMatchObject({ ok: true, bibles: 'updated' });

    const mirror = script.world.ss.getSheetByName('Dough Bible')!;
    expect(mirror.headerRow(5)).toEqual(['Threshold', 'Indi', 'Small', 'Large', 'Sicilian']);
    bibles.regular.rows.forEach((row, i) => {
      expect(mirror.rowByIndex(2 + i, 5)).toEqual(
        [row.sales, row.indi, row.small, row.large, row.sic].map(String),
      );
    });

    expect(post(script, { ...biblesToPayload(bibles) }))
      .toMatchObject({ bibles: 'unchanged' });
  });
});

describe('temps script (§7)', () => {
  function tempsPayload(date = '2026-08-01') {
    return {
      type: 'temps',
      date,
      items: [
        {
          time: '07:02',
          slot: 'Morning',
          readings: [
            { station: 'Pizza 1', temp: 38.5 },
            { station: 'Freezer', temp: -4 },
          ],
        },
      ],
    };
  }

  it('locks around writes and answers retryable when busy', () => {
    const script = freshTemps();
    script.world.lock.busy = true;
    expect(post(script, tempsPayload())).toMatchObject({ ok: false, retryable: true });
    script.world.lock.busy = false;
    expect(post(script, tempsPayload()).ok).toBe(true);
    expect(script.world.lock.released).toBe(1);
  });

  it('validates: unknown slot, empty readings, non-number temps; negatives are FINE', () => {
    const script = freshTemps();
    expect(String(post(script, {
      ...tempsPayload(), items: [{ time: '07:02', slot: 'Brunch', readings: [{ station: 'Pizza 1', temp: 38 }] }],
    }).error)).toContain('unknown slot');
    expect(String(post(script, { ...tempsPayload(), items: [] }).error)).toContain('empty save');
    expect(String(post(script, {
      ...tempsPayload(), items: [{ time: '07:02', slot: 'Morning', readings: [{ station: 'Pizza 1', temp: 'warm' }] }],
    }).error)).toContain('not a number');
    expect(post(script, tempsPayload()).ok).toBe(true); // freezer at −4 accepted
  });

  it('appends the audit Log, merges station tabs by date+slot, refreshes Overview', () => {
    const script = freshTemps();
    post(script, tempsPayload());
    // Correction: same date + slot, new freezer value.
    post(script, {
      ...tempsPayload(),
      items: [{ time: '07:30', slot: 'Morning', readings: [{ station: 'Freezer', temp: -2 }] }],
    });

    const log = script.world.ss.getSheetByName('Log')!;
    expect(log.getLastRow()).toBe(4); // header + 3 audit lines (2 + the correction)
    expect(log.rowByIndex(4, 5)).toEqual(['2026-08-01', '07:30', 'Morning', 'Freezer', '-2']);

    const freezer = script.world.ss.getSheetByName('Freezer')!;
    expect(freezer.getLastRow()).toBe(2); // one row for the date…
    expect(freezer.getCell(2, 2)).toBe(-2); // …with the corrected Morning cell

    const overview = script.world.ss.getSheetByName('Overview')!;
    const freezerRow = overview.rowByIndex(9, 4); // Freezer is station 8
    expect(freezerRow).toEqual(['Freezer', '-2', 'Morning', '2026-08-01 07:30']);

    const day = get(script, { action: 'day', date: '8/1/26' });
    expect((day.stations as Record<string, unknown>)['Freezer']).toEqual({
      Morning: '-2', '2 PM': '', Night: '',
    });
  });
});

describe('erasing from the menu, the only way left', () => {
  it('dough: clears every data row but keeps headings and the bible mirrors', () => {
    const script = freshDough();
    post(script, biblesToPayload(bibles));
    post(script, dayPayload('2026-08-01'));
    post(script, dayPayload('2026-08-02'));
    const input = script.world.ss.getSheetByName('2PM Dough Count')!;
    expect(input.getLastRow()).toBe(3);

    expect(script.fns.wipeAllData()).toBe(2);
    expect(input.getLastRow()).toBe(1); // header only
    expect(input.headerRow(3)).toEqual(['Date', "Today's Forecast", 'Current Sales']);
    expect(script.world.ss.getSheetByName('Dough Bible')!.getLastRow()).toBeGreaterThan(1);

    // Life goes on: the next save starts cleanly at row 2.
    post(script, dayPayload('2026-08-03'));
    expect(input.getLastRow()).toBe(2);
  });

  it('temps: clears the Log and station tabs, keeping the station names', () => {
    const script = freshTemps();
    post(script, {
      type: 'temps', date: '2026-08-01',
      items: [{ time: '07:02', slot: 'Morning', readings: [
        { station: 'Pizza 1', temp: 38.5 }, { station: 'Freezer', temp: -4 }] }],
    });
    expect(script.world.ss.getSheetByName('Log')!.getLastRow()).toBe(3);

    script.fns.wipeAllData();
    expect(script.world.ss.getSheetByName('Log')!.getLastRow()).toBe(1);
    expect(script.world.ss.getSheetByName('Pizza 1')!.getLastRow()).toBe(1);
    const overview = script.world.ss.getSheetByName('Overview')!;
    expect(overview.rowByIndex(2, 4)).toEqual(['Pizza 1', '', '', '']);
  });

  it('temps: erasing is not reachable over the web either', () => {
    const script = freshTemps();
    const answer = post(script, { type: 'wipe', confirm: 'WIPE ALL DATA' });
    expect(answer.ok).toBe(false);
    expect(String(answer.error)).toContain('unknown type');
  });
});

describe('dough script — batched reads (one pass per tab, any number of dates)', () => {
  it('date / recent / range agree on content, and absent tabs stay null', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    post(script, dayPayload('2026-08-02'));
    post(script, {
      type: 'eon',
      date: '2026-08-02',
      tabs: [{ tab: 'EON Dough Count', row: { Date: '2026-08-02', 'EON Sales': 9100 } }],
    });

    const one = get(script, { action: 'date', date: '2026-08-01' });
    const tabs = one.tabs as Record<string, Record<string, string> | null>;
    expect(one.ok).toBe(true);
    expect(tabs['2PM Dough Count']!["Today's Forecast"]).toBe('7200');
    expect(tabs['2PM Dough Count']!.Date).toBe('2026-08-01');
    // A tab with no row for this date reads null, not an empty object.
    expect(tabs['EON Dough Count']).toBeNull();

    // recent returns the same rows, newest dates last, one entry per date.
    const recent = get(script, { action: 'recent', n: '30' });
    const recentDates = recent.dates as Record<string, Record<string, Record<string, string> | null>>;
    expect(Object.keys(recentDates).sort()).toEqual(['2026-08-01', '2026-08-02']);
    expect(recentDates['2026-08-01']!['2PM Dough Count']).toEqual(tabs['2PM Dough Count']);
    expect(recentDates['2026-08-02']!['EON Dough Count']!['EON Sales']).toBe('9100');

    // range narrows by date without changing row content.
    const range = get(script, { action: 'range', from: '2026-08-02', to: '2026-08-31' });
    const rangeDates = range.dates as Record<string, unknown>;
    expect(Object.keys(rangeDates)).toEqual(['2026-08-02']);

    // n caps the list to the most recent dates.
    const justOne = get(script, { action: 'recent', n: '1' });
    expect(Object.keys(justOne.dates as object)).toEqual(['2026-08-02']);
  });

  it('a duplicate hand-typed date row resolves to the first one, as a top-down scan would', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    const input = script.world.ss.getSheetByName('2PM Dough Count')!;
    // Someone hand-adds a second row for the same date, in another format.
    input.setCell(3, 1, '8/1/26');
    input.setCell(3, 2, 9999);

    const answer = get(script, { action: 'date', date: '2026-08-01' });
    const tabs = answer.tabs as Record<string, Record<string, string> | null>;
    expect(tabs['2PM Dough Count']!["Today's Forecast"]).toBe('7200'); // the first row wins
    // …and a save still merges into that same first row rather than the duplicate.
    post(script, {
      type: 'day',
      date: '8/1/26',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '8/1/26', "Today's Forecast": 8100 } }],
    });
    expect(input.getCell(2, 2)).toBe(8100);
    expect(input.getCell(3, 2)).toBe(9999); // duplicate untouched
  });

  it('reads work on an empty log and on a date nobody saved', () => {
    const script = freshDough();
    expect(get(script, { action: 'recent', n: '30' }).dates).toEqual({});
    const answer = get(script, { action: 'date', date: '2026-08-01' });
    const tabs = answer.tabs as Record<string, unknown>;
    expect(answer.ok).toBe(true);
    expect(Object.values(tabs).every((t) => t === null)).toBe(true);
  });
});

describe('writing past the sheet ceiling (a fresh Google sheet stops at 1000 rows)', () => {
  it('dough: a save that lands past the last row grows the sheet instead of throwing', () => {
    const script = freshDough();
    const input = script.world.ss.getSheetByName('2PM Dough Count')!;
    // Pretend the log already fills the sheet to its ceiling.
    input.setCell(input.getMaxRows(), 1, '2026-01-01');
    expect(input.getLastRow()).toBe(1000);

    const answer = post(script, dayPayload('2026-08-01'));
    expect(answer.ok).toBe(true); // a throw here would park the record as "rejected"
    expect(input.getMaxRows()).toBeGreaterThan(1000);
    expect(input.getCell(1001, 2)).toBe(7200);
  });

  it('temps: the append-only Log grows past the ceiling rather than refusing saves', () => {
    const script = freshTemps();
    const log = script.world.ss.getSheetByName('Log')!;
    log.setCell(log.getMaxRows(), 1, '2026-01-01');

    const answer = post(script, {
      type: 'temps',
      date: '2026-08-01',
      items: [{ time: '07:02', slot: 'Morning', readings: [{ station: 'Pizza 1', temp: 38 }] }],
    });
    expect(answer).toMatchObject({ ok: true, saved: 1 });
    expect(log.getMaxRows()).toBeGreaterThan(1000);
    expect(log.rowByIndex(1001, 5)).toEqual(['2026-08-01', '07:02', 'Morning', 'Pizza 1', '38']);
  });
});

describe('a wipe erases data without stripping the sheet formatting', () => {
  it('keeps the header row and the sheet size a wipe should never shrink', () => {
    const script = freshDough();
    const input = script.world.ss.getSheetByName('2PM Dough Count')!;
    const maxRowsBefore = input.getMaxRows();
    post(script, dayPayload('2026-08-01'));
    expect(input.getLastRow()).toBe(2);

    script.fns.wipeAllData();
    expect(input.getLastRow()).toBe(1); // data gone
    expect(input.headerRow(2)[0]).toBe('Date'); // header intact
    // Deleting rows would have shrunk the sheet and its formats along with it.
    expect(input.getMaxRows()).toBe(maxRowsBefore);
  });
});

/**
 * One fully recorded day, exactly as the notebook would hold it. Every count
 * sits at 100 balls, so the arithmetic is checkable at a glance:
 *   AM use = last EON (100) − 2 PM count (100 − am) = am
 *   PM use = after gang (100 + pm) − tonight's EON (100) = pm
 * and the day's whole use per size is exactly `use`. Half the takings are in
 * by 2 PM, so the morning, the night and the whole day all run at the same
 * dough-per-dollar rate and the pooled fit stays hand-checkable. Tonight's
 * closing 100 seeds tomorrow's morning, so consecutive days chain like real ones.
 */
function fullDay(script: LoadedScript, date: string, sales: number, use: number, bible?: string) {
  const am = Math.floor(use / 2);
  const pm = use - am;
  post(script, {
    type: 'day',
    date,
    tabs: [
      { tab: '2PM Dough Count',
        row: { Date: date, 'Current Sales': sales / 2, 'Indi Count': 100 - am, 'Small Count': 100 - am,
          'Large Count': 100 - am, 'Sic Count': 100 - am, ...(bible ? { Bible: bible } : {}) } },
      { tab: 'Estimated Dough After Gang',
        row: { Date: date, Indi: 100 + pm, Small: 100 + pm, Large: 100 + pm, Sic: 100 + pm } },
    ],
  });
  post(script, {
    type: 'eon',
    date,
    tabs: [
      { tab: 'EON Dough Count',
        row: { Date: date, 'EON Sales': sales, 'EON Indi Count': 100, 'EON Small Count': 100,
          'EON Large Count': 100, 'EON Sic Count': 100 } },
    ],
  });
}

/** A use tab's row for a date, as displayed — dates are not at fixed rows on every tab. */
function useRow(script: LoadedScript, tab: string, date: string): string[] {
  const sheet = script.world.ss.getSheetByName(tab)!;
  for (let r = 2; r <= sheet.getLastRow(); r++) {
    const row = sheet.rowByIndex(r, 8);
    if (row[0] === date) return row;
  }
  throw new Error(`${tab} has no row for ${date}`);
}

/** The stats block (from column X) for one size on a Bieblerb tab. */
function stats(script: LoadedScript, tab: string, size: 'Indi' | 'Small' | 'Large' | 'Sic'): string[] {
  const sheet = script.world.ss.getSheetByName(tab)!;
  const row = 2 + ['Indi', 'Small', 'Large', 'Sic'].indexOf(size);
  return sheet.rowByIndex(row, 30).slice(23);
}

/** A bare closing count with no takings: feeds the next morning, is no point itself. */
function seedEon(script: LoadedScript, date: string) {
  post(script, {
    type: 'eon',
    date,
    tabs: [
      { tab: 'EON Dough Count',
        row: { Date: date, 'EON Indi Count': 100, 'EON Small Count': 100,
          'EON Large Count': 100, 'EON Sic Count': 100 } },
    ],
  });
}

/** The 2 PM page's "closed tomorrow": tomorrow's forecast typed as 0. */
function closedTomorrow(script: LoadedScript, date: string) {
  post(script, {
    type: 'day', date,
    tabs: [{ tab: '2PM Dough Count', row: { Date: date, "Tomorrow's Forecast": 0 } }],
  });
}

describe('the new bible builds itself as whole days accumulate', () => {
  it('derives each day as AM + PM from the recorded tabs, then fits', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    const build = script.world.ss.getSheetByName('New Bieblerb')!;

    // Under three days a line is noise, so nothing is suggested yet.
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    expect(build.getCell(2, 10)).toBe(''); // New Indi still blank

    // A third day makes the trend real: use runs at 1% of sales.
    fullDay(script, '2026-09-04', 8000, 80, 'regular');
    // The history block holds the derived whole days, hand-checkable.
    expect(build.getCell(2, 2)).toBe(4000);
    expect(build.getCell(2, 3)).toBe(40); // 20 in the morning + 20 at night
    expect(build.getCell(2, 6)).toBe(40);
    expect(build.getCell(4, 2)).toBe(8000);
    expect(build.getCell(4, 5)).toBe(80);
    // The three use tabs hold the same night three ways, each against its own
    // takings, with nothing ignored.
    expect(useRow(script, 'AM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '2000', '20', '20', '20', '20', 'regular', '']);
    expect(useRow(script, 'PM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '2000', '20', '20', '20', '20', 'regular', '']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '4000', '40', '40', '40', '40', 'regular', '']);
    // Three nights, three kinds each: nine points behind every size's line.
    expect(stats(script, 'New Bieblerb', 'Indi')).toEqual(['Indi', '9', '3', '3', '3', '3', '0']);
    // And the suggestion columns fill beside the current bible.
    const first = bibles.regular.rows[0]!;
    expect(build.getCell(2, 8)).toBe(first.sales); // X Sales
    expect(build.getCell(2, 9)).toBe(first.indi); // Old Indi — today's bible
    expect(build.getCell(2, 10)).toBe(Math.round(first.sales * 0.01)); // New Indi — the fit
    expect(build.getCell(2, 12)).toBe(first.sales);
    expect(build.getCell(2, 13)).toBe(first.small);
    expect(build.getCell(2, 21)).toBe(first.sic);

    // One day at double the rate cannot drag a median-of-slopes line off nine
    // points that agree — that steadiness is the point of the fit.
    fullDay(script, '2026-09-05', 10000, 200, 'regular');
    expect(build.getCell(2, 10)).toBe(Math.round(first.sales * 0.01));
    // Two of them can: the line keeps sharpening as the record grows.
    fullDay(script, '2026-09-06', 9000, 180, 'regular');
    expect(build.getCell(2, 10)).not.toBe(Math.round(first.sales * 0.01));
    expect(stats(script, 'New Bieblerb', 'Indi')).toEqual(['Indi', '15', '5', '5', '5', '5', '0']);
  });

  it('two nights are six points and still no suggestion — the gate counts nights', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    expect(stats(script, 'New Bieblerb', 'Small')).toEqual(['Small', '6', '2', '2', '2', '2', '0']);
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 14)).toBe(''); // New Small
  });

  it('peach days build the peach suggestion by date, leaving the regular one alone', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    // No Bible cell on these — July dates fall to peach by the season rule.
    seedEon(script, '2026-07-01');
    fullDay(script, '2026-07-02', 4000, 40);
    fullDay(script, '2026-07-03', 6000, 60);
    fullDay(script, '2026-07-04', 8000, 80);
    expect(script.world.ss.getSheetByName('New Peach Bieblerb')!.getCell(2, 2)).toBe(4000);
    expect(script.world.ss.getSheetByName('New Peach Bieblerb')!.getCell(2, 10)).not.toBe('');
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 10)).toBe('');
  });

  it("a 2 PM row's Bible cell outranks the date", () => {
    const script = freshDough();
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'peach'); // September, forced peach
    expect(script.world.ss.getSheetByName('New Peach Bieblerb')!.getCell(2, 2)).toBe(4000);
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 2)).toBe('');
  });

  it('a count that ROSE overnight is kept as a negative figure, so miscounts cancel', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    // Day 3: Small's 2 PM count is ABOVE last night's close — a tray counted
    // one way. Throwing such mornings away kept only the miscounts that went
    // the OTHER way, which read every size high.
    post(script, {
      type: 'day', date: '2026-09-03',
      tabs: [
        { tab: '2PM Dough Count',
          row: { Date: '2026-09-03', 'Current Sales': 3000, 'Indi Count': 80, 'Small Count': 120,
            'Large Count': 80, 'Sic Count': 80, Bible: 'regular' } },
        { tab: 'Estimated Dough After Gang',
          row: { Date: '2026-09-03', Indi: 120, Small: 120, Large: 120, Sic: 120 } },
      ],
    });
    post(script, {
      type: 'eon', date: '2026-09-03',
      tabs: [{ tab: 'EON Dough Count',
        row: { Date: '2026-09-03', 'EON Sales': 6000, 'EON Indi Count': 100,
          'EON Small Count': 100, 'EON Large Count': 100, 'EON Sic Count': 100 } }],
    });
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getCell(3, 2)).toBe(6000);
    expect(build.getCell(3, 3)).toBe(40); // Indi: AM 20 + PM 20
    // Small: the morning reads -20 and the evening +20. The whole day is
    // close-to-close (100 at close, nothing made, 100 at close): the 2 PM
    // count cancels out of it, so it is a true zero, not an abstention.
    expect(build.getCell(3, 4)).toBe(0);
    expect(useRow(script, 'AM Dough Use', '2026-09-03'))
      .toEqual(['2026-09-03', '3000', '20', '-20', '20', '20', 'regular', '']);
    expect(useRow(script, 'PM Dough Use', '2026-09-03'))
      .toEqual(['2026-09-03', '3000', '20', '20', '20', '20', 'regular', '']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-03'))
      .toEqual(['2026-09-03', '6000', '40', '0', '40', '40', 'regular', '']);
    // Nothing abstains: Small has all six points from its two nights.
    expect(stats(script, 'New Bieblerb', 'Small')).toEqual(['Small', '6', '2', '2', '2', '2', '0']);
  });

  it('the morning comes from the close before it — a gap on an open day abstains', () => {
    const script = freshDough();
    seedEon(script, '2026-09-01');
    // Yesterday's close exists: the day counts, morning and night.
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getCell(2, 2)).toBe(4000);
    expect(build.getCell(2, 3)).toBe(40);

    // Nothing on Thursday the 3rd, an open day: the 4th has no close to count
    // from, so it abstains outright — the sheet never guesses across a gap,
    // and a PM-only figure is never passed off as a whole day. No row at all.
    fullDay(script, '2026-09-04', 9000, 90, 'regular');
    expect(build.getCell(3, 1)).toBe('');
    expect(build.getCell(3, 2)).toBe('');
    // The tabs say so in words, and the evening of the 4th still counts.
    expect(useRow(script, 'AM Dough Use', '2026-09-04'))
      .toEqual(['2026-09-04', '4500', '', '', '', '', 'regular', 'no close yesterday']);
    expect(useRow(script, 'PM Dough Use', '2026-09-04'))
      .toEqual(['2026-09-04', '4500', '45', '45', '45', '45', 'regular', '']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-04'))
      .toEqual(['2026-09-04', '9000', '', '', '', '', 'regular', 'no close yesterday']);
  });

  it('a Tuesday morning counts from Saturday night, across the closed Sunday and Monday (owner, Dec 2026)', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-04'); // Friday
    fullDay(script, '2026-09-05', 6000, 60, 'regular'); // Saturday
    fullDay(script, '2026-09-08', 4000, 40, 'regular'); // Tuesday
    // Saturday closed on 100 a size and Tuesday's 2 PM count was 80: 20 used.
    expect(useRow(script, 'AM Dough Use', '2026-09-08'))
      .toEqual(['2026-09-08', '2000', '20', '20', '20', '20', 'regular', '']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-08'))
      .toEqual(['2026-09-08', '4000', '40', '40', '40', '40', 'regular', '']);
    expect(stats(script, 'New Bieblerb', 'Indi').slice(1, 6)).toEqual(['6', '2', '2', '2', '2']);
  });

  it('…but not from a Saturday that said "closed tomorrow", nor across a closed day that holds a row', () => {
    const saturday = () => {
      const script = freshDough();
      seedEon(script, '2026-09-04');
      fullDay(script, '2026-09-05', 6000, 60, 'regular');
      return script;
    };

    // "Closed tomorrow" planned no dough for the next open day, so whatever
    // Tuesday opened on was made off the record.
    const closed = saturday();
    closedTomorrow(closed, '2026-09-05');

    // A Monday somebody worked and never closed: dough moved, unmeasured.
    const worked = saturday();
    post(worked, {
      type: 'day', date: '2026-09-07',
      tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-09-07', 'Current Sales': 1000, 'Indi Count': 90,
        'Small Count': 90, 'Large Count': 90, 'Sic Count': 90 } }],
    });

    // A stray row left on the Sunday blocks the walk the same way.
    const stray = saturday();
    post(stray, {
      type: 'day', date: '2026-09-06',
      tabs: [{ tab: 'Estimated Dough After Gang', row: { Date: '2026-09-06', Indi: 100, Small: 100, Large: 100, Sic: 100 } }],
    });

    const tue = '2026-09-08';
    fullDay(closed, tue, 4000, 40, 'regular');
    fullDay(worked, tue, 4000, 40, 'regular');
    fullDay(stray, tue, 4000, 40, 'regular');
    // Each Tuesday: no morning and no whole day [AM, All Day, PM] - the evening still counts.
    const unmeasured = ['no close yesterday', 'no close yesterday', ''];
    expect([useRow(closed, 'AM Dough Use', tue)[7], useRow(closed, 'All Day Dough Use', tue)[7],
      useRow(closed, 'PM Dough Use', tue)[7]], 'closed tomorrow').toEqual(unmeasured);
    expect([useRow(worked, 'AM Dough Use', tue)[7], useRow(worked, 'All Day Dough Use', tue)[7],
      useRow(worked, 'PM Dough Use', tue)[7]], 'worked Monday').toEqual(unmeasured);
    expect([useRow(stray, 'AM Dough Use', tue)[7], useRow(stray, 'All Day Dough Use', tue)[7],
      useRow(stray, 'PM Dough Use', tue)[7]], 'stray Sunday row').toEqual(unmeasured);
    // The worked Monday's own morning does count from Saturday night.
    expect(useRow(worked, 'AM Dough Use', '2026-09-07'))
      .toEqual(['2026-09-07', '1000', '10', '10', '10', '10', 'regular', '']);
  });

  it('a day the gang total never reached has no evening and no whole day — but keeps its morning', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    // 2 PM count and EON exist; Estimated Dough After Gang was never written.
    post(script, {
      type: 'day', date: '2026-09-02',
      tabs: [{ tab: '2PM Dough Count',
        row: { Date: '2026-09-02', 'Current Sales': 2000, 'Indi Count': 80, 'Small Count': 80,
          'Large Count': 80, 'Sic Count': 80, Bible: 'regular' } }],
    });
    post(script, {
      type: 'eon', date: '2026-09-02',
      tabs: [{ tab: 'EON Dough Count',
        row: { Date: '2026-09-02', 'EON Sales': 4000, 'EON Indi Count': 60,
          'EON Small Count': 60, 'EON Large Count': 60, 'EON Sic Count': 60 } }],
    });
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 1)).toBe('');
    expect(useRow(script, 'AM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '2000', '20', '20', '20', '20', 'regular', '']);
    expect(useRow(script, 'PM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '2000', '', '', '', '', 'regular', 'no after-gang figure']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '4000', '', '', '', '', 'regular', 'no after-gang figure']);
    expect(stats(script, 'New Bieblerb', 'Indi')).toEqual(['Indi', '1', '1', '1', '0', '0', '0']);
  });

  it("an AM point stands when the night's sales were never typed", () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    post(script, {
      type: 'day', date: '2026-09-02',
      tabs: [
        { tab: '2PM Dough Count',
          row: { Date: '2026-09-02', 'Current Sales': 2000, 'Indi Count': 80, 'Small Count': 80,
            'Large Count': 80, 'Sic Count': 80, Bible: 'regular' } },
        { tab: 'Estimated Dough After Gang',
          row: { Date: '2026-09-02', Indi: 120, Small: 120, Large: 120, Sic: 120 } },
      ],
    });
    // Closed out with counts but the takings never typed.
    seedEon(script, '2026-09-02');
    // The morning is a complete observation on its own …
    expect(useRow(script, 'AM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '2000', '20', '20', '20', '20', 'regular', '']);
    // … the evening and the whole day are measured but cannot sit against takings.
    expect(useRow(script, 'PM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '', '20', '20', '20', '20', 'regular', 'no takings']);
    expect(useRow(script, 'All Day Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '', '40', '40', '40', '40', 'regular', 'no takings']);
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 1)).toBe('');
    expect(stats(script, 'New Bieblerb', 'Large')).toEqual(['Large', '1', '1', '1', '0', '0', '0']);
  });

  it('a wild night is written, marked as an outlier, and left out of the fit', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 5000, 52, 'regular');
    fullDay(script, '2026-09-04', 6000, 60, 'regular');
    fullDay(script, '2026-09-05', 7000, 68, 'regular');
    fullDay(script, '2026-09-06', 8000, 80, 'regular');
    fullDay(script, '2026-09-07', 10000, 100, 'regular');
    // Ten times the usual dough per dollar — a sales figure typed a digit
    // short, most likely. Its figures stay on the record; only the fit skips it.
    fullDay(script, '2026-09-08', 900, 90, 'regular');
    const marks = 'Indi outlier, Small outlier, Large outlier, Sic outlier';
    expect(useRow(script, 'AM Dough Use', '2026-09-08'))
      .toEqual(['2026-09-08', '450', '45', '45', '45', '45', 'regular', marks]);
    expect(useRow(script, 'PM Dough Use', '2026-09-08'))
      .toEqual(['2026-09-08', '450', '45', '45', '45', '45', 'regular', marks]);
    expect(useRow(script, 'All Day Dough Use', '2026-09-08'))
      .toEqual(['2026-09-08', '900', '90', '90', '90', '90', 'regular', marks]);
    // Six nights of three kinds stay; the wild night's three points are out.
    for (const size of ['Indi', 'Small', 'Large', 'Sic'] as const) {
      expect(stats(script, 'New Bieblerb', size)).toEqual([size, '18', '6', '6', '6', '6', '3']);
    }
    // And the line still says one per cent.
    const first = bibles.regular.rows[0]!;
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 10)).toBe(Math.round(first.sales * 0.01));
  });

  it('the outlier fences: quartiles by halves, nothing under four values, nothing on a zero spread', () => {
    const script = freshDough();
    expect(script.fns.outlierFences([9, 10, 10, 11, 12, 60])).toEqual({ lo: 7, hi: 15 });
    expect(script.fns.outlierFences([10, 10, 10, 10])).toBeNull();
    expect(script.fns.outlierFences([1, 2, 3])).toBeNull();
  });

  it('the use tabs are rewritten in full after every close and heal their own headings', () => {
    const script = freshDough();
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    const am = script.world.ss.getSheetByName('AM Dough Use')!;
    // A notebook from before the Ignored column: its heading is missing.
    am.setCell(1, 8, '');
    // The next close rewrites the tab, heading and all …
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    expect(am.headerRow(8)[7]).toBe('Ignored');
    // … and a row an old phone posts against the healed heading is accepted,
    // then superseded by the rebuild that follows the next close.
    const answer = post(script, {
      type: 'day', date: '2026-09-03',
      tabs: [{ tab: 'AM Dough Use',
        row: { Date: '2026-09-03', 'AM Sales $': 999, 'AM Indi Use': 999, 'AM Small Use': 999,
          'AM Large Use': 999, 'AM Sic Use': 999, 'Bible Used': 'regular' } }],
    });
    expect(answer.ok).toBe(true);
    expect(useRow(script, 'AM Dough Use', '2026-09-03')[2]).toBe('999');
    fullDay(script, '2026-09-04', 8000, 80, 'regular');
    expect(useRow(script, 'AM Dough Use', '2026-09-03'))
      .toEqual(['2026-09-03', '3000', '30', '30', '30', '30', 'regular', '']);
    // One row per recorded night, ascending, nothing else.
    expect(am.getLastRow()).toBe(1 + 3);
    expect(am.rowByIndex(2, 1)[0]! < am.rowByIndex(3, 1)[0]!).toBe(true); // both rows exist: asserted above
  });

  it('a row posted by an old cached phone is accepted, then superseded by the rebuild', () => {
    const script = freshDough();
    seedEon(script, '2026-09-01');
    post(script, {
      type: 'day', date: '2026-09-02',
      tabs: [
        { tab: '2PM Dough Count',
          row: { Date: '2026-09-02', 'Indi Count': 80, 'Small Count': 80,
            'Large Count': 80, 'Sic Count': 80, Bible: 'regular' } },
        { tab: 'Estimated Dough After Gang',
          row: { Date: '2026-09-02', Indi: 120, Small: 120, Large: 120, Sic: 120 } },
      ],
    });
    // The old app writes its own phone-derived total alongside the EON save.
    const answer = post(script, {
      type: 'eon', date: '2026-09-02',
      tabs: [
        { tab: 'EON Dough Count',
          row: { Date: '2026-09-02', 'EON Sales': 4000, 'EON Indi Count': 100,
            'EON Small Count': 100, 'EON Large Count': 100, 'EON Sic Count': 100 } },
        { tab: 'PM Dough Use',
          row: { Date: '2026-09-02', 'PM Sales $': 999, 'PM Indi Use': 999, 'PM Small Use': 999,
            'PM Large Use': 999, 'PM Sic Use': 999, 'Bible Used': 'regular' } },
        { tab: 'New Bieblerb',
          row: { Date: '2026-09-02', 'Total Sales': 9999, Indi: 999, Small: 999, Large: 999, Sic: 999 } },
      ],
    });
    expect(answer.ok).toBe(true); // never rejected — stale caches are real
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getCell(2, 2)).toBe(4000); // the derived day, not the posted one
    expect(build.getCell(2, 3)).toBe(40); // AM 20 + PM 20
    // The PM row too: derived figures, and no 2 PM takings on that row means
    // the evening cannot sit against takings of its own.
    expect(useRow(script, 'PM Dough Use', '2026-09-02'))
      .toEqual(['2026-09-02', '', '20', '20', '20', '20', 'regular', 'no takings']);
  });

  it('Erase all data really erases the fit history on the next refresh', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    fullDay(script, '2026-09-04', 8000, 80, 'regular');
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getCell(2, 10)).not.toBe('');

    script.fns.wipeAllData();
    script.fns.refreshBibleBuilds();
    expect(build.getCell(2, 2)).toBe(''); // history gone with the log
    expect(build.getCell(2, 10)).toBe(''); // and nothing suggested any more
    expect(script.world.ss.getSheetByName('AM Dough Use')!.getLastRow()).toBe(1); // headings only
    expect(script.world.ss.getSheetByName('All Day Dough Use')!.getLastRow()).toBe(1);
  });
});

describe('the app can read the suggestion back for its graph', () => {
  type BibleRows = { sales: number; old: Record<string, number | null>; new: Record<string, number | null> }[];
  const read = (script: LoadedScript) =>
    (get(script, { action: 'bibles' }).bibles as Record<string, BibleRows>);

  it("pairs each threshold with today's bible and the suggestion", () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    fullDay(script, '2026-09-04', 8000, 80, 'regular');

    const out = read(script);
    // One row per threshold in that bible — not per recorded day.
    expect(out.dough).toHaveLength(bibles.regular.rows.length);
    const first = bibles.regular.rows[0]!;
    expect(out.dough![0]!.sales).toBe(first.sales);
    expect(out.dough![0]!.old).toEqual({
      indi: first.indi, small: first.small, large: first.large, sic: first.sic,
    });
    // Whole-day use ran at 1% of sales on all four sizes, so the fit says so.
    expect(out.dough![0]!.new.indi).toBe(Math.round(first.sales * 0.01));
    expect(out.dough![0]!.new.sic).toBe(Math.round(first.sales * 0.01));
    // The last threshold comes back too, so the graph spans the whole bible.
    const last = bibles.regular.rows[bibles.regular.rows.length - 1]!;
    expect(out.dough![out.dough!.length - 1]!.sales).toBe(last.sales);
  });

  it('reports "nothing suggested yet" as null, never as a zero', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular'); // two days: under the gate

    const out = read(script);
    // Today's bible is known; the suggestion is not. A 0 here would draw a
    // line along the floor and read as "the new bible says make none".
    expect(out.dough![0]!.old.indi).toBe(bibles.regular.rows[0]!.indi);
    expect(out.dough![0]!.new.indi).toBeNull();
    // No peach days at all — that bible is simply empty, not zeroed.
    expect(out.peach!.every((row) => row.new.indi === null)).toBe(true);
  });

  it('answers with an empty list rather than throwing when a tab is missing', () => {
    const script = freshDough();
    script.world.ss.deleteSheet(script.world.ss.getSheetByName('New Peach Bieblerb')!);
    const out = read(script);
    expect(out.peach).toEqual([]);
    expect(get(script, { action: 'bibles' }).ok).toBe(true);
  });

  it('is empty before any bible has been mirrored', () => {
    const script = freshDough();
    const out = read(script);
    expect(out.dough).toEqual([]);
    expect(out.peach).toEqual([]);
  });
});

describe("temps script — the graph's last-few readings per station", () => {
  const ALL_STATIONS = ['Pizza 1', 'Pizza Lowboy', 'Pizza 2', 'Slice', 'Salad',
    'Reach-In', 'Walk-In', 'Freezer'];

  /** One full recorded day: all eight stations, all three slots. Fridges sit
   *  near `base` and climb 1° per slot; the freezer runs below zero. */
  function tempsDay(script: LoadedScript, date: string, base: number) {
    const temp = (station: string, bump: number) =>
      station === 'Freezer' ? -6 + bump : base + bump;
    post(script, {
      type: 'temps', date,
      items: [
        { time: '08:30', slot: 'Morning', readings: ALL_STATIONS.map((s) => ({ station: s, temp: temp(s, 0) })) },
        { time: '14:05', slot: '2 PM', readings: ALL_STATIONS.map((s) => ({ station: s, temp: temp(s, 1) })) },
        { time: '21:15', slot: 'Night', readings: ALL_STATIONS.map((s) => ({ station: s, temp: temp(s, 2) })) },
      ],
    });
  }

  type Reading = { date: string; time: string; slot: string; temp: number };
  const recent = (script: LoadedScript, n?: number) =>
    (get(script, { action: 'recent', ...(n ? { n: String(n) } : {}) })
      .stations as Record<string, Reading[]>);

  it('returns the last three per station, oldest first, negatives intact', () => {
    const script = freshTemps();
    tempsDay(script, '2026-08-14', 36);
    tempsDay(script, '2026-08-15', 37);
    tempsDay(script, '2026-08-16', 38);

    const out = recent(script);
    expect(Object.keys(out).sort()).toEqual([...ALL_STATIONS].sort());
    // Three each — and they are the LAST day's three slots, in taken order.
    expect(out['Pizza 1']).toEqual([
      { date: '2026-08-16', time: '08:30', slot: 'Morning', temp: 38 },
      // Read back the way Google SHOWS the slot it was sent as "2 PM" — the app's
      // normalizeSlot() turns it back.
      { date: '2026-08-16', time: '14:05', slot: '2:00 PM', temp: 39 },
      { date: '2026-08-16', time: '21:15', slot: 'Night', temp: 40 },
    ]);
    // The freezer's readings stay below zero — never clamped or dropped.
    expect(out.Freezer!.map((r) => r.temp)).toEqual([-6, -5, -4]);
  });

  it('a station with fewer readings hands over what it has', () => {
    const script = freshTemps();
    post(script, {
      type: 'temps', date: '2026-08-16',
      items: [{ time: '09:00', slot: 'Morning', readings: [{ station: 'Walk-In', temp: 36 }] }],
    });
    const out = recent(script);
    expect(out['Walk-In']).toHaveLength(1);
    expect(out['Pizza 1']).toBeUndefined();
  });

  it('an empty log answers with no stations, never a throw', () => {
    const script = freshTemps();
    expect(get(script, { action: 'recent' })).toEqual({ ok: true, stations: {} });
  });

  it('a correction shows up as the newest reading, like the paper log it mirrors', () => {
    const script = freshTemps();
    tempsDay(script, '2026-08-16', 36);
    // The 2 PM figure gets re-entered later that evening.
    post(script, {
      type: 'temps', date: '2026-08-16',
      items: [{ time: '21:40', slot: '2 PM', readings: [{ station: 'Slice', temp: 39 }] }],
    });
    const out = recent(script);
    expect(out.Slice!.map((r) => r.temp)).toEqual([37, 38, 39]);
    expect(out.Slice![2]).toMatchObject({ slot: '2:00 PM', time: '21:40' });
  });

  it('asks for more with n, capped sanely', () => {
    const script = freshTemps();
    tempsDay(script, '2026-08-15', 36);
    tempsDay(script, '2026-08-16', 38);
    expect(recent(script, 5)['Pizza 1']).toHaveLength(5);
    expect(recent(script, 99)['Pizza 1']).toHaveLength(6); // cap, then all it has
  });
});

describe('the bible mirror cannot go missing behind a stale memory', () => {
  it('rewrites the mirrors when they are empty, even though the hash matches', () => {
    const script = freshDough();
    expect(post(script, { ...biblesToPayload(bibles) }))
      .toMatchObject({ bibles: 'updated' });
    // An unchanged resend is still a no-op while the mirrors hold their rows.
    expect(post(script, { ...biblesToPayload(bibles) }))
      .toMatchObject({ bibles: 'unchanged' });

    // A wipe empties the sheet but not the script's memory of the last hash.
    script.world.ss.getSheetByName('Dough Bible')!.clear();
    expect(post(script, { ...biblesToPayload(bibles) }))
      .toMatchObject({ bibles: 'updated' });
    expect(script.world.ss.getSheetByName('Dough Bible')!.getLastRow())
      .toBe(bibles.regular.rows.length + 1);
  });
});

/**
 * The spreadsheet has its OWN timezone, separate from the Apps Script
 * project's. A date-only cell is stored as midnight in the SHEET's zone, so a
 * script asking the Date object for its own getDate() — which answers in the
 * SCRIPT's zone — reads the wrong day whenever the two disagree.
 *
 * The failure that causes is not a wrong date on screen. It is that the
 * merge-upsert stops recognising its own row: the incoming payload's date is a
 * string (never shifted), the stored cell is a Date (shifted), so they never
 * match and every save appends instead of merging. Silently, for ever.
 */
describe('dough script — the spreadsheet/script timezone trap', () => {
  const rowsOn = (script: LoadedScript, tab: string) => {
    const sheet = script.world.ss.getSheetByName(tab)!;
    let n = 0;
    for (let r = 2; r <= sheet.getLastRow(); r++) if (sheet.getCell(r, 1) !== '') n++;
    return n;
  };

  it('merges into the SAME row when the sheet runs ahead of the script', () => {
    const script = freshDough();
    script.world.ss.tzShiftHours = 13; // sheet's zone well ahead of the script's
    post(script, dayPayload('2026-08-01'));
    post(script, dayPayload('2026-08-01'));
    post(script, dayPayload('2026-08-01'));
    expect(rowsOn(script, '2PM Dough Count')).toBe(1);
  });

  it('a sheet running BEHIND the script was always safe — which is why this hid', () => {
    // Sheet-midnight lands later the same day in the script's zone, so the day
    // never shifts. Only a sheet ahead of the script breaks — which is what
    // makes the fault intermittent and easy to miss.
    const script = freshDough();
    script.world.ss.tzShiftHours = -11;
    post(script, dayPayload('2026-08-02'));
    post(script, dayPayload('2026-08-02'));
    expect(rowsOn(script, '2PM Dough Count')).toBe(1);
  });

  it('a shifted date still reads back as the day it was saved under', () => {
    const script = freshDough();
    script.world.ss.tzShiftHours = 13;
    post(script, dayPayload('2026-08-03'));
    const answer = get(script, { action: 'date', date: '2026-08-03' }) as {
      ok: boolean; tabs: Record<string, { Date: string } | null>;
    };
    expect(answer.ok).toBe(true);
    expect(answer.tabs['2PM Dough Count']?.Date).toBe('2026-08-03');
  });
});

describe("our own refusals vs Google's transient failures", () => {
  // The catch in doPost sorts throws into two piles: a structural problem
  // the owner can fix (a moved heading, a missing tab) is TERMINAL and told
  // in plain words; anything else thrown mid-request is Google misbehaving
  // and answers retryable-shaped, so the app's backoff ladder — not a red
  // "SHEET REFUSED" nobody can act on — handles it.
  it('dough: a Google hiccup mid-save answers retryable, and the next try lands', () => {
    const script = freshDough();
    const real = script.world.ss.getSheetByName.bind(script.world.ss);
    let hiccups = 1;
    script.world.ss.getSheetByName = (name: string) => {
      if (hiccups > 0) {
        hiccups--;
        throw new Error('Service Spreadsheets failed while accessing document');
      }
      return real(name);
    };
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: false, retryable: true });
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: true });
  });

  it('temps: the same sorting applies', () => {
    const script = freshTemps();
    const real = script.world.ss.getSheetByName.bind(script.world.ss);
    let hiccups = 1;
    script.world.ss.getSheetByName = (name: string) => {
      if (hiccups > 0) {
        hiccups--;
        throw new Error('Internal error');
      }
      return real(name);
    };
    const payload = {
      type: 'temps', date: '2026-08-01',
      items: [{ time: '07:02', slot: 'Morning', readings: [{ station: 'Pizza 1', temp: 38 }] }],
    };
    expect(post(script, payload)).toMatchObject({ ok: false, retryable: true });
    expect(post(script, payload)).toMatchObject({ ok: true });
  });

  it('a body that is not JSON is terminal — resending it cannot make it JSON', () => {
    const script = freshDough();
    const out = script.fns.doPost({ postData: { contents: 'not json{' } }) as { getContent(): string };
    const answer = JSON.parse(out.getContent()) as Record<string, unknown>;
    expect(answer.ok).toBe(false);
    expect(answer.retryable).toBeUndefined();
  });
});

describe('dough script — the columns must be where the app thinks', () => {
  it('refuses the save when a heading has been renamed, and says which', () => {
    const script = freshDough();
    script.world.ss.getSheetByName('2PM Dough Count')!.setCell(1, 6, 'Indi Balls');
    const answer = post(script, dayPayload('2026-08-01')) as { ok: boolean; retryable?: boolean; error: string };
    expect(answer.ok).toBe(false);
    // A moved heading is OUR refusal — it must never be dressed as a network
    // problem, or the app would retry it for ever instead of telling.
    expect(answer.retryable).toBeUndefined();
    expect(answer.error).toContain('2PM Dough Count');
    expect(answer.error).toContain('F1');
    expect(answer.error).toContain('Indi Count');
  });

  it('a refusal on ANY tab means NOTHING is written — never a half-saved day', () => {
    // Headings are checked for every tab BEFORE the first write. Without
    // that, a save spanning several tabs used to write the healthy ones and
    // then refuse — leaving a torn day behind until the next success.
    const script = freshDough();
    script.world.ss.getSheetByName('Dough Make (estimate)')!.setCell(1, 2, 'Indy Trays');
    const answer = post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [
        ...dayPayload('2026-08-01').tabs, // healthy first tab…
        { tab: 'Dough Make (estimate)', row: { Date: '2026-08-01', 'Indi Trays': 4 } }, // …broken second
      ],
    });
    expect(answer).toMatchObject({ ok: false });
    expect(script.world.ss.getSheetByName('2PM Dough Count')!.getLastRow()).toBe(1); // untouched
  });

  it('refuses rather than writing into a shifted column', () => {
    const script = freshDough();
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    // Two headings swapped — the classic way values land in the wrong place.
    sheet.setCell(1, 6, 'Small Count');
    sheet.setCell(1, 7, 'Indi Count');
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: false });
    // Nothing was written: no data row exists at all.
    expect(sheet.getCell(2, 1)).toBe('');
  });

  it('a healthy tab saves exactly as before', () => {
    const script = freshDough();
    expect(post(script, dayPayload('2026-08-01'))).toMatchObject({ ok: true });
  });
});

describe('dough script — a stray value cannot push the next night into a gap', () => {
  it('appends after the last DATED row, not the last row of the whole sheet', () => {
    const script = freshDough();
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    post(script, dayPayload('2026-08-01')); // lands on row 2
    sheet.setCell(400, 5, 'a note someone typed'); // far down, unrelated column
    post(script, dayPayload('2026-08-02'));
    // Row 3, immediately under the first night — not row 401.
    expect(sheet.getCell(3, 1)).not.toBe('');
    // …and it is genuinely the second night, read back through the app's own path.
    const answer = get(script, { action: 'date', date: '2026-08-02' }) as {
      tabs: Record<string, { Date: string } | null>;
    };
    expect(answer.tabs['2PM Dough Count']?.Date).toBe('2026-08-02');
  });
});

describe('blank rows clear, they never create (retracting a stale make)', () => {
  it('an all-blank row clears the cells of a date that HAS a row', () => {
    // The app always sends the derived tabs; when a figure stops being
    // knowable (the batch choice went away) the row arrives all-blank and
    // must RETRACT what an earlier save wrote — otherwise the self-building
    // bible keeps reading the stale after-gang dough as that night's truth.
    const script = freshDough();
    post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [
        ...dayPayload('2026-08-01').tabs,
        { tab: 'Estimated Dough After Gang', row: { Date: '2026-08-01', Indi: 64, Small: 378 } },
      ],
    });
    const after = script.world.ss.getSheetByName('Estimated Dough After Gang')!;
    expect(after.getCell(2, 2)).toBe(64);

    post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [
        ...dayPayload('2026-08-01').tabs,
        { tab: 'Estimated Dough After Gang', row: { Date: '2026-08-01', Indi: '', Small: '', Large: '', Sic: '', Boli: '' } },
      ],
    });
    expect(after.getCell(2, 2)).toBe(''); // retracted
    expect(after.getLastRow()).toBe(2); // the dated row itself stays
  });

  it('an all-blank row for a date with NO row is skipped — no date-only clutter', () => {
    const script = freshDough();
    post(script, {
      type: 'day', date: '2026-08-01',
      tabs: [
        ...dayPayload('2026-08-01').tabs,
        { tab: 'Estimated Dough After Gang', row: { Date: '2026-08-01', Indi: '', Small: '', Large: '', Sic: '', Boli: '' } },
      ],
    });
    // Header only: clearing a row that never existed records nothing.
    expect(script.world.ss.getSheetByName('Estimated Dough After Gang')!.getLastRow()).toBe(1);
  });
});

describe('temps script — the same hardening the dough script earned', () => {
  function reading(station: string, temp: number, date = '2026-08-01') {
    return {
      type: 'temps', date,
      items: [{ time: '07:02', slot: 'Morning', readings: [{ station, temp }] }],
    };
  }

  it('refuses (terminally) when a station tab heading has moved, writing NOTHING', () => {
    const script = freshTemps();
    script.world.ss.getSheetByName('Pizza 1')!.setCell(1, 2, 'AM');
    const answer = post(script, reading('Pizza 1', 38)) as { ok: boolean; retryable?: boolean; error: string };
    expect(answer.ok).toBe(false);
    expect(answer.retryable).toBeUndefined(); // a moved heading is OUR refusal
    expect(answer.error).toContain('Pizza 1');
    // The pre-flight runs before the first write, so even the Log is clean.
    expect(script.world.ss.getSheetByName('Log')!.getLastRow()).toBe(1);
  });

  it('refuses when the Overview station names have been reordered', () => {
    const script = freshTemps();
    script.world.ss.getSheetByName('Overview')!.setCell(2, 1, 'Freezer');
    const answer = post(script, reading('Pizza 1', 38)) as { ok: boolean; error: string };
    expect(answer.ok).toBe(false);
    expect(answer.error).toContain('station names have moved');
  });

  it('a stray note far down a station tab cannot push the next day into a gap', () => {
    const script = freshTemps();
    post(script, reading('Pizza 1', 38, '2026-08-01')); // row 2
    script.world.ss.getSheetByName('Pizza 1')!.setCell(400, 3, 'defrosted today');
    post(script, reading('Pizza 1', 39, '2026-08-02'));
    const sheet = script.world.ss.getSheetByName('Pizza 1')!;
    expect(sheet.getCell(3, 1)).not.toBe(''); // row 3, not row 401
    expect(sheet.getCell(3, 2)).toBe(39);
  });

  it("a stray note far down the Log cannot drag the graph's window off the data", () => {
    const script = freshTemps();
    post(script, reading('Pizza 1', 38));
    script.world.ss.getSheetByName('Log')!.setCell(900, 5, 'checked by hand');
    const answer = get(script, { action: 'recent' });
    const stations = answer.stations as Record<string, { temp: number }[]>;
    expect(stations['Pizza 1']).toHaveLength(1);
    expect(stations['Pizza 1']![0]!.temp).toBe(38);
    // …and the next save still appends right under the data, not at row 901.
    post(script, reading('Pizza 1', 39, '2026-08-02'));
    expect(script.world.ss.getSheetByName('Log')!.getCell(3, 5)).toBe(39);
  });
});

describe('dough script — Check the log', () => {
  const runCheck = (script: LoadedScript) => {
    (script.fns as unknown as { checkLog(): void }).checkLog();
    return script.world.alerts[script.world.alerts.length - 1];
  };

  it('is on the Dough Tools menu', () => {
    const script = freshDough();
    script.fns.onOpen();
    expect(script.world.menu.map((m) => m.fn)).toContain('checkLog');
  });

  it('says so plainly when the notebook is healthy', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    expect(runCheck(script)).toContain('no day appears twice');
  });

  it('names a day that appears more than once — the app only reads the first', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    // A duplicate as a hand-paste would make it: same date, one row lower.
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    sheet.setCell(3, 1, '2026-08-01');
    const report = runCheck(script);
    expect(report).toContain('2026-08-01');
    expect(report).toContain('more than one row');
  });

  it('names a heading that has been moved', () => {
    const script = freshDough();
    script.world.ss.getSheetByName('2PM Dough Count')!.setCell(1, 3, 'Sales So Far');
    expect(runCheck(script)).toContain('Current Sales');
  });

  it('counts rows whose date cannot be read', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    script.world.ss.getSheetByName('2PM Dough Count')!.setCell(3, 1, 'last tuesday');
    expect(runCheck(script)).toContain('cannot be read');
  });

  it('changes nothing it looks at', () => {
    const script = freshDough();
    post(script, dayPayload('2026-08-01'));
    const before = get(script, { action: 'date', date: '2026-08-01' });
    runCheck(script);
    expect(get(script, { action: 'date', date: '2026-08-01' })).toEqual(before);
  });
});

describe('a lunch rush: current sales already past the forecast at 2 PM', () => {
  // The engine keeps a negative sales-left (it is the "check your numbers"
  // flag) and the app writes it to BOTH tabs that carry the column. The
  // script once allowed the negative on only one of them, so the whole 2 PM
  // save was refused - counts, make and after-gang with it.
  it("the app's real 2 PM payload is accepted on every tab, negative included", () => {
    const script = freshDough();
    const record = runDoughCalculation(
      {
        date: '2026-10-13',
        counts: counts({ smallTrays: 10, largeTrays: 10, sicSingles: 4, boliTrays: 5 }),
        todayForecastRaw: 9,
        currentSalesRaw: 9.5,
        tomorrowForecastRaw: 12,
      },
      bibles,
      defaultConfig,
    );
    expect(record.salesLeft).toBe(-500);
    const answer = post(script, { type: 'day', date: '2026-10-13', tabs: dayRecordToTabWrites(record) });
    expect(answer.ok).toBe(true);
    const pm = allTabs(script, '2026-10-13');
    expect(pm['Look up Dough Use for PM']!['Sales Left']).toBe('-500');
    expect(pm['2PM Dough Count']!['Sales Left']).toBe('-500');
  });
});

describe('the temp Log records each reading once', () => {
  // Every save carries the WHOLE day (all three slots), so appending every
  // reading it carries filed the morning again at 2 PM, and again at night,
  // each copy stamped with a clock time nobody read it at.
  function typeDay(script: LoadedScript, slots: ('morning' | 'midday')[]) {
    const entry: TempsEntry = {
      readings: { morning: {}, midday: {}, night: {} },
      times: {},
      updatedAt: 1,
      syncedAt: 0,
      ackHash: null,
      rejectedReason: null,
    };
    for (const slot of slots) {
      defaultConfig.stations.forEach((station, i) => {
        entry.readings[slot][station] = String((slot === 'morning' ? 34 : 36) + (i % 4));
        entry.times![slot] = `${slot === 'morning' ? '09' : '14'}:0${i}`;
        const payload = tempsEntryToPayload('2026-10-13', entry, defaultConfig);
        expect(post(script, payload!).ok).toBe(true); // one save per station typed
      });
    }
    return entry;
  }

  it('typing a morning and an afternoon, saving after every station, logs 16 rows - not 136', () => {
    const script = freshTemps();
    typeDay(script, ['morning', 'midday']);
    const log = script.world.ss.getSheetByName('Log')!;
    expect(log.getLastRow() - 1).toBe(16);
    // Each reading is logged once, at the time it was typed.
    expect(log.rowByIndex(2, 5)).toEqual(['2026-10-13', '09:00', 'Morning', 'Pizza 1', '34']);
    expect(log.rowByIndex(10, 5)).toEqual(['2026-10-13', '14:00', '2:00 PM', 'Pizza 1', '36']);
  });

  it('the same day sent again logs nothing new and still answers ok', () => {
    const script = freshTemps();
    const entry = typeDay(script, ['morning']);
    const again = post(script, tempsEntryToPayload('2026-10-13', entry, defaultConfig)!);
    expect(again).toMatchObject({ ok: true, saved: 8, logged: 0 });
    expect(script.world.ss.getSheetByName('Log')!.getLastRow() - 1).toBe(8);
  });

  it("the graph's last three per station are three different moments", () => {
    const script = freshTemps();
    typeDay(script, ['morning', 'midday']);
    const slice = (get(script, { action: 'recent' }).stations as Record<string, { slot: string }[]>).Slice!;
    expect(slice.map((r) => r.slot)).toEqual(['Morning', '2:00 PM']);
  });
});

describe('the sheet edge, columns as well as rows', () => {
  // A tab made by setup() stops at column Z. The stats block from 1.30.0 runs
  // X..AD, and a range past the edge THROWS in Google - which an EON save
  // answers as "retry", for ever.
  it('a fresh notebook takes a close and writes the stats block past Z', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getMaxColumns()).toBe(26);
    const answer = post(script, {
      type: 'eon',
      date: '2026-09-01',
      tabs: [{ tab: 'EON Dough Count', row: { Date: '2026-09-01', 'EON Sales': 9000, 'EON Indi Count': 10 } }],
    });
    expect(answer.ok).toBe(true);
    expect(build.getMaxColumns()).toBeGreaterThanOrEqual(30);
    expect(build.rowByIndex(1, 30).slice(23)).toEqual(['Size', 'Points', 'Nights', 'AM', 'PM', 'All Day', 'Ignored']);
  });

  it('the fake sheet refuses a range past its edge, exactly as Google does', () => {
    const script = freshDough();
    const sheet = script.world.ss.getSheetByName('2PM Dough Count')!;
    expect(() => sheet.getRange(1, 27, 1, 1)).toThrow(/outside the dimensions/);
    expect(() => sheet.getRange(1001, 1, 1, 1)).toThrow(/outside the dimensions/);
    expect(() => sheet.getRange(2, 1, 0, 1)).toThrow();
  });
});

describe('RESET takes one date out of the Dough Log (v1.32.0)', () => {
  function realDay(date: string) {
    const record = runDoughCalculation(
      {
        date,
        counts: counts({ indiTrays: 2, smallTrays: 22, largeTrays: 22, sicSingles: 2, boliTrays: 2 }),
        todayForecastRaw: 17,
        currentSalesRaw: 5,
        tomorrowForecastRaw: 6,
      },
      bibles,
      defaultConfig,
    );
    return { type: 'day', date, tabs: dayRecordToTabWrites(record) };
  }

  it('clears that date from every tab and leaves the other days alone', () => {
    const script = freshDough();
    expect(post(script, realDay('2026-11-14')).ok).toBe(true);
    expect(post(script, realDay('2026-11-15')).ok).toBe(true);
    const answer = post(script, { type: 'clear', date: '2026-11-15' });
    expect(answer).toMatchObject({ ok: true, cleared: '2026-11-15', rows: 6 });
    const gone = get(script, { action: 'date', date: '2026-11-15' }).tabs as Record<string, unknown>;
    expect(Object.keys(allTabs(script, '2026-11-15'))).toHaveLength(0); // no tab holds it
    expect(Object.values(gone).every((row) => row === null)).toBe(true);
    const kept = allTabs(script, '2026-11-14');
    expect(kept['2PM Dough Count']).not.toBeNull();
    expect(kept['Estimated Dough After Gang']).not.toBeNull();
  });

  it('the cleared date can be typed again and lands as ONE row', () => {
    const script = freshDough();
    post(script, realDay('2026-11-15'));
    post(script, { type: 'clear', date: '2026-11-15' });
    expect(post(script, realDay('2026-11-15')).ok).toBe(true);
    expect(script.fns.logProblems()).toEqual([]);
    const again = get(script, { action: 'date', date: '2026-11-15' }).tabs as Record<string, unknown>;
    expect(again['2PM Dough Count']).not.toBeNull();
  });

  it('a date the log never held answers ok with nothing cleared; a bad date is refused', () => {
    const script = freshDough();
    expect(post(script, { type: 'clear', date: '2026-11-15' })).toMatchObject({ ok: true, rows: 0 });
    expect(String(post(script, { type: 'clear', date: 'everything' }).error)).toContain('invalid date');
  });
});

describe('a number column takes a number and nothing else (v1.32.0)', () => {
  const row = (extra: Record<string, unknown>) => ({
    type: 'day',
    date: '2026-11-15',
    tabs: [{ tab: '2PM Dough Count', row: { Date: '2026-11-15', 'Indi Count': 22, ...extra } }],
  });

  it('refuses words, formulas and lists in a count, and writes nothing', () => {
    const script = freshDough();
    for (const bad of ['lots', '=1+1', [1], true, { a: 1 }]) {
      const answer = post(script, row({ 'Small Count': bad }));
      expect(answer.ok).toBe(false);
      expect(String(answer.error)).toContain('not a number');
    }
    expect(script.world.ss.getSheetByName('2PM Dough Count')!.getLastRow()).toBe(1);
  });

  it('refuses a formula in a words column, and still takes the words the app sends', () => {
    const script = freshDough();
    expect(String(post(script, row({ Bible: '=IMPORTRANGE("x","y")' })).error)).toContain('not plain words');
    expect(post(script, row({ Bible: 'peach', 'Batch Rounding': 'down', 'Small Count': '176' })).ok).toBe(true);
  });
});

describe('a temperature typed in the wrong box can be taken back (v1.32.0)', () => {
  const blank = (): TempsEntry => ({
    readings: { morning: {}, midday: {}, night: {} },
    times: { morning: '09:00' },
    updatedAt: 1,
    syncedAt: 0,
    ackHash: null,
    rejectedReason: null,
  });
  const send = (script: LoadedScript, entry: TempsEntry) =>
    post(script, tempsEntryToPayload('2026-11-15', entry, defaultConfig)!);

  it('clears the station cell, logs the removal, and the graph forgets the reading', () => {
    const script = freshTemps();
    const entry = blank();
    entry.readings.morning = { 'Pizza 1': '66', Slice: '36' };
    expect(send(script, entry).ok).toBe(true);

    entry.readings.morning['Pizza 1'] = ''; // typed in the wrong box, cleared
    entry.times!.morning = '09:05';
    expect(send(script, entry)).toMatchObject({ ok: true, removed: 1, logged: 1 });

    const day = get(script, { action: 'day', date: '2026-11-15' }).stations as Record<string, unknown>;
    expect(JSON.stringify(day['Pizza 1'] ?? {})).not.toContain('66');
    const log = script.world.ss.getSheetByName('Log')!;
    expect(log.rowByIndex(2, 5)).toEqual(['2026-11-15', '09:00', 'Morning', 'Pizza 1', '66']); // never erased
    expect(log.rowByIndex(4, 5)).toEqual(['2026-11-15', '09:05', 'Morning', 'Pizza 1', 'removed']);
    const recent = get(script, { action: 'recent' }).stations as Record<string, unknown[]>;
    expect(recent['Pizza 1'] ?? []).toEqual([]);
    expect(recent.Slice).toHaveLength(1);
    const latest = get(script, { action: 'latest' }).stations as Record<string, unknown>;
    expect(JSON.stringify(latest['Pizza 1'] ?? {})).not.toContain('66');
  });

  it('sending the removal again logs nothing, and a reading typed afterwards counts', () => {
    const script = freshTemps();
    const entry = blank();
    entry.readings.morning = { 'Pizza 1': '66', Slice: '36' };
    send(script, entry);
    entry.readings.morning['Pizza 1'] = '';
    send(script, entry);
    expect(send(script, entry)).toMatchObject({ ok: true, removed: 0, logged: 0 });

    entry.readings.morning['Pizza 1'] = '37';
    expect(send(script, entry)).toMatchObject({ ok: true, removed: 0, logged: 1 });
    const recent = get(script, { action: 'recent' }).stations as Record<string, { temp: number }[]>;
    expect(recent['Pizza 1']!.map((r) => r.temp)).toEqual([37]);
  });

  it('a box cleared before anything was ever saved starts no row and logs nothing', () => {
    const script = freshTemps();
    const entry = blank();
    entry.readings.morning = { 'Pizza 1': '' };
    expect(send(script, entry)).toMatchObject({ ok: true, removed: 0, logged: 0 });
    expect(script.world.ss.getSheetByName('Pizza 1')!.getLastRow()).toBe(1);
    expect(script.world.ss.getSheetByName('Log')!.getLastRow()).toBe(1);
  });

  it('a station name or a time that is not plain text is refused', () => {
    const script = freshTemps();
    const item = (station: string, time: string) => ({
      type: 'temps', date: '2026-11-15', items: [{ time, slot: 'Morning', readings: [{ station, temp: 38 }] }],
    });
    expect(String(post(script, item('=HYPERLINK("x")', '09:00')).error)).toContain('not a station name');
    expect(String(post(script, item('Pizza 1', '=NOW()')).error)).toContain('not a clock time');
  });
});

/** The stats block including the totals columns (X..AG). */
function runStats(script: LoadedScript, tab: string, size: 'Indi' | 'Small' | 'Large' | 'Sic'): string[] {
  const sheet = script.world.ss.getSheetByName(tab)!;
  return sheet.rowByIndex(2 + ['Indi', 'Small', 'Large', 'Sic'].indexOf(size), 33).slice(30);
}

describe("the line's height comes from the totals (v1.33.0)", () => {
  // Tue-Sat weeks from Tue Sept 1 2026. `rate` is dough per dollar that day.
  const WEEKS = [
    ['2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'],
    ['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'],
    ['2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19'],
  ];
  const salesFor = (i: number) => 4000 + 1000 * (i % 5);
  function weeks(script: LoadedScript, tuesdayRate = 0.01) {
    seedEon(script, '2026-09-01');
    let i = 0;
    let used = 0;
    let sold = 0;
    for (const week of WEEKS) {
      for (const date of week) {
        const sales = salesFor(i++);
        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
        const use = Math.round(sales * (weekday === 2 ? tuesdayRate : 0.01));
        fullDay(script, date, sales, use, 'regular');
        // A heavier Tuesday is kept off the morning and whole-day points the
        // way the real log can: its Saturday said "closed tomorrow" (v1.37.0).
        if (weekday === 6 && tuesdayRate !== 0.01) closedTomorrow(script, date);
        used += use;
        sold += sales;
      }
    }
    return { used, sold };
  }

  it('a run crosses the closed Sunday and Monday: every recorded day is in the total', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    weeks(script);
    // 14 days, 1 ball per $100: 10 per $1,000, and a line that already agrees.
    expect(runStats(script, 'New Bieblerb', 'Small')).toEqual(['14', '10', '1']);
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.rowByIndex(1, 33).slice(23)).toEqual([
      'Size', 'Points', 'Nights', 'AM', 'PM', 'All Day', 'Ignored', 'Run days', 'Per $1,000', 'Levelled by',
    ]);
  });

  it('a closing count miscounted in the middle of a run cannot move the total', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    weeks(script);
    // Thursday's close is counted 30 balls too high. That evening reads 30
    // low and the next morning 30 high - but over the run the count cancels.
    post(script, {
      type: 'eon', date: '2026-09-10',
      tabs: [{ tab: 'EON Dough Count', row: { Date: '2026-09-10', 'EON Small Count': 130 } }],
    });
    expect(useRow(script, 'PM Dough Use', '2026-09-10')[3]).not.toBe(useRow(script, 'PM Dough Use', '2026-09-09')[3]);
    expect(runStats(script, 'New Bieblerb', 'Small').slice(0, 2)).toEqual(['14', '10']);
  });

  it('levels the line so it adds up to the dough really used - once there are ten run days', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    // Tuesdays use twice the dough per dollar. They have no morning and no
    // whole-day point (their Saturdays said "closed tomorrow"), so the line
    // through the single days barely hears them - but the totals hear every ball.
    const { used, sold } = weeks(script, 0.02);
    expect(stats(script, 'New Bieblerb', 'Indi').slice(3, 6)).toEqual(['12', '14', '12']); // AM, PM, All Day
    const first = bibles.regular.rows[0]!;
    const level = used / (0.01 * sold);
    expect(level).toBeGreaterThan(1.1);
    const [days, rate, levelled] = runStats(script, 'New Bieblerb', 'Indi');
    expect(days).toBe('14');
    expect(Number(rate)).toBeCloseTo((used / sold) * 1000, 2);
    expect(Number(levelled)).toBeCloseTo(level, 3);
    const build = script.world.ss.getSheetByName('New Bieblerb')!;
    expect(build.getCell(2, 10)).toBe(Math.round(level * first.sales * 0.01)); // New Indi, levelled
  });

  it('under ten run days the line is published as drawn', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    WEEKS[0]!.forEach((date, i) => fullDay(script, date, salesFor(i), salesFor(i) * 0.01, 'regular'));
    closedTomorrow(script, '2026-09-05'); // so Tuesday has an evening point only
    fullDay(script, '2026-09-08', 6000, 180, 'regular'); // a Tuesday at three times the rate (count stays above zero)
    expect(stats(script, 'New Bieblerb', 'Indi').slice(3, 6)).toEqual(['4', '5', '4']); // AM, PM, All Day
    const first = bibles.regular.rows[0]!;
    const [days, rate, levelled] = runStats(script, 'New Bieblerb', 'Indi');
    expect(days).toBe('5');
    expect(Number(rate)).toBeGreaterThan(10); // the total already knows...
    expect(levelled).toBe('1'); // ...but five days is too few to trust it over the line
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 10)).toBe(Math.round(first.sales * 0.01));
  });

  it('a weekday nobody recorded stops the run; a holiday typed as "closed tomorrow" does not', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 40, 'regular');
    fullDay(script, '2026-09-03', 5000, 50, 'regular');
    // Friday the 4th was worked but never entered: what was made is unknown.
    fullDay(script, '2026-09-05', 6000, 60, 'regular');
    expect(runStats(script, 'New Bieblerb', 'Large')[0]).toBe('2');

    const holiday = freshDough();
    post(holiday, { ...biblesToPayload(bibles) });
    seedEon(holiday, '2026-09-01');
    fullDay(holiday, '2026-09-02', 4000, 40, 'regular');
    fullDay(holiday, '2026-09-03', 5000, 50, 'regular');
    closedTomorrow(holiday, '2026-09-03'); // Thursday says: closed tomorrow
    fullDay(holiday, '2026-09-05', 6000, 60, 'regular');
    expect(runStats(holiday, 'New Bieblerb', 'Large')[0]).toBe('3');
  });

  it('a line that falls as sales rise is noise, and publishes nothing', () => {
    const script = freshDough();
    post(script, { ...biblesToPayload(bibles) });
    seedEon(script, '2026-09-01');
    fullDay(script, '2026-09-02', 4000, 80, 'regular');
    fullDay(script, '2026-09-03', 6000, 60, 'regular');
    fullDay(script, '2026-09-04', 8000, 40, 'regular');
    expect(script.world.ss.getSheetByName('New Bieblerb')!.getCell(2, 10)).toBe(''); // New Indi
    const rows = (get(script, { action: 'bibles' }).bibles as { dough: { new: { indi: number | null } }[] }).dough;
    expect(rows[0]!.new.indi).toBeNull();
  });
});

describe('Google shows the heading "2 PM" as "2:00 PM" (v1.33.3)', () => {
  // setup() writes the slot name "2 PM" as a heading; Google reads that as a
  // time of day and shows "2:00 PM". The heading check compared what the cell
  // SHOWS with what was written, so on the real sheet it refused every
  // temperature save - straight after the setup that had written the heading.
  it('a tab straight out of setup accepts a 2 PM reading, and Re-run setup changes nothing', () => {
    const script = freshTemps();
    const pizza = script.world.ss.getSheetByName('Pizza 1')!;
    expect(pizza.headerRow(4)).toEqual(['Date', 'Morning', '2:00 PM', 'Night']); // as Google shows it
    const save = {
      type: 'temps', date: '2026-11-17',
      items: [{ time: '14:05', slot: '2 PM', readings: [{ station: 'Pizza 1', temp: 38 }] }],
    };
    expect(post(script, save)).toMatchObject({ ok: true, saved: 1, logged: 1 });
    script.fns.setup();
    expect(post(script, save)).toMatchObject({ ok: true, saved: 1, logged: 0 });
    const day = get(script, { action: 'day', date: '2026-11-17' }).stations as Record<string, Record<string, string>>;
    expect(day['Pizza 1']!['2 PM']).toBe('38');
  });

  it('a heading that really HAS moved is still refused', () => {
    const script = freshTemps();
    script.world.ss.getSheetByName('Pizza 1')!.setCell(1, 3, 'Lunch');
    const answer = post(script, {
      type: 'temps', date: '2026-11-17',
      items: [{ time: '14:05', slot: '2 PM', readings: [{ station: 'Pizza 1', temp: 38 }] }],
    });
    expect(answer.ok).toBe(false);
    expect(String(answer.error)).toContain('should say "2 PM"');
  });

  it('taking back a 2 PM reading blanks the Overview row that was showing it', () => {
    const script = freshTemps();
    post(script, {
      type: 'temps', date: '2026-11-17',
      items: [{ time: '14:05', slot: '2 PM', readings: [{ station: 'Slice', temp: 61 }] }],
    });
    const before = get(script, { action: 'latest' }).stations as Record<string, { temp: string }>;
    expect(before.Slice!.temp).toBe('61');
    expect(post(script, {
      type: 'temps', date: '2026-11-17', items: [],
      removed: [{ slot: '2 PM', station: 'Slice', time: '14:09' }],
    })).toMatchObject({ ok: true, removed: 1 });
    const after = get(script, { action: 'latest' }).stations as Record<string, { temp: string }>;
    expect(JSON.stringify(after.Slice ?? {})).not.toContain('61');
  });
});

describe('a past date shows its temperatures on any phone (v1.34.0)', () => {
  // Typed temps lived only on the phone that typed them, so a new phone, a
  // wiped one, or the move to a new web address showed every past date blank.
  // The app now reads a date back with `day` — through the REAL script and
  // the app's own mapping, both ways, so the "2:00 PM" heading quirk and a
  // below-zero freezer are in the loop.
  it('what one phone typed comes back as the same boxes, and loading it sends nothing back', () => {
    const script = freshTemps();
    const typed: TempsEntry = {
      readings: {
        morning: { 'Pizza 1': '37', Freezer: '-4' },
        midday: { 'Pizza 1': '34.5', Slice: '40' },
        night: { 'Walk-In': '39' },
      },
      times: { morning: '09:02', midday: '14:05', night: '21:00' },
      updatedAt: 1,
      syncedAt: 0,
      ackHash: null,
      rejectedReason: null,
    };
    expect(post(script, tempsEntryToPayload('2026-11-28', typed, defaultConfig)!).ok).toBe(true);

    const answer = get(script, { action: 'day', date: '2026-11-28' });
    const readings = dayGridToReadings(answer.stations as Record<string, Record<string, string>>, defaultConfig);
    expect(readings).toEqual(typed.readings);

    // The other phone, holding only what it loaded: nothing to send.
    const loaded: TempsEntry = { ...typed, readings, times: {} };
    expect(tempsEntryToPayload('2026-11-28', loaded, defaultConfig)).toBeNull();

    // It corrects one 2 PM reading: the slot goes whole, the Log gets ONE line.
    const logBefore = script.world.ss.getSheetByName('Log')!.getLastRow();
    const corrected: TempsEntry = {
      ...loaded,
      readings: { ...readings, midday: { ...readings.midday, Slice: '38' } },
      times: { midday: '14:40' },
    };
    expect(post(script, tempsEntryToPayload('2026-11-28', corrected, defaultConfig)!)).toMatchObject({
      ok: true,
      logged: 1,
    });
    expect(script.world.ss.getSheetByName('Log')!.getLastRow()).toBe(logBefore + 1);
  });
});

describe('the public address is checked, not trusted (review, v1.35.0)', () => {
  it('a bibles save carrying a formula is refused, and the mirrors are left untouched', () => {
    const script = freshDough();
    expect(post(script, biblesToPayload(bibles)).ok).toBe(true);
    const mirror = script.world.ss.getSheetByName('Dough Bible')!;
    const before = mirror.rowByIndex(2, 5);
    const bad = biblesToPayload(bibles);
    const rows = bad.bibles.dough.rows as unknown[][];
    rows[0] = ['=IMPORTXML("https://example.com","//a")', 1, 2, 3, 4];
    const answer = post(script, { ...bad, hash: 'abc123' });
    expect(answer.ok).toBe(false);
    expect(answer.retryable).toBeUndefined(); // told, never retried
    expect(String(answer.error)).toContain('dough row 1 is not five plain numbers');
    expect(mirror.rowByIndex(2, 5)).toEqual(before);
    expect(mirror.formulas.size).toBe(0);
  });

  it('a bibles save with no tables is refused in words instead of throwing into a retry loop', () => {
    const script = freshDough();
    const answer = post(script, { type: 'bibles', hash: 'abc123' });
    expect(answer).toMatchObject({ ok: false, error: 'bibles: dough needs between 1 and 200 rows' });
  });

  it('a save for year 9999 is refused - one such row would make every close walk millions of days', () => {
    const script = freshDough();
    expect(String(post(script, dayPayload('9999-01-01')).error)).toContain('missing or invalid date');
    expect(String(post(script, { type: 'clear', date: '9999-01-01' }).error)).toContain('missing or invalid date');
    expect(post(script, dayPayload('2026-11-21')).ok).toBe(true);
  });

  it('a row dated differently from its save is refused', () => {
    const script = freshDough();
    const save = dayPayload('2026-11-21');
    save.tabs[0]!.row.Date = '2026-11-22';
    expect(String(post(script, save).error)).toContain('row missing a valid Date');
  });
});

describe('a close is kept even when the bible rebuild after it fails (review, v1.35.0)', () => {
  it('answers ok, says so in Check the log, and a later good refresh clears the note', () => {
    const script = freshDough();
    post(script, biblesToPayload(bibles));
    expect(post(script, dayPayload('2026-11-20')).ok).toBe(true);
    const ss = script.world.ss;
    const real = ss.getSheetByName.bind(ss);
    ss.getSheetByName = (name: string) => {
      if (name === 'New Bieblerb') throw new Error('Service Spreadsheets failed');
      return real(name);
    };
    const eon = {
      type: 'eon',
      date: '2026-11-20',
      tabs: [{ tab: 'EON Dough Count', row: { Date: '2026-11-20', 'EON Sales': 9400, 'EON Indi Count': 15 } }],
    };
    expect(post(script, eon)).toMatchObject({ ok: true, saved: 'eon' });
    expect(real('EON Dough Count')!.rowByIndex(2, 3)).toEqual(['2026-11-20', '9400', '15']);
    const problems = script.fns.logProblems() as string[];
    expect(problems.join('\n')).toContain('could not be refreshed after a save');

    ss.getSheetByName = real;
    script.fns.refreshBibleBuilds();
    expect((script.fns.logProblems() as string[]).join('\n')).not.toContain('could not be refreshed');
  });
});

describe("the app's date read loads only what the app looks at (review, v1.35.0)", () => {
  it('answers the 2 PM and EON rows, every other tab null - and range still has them all', () => {
    const script = freshDough();
    const record = runDoughCalculation(
      {
        date: '2026-11-20',
        counts: counts({ indiSingles: 55, smallSingles: 144, largeSingles: 108, sicSingles: 8, boliSingles: 18 }),
        todayForecastRaw: 11,
        currentSalesRaw: 2.3,
        tomorrowForecastRaw: 12,
      },
      bibles,
      defaultConfig,
    );
    expect(post(script, { type: 'day', date: '2026-11-20', tabs: dayRecordToTabWrites(record) }).ok).toBe(true);
    const tabs = get(script, { action: 'date', date: '2026-11-20' }).tabs as Record<string, unknown>;
    expect(Object.keys(tabs)).toHaveLength(10); // every key kept, so the answer's shape is unchanged
    expect(tabs['2PM Dough Count']).not.toBeNull();
    expect(tabs['Estimated Dough After Gang']).toBeNull(); // not read for the app
    expect(allTabs(script, '2026-11-20')['Estimated Dough After Gang']).not.toBeNull();
  });
});
