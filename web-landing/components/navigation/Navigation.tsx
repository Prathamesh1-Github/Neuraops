"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { DemoButton } from "@/components/ui/DemoButton";
import { NAV_LINKS, SIGN_IN_URL } from "@/lib/constants/site";
import { cn } from "@/lib/utils/cn";

export function Navigation() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mobile menu: lock scroll, close on Escape, return focus to the toggle.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    html.style.overflow = "hidden";
    menuRef.current?.querySelector<HTMLElement>("a,button")?.focus();
    const toggle = toggleRef.current;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      html.style.overflow = "";
      window.removeEventListener("keydown", onKey);
      toggle?.focus();
    };
  }, [open]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-500",
        scrolled || open
          ? "border-b border-white/[0.07] bg-ink-950/92 backdrop-blur-xl"
          : "border-b border-transparent bg-transparent",
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[3px] focus:bg-paper focus:px-4 focus:py-2 focus:text-ink-950"
      >
        Skip to content
      </a>
      <nav
        aria-label="Primary"
        className="mx-auto flex h-[var(--nav-h)] max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-10"
      >
        <a href="#top" className="text-paper" aria-label="Napsoroq, back to top">
          <Wordmark className="text-[15px]" />
        </a>

        <ul className="hidden items-center gap-9 md:flex">
          {NAV_LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className="group relative py-2 text-[0.875rem] text-steel-300 transition-colors hover:text-paper"
              >
                {l.label}
                <span className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-resin transition-transform duration-500 ease-expo group-hover:scale-x-100" />
              </a>
            </li>
          ))}
        </ul>

        <div className="hidden items-center gap-6 md:flex">
          <a href={SIGN_IN_URL} className="text-[0.875rem] text-steel-300 transition-colors hover:text-paper">
            Sign in
          </a>
          <DemoButton className="min-h-10 px-4 text-[0.8125rem]" arrow={false}>
            Request a Demo
          </DemoButton>
        </div>

        <button
          ref={toggleRef}
          type="button"
          className="inline-flex h-11 w-11 items-center justify-center rounded-[3px] text-paper md:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>

      <div
        id="mobile-menu"
        ref={menuRef}
        hidden={!open}
        className="h-[calc(100dvh-var(--nav-h))] overflow-y-auto border-t border-white/[0.07] bg-ink-950 px-4 pb-10 pt-6 md:hidden"
      >
        <ul className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
          {NAV_LINKS.map((l, i) => (
            <li key={l.href}>
              <a
                href={l.href}
                onClick={() => setOpen(false)}
                className="flex items-baseline justify-between py-5 text-3xl font-semibold tracking-[-0.03em] text-paper"
              >
                {l.label}
                <span className="label text-steel-500">0{i + 1}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="mt-8 grid gap-3">
          <DemoButton onClick={() => setOpen(false)} className="w-full">
            Request a Demo
          </DemoButton>
          <a
            href={SIGN_IN_URL}
            className="inline-flex min-h-12 items-center justify-center rounded-[3px] border border-white/20 text-paper"
          >
            Sign in
          </a>
        </div>
      </div>
    </header>
  );
}
