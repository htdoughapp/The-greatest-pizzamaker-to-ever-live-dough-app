import { describe, expect, it } from 'vitest';
import { freshMeta, type EonEntry } from '../services/local';
import { applyEonEdit, eonPayload } from './engine';

const D = '2026-03-04';

/** An EON record as the sync engine starts one on a date this phone had no copy of. */
const bornHere = (): EonEntry => ({ form: {}, typedKeys: [], ...freshMeta(0) });

describe('a missed final sales, typed before the night has loaded (v1.37.0)', () => {
  it('sends the sales and leaves the closing count alone', () => {
    // The four count boxes are still blank on screen: sent whole, they would
    // CLEAR the night's closing count on the sheet.
    const rec = bornHere();
    applyEonEdit(rec, { finalSales: '6150' });
    expect(rec.typedKeys).toEqual(['finalSales']);
    expect(eonPayload(D, rec)).toEqual({
      type: 'eon',
      date: D,
      tabs: [{ tab: 'EON Dough Count', row: { Date: D, 'EON Sales': 6150 } }],
    });
  });

  it('a record taken from the sheet still sends its whole row, and never starts a list', () => {
    const fromSheet: EonEntry = { form: { finalSales: '6150' }, ...freshMeta(0) };
    applyEonEdit(fromSheet, { indiSingles: '3' });
    expect(fromSheet.typedKeys).toBeUndefined();
    expect(eonPayload(D, fromSheet)?.tabs).toEqual([
      {
        tab: 'EON Dough Count',
        row: {
          Date: D,
          'EON Sales': 6150,
          'EON Indi Count': 3,
          'EON Small Count': '',
          'EON Large Count': '',
          'EON Sic Count': '',
        },
      },
    ]);
  });

  it('lists each box once, emptied ones included, and sends nothing while none of them holds a figure', () => {
    const rec = bornHere();
    applyEonEdit(rec, { largeTrays: '4' });
    applyEonEdit(rec, { largeTrays: '' });
    applyEonEdit(rec, { boliTrays: '6' });
    expect(rec.typedKeys).toEqual(['largeTrays', 'boliTrays']);
    expect(eonPayload(D, rec)).toBeNull();
  });
});
