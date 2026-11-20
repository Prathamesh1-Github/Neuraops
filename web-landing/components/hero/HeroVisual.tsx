"use client";

import dynamic from "next/dynamic";
import { useRef } from "react";
import { useInView } from "@/hooks/useInView";
import { useWebGL } from "@/hooks/useWebGL";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SceneBoundary } from "@/components/three/SceneBoundary";
import { StackFallback } from "@/components/three/StackFallback";
import { HERO_LAYERS } from "@/lib/animations/heroState";

const HeroScene = dynamic(() => import("@/components/three/HeroScene"), { ssr: false });

/** The hero object: WebGL when available (loaded after first paint), SVG otherwise. */
export function HeroVisual() {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { rootMargin: "0px" });
  const webgl = useWebGL();
  const small = useMediaQuery("(max-width: 767px)");

  const fallback = (
    <div className="flex h-full items-center justify-center p-8 opacity-90" data-hero-fallback>
      <StackFallback layers={HERO_LAYERS} showLabels={false} explode={0.25} className="max-w-[360px]" />
    </div>
  );

  return (
    <div ref={ref} className="absolute inset-0">
      {webgl === false ? (
        fallback
      ) : webgl ? (
        <SceneBoundary fallback={fallback}>
          <HeroScene running={visible} lowPower={small} />
        </SceneBoundary>
      ) : null}
    </div>
  );
}
