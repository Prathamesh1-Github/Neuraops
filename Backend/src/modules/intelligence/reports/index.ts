import { periodOf } from '../../../common/utils/dates';
import { REPORT_BY_KEY, type ReportDefinition } from '../catalog/report-catalog';
import { ReportBuilder } from '../engine/builder';
import type { Dataset, ReportContext } from '../engine/dataset';
import { round } from '../engine/stats';
import type { KpiValue } from '../engine/types';
import { customerProfitability, productCostSheet, productProfitability } from './costing';
import { inventoryAgeing, inventoryValuation, materialConsumption, replenishment } from './inventory';
import { procurementSpend, purchasePriceVariance, supplierScorecard } from './procurement';
import {
  downtimeAnalysis,
  machinePerformance,
  productionAchievement,
  productionEfficiency,
  productionLosses,
  shiftPerformance,
  productionOrderProgress,
} from './production';
import { capacityAnalysis, costLeakage, inventoryOptimisation, materialRequirements } from './planning';
import { qualityPerformance } from './quality';
import { orderFulfilment, salesPerformance } from './sales';

export type ReportFn = (ds: Dataset, b: ReportBuilder) => void;

/** Whether the caller may open a report: every source module's view permission, plus financial when needed. */
export function canOpen(def: ReportDefinition, ctx: Pick<ReportContext, 'can' | 'financial'>): boolean {
  return def.implemented && def.requires.every((p) => ctx.can(p)) && (!def.financial || ctx.financial);
}

/** A1 — composed from the other reports, block by block, only where the caller has access. */
const BLOCKS: Array<{ domain: string; report: string; kpis: string[] }> = [
  { domain: 'Production', report: 'production-achievement', kpis: ['prod.total_units', 'prod.good_units'] },
  { domain: 'Production', report: 'machine-performance', kpis: ['oee.oee', 'machine.utilization'] },
  { domain: 'Production', report: 'downtime-analysis', kpis: ['time.downtime_hours'] },
  {
    domain: 'Quality',
    report: 'quality-performance',
    kpis: ['quality.scrap_rate', 'quality.fpy', 'quality.claims_value'],
  },
  { domain: 'Materials', report: 'material-consumption', kpis: ['mat.consumption_value', 'mat.variance_value'] },
  {
    domain: 'Inventory',
    report: 'inventory-valuation',
    kpis: ['inv.material_value', 'inv.fg_value', 'inv.below_reorder'],
  },
  { domain: 'Inventory', report: 'replenishment', kpis: ['inv.needs_order'] },
  { domain: 'Procurement', report: 'procurement-spend', kpis: ['proc.spend'] },
  { domain: 'Sales', report: 'sales-performance', kpis: ['sales.revenue', 'sales.orders_received'] },
  { domain: 'Profitability', report: 'product-profitability', kpis: ['profit.contribution', 'profit.margin'] },
  { domain: 'Delivery', report: 'order-fulfilment', kpis: ['fulfil.otd_orders', 'fulfil.delayed_orders'] },
  { domain: 'Energy', report: 'machine-performance', kpis: ['energy.estimated_kwh'] },
];

