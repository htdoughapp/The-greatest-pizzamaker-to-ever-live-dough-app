import { describe, expect, it } from 'vitest';
import { emptyEonForm, finalSalesMissing } from './formState';

describe('finalSalesMissing — a counted night with no final sales (v1.37.0)', () => {
  it('stays quiet on a night nobody has started', () => {
    expect(finalSalesMissing(emptyEonForm)).toBe(false);
  });

  it('speaks up once any count box is filled in and final sales is blank', () => {
    expect(finalSalesMissing({ ...emptyEonForm, largeTrays: '4' })).toBe(true);
    expect(finalSalesMissing({ ...emptyEonForm, sicSingles: '0' })).toBe(true); // a typed 0 is a count
    expect(finalSalesMissing({ ...emptyEonForm, boliSingles: '2', finalSales: '  ' })).toBe(true);
  });

  it('stops the moment final sales is typed', () => {
    expect(finalSalesMissing({ ...emptyEonForm, largeTrays: '4', finalSales: '5.2' })).toBe(false);
  });

  it('tomorrow\u2019s forecast alone is not a count', () => {
    expect(finalSalesMissing({ ...emptyEonForm, manualTomorrowForecast: '8' })).toBe(false);
  });
});
