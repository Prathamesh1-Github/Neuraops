"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/animations/gsap";
import { SECTION } from "@/lib/constants/site";
import { ParticleForm } from "@/components/animations/ParticleForm";

export function Statement() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Resin teal floods out of the dark from the centre.
        gsap.fromTo(
          q("[data-flood]"),
          { clipPath: "circle(8% at 50% 50%)" },
          {
            clipPath: "circle(75% at 50% 50%)",
            ease: "none",
            scrollTrigger: { trigger: root.current, start: "top 85%", end: "top top", scrub: true },
          },
        );
      });

      mm.add("(min-width: 768px) and (prefers-reduced-motion: no-preference)", () => {
        // Held briefly while the lines slide into register from opposite sides.
        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.current, start: "top top", end: "+=70%", pin: true, scrub: 0.5 },
        });
        tl.fromTo(q("[data-st='1']"), { xPercent: -16, opacity: 0.25 }, { xPercent: 0, opacity: 1, ease: "power2.out" }, 0)
          .fromTo(q("[data-st='2']"), { xPercent: 16, opacity: 0.25 }, { xPercent: 0, opacity: 1, ease: "power2.out" }, 0)
          .fromTo(q("[data-st-form]"), { scale: 0.8, opacity: 0.35 }, { scale: 1.05, opacity: 1, ease: "none" }, 0)
          .fromTo(q("[data-st-copy]"), { opacity: 0, y: 30 }, { opacity: 1, y: 0, ease: "power2.out" }, 0.5);
      });

      mm.add("(max-width: 767px) and (prefers-reduced-motion: no-preference)", () => {
        gsap.from(q("[data-st]"), {
          yPercent: 105,
          duration: 1.1,
          stagger: 0.1,
          ease: "expo.out",
          scrollTrigger: { trigger: root.current, start: "top 60%" },
        });
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} id={SECTION.statement} aria-labelledby="statement-title" className="relative bg-ink-900">
      <div
        data-flood
        className="grain relative flex min-h-[100svh] flex-col justify-center overflow-hidden bg-resin-deep text-white"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_45%,#1c8892_0%,#0e6c77_45%,#092f39_100%)]"
        />
        <div data-st-form className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <ParticleForm className="h-[88%] w-full max-w-[900px]" />
        </div>

        <div className="relative mx-auto w-full max-w-[1440px] px-4 py-28 sm:px-6 lg:px-10">
          <p className="label flex items-center gap-3 text-white/70">
            <span className="text-white">06</span>
            <span className="h-px w-8 bg-white/40" aria-hidden="true" /> About Napsoroq
          </p>
          <h2 id="statement-title" className="display mt-10 text-[clamp(3rem,10.5vw,12.5rem)] leading-[0.86]">
            <span className="block overflow-hidden md:overflow-visible">
              <span data-st="1" className="block">
                We built it
              </span>
            </span>
            <span className="block overflow-hidden text-right md:overflow-visible">
              <span data-st="2" className="block">
                for the factory floor.
              </span>
            </span>
          </h2>
          <div data-st-copy className="mt-12 grid gap-8 md:mt-16 md:grid-cols-12">
            <p className="text-lg leading-relaxed text-white/85 md:col-span-5 md:col-start-8">
              Napsoroq is made for plastics processors: the preform, cap and closure makers who run presses around the
              clock. Its rules, from how OEE is counted to when an invoice can be marked paid, were written for how
              those plants actually work.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
