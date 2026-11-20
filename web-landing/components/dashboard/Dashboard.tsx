"use client";

import {
  Bell,
  BookOpenText,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardList,
  Cog,
  LayoutDashboard,
  ReceiptIndianRupee,
  ScanSearch,
  Search,
  Settings,
  Truck,
  Warehouse,
} from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { LineChart } from "@/components/charts/LineChart";
import { BarChart } from "@/components/charts/BarChart";
import { cn } from "@/lib/utils/cn";

/* ------------------------------------------------------------------ */
/* Sample data. Illustrative only: not customer results.               */
/* ------------------------------------------------------------------ */
const DAYS = ["5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18"];
const PREFORMS = [38.2, 40.1, 39.4, 41.8, 36.9, 42.6, 43.1, 41.2, 44.0, 43.4, 45.2, 44.1, 46.3, 45.8];
const CLOSURES = [21.4, 22.0, 20.8, 23.1, 22.6, 23.9, 22.2, 24.4, 24.0, 25.1, 24.6, 25.8, 25.2, 26.4];

const MACHINES = [
  { id: "M-01", product: "28 mm PCO preform 19 g", status: "run", oee: 88.2, out: "1,412" },
  { id: "M-02", product: "38 mm 3-start cap", status: "run", oee: 86.5, out: "2,980" },
  { id: "M-03", product: "500 ml PET preform 24 g", status: "run", oee: 81.9, out: "1,236" },
  { id: "M-04", product: "28 mm PCO preform 19 g", status: "run", oee: 84.6, out: "4,160" },
  { id: "M-05", product: "Flip-top closure 24/410", status: "change", oee: 62.4, out: "604" },
  { id: "M-06", product: "1 L PET preform 38 g", status: "run", oee: 79.8, out: "888" },
] as const;

const STOCK = [
  { name: "PET resin (bottle grade)", qty: "8.4 t", pct: 70, reorder: 41 },
  { name: "HDPE (closures)", qty: "2.1 t", pct: 34, reorder: 40 },
  { name: "Blue masterbatch", qty: "180 kg", pct: 58, reorder: 25 },
  { name: "Corrugated cartons", qty: "1,240", pct: 22, reorder: 30 },
];

const ORDERS = [
  { no: "SO-2611-0142", customer: "Beverage bottler · Pune", product: "28 mm PCO preform", qty: "2,40,000", due: "19 Nov", status: "Ready" },
  { no: "SO-2611-0139", customer: "Dairy co-op · Nashik", product: "38 mm 3-start cap", qty: "1,50,000", due: "20 Nov", status: "In production" },
  { no: "SO-2611-0135", customer: "Pharma packer · Daman", product: "Flip-top 24/410", qty: "80,000", due: "22 Nov", status: "Partly delivered" },
  { no: "SO-2611-0131", customer: "Edible oil refiner · Indore", product: "1 L PET preform", qty: "60,000", due: "25 Nov", status: "In production" },
];

const WEEKS = ["W43", "W44", "W45", "W46", "W47"];
const INVOICED = [14.2, 16.8, 15.1, 18.4, 12.6];
const RECEIVED = [12.9, 13.4, 16.2, 15.0, 10.8];

const NAV = [
  { icon: LayoutDashboard, label: "Dashboard", active: true },
  { icon: ClipboardList, label: "Orders" },
  { icon: Cog, label: "Production" },
  { icon: Warehouse, label: "Inventory" },
  { icon: ScanSearch, label: "Quality" },
  { icon: Truck, label: "Dispatch" },
  { icon: ReceiptIndianRupee, label: "Invoices" },
  { icon: BookOpenText, label: "Ledgers" },
  { icon: ChartNoAxesCombined, label: "Reports" },
];

const inr = (v: number) => `₹${v.toFixed(1)} L`;

function Panel({
  title,
  meta,
  children,
  className,
  selected,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
  className?: string;
  selected?: boolean;
}) {
  return (
    <section
      data-panel
      data-selected={selected ? "true" : undefined}
      className={cn(
        "relative min-w-0 rounded-[4px] border border-white/[0.07] bg-ink-900 p-4 transition-[border-color,box-shadow] duration-700 sm:p-5",
        "hover:border-white/15",
        "data-[lit=true]:border-resin/60 data-[lit=true]:shadow-[0_0_0_1px_rgb(45_180_190/0.25),0_20px_60px_-30px_rgb(45_180_190/0.6)]",
        className,
      )}
    >
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-medium text-paper">{title}</h3>
        {meta && <p className="label truncate text-steel-500">{meta}</p>}
      </header>
      {children}
    </section>
  );
}

