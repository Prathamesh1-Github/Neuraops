import * as THREE from "three";

/** A mould plate: a rounded square slab with a central bore, chamfered edges. Lies flat (Y up). */
export function createPlateGeometry(size: number, height: number, boreRadius: number): THREE.ExtrudeGeometry {
  const r = 0.12;
  const h = size / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);
  const bore = new THREE.Path();
  bore.absarc(0, 0, boreRadius, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const bevel = Math.min(0.025, height * 0.18);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 40,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0); // base sits at y = 0
  geo.computeVertexNormals();
  return geo;
}

/** A thin rectangular frame used as the scanning ring around the stack. */
export function createFrameGeometry(size: number, width: number): THREE.ShapeGeometry {
  const h = size / 2;
  const outer = new THREE.Shape();
  outer.moveTo(-h, -h);
  outer.lineTo(h, -h);
  outer.lineTo(h, h);
  outer.lineTo(-h, h);
  outer.closePath();
  const i = h - width;
  const inner = new THREE.Path();
  inner.moveTo(-i, -i);
  inner.lineTo(-i, i);
  inner.lineTo(i, i);
  inner.lineTo(i, -i);
  inner.closePath();
  outer.holes.push(inner);
  const geo = new THREE.ShapeGeometry(outer);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * A PET preform profile (half-section) turned on a lathe: thread finish,
 * support ring, tapered body and rounded base. Height ≈ `height`, centred at y = 0.
 */
export function createPreformGeometry(height: number, radius: number): THREE.LatheGeometry {
  const H = height;
  const R = radius;
  const pts: [number, number][] = [
    [0, 0],
    [R * 0.55, 0.01 * H],
    [R * 0.86, 0.06 * H],
    [R * 0.96, 0.14 * H],
    [R * 1.0, 0.26 * H],
    [R * 1.02, 0.66 * H],
    [R * 1.08, 0.72 * H], // transition
    [R * 1.08, 0.75 * H],
    [R * 1.42, 0.755 * H], // support ring
    [R * 1.42, 0.785 * H],
    [R * 1.1, 0.79 * H],
  ];
  // Thread finish: a few raised crests.
  const threadStart = 0.8;
  for (let t = 0; t < 4; t++) {
    const y = threadStart + t * 0.045;
    pts.push([R * 1.1, y * H], [R * 1.22, (y + 0.012) * H], [R * 1.22, (y + 0.022) * H], [R * 1.1, (y + 0.034) * H]);
  }
  pts.push([R * 1.1, 0.995 * H], [R * 0.82, H], [R * 0.82, 0.97 * H]);
  const vectors = pts.map(([x, y]) => new THREE.Vector2(x, y - H / 2));
  return new THREE.LatheGeometry(vectors, 64);
}

/** Fine machined grooves as a tiling bump/roughness map. Client only. */
export function createGrooveTexture(): THREE.CanvasTexture {
  const w = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = 8;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, w, 8);
  const lines = 16;
  for (let i = 0; i < lines; i++) {
    const x = (i / lines) * w;
    const g = ctx.createLinearGradient(x, 0, x + w / lines, 0);
    g.addColorStop(0, "#5a5a5a");
    g.addColorStop(0.2, "#d0d0d0");
    g.addColorStop(0.5, "#9a9a9a");
    g.addColorStop(1, "#6a6a6a");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w / lines, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 1);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
