import type { NextConfig } from "next";

const config: NextConfig = {
  // The shared package ships TypeScript source.
  transpilePackages: ["@fiyatmuhur/shared"],
  poweredByHeader: false,
};

export default config;
