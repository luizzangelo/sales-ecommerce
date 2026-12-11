import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // A página de custos das peças virou a aba Estoque
  async redirects() {
    return [{ source: '/financeiro/custos', destination: '/estoque', permanent: true }];
  },
};

export default nextConfig;
