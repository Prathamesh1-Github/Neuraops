"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mulberry32 } from "@/lib/utils/cn";

/** Resin-teal pixel fragments drifting up around the object. Opacity follows `level.current.particles`. */
export function Particles({
  count = 520,
  radius = 2.6,
  height = 5,
  level,
}: {
  count?: number;
  radius?: number;
  height?: number;
  level: RefObject<{ particles: number }>;
}) {
  const points = useRef<THREE.Points>(null);
  const { geometry, speeds } = useMemo(() => {
    const rand = mulberry32(7);
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.3 + Math.pow(rand(), 0.7) * radius;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (rand() - 0.5) * height;
      pos[i * 3 + 2] = Math.sin(a) * r;
      spd[i] = 0.05 + rand() * 0.16;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return { geometry: g, speeds: spd };
  }, [count, radius, height]);

  const material = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: "#6fd0d8",
        size: 0.028,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  useFrame((_, rawDt) => {
    const pts = points.current;
    if (!pts) return;
    const dt = Math.min(rawDt, 0.05);
    const mat = pts.material as THREE.PointsMaterial;
    const target = level.current.particles;
    mat.opacity += (target * 0.85 - mat.opacity) * (1 - Math.exp(-4 * dt));
    if (mat.opacity < 0.005) return;
    const attr = pts.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < speeds.length; i++) {
      let y = arr[i * 3 + 1] + speeds[i] * dt;
      if (y > height / 2) y -= height;
      arr[i * 3 + 1] = y;
    }
    attr.needsUpdate = true;
    pts.rotation.y += dt * 0.03;
  });

  return <points ref={points} geometry={geometry} material={material} />;
}
