import { ValidationFailedError } from '../../common/errors/app-errors';
import { validateDefectType } from './defect-types';
import { productionToDraft, validateDefects, type DefectTypeRef } from './production.rules';

const T = (id: string, code: string, active = true): DefectTypeRef => ({ id, code, name: code, active });
const SHORT = 'a'.repeat(24);
const FLASH = 'b'.repeat(24);
const OLD = 'c'.repeat(24);
const types = new Map([SHORT, FLASH, OLD].map((id, i) => [id, T(id, ['SHORT', 'FLASH', 'OLD'][i], i < 2)]));

function fields(fn: () => unknown): Record<string, string> {
  try {
    fn();
  } catch (e) {
    if (e instanceof ValidationFailedError) return (e.getResponse() as { fields: Record<string, string> }).fields;
    throw e;
  }
  throw new Error('expected a validation error');
}

describe('validateDefects', () => {
  const entry = { scrapUnits: 100, reworkUnits: 20 };

  it('accepts no lines (classification is optional)', () => {
    expect(validateDefects({}, entry, types)).toEqual([]);
    expect(validateDefects({ defects: null }, entry, types)).toEqual([]);
  });

  it('defaults to scrap and keeps positions', () => {
    expect(
      validateDefects(
        {
          defects: [
            { defectTypeId: SHORT, quantity: 60 },
            { defectTypeId: FLASH, disposition: 'Rework', quantity: 20 },
          ],
        },
        entry,
        types,
      ),
    ).toEqual([
      { defectTypeId: SHORT, disposition: 'SCRAP', quantity: 60, position: 0 },
      { defectTypeId: FLASH, disposition: 'REWORK', quantity: 20, position: 1 },
    ]);
  });

  it('allows lines to cover only part of the scrap (the rest stays not classified)', () => {
    expect(validateDefects({ defects: [{ defectTypeId: SHORT, quantity: 1 }] }, entry, types)).toHaveLength(1);
  });

  it('refuses lines that classify more units than the entry scrapped or reworked', () => {
    const f = fields(() =>
      validateDefects(
        {
          defects: [
            { defectTypeId: SHORT, quantity: 70 },
            { defectTypeId: FLASH, quantity: 31 },
            { defectTypeId: FLASH, disposition: 'Rework', quantity: 21 },
          ],
        },
        entry,
        types,
      ),
    );
    expect(f.defects).toMatch(/Scrap defect lines add up to 101, more than the 100 scrap units/);
  });

  it('refuses rework lines when nothing was reworked', () => {
    const f = fields(() =>
      validateDefects(
        { defects: [{ defectTypeId: SHORT, disposition: 'Rework', quantity: 1 }] },
        { scrapUnits: 5 },
        types,
      ),
    );
    expect(f.defects).toMatch(/more than the 0 reworked units/);
  });

  it('refuses unknown, duplicate, zero and missing values', () => {
    const f = fields(() =>
      validateDefects(
        {
          defects: [
            { defectTypeId: 'd'.repeat(24), quantity: 1 },
            { defectTypeId: SHORT, quantity: 1 },
            { defectTypeId: SHORT, disposition: 'Scrap', quantity: 2 },
            { defectTypeId: FLASH, quantity: 0 },
            { quantity: 1 },
            { defectTypeId: FLASH, disposition: 'Broken', quantity: 1 },
          ],
        },
        entry,
        types,
      ),
    );
    expect(f).toMatchObject({
      'defects.0.defectTypeId': 'Defect type does not exist',
      'defects.2.defectTypeId': 'SHORT is listed twice as Scrap',
      'defects.3.quantity': 'Must be more than 0',
      'defects.4.defectTypeId': 'Choose a defect type',
    });
    expect(f['defects.5.disposition']).toMatch(/Scrap/);
  });

  it('refuses an inactive type on a new line but keeps it on an entry that already had it', () => {
    const body = { defects: [{ defectTypeId: OLD, quantity: 3 }] };
    expect(fields(() => validateDefects(body, entry, types))['defects.0.defectTypeId']).toMatch(/OLD is inactive/);
    expect(validateDefects(body, entry, types, new Set([OLD]))).toHaveLength(1);
  });

  it('round-trips saved lines through the edit draft in position order', () => {
    const draft = productionToDraft({
      scrapUnits: 100,
      reworkUnits: 20,
      shift: 'DAY',
      defects: [
        { defectTypeId: FLASH, disposition: 'REWORK', quantity: 20, position: 1 },
        { defectTypeId: SHORT, disposition: 'SCRAP', quantity: 60, position: 0 },
      ],
    } as unknown as Parameters<typeof productionToDraft>[0]);
    expect(draft.defects).toEqual([
      { defectTypeId: SHORT, disposition: 'Scrap', quantity: 60 },
      { defectTypeId: FLASH, disposition: 'Rework', quantity: 20 },
    ]);
    expect(validateDefects(draft, entry, types)).toHaveLength(2);
  });
});

describe('validateDefectType', () => {
  it('requires a code and name and restricts the code', () => {
    expect(validateDefectType({ code: 'SINK-01', name: 'Sink mark' })).toMatchObject({ active: true });
    const f = fields(() => validateDefectType({ code: 'bad code!' }));
    expect(f).toMatchObject({ name: 'Name is required', code: 'Use letters, digits, - and _ only' });
  });
});
