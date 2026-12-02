import type { NextConfig } from "next";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  output: "export",
  transpilePackages: ["@logixzen/shared", "@logixzen/ui"],
  trailingSlash: false,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: [
      "@logixzen/ui",
      "lucide-react",
      "@xyflow/react",
      "react-resizable-panels",
    ],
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
