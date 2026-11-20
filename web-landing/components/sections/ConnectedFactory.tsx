"use client";

import { useRef } from "react";
import {
  ChartNoAxesCombined,
  ClipboardList,
  Cog,
  Container,
  Layers3,
  ReceiptIndianRupee,
  ScanSearch,
  Truck,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { gsap, ScrollTrigger, useGSAP, EASE } from "@/lib/animations/gsap";
import { LIFECYCLE, type StageKey } from "@/lib/constants/content";
import { SECTION } from "@/lib/constants/site";
import { SectionLabel } from "@/components/ui/SectionLabel";

const ICONS: Record<StageKey, LucideIcon> = {
  order: ClipboardList,
  planning: Layers3,
  material: Container,
  production: Cog,
  quality: ScanSearch,
  inventory: Warehouse,
  dispatch: Truck,
  finance: ReceiptIndianRupee,
  intelligence: ChartNoAxesCombined,
};

/** A machined tile with corner registration marks. */
function StageIcon({ k }: { k: StageKey }) {
  const Icon = ICONS[k];
  return (
    <span className="relative inline-flex h-14 w-14 items-center justify-center border border-ink-950/15 bg-paper">
      {["left-0 top-0 border-l border-t", "right-0 top-0 border-r border-t", "left-0 bottom-0 border-l border-b", "right-0 bottom-0 border-r border-b"].map(
        (c) => (
          <span key={c} className={`absolute h-2 w-2 border-ink-950 ${c}`} aria-hidden="true" />
        ),
      )}
      <Icon className="h-6 w-6 text-ink-950" strokeWidth={1.4} aria-hidden="true" />
    </span>
  );
}

export function ConnectedFactory() {
  const root = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLOListElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      // Curtain: the off-white sheet opens out of the dark hero.
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          q("[data-sheet]"),
          { clipPath: "inset(6% 5% 0% 5% round 6px)" },
          {
            clipPath: "inset(0% 0% 0% 0% round 0px)",
            ease: "none",
            scrollTrigger: { trigger: root.current, start: "top bottom", end: "top 15%", scrub: true },
          },
        );
        gsap.from(q("[data-flow-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start: "top 70%" },
        });
      });

      // Desktop: pinned horizontal travel through the lifecycle.
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        const t = track.current!;
        const distance = () => t.scrollWidth - window.innerWidth;
        const tween = gsap.to(t, {
          x: () => -distance(),
          ease: "none",
          scrollTrigger: {
            trigger: pin.current,
            start: "top top",
            end: () => `+=${distance()}`,
            pin: true,
            scrub: 0.6,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              const p = self.progress;
              gsap.set(q("[data-rail-fill]"), { scaleX: p });
              const active = Math.min(LIFECYCLE.length - 1, Math.floor(p * LIFECYCLE.length * 0.999));
              q("[data-stage]").forEach((el, i) => el.toggleAttribute("data-reached", i <= active));
            },
          },
        });
        q("[data-stage]").forEach((el) => {
          gsap.from(el.querySelectorAll("[data-stage-in]"), {
            y: 24,
            opacity: 0,
            duration: 0.9,
            stagger: 0.06,
            ease: EASE.soft,
            scrollTrigger: { trigger: el, containerAnimation: tween, start: "left 85%" },
          });
        });
      });

      // Tablet and mobile: vertical rail that fills as you read.
      mm.add("(max-width: 1023px) and (prefers-reduced-motion: no-preference)", () => {
        q("[data-stage]").forEach((el) => {
          ScrollTrigger.create({
            trigger: el,
            start: "top 72%",
            onEnter: () => el.setAttribute("data-reached", ""),
            onLeaveBack: () => el.removeAttribute("data-reached"),
          });
          gsap.from(el.querySelectorAll("[data-stage-in]"), {
            y: 20,
            opacity: 0,
            duration: 0.8,
            stagger: 0.05,
            ease: EASE.soft,
            scrollTrigger: { trigger: el, start: "top 85%" },
          });
        });
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} id={SECTION.flow} aria-labelledby="flow-title" className="relative bg-ink-950">
      <div data-sheet className="bg-paper text-ink-950">
        <div ref={pin} className="relative overflow-hidden lg:motion-safe:h-[100svh]">
          <div className="hairline-grid-light pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />

          <ol
            ref={track}
            className="relative flex flex-col px-4 pb-24 pt-28 sm:px-6 lg:px-10 lg:motion-safe:h-full lg:motion-safe:w-max lg:motion-safe:flex-row lg:motion-safe:items-stretch lg:motion-safe:pb-0 lg:motion-safe:pt-0 lg:motion-reduce:grid lg:motion-reduce:grid-cols-3 lg:motion-reduce:gap-x-10"
          >
            {/* Intro panel */}
            <li className="list-none pb-16 lg:motion-safe:flex lg:motion-safe:w-[44vw] lg:motion-safe:shrink-0 lg:motion-safe:flex-col lg:motion-safe:justify-center lg:motion-safe:pb-0 lg:motion-safe:pr-[6vw] lg:motion-reduce:col-span-3">
              <SectionLabel index="03" className="text-ink-950/60" light>
                The connected factory
              </SectionLabel>
              <h2 id="flow-title" className="display mt-8 text-[clamp(2.6rem,5.4vw,6.2rem)]">
                <span className="line-mask">
                  <span data-flow-line>Every operation.</span>
                </span>
                <span className="line-mask">
                  <span data-flow-line className="text-resin-deep">
                    One connected system.
                  </span>
                </span>
              </h2>
              <p className="mt-8 max-w-[30rem] text-lg leading-relaxed text-ink-950/70">
                An order is not finished when it is booked. It moves through material, machines, quality checks, the
                warehouse and the books. Napsoroq follows it the whole way, so each team works from what the last one
                recorded.
              </p>
              <p className="label mt-10 hidden items-center gap-3 text-ink-950/50 lg:motion-safe:flex">
                <span className="h-px w-8 bg-current" aria-hidden="true" /> Scroll to follow an order
              </p>
            </li>

            {/* Rail (desktop) */}
            <li
              aria-hidden="true"
              className="pointer-events-none absolute left-[44vw] right-10 top-[22svh] hidden list-none lg:motion-safe:block"
            >
              <div className="relative h-px bg-ink-950/15">
                <div data-rail-fill className="absolute inset-0 origin-left scale-x-0 bg-resin-deep" />
              </div>
            </li>

            {LIFECYCLE.map((s, i) => (
              <li
                key={s.key}
                data-stage
                className="group relative list-none border-t border-ink-950/10 py-10 pl-[76px] lg:motion-safe:flex lg:motion-safe:w-[26vw] lg:motion-safe:min-w-[340px] lg:motion-safe:shrink-0 lg:motion-safe:flex-col lg:motion-safe:border-l lg:motion-safe:border-t-0 lg:motion-safe:px-8 lg:motion-safe:pb-16 lg:motion-safe:pt-[calc(22svh-28px)] lg:motion-reduce:pl-0"
              >
                {/* Rail segment (mobile/tablet): fills as the stage is reached */}
                <span aria-hidden="true" className="absolute bottom-0 left-[27px] top-10 w-px bg-ink-950/10 lg:hidden">
                  <span className="absolute inset-0 origin-top scale-y-0 bg-resin-deep transition-transform duration-1000 ease-expo group-data-[reached]:scale-y-100" />
                </span>
                {/* Node */}
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-10 lg:block lg:motion-safe:static lg:motion-safe:mb-10 lg:motion-reduce:static lg:motion-reduce:mb-6"
                >
                  <span className="relative inline-block">
                    <StageIcon k={s.key} />
                    <span className="absolute -right-1 -top-1 h-2.5 w-2.5 scale-0 bg-resin transition-transform duration-500 ease-expo group-data-[reached]:scale-100" />
                  </span>
                </span>
                <p data-stage-in className="label tabular text-ink-950/50">
                  {String(i + 1).padStart(2, "0")} / {String(LIFECYCLE.length).padStart(2, "0")}
                </p>
                <h3 data-stage-in className="mt-3 text-2xl font-semibold tracking-[-0.03em] lg:text-[1.75rem]">
                  {s.title}
                </h3>
                <p data-stage-in className="mt-3 max-w-[34ch] leading-relaxed text-ink-950/70">
                  {s.text}
                </p>
                <span
                  aria-hidden="true"
                  className="pointer-events-none mt-auto hidden select-none text-[9rem] font-semibold leading-none tracking-[-0.06em] text-ink-950/[0.05] transition-colors duration-700 group-data-[reached]:text-resin-deep/[0.12] lg:motion-safe:block"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <p data-stage-in className="mt-6 flex flex-wrap items-center gap-2">
                  <span className="label text-ink-950/45">Passes on</span>
                  <span className="label rounded-[2px] bg-ink-950 px-2 py-1 text-paper">{s.handoff}</span>
                </p>
              </li>
            ))}
            <li aria-hidden="true" className="hidden list-none lg:motion-safe:block lg:motion-safe:w-[8vw] lg:motion-safe:shrink-0" />
          </ol>

        </div>
      </div>
    </section>
  );
}
