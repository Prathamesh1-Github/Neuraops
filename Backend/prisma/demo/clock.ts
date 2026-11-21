/**
 * Virtual clock for the demo environment. Import it FIRST (before Prisma or any service): it replaces the
 * global Date so that `new Date()` / `Date.now()` return the simulated moment. Prisma fills
 * `@default(now())` columns in the client, so every row, audit record and stock movement gets the
 * timestamp of the simulated business event instead of the moment the script ran.
 *
 * Time keeps flowing from the moment set (real elapsed time is added), so records written one after
 * another keep their order.
 */
const RealDate = Date;
let offset = 0;

/** The real time when the script started. Simulated events must never be later than this. */
export const REAL_START = RealDate.now();

class VirtualDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...(args as [string]));
  }

  static override now(): number {
    return RealDate.now() + offset;
  }
}

globalThis.Date = VirtualDate as unknown as DateConstructor;

/** Move the clock to `at`. */
export function setClock(at: Date): void {
  offset = at.getTime() - RealDate.now();
}

/** Back to real time. */
export function realClock(): void {
  offset = 0;
}

/** True when `at` is in the real past (events after the script started are not simulated). */
export function isPast(at: Date): boolean {
  return at.getTime() < REAL_START;
}
