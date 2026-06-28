import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cairn/core", "@cairn/walrus"],
};

export default nextConfig;
