import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { BUILD_YEAR, CONTACT_EMAIL, SECTION, SIGN_IN_URL } from "@/lib/constants/site";

const COLUMNS = [
  {
    title: "Platform",
    links: [
      { label: "Connected factory", href: `/#${SECTION.flow}` },
      { label: "Product", href: `/#${SECTION.product}` },
      { label: "Layered platform", href: `/#${SECTION.layers}` },
      { label: "Intelligence", href: `/#${SECTION.intelligence}` },
    ],
  },
  {
    title: "Manufacturing",
    links: [
      { label: "Factory floor", href: `/#${SECTION.floor}` },
      { label: "Production & OEE", href: `/#${SECTION.floor}` },
      { label: "Business outcomes", href: `/#${SECTION.outcomes}` },
      { label: "About", href: `/#${SECTION.statement}` },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-white/[0.07] bg-ink-950 text-paper">
      <div className="mx-auto max-w-[1440px] px-4 pb-10 pt-16 sm:px-6 md:pt-24 lg:px-10">
        <div className="grid gap-12 md:grid-cols-12">
          <div className="md:col-span-5">
            <Link href="/#top" aria-label="Napsoroq home">
              <Wordmark className="text-lg" />
            </Link>
            <p className="mt-6 max-w-[28rem] text-steel-400">
              The manufacturing ERP for plastics injection moulders: preforms, caps, closures, bottles and moulded
              components.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title} className="md:col-span-2">
              <p className="label text-steel-500">{col.title}</p>
              <ul className="mt-5 grid gap-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <a href={l.href} className="text-steel-300 transition-colors hover:text-paper">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <div className="md:col-span-3">
            <p className="label text-steel-500">Contact</p>
            <ul className="mt-5 grid gap-3">
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-steel-300 transition-colors hover:text-paper">
                  {CONTACT_EMAIL}
                </a>
              </li>
              <li>
                <a href={SIGN_IN_URL} className="text-steel-300 transition-colors hover:text-paper">
                  Sign in
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-20 flex flex-col gap-4 border-t border-white/[0.07] pt-6 text-sm text-steel-500 sm:flex-row sm:items-center sm:justify-between">
          <p>© {BUILD_YEAR} Napsoroq. All rights reserved.</p>
          <ul className="flex gap-6">
            <li>
              <Link href="/privacy" className="transition-colors hover:text-paper">
                Privacy
              </Link>
            </li>
            <li>
              <Link href="/terms" className="transition-colors hover:text-paper">
                Terms
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
