import { cn } from "@/lib/utils/cn";

/** Small technical index label: "03 / Connected factory". `light` for paper sections, where bright resin lacks contrast. */
export function SectionLabel({
  index,
  children,
  className,
  light = false,
}: {
  index: string;
  children: string;
  className?: string;
  light?: boolean;
}) {
  return (
    <p className={cn("label flex items-center gap-3", className)}>
      <span className={light ? "text-resin-deep" : "text-resin"}>{index}</span>
      <span className="h-px w-8 bg-current opacity-30" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
