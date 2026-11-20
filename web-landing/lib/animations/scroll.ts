"use client";

import type Lenis from "lenis";

let lenis: Lenis | null = null;

export function setLenis(instance: Lenis | null) {
  lenis = instance;
}

/** Scrolls to a section by id (or "#id"), using Lenis when smooth scrolling is on. */
export function scrollToId(idOrHash: string) {
  const id = idOrHash.replace(/^#/, "");
  const el = id === "top" ? document.body : document.getElementById(id);
  if (!el) return;
  if (lenis) {
    lenis.scrollTo(id === "top" ? 0 : el, { duration: 1.4 });
  } else {
    if (id === "top") window.scrollTo({ top: 0 });
    else el.scrollIntoView();
  }
  // Move focus for keyboard and screen-reader users without jumping the page.
  if (id !== "top") {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
  history.replaceState(null, "", id === "top" ? location.pathname : `#${id}`);
}
