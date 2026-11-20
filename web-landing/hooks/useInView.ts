"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Tracks whether an element is near the viewport. With `once`, it latches true
 * (used to mount heavy scenes lazily); otherwise it follows visibility
 * (used to pause render loops off screen).
 */
export function useInView(
  ref: RefObject<Element | null>,
  { rootMargin = "200px", once = false }: { rootMargin?: string; once?: boolean } = {},
): boolean {
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin, once]);

  return inView;
}
