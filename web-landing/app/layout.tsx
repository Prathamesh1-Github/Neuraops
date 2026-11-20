import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Napsoroq — The manufacturing ERP for injection moulders",
  description:
    "Napsoroq connects production, inventory, quality, dispatch and finance for plastics injection-moulding manufacturers: PET preforms, caps, closures, bottles and moulded components.",
  applicationName: "Napsoroq",
  openGraph: {
    title: "Napsoroq — The factory, finally connected",
    description:
      "One manufacturing platform for production, inventory, quality, dispatch and business performance.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B1519",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`} suppressHydrationWarning>
      <head>
        {/* Marks JS as available before first paint so entrance states never flash. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
