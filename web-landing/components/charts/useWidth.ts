"use client";

import { useEffect, useState, type RefObject } from "react";

/** Width of an element, tracked with ResizeObserver. */
export function useWidth(ref: RefObject<HTMLElement | null>, initial = 480): number {
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
