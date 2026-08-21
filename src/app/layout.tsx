import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";

import { PwaRegister } from "@/components/pwa-register";

import "./globals.css";

/**
 * Typography: Space Grotesk carries titles and body (geometric, technical
 * without being cold), JetBrains Mono carries every label, number and piece of
 * metadata. The split is what makes the interface read as instrumentation.
 */
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const grotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-grotesk",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "TECH//NEXUS",
    template: "%s · TECH//NEXUS",
  },
  description:
    "Personal technology intelligence system for robotics, embedded systems, electronics, AI and semiconductors.",
  applicationName: "TECH//NEXUS",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "TECH//NEXUS",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon-192.png", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#04070a",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jetbrains.variable} ${grotesk.variable}`}>
      <body className="antialiased">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
