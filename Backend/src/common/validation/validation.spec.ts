import { type ValidationFailedError } from '../errors/app-errors';
import { Shifts } from '../enums';
import { castBoolean, castDate, castId, castNumber, castString, castStringArray } from './cast';
import { RecordValidator, validateList } from './record-validator';

describe('input casting (legacy Mongoose semantics)', () => {
  it('numbers', () => {
    expect(castNumber('12.5')).toBe(12.5);
    expect(castNumber('')).toBeNull();
    expect(castNumber(null)).toBeNull();
    expect(castNumber(undefined)).toBeUndefined();
    expect(castNumber('abc')).toBe('abc');
    expect(castNumber(true)).toBe(1);
  });
  it('strings, booleans, dates, ids, lists', () => {
    expect(castString('  imm-01 ', { trim: true, upper: true })).toBe('IMM-01');
    expect(castString(42)).toBe('42');
    expect(castBoolean('false')).toBe(false);
    expect(castBoolean('yes')).toBe(true);
    expect(castDate('')).toBeNull();
    expect(castDate('2026-11-01')).toEqual(new Date('2026-11-01'));
    expect(castId({ _id: 'AAAAAAAAAAAAAAAAAAAAAAAA' })).toBe('aaaaaaaaaaaaaaaaaaaaaaaa');
    expect(castStringArray('x')).toEqual(['x']);
  });
});

describe('RecordValidator', () => {
  const errorsOf = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      return (e as ValidationFailedError).getResponse() as { message: string; fields: Record<string, string> };
    }
    throw new Error('expected a validation error');
  };

  it('orders errors like the legacy API: rules, then missing (reversed), then invalid values', () => {
    const body = errorsOf(() => {
      const v = new RecordValidator<Record<string, unknown>>({ b: -1, shift: 'Late' });
      v.requiredString('name', 'Name is required');
      v.requiredString('code', 'Code is required');
      v.number('b', 0, { min: [0, 'Must be zero or more'] });
      v.enumOrDefault('shift', Shifts, 'GENERAL');
      v.invalidate('x', 'Cross-field rule');
      v.finish();
    });
    expect(Object.keys(body.fields)).toEqual(['x', 'code', 'name', 'b', 'shift']);
    expect(body.message).toBe('Cross-field rule');
    expect(body.fields.shift).toBe('Choose one of: General, Day, Night');
  });

  it('required number with a default accepts missing values but not null', () => {
    const ok = new RecordValidator<Record<string, unknown>>({});
    expect(ok.requiredNumberWithDefault('leadTime', 0, 'Lead time is required')).toBe(0);
    ok.finish();
    expect(
      errorsOf(() => {
        const v = new RecordValidator<Record<string, unknown>>({ leadTime: null });
        v.requiredNumberWithDefault('leadTime', 0, 'Lead time is required');
        v.finish();
      }).message,
    ).toBe('Lead time is required');
  });

  it('uses Mongoose default messages', () => {
    const body = errorsOf(() => {
      const v = new RecordValidator<Record<string, unknown>>({ numberOfCavities: 0 });
      v.number('numberOfCavities', 1, { min: 1 });
      v.finish();
    });
    expect(body.message).toBe('Path `numberOfCavities` (0) is less than minimum allowed value (1).');
  });

  it('prefixes embedded list errors with list.index', () => {
    const body = errorsOf(() => {
      const v = new RecordValidator<Record<string, unknown>>({});
      validateList(v, 'lines', [{ qty: 1 }, {}], (lv: RecordValidator<{ qty?: number }>) => lv.requiredNumber('qty'));
      v.finish();
    });
    expect(body.fields).toEqual({ 'lines.1.qty': 'Path `lines.1.qty` is required.' });
  });
});
