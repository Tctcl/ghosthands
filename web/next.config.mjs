import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  // Same address shape as tctcl.dev, and plain folders for the static host.
  trailingSlash: true,
  reactStrictMode: true,
};

export default withMDX(config);
