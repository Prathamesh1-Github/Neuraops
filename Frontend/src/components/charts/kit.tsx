import type { ReactNode } from 'react';
import type { TooltipProps } from 'recharts';

/** Categorical slots in fixed order (validated palette, see index.css). Never cycled. */
export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'] as const;

/** Recessive axes and grid. */
export const axisProps = {
  tick: { fill: 'hsl(var(--muted-foreground))', fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: 'hsl(var(--border))' },
} as const;

export const gridProps = { stroke: 'hsl(var(--border))', strokeDasharray: '0', vertical: false } as const;

/** Tooltip that wears text tokens; the colored swatch carries series identity. */
export function ChartTooltip({ active, payload, label, format, labelFormat }: TooltipProps<number, string> & {
  format?: (v: number, name: string) => ReactNode;
  labelFormat?: (l: string) => ReactNode;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      {label !== undefined && <div className="mb-1 font-medium text-foreground">{labelFormat ? labelFormat(String(label)) : label}</div>}
      <div className="space-y-0.5">
        {payload.map((p) => (
          <div key={String(p.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="font-medium tabular-nums text-foreground">{format ? format(Number(p.value), String(p.name)) : p.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Legend row above a chart (identity is never colour-alone: names sit next to swatches). */
export function ChartLegend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.dashed ? (
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}
