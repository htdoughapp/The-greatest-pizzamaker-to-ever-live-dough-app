/**
 * The local-first autosave + sync engine (§3–§4 of the parity spec).
 *
 * Every edit lands in memory, then on the phone, then — after a short
 * debounce — on the sheet. Nothing here throws: a full phone falls back to
 * memory-and-network, a dead network waits for the next trigger, and a
 * terminal "sheet said no" parks that one record with a reason without
 * blocking anything else.
 *
 * All effects (storage, network, clock, timers) are injected so the whole
 * engine runs under fake deps in tests.
 */
import { hashString } from './mapping';
import type { Outcome } from './client';
import {
  freshMeta,
  type DateEntry,
  type DayEntry,
  type EonEntry,
  type SyncMeta,
  type TempsEntry,
} from './local';

export type RecordType = 'day' | 'eon' | 'temps';
/** Which notebook a record belongs to. The two are independent end to end. */
export type SyncTarget = 'dough' | 'temps';
const TYPE_ORDER: RecordType[] = ['day', 'eon', 'temps'];
const TARGET_OF: Record<RecordType, SyncTarget> = {
  day: 'dough',
  eon: 'dough',
  temps: 'temps',
};
const TARGETS: readonly SyncTarget[] = ['dough', 'temps'];

/**
 * The retry ladder. Every other trigger is a tap, a keystroke, or the browser
 * announcing something — so before this, a sheet that was merely SLOW left the
 * record dirty under a pill promising a retry that nothing would ever start.
 * Each failure waits twice as long as the last, and the climb stops at five
 * minutes: 10s, 20s, 40s, 80s, 160s, then 300s for as long as it takes.
 */
const RETRY_BASE_MS = 10_000;
const RETRY_MAX_MS = 300_000;

