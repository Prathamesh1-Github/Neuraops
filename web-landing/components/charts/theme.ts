export type ChartTheme = "light" | "dark";

/** Validated series colours (see globals.css) and recessive ink for axes/grid. */
export const CHART = {
  light: {
    series: ["#008ea1", "#bd7206"],
    grid: "rgb(11 21 25 / 0.08)",
    axis: "rgb(11 21 25 / 0.25)",
    text: "rgb(11 21 25 / 0.55)",
    ink: "#0b1519",
    surface: "#f3f6f7",
    tooltip: "bg-ink-950 text-paper",
    reference: "rgb(11 21 25 / 0.45)",
  },
  dark: {
    series: ["#1aa3b0", "#c4821c"],
    grid: "rgb(255 255 255 / 0.06)",
    axis: "rgb(255 255 255 / 0.18)",
    text: "rgb(243 246 247 / 0.5)",
    ink: "#f3f6f7",
    surface: "#111d22",
    tooltip: "bg-paper text-ink-950",
    reference: "rgb(243 246 247 / 0.45)",
  },
} as const;
