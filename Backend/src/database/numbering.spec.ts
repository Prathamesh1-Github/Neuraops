import { invoicePrefixFor } from './numbering';

describe('invoicePrefixFor', () => {
  const base = { invoicePrefix: 'INV', invoiceNumberPadding: 4, financialYearStartMonth: 4 } as const;

  it('keeps the existing calendar-year series by default', () => {
    expect(invoicePrefixFor({ ...base, invoiceYearBasis: 'CALENDAR' }, new Date(2026, 1, 10))).toBe('INV-2026-');
  });

  it('uses the financial year that contains the date', () => {
    const fy = { ...base, invoiceYearBasis: 'FINANCIAL' } as const;
    expect(invoicePrefixFor(fy, new Date(2027, 1, 10))).toBe('INV-2026-27-');
    expect(invoicePrefixFor(fy, new Date(2026, 3, 1))).toBe('INV-2026-27-');
    expect(invoicePrefixFor(fy, new Date(2026, 2, 31))).toBe('INV-2025-26-');
  });

  it('uses the company prefix', () => {
    expect(
      invoicePrefixFor({ ...base, invoicePrefix: 'ACME', invoiceYearBasis: 'CALENDAR' }, new Date(2026, 5, 1)),
    ).toBe('ACME-2026-');
  });
});
