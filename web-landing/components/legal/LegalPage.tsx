import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { Footer } from "@/components/footer/Footer";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <>
      <header className="border-b border-white/[0.07] bg-ink-950">
        <div className="mx-auto flex h-[var(--nav-h)] max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-10">
          <Link href="/" aria-label="Napsoroq home" className="text-paper">
            <Wordmark className="text-[15px]" />
          </Link>
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-steel-300 hover:text-paper">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to site
          </Link>
        </div>
      </header>
      <main id="main" className="bg-paper text-ink-950">
        <article className="mx-auto max-w-[760px] px-4 py-20 sm:px-6 md:py-28">
          <p className="label text-ink-950/50">Last updated {updated}</p>
          <h1 className="display mt-6 text-[clamp(2.6rem,6vw,4.5rem)]">{title}</h1>
          <div className="mt-12 grid gap-6 leading-relaxed text-ink-950/75 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-[-0.02em] [&_h2]:text-ink-950 [&_a]:text-resin-deep [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mt-2">
            {children}
          </div>
        </article>
      </main>
      <Footer />
    </>
  );
}
