import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // Unsubscribe URLs carry a token. Withhold it from every request the page
  // makes, from the first byte, and keep the pages out of search indexes.
  headers() {
    return [
      {
        source: "/unsubscribe/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
      // Emailed invitation and recovery links carry a one-time token too.
      ...["/auth/:path*", "/forgot-password"].map((source) => ({
        source,
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      })),
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
