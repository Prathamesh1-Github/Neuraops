import { ObjectId } from 'mongodb';
import { OrderStatuses } from '../../src/common/enums';
import { childId, enumKey, num, numOr, oid, optOid, timestamps, TransformError } from './convert';

describe('migration converters', () => {
  it('keeps ObjectIds as lowercase hex', () => {
    const id = new ObjectId('6af6ecbe4c28fc854ff14226');
    expect(oid(id, '_id')).toBe('6af6ecbe4c28fc854ff14226');
    expect(oid('6AF6ECBE4C28FC854FF14226', 'x')).toBe('6af6ecbe4c28fc854ff14226');
    expect(optOid(undefined, 'x')).toBeNull();
    expect(() => oid('nope', 'customerId')).toThrow(TransformError);
  });

  it('maps legacy enum labels and rejects unknown ones with the reason', () => {
    expect(enumKey(OrderStatuses, 'In Progress', 'status')).toBe('IN_PROGRESS');
    expect(() => enumKey(OrderStatuses, 'Lost', 'status')).toThrow(
      'status: "Lost" is not one of In Progress, Completed, Partially Cancelled, Fully Cancelled',
    );
  });

  it('numbers: required vs defaulted', () => {
    expect(numOr(undefined, 18)).toBe(18);
    expect(() => num(undefined, 'quantity')).toThrow('quantity: required number missing');
  });

  it('child ids: kept when present, deterministic otherwise (re-runs are idempotent)', () => {
    const parent = '6af6ecbe4c28fc854ff14226';
    expect(childId({ _id: new ObjectId('6af6ecbe4c28fc854ff14227') }, parent, 0, 'items')).toBe(
      '6af6ecbe4c28fc854ff14227',
    );
    const a = childId({}, parent, 0, 'materials');
    expect(a).toMatch(/^6af6ecbe[0-9a-f]{16}$/);
    expect(childId({}, parent, 0, 'materials')).toBe(a);
    expect(childId({}, parent, 1, 'materials')).not.toBe(a);
  });

  it('timestamps fall back to the ObjectId creation time', () => {
    const id = new ObjectId('6af6ecbe4c28fc854ff14226');
    const t = timestamps({ _id: id });
    expect(t.createdAt).toEqual(id.getTimestamp());
    expect(t.updatedAt).toEqual(t.createdAt);
  });
});
