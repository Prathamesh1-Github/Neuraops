import type { StackController } from "@/components/three/MouldStack";

/**
 * Shared, mutable state for the hero sequence. The hero's GSAP timeline tweens
 * it; the lazily-loaded WebGL scene reads it every frame. Plain object, no React
 * state, so the 3D chunk can arrive at any point in the timeline and catch up.
 */
export const heroStage: StackController & { particles: number; lift: number } = {
  reveal: 0,
  explode: 0,
  active: -1,
  related: [],
  labels: 0,
  pillars: 0,
  scan: -1,
  spin: 0.14,
  rotation: -0.65,
  particles: 0,
  lift: 0,
};

export const HERO_LAYERS = [
  { key: "raw", name: "Raw materials", code: "01" },
  { key: "bom", name: "Product & BOM", code: "02" },
  { key: "production", name: "Production", code: "03" },
  { key: "inventory", name: "Inventory", code: "04" },
  { key: "quality", name: "Quality", code: "05" },
  { key: "dispatch", name: "Dispatch", code: "06" },
  { key: "finance", name: "Finance", code: "07" },
  { key: "intelligence", name: "Intelligence", code: "08" },
] as const;

/** Plate thicknesses, bottom to top: clamp plates are thicker than cavity plates. */
export const HERO_HEIGHTS = [0.24, 0.15, 0.19, 0.22, 0.22, 0.19, 0.15, 0.24];
