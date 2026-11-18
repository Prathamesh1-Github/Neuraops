import { dayKey, addDays } from '../../../common/utils/dates';
import type { ReportDefinition } from '../catalog/report-catalog';
import type { ReportContext } from './dataset';
import type { ChartSection, Column, Completeness, Finding, KpiValue, ReportResult, Row, Section } from './types';

/** Collects the parts of a report and assembles the final, uniform result. */
export class ReportBuilder {
  readonly kpis: KpiValue[] = [];
  readonly sections: Section[] = [];
  readonly findings: Finding[] = [];
  readonly notes: string[] = [];
  readonly missing = new Set<string>();
  readonly methodology: string[] = [];
  readonly records: Record<string, number> = {};
  private insufficient = false;

  constructor(
    readonly def: ReportDefinition,
    readonly ctx: ReportContext,
  ) {
    def.missingInputs.forEach((m) => this.missing.add(m));
  }

  kpi(...values: KpiValue[]): this {
    this.kpis.push(...values);
    return this;
  }

  table(id: string, title: string, columns: Column[], rows: Row[], description?: string): this {
    this.sections.push({ kind: 'table', id, title, columns, rows, ...(description ? { description } : {}) });
    return this;
  }

  chart(c: Omit<ChartSection, 'kind'>): this {
    this.sections.push({ kind: 'chart', ...c });
    return this;
  }

  finding(f: Finding): this {
    this.findings.push(f);
    return this;
  }

  note(...n: string[]): this {
    this.notes.push(...n);
    return this;
  }

  method(...m: string[]): this {
    this.methodology.push(...m);
    return this;
  }

  used(name: string, count: number): this {
    this.records[name] = count;
    return this;
  }

  /** No data in the period: the report says so instead of showing zeros. */
  noData(what: string): this {
    this.insufficient = true;
    this.notes.push(`No ${what} in the selected period.`);
    return this;
  }

  build(): ReportResult {
    const { ctx, def } = this;
    const completeness: Completeness = {
      status: this.insufficient
        ? 'insufficient'
        : def.availability === 'now' && !this.notes.length
          ? 'complete'
          : 'partial',
      notes: [...def.limits, ...this.notes],
      missingInputs: [...this.missing],
      recordsUsed: this.records,
    };
    const rank = { critical: 0, warning: 1, info: 2 } as const;
    return {
      key: def.key,
      catalogId: [def.id, ...(def.covers ?? [])].join(' · '),
      title: def.title,
      section: def.section,
      objective: def.objective,
      period: { from: dayKey(ctx.from), to: dayKey(addDays(ctx.toExcl, -1)), days: ctx.days },
      comparison:
        ctx.prevFrom && ctx.prevToExcl
          ? { from: dayKey(ctx.prevFrom), to: dayKey(addDays(ctx.prevToExcl, -1)), label: ctx.compareLabel ?? '' }
          : null,
      generatedAt: new Date().toISOString(),
      filters: Object.fromEntries(Object.entries(ctx.filters).filter(([, v]) => v)),
      kpis: this.kpis,
      sections: this.sections,
      findings: [...this.findings].sort((a, b) => rank[a.severity] - rank[b.severity]),
      completeness,
      methodology: this.methodology,
    };
  }
}
