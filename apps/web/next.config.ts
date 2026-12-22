import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The Dockerfile asks for a folder with only the files that the server needs.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // Do not write AGENTS.md (instructions for AI coding agents) into the app folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
