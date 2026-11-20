import { cn } from "@/lib/utils/cn";

type Layer = { key: string; name: string; code: string };

/**
 * Isometric SVG version of the plate stack. Used on small screens, when WebGL
 * is unavailable, and while the 3D scene loads. Highlighting is CSS-transitioned.
 */
export function StackFallback({
  layers,
  active = -1,
  related = [],
  className,
  showLabels = true,
  explode = 1,
}: {
  layers: readonly Layer[];
  active?: number;
  related?: number[];
  className?: string;
  showLabels?: boolean;
  explode?: number;
}) {
  const w = 150; // half-width of the rhombus
  const d = 76; // half-depth
  const t = 16; // plate thickness
  const step = 20 + explode * 26;
  const n = layers.length;
  const top = 40;
  const cx = 200;
  const height = top + (n - 1) * step + d * 2 + t + 40;

  return (
    <svg
      viewBox={`0 0 ${showLabels ? 620 : 400} ${height}`}
      className={cn("h-auto w-full", className)}
      role="img"
      aria-label={`Layered platform: ${layers.map((l) => l.name).join(", ")}`}
    >
      <defs>
        <linearGradient id="sf-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#223238" />
          <stop offset="1" stopColor="#121d22" />
        </linearGradient>
        <linearGradient id="sf-top-active" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2db4be" />
          <stop offset="1" stopColor="#0b5a63" />
        </linearGradient>
      </defs>
      {/* Central core through the bores */}
      <line
        x1={cx}
        y1={top + d}
        x2={cx}
        y2={top + (n - 1) * step + d}
        stroke="#2db4be"
        strokeWidth={2}
        opacity={0.6}
      />
      {layers
        .map((layer, i) => ({ layer, i }))
        .map(({ layer, i }) => {
          // i = 0 is the bottom layer and is drawn first, so higher plates overlap it.
          const y = top + (n - 1 - i) * step;
          const isActive = i === active;
          const isRelated = related.includes(i);
          const dim = active >= 0 && !isActive && !isRelated;
          const topFace = `${cx},${y} ${cx + w},${y + d} ${cx},${y + 2 * d} ${cx - w},${y + d}`;
          const left = `${cx - w},${y + d} ${cx},${y + 2 * d} ${cx},${y + 2 * d + t} ${cx - w},${y + d + t}`;
          const right = `${cx},${y + 2 * d} ${cx + w},${y + d} ${cx + w},${y + d + t} ${cx},${y + 2 * d + t}`;
          return (
            <g
              key={layer.key}
              style={{
                transform: isActive ? "translate(-14px, 10px)" : "none",
                transition: "transform 700ms cubic-bezier(0.16,1,0.3,1), opacity 500ms",

              }}
            >
              <polygon points={left} fill={isActive ? "#0c424b" : dim ? "#0a1215" : "#0d171b"} />
              <polygon points={right} fill={isActive ? "#0d5560" : dim ? "#121216" : "#142126"} />
              <polygon
                points={topFace}
                fill={isActive ? "url(#sf-top-active)" : "url(#sf-top)"}
                stroke={isActive ? "#83dce2" : isRelated ? "#2db4be" : dim ? "rgb(255 255 255 / 0.07)" : "rgb(255 255 255 / 0.14)"}
                strokeWidth={isActive || isRelated ? 1.25 : 1}
              />
              <ellipse cx={cx} cy={y + d} rx={22} ry={11} fill="#0b1519" opacity={0.9} />
              {showLabels && (
                <g>
                  <line
                    x1={cx + w + 8}
                    y1={y + d + t / 2}
                    x2={cx + w + 30}
                    y2={y + d + t / 2}
                    stroke={isActive ? "#2db4be" : "rgb(255 255 255 / 0.2)"}
                  />
                  <text
                    x={cx + w + 38}
                    y={y + d + t / 2 + 6}
                    fill={isActive ? "#f3f6f7" : dim ? "#6a7b81" : "#b6c5c8"}
                    style={{ font: "500 18px var(--font-geist-mono), monospace", letterSpacing: "0.04em" }}
                  >
                    {layer.code} {layer.name.toUpperCase()}
                  </text>
                </g>
              )}
            </g>
          );
        })}
    </svg>
  );
}
