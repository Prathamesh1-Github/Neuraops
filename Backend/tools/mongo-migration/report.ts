import type { MigrationResult } from './migrate';
import type { VerificationResult } from './verify';

export interface ReportMeta {
  startedAt: Date;
  finishedAt: Date;
  source: string;
  target: string;
  dryRun: boolean;
  batchSize: number;
}

const yes = (ok: boolean) => (ok ? '✅' : '❌');
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
const esc = (s: unknown) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderReport(
  meta: ReportMeta,
  result: MigrationResult,
  verification: VerificationResult | null,
): string {
  const out: string[] = [];
  const failed = result.failures.length;
  const status = meta.dryRun
    ? 'DRY RUN — nothing was written'
    : verification?.passed
      ? 'PASSED — all records migrated and verified'
      : verification
        ? 'NOT PASSED — see the sections below'
        : 'NOT VERIFIED — verification was skipped';

  out.push('# MongoDB → PostgreSQL Migration Report', '');
  out.push(`**Status: ${status}**`, '');
  out.push('| | |', '|---|---|');
  out.push(`| Source (MongoDB) | \`${meta.source}\` (read-only; not modified) |`);
  out.push(`| Target (PostgreSQL) | \`${meta.target}\` |`);
  out.push(`| Started | ${meta.startedAt.toISOString()} |`);
  out.push(`| Finished | ${meta.finishedAt.toISOString()} |`);
  out.push(
    `| Run id | ${result.runId ?? '—'} (table \`data_migration_runs\`; failures in \`data_migration_failures\`) |`,
  );
  out.push(`| Batch size | ${meta.batchSize} (one transaction per batch; failing documents retried individually) |`);
  out.push(`| Failed documents | ${failed} |`);
  out.push(`| Data warnings | ${result.warnings.length} |`, '');

  out.push('## 1. Collection-by-collection statistics', '');
  out.push(
    'Steps run in foreign-key order. Collections with embedded lists that reference other collections are migrated in two passes (parent rows first, lines after the referenced rows exist).',
    '',
  );
  out.push(
    '| Step | Source collection | Target table(s) | Discovered | Migrated | Failed |',
    '|---|---|---|---:|---:|---:|',
  );
  for (const s of result.steps)
    out.push(`| ${s.step} | ${s.collection} | ${s.target} | ${s.discovered} | ${s.migrated} | ${s.failed} |`);
  out.push('');

  if (verification) {
    out.push('## 2. Record-level verification', '');
    out.push(
      'Every migrated row is compared field-by-field with its source document (enum labels, dates, numbers, references), and every embedded list length with its child-row count.',
      '',
    );
    out.push(
      '| Collection | Source docs | Rows in PostgreSQL | Missing | Field mismatches | Child-count mismatches | Rows not from source | OK |',
      '|---|---:|---:|---:|---:|---:|---:|:-:|',
    );
    for (const v of verification.collections) {
      const unexplained = v.childMismatches.filter((c) => !c.explained).length;
      const ok = v.missing.length === 0 && v.fieldMismatches.length === 0 && unexplained === 0;
      out.push(
        `| ${v.collection} | ${v.source} | ${v.target} | ${v.missing.length} | ${v.fieldMismatches.length} | ${v.childMismatches.length}${v.childMismatches.length ? ` (${v.childMismatches.length - unexplained} explained by warnings)` : ''} | ${v.extraInTarget} | ${yes(ok)} |`,
      );
    }
    out.push('');
    const mismatches = verification.collections.flatMap((v) =>
      v.fieldMismatches.slice(0, 20).map((m) => ({ ...m, collection: v.collection })),
    );
    if (mismatches.length) {
      out.push(
        '### Field mismatches (first 20 per collection)',
        '',
        '| Collection | Id | Field | Source | Target |',
        '|---|---|---|---|---|',
      );
      for (const m of mismatches)
        out.push(`| ${m.collection} | ${m.id} | ${m.field} | ${esc(m.source)} | ${esc(m.target)} |`);
      out.push('');
    }
    const childIssues = verification.collections.flatMap((v) =>
      v.childMismatches.map((m) => ({ ...m, collection: v.collection })),
    );
    if (childIssues.length) {
      out.push(
        '### Child-count mismatches',
        '',
        '| Collection | Id | List | Source | Target | Explained by warning |',
        '|---|---|---|---:|---:|:-:|',
      );
      for (const m of childIssues)
        out.push(`| ${m.collection} | ${m.id} | ${m.child} | ${m.source} | ${m.target} | ${yes(m.explained)} |`);
      out.push('');
    }

    out.push('## 3. Relationship validation', '');
    out.push(
      'Foreign keys, unique constraints and NOT NULL rules are enforced by PostgreSQL, so an orphaned or duplicate row cannot be stored (a violation fails that document and is listed in §5). Cyclic references that MongoDB stored on both sides are stored once in PostgreSQL; they are checked here against the source:',
      '',
    );
    out.push('| Check | Checked | Problems | OK |', '|---|---:|---:|:-:|');
    for (const r of verification.relationships)
      out.push(`| ${r.check} | ${r.checked} | ${r.problems.length} | ${yes(r.problems.length === 0)} |`);
    for (const r of verification.relationships) for (const p of r.problems.slice(0, 20)) out.push(`- ${r.check}: ${p}`);
    out.push('');

    out.push('## 4. Business totals (computed independently in each database)', '');
    out.push('| Metric | MongoDB | PostgreSQL | OK |', '|---|---:|---:|:-:|');
    for (const t of verification.totals)
      out.push(`| ${t.metric} | ${fmt(t.source)} | ${fmt(t.target)} | ${yes(t.ok)} |`);
    out.push('');
  } else {
    out.push('## 2–4. Verification', '', '**NOT VERIFIED** — verification was skipped for this run.', '');
  }

  out.push('## 5. Failed documents', '');
  if (!failed) out.push('None.', '');
  else {
    out.push(
      'Each failed document is stored in full in `data_migration_failures` for inspection and re-run.',
      '',
      '| Step | Collection | Id | Reason |',
      '|---|---|---|---|',
    );
    for (const f of result.failures) out.push(`| ${f.step} | ${f.collection} | ${f.legacyId} | ${esc(f.reason)} |`);
    out.push('');
  }

  out.push('## 6. Data warnings (records migrated with a correction)', '');
  if (!result.warnings.length) out.push('None — no dangling references were found in the source data.', '');
  else {
    out.push('| Collection | Id | Issue |', '|---|---|---|');
    for (const w of result.warnings)
      out.push(
        `| ${w.collection} | ${w.legacyId} | ${esc(w.message)}${w.data ? ` — data: \`${esc(JSON.stringify(w.data))}\`` : ''} |`,
      );
    out.push('');
  }

  out.push('## 7. Collections not used by the application (archived)', '');
  out.push(
    'These collections have no model or code reference in the current application. Their documents are copied verbatim (Extended JSON) into `legacy_documents` so nothing from the source database is lost.',
    '',
  );
  out.push('| Collection | Documents | Archived | OK |', '|---|---:|---:|:-:|');
  for (const a of result.archived)
    out.push(`| ${a.collection} | ${a.discovered} | ${a.archived} | ${yes(a.discovered === a.archived)} |`);
  out.push('');

  out.push('## 8. Remaining manual actions', '');
  out.push(
    '- Keep the MongoDB database untouched as the fallback until the new API has passed acceptance testing against this data. The tool only reads from it.',
  );
  out.push(
    '- Production cut-over is **not** performed by this tool: stop writes to the legacy API, run `npm run migrate:mongo` once more (idempotent — it re-syncs every record), check this report shows PASSED, then switch the frontend to the new API.',
  );
  if (result.archived.some((a) => a.collection === 'companies' && a.discovered > 0)) {
    out.push(
      '- `companies` (archived) contains a `password` field from an earlier registration feature. It is not exposed by any endpoint. Decide whether to keep or purge `legacy_documents` rows for this collection.',
    );
  }
  if (failed)
    out.push('- Resolve the failed documents in §5 (fix the source data or the mapping) and re-run the tool.');
  if (result.warnings.length) out.push('- Review the warnings in §6; the original lines are included above.');
  out.push('');
  return out.join('\n');
}
