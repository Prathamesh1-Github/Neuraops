import { cn } from "@/lib/utils/cn";

/**
 * Napsoroq wordmark: a mould-plate glyph (two plates and a cavity) and the
 * name in tracked uppercase. Used unchanged in navigation and footer.
 */
export function Wordmark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[1.35em] w-[1.35em] shrink-0">
        <rect x="2.5" y="3" width="19" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <rect x="2.5" y="14" width="19" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <rect x="9.5" y="7.5" width="5" height="9" rx="2.5" fill="var(--resin)" />
      </svg>
      {!compact && <span className="font-semibold tracking-[0.22em] text-[0.95em]">NAPSOROQ</span>}
      <span className="sr-only">Napsoroq</span>
    </span>
  );
}
