export const BRAND = "Napsoroq";

const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:5173").replace(/\/$/, "");

export const SIGN_IN_URL = `${appUrl}/login`;
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "hello@napsoroq.com";
export const BUILD_YEAR = process.env.NEXT_PUBLIC_BUILD_YEAR ?? "2026";

/** Section anchors used by navigation, CTAs and the footer. */
export const SECTION = {
  hero: "top",
  platform: "platform",
  flow: "connected-factory",
  floor: "factory-floor",
  product: "product",
  statement: "statement",
  intelligence: "intelligence",
  layers: "layers",
  outcomes: "outcomes",
  cta: "get-started",
} as const;

export const NAV_LINKS = [
  { label: "Platform", href: `#${SECTION.flow}` },
  { label: "Manufacturing", href: `#${SECTION.floor}` },
  { label: "Intelligence", href: `#${SECTION.intelligence}` },
  { label: "About", href: `#${SECTION.statement}` },
] as const;

/** Opens the demo-request dialog from anywhere (see DemoDialog). */
export const DEMO_EVENT = "napsoroq:open-demo";
