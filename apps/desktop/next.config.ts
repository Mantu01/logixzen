import type { NextConfig } from "next";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  output: "export",
  transpilePackages: ["@logixzen/shared", "@logixzen/ui"],
  trailingSlash: false,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: [
      "@logixzen/ui",
      "@logixzen/shared",
      "lucide-react",
      "@xyflow/react",
      "react-resizable-panels",
      "@codemirror/lang-sql",
      "@codemirror/language",
      "@codemirror/state",
      "@codemirror/view",
      "@uiw/react-codemirror",
      "radix-ui",
      "react-markdown",
      "zod",
      "zustand",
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