export interface SyncDeps {
  now(): number;
  loadEntry(date: string): DateEntry | null;
  /** Returns false when the phone refused the write (storage full). */
  saveEntry(date: string, entry: DateEntry): boolean;
  clearEntry(date: string): void;
  listDates(): string[];
  /**
   * Build the payload for one record, or null when there is nothing worth
   * sending (an empty record must never be posted).
   */
  buildPayload(type: RecordType, date: string, entry: DateEntry): object | null;
  post(
    target: SyncTarget,
    payload: object,
    opts?: { keepalive?: boolean },
  ): Promise<Outcome>;
  setTimer(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimer(id: ReturnType<typeof setTimeout>): void;
}

/** The honest status set surfaced in the header (§3f). */
export type SyncState =
  | 'new' // nothing entered for this date
  | 'saving' // edited moments ago, debounce pending
  | 'syncing' // saved on phone, flush in flight
  | 'synced'
  | 'offline' // dirty and the last attempt hit a network-class failure
  | 'rejected' // the sheet terminally refused a save (red)
  | 'unsaved'; // §3e both-fail: not on phone AND not on the sheet (red)

export interface SyncStatus {
  state: SyncState;
  /** The server's reason when state is 'rejected'. */
  reason: string | null;
  /** True when the record synced but could not be kept on the phone. */
  phoneWriteFailed: boolean;
}

export interface SyncEngine {
  getEntry(date: string): DateEntry;
  edit(date: string, type: 'day', apply: (rec: DayEntry) => void): void;
  edit(date: string, type: 'eon', apply: (rec: EonEntry) => void): void;
  edit(date: string, type: 'temps', apply: (rec: TempsEntry) => void): void;
  /**
   * Replace a date's entry from a sheet fetch — only where the local copy is
   * clean. `replaces` names the record types this fetch speaks for: they are
   * cleared first, so a type the sheet has no row for ends up genuinely empty
   * instead of keeping a stale local copy. Types not listed (temps, which come
   * from the other notebook) are left alone — content AND sync bookkeeping,
   * so a dough fetch can never stamp an unsent temperature "synced".
   *
   * The dirty check is scoped the same way: only dirt on the types this fetch
   * REPLACES blocks it. A half-typed temperature must not stop the dough side
   * from refreshing — the fetch does not touch temps, so their dirt is not
   * this fetch's business.
   */
  applyFetched(
    date: string,
    replaces: readonly RecordType[],
    apply: (entry: DateEntry) => void,
  ): 'replaced' | 'kept-dirty';
  /**
   * True when any of the date's records has unsynced typed content. Pass
   * `types` to ask about a subset — the LOAD FROM SHEET confirmation should
   * warn only about edits that load would actually replace.
   */
  isDirty(date: string, types?: readonly RecordType[]): boolean;
  /** Force-load path: overwrite local with fetched content and mark clean. */
  overwrite(date: string, replaces: readonly RecordType[], apply: (entry: DateEntry) => void): void;
  /** Two-tap reset target: blank the date and make sure nothing ever posts. */
  reset(date: string): void;
  /**
   * A per-date counter that moves whenever what a sheet fetch would be
   * compared against changes: every edit, AND every CONFIRMED send. A fetch
   * that started before either is stale — the sheet may have answered it
   * from before a save that has since landed — so the screen drops it.
   */
  changeSeq(date: string): number;
  flush(opts?: { keepalive?: boolean }): Promise<void>;
  status(date: string): SyncStatus;
  /**
   * One record's own state, so a screen can speak for exactly what it edits —
   * the temps page must not read "saving" because the DOUGH side is behind.
   */
  recordStatus(date: string, type: RecordType): SyncStatus;
  subscribe(listener: () => void): () => void;
  /** Boot: resend anything dirty from earlier sessions. */
  start(): void;
}

function emptyDay(now: number): DayEntry {
  return { form: {}, rounding: null, bibleOverride: null, ...freshMeta(now) };
}

/** Born on this phone, nothing typed yet (see `EonEntry.typedKeys`). */
function emptyEon(now: number): EonEntry {
  return { form: {}, typedKeys: [], ...freshMeta(now) };
}

function emptyTemps(now: number): TempsEntry {
  return { readings: { morning: {}, midday: {}, night: {} }, ...freshMeta(now) };
}

function metaOf(entry: DateEntry, type: RecordType): SyncMeta | undefined {
  return entry[type];
}

/** Shown when a date's phone copy cannot be turned into a save at all. */
export const DAMAGED_REASON =
  "this date's copy on the phone is damaged and can't be sent — tap RESET on this date, then LOAD FROM SHEET";

export function createSyncEngine(deps: SyncDeps, debounceMs = 1000): SyncEngine {
  const memory = new Map<string, DateEntry>();
  const phoneFailed = new Set<string>(); // `${date}` whose last phone write failed
  const changeSeqs = new Map<string, number>();
  /** The sheets whose last attempt hit a network-class failure — per notebook,
   * so an unreachable temp log can never make the dough log look broken. */
  const offlineTargets = new Set<SyncTarget>();
  /**
   * The sheets a flush is talking to RIGHT NOW — per notebook, like
   * `offlineTargets`, so the header can say SYNCING only about the notebook
   * that is actually mid-send. With one shared flag, a slow temp save made
   * the dough side read SYNCING over numbers that were already confirmed.
   */
  const inFlightTargets = new Set<SyncTarget>();
  let inFlight = false;
  let rerunAfterFlight = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  const listeners = new Set<() => void>();

  function notify() {
    listeners.forEach((fn) => fn());
  }

  function getEntry(date: string): DateEntry {
    let entry = memory.get(date);
    if (!entry) {
      entry = deps.loadEntry(date) ?? {};
      memory.set(date, entry);
    }
    return entry;
  }

  function persist(date: string) {
    const ok = deps.saveEntry(date, getEntry(date));
    if (ok) phoneFailed.delete(date);
    else phoneFailed.add(date);
    return ok;
  }

  function scheduleFlush() {
    if (debounceTimer !== null) deps.clearTimer(debounceTimer);
    debounceTimer = deps.setTimer(() => {
      debounceTimer = null;
      void flush();
    }, debounceMs);
  }

  /** Arm the next attempt after a network-class failure, backing off each time. */
  function scheduleRetry() {
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    const delay = Math.min(RETRY_BASE_MS * 2 ** retryAttempt, RETRY_MAX_MS);
    retryAttempt++;
    retryTimer = deps.setTimer(() => {
      retryTimer = null;
      void flush();
    }, delay);
  }

  /** A sheet answered: stand the ladder down, and start from the bottom next time. */
  function clearRetry() {
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    retryTimer = null;
    retryAttempt = 0;
  }

  function isDirtyRecord(rec: SyncMeta | undefined): boolean {
    return !!rec && rec.updatedAt > rec.syncedAt && rec.rejectedReason === null;
  }

  /** Which sheets a date is still waiting on. */
  function dirtyTargets(entry: DateEntry): SyncTarget[] {
    const targets = new Set<SyncTarget>();
    for (const type of TYPE_ORDER) {
      const rec = metaOf(entry, type);
      if (rec && rec.updatedAt > rec.syncedAt) targets.add(TARGET_OF[type]);
    }
    return [...targets];
  }

  /**
   * Take a sheet fetch as the truth for the record types it speaks for.
   *
   * Clearing those types FIRST is half the point: the fetch only writes back
   * the ones the sheet actually has a row for, so without this a record the
   * sheet doesn't hold would survive on screen and then get stamped synced —
   * a green badge over numbers the sheet has never seen.
   *
   * Stamping ONLY the replaced types is the other half. A type outside
   * `replaces` (temps, during a dough fetch) keeps its bookkeeping untouched:
   * stamping it too once marked a still-unsent temperature "synced" during a
   * force-load, which quietly stood its retry down — the reading would never
   * have reached the Temp Log unless it was edited again.
   */
  function takeFromSheet(
    date: string,
    replaces: readonly RecordType[],
    apply: (entry: DateEntry) => void,
  ): void {
    const entry = getEntry(date);
    for (const type of replaces) delete entry[type];
    apply(entry);
    const now = deps.now();
    for (const type of replaces) {
      const rec = metaOf(entry, type);
      if (rec) {
        rec.updatedAt = now;
        rec.syncedAt = now; // fetched content is by definition what the sheet has
        rec.rejectedReason = null;
      }
    }
    persist(date);
    notify();
  }

  function bumpChangeSeq(date: string) {
    changeSeqs.set(date, (changeSeqs.get(date) ?? 0) + 1);
  }

  function edit(date: string, type: RecordType, apply: (rec: never) => void): void {
    const entry = getEntry(date);
    const now = deps.now();
    if (type === 'day' && !entry.day) entry.day = emptyDay(now);
    if (type === 'eon' && !entry.eon) entry.eon = emptyEon(now);
    if (type === 'temps' && !entry.temps) entry.temps = emptyTemps(now);
    const rec = entry[type]!;
    apply(rec as never);
    // Strictly newer than every stamp this record already carries. "Dirty" is
    // updatedAt > syncedAt, and Date.now() is a wall clock: it can step
    // BACKWARD (a network time correction, a hand-set clock) or repeat within
    // a millisecond while a send is in the air. Either way a plain `now` could
    // land at or below the last sync stamp, and the edit would read as already
    // sent — kept on the phone, never sent, no error anywhere.
    rec.updatedAt = Math.max(now, rec.updatedAt + 1, rec.syncedAt + 1);
    rec.rejectedReason = null; // an edit is a fresh attempt
    bumpChangeSeq(date);
    persist(date);
    scheduleFlush();
    notify();
  }

  /**
   * Push one sheet's dirty records in order (dates ascending, day before
   * eon). Returns true when a network-class failure stopped this sheet —
   * the record stays dirty for the next trigger.
   */
  async function flushTarget(
    target: 'dough' | 'temps',
    dates: string[],
    opts: { keepalive?: boolean },
  ): Promise<boolean> {
    for (const date of dates) {
      const entry = getEntry(date);
      for (const type of TYPE_ORDER) {
        if (TARGET_OF[type] !== target) continue;
        const rec = metaOf(entry, type);
        if (!rec || !isDirtyRecord(rec)) continue;

        const editStamp = rec.updatedAt;
        let payload: object | null;
        try {
          payload = deps.buildPayload(type, date, entry);
        } catch {
          // A saved copy too damaged to build a save from. Park THIS record
          // with words the owner can act on; without this the throw escaped
          // the flush and every later date waited behind it for ever.
          rec.rejectedReason = DAMAGED_REASON;
          persist(date);
          notify();
          continue;
        }
        if (payload === null) {
          // Nothing worth sending — an empty record is clean by definition.
          rec.syncedAt = editStamp;
          persist(date);
          continue;
        }
        const hash = hashString(JSON.stringify(payload));
        if (hash === rec.ackHash) {
          rec.syncedAt = editStamp;
          persist(date);
          continue;
        }

        if (opts.keepalive) {
          // Page is going away: fire and forget. NEVER marked synced here —
          // if it landed, the next boot's resend dedupes server-side by merge.
          void deps.post(target, payload, { keepalive: true });
          continue;
        }

        const outcome = await deps.post(target, payload);
        if (outcome.kind === 'ok') {
          rec.syncedAt = editStamp;
          rec.ackHash = hash;
          persist(date);
          // The sheet now holds this — any fetch already in the air may have
          // been answered from before it, so it must not land.
          bumpChangeSeq(date);
        } else if (outcome.kind === 'retryable') {
          // Network-class: keep dirty, stop bothering this sheet for now.
          return true;
        } else {
          // Terminal: park THIS record with the reason; everything else continues.
          rec.rejectedReason = outcome.reason;
          persist(date);
        }
        notify();
      }
    }
    return false;
  }

  async function flush(opts: { keepalive?: boolean } = {}): Promise<void> {
    if (inFlight) {
      rerunAfterFlight = true;
      return;
    }
    inFlight = true;
    // A direct flush (blur, tap, reconnect) supersedes the pending debounce —
    // but NOT a keepalive one, which never marks anything synced. Cancelling
    // there would leave a backgrounded page dirty with no retry scheduled.
    if (debounceTimer !== null && !opts.keepalive) {
      deps.clearTimer(debounceTimer);
      debounceTimer = null;
    }
    notify();
    try {
      const dates = [...new Set<string>([...deps.listDates(), ...memory.keys()])].sort();
      // The two sheets are independent, so they sync at the same time — and
      // each one wears its own in-flight flag for exactly as long as its own
      // sends run, so SYNCING is only ever claimed about the notebook that is
      // actually mid-send.
      const sawRetryable = await Promise.all(
        TARGETS.map(async (target) => {
          inFlightTargets.add(target);
          try {
            return await flushTarget(target, dates, opts);
          } finally {
            inFlightTargets.delete(target);
          }
        }),
      );
      // A keepalive flush confirms NOTHING — it fires into a page that is going
      // away and never hears back. So it must not claim a sheet is reachable,
      // and must not stand down a retry that is already waiting its turn.
      if (!opts.keepalive) {
        TARGETS.forEach((target, i) => {
          if (sawRetryable[i]) offlineTargets.add(target);
          else offlineTargets.delete(target);
        });
        if (offlineTargets.size > 0) scheduleRetry();
        else clearRetry();
      }
    } finally {
      inFlight = false;
      notify();
      if (rerunAfterFlight) {
        rerunAfterFlight = false;
        void flush();
      }
    }
  }

  const formHas = (form: Record<string, string>) =>
    Object.values(form).some((v) => v.trim() !== '');

  function recordHasContent(entry: DateEntry, type: RecordType): boolean {
    // BOTH rounding taps are content, symmetrically: each is a decision the
    // owner made that the other phone must be able to see. (Forecast rounding
    // was once left out here, so a tap-only day never posted at all.)
    if (type === 'day') {
      return (
        !!entry.day &&
        (formHas(entry.day.form) ||
          entry.day.rounding !== null ||
          (entry.day.forecastRound ?? null) !== null)
      );
    }
    if (type === 'eon') return !!entry.eon && formHas(entry.eon.form);
    return !!entry.temps && Object.values(entry.temps.readings).some(formHas);
  }

  function hasContent(entry: DateEntry): boolean {
    return TYPE_ORDER.some((type) => recordHasContent(entry, type));
  }

  return {
    getEntry,
    edit: edit,

    isDirty(date, types = TYPE_ORDER) {
      const entry = getEntry(date);
      // "Dirty" needs both halves per type: unsynced bookkeeping AND typed
      // content — an empty record with a fresh stamp is nothing to protect.
      return types.some((type) => {
        const rec = metaOf(entry, type);
        return !!rec && rec.updatedAt > rec.syncedAt && recordHasContent(entry, type);
      });
    },

    applyFetched(date, replaces, apply) {
      // Only dirt on the types this fetch REPLACES blocks it. A dough fetch
      // never touches temps (content or bookkeeping — see takeFromSheet), so
      // an unsent temperature is no reason to keep a stale dough copy, and
      // the "phone copy kept" message must never point at the wrong notebook.
      if (this.isDirty(date, replaces)) return 'kept-dirty';
      takeFromSheet(date, replaces, apply);
      return 'replaced';
    },

    overwrite(date, replaces, apply) {
      takeFromSheet(date, replaces, apply);
    },

    reset(date) {
      const now = deps.now();
      const entry: DateEntry = {
        day: { ...emptyDay(now), syncedAt: now },
        eon: { ...emptyEon(now), syncedAt: now },
        temps: { ...emptyTemps(now), syncedAt: now },
      };
      memory.set(date, entry);
      phoneFailed.delete(date);
      deps.clearEntry(date); // next load re-pulls the sheet
      notify();
    },

    changeSeq(date) {
      return changeSeqs.get(date) ?? 0;
    },

    flush,

    status(date): SyncStatus {
      const entry = getEntry(date);
      const rejected = TYPE_ORDER.map((t) => metaOf(entry, t)?.rejectedReason).find(
        (r) => r != null,
      );
      const dirty = this.isDirty(date);
      const failedPhone = phoneFailed.has(date);
      if (rejected) return { state: 'rejected', reason: rejected, phoneWriteFailed: failedPhone };
      if (dirty && failedPhone) {
        return { state: 'unsaved', reason: null, phoneWriteFailed: true };
      }
      if (!hasContent(entry)) return { state: 'new', reason: null, phoneWriteFailed: false };
      const waitingOnOffline = dirtyTargets(entry).some((t) => offlineTargets.has(t));
      if (dirty && waitingOnOffline) {
        return { state: 'offline', reason: null, phoneWriteFailed: failedPhone };
      }
      const sending = dirtyTargets(entry).some((t) => inFlightTargets.has(t));
      if (dirty && sending) return { state: 'syncing', reason: null, phoneWriteFailed: failedPhone };
      if (dirty) return { state: 'saving', reason: null, phoneWriteFailed: failedPhone };
      return { state: 'synced', reason: null, phoneWriteFailed: failedPhone };
    },

    recordStatus(date, type): SyncStatus {
      const entry = getEntry(date);
      const rec = metaOf(entry, type);
      const failedPhone = phoneFailed.has(date);
      const rejected = rec?.rejectedReason ?? null;
      if (rejected) return { state: 'rejected', reason: rejected, phoneWriteFailed: failedPhone };
      const content = recordHasContent(entry, type);
      const dirty = !!rec && rec.updatedAt > rec.syncedAt && content;
      if (dirty && failedPhone) return { state: 'unsaved', reason: null, phoneWriteFailed: true };
      if (!content) return { state: 'new', reason: null, phoneWriteFailed: false };
      if (dirty && offlineTargets.has(TARGET_OF[type])) {
        return { state: 'offline', reason: null, phoneWriteFailed: failedPhone };
      }
      if (dirty && inFlightTargets.has(TARGET_OF[type])) {
        return { state: 'syncing', reason: null, phoneWriteFailed: failedPhone };
      }
      if (dirty) return { state: 'saving', reason: null, phoneWriteFailed: failedPhone };
      return { state: 'synced', reason: null, phoneWriteFailed: failedPhone };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      // Boot retry: anything stored dirty from an earlier session goes out now.
      const dirtyExists = deps.listDates().some((date) => {
        const entry = getEntry(date);
        return TYPE_ORDER.some((type) => isDirtyRecord(metaOf(entry, type)));
      });
      if (dirtyExists) void flush();
    },
  };
}
