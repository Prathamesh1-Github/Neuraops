"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  createFrameGeometry,
  createGrooveTexture,
  createPlateGeometry,
  createPreformGeometry,
} from "./geometry";

/** Values the owner animates (GSAP or React state); the stack eases toward them every frame. */
export type StackController = {
  reveal: number; // 0..1 lights and materials
  explode: number; // 0..1 separation
  active: number; // highlighted layer index, -1 for none
  related: number[]; // secondary highlighted layers
  labels: number; // 0..1 label opacity
  pillars: number; // 0..1 guide pillar reveal
  scan: number; // 0..1 scan ring position (bottom→top); <0 hidden
  spin: number; // radians per second of idle rotation
  rotation: number; // base Y rotation (radians)
};

export type StackLayer = { key: string; name: string; code: string };

type Props = {
  layers: readonly StackLayer[];
  heights: number[];
  controller: RefObject<StackController>;
  size?: number;
  gap?: number; // extra gap per plate at explode = 1
  forward?: number; // how far the active plate slides toward the camera
  forwardDir?: [number, number]; // world-space XZ direction toward the camera
  core?: "preform" | "rod";
  labelSide?: "right" | "left";
  labelDir?: [number, number]; // world-space XZ direction that reads as "screen right"
  labelPrefix?: (i: number) => string;
};

const BASE = new THREE.Color("#131f24");
const BASE_SIDE = new THREE.Color("#0f1a1f");
const RELATED = new THREE.Color("#1f2e34");
const ACTIVE = new THREE.Color("#0e6c77");
const ACTIVE_EMISSIVE = new THREE.Color("#0c424b");
const RESIN = new THREE.Color("#2db4be");
const RESIN_TINT = new THREE.Color("#83dce2");

const damp = (current: number, target: number, lambda: number, dt: number) =>
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

