import type { RoundDirection } from '../../core/types';

/**
 * A Round up / Round down pair, shared by the forecast row (Sales card) and
 * the batch row (Day's Work card).
 *
 * `active` is the direction actually IN FORCE tonight, tapped or the default
 * (up, since v1.36.0) — so the highlighted pill always matches the numbers on
 * screen. The AUTO tag marks the default. Tapping the pill already in force
 * hands the night back to it.
 */
export function RoundingPills(props: {
  label: string;
  active: RoundDirection | null;
  isAuto: boolean;
  onPick: (direction: RoundDirection) => void;
}) {
  return (
    <div className="rounding-row">
      <span className="label">{props.label}</span>
      {props.isAuto && props.active !== null && (
        <span className="auto-tag">AUTO</span>
      )}
      {/* The pair travels as ONE box. Loose in the row they wrapped
          independently — the label's auto margin eats the free space — and
          the Day's Work row really did drop "Round down" onto a line of its
          own, where it read as an unrelated button rather than the other
          half of a choice. */}
      <span className="pills">
        <button
          className={`pill pill-sm${props.active === 'up' ? ' active' : ''}`}
          onClick={() => props.onPick('up')}
        >
          Round up
        </button>
        <button
          className={`pill pill-sm${props.active === 'down' ? ' active' : ''}`}
          onClick={() => props.onPick('down')}
        >
          Round down
        </button>
      </span>
    </div>
  );
}
