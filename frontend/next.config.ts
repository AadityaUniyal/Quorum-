import type { NextConfig } from "next";

const isVercel = Boolean(process.env.VERCEL);

const nextConfig: NextConfig = {
  devIndicators: false,
  // Use standalone output for Docker containers; Vercel handles its own serverless packaging
  ...(isVercel ? {} : { output: "standalone" }),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
  async rewrites() {
    // Fail the Vercel build loudly instead of silently proxying to a wrong/stale host.
    if (isVercel && !process.env.BACKEND_URL) {
      throw new Error(
        "BACKEND_URL is not set. In Vercel -> Project -> Settings -> Environment Variables, set BACKEND_URL " +
          "to your Render service URL (e.g. https://quorum-backend.onrender.com), then redeploy."
      );
    }
    const backendUrl = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
    return [
      {
        source: "/api/streaming/:path*",
        destination: `${backendUrl}/api/streaming/:path*`,
      },
      {
        source: "/api/:path*",
        destination: `${backendUrl}/api/:path*`,
      },
      {
        source: "/admin/:path*",
        destination: `${backendUrl}/admin/:path*`,
      },
      {
        source: "/health",
        destination: `${backendUrl}/health`,
      },
      {
        source: "/health/:path+",
        destination: `${backendUrl}/health/:path+`,
      },
      {
        source: "/metrics",
        destination: `${backendUrl}/metrics`,
      },
    ];
  },
};

export default nextConfig;
