import type { Metadata, Viewport } from "next";
import { CursorInstrument } from "../components/CursorInstrument";
import { PageErrorBeacon } from "../components/PageErrorBeacon";
import { PortfolioAnalytics } from "../components/PortfolioAnalytics";
import { portfolioInterfaceText } from "../lib/portfolio-world";
import { shareMetadata } from "../lib/portfolio-sharing";
import "./globals.css";

export const metadata: Metadata = {
  ...shareMetadata("home"),
  icons: {
    icon: [
      { url: "/sharing/b-16.png", type: "image/png", sizes: "16x16" },
      { url: "/sharing/b-32.png", type: "image/png", sizes: "32x32" },
      { url: "/bradley-b.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: { url: "/sharing/apple-touch-icon.png", sizes: "180x180" },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  // The mobile tab bar paints into the home-indicator safe area.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <PageErrorBeacon />
        <PortfolioAnalytics />
        <CursorInstrument />
        <div id="app-shell">
          <a className="skip-link" href="#main-content">
            {portfolioInterfaceText["layout.skipLink"]}
          </a>
          {children}
        </div>
      </body>
    </html>
  );
}
