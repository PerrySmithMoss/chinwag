import type { NextConfig } from "next";

const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

const nextConfig: NextConfig = {
  async headers() {
    const revision = process.env.VERCEL_GIT_COMMIT_SHA;
    const deployment = process.env.VERCEL_URL;
    const releaseHeaders = revision && /^[a-f0-9]{40}$/.test(revision) &&
      deployment && /^[a-z0-9-]+\.vercel\.app$/.test(deployment)
      ? ["/", "/sign-up"].map((source) => ({
          source,
          headers: [
            { key: "X-App-Revision", value: revision },
            { key: "X-App-Deployment", value: deployment },
          ],
        }))
      : [];
    return releaseHeaders;
  },
  reactStrictMode: true,
  images: {
    maximumRedirects: 0,
    remotePatterns: cloudName
      ? [{ protocol: "https", hostname: "res.cloudinary.com", pathname: `/${cloudName}/image/upload/**` }]
      : [],
  },
  async rewrites() {
    const apiUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
    return apiUrl ? [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }] : [];
  },
};

export default nextConfig;
