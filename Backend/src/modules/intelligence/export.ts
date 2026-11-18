import { KPI_BY_ID } from './catalog/kpi-registry';
import type { Cell, ReportResult } from './engine/types';

const esc = (v: Cell | undefined): string => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells: Array<Cell | undefined>) => cells.map(esc).join(',');

/**
 * CSV export of a report: header block (company, period, generation time, filters, completeness),
 * KPIs with definitions, every table and chart dataset, findings and methodology. Text cells that
 * start with = + − @ are prefixed with ' so spreadsheet apps never evaluate them as formulas.
 */
export function reportToCsv(r: ReportResult, companyName: string): string {
  const out: string[] = [];
  out.push(line(['Report', r.title]), line(['Catalogue', r.catalogId]), line(['Company', companyName]));
  out.push(line(['Period', `${r.period.from} to ${r.period.to}`]));
  if (r.comparison)
    out.push(line(['Compared with', `${r.comparison.label}: ${r.comparison.from} to ${r.comparison.to}`]));
  out.push(line(['Generated', r.generatedAt]));
  out.push(
    line([
      'Filters',
      Object.entries(r.filters)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ') || 'None',
    ]),
  );
  out.push(line(['Data completeness', r.completeness.status]));
  for (const n of r.completeness.notes) out.push(line(['Note', n]));
  for (const m of r.completeness.missingInputs) out.push(line(['Missing input', m]));
  out.push('');

  out.push(line(['KPIs']));
  out.push(
    line([
      'KPI',
      'Value',
      'Unit',
      'Comparison',
      'Change',
      'Change unit',
      'Trend',
      'Status',
      'Target',
      'Basis',
      'Formula',
      'Definition version',
    ]),
  );
  for (const k of r.kpis) {
    const d = KPI_BY_ID.get(k.id);
    out.push(
      line([
        k.name,
        k.value,
        k.unit,
        k.previous,
        k.change,
        k.changeUnit,
        k.trend,
        k.status,
        k.target,
        k.basis,
        d?.formula,
        d?.version,
      ]),
    );
  }
  out.push('');

  for (const s of r.sections) {
    out.push(line([s.title]));
    if (s.kind === 'table') {
      out.push(
        line(
          s.columns.map((c) =>
            c.unit && c.unit !== 'text' ? `${c.label} (${c.unit}${c.basis ? `, ${c.basis}` : ''})` : c.label,
          ),
        ),
      );
      for (const row of s.rows) out.push(line(s.columns.map((c) => row[c.key])));
    } else {
      out.push(line([s.x, ...s.series.map((x) => (x.unit ? `${x.label} (${x.unit})` : x.label))]));
      for (const row of s.data) out.push(line([row[s.x], ...s.series.map((x) => row[x.key])]));
    }
    out.push('');
  }

  out.push(line(['Findings']));
  out.push(line(['Severity', 'Title', 'Observation', 'Nature', 'Basis', 'Evidence', 'Recommendation']));
  for (const f of r.findings)
    out.push(line([f.severity, f.title, f.observation, f.nature, f.basis, f.evidence.join(' | '), f.recommendation]));
  out.push('');
  out.push(line(['Methodology']));
  for (const m of r.methodology) out.push(line([m]));
  return '﻿' + out.join('\r\n') + '\r\n';
}
