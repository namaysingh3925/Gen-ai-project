import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pin the project root (a stray lockfile in a parent folder otherwise confuses root detection).
  turbopack: { root: process.cwd() },
  // pdfkit reads its own data files at run time, so it must stay a normal Node package.
  serverExternalPackages: ["pdfkit"],
  // Fonts are opened by name at run time; tell the deployment to ship them with the export routes.
  outputFileTracingIncludes: { "/api/v1/docs/**": ["./assets/fonts/*.woff", "./assets/fonts/*.ttf"] },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
