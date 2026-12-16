import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Allow phones / other devices on the LAN (e.g. via http://172.20.10.2:3000)
  // to load dev assets — Next blocks cross-origin dev resources by default.
  allowedDevOrigins: ["172.20.10.2", "172.20.10.*", '192.168.252.*'],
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