export function MouldStack({
  layers,
  heights,
  controller,
  size = 2.2,
  gap = 0.34,
  forward = 0,
  forwardDir = [0.707, 0.707],
  core = "preform",
  labelSide = "right",
  labelDir = [1, 0],
  labelPrefix,
}: Props) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const plates = useRef<(THREE.Mesh | null)[]>([]);
  const edges = useRef<(THREE.LineSegments | null)[]>([]);
  const labelEls = useRef<(HTMLDivElement | null)[]>([]);
  const labelBoxes = useRef<(HTMLDivElement | null)[]>([]);
  const labelGroups = useRef<(THREE.Group | null)[]>([]);
  const pillarRefs = useRef<(THREE.Mesh | null)[]>([]);
  const coreRef = useRef<THREE.Mesh>(null);
  const scanRef = useRef<THREE.Mesh>(null);

  const boreRadius = 0.36;
  const preformRadius = 0.2;
  const assembled = heights.reduce((a, b) => a + b, 0) + (heights.length - 1) * 0.012;

  const groove = useMemo(() => createGrooveTexture(), []);
  const geometries = useMemo(
    () => heights.map((h) => createPlateGeometry(size, h, boreRadius)),
    [heights, size],
  );
  const edgeGeometries = useMemo(() => geometries.map((g) => new THREE.EdgesGeometry(g, 40)), [geometries]);
  const materials = useMemo(
    () =>
      heights.map(() => [
        new THREE.MeshStandardMaterial({ color: BASE.clone(), metalness: 0.9, roughness: 0.32 }),
        new THREE.MeshStandardMaterial({
          color: BASE_SIDE.clone(),
          metalness: 0.85,
          roughness: 0.42,
          bumpMap: groove,
          bumpScale: 1.4,
          roughnessMap: groove,
        }),
      ]),
    [heights, groove],
  );
  const edgeMaterials = useMemo(
    () => heights.map(() => new THREE.LineBasicMaterial({ color: RESIN.clone(), transparent: true, opacity: 0 })),
    [heights],
  );
  const preformGeo = useMemo(() => createPreformGeometry(assembled * 0.98, preformRadius), [assembled]);
  const coreMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: RESIN.clone(),
        emissive: ACTIVE.clone(),
        emissiveIntensity: 0,
        metalness: 0.1,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 0.95,
      }),
    [],
  );
  const scanGeo = useMemo(() => createFrameGeometry(size + 0.18, 0.012), [size]);
  const scanMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: RESIN_TINT.clone(),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  const pillarMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#a5b3b8", metalness: 1, roughness: 0.22 }),
    [],
  );

  useEffect(
    () => () => {
      groove.dispose();
      geometries.forEach((g) => g.dispose());
      edgeGeometries.forEach((g) => g.dispose());
      materials.flat().forEach((m) => m.dispose());
      edgeMaterials.forEach((m) => m.dispose());
      preformGeo.dispose();
      coreMat.dispose();
      scanGeo.dispose();
      scanMat.dispose();
      pillarMat.dispose();
    },
    [groove, geometries, edgeGeometries, materials, edgeMaterials, preformGeo, coreMat, scanGeo, scanMat, pillarMat],
  );

  // Layer labels are plain DOM over the canvas, placed each frame from their 3D anchors.
  // (drei's <Html> gives each label its own React root, which React 19 warns about
  // when it is unmounted during the canvas's commit.)
  const gl = useThree((st) => st.gl);
  useEffect(() => {
    const host = gl.domElement.parentElement;
    if (!host) return;
    const boxes = layers.map((layer, i) => {
      const box = document.createElement("div");
      box.style.cssText = "position:absolute;top:0;left:0;z-index:20;pointer-events:none;will-change:transform;";
      const label = document.createElement("div");
      label.className = "stack-label";
      label.dataset.side = labelSide;
      label.setAttribute("aria-hidden", "true");
      label.style.opacity = "0";
      const code = document.createElement("span");
      code.className = "stack-label__code";
      const name = document.createElement("span");
      name.className = "stack-label__name";
      name.textContent = layer.name;
      label.append(code, name);
      box.append(label);
      host.append(box);
      labelEls.current[i] = label;
      return box;
    });
    labelBoxes.current = boxes;
    return () => {
      boxes.forEach((b) => b.remove());
      labelBoxes.current = [];
      labelEls.current = [];
    };
  }, [gl, layers, labelSide]);
  // Codes are set separately so an inline labelPrefix does not rebuild the labels.
  useEffect(() => {
    labelEls.current.forEach((el, i) => {
      const code = el?.querySelector(".stack-label__code");
      if (code) code.textContent = labelPrefix ? labelPrefix(i) : (layers[i]?.code ?? "");
    });
  }, [labelPrefix, layers]);
  const projected = useMemo(() => new THREE.Vector3(), []);

  // Eased internal state.
  const live = useRef({ reveal: 0, explode: 0, labels: 0, pillars: 0, rot: 0, hl: heights.map(() => 0), rel: heights.map(() => 0) });

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    const c = controller.current;
    const s = live.current;
    s.reveal = damp(s.reveal, c.reveal, 8, dt);
    s.explode = damp(s.explode, c.explode, 7, dt);
    s.labels = damp(s.labels, c.labels, 8, dt);
    s.pillars = damp(s.pillars, c.pillars, 6, dt);
    s.rot += c.spin * dt;

    state.scene.environmentIntensity = 0.15 + s.reveal * 0.95;

    if (inner.current) inner.current.rotation.y = c.rotation + s.rot;
    const theta = inner.current?.rotation.y ?? 0;
    // Convert the world-space "toward camera" direction into the rotating group's frame.
    const fx = forwardDir[0] * Math.cos(theta) - forwardDir[1] * Math.sin(theta);
    const fz = forwardDir[0] * Math.sin(theta) + forwardDir[1] * Math.cos(theta);

    const plateGap = 0.012 + s.explode * gap;
    const total = heights.reduce((a, b) => a + b, 0) + (heights.length - 1) * plateGap;
    let y = -total / 2;

    for (let i = 0; i < heights.length; i++) {
      const isActive = c.active === i;
      const isRelated = !isActive && c.related.includes(i);
      s.hl[i] = damp(s.hl[i], isActive ? 1 : 0, 7, dt);
      s.rel[i] = damp(s.rel[i], isRelated ? 1 : 0, 7, dt);

      const mesh = plates.current[i];
      if (mesh) {
        const push = s.hl[i] * forward;
        mesh.position.set(fx * push, y, fz * push);
        // Materials are reached through the mesh so the frame loop mutates scene objects, not render values.
        const [cap, side] = mesh.material as THREE.MeshStandardMaterial[];
        const dim = c.active >= 0 ? 1 - 0.35 * (1 - s.hl[i]) * (1 - s.rel[i]) : 1;
        cap.color.copy(BASE).lerp(RELATED, s.rel[i]).lerp(ACTIVE, s.hl[i]).multiplyScalar(dim);
        side.color.copy(BASE_SIDE).lerp(RELATED, s.rel[i]).lerp(ACTIVE, s.hl[i] * 0.85).multiplyScalar(dim);
        cap.emissive.copy(ACTIVE_EMISSIVE).multiplyScalar(s.hl[i] * 0.55);
        side.emissive.copy(ACTIVE_EMISSIVE).multiplyScalar(s.hl[i] * 0.4);
        cap.roughness = 0.32 - s.hl[i] * 0.12;
      }
      const edge = edges.current[i];
      if (edge) {
        edge.position.copy(mesh?.position ?? edge.position);
        const m = edge.material as THREE.LineBasicMaterial;
        m.color.copy(RESIN).lerp(RESIN_TINT, s.rel[i]);
        m.opacity = s.reveal * (0.06 + s.explode * 0.22) + s.hl[i] * 0.75 + s.rel[i] * 0.35;
      }
      const lg = labelGroups.current[i];
      if (lg) {
        const side = labelSide === "right" ? 1 : -1;
        const dist = side * (size * 0.72 + 0.35 + s.hl[i] * forward * 0.5);
        lg.position.set(labelDir[0] * dist, y + heights[i] / 2, labelDir[1] * dist);
        const box = labelBoxes.current[i];
        if (box) {
          lg.updateWorldMatrix(true, false);
          projected.setFromMatrixPosition(lg.matrixWorld).project(state.camera);
          const behind = projected.z > 1;
          box.style.display = behind ? "none" : "";
          if (!behind) {
            const px = ((projected.x + 1) / 2) * state.size.width;
            const py = ((1 - projected.y) / 2) * state.size.height;
            box.style.transform = `translate3d(${px}px,${py}px,0)`;
          }
        }
      }
      const el = labelEls.current[i];
      if (el) {
        el.style.opacity = String(Math.max(s.labels * (0.55 + 0.45 * Math.max(s.hl[i], s.rel[i])), 0));
        el.dataset.active = isActive ? "true" : "false";
      }
      y += heights[i] + plateGap;
    }

    // Guide pillars: the plates slide along them.
    const pillarH = total + 0.36;
    pillarRefs.current.forEach((p) => {
      if (!p) return;
      p.scale.set(1, Math.max(s.pillars, 0.0001) * pillarH, 1);
      p.visible = s.pillars > 0.01;
    });

    // Core: the preform (hero) or a light rod spanning the stack (platform).
    const coreMesh = coreRef.current;
    if (coreMesh) {
      if (core === "rod") coreMesh.scale.set(1, total + 0.2, 1);
      const cm = coreMesh.material as THREE.MeshPhysicalMaterial;
      cm.emissiveIntensity = s.reveal * (0.25 + s.explode * 0.55);
      cm.opacity = 0.35 + s.reveal * 0.6;
    }

    // Scan ring sweeping the stack to reveal its grooves.
    const scan = scanRef.current;
    if (scan) {
      const visible = c.scan >= 0 && c.scan <= 1;
      scan.visible = visible;
      if (visible) {
        scan.position.y = -total / 2 - 0.05 + c.scan * (total + 0.1);
        (scan.material as THREE.MeshBasicMaterial).opacity = Math.sin(c.scan * Math.PI) * 0.9;
      }
    }
  });

  const corner = size / 2 - 0.2;

  return (
    <group ref={outer}>
      <group ref={inner}>
        {heights.map((h, i) => (
          <group key={layers[i]?.key ?? i}>
            <mesh
              ref={(m) => {
                plates.current[i] = m;
              }}
              geometry={geometries[i]}
              material={materials[i]}
            />
            <lineSegments
              ref={(l) => {
                edges.current[i] = l;
              }}
              geometry={edgeGeometries[i]}
              material={edgeMaterials[i]}
            />
          </group>
        ))}
        {[
          [corner, corner],
          [-corner, corner],
          [corner, -corner],
          [-corner, -corner],
        ].map(([x, z], i) => (
          <mesh
            key={i}
            position={[x, 0, z]}
            ref={(m) => {
              pillarRefs.current[i] = m;
            }}
            material={pillarMat}
          >
            <cylinderGeometry args={[0.045, 0.045, 1, 20]} />
          </mesh>
        ))}
        {core === "preform" ? (
          <mesh ref={coreRef} geometry={preformGeo} material={coreMat} />
        ) : (
          <mesh ref={coreRef} material={coreMat}>
            <cylinderGeometry args={[0.035, 0.035, 1, 16]} />
          </mesh>
        )}
        <mesh ref={scanRef} geometry={scanGeo} material={scanMat} />
      </group>

      {/* Empty anchors: the frame loop projects these to place the DOM labels. */}
      {layers.map((layer, i) => (
        <group
          key={layer.key}
          ref={(g) => {
            labelGroups.current[i] = g;
          }}
        />
      ))}
    </group>
  );
}
