import type { AppConfig, BibleId, RoundDirection } from '../config';
import type { Bible, BibleRow, Bibles, PerBibleSize } from './types';

/** 'YYYY-MM-DD' → 'MM-DD'. */
function monthDay(date: string): string {
  return date.slice(5);
}

/** Peach bible during peach season (dates inclusive), regular the rest of the year. */
export function selectBibleId(
  date: string,
  config: AppConfig,
  override?: BibleId,
): BibleId {
  if (override) return override;
  const md = monthDay(date);
  const { start, end } = config.peachSeason;
  return md >= start && md <= end ? 'peach' : 'regular';
}

export function getBible(bibles: Bibles, id: BibleId): Bible {
  return bibles[id];
}

/**
 * Find the row for a sales figure. Exact match wins. Below the lowest row →
 * lowest row; above the highest → highest.
 *
 * Between two rows the answer is UP — always, unless Round down was tapped
 * (v1.36.0: the slow-day round-down is gone). A tapped round-down takes the
 * row below, but never a drop of more than `maxRoundDownGap`: a wider gap is
 * too much dough to shed on one lookup, so it stays on the row above.
 */
export function lookupBibleRow(
  bible: Bible,
  sales: number,
  config: AppConfig,
  direction: RoundDirection = 'up',
): BibleRow {
  const rows = bible.rows;
  // Both bibles ship non-empty and ascending — bibleData.test.ts trips if a
  // future edit ever breaks that — so the two ends are asserted, not checked.
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (sales <= first.sales) return first;
  if (sales >= last.sales) return last;

  if (direction === 'down') {
    // Walk down from the top to the highest row at or below the figure —
    // the row a round-down would land on — then apply the gap cap.
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]!;
      if (row.sales <= sales) {
        if (sales - row.sales <= config.bibleRounding.maxRoundDownGap) return row;
        break; // too far to drop — fall through to the round-up path
      }
    }
  }
  return rows.find((row) => row.sales >= sales) ?? last;
}

export function rowToNeeds(row: BibleRow): PerBibleSize {
  return { indi: row.indi, small: row.small, large: row.large, sic: row.sic };
}
