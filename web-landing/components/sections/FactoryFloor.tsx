"use client";

import { useRef } from "react";
import { gsap, useGSAP, EASE } from "@/lib/animations/gsap";
import { SECTION } from "@/lib/constants/site";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { MachineIllustration } from "./MachineIllustration";

/* Illustrative values for one machine and one shift. */
const START_COUNT = 4152;

const RECORDED = [
  { k: "Run time", v: "Planned and actual minutes" },
  { k: "Output", v: "Good units per product" },
  { k: "Scrap & rework", v: "Counted where they happen" },
  { k: "Result", v: "Availability · performance · quality" },
];

export function FactoryFloor() {
  const root = useRef<HTMLElement>(null);
  const counter = useRef<HTMLSpanElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Headline and copy.
        gsap.from(q("[data-floor-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start: "top 70%" },
        });

        // "Camera": the frame settles from a close crop to the full machine.
        gsap.fromTo(
          q("[data-floor-camera]"),
          { scale: 1.22, xPercent: 6 },
          {
            scale: 1,
            xPercent: 0,
            ease: "none",
            scrollTrigger: { trigger: q("[data-floor-stage]")[0], start: "top bottom", end: "center center", scrub: true },
          },
        );
        // Overlays travel at different depths.
        q("[data-depth]").forEach((el) => {
          const d = Number(el.getAttribute("data-depth"));
          gsap.fromTo(
            el,
            { y: 60 * d, opacity: 0 },
            {
              y: -30 * d,
              opacity: 1,
              ease: "none",
              scrollTrigger: { trigger: q("[data-floor-stage]")[0], start: "top 85%", end: "bottom top", scrub: true },
            },
          );
        });

        // Machine cycle, looped only while on screen.
        const toggleU = q("[data-toggle='upper']")[0];
        const toggleL = q("[data-toggle='lower']")[0];
        const ejects = q("[data-eject]");
        const fills = q("[data-fill]");
        const heaters = q("[data-heater]");
        let count = START_COUNT;

        const cycle = gsap.timeline({ repeat: -1, paused: true, defaults: { ease: "power2.inOut" } });
        cycle
          .set(fills, { scaleX: 0 })
          .set(ejects, { y: 0, opacity: 1 })
          // Inject: melt flows from the sprue side into the cavities; heaters glow.
          .to(heaters, { fill: "#0e6c77", duration: 0.4, stagger: { each: 0.03, from: "end" } }, 0)
          .to(fills, { scaleX: 1, duration: 0.9, ease: "power1.in", stagger: 0.04 }, 0.15)
          .to(heaters, { fill: "#223238", duration: 0.8 }, 1.2)
          // Hold and cool.
          .to({}, { duration: 0.6 })
          // Open: toggle folds, moving half retracts with the preforms.
          .addLabel("open")
          .set(fills, { scaleX: 0 }, "open")
          .to(q("[data-moving]"), { x: -90, duration: 0.7 }, "open")
          .to(toggleU, { attr: { points: "154,214 212,254 270,214" }, duration: 0.7 }, "open")
          .to(toggleL, { attr: { points: "154,316 212,276 270,316" }, duration: 0.7 }, "open")
          // Eject: preforms drop into the discharge.
          .to(ejects, { y: 150, opacity: 0, duration: 0.55, ease: "power2.in", stagger: 0.05 }, "open+=0.75")
          .call(
            () => {
              count += 8;
              if (counter.current) counter.current.textContent = count.toLocaleString("en-IN");
            },
            undefined,
            "open+=1.05",
          )
          // Close and lock.
          .set(ejects, { y: 0, opacity: 0 }, "open+=1.35")
          .to(q("[data-moving]"), { x: 0, duration: 0.7 }, "open+=1.35")
          .to(toggleU, { attr: { points: "154,214 257,219 360,214" }, duration: 0.7 }, "open+=1.35")
          .to(toggleL, { attr: { points: "154,316 257,311 360,316" }, duration: 0.7 }, "open+=1.35")
          .to(ejects, { opacity: 1, duration: 0.2 }, "open+=2.05");

        const screw = gsap.to(q("[data-screw]"), { x: -22, duration: 0.6, ease: "none", repeat: -1, paused: true });

        gsap.timeline({
          scrollTrigger: {
            trigger: q("[data-floor-stage]")[0],
            start: "top bottom",
            end: "bottom top",
            onToggle: (self) => {
              if (self.isActive) {
                cycle.play();
                screw.play();
              } else {
                cycle.pause();
                screw.pause();
              }
            },
          },
        });
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section
      ref={root}
      id={SECTION.floor}
      aria-labelledby="floor-title"
      className="grain relative overflow-hidden bg-ink-950 py-28 text-paper md:py-40"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <SectionLabel index="04" className="text-steel-400">
              The factory floor
            </SectionLabel>
            <h2 id="floor-title" className="display mt-8 text-[clamp(2.5rem,5.6vw,6.4rem)]">
              <span className="line-mask">
                <span data-floor-line>Built around how</span>
              </span>
              <span className="line-mask">
                <span data-floor-line className="text-steel-400">
                  manufacturing works.
                </span>
              </span>
            </h2>
          </div>
          <div className="flex items-end lg:col-span-4 lg:col-start-9">
            <p className="text-lg leading-relaxed text-steel-300">
              Napsoroq starts at the press, not the ledger. Machines, cavities, cycle times, shifts, BOMs and resin
              are first-class records, so the office sees what the floor actually ran.
            </p>
          </div>
        </div>
      </div>

      {/* Stage */}
      <div data-floor-stage className="relative mx-auto mt-16 max-w-[1600px] px-4 sm:px-6 md:mt-24 lg:px-10">
        <div className="relative overflow-hidden rounded-[4px] border border-white/[0.07] bg-ink-900">
          <div className="hairline-grid pointer-events-none absolute inset-0" aria-hidden="true" />
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_40%_55%,rgb(14_108_119/0.16),transparent_70%)]"
            aria-hidden="true"
          />
          <div data-floor-camera className="relative origin-[40%_55%] px-2 pb-6 pt-16 sm:px-8 md:pb-36 md:pt-44">
            <MachineIllustration />
          </div>

          {/* Overlays (illustrative) */}
          <div className="pointer-events-none absolute inset-0 hidden md:block">
            <div data-depth="1.2" className="panel absolute left-[3%] top-[4%] w-[220px] rounded-[4px] p-4">
              <p className="label flex items-center gap-2 text-steel-400">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" /> M-04 · Running
              </p>
              <p className="mt-2 text-sm text-paper">28 mm PCO preform, 8 cavities</p>
              <p className="tabular mt-1 text-xs text-steel-400">Ideal cycle 11.0 s · actual 11.2 s</p>
            </div>
            <div data-depth="0.6" className="panel absolute left-[30%] top-[4%] w-[200px] rounded-[4px] p-4">
              <p className="label text-steel-400">OEE · Shift A</p>
              <p className="tabular mt-2 text-3xl font-medium tracking-[-0.03em]">84.6%</p>
              <dl className="tabular mt-3 grid grid-cols-3 gap-2 text-[11px] text-steel-400">
                <div>
                  <dt>Avail.</dt>
                  <dd className="text-paper">92.1</dd>
                </div>
                <div>
                  <dt>Perf.</dt>
                  <dd className="text-paper">95.3</dd>
                </div>
                <div>
                  <dt>Quality</dt>
                  <dd className="text-paper">96.4</dd>
                </div>
              </dl>
            </div>
            <div data-depth="1.6" className="panel absolute right-[3%] top-[4%] w-[210px] rounded-[4px] p-4">
              <p className="label text-steel-400">Shift A output</p>
              <p className="tabular mt-2 text-3xl font-medium tracking-[-0.03em]">
                <span ref={counter}>{START_COUNT.toLocaleString("en-IN")}</span>
                <span className="ml-1 text-sm font-normal text-steel-400">good</span>
              </p>
              <p className="mt-1 text-xs text-steel-400">8 cavities per cycle</p>
            </div>
            <div data-depth="0.9" className="panel absolute bottom-[4%] left-[18%] w-[200px] rounded-[4px] p-4">
              <p className="label text-steel-400">Scrap · rework</p>
              <p className="tabular mt-2 text-2xl font-medium tracking-[-0.03em]">
                38 <span className="text-steel-500">/</span> 12
              </p>
              <div className="mt-3 flex h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                <div className="bg-bad" style={{ width: "9%" }} />
                <div className="ml-px bg-warn" style={{ width: "3%" }} />
              </div>
              <p className="mt-2 text-xs text-steel-400">0.9% scrap this shift</p>
            </div>
            <div data-depth="1.3" className="panel absolute bottom-[4%] right-[10%] w-[230px] rounded-[4px] p-4">
              <p className="label text-steel-400">Finished goods</p>
              <p className="mt-2 text-sm text-paper">Product entry posted</p>
              <p className="tabular mt-1 text-xs text-steel-400">+4,160 preforms · 41.6 kg resin issued</p>
            </div>
          </div>
          <p className="label absolute bottom-3 right-4 hidden text-steel-500 md:block">Illustrative values</p>
        </div>

        {/* Mobile data strip */}
        <dl className="tabular mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-white/[0.07] bg-white/[0.07] md:hidden">
          {[
            ["OEE · Shift A", "84.6%"],
            ["Cycle", "11.2 s"],
            ["Good units", "4,160"],
            ["Scrap", "0.9%"],
          ].map(([k, v]) => (
            <div key={k} className="bg-ink-900 p-4">
              <dt className="label text-steel-400">{k}</dt>
              <dd className="mt-1 text-xl font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="label mt-3 text-steel-500 md:hidden">Illustrative values</p>
      </div>

      {/* What a machine entry records */}
      <div className="mx-auto mt-16 max-w-[1440px] px-4 sm:px-6 md:mt-20 lg:px-10">
        <p className="label text-steel-500">Every machine entry records, per machine and shift</p>
        <dl className="mt-6 grid gap-px border-y border-white/[0.07] sm:grid-cols-2 lg:grid-cols-4">
          {RECORDED.map((r, i) => (
            <div key={r.k} className="py-6 sm:pr-8">
              <dt className="flex items-baseline gap-3 text-lg font-medium">
                <span className="label text-resin">0{i + 1}</span>
                {r.k}
              </dt>
              <dd className="mt-2 text-steel-400">{r.v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
