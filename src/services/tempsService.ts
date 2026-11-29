/**
 * Sheet reads for the temp log (saves go through the sync engine) plus the
 * temps payload builder the engine uses.
 */
import type { AppConfig } from '../config';
import type { TempSlot } from '../core';
import { type TempsEntry } from './local';
import { tempsToPayload } from './mapping';
import { getJson } from './client';
import { TEMPS_URL } from './sheets';

const SLOTS: TempSlot[] = ['morning', 'midday', 'night'];

/**
 * One payload for a whole day of temps: one item per slot that has readings.
 * Times are the per-slot last-edit clock stamps (kept in the entry so the
 * payload — and its dedupe hash — is stable across flushes).
 *
 * Only slots typed on THIS phone go (v1.34.0). Every edit stamps its slot's
 * time; a slot with no stamp holds readings loaded from the Temp Log, which
 * already has them. Sending those back would file the sheet's own readings as
 * measurements taken now — and, if the other phone corrected one since, put
 * the older figure back over it. A loaded slot that is then edited here gets
 * its stamp and goes whole, as always; the script logs only what changed.
 */
export function tempsEntryToPayload(
  date: string,
  entry: TempsEntry,
  config: AppConfig,
): object | null {
  const typedHere = SLOTS.filter((slot) => entry.times?.[slot] !== undefined);
  const items = typedHere.flatMap((slot) => {
    const single = tempsToPayload(date, entry.times?.[slot] ?? '00:00', slot, entry.readings[slot], config);
    return single.readings.length > 0
      ? [{ time: single.time, slot: single.slot, readings: single.readings }]
      : [];
  });
  // A box typed in and then CLEARED keeps its key with an empty value — that
  // is a reading taken back, and the Temp Log must hear it or the wrong
  // number stays on the station tab for good. A box never touched has no key
  // and sends nothing. The script ignores a removal of something it never
  // held, so carrying these on every save of the day is harmless.
  const removed = typedHere.flatMap((slot) =>
    config.stations
      .filter((station) => {
        const value = entry.readings[slot][station];
        return value !== undefined && value.trim() === '';
      })
      .map((station) => ({
        slot: config.tempSlots.names[slot],
        station,
        time: entry.times?.[slot] ?? '00:00',
      })),
  );
  if (items.length === 0 && removed.length === 0) return null;
  return removed.length > 0 ? { type: 'temps', date, items, removed } : { type: 'temps', date, items };
}

/**
 * There is deliberately no "load the last readings" here (owner's choice,
 * Aug 2026). Copying yesterday's temperatures into today's slot files them as
 * measurements taken now, which is falsifying a food-safety record. Every
 * reading is typed. The sheet's script still answers `action: 'latest'` for the
 * Overview tab; nothing in the app asks it any more.
 *
 * What IS read (v1.34.0) is a date's OWN readings, shown under that same date
 * and slot — what the Temp Log already holds for it, the way the dough side
 * shows the Dough Log's row. Before this, typed temps lived only on the phone
 * that typed them, so a new phone, a wiped one, or the move to the new web
 * address (a new address starts with empty phone storage) showed every past
 * date blank.
 */

// ————— a date's readings —————

export type TempReadings = Record<TempSlot, Record<string, string>>;

/** What the script's `day` read answers: station → slot name → shown value. */
type DayGrid = Record<string, Record<string, string> | undefined>;

/**
 * The Temp Log's answer for a date, in the shape the boxes hold. Only real
 * numbers become a box value: an empty cell gives NO key at all, because a
 * key holding '' is a reading taken back and would be sent as a removal.
 */
export function dayGridToReadings(grid: DayGrid, config: AppConfig): TempReadings {
  const out: TempReadings = { morning: {}, midday: {}, night: {} };
  for (const slot of SLOTS) {
    const name = config.tempSlots.names[slot];
    for (const station of config.stations) {
      const shown = (grid[station]?.[name] ?? '').trim();
      if (shown !== '' && Number.isFinite(Number(shown))) out[slot][station] = shown;
    }
  }
  return out;
}

export function hasAnyReading(readings: TempReadings): boolean {
  return SLOTS.some((slot) => Object.values(readings[slot]).some((v) => v.trim() !== ''));
}

export type FetchDayTempsResult =
  | { kind: 'loaded'; readings: TempReadings }
  | { kind: 'unreachable' }
  | { kind: 'rejected'; reason: string };

/** A date's readings off the station tabs. A date with none is `loaded`, all empty. */
export async function fetchDayTemps(date: string, config: AppConfig): Promise<FetchDayTempsResult> {
  const outcome = await getJson(TEMPS_URL, { action: 'day', date });
  if (outcome.kind === 'retryable') return { kind: 'unreachable' };
  if (outcome.kind === 'rejected') return { kind: 'rejected', reason: outcome.reason };
  const grid = (outcome.data as { stations?: DayGrid }).stations ?? {};
  return { kind: 'loaded', readings: dayGridToReadings(grid, config) };
}

// ————— the temp graph's read —————

/** One entry from the Log: when it was taken and what it read. */
export interface TempReading {
  date: string;
  time: string;
  slot: string;
  temp: number;
}

export type RecentTemps = Record<string, TempReading[]>;

export type FetchRecentTempsResult =
  | { kind: 'loaded'; stations: RecentTemps }
  | { kind: 'unreachable' }
  | { kind: 'rejected'; reason: string };

/**
 * The last few readings per station, oldest first, straight off the Log.
 * A script that predates the graph answers `unknown action: recent`, which
 * arrives as `rejected` — the drawer tells the owner the Temp Log needs its
 * one-off update instead of retrying something that can never succeed.
 */
export async function fetchRecentTemps(): Promise<FetchRecentTempsResult> {
  const outcome = await getJson(TEMPS_URL, { action: 'recent' });
  if (outcome.kind === 'retryable') return { kind: 'unreachable' };
  if (outcome.kind === 'rejected') return { kind: 'rejected', reason: outcome.reason };
  const raw = (outcome.data as { stations?: RecentTemps }).stations ?? {};
  return { kind: 'loaded', stations: raw };
}
