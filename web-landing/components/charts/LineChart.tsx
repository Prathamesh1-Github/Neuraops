"use client";

import { useId, useRef, useState } from "react";
import { linear, niceTicks } from "./scale";
import { useWidth } from "./useWidth";
import { CHART, type ChartTheme } from "./theme";
import { cn } from "@/lib/utils/cn";

export type Series = { name: string; values: number[] };

type Props = {
  title: string;
  labels: string[];
  series: Series[];
  domain?: [number, number];
  format: (v: number) => string;
  theme?: ChartTheme;
  height?: number;
  area?: boolean;
  reference?: { value: number; label: string };
  className?: string;
};

/** Thin-line chart with a crosshair tooltip, direct end labels and an SR table. */
export function LineChart({
  title,
  labels,
  series,
  domain,
  format,
  theme = "light",
  height = 220,
  area = false,
  reference,
  className,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, "");
  const t = CHART[theme];

  const all = series.flatMap((s) => s.values).concat(reference ? [reference.value] : []);
  const lo = domain?.[0] ?? Math.min(...all);
  const hi = domain?.[1] ?? Math.max(...all);
  const ticks = niceTicks(lo, hi, 4);
  const yMin = Math.min(lo, ticks[0]);
  const yMax = Math.max(hi, ticks[ticks.length - 1]);

  const direct = series.length >= 2 && series.length <= 4;
  const m = { top: 12, right: direct ? 64 : 12, bottom: 26, left: 44 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const x = linear([0, labels.length - 1], [0, iw]);
  const y = linear([yMin, yMax], [ih, 0]);

  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const labelEvery = Math.ceil(labels.length / Math.max(2, Math.floor(iw / 56)));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (labels.length - 1));
    setHover(Math.max(0, Math.min(labels.length - 1, i)));
  };

  return (
    <figure className={cn("relative", className)}>
      {series.length >= 2 && (
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: t.text }} aria-hidden="true">
          {series.map((s, i) => (
            <li key={s.name} className="flex items-center gap-2">
              <span className="h-0.5 w-4 rounded-full" style={{ background: t.series[i] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative">
        <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
          <defs>
            {series.map((_, i) => (
              <linearGradient key={i} id={`${uid}-a${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={t.series[i]} stopOpacity="0.18" />
                <stop offset="1" stopColor={t.series[i]} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          <g transform={`translate(${m.left},${m.top})`}>
            {ticks.map((v) => (
              <g key={v} transform={`translate(0,${y(v)})`}>
                <line x1={0} x2={iw} stroke={t.grid} />
                <text x={-10} dy="0.32em" textAnchor="end" fontSize="11" fill={t.text} className="tabular">
                  {format(v)}
                </text>
              </g>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke={t.axis} />
            {labels.map((l, i) =>
              i % labelEvery === 0 || i === labels.length - 1 ? (
                <text key={l + i} x={x(i)} y={ih + 18} textAnchor="middle" fontSize="11" fill={t.text}>
                  {l}
                </text>
              ) : null,
            )}
            {reference && (
              <g transform={`translate(0,${y(reference.value)})`}>
                <line x1={0} x2={iw} stroke={t.reference} strokeDasharray="3 4" />
                <text x={4} y={-6} fontSize="10.5" fill={t.text} className="label">
                  {reference.label}
                </text>
              </g>
            )}
            {series.map((s, i) => (
              <g key={s.name}>
                {area && (
                  <path
                    data-fade
                    d={`${path(s.values)}L${x(s.values.length - 1)},${ih}L0,${ih}Z`}
                    fill={`url(#${uid}-a${i})`}
                  />
                )}
                <path
                  data-draw
                  d={path(s.values)}
                  fill="none"
                  stroke={t.series[i]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="1"
                />
                <circle
                  data-fade
                  cx={x(s.values.length - 1)}
                  cy={y(s.values[s.values.length - 1])}
                  r={4}
                  fill={t.series[i]}
                  stroke={t.surface}
                  strokeWidth={2}
                />
                {direct && (
                  <text
                    data-fade
                    x={x(s.values.length - 1) + 10}
                    y={y(s.values[s.values.length - 1])}
                    dy="0.32em"
                    fontSize="11"
                    fill={t.ink}
                  >
                    {s.name}
                  </text>
                )}
              </g>
            ))}
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={0} y2={ih} stroke={t.axis} />
                {series.map((s, i) => (
                  <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={t.series[i]} stroke={t.surface} strokeWidth={2} />
                ))}
              </g>
            )}
            <rect
              width={Math.max(iw, 0)}
              height={ih}
              fill="transparent"
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
            />
          </g>
        </svg>
        {hover !== null && (
          <div
            className={cn("pointer-events-none absolute z-10 min-w-28 rounded-[3px] px-3 py-2 text-xs shadow-lg", t.tooltip)}
            style={{
              left: Math.min(m.left + x(hover) + 12, width - 140),
              top: m.top,
            }}
          >
            <p className="label opacity-60">{labels[hover]}</p>
            {series.map((s, i) => (
              <p key={s.name} className="tabular mt-1 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: t.series[i] }} />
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
