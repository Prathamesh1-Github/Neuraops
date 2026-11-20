"use client";

import { useEffect, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { MouldStack, type StackController } from "./MouldStack";
import { StudioLights } from "./StudioLights";
import { PLATFORM_LAYERS } from "@/lib/constants/content";

const HEIGHTS = [0.2, 0.16, 0.2, 0.16, 0.16, 0.16, 0.2];

export default function PlatformScene({
  active,
  related,
  running,
  reduced,
}: {
  active: number;
  related: number[];
  running: boolean;
  reduced: boolean;
}) {
  const controller = useRef<StackController>({
    reveal: 1,
    explode: 1,
    active,
    related,
    labels: 1,
    pillars: 1,
    scan: -1,
    spin: 0,
    rotation: 0,
  });

  useEffect(() => {
    controller.current.active = active;
    controller.current.related = related;
  }, [active, related]);

  return (
    <Canvas
      frameloop={running ? "always" : "never"}
      dpr={[1, 1.75]}
      orthographic
      camera={{ position: [6, 4.4, 6], zoom: 96, near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: true }}
      onCreated={({ gl, camera }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        camera.lookAt(0, -0.1, 0);
      }}
      aria-hidden="true"
    >
      <StudioLights reveal={controller} accent={0.1} />
      <group position={[-0.55, -0.1, 0.55]}>
        <MouldStack
          layers={PLATFORM_LAYERS}
          heights={HEIGHTS}
          controller={controller}
          size={2}
          gap={0.36}
          forward={reduced ? 0.3 : 0.55}
          forwardDir={[0.707, 0.707]}
          core="rod"
          labelSide="right"
          labelDir={[0.707, -0.707]}
        />
      </group>
    </Canvas>
  );
}
