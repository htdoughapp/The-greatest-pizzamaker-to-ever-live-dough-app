import { emptyCountsFields, type CountsFields } from '../shared/counts';

/** Everything the owner types on the EON page. Blank ≠ zero throughout. */
export interface EonForm extends CountsFields {
  finalSales: string;
  /**
   * Tomorrow's forecast as typed HERE. Once typed it overrides the 2 PM
   * save's figure (the engine's `needSource` becomes 'manualForecast');
   * cleared, the afternoon's figure takes over again.
   */
  manualTomorrowForecast: string;
}

export const emptyEonForm: EonForm = {
  ...emptyCountsFields,
  finalSales: '',
  manualTomorrowForecast: '',
};

/**
 * A counted night with no final sales (v1.37.0): a count box is filled in and
 * FINAL SALES is blank. The card blinks until it is typed, on a past night
 * opened from the sheet as much as tonight, because each blank costs that
 * night's evening and whole-day points in the Dough Log.
 */
export function finalSalesMissing(form: EonForm): boolean {
  if (form.finalSales.trim() !== '') return false;
  return (Object.keys(emptyCountsFields) as (keyof CountsFields)[]).some((key) => form[key].trim() !== '');
}
