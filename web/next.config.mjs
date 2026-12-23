import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  // Same address shape as tctcl.dev, and plain folders for the static host.
  trailingSlash: true,
  reactStrictMode: true,
  // English and German have their own root layouts, so the 404 page needs its own document.
  experimental: { globalNotFound: true },
};

export default withMDX(config);
