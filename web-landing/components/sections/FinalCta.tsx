import { Reveal } from "@/components/animations/Reveal";
import { ButtonLink } from "@/components/ui/Button";
import { DemoButton } from "@/components/ui/DemoButton";
import { SECTION } from "@/lib/constants/site";
import { CavityPlate } from "./CavityPlate";

export function FinalCta() {
  return (
    <section
      id={SECTION.cta}
      aria-labelledby="cta-title"
      className="grain relative isolate overflow-hidden bg-ink-950 py-32 text-paper md:py-48"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center">
        <CavityPlate className="h-[130vmin] w-[130vmin] max-w-none animate-[spin_160s_linear_infinite] opacity-80 md:h-[115vmin] md:w-[115vmin]" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(45%_45%_at_50%_50%,rgb(11_21_25/0.2),rgb(11_21_25/0.92)_80%)]"
      />
      <Reveal className="mx-auto flex max-w-[1440px] flex-col items-center px-4 text-center sm:px-6 lg:px-10">
        <p data-reveal className="label text-steel-400">
          10 · Get started
        </p>
        <h2 id="cta-title" className="display mt-8 text-[clamp(2.8rem,8vw,9.5rem)]">
          <span className="line-mask">
            <span data-reveal-line>Your factory.</span>
          </span>
          <span className="line-mask">
            <span data-reveal-line className="text-resin-tint">
              One clearer picture.
            </span>
          </span>
        </h2>
        <p data-reveal className="mt-8 max-w-[32rem] text-lg leading-relaxed text-steel-300">
          See how Napsoroq connects your manufacturing operations.
        </p>
        <div data-reveal className="mt-10 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <DemoButton>Request a Demo</DemoButton>
          <ButtonLink href={`#${SECTION.flow}`} variant="ghost">
            Explore the Platform
          </ButtonLink>
        </div>
      </Reveal>
    </section>
  );
}
