import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config';
import type { TempsEntry } from './local';
import { dayGridToReadings, hasAnyReading, tempsEntryToPayload } from './tempsService';

const cfg = defaultConfig;

function entry(partial: Partial<TempsEntry>): TempsEntry {
  return {
    readings: { morning: {}, midday: {}, night: {} },
    times: {},
    updatedAt: 1,
    syncedAt: 0,
    ackHash: null,
    rejectedReason: null,
    ...partial,
  };
}

describe("a date's readings off the Temp Log (v1.34.0)", () => {
  it('maps the three slot names onto the boxes, keeping figures as the sheet shows them', () => {
    const readings = dayGridToReadings(
      {
        'Pizza 1': { Morning: '37', '2 PM': '34.5', Night: '37' },
        Freezer: { Morning: '-4', '2 PM': '', Night: '0' },
      },
      cfg,
    );
    expect(readings).toEqual({
      morning: { 'Pizza 1': '37', Freezer: '-4' },
      midday: { 'Pizza 1': '34.5' },
      night: { 'Pizza 1': '37', Freezer: '0' },
    });
  });

  it('an empty cell gives NO key — a key holding "" would be sent as a reading taken back', () => {
    const readings = dayGridToReadings({ Slice: { Morning: '', '2 PM': '  ', Night: '' } }, cfg);
    expect(readings).toEqual({ morning: {}, midday: {}, night: {} });
    expect(hasAnyReading(readings)).toBe(false);
  });

  it('drops anything that is not a number, and stations the app does not know', () => {
    const readings = dayGridToReadings(
      { Salad: { Morning: 'warm' }, 'Back Door': { Morning: '40' } },
      cfg,
    );
    expect(hasAnyReading(readings)).toBe(false);
  });
});

describe('only slots typed on this phone are sent (v1.34.0)', () => {
  it('a date loaded from the Temp Log and never touched sends nothing', () => {
    const loaded = entry({ readings: { morning: { 'Pizza 1': '37' }, midday: { Slice: '35' }, night: {} } });
    expect(tempsEntryToPayload('2026-11-28', loaded, cfg)).toBeNull();
  });

  it('editing one loaded slot sends that slot whole — and leaves the other loaded slots alone', () => {
    const edited = entry({
      readings: { morning: { 'Pizza 1': '37' }, midday: { Slice: '35', Salad: '38' }, night: {} },
      times: { midday: '14:05' },
    });
    expect(tempsEntryToPayload('2026-11-28', edited, cfg)).toEqual({
      type: 'temps',
      date: '2026-11-28',
      items: [
        {
          time: '14:05',
          slot: '2 PM',
          readings: [
            { station: 'Slice', temp: 35 },
            { station: 'Salad', temp: 38 },
          ],
        },
      ],
    });
  });

  it('taking back a loaded reading still reaches the Temp Log — the clear stamps its slot', () => {
    const cleared = entry({
      readings: { morning: { 'Pizza 1': '37' }, midday: { Slice: '' }, night: {} },
      times: { midday: '14:09' },
    });
    expect(tempsEntryToPayload('2026-11-28', cleared, cfg)).toEqual({
      type: 'temps',
      date: '2026-11-28',
      items: [],
      removed: [{ slot: '2 PM', station: 'Slice', time: '14:09' }],
    });
  });
});
