"use client";

import { useRef } from "react";
import { ArrowDown } from "lucide-react";
import { gsap, ScrollTrigger, useGSAP, EASE } from "@/lib/animations/gsap";
import { heroStage } from "@/lib/animations/heroState";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ButtonLink } from "@/components/ui/Button";
import { DemoButton } from "@/components/ui/DemoButton";
import { HeroVisual } from "./HeroVisual";
import { SECTION } from "@/lib/constants/site";

type CardDef = {
  id: string;
  label: string;
  value: string;
  unit?: string;
  meta: string;
  pos: string; // placement inside the visual area
  anchor: [number, number]; // connector start, % of visual area
  from: [number, number, number]; // entrance offset x, y, rotateY
  viz: "bars" | "oee" | "reject" | "stock" | "machines" | "dispatch";
};

/* Illustrative demonstration values only. */
const CARDS: CardDef[] = [
  { id: "output", label: "Production output", value: "12,480", unit: "units", meta: "Shift A · today", pos: "left-[3%] top-[13%]", anchor: [27, 20], from: [-80, 0, 18], viz: "bars" },
  { id: "oee", label: "OEE", value: "84.6", unit: "%", meta: "A 92.1 · P 95.3 · Q 96.4", pos: "right-[4%] top-[14%]", anchor: [72, 20], from: [80, -20, -18], viz: "oee" },
  { id: "reject", label: "Rejection", value: "1.8", unit: "%", meta: "226 of 12,706 units", pos: "right-[0%] top-[44%]", anchor: [76, 50], from: [90, 0, -22], viz: "reject" },
  { id: "stock", label: "Material stock", value: "8.4", unit: "t", meta: "PET resin · reorder at 5.0 t", pos: "left-[0%] top-[47%]", anchor: [24, 54], from: [-90, 10, 22], viz: "stock" },
  { id: "machines", label: "Active machines", value: "12", unit: "/ 14", meta: "2 in mould change", pos: "left-[8%] bottom-[9%]", anchor: [30, 82], from: [-40, 60, 12], viz: "machines" },
  { id: "dispatch", label: "Pending dispatches", value: "6", meta: "2 due today", pos: "right-[6%] bottom-[11%]", anchor: [72, 80], from: [40, 60, -12], viz: "dispatch" },
];

const CENTER: [number, number] = [50, 47];

