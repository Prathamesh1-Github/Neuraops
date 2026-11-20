"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
  gsap.defaults({ ease: "expo.out", duration: 1 });
  // Shared chart timelines target optional parts (a line chart has no bars); empty selections are expected.
  gsap.config({ nullTargetWarn: false });
}

/** Shared easing vocabulary: one family, used consistently. */
export const EASE = {
  out: "expo.out",
  inOut: "expo.inOut",
  soft: "power3.out",
  softInOut: "power2.inOut",
} as const;

export { gsap, ScrollTrigger, useGSAP };
