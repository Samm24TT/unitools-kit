import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { operator, product } from "@/lib/product";
import "./globals.css";

const poppins = localFont({
  src: [
    { path: "./fonts/poppins-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/poppins-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/poppins-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-poppins",
  fallback: ["Arial", "sans-serif"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(`https://${operator.domain}`),
  title: {
    default: `${product.name}: your whole university week, in one place`,
    template: `%s · ${product.name}`,
  },
  description: product.description,
  openGraph: {
    type: "website",
    siteName: product.name,
    title: product.headline,
    description: product.description,
    url: "/",
  },
  twitter: { card: "summary" },
};
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={poppins.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