function Kpi({ label, value, decimals = 0, prefix = "", suffix = "", note, tone }: {
  label: string;
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  note: string;
  tone?: "ok" | "warn";
}) {
  const formatted = value.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <div data-panel className="min-w-0 rounded-[4px] border border-white/[0.07] bg-ink-900 p-4 sm:p-5">
      <p className="label text-steel-400">{label}</p>
      <p className="tabular mt-3 text-[1.625rem] font-medium leading-none tracking-[-0.03em] text-paper sm:text-[1.875rem]">
        {prefix}
        <span data-count={value} data-decimals={decimals}>
          {formatted}
        </span>
        {suffix && <span className="ml-1 text-sm font-normal text-steel-400">{suffix}</span>}
      </p>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-steel-400">
        {tone && (
          <span data-status className={cn("h-1.5 w-1.5 rounded-full", tone === "ok" ? "bg-ok" : "bg-warn")} aria-hidden="true" />
        )}
        {note}
      </p>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const map: Record<string, string> = {
    Ready: "bg-ok/12 text-ok",
    "In production": "bg-resin/15 text-resin-tint",
    "Partly delivered": "bg-warn/12 text-warn",
  };
  return <span className={cn("label whitespace-nowrap rounded-[2px] px-1.5 py-0.5 text-[10px]", map[status])}>{status}</span>;
}

