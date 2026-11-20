import { Navigation } from "@/components/navigation/Navigation";
import { SmoothScroll } from "@/components/animations/SmoothScroll";
import { DemoDialog } from "@/components/ui/DemoDialog";
import { Hero } from "@/components/hero/Hero";
import { ConnectedFactory } from "@/components/sections/ConnectedFactory";
import { FactoryFloor } from "@/components/sections/FactoryFloor";
import { ProductExperience } from "@/components/sections/ProductExperience";
import { Statement } from "@/components/sections/Statement";
import { Intelligence } from "@/components/sections/Intelligence";
import { LayeredPlatform } from "@/components/sections/LayeredPlatform";
import { Outcomes } from "@/components/sections/Outcomes";
import { FinalCta } from "@/components/sections/FinalCta";
import { Footer } from "@/components/footer/Footer";

export default function Home() {
  return (
    <>
      <SmoothScroll />
      <Navigation />
      <main id="main">
        <Hero />
        <ConnectedFactory />
        <FactoryFloor />
        <ProductExperience />
        <Statement />
        <Intelligence />
        <LayeredPlatform />
        <Outcomes />
        <FinalCta />
      </main>
      <Footer />
      <DemoDialog />
    </>
  );
}
