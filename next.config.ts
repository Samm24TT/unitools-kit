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
