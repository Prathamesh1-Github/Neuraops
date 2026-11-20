"use client";

import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { mulberry32 } from "@/lib/utils/cn";

/** Preform half-profile (radius, height), normalised; turned into a point cloud. */
const PROFILE: [number, number][] = [
  [0, -1],
  [0.18, -0.98],
  [0.3, -0.9],
  [0.34, -0.75],
  [0.35, -0.3],
  [0.36, 0.3],
  [0.38, 0.42],
  [0.52, 0.45],
  [0.52, 0.5],
  [0.4, 0.52],
  [0.44, 0.6],
  [0.4, 0.66],
  [0.44, 0.74],
  [0.4, 0.8],
  [0.44, 0.88],
  [0.4, 0.95],
  [0.4, 1],
];

function sampleProfile(t: number): [number, number] {
  const seg = PROFILE.length - 1;
  const f = t * seg;
  const i = Math.min(seg - 1, Math.floor(f));
  const k = f - i;
  const [r0, y0] = PROFILE[i];
  const [r1, y1] = PROFILE[i + 1];
  return [r0 + (r1 - r0) * k, y0 + (y1 - y0) * k];
}

/**
 * A slowly turning PET preform drawn as a cloud of pixel fragments on a 2D
 * canvas. Cheap enough to sit behind typography; pauses off screen.
 */
export function ParticleForm({ className, color = "255,255,255", count = 2200 }: { className?: string; color?: string; count?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;

    const rand = mulberry32(42);
    const pts = Array.from({ length: count }, () => {
      const [r, y] = sampleProfile(rand());
      const a = rand() * Math.PI * 2;
      const jitter = 1 + (rand() - 0.5) * 0.04;
      return { r: r * jitter, y, a, s: 0.6 + rand() * 1.2 };
    });

    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    let visible = false;
    let rot = 0.6;
    let last = performance.now();

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const scale = Math.min(w * 0.55, h * 0.42);
      const cx = w / 2;
      const cy = h / 2;
      const tilt = 0.28;
      for (const p of pts) {
        const a = p.a + rot;
        const x = Math.cos(a) * p.r;
        const z = Math.sin(a) * p.r;
        const yy = p.y * Math.cos(tilt) - z * Math.sin(tilt);
        const zz = p.y * Math.sin(tilt) + z * Math.cos(tilt);
        const persp = 2.6 / (2.6 - zz * 0.8);
        const px = cx + x * scale * persp;
        const py = cy - yy * scale * persp;
        const depth = (zz + 1) / 2;
        ctx.fillStyle = `rgba(${color},${(0.12 + depth * 0.55).toFixed(3)})`;
        const s = p.s * persp * 1.3;
        ctx.fillRect(px, py, s, s);
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      rot += dt * 0.18;
      draw();
      if (visible) raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !reduced) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      } else {
        draw();
      }
    });
    io.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
    };
  }, [reduced, color, count]);

  return <canvas ref={canvas} className={className} aria-hidden="true" />;
}
