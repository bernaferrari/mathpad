/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  // End-to-end tests build into their own folder so they never clash with `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
}

export default nextConfig
