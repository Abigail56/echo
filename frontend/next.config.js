/** @type {import('next').NextConfig} */

const nextConfig = {
  reactStrictMode: true,
  experimental: {
    proxyTimeout: 120_000,
  },

  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: "http://backend:8000/api/v1/:path*",
      },
    ];
  },

  async redirects() {
    return [
      { source: '/avatar-lab', destination: '/dashboard', permanent: false },
      { source: '/meeting', destination: '/dashboard', permanent: false },
      { source: '/world/:path*', destination: '/dashboard', permanent: false },
    ];
  },
};

module.exports = nextConfig;
