import { eoq, stockStatus } from './dashboard.service';
import { roundHalfEven } from '../orders/orders.service';

describe('inventory maths', () => {
  it('EOQ = √(2DS/H)', () => {
    expect(eoq(36500, 2000, 118, 20)).toBe(2487);
    expect(eoq(0, 2000, 118, 20)).toBeNull();
    expect(eoq(100, 2000, 0, 20)).toBeNull();
  });

  it('stock status thresholds are inclusive', () => {
    expect(stockStatus(60, 150, 60)).toBe('Critical');
    expect(stockStatus(150, 150, 60)).toBe('Reorder');
    expect(stockStatus(151, 150, 60)).toBe('Healthy');
  });
});

describe('roundHalfEven (MongoDB $round)', () => {
  it('rounds ties to even and everything else to nearest', () => {
    expect(roundHalfEven(2.5, 0)).toBe(2);
    expect(roundHalfEven(3.5, 0)).toBe(4);
    expect(roundHalfEven(1.2345, 2)).toBe(1.23);
    expect(roundHalfEven(880000, 2)).toBe(880000);
  });
});