function executiveOverview(ds: Dataset, b: ReportBuilder): void {
  const ctx: ReportContext = { ...b.ctx, filters: {} };
  const cache = new Map<string, ReportBuilder>();
  const skipped = new Set<string>();
  const health: Array<{ domain: string; k: KpiValue }> = [];
  for (const block of BLOCKS) {
    const def = REPORT_BY_KEY.get(block.report)!;
    if (!canOpen(def, ctx)) {
      skipped.add(block.domain);
      continue;
    }
    let sub = cache.get(block.report);
    if (!sub) {
      sub = new ReportBuilder(def, ctx);
      BUILDERS[block.report](ds, sub);
      cache.set(block.report, sub);
    }
    for (const id of block.kpis) {
      const k = sub.kpis.find((x) => x.id === id);
      if (!k) continue;
      b.kpi(k);
      health.push({ domain: block.domain, k });
    }
  }
  b.table(
    'health',
    'Factory health',
    [
      { key: 'domain', label: 'Area' },
      { key: 'kpi', label: 'KPI' },
      { key: 'value', label: 'This period' },
      { key: 'previous', label: 'Comparison' },
      { key: 'change', label: 'Change' },
      { key: 'trend', label: 'Trend' },
      { key: 'status', label: 'Against target' },
      { key: 'basis', label: 'Basis' },
    ],
    health.map(({ domain, k }) => ({
      domain,
      kpi: k.name,
      value: k.value,
      previous: k.previous,
      change: k.change === null ? null : `${k.change > 0 ? '+' : ''}${k.change}${k.changeUnit === 'pp' ? ' pp' : '%'}`,
      trend: k.trend,
      status: k.status,
      basis: k.basis,
      unit: k.unit,
    })),
  );

  const exceptions = [...cache.entries()].flatMap(([key, sub]) =>
    sub.findings
      .filter((f) => f.severity !== 'info')
      .map((f) => ({ ...f, title: `${REPORT_BY_KEY.get(key)!.title}: ${f.title}` })),
  );
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  const seen = new Set<string>();
  for (const f of exceptions.sort((a, z) => rank[a.severity] - rank[z.severity])) {
    if (seen.has(f.title)) continue;
    seen.add(f.title);
    b.finding(f);
    if (seen.size >= 12) break;
  }

  if (ctx.can('finance.view') && ctx.financial) {
    const first = periodOf(ctx.from);
    const last = periodOf(new Date(ctx.toExcl.getTime() - 1));
    const months = ds.finances
      .filter((f) => f.period >= first && f.period <= last)
      .sort((a, z) => a.period.localeCompare(z.period));
    if (months.length) {
      b.table(
        'finance',
        'Monthly finance (as entered)',
        [
          { key: 'period', label: 'Month' },
          { key: 'revenue', label: 'Revenue', unit: 'INR' },
          { key: 'cogs', label: 'Cost of goods sold', unit: 'INR' },
          { key: 'grossProfit', label: 'Gross profit', unit: 'INR' },
          { key: 'margin', label: 'Gross margin', unit: '%' },
        ],
        months.map((m) => ({
          period: m.period,
          revenue: m.revenue,
          cogs: m.costOfGoodsSold,
          grossProfit: m.grossProfit,
          margin: m.revenue ? round((m.grossProfit / m.revenue) * 100, 2) : null,
        })),
        'Monthly figures from Finance & P&L; months only partly inside the period are shown whole.',
      );
      b.used('finance months', months.length);
    } else {
      b.note('No monthly finance records overlap the period, so gross profit is not shown.');
    }
  }
  if (skipped.size) b.note(`Not shown for your role: ${[...skipped].join(', ')}.`);
  b.used('report blocks', cache.size);
  b.method(
    'Each KPI comes from the named report with the same period and comparison; see those reports for formulas and drill-down.',
  );
}

export const BUILDERS: Record<string, ReportFn> = {
  'executive-overview': executiveOverview,
  'production-achievement': productionAchievement,
  'production-order-progress': productionOrderProgress,
  'production-efficiency': productionEfficiency,
  'production-losses': productionLosses,
  'machine-performance': machinePerformance,
  'downtime-analysis': downtimeAnalysis,
  'shift-performance': shiftPerformance,
  'quality-performance': qualityPerformance,
  'inventory-valuation': inventoryValuation,
  'material-consumption': materialConsumption,
  'inventory-ageing': inventoryAgeing,
  replenishment,
  'procurement-spend': procurementSpend,
  'supplier-scorecard': supplierScorecard,
  'purchase-price-variance': purchasePriceVariance,
  'product-cost-sheet': productCostSheet,
  'product-profitability': productProfitability,
  'customer-profitability': customerProfitability,
  'sales-performance': salesPerformance,
  'order-fulfilment': orderFulfilment,
  'capacity-analysis': capacityAnalysis,
  'material-requirements': materialRequirements,
  'inventory-optimisation': inventoryOptimisation,
  'cost-leakage': costLeakage,
};

export function runReport(def: ReportDefinition, ds: Dataset, ctx: ReportContext) {
  const b = new ReportBuilder(def, ctx);
  BUILDERS[def.key](ds, b);
  return b.build();
}
