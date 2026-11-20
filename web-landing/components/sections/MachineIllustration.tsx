/**
 * Side elevation of a horizontal toggle-clamp injection-moulding machine.
 * Parts the floor-section timeline animates carry data-* hooks:
 *   data-moving   moving platen + core half
 *   data-toggle   toggle linkage (points tweened)
 *   data-fill     melt filling the cavities
 *   data-eject    preforms that drop on ejection
 *   data-screw    screw flights (translated to suggest rotation)
 *   data-heater   heater bands (glow)
 */
export function MachineIllustration() {
  const stroke = "rgb(243 246 247 / 0.55)";
  const faint = "rgb(243 246 247 / 0.18)";
  const metal = "url(#mi-metal)";

  return (
    <svg viewBox="0 0 1200 520" className="h-auto w-full" role="img" aria-labelledby="mi-title mi-desc">
      <title id="mi-title">Injection-moulding machine</title>
      <desc id="mi-desc">
        A horizontal injection-moulding machine: resin hopper, heated barrel with screw, nozzle, a two-part preform mould between
        the fixed and moving platens, toggle clamp and tie bars, mounted on a machine bed.
      </desc>
      <defs>
        <linearGradient id="mi-metal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#25353c" />
          <stop offset="0.5" stopColor="#15232a" />
          <stop offset="1" stopColor="#0e191d" />
        </linearGradient>
        <linearGradient id="mi-barrel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f4047" />
          <stop offset="0.45" stopColor="#1c2b30" />
          <stop offset="1" stopColor="#0f1a1f" />
        </linearGradient>
        <linearGradient id="mi-melt" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#83dce2" />
          <stop offset="1" stopColor="#2db4be" />
        </linearGradient>
        <pattern id="mi-flights" width="22" height="34" patternUnits="userSpaceOnUse">
          <rect width="22" height="34" fill="#121e23" />
          <path d="M0 34 L14 0 L22 0 L8 34 Z" fill="#3f525a" />
        </pattern>
        <pattern id="mi-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke={faint} strokeWidth="1" />
        </pattern>
        <clipPath id="mi-window">
          <rect x="690" y="236" width="250" height="34" rx="2" />
        </clipPath>
      </defs>

      {/* Floor and dimension lines */}
      <line x1="0" y1="470" x2="1200" y2="470" stroke={faint} />
      <g stroke={faint} strokeWidth="1">
        <line x1="60" y1="492" x2="1140" y2="492" />
        <line x1="60" y1="486" x2="60" y2="498" />
        <line x1="1140" y1="486" x2="1140" y2="498" />
      </g>
      <text x="600" y="512" textAnchor="middle" fill="rgb(243 246 247 / 0.35)" style={{ font: "500 11px var(--font-geist-mono), monospace", letterSpacing: "0.14em" }}>
        M-04 · 250 T TOGGLE CLAMP · 8-CAVITY PREFORM MOULD
      </text>

      {/* Machine bed */}
      <rect x="60" y="380" width="1080" height="64" rx="3" fill={metal} stroke={stroke} />
      <rect x="60" y="380" width="1080" height="64" rx="3" fill="url(#mi-hatch)" opacity="0.35" />
      {[90, 320, 620, 900, 1100].map((x) => (
        <rect key={x} x={x - 14} y="444" width="28" height="26" fill="#111d22" stroke={stroke} />
      ))}
      <rect x="380" y="392" width="150" height="40" fill="#0a1215" stroke={faint} />
      <text x="455" y="417" textAnchor="middle" fill="rgb(243 246 247 / 0.35)" style={{ font: "500 9px var(--font-geist-mono), monospace", letterSpacing: "0.12em" }}>
        DISCHARGE
      </text>

      {/* Rear platen */}
      <rect x="110" y="150" width="44" height="230" rx="2" fill={metal} stroke={stroke} />
      {/* Tie bars */}
      <rect x="130" y="180" width="420" height="10" fill="url(#mi-barrel)" stroke={stroke} strokeWidth="0.8" />
      <rect x="130" y="340" width="420" height="10" fill="url(#mi-barrel)" stroke={stroke} strokeWidth="0.8" />
      {/* Clamp cylinder */}
      <rect x="66" y="232" width="48" height="66" rx="3" fill={metal} stroke={stroke} />

      {/* Toggle linkage (points tweened between locked and open) */}
      <g fill="none" stroke="rgb(243 246 247 / 0.7)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <polyline data-toggle="upper" points="154,214 257,219 360,214" />
        <polyline data-toggle="lower" points="154,316 257,311 360,316" />
      </g>

      {/* Moving platen + core half (drawn closed; translated left to open) */}
      <g data-moving>
        <rect x="360" y="160" width="40" height="220" rx="2" fill={metal} stroke={stroke} />
        <rect x="400" y="196" width="76" height="138" fill="#18262c" stroke={stroke} />
        <line x1="438" y1="196" x2="438" y2="334" stroke={faint} />
        {[214, 246, 278, 310].map((y) => (
          <rect key={y} x="476" y={y} width="26" height="10" rx="3" fill="#223238" stroke={faint} />
        ))}
        {/* Preforms ride out on the cores, then drop at ejection */}
        {[214, 246, 278, 310].map((y, i) => (
          <g key={y} data-eject={i}>
            <path d={`M478 ${y - 2} h22 q6 0 6 7 q0 7 -6 7 h-22 z`} fill="#2db4be" />
            <rect x="474" y={y - 4} width="4" height="18" fill="#83dce2" />
          </g>
        ))}
      </g>

      {/* Fixed half: cavity plate on the fixed platen */}
      <rect x="476" y="196" width="34" height="138" fill="#18262c" stroke={stroke} />
      <line x1="476" y1="196" x2="476" y2="334" stroke="rgb(131 220 226 / 0.5)" />
      {[214, 246, 278, 310].map((y) => (
        <g key={y}>
          <rect x="476" y={y - 4} width="32" height="18" fill="#0a1215" />
          <rect data-fill x="476" y={y - 4} width="32" height="18" fill="url(#mi-melt)" style={{ transformBox: "fill-box", transformOrigin: "right center" }} />
        </g>
      ))}
      <rect x="510" y="150" width="44" height="230" rx="2" fill={metal} stroke={stroke} />

      {/* Safety guard window */}
      <rect x="160" y="128" width="400" height="244" rx="3" fill="rgb(45 180 190 / 0.03)" stroke="rgb(131 220 226 / 0.22)" strokeDasharray="4 6" />

      {/* Nozzle and sprue */}
      <path d="M554 258 L578 250 L578 280 L554 272 Z" fill="#1f2e34" stroke={stroke} />
      <rect data-heater="nozzle" x="560" y="252" width="10" height="26" fill="#36474e" />

      {/* Barrel */}
      <rect x="578" y="232" width="380" height="66" rx="4" fill="url(#mi-barrel)" stroke={stroke} />
      {/* Heater bands */}
      {[600, 646, 692, 738, 784, 830, 876].map((x, i) => (
        <rect key={x} data-heater={i} x={x} y="226" width="26" height="78" rx="2" fill="#223238" stroke={faint} />
      ))}
      {/* Cutaway showing the screw */}
      <rect x="690" y="236" width="250" height="34" rx="2" fill="#091114" stroke="rgb(131 220 226 / 0.5)" />
      <g clipPath="url(#mi-window)">
        <rect data-screw x="660" y="236" width="320" height="34" fill="url(#mi-flights)" />
        <rect x="690" y="250" width="250" height="6" fill="rgb(45 180 190 / 0.18)" />
      </g>
      <text x="815" y="290" textAnchor="middle" fill="rgb(131 220 226 / 0.8)" style={{ font: "500 9px var(--font-geist-mono), monospace", letterSpacing: "0.14em" }}>
        SCREW · CUTAWAY
      </text>

      {/* Feed throat + hopper */}
      <rect x="902" y="196" width="36" height="36" fill="#18262c" stroke={stroke} />
      <path d="M868 70 L972 70 L944 196 L896 196 Z" fill={metal} stroke={stroke} />
      <path d="M876 92 L964 92" stroke={faint} />
      {Array.from({ length: 18 }, (_, i) => (
        <circle key={i} cx={884 + ((i * 37) % 76)} cy={104 + ((i * 23) % 60)} r="2.2" fill="rgb(243 246 247 / 0.4)" />
      ))}
      <text x="920" y="58" textAnchor="middle" fill="rgb(243 246 247 / 0.4)" style={{ font: "500 9px var(--font-geist-mono), monospace", letterSpacing: "0.14em" }}>
        PET RESIN
      </text>

      {/* Injection unit drive */}
      <rect x="958" y="222" width="150" height="86" rx="3" fill={metal} stroke={stroke} />
      <rect x="1108" y="240" width="26" height="50" rx="2" fill="#18262c" stroke={stroke} />
      <rect x="958" y="308" width="150" height="72" fill="#121d22" stroke={faint} />

      {/* HMI / controller */}
      <g>
        <rect x="600" y="96" width="150" height="96" rx="3" fill="#0f1a1f" stroke={stroke} />
        <rect x="610" y="106" width="130" height="62" fill="#091114" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={i} x={618 + i * 17} y={150 - [18, 26, 22, 34, 30, 38, 36][i]} width="10" height={[18, 26, 22, 34, 30, 38, 36][i]} fill={i === 6 ? "#2db4be" : "#36474e"} />
        ))}
        <circle cx="616" cy="180" r="4" fill="#41aa79" />
        <rect x="628" y="177" width="60" height="6" fill={faint} />
        <line x1="675" y1="192" x2="675" y2="226" stroke={stroke} />
      </g>
    </svg>
  );
}