export function Dashboard() {
  return (
    <div className="flex min-h-0 overflow-hidden rounded-[6px] border border-white/10 bg-ink-950 text-paper shadow-[0_60px_120px_-40px_rgb(0_0_0/0.9)]">
      {/* Sidebar */}
      <aside className="hidden w-[208px] shrink-0 flex-col border-r border-white/[0.07] bg-ink-950 p-4 lg:flex">
        <Wordmark className="px-2 text-[13px] text-paper" />
        <nav aria-label="Sample app navigation" className="mt-8">
          <ul className="space-y-0.5">
            {NAV.map(({ icon: Icon, label, active }) => (
              <li
                key={label}
                className={cn(
                  "flex items-center gap-3 rounded-[3px] px-2.5 py-2 text-[13px]",
                  active ? "bg-white/[0.06] text-paper" : "text-steel-400",
                )}
              >
                <Icon className={cn("h-4 w-4", active && "text-resin")} strokeWidth={1.6} aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto flex items-center gap-3 rounded-[3px] px-2.5 py-2 text-[13px] text-steel-400">
          <Settings className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" /> Settings
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Wordmark compact className="text-paper lg:hidden" />
            <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-paper">
              <span className="truncate">Demo workspace · Plant 1</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-steel-500" aria-hidden="true" />
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="hidden items-center gap-2 rounded-[3px] border border-white/[0.08] px-3 py-1.5 text-xs text-steel-500 md:flex">
              <Search className="h-3.5 w-3.5" aria-hidden="true" /> Search orders, products, machines
            </div>
            <p className="label hidden text-steel-400 sm:block">Shift A · 18 Nov</p>
            <Bell className="h-4 w-4 text-steel-400" aria-hidden="true" />
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-resin-deep text-[11px] font-medium">PM</span>
          </div>
        </div>

        <div className="grid gap-3 p-3 sm:gap-4 sm:p-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="label text-steel-500">Overview</p>
              <h3 className="mt-1 text-xl font-semibold tracking-[-0.02em]">Good morning. Here is the plant.</h3>
            </div>
            <span className="label hidden rounded-[2px] border border-white/10 px-2 py-1 text-steel-400 sm:inline">Sample data</span>
          </div>

          {/* KPI row */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Kpi label="Production today" value={12480} suffix="units" note="Across 12 running machines" tone="ok" />
            <Kpi label="OEE · Shift A" value={84.6} decimals={1} suffix="%" note="Target 85.0%" tone="warn" />
            <Kpi label="Receivables" value={18.4} decimals={1} prefix="₹" suffix="L" note="Invoiced and unpaid" />
            <Kpi label="Low stock" value={3} suffix="items" note="Below reorder level" tone="warn" />
          </div>

          {/* Trend + quality */}
          <div className="grid gap-3 sm:gap-4 xl:grid-cols-3">
            <Panel title="Production trend" meta="Good units · thousands · Nov" className="xl:col-span-2" selected>
              <LineChart
                theme="dark"
                title="Good units per day, thousands"
                labels={DAYS}
                series={[
                  { name: "Preforms", values: PREFORMS },
                  { name: "Closures", values: CLOSURES },
                ]}
                domain={[0, 50]}
                format={(v) => `${v.toFixed(v % 1 ? 1 : 0)}k`}
                height={210}
              />
            </Panel>
            <Panel title="Quality" meta="Shift A">
              <dl className="grid gap-4">
                {[
                  { k: "Scrap rate", v: 1.8, max: 5, note: "226 of 12,706 units" },
                  { k: "Rework", v: 0.6, max: 5, note: "76 units re-checked" },
                  { k: "First-pass yield", v: 97.6, max: 100, note: "Good, not reworked" },
                ].map((r) => (
                  <div key={r.k}>
                    <div className="flex items-baseline justify-between">
                      <dt className="text-[13px] text-steel-300">{r.k}</dt>
                      <dd className="tabular text-[15px] font-medium">
                        <span data-count={r.v} data-decimals={1}>
                          {r.v.toFixed(1)}
                        </span>
                        %
                      </dd>
                    </div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                      <div data-meter className="h-full origin-left rounded-full bg-resin" style={{ width: `${(r.v / r.max) * 100}%` }} />
                    </div>
                    <p className="mt-1.5 text-xs text-steel-500">{r.note}</p>
                  </div>
                ))}
              </dl>
            </Panel>
          </div>

          {/* Machines + inventory */}
          <div className="grid gap-3 sm:gap-4 xl:grid-cols-3">
            <Panel title="Machine performance" meta="6 of 14 machines · Shift A" className="xl:col-span-2">
              <div className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-[13px]">
                  <thead>
                    <tr className="label text-steel-500">
                      <th className="px-1 pb-2 font-normal">Machine</th>
                      <th className="px-1 pb-2 font-normal">Product</th>
                      <th className="px-1 pb-2 font-normal">Status</th>
                      <th className="px-1 pb-2 font-normal">OEE</th>
                      <th className="px-1 pb-2 text-right font-normal">Good units</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {MACHINES.map((m) => (
                      <tr key={m.id}>
                        <td className="tabular px-1 py-2.5 font-medium">{m.id}</td>
                        <td className="max-w-[200px] truncate px-1 py-2.5 text-steel-300">{m.product}</td>
                        <td className="px-1 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs text-steel-300">
                            <span
                              data-status
                              className={cn("h-1.5 w-1.5 rounded-full", m.status === "run" ? "bg-ok" : "bg-warn")}
                              aria-hidden="true"
                            />
                            {m.status === "run" ? "Running" : "Mould change"}
                          </span>
                        </td>
                        <td className="px-1 py-2.5">
                          <span className="flex items-center gap-2">
                            <span className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                              <span data-meter className="block h-full origin-left bg-resin" style={{ width: `${m.oee}%` }} />
                            </span>
                            <span className="tabular text-xs">{m.oee.toFixed(1)}%</span>
                          </span>
                        </td>
                        <td className="tabular px-1 py-2.5 text-right">{m.out}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title="Inventory status" meta="Raw & packaging">
              <ul className="grid gap-4">
                {STOCK.map((s) => (
                  <li key={s.name}>
                    <div className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="truncate text-steel-300">{s.name}</span>
                      <span className="tabular shrink-0 font-medium">{s.qty}</span>
                    </div>
                    <div className="relative mt-2 h-1 rounded-full bg-white/[0.08]" aria-hidden="true">
                      <div
                        data-meter
                        className={cn("h-full origin-left rounded-full", s.pct < s.reorder ? "bg-warn" : "bg-ok")}
                        style={{ width: `${s.pct}%` }}
                      />
                      <span className="absolute -top-1 h-3 w-px bg-paper/50" style={{ left: `${s.reorder}%` }} />
                    </div>
                    {s.pct < s.reorder && <p className="mt-1.5 text-xs text-warn">Below reorder level</p>}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          {/* Orders + finance */}
          <div className="grid gap-3 sm:gap-4 xl:grid-cols-3">
            <Panel title="Pending orders" meta="Due this week" className="xl:col-span-2">
              <div className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-[13px]">
                  <thead>
                    <tr className="label text-steel-500">
                      <th className="px-1 pb-2 font-normal">Order</th>
                      <th className="px-1 pb-2 font-normal">Customer</th>
                      <th className="px-1 pb-2 font-normal">Product</th>
                      <th className="px-1 pb-2 text-right font-normal">Qty</th>
                      <th className="px-1 pb-2 font-normal">Due</th>
                      <th className="px-1 pb-2 font-normal">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {ORDERS.map((o) => (
                      <tr key={o.no}>
                        <td className="tabular whitespace-nowrap px-1 py-2.5 font-medium">{o.no}</td>
                        <td className="max-w-[170px] truncate px-1 py-2.5 text-steel-300">{o.customer}</td>
                        <td className="max-w-[140px] truncate px-1 py-2.5 text-steel-300">{o.product}</td>
                        <td className="tabular px-1 py-2.5 text-right">{o.qty}</td>
                        <td className="whitespace-nowrap px-1 py-2.5 text-steel-300">{o.due}</td>
                        <td className="px-1 py-2.5">
                          <StatusChip status={o.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title="Financial overview" meta="₹ lakh · by week">
              <BarChart
                theme="dark"
                title="Invoiced and received by week, rupees lakh"
                labels={WEEKS}
                series={[
                  { name: "Invoiced", values: INVOICED },
                  { name: "Received", values: RECEIVED },
                ]}
                format={(v) => `${v.toFixed(0)}`}
                height={170}
              />
              <dl className="tabular mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-4 text-[13px]">
                <div>
                  <dt className="text-steel-500">Payables</dt>
                  <dd className="mt-0.5 font-medium">{inr(9.7)}</dd>
                </div>
                <div>
                  <dt className="text-steel-500">Advances held</dt>
                  <dd className="mt-0.5 font-medium">{inr(2.3)}</dd>
                </div>
              </dl>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
