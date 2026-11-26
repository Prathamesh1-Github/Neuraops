# NeuraOps — session state (2026-11-26)

Read first on any machine: `CLAUDE.md` (hard rules), then **`SESSION_HANDOFF.md`** (full handoff), then `Memory.md`.

## Where things stand

- **NeuraOps:** a multi-tenant ERP for plastics injection-moulding plants.
  - `Backend/`: NestJS 11 + Prisma 7 + PostgreSQL with row-level security.
  - `Frontend/`: React + Vite + TypeScript.
- **D8, unified production recording, is complete** (slices 1–7):
  - one run entry links the machine entry (time, OEE) and the product entry (stock);
  - authorised corrections keep originals;
  - production orders, with an over-order override;
  - pilot readiness checks, a Production Manager / Company Admin sign-off, and the Super Admin's move to unified;
  - unified mode closes the old entries for machine-made products.

  Tests: unit 256, e2e 319, browser walkthrough 95/95.
- **Branch** `feature/operations-intelligence`: pushed to `origin` 2026-11-26, **not merged**.
- **Dev DB `neuraops`: untouched** (13 migrations, 7 D8 migrations pending).
  - **Stage A** (migrate, link Shivneri, pilot) waits for the owner's explicit approval: `docs/D8_STAGE_A_PREFLIGHT.md`.
  - **Stage B** (unified) is gated behind 10 pilot production days, every check passing, a sign-off and a separate approval.

## Next task

**Fresh 35-capability audit:**
- reassess every capability against the current code and tests;
- account for all D8 and Operations Intelligence work;
- produce an accurate roadmap without double counting.

Docs only; no code changes; do not touch `neuraops`. The full brief is in `SESSION_HANDOFF.md` › *NEXT TASK*.

## Never

- add AI attribution to commits;
- merge, or push without being asked;
- touch `neuraops` before Stage A is approved;
- start the Mould Master before the D8 rollout is accepted.
