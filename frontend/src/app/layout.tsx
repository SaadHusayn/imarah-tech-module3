import type { Metadata, Viewport } from "next";
import { Inter, News_Cycle } from "next/font/google";

import { Providers } from "@/components/providers";

import "./globals.css";

// Same families as the imarah.tech site: Inter for the interface, News Cycle for display headings.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const newsCycle = News_Cycle({
  variable: "--font-news-cycle",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Building Monitoring · Imarah.Tech", template: "%s · Imarah.Tech" },
  description: "Live structural and environmental readings from Imarah.Tech sensor nodes, with weather and alerts.",
  applicationName: "Imarah.Tech Monitoring",
  appleWebApp: { capable: true, title: "Imarah Monitor", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#11222c" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${newsCycle.variable} h-full antialiased`}>
      <body className="bg-background text-foreground min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
