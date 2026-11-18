import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell as BarCell, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/common/ui';
import { axisProps, ChartLegend, ChartTooltip, gridProps, SERIES } from '@/components/charts/kit';
import { shortDate } from '@/lib/format';
import { compact, formatValue } from './shared';
import type { ChartSection, Row } from './types';

const isDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const xLabel = (v: unknown) => (isDay(v) ? shortDate(`${v}T00:00:00`) : String(v ?? ''));
const SURFACE = 'hsl(var(--card))';
const MAX_SERIES = SERIES.length;

/** Chart for a report section. One y-axis always; every chart can switch to a table. */
export function ReportChart({ section }: { section: ChartSection }) {
  const [asTable, setAsTable] = useState(false);
  const series = section.series.slice(0, MAX_SERIES);
  const unit = series[0]?.unit;
  const empty = !section.data.length || section.data.every((d) => series.every((s) => d[s.key] === null || d[s.key] === 0));
  const legend = series.length >= 2 && section.chart !== 'pareto' && section.chart !== 'waterfall';

  return (
    <Panel
      title={section.title}
      description={section.description}
      actions={
        <Button variant="ghost" size="sm" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
          {asTable ? <BarChart3 className="mr-1 h-4 w-4" /> : <Table2 className="mr-1 h-4 w-4" />}
          {asTable ? 'Chart' : 'Table'}
        </Button>
      }
    >
      {empty ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No data for this chart in the selected period.</p>
      ) : asTable ? (
        <ChartTable section={section} />
      ) : (
        <>
          {legend && <ChartLegend items={series.map((s, i) => ({ label: s.label, color: SERIES[i] }))} />}
          {section.chart === 'waterfall' && <ChartLegend items={[{ label: 'Time remaining', color: SERIES[0] }, { label: 'Lost', color: SERIES[1] }]} />}
          <div className="h-64 w-full">
            <ResponsiveContainer>{renderChart(section, series, unit)}</ResponsiveContainer>
          </div>
        </>
      )}
    </Panel>
  );
}

function renderChart(section: ChartSection, series: ChartSection['series'], unit: ChartSection['series'][number]['unit']) {
  const tooltip = (
    <Tooltip
      cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }}
      content={<ChartTooltip labelFormat={xLabel} format={(v, name) => formatValue(v, series.find((s) => s.label === name)?.unit ?? unit)} />}
    />
  );
  const xAxis = <XAxis dataKey={section.x} {...axisProps} tickFormatter={xLabel} interval="preserveStartEnd" minTickGap={16} />;
  const yAxis = <YAxis {...axisProps} width={56} tickFormatter={(v: number) => compact(v, unit)} />;

  if (section.chart === 'line') {
    const last = section.data.length - 1;
    return (
      <LineChart data={section.data} margin={{ top: 8, right: 72, bottom: 0, left: 0 }}>
        <CartesianGrid {...gridProps} />
        {xAxis}
        {yAxis}
        <Tooltip cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3' }} content={<ChartTooltip labelFormat={xLabel} format={(v, name) => formatValue(v, series.find((s) => s.label === name)?.unit ?? unit)} />} />
        {series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: SURFACE, strokeWidth: 2 }} connectNulls isAnimationActive={false}>
            {series.length >= 2 && series.length <= 4 && (
              <LabelList dataKey={s.key} content={(p) => (p.index === last && p.value != null ? <text x={Number(p.x) + 6} y={Number(p.y) + 4} fontSize={11} fill="hsl(var(--muted-foreground))">{s.label}</text> : null)} />
            )}
          </Line>
        ))}
      </LineChart>
    );
  }

  if (section.chart === 'pareto') {
    // One axis: bars carry the value; the cumulative share is printed above each bar and shown in the tooltip.
    const valueKey = series[0].key;
    const cumKey = section.series[1]?.key;
    return (
      <BarChart data={section.data} margin={{ top: 20, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid {...gridProps} />
        {xAxis}
        {yAxis}
        <Tooltip
          cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                <div className="mb-1 font-medium">{xLabel(label)}</div>
                <div className="tabular-nums">{series[0].label}: {formatValue(payload[0].payload[valueKey] as number, unit)}</div>
                {cumKey && <div className="tabular-nums text-muted-foreground">Cumulative share: {formatValue(payload[0].payload[cumKey] as number, '%')}</div>}
              </div>
            ) : null
          }
        />
        <Bar dataKey={valueKey} name={series[0].label} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
          {cumKey && <LabelList dataKey={cumKey} position="top" fontSize={11} fill="hsl(var(--muted-foreground))" formatter={(v: number) => `${Math.round(v)}%`} />}
        </Bar>
      </BarChart>
    );
  }

  if (section.chart === 'waterfall') {
    // Floating bars: totals from zero, losses hanging from the running level. Totals and losses get their own slot + label.
    let level = 0;
    const data = section.data.map((d) => {
      const v = Number(d[series[0].key]) || 0;
      const kind = d.kind === 'total' ? 'total' : 'loss';
      if (kind === 'total') {
        level = v;
        return { ...d, kind, base: 0, bar: v, display: v };
      }
      level += v;
      return { ...d, kind, base: level, bar: -v, display: v };
    });
    return (
      <BarChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid {...gridProps} />
        {xAxis}
        {yAxis}
        <Tooltip
          cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                <div className="mb-1 font-medium">{String(label)}</div>
                <div className="tabular-nums">{formatValue(payload[0].payload.display as number, unit)}</div>
              </div>
            ) : null
          }
        />
        <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
        <Bar dataKey="bar" stackId="w" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>
          {data.map((d, i) => (
            <BarCell key={i} fill={d.kind === 'total' ? SERIES[0] : SERIES[1]} />
          ))}
          <LabelList dataKey="display" position="top" fontSize={11} fill="hsl(var(--muted-foreground))" formatter={(v: number) => compact(v, unit)} />
        </Bar>
      </BarChart>
    );
  }

  const stacked = section.chart === 'stacked-bar';
  return (
    <BarChart data={section.data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="20%">
      <CartesianGrid {...gridProps} />
      {xAxis}
      {yAxis}
      {tooltip}
      {series.map((s, i) => (
        <Bar
          key={s.key}
          dataKey={s.key}
          name={s.label}
          fill={SERIES[i]}
          stackId={stacked ? 'a' : undefined}
          stroke={stacked ? SURFACE : undefined}
          strokeWidth={stacked ? 2 : 0}
          radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
          maxBarSize={stacked ? 36 : 24}
          isAnimationActive={false}
        />
      ))}
    </BarChart>
  );
}

function ChartTable({ section }: { section: ChartSection }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5 pr-4 font-medium">{section.x === 'date' ? 'Date' : 'Category'}</th>
            {section.series.map((s) => (
              <th key={s.key} className="py-1.5 pr-4 text-right font-medium">{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {section.data.map((d: Row, i) => (
            <tr key={i} className="border-t">
              <td className="py-1.5 pr-4">{xLabel(d[section.x])}</td>
              {section.series.map((s) => (
                <td key={s.key} className="py-1.5 pr-4 text-right tabular-nums">{formatValue(d[s.key], s.unit)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
