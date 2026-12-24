import type { NextConfig } from 'next';

const frameAncestors =
  process.env.FRAME_ANCESTORS ||
  "'self' https://*.zoho.com https://*.zohocreator.com https://*.zoho.in";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `frame-ancestors ${frameAncestors}`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
