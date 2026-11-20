# Napsoroq — marketing landing page

The public landing page for Napsoroq, the manufacturing ERP for plastics injection moulders. It is separate from the ERP itself (`../Frontend`, `../Backend`) and shares no code with it.

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS 4 · GSAP + ScrollTrigger · Lenis · React Three Fiber / three.js · Lucide.

## Commands

```bash
npm install
npm run dev              # http://localhost:3000
npx tsc --noEmit && npm run lint
npm run build && npm start
```

## Configuration (`.env.local`, see `.env.example`)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_APP_URL` | Where "Sign in" goes (`<url>/login`). Defaults to `http://localhost:5173`, the ERP frontend in dev. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Contact address in the footer and the demo-request email fallback. **Placeholder default: `hello@napsoroq.com` — replace before launch.** |
| `DEMO_REQUEST_WEBHOOK_URL` | Optional. Demo requests are POSTed here as JSON. When unset, the form opens the visitor's email client with the request filled in, so no request is dropped. |

## Page structure

| # | Section | File | Notes |
|---|---|---|---|
| 01 | Navigation | `components/navigation/Navigation.tsx` | Transparent over the hero, solid after scroll; mobile full-screen menu |
| 02 | Hero | `components/hero/Hero.tsx`, `components/three/HeroScene.tsx` | GSAP timeline drives `lib/animations/heroState.ts`; the WebGL scene reads it each frame |
| 03 | Connected factory | `components/sections/ConnectedFactory.tsx` | Pinned horizontal lifecycle on desktop; vertical rail on mobile; static grid with reduced motion |
| 04 | Factory floor | `components/sections/FactoryFloor.tsx`, `MachineIllustration.tsx` | SVG injection-moulding machine running a mould cycle while on screen |
| 05 | Product | `components/sections/ProductExperience.tsx`, `components/dashboard/Dashboard.tsx` | Dashboard with sample data |
| 06 | Statement / About | `components/sections/Statement.tsx` | Resin-teal flood + 2D-canvas particle preform |
| 07 | Intelligence | `components/sections/Intelligence.tsx` | Six SVG charts (`components/charts/`) with hover tooltips and screen-reader tables |
| 08 | Layered platform | `components/sections/LayeredPlatform.tsx`, `components/three/PlatformScene.tsx` | Accordion drives the highlighted 3D layer; SVG stack on mobile / without WebGL |
| 09 | Outcomes | `components/sections/Outcomes.tsx` | |
| 10 | Final CTA | `components/sections/FinalCta.tsx` | |
| 11 | Footer | `components/footer/Footer.tsx` | Privacy and Terms at `/privacy`, `/terms` |

Copy lives in `lib/constants/content.ts`. It is deliberately limited to what the ERP does today (see `../NEURAOPS_CURRENT_PROJECT_STATUS.md`): no live machine telemetry, purchase orders, inspections, mould management or MRP are claimed. Every figure on the page is labelled as illustrative.

## Engineering notes

- **3D is lazy.** `HeroScene` and `PlatformScene` are `next/dynamic` with `ssr: false`; three.js (~270 KB gz) loads after first paint. Render loops stop when a scene is off screen. A `SceneBoundary` and `useWebGL` fall back to `StackFallback` (SVG).
- **One scroll clock.** Lenis is ticked by GSAP's ticker and feeds `ScrollTrigger.update`; in-page anchors go through `lib/animations/scroll.ts`.
- **Reduced motion.** Lenis is off, scroll-linked and looping animations are not created (`gsap.matchMedia`), the hero shows its final state, and the lifecycle becomes a static grid.
- **No flash.** An inline script adds `.js` before paint; hero text is hidden only under `.js`, with a CSS failsafe that reveals it after 4 s if scripts never run.
- **Colours match the ERP** (`Frontend/src/index.css`, dark mode): resin teal for accents and actions, teal-tinted charcoal surfaces, clear-PET off-white for light sections, amber only for attention. Chart series reuse the ERP's validated `--series-1/2` (teal + amber). Each token in `app/globals.css` names the ERP token it comes from.

## Before launch

- Replace the placeholder contact email and set `NEXT_PUBLIC_APP_URL` and `DEMO_REQUEST_WEBHOOK_URL`.
- Have the Privacy and Terms pages reviewed; they describe this site only.
- Add an Open Graph image and favicon in the brand mark.
