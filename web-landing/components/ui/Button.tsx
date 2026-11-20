import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";

type Variant = "primary" | "ghost" | "light" | "dark";

const styles: Record<Variant, string> = {
  primary:
    "bg-resin text-ink-950 hover:bg-resin-bright shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]",
  ghost: "border border-white/20 text-paper hover:border-white/50 hover:bg-white/5",
  light: "bg-paper text-ink-950 hover:bg-white",
  dark: "bg-ink-950 text-paper hover:bg-ink-800",
};

const base =
  "group relative inline-flex min-h-12 items-center justify-center gap-3 rounded-[3px] px-6 text-[0.9375rem] font-medium tracking-[-0.01em] transition-[background-color,border-color,color] duration-300";

function Arrow() {
  return (
    <span className="relative inline-flex h-4 w-4 overflow-hidden" aria-hidden="true">
      <ArrowUpRight className="absolute h-4 w-4 transition-transform duration-500 ease-expo group-hover:-translate-y-4 group-hover:translate-x-4" />
      <ArrowUpRight className="absolute h-4 w-4 -translate-x-4 translate-y-4 transition-transform duration-500 ease-expo group-hover:translate-x-0 group-hover:translate-y-0" />
    </span>
  );
}

export function ButtonLink({
  variant = "primary",
  className,
  children,
  arrow = true,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; arrow?: boolean; children: ReactNode }) {
  return (
    <Link className={cn(base, styles[variant], className)} {...props}>
      {children}
      {arrow && <Arrow />}
    </Link>
  );
}

export function Button({
  variant = "primary",
  className,
  children,
  arrow = true,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; arrow?: boolean }) {
  return (
    <button type="button" className={cn(base, styles[variant], className)} {...props}>
      {children}
      {arrow && <Arrow />}
    </button>
  );
}
