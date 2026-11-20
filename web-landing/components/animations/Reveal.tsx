"use client";

import { useRef, type ReactNode } from "react";
import { gsap, useGSAP, EASE } from "@/lib/animations/gsap";

/**
 * Scroll reveal for server-rendered content. Children opt in with:
 *   data-reveal-line  masked headline lines that rise into view
 *   data-reveal       blocks that fade up, staggered
 */
export function Reveal({ children, className, start = "top 75%" }: { children: ReactNode; className?: string; start?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(q("[data-reveal-line]"), {
          yPercent: 105,
          duration: 1.2,
          stagger: 0.1,
          ease: EASE.out,
          scrollTrigger: { trigger: root.current, start },
        });
        q("[data-reveal]").forEach((el) => {
          gsap.from(el, {
            y: 32,
            opacity: 0,
            duration: 1,
            ease: EASE.out,
            scrollTrigger: { trigger: el, start: "top 88%" },
          });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}
