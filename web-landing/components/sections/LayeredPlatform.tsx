"use client";

import dynamic from "next/dynamic";
import { useId, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { gsap, useGSAP, EASE } from "@/lib/animations/gsap";
import { CAPABILITIES, PLATFORM_LAYERS } from "@/lib/constants/content";
import { SECTION } from "@/lib/constants/site";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { StackFallback } from "@/components/three/StackFallback";
import { SceneBoundary } from "@/components/three/SceneBoundary";
import { useInView } from "@/hooks/useInView";
import { useWebGL } from "@/hooks/useWebGL";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils/cn";

const PlatformScene = dynamic(() => import("@/components/three/PlatformScene"), { ssr: false });

const indexOf = (key: string) => PLATFORM_LAYERS.findIndex((l) => l.key === key);

export function LayeredPlatform() {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(0);
  const uid = useId();

  const near = useInView(stage, { rootMargin: "400px", once: true });
  const visible = useInView(stage, { rootMargin: "0px" });
  const webgl = useWebGL();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const reduced = useReducedMotion();

  const cap = CAPABILITIES[open];
  const active = indexOf(cap.layer);
  const related = useMemo(() => cap.related.map(indexOf), [cap]);
  const use3D = webgl === true && desktop && near;

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(q("[data-layers-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start: "top 70%" },
        });
        gsap.from(q("[data-acc-item]"), {
          x: 40,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          ease: EASE.out,
          scrollTrigger: { trigger: q("[data-acc]")[0], start: "top 75%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  // Reveal the newly opened panel's content.
  useGSAP(
    () => {
      if (reduced) return;
      gsap.fromTo(
        `[data-acc-body="${open}"] [data-acc-in]`,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.7, stagger: 0.05, ease: EASE.soft },
      );
    },
    { scope: root, dependencies: [open, reduced] },
  );

  return (
    <section
      ref={root}
      id={SECTION.layers}
      aria-labelledby="layers-title"
      className="grain relative overflow-hidden bg-ink-950 py-28 text-paper md:py-40"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <SectionLabel index="08" className="text-steel-400">
          The layered platform
        </SectionLabel>
        <h2 id="layers-title" className="display mt-8 max-w-[16ch] text-[clamp(2.5rem,5.6vw,6.4rem)]">
          <span className="line-mask">
            <span data-layers-line>Seven layers.</span>
          </span>
          <span className="line-mask">
            <span data-layers-line className="text-steel-400">
              One source of truth.
            </span>
          </span>
        </h2>

        <div className="mt-16 grid items-start gap-12 md:mt-24 lg:grid-cols-12 lg:gap-10">
          {/* Stack */}
          <div className="lg:sticky lg:top-[calc(var(--nav-h)+24px)] lg:col-span-7">
            <div
              ref={stage}
              className="relative aspect-[4/4.8] w-full overflow-hidden rounded-[4px] border border-white/[0.07] bg-[radial-gradient(60%_55%_at_45%_50%,rgb(14_108_119/0.16),transparent_70%)] sm:aspect-[4/3]"
            >
              <div className="hairline-grid absolute inset-0 opacity-60" aria-hidden="true" />
              {use3D ? (
                <SceneBoundary
                  fallback={
                    <div className="absolute inset-0 flex items-center justify-center p-6">
                      <StackFallback layers={PLATFORM_LAYERS} active={active} related={related} className="max-w-[560px]" />
                    </div>
                  }
                >
                  <div className="absolute inset-0">
                    <PlatformScene active={active} related={related} running={visible} reduced={reduced} />
                  </div>
                </SceneBoundary>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center p-4 sm:p-8">
                  <StackFallback layers={PLATFORM_LAYERS} active={active} related={related} className="max-w-[560px]" />
                </div>
              )}
              <p className="label absolute left-4 top-4 text-steel-500">
                Active layer · <span className="text-resin-tint">{PLATFORM_LAYERS[active].name}</span>
              </p>
              <p className="label absolute bottom-4 left-4 flex items-center gap-4 text-steel-500">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 bg-resin" aria-hidden="true" /> Selected
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 border border-resin" aria-hidden="true" /> Connected
                </span>
              </p>
            </div>
          </div>

          {/* Accordion */}
          <div data-acc className="lg:col-span-5 lg:min-h-[640px]">
            <p className="max-w-[40ch] text-lg leading-relaxed text-steel-300">
              Each layer keeps its own records and hands them to the next. Choose what you need to do and see which layer
              does the work.
            </p>
            <ul className="mt-10 border-t border-white/10">
              {CAPABILITIES.map((c, i) => {
                const isOpen = i === open;
                const btnId = `${uid}-btn-${i}`;
                const panelId = `${uid}-panel-${i}`;
                return (
                  <li key={c.verb} data-acc-item className="border-b border-white/10">
                    <h3>
                      <button
                        id={btnId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpen(i)}
                        className="group flex w-full items-center justify-between gap-6 py-6 text-left"
                      >
                        <span className="flex items-baseline gap-5">
                          <span className={cn("label tabular transition-colors", isOpen ? "text-resin" : "text-steel-500")}>
                            0{i + 1}
                          </span>
                          <span
                            className={cn(
                              "text-3xl font-semibold tracking-[-0.03em] transition-colors duration-300 sm:text-4xl",
                              isOpen ? "text-paper" : "text-steel-500 group-hover:text-steel-300",
                            )}
                          >
                            {c.verb}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-[transform,border-color,background-color] duration-500 ease-expo",
                            isOpen ? "rotate-45 border-resin bg-resin text-ink-950" : "border-white/15 text-steel-400 group-hover:border-white/40",
                          )}
                          aria-hidden="true"
                        >
                          <Plus className="h-4 w-4" />
                        </span>
                      </button>
                    </h3>
                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={btnId}
                      hidden={!isOpen}
                      data-acc-body={i}
                      className="pb-8 pl-0 sm:pl-[3.25rem]"
                    >
                      <p data-acc-in className="label text-resin-tint">
                        Layer · {PLATFORM_LAYERS[indexOf(c.layer)].name}
                        {c.related.length > 0 && (
                          <span className="text-steel-500">
                            {" "}
                            + {c.related.map((k) => PLATFORM_LAYERS[indexOf(k)].name).join(", ")}
                          </span>
                        )}
                      </p>
                      <p data-acc-in className="mt-4 text-[1.0625rem] leading-relaxed text-steel-300">
                        {c.summary}
                      </p>
                      <ul className="mt-5 grid gap-3">
                        {c.points.map((p) => (
                          <li key={p} data-acc-in className="flex gap-3 text-[0.9375rem] text-steel-400">
                            <span className="mt-[0.55em] h-1 w-3 shrink-0 bg-resin" aria-hidden="true" />
                            {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