function CardViz({ kind }: { kind: CardDef["viz"] }) {
  switch (kind) {
    case "bars": {
      const vals = [62, 70, 66, 78, 74, 88, 92, 84];
      return (
        <svg viewBox="0 0 96 28" className="mt-3 h-7 w-24" aria-hidden="true">
          {vals.map((v, i) => (
            <rect key={i} x={i * 12} y={28 - (v / 100) * 28} width={8} height={(v / 100) * 28} rx={1} fill={i === vals.length - 2 ? "#2db4be" : "#36474e"} />
          ))}
        </svg>
      );
    }
    case "oee":
      return (
        <div className="mt-3 grid w-36 grid-cols-3 gap-1.5" aria-hidden="true">
          {[92.1, 95.3, 96.4].map((v, i) => (
            <div key={i} className="h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-resin" style={{ width: `${v}%` }} />
            </div>
          ))}
        </div>
      );
    case "reject":
      return (
        <svg viewBox="0 0 96 24" className="mt-3 h-6 w-24" aria-hidden="true">
          <polyline points="0,8 14,10 28,6 42,12 56,14 70,11 84,16 96,15" fill="none" stroke="#83dce2" strokeWidth="1.5" />
          <line x1="0" y1="20" x2="96" y2="20" stroke="rgb(255 255 255 / 0.12)" strokeDasharray="2 3" />
        </svg>
      );
    case "stock":
      return (
        <div className="mt-3 w-36" aria-hidden="true">
          <div className="relative h-1 rounded-full bg-white/10">
            <div className="h-full rounded-full bg-ok" style={{ width: "70%" }} />
            <span className="absolute -top-1 h-3 w-px bg-warn" style={{ left: "41.6%" }} />
          </div>
        </div>
      );
    case "machines":
      return (
        <div className="mt-3 grid w-fit grid-cols-7 gap-1" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} className={`h-2 w-2 rounded-[1px] ${i === 4 || i === 11 ? "bg-warn" : "bg-ok"}`} />
          ))}
        </div>
      );
    case "dispatch":
      return (
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={`h-2 w-4 rounded-[1px] ${i < 2 ? "bg-resin" : "bg-white/15"}`} />
          ))}
        </div>
      );
  }
}

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const cards = q("[data-hero-card]");
      const connectors = q("[data-connector]");
      const fade = q("[data-hero-fade]");
      const lines = q("[data-hero-line]");

      if (reduced) {
        Object.assign(heroStage, { reveal: 1, explode: 0.14, particles: 0.5, pillars: 1, labels: 0, scan: -1, spin: 0, lift: 0 });
        gsap.set([...fade, ...cards, ...lines, ...q("[data-hero-reveal]")], { opacity: 1, clearProps: "transform", animation: "none" });
        gsap.set(connectors, { strokeDashoffset: 0, opacity: 1 });
        return;
      }

      // Reset the shared stage in case of a remount (e.g. fast refresh).
      Object.assign(heroStage, { reveal: 0, explode: 0, particles: 0, pillars: 0, labels: 0, scan: -1, spin: 0.14, lift: 0 });

      gsap.set(q("[data-hero-reveal]"), { opacity: 1, animation: "none" });
      gsap.set(lines, { yPercent: 105 });
      gsap.set(fade, { opacity: 0, y: 16 });
      cards.forEach((c) => {
        const [x, y, ry] = (c.getAttribute("data-from") ?? "0,0,0").split(",").map(Number);
        gsap.set(c, { opacity: 0, x, y, rotateY: ry, transformPerspective: 900 });
      });
      gsap.set(connectors, { strokeDashoffset: 1, opacity: 0 });

      const tl = gsap.timeline({ defaults: { ease: EASE.out } });
      tl
        // 1–2. Light finds the object in the dark.
        .to(heroStage, { reveal: 1, duration: 2.6, ease: "power2.inOut" }, 0)
        // Headline arrives early so the page is readable at once.
        .to(lines, { yPercent: 0, duration: 1.3, stagger: 0.12 }, 0.35)
        .to(fade, { opacity: 1, y: 0, duration: 1, stagger: 0.08 }, 1.0)
        // 3–4. Guide pillars rise; a scan ring traces the machined grooves.
        .to(heroStage, { pillars: 1, duration: 1.4, ease: EASE.inOut }, 0.9)
        .fromTo(heroStage, { scan: 0 }, { scan: 1, duration: 1.8, ease: "power1.inOut", immediateRender: false }, 1.1)
        .set(heroStage, { scan: -1 }, 2.95)
        // 5. Resin fragments.
        .to(heroStage, { particles: 1, duration: 1.6, ease: "power2.out" }, 1.8)
        // 6. The mould opens into its operational layers.
        .to(heroStage, { explode: 1, duration: 1.8, ease: EASE.inOut }, 2.6)
        .to(heroStage, { labels: 1, duration: 0.8, ease: "power2.out" }, 3.4)
        // 7. Operational data arrives from around the frame.
        .to(cards, { opacity: 1, x: 0, y: 0, rotateY: 0, duration: 1.4, stagger: 0.11 }, 3.3)
        .to(connectors, { opacity: 1, strokeDashoffset: 0, duration: 1.1, stagger: 0.08, ease: EASE.soft }, 3.9)
        // 8. The layers close back into one connected form.
        .to(heroStage, { labels: 0, duration: 0.6, ease: "power2.in" }, 5.6)
        .to(heroStage, { explode: 0.14, duration: 2, ease: EASE.inOut }, 5.7)
        .to(heroStage, { particles: 0.55, duration: 2 }, 5.7);

      // Leaving the hero: the object lifts away, copy drifts at a slower rate.
      const st = ScrollTrigger.create({
        trigger: root.current,
        start: "top top",
        end: "bottom top",
        scrub: true,
        onUpdate: (self) => {
          heroStage.lift = self.progress;
        },
      });
      gsap.to(q("[data-hero-copy]"), {
        yPercent: -18,
        opacity: 0.2,
        ease: "none",
        scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
      });
      gsap.to(q("[data-hero-cards]"), {
        yPercent: -10,
        opacity: 0,
        ease: "none",
        scrollTrigger: { trigger: root.current, start: "30% top", end: "90% top", scrub: true },
      });

      return () => {
        tl.kill();
        st.kill();
      };
    },
    { scope: root, dependencies: [reduced], revertOnUpdate: true },
  );

  return (
    <section
      ref={root}
      id={SECTION.hero}
      aria-labelledby="hero-title"
      className="grain relative isolate flex min-h-[720px] flex-col overflow-hidden bg-ink-950 h-[100svh] max-h-[1100px] lg:max-h-none"
    >
      {/* Faint machined grid, masked to the object. */}
      <div
        aria-hidden="true"
        className="hairline-grid pointer-events-none absolute inset-0 -z-10 opacity-60 [mask-image:radial-gradient(60%_60%_at_68%_45%,black,transparent)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(40%_45%_at_70%_45%,rgb(14_108_119/0.18),transparent_70%)]"
      />

      {/* Visual area: right column on desktop, top half on mobile. */}
      <div className="absolute inset-x-0 top-[var(--nav-h)] h-[38%] md:inset-x-auto md:bottom-0 md:right-0 md:top-0 md:h-auto md:w-[54%]">
        <HeroVisual />
        <div data-hero-cards className="pointer-events-none absolute inset-0 hidden md:block">
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {CARDS.map((c) => {
              const ex = c.anchor[0] + (CENTER[0] - c.anchor[0]) * 0.55;
              const ey = c.anchor[1] + (CENTER[1] - c.anchor[1]) * 0.55;
              return (
                <g key={c.id}>
                  <line
                    data-connector
                    x1={c.anchor[0]}
                    y1={c.anchor[1]}
                    x2={ex}
                    y2={ey}
                    pathLength={1}
                    strokeDasharray="1"
                    stroke="rgb(131 220 226 / 0.35)"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
          {CARDS.map((c) => (
            <div
              key={c.id}
              data-hero-card
              data-hero-reveal
              data-from={c.from.join(",")}
              className={`panel absolute w-[184px] rounded-[4px] p-3.5 lg:w-[200px] lg:p-4 ${c.pos} ${c.id === "machines" || c.id === "dispatch" ? "hidden lg:block" : ""}`}
            >
              <p className="label flex items-center justify-between text-steel-400">
                {c.label}
                <span className="h-1.5 w-1.5 rounded-full bg-resin" aria-hidden="true" />
              </p>
              <p className="tabular mt-2 text-[1.75rem] font-medium leading-none tracking-[-0.03em] text-paper">
                {c.value}
                {c.unit && <span className="ml-1 text-sm font-normal text-steel-400">{c.unit}</span>}
              </p>
              <p className="mt-1.5 text-xs text-steel-400">{c.meta}</p>
              <CardViz kind={c.viz} />
            </div>
          ))}
          <p data-hero-fade data-hero-reveal className="label absolute bottom-[2%] right-[3%] text-steel-500">
            Illustrative values
          </p>
        </div>
      </div>

      {/* Copy */}
      <div
        data-hero-copy
        className="relative z-10 mx-auto mt-auto flex w-full max-w-[1440px] flex-col px-4 pb-10 sm:px-6 md:my-auto md:pb-0 md:pt-[var(--nav-h)] lg:px-10"
      >
        <p data-hero-fade data-hero-reveal className="label mb-6 flex items-center gap-3 text-steel-400">
          <span className="h-px w-8 bg-resin" aria-hidden="true" />
          Manufacturing ERP for injection moulders
        </p>
        <h1
          id="hero-title"
          className="display text-[clamp(2.9rem,5.6vw,6.9rem)] text-paper"
        >
          <span className="line-mask">
            <span data-hero-line data-hero-reveal>The factory.</span>
          </span>
          <span className="line-mask">
            <span data-hero-line data-hero-reveal className="text-steel-400">
              Finally
            </span>
          </span>
          <span className="line-mask">
            <span data-hero-line data-hero-reveal className="text-steel-400">
              connected.
            </span>
          </span>
        </h1>
        <div className="mt-8 flex max-w-[34rem] flex-col gap-8 md:mt-10 md:max-w-[44%]">
          <p data-hero-fade data-hero-reveal className="max-w-[30rem] text-[1.0625rem] leading-relaxed text-steel-300 md:text-lg">
            One intelligent manufacturing platform for production, inventory, quality, dispatch and business
            performance.
          </p>
          <div data-hero-fade data-hero-reveal className="flex flex-col gap-3 sm:flex-row">
            <ButtonLink href={`#${SECTION.flow}`}>Explore Napsoroq</ButtonLink>
            <DemoButton variant="ghost">Request a Demo</DemoButton>
          </div>
        </div>
      </div>

      <a
        href={`#${SECTION.flow}`}
        data-hero-fade
        data-hero-reveal
        className="label absolute bottom-6 left-10 hidden items-center gap-2 text-steel-500 transition-colors hover:text-paper xl:flex"
      >
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> Scroll
      </a>
    </section>
  );
}
