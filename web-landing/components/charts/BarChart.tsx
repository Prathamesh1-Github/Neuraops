"use client";

import { useRef, useState } from "react";
import { linear, niceTicks } from "./scale";
import { useWidth } from "./useWidth";
import { CHART, type ChartTheme } from "./theme";
import type { Series } from "./LineChart";
import { cn } from "@/lib/utils/cn";

type Props = {
  title: string;
  labels: string[];
  series: Series[];
  /** grouped: series side by side. diverging: series[0] above zero, series[1] below. */
  mode?: "grouped" | "diverging";
  format: (v: number) => string;
  theme?: ChartTheme;
  height?: number;
  className?: string;
};

/** Bar with a 4px rounded data-end and a square end on the baseline. */
function barPath(x: number, y0: number, y1: number, w: number) {
  const up = y1 < y0;
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (h < 0.5) return "";
  if (up) {
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

export function BarChart({ title, labels, series, mode = "grouped", format, theme = "light", height = 220, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hover, setHover] = useState<number | null>(null);
  const t = CHART[theme];

  const diverging = mode === "diverging";
  const values = series.flatMap((s, si) => s.values.map((v) => (diverging && si === 1 ? -v : v)));
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const ticks = niceTicks(lo, hi, diverging ? 4 : 4);
  const yMin = Math.min(lo, ticks[0]);
  const yMax = Math.max(hi, ticks[ticks.length - 1]);

  const m = { top: 12, right: 8, bottom: 26, left: 44 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const y = linear([yMin, yMax], [ih, 0]);
  const band = iw / labels.length;
  const groupW = Math.min(band * 0.64, diverging ? 22 : 18 * series.length + 2);
  const per = diverging ? groupW : (groupW - (series.length - 1) * 2) / series.length;
  const labelEvery = Math.ceil(labels.length / Math.max(2, Math.floor(iw / 44)));

  return (
    <figure className={cn("relative", className)}>
      {series.length >= 2 && (
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: t.text }} aria-hidden="true">
          {series.map((s, i) => (
            <li key={s.name} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: t.series[i] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative">
        <svg width={width} height={height} className="block" aria-hidden="true">
          <g transform={`translate(${m.left},${m.top})`}>
            {ticks.map((v) => (
              <g key={v} transform={`translate(0,${y(v)})`}>
                <line x1={0} x2={iw} stroke={v === 0 ? t.axis : t.grid} />
                <text x={-10} dy="0.32em" textAnchor="end" fontSize="11" fill={t.text} className="tabular">
                  {format(Math.abs(v))}
                </text>
              </g>
            ))}
            {labels.map((l, i) => {
              const gx = i * band + (band - groupW) / 2;
              const active = hover === i;
              return (
                <g key={l + i} opacity={hover === null || active ? 1 : 0.45} style={{ transition: "opacity 200ms" }}>
                  {series.map((s, si) => {
                    const v = diverging && si === 1 ? -s.values[i] : s.values[i];
                    const bx = diverging ? gx : gx + si * (per + 2);
                    return (
                      <path
                        key={s.name}
                        data-grow
                        d={barPath(bx, y(0), y(v), per)}
                        fill={t.series[si]}
                        style={{ transformBox: "fill-box", transformOrigin: v >= 0 ? "50% 100%" : "50% 0%" }}
                      />
                    );
                  })}
                  {(i % labelEvery === 0 || i === labels.length - 1) && (
                    <text x={i * band + band / 2} y={ih + 18} textAnchor="middle" fontSize="11" fill={t.text}>
                      {l}
                    </text>
                  )}
                  <rect
                    x={i * band}
                    width={band}
                    height={ih}
                    fill="transparent"
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(null)}
                  />
                </g>
              );
            })}
          </g>
        </svg>
        {hover !== null && (
          <div
            className={cn("pointer-events-none absolute z-10 min-w-28 rounded-[3px] px-3 py-2 text-xs shadow-lg", t.tooltip)}
            style={{ left: Math.min(m.left + hover * band + band / 2 + 10, width - 150), top: m.top }}
          >
            <p className="label opacity-60">{labels[hover]}</p>
            {series.map((s, i) => (
              <p key={s.name} className="tabular mt-1 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: t.series[i] }} />
                  {s.name}
                </span>
                <span className="font-medium">{format(s.values[hover])}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            {series.map((s) => (
              <th key={s.name} scope="col">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={l + i}>
              <th scope="row">{l}</th>
              {series.map((s) => (
                <td key={s.name}>{format(s.values[i])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
