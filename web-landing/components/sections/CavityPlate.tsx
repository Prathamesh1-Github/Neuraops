/** Top view of an 8-cavity mould plate: bolt holes, cavity ring, cooling channels. Decorative. */
export function CavityPlate({ className }: { className?: string }) {
  const cavities = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return { x: 300 + Math.cos(a) * 150, y: 300 + Math.sin(a) * 150 };
  });
  const line = "rgb(243 246 247 / 0.14)";
  return (
    <svg viewBox="0 0 600 600" className={className} aria-hidden="true">
      <rect x="40" y="40" width="520" height="520" rx="18" fill="none" stroke={line} />
      <rect x="64" y="64" width="472" height="472" rx="10" fill="none" stroke={line} strokeDasharray="2 6" />
      {[
        [80, 80],
        [520, 80],
        [80, 520],
        [520, 520],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="16" fill="none" stroke={line} />
          <circle cx={x} cy={y} r="7" fill="none" stroke={line} />
        </g>
      ))}
      {/* Cooling channels */}
      {[150, 250, 350, 450].map((y) => (
        <line key={y} x1="40" y1={y} x2="560" y2={y} stroke="rgb(45 180 190 / 0.18)" strokeDasharray="10 8" />
      ))}
      <circle cx="300" cy="300" r="150" fill="none" stroke={line} />
      <circle cx="300" cy="300" r="34" fill="none" stroke="rgb(45 180 190 / 0.55)" />
      <circle cx="300" cy="300" r="10" fill="rgb(45 180 190 / 0.7)" />
      {cavities.map((c, i) => (
        <g key={i}>
          <line x1="300" y1="300" x2={c.x} y2={c.y} stroke="rgb(45 180 190 / 0.35)" />
          <circle cx={c.x} cy={c.y} r="40" fill="none" stroke={line} />
          <circle cx={c.x} cy={c.y} r="28" fill="none" stroke="rgb(243 246 247 / 0.22)" />
          <circle cx={c.x} cy={c.y} r="14" fill="rgb(45 180 190 / 0.12)" stroke="rgb(45 180 190 / 0.5)" />
        </g>
      ))}
    </svg>
  );
}
