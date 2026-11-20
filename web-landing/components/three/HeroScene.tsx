"use client";

import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { MouldStack } from "./MouldStack";
import { StudioLights } from "./StudioLights";
import { Particles } from "./Particles";
import { HERO_HEIGHTS, HERO_LAYERS, heroStage } from "@/lib/animations/heroState";

function Rig() {
  const group = useRef<THREE.Group>(null);
  const pointer = useRef({ x: 0, y: 0 });
  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const k = 1 - Math.exp(-3 * Math.min(dt, 0.05));
    pointer.current.x += (state.pointer.x - pointer.current.x) * k;
    pointer.current.y += (state.pointer.y - pointer.current.y) * k;
    // Scroll lifts and tilts the object away as the hero leaves.
    g.position.y = heroStage.lift * 1.6;
    g.rotation.x = 0.06 + heroStage.lift * 0.35 - pointer.current.y * 0.05;
    g.rotation.z = pointer.current.x * 0.03;
  });
  return (
    <group ref={group}>
      <MouldStack
        layers={HERO_LAYERS}
        heights={HERO_HEIGHTS}
        controller={{ current: heroStage }}
        gap={0.36}
        core="preform"
        labelSide="right"
          labelDir={[0.773, -0.635]}
      />
      <Particles level={{ current: heroStage }} />
    </group>
  );
}

export default function HeroScene({ running, lowPower }: { running: boolean; lowPower: boolean }) {
  return (
    <Canvas
      frameloop={running ? "always" : "never"}
      dpr={lowPower ? [1, 1.5] : [1, 2]}
      camera={{ position: lowPower ? [5.4, 2.6, 6.6] : [4.6, 2.2, 5.6], fov: 34, near: 0.1, far: 50 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl, camera }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        camera.lookAt(0, 0.05, 0);
      }}
      aria-hidden="true"
    >
      <StudioLights reveal={{ current: heroStage }} />
      <Rig />
    </Canvas>
  );
}
