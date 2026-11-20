"use client";

import { useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import type * as THREE from "three";

/**
 * A dark studio: one soft overhead key, a thin vertical strip that draws long
 * reflections down the chamfers, and resin rims from behind. No HDR download.
 */
export function StudioLights({
  reveal,
  accent = 1,
}: {
  reveal: RefObject<{ reveal: number }>;
  /** Scales the resin light so a highlighted part can stand out against neutral metal. */
  accent?: number;
}) {
  const key = useRef<THREE.DirectionalLight>(null);
  const rim = useRef<THREE.SpotLight>(null);
  const fill = useRef<THREE.PointLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const v = useRef(0);

  useFrame((_, dt) => {
    v.current += (reveal.current.reveal - v.current) * (1 - Math.exp(-6 * Math.min(dt, 0.05)));
    const r = v.current;
    if (key.current) key.current.intensity = 2.4 * r;
    if (rim.current) rim.current.intensity = 70 * r * accent;
    if (fill.current) fill.current.intensity = 6 * r * accent;
    if (amb.current) amb.current.intensity = 0.06 + 0.1 * r;
  });

  return (
    <>
      <ambientLight ref={amb} intensity={0} />
      <directionalLight ref={key} position={[3, 6, 3]} intensity={0} color="#f3f6f7" />
      <spotLight ref={rim} position={[-4, 2.5, -4]} angle={0.7} penumbra={1} intensity={0} color="#2db4be" />
      <pointLight ref={fill} position={[2.5, -1.8, 2]} intensity={0} color="#0e6c77" distance={9} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#ffffff" position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[8, 5, 1]} />
        <Lightformer form="rect" intensity={3} color="#ffffff" position={[-5, 1, 2]} rotation-y={Math.PI / 2} scale={[0.35, 9, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#e4f3f4" position={[5, 0.5, 3]} rotation-y={-Math.PI / 2} scale={[0.25, 7, 1]} />
        <Lightformer form="rect" intensity={4 * accent} color="#2db4be" position={[2, 1, -6]} scale={[6, 1.2, 1]} />
        <Lightformer form="ring" intensity={1.2 * accent} color="#83dce2" position={[0, -5, 0]} rotation-x={-Math.PI / 2} scale={4} />
      </Environment>
    </>
  );
}
