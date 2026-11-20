import { Reveal } from "@/components/animations/Reveal";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { OUTCOMES } from "@/lib/constants/content";
import { SECTION } from "@/lib/constants/site";

export function Outcomes() {
  return (
    <section id={SECTION.outcomes} aria-labelledby="outcomes-title" className="relative bg-paper py-28 text-ink-950 md:py-40">
      <Reveal className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <SectionLabel index="09" className="text-ink-950/60" light>
              Business outcomes
            </SectionLabel>
            <h2 id="outcomes-title" className="display mt-8 text-[clamp(2.5rem,5.8vw,6.6rem)]">
              <span className="line-mask">
                <span data-reveal-line>Better visibility.</span>
              </span>
              <span className="line-mask">
                <span data-reveal-line className="text-resin-deep">
                  Better decisions.
                </span>
              </span>
            </h2>
          </div>
          <p className="self-end text-lg leading-relaxed text-ink-950/70 lg:col-span-4">
            Six questions every plant asks daily. Napsoroq answers them from records, not from memory or a spreadsheet
            someone updates on Fridays.
          </p>
        </div>

        <ol className="mt-16 border-t border-ink-950/15 md:mt-24">
          {OUTCOMES.map((o, i) => (
            <li
              key={o.title}
              data-reveal
              className="group relative grid gap-4 border-b border-ink-950/15 py-8 md:grid-cols-12 md:gap-8 md:py-10"
            >
              <span
                aria-hidden="true"
                className="absolute -bottom-px left-0 h-px w-full origin-left scale-x-0 bg-resin-deep transition-transform duration-700 ease-expo group-hover:scale-x-100"
              />
              <p className="label tabular text-ink-950/45 md:col-span-1 md:pt-2">0{i + 1}</p>
              <h3 className="text-[clamp(1.6rem,2.6vw,2.4rem)] font-semibold leading-[1.05] tracking-[-0.035em] md:col-span-5">
                {o.q}
              </h3>
              <div className="md:col-span-5 md:col-start-8">
                <p className="label text-resin-deep">{o.title}</p>
                <p className="mt-3 leading-relaxed text-ink-950/70">{o.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Reveal>
    </section>
  );
}
