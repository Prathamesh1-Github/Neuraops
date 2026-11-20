"use client";

import { useRef } from "react";
import { gsap, useGSAP, EASE } from "@/lib/animations/gsap";
import { SECTION } from "@/lib/constants/site";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { LineChart } from "@/components/charts/LineChart";
import { BarChart } from "@/components/charts/BarChart";

/* Sample series for illustration. Not customer results. */
const W12 = ["W36", "W37", "W38", "W39", "W40", "W41", "W42", "W43", "W44", "W45", "W46", "W47"];
const W8 = W12.slice(4);
const W6 = W12.slice(6);
const MONTHS = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];

const CHARTS = [
  {
    id: "oee",
    title: "OEE trend",
    caption: "Weekly OEE across all machines, against an 85% target.",
    figure: "84.6%",
    figureNote: "latest week",
    chart: (
      <LineChart
        title="Weekly OEE, percent"
        labels={W12}
        series={[{ name: "OEE", values: [78.2, 79.1, 77.6, 80.4, 81.0, 80.2, 82.3, 81.7, 83.0, 82.4, 83.9, 84.6] }]}
        domain={[70, 90]}
        reference={{ value: 85, label: "Target 85%" }}
        format={(v) => `${v.toFixed(0)}%`}
        area
      />
    ),
  },
  {
    id: "output",
    title: "Production output",
    caption: "Good units per week, all products, in thousands.",
    figure: "486k",
    figureNote: "latest week",
    chart: (
      <BarChart
        title="Good units per week, thousands"
        labels={W12}
        series={[{ name: "Good units", values: [402, 418, 396, 431, 440, 428, 452, 447, 463, 458, 471, 486] }]}
        format={(v) => `${v.toFixed(0)}k`}
      />
    ),
  },
  {
    id: "material",
    title: "Material consumption",
    caption: "Resin the BOM says output should use, against what was issued. Tonnes.",
    figure: "+2.0%",
    figureNote: "issued over standard",
    chart: (
      <BarChart
        title="Resin consumption per week, tonnes"
        labels={W6}
        series={[
          { name: "BOM standard", values: [41.2, 40.8, 42.6, 42.1, 43.4, 44.6] },
          { name: "Actual issued", values: [42.4, 41.5, 43.9, 42.9, 44.2, 45.5] },
        ]}
        format={(v) => `${v.toFixed(0)}`}
      />
    ),
  },
  {
    id: "reject",
    title: "Rejection trend",
    caption: "Scrap as a share of total units produced, by week.",
    figure: "1.8%",
    figureNote: "latest week",
    chart: (
      <LineChart
        title="Weekly rejection rate, percent"
        labels={W12}
        series={[{ name: "Rejection", values: [2.9, 2.7, 3.1, 2.6, 2.5, 2.6, 2.3, 2.2, 2.1, 2.0, 1.9, 1.8] }]}
        domain={[0, 4]}
        format={(v) => `${v.toFixed(1)}%`}
      />
    ),
  },
  {
    id: "inventory",
    title: "Inventory movement",
    caption: "Raw-material receipts above the line, issues to production below. Tonnes.",
    figure: "−3.2 t",
    figureNote: "net, latest week",
    chart: (
      <BarChart
        title="Raw-material receipts and issues per week, tonnes"
        labels={W8}
        mode="diverging"
        series={[
          { name: "Receipts", values: [48, 36, 52, 40, 44, 50, 38, 42.3] },
          { name: "Issues", values: [41, 42, 43, 42, 44, 43, 44, 45.5] },
        ]}
        format={(v) => `${v.toFixed(0)}`}
      />
    ),
  },
  {
    id: "finance",
    title: "Financial performance",
    caption: "Monthly revenue against cost of goods sold, ₹ lakh.",
    figure: "₹71.8 L",
    figureNote: "revenue, Nov to date",
    chart: (
      <LineChart
        title="Monthly revenue and cost of goods sold, rupees lakh"
        labels={MONTHS}
        series={[
          { name: "Revenue", values: [58.4, 61.2, 63.9, 62.5, 68.1, 71.8] },
          { name: "COGS", values: [44.1, 45.8, 47.2, 46.9, 50.3, 52.6] },
        ]}
        domain={[30, 80]}
        format={(v) => `${v.toFixed(0)}`}
      />
    ),
  },
];

export function Intelligence() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(q("[data-intel-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start: "top 70%" },
        });
        q("[data-chart-card]").forEach((card) => {
          const s = (sel: string) => card.querySelectorAll(sel);
          gsap.set(s("[data-draw]"), { strokeDashoffset: 1 });
          gsap.set(s("[data-grow]"), { scaleY: 0 });
          gsap.set(s("[data-fade]"), { opacity: 0 });
          const tl = gsap.timeline({ scrollTrigger: { trigger: card, start: "top 80%", once: true } });
          tl.from(card, { y: 40, opacity: 0, duration: 1, ease: EASE.out })
            .to(s("[data-draw]"), { strokeDashoffset: 0, duration: 1.6, ease: "power2.inOut" }, 0.2)
            .to(s("[data-grow]"), { scaleY: 1, duration: 0.8, stagger: 0.025, ease: EASE.soft }, 0.3)
            .to(s("[data-fade]"), { opacity: 1, duration: 0.6 }, 1.3);
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section
      ref={root}
      id={SECTION.intelligence}
      aria-labelledby="intel-title"
      className="relative bg-paper py-28 text-ink-950 md:py-40"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <SectionLabel index="07" className="text-ink-950/60" light>
              Manufacturing intelligence
            </SectionLabel>
            <h2 id="intel-title" className="display mt-8 text-[clamp(2.5rem,5.8vw,6.6rem)]">
              <span className="line-mask">
                <span data-intel-line>See the whole</span>
              </span>
              <span className="line-mask">
                <span data-intel-line className="text-resin-deep">
                  operation clearly.
                </span>
              </span>
            </h2>
          </div>
          <div className="flex flex-col justify-end gap-6 lg:col-span-4">
            <p className="text-lg leading-relaxed text-ink-950/70">
              Bring production, inventory, quality and financial performance into one view.
            </p>
            <p className="text-ink-950/60">
              Reports are calculated from the same machine entries, receipts, deliveries and invoices the plant
              records, and each one states where its numbers come from.
            </p>
          </div>
        </div>

        <div className="mt-16 grid gap-px overflow-hidden rounded-[4px] border border-ink-950/10 bg-ink-950/10 md:mt-24 md:grid-cols-2 xl:grid-cols-3">
          {CHARTS.map((c, i) => (
            <article key={c.id} data-chart-card className="flex min-w-0 flex-col bg-paper p-5 sm:p-7">
              <header className="flex items-start justify-between gap-4">
                <div>
                  <p className="label text-ink-950/45">0{i + 1}</p>
                  <h3 className="mt-2 text-xl font-semibold tracking-[-0.02em]">{c.title}</h3>
                </div>
                <div className="text-right">
                  <p className="tabular text-2xl font-medium tracking-[-0.03em]">{c.figure}</p>
                  <p className="text-xs text-ink-950/50">{c.figureNote}</p>
                </div>
              </header>
              <p className="mt-2 max-w-[38ch] text-sm leading-relaxed text-ink-950/60">{c.caption}</p>
              <div className="mt-6">{c.chart}</div>
            </article>
          ))}
        </div>
        <p className="label mt-4 text-ink-950/50">Sample data for illustration. Not customer results.</p>
      </div>
    </section>
  );
}
