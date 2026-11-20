"use client";

import { useRef } from "react";
import { gsap, useGSAP, EASE } from "@/lib/animations/gsap";
import { SECTION } from "@/lib/constants/site";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { Dashboard } from "@/components/dashboard/Dashboard";

export function ProductExperience() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(q("[data-product-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start: "top 70%" },
        });

        // Entering the platform: the window rises out of perspective.
        gsap.fromTo(
          q("[data-frame]"),
          { rotateX: 22, scale: 0.86, yPercent: 6, transformPerspective: 1600 },
          {
            rotateX: 0,
            scale: 1,
            yPercent: 0,
            ease: "none",
            scrollTrigger: { trigger: q("[data-frame]")[0], start: "top bottom", end: "top 18%", scrub: true },
          },
        );

        const panels = q("[data-frame] [data-panel]");
        gsap.set(panels, { opacity: 0, y: 28 });
        gsap.set(q("[data-frame] [data-draw]"), { strokeDashoffset: 1 });
        gsap.set(q("[data-frame] [data-grow]"), { scaleY: 0 });
        gsap.set(q("[data-frame] [data-meter]"), { scaleX: 0 });
        gsap.set(q("[data-frame] [data-status]"), { scale: 0 });
        gsap.set(q("[data-frame] [data-fade]"), { opacity: 0 });

        const tl = gsap.timeline({
          scrollTrigger: { trigger: q("[data-frame]")[0], start: "top 55%", once: true },
        });
        tl.to(panels, { opacity: 1, y: 0, duration: 1, stagger: 0.06, ease: EASE.out })
          .to(q("[data-frame] [data-draw]"), { strokeDashoffset: 0, duration: 1.6, ease: "power2.inOut" }, 0.4)
          .to(q("[data-frame] [data-fade]"), { opacity: 1, duration: 0.6 }, 1.6)
          .to(q("[data-frame] [data-grow]"), { scaleY: 1, duration: 0.9, stagger: 0.03, ease: EASE.soft }, 0.6)
          .to(q("[data-frame] [data-meter]"), { scaleX: 1, duration: 1.1, stagger: 0.03, ease: EASE.out }, 0.5)
          .to(q("[data-frame] [data-status]"), { scale: 1, duration: 0.5, stagger: 0.04, ease: "back.out(2)" }, 1.0);

        // Counters run once, from zero to their printed value.
        q("[data-frame] [data-count]").forEach((el) => {
          const end = Number(el.getAttribute("data-count"));
          const dec = Number(el.getAttribute("data-decimals") ?? 0);
          const o = { v: 0 };
          el.textContent = (0).toFixed(dec);
          tl.to(
            o,
            {
              v: end,
              duration: 1.6,
              ease: "power3.out",
              onUpdate: () => {
                el.textContent = o.v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec });
              },
            },
            0.3,
          );
        });

        // The selected panel takes a resin highlight once everything has landed.
        tl.call(() => q("[data-frame] [data-selected]").forEach((el) => el.setAttribute("data-lit", "true")), undefined, 2.2);
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section
      ref={root}
      id={SECTION.product}
      aria-labelledby="product-title"
      className="relative overflow-hidden bg-ink-900 pb-24 pt-28 text-paper md:pb-36 md:pt-40"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[30%] h-[60%] bg-[radial-gradient(50%_50%_at_50%_50%,rgb(14_108_119/0.2),transparent_70%)]"
      />
      <div className="relative mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <SectionLabel index="05" className="text-steel-400">
              The product
            </SectionLabel>
            <h2 id="product-title" className="display mt-8 text-[clamp(2.5rem,5.6vw,6.4rem)]">
              <span className="line-mask">
                <span data-product-line>One screen</span>
              </span>
              <span className="line-mask">
                <span data-product-line className="text-steel-400">
                  for the whole plant.
                </span>
              </span>
            </h2>
          </div>
          <div className="flex items-end lg:col-span-4 lg:col-start-9">
            <p className="text-lg leading-relaxed text-steel-300">
              Production, machines, stock, orders, quality and money on one dashboard, built from the entries your
              supervisors, storekeepers and accountants already make.
            </p>
          </div>
        </div>

        <div data-frame className="relative mt-16 origin-top md:mt-24 [transform-style:preserve-3d]">
          <Dashboard />
        </div>
        <p className="label mt-4 text-steel-500">Product interface with sample data. Figures are illustrative.</p>
      </div>
    </section>
  );
}
