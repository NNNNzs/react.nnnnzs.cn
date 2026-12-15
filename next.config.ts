import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  cacheHandler: process.env.NODE_ENV === "development"
    ? undefined
    : require.resolve("./next-cache-handler.cjs"),
  // 只限制 Next 服务端入口的文件追踪，页面和 API 的独立运行依赖仍由各自的清单决定。
  // public、Prisma 和部署脚本由 Docker runner 单独复制。
  outputFileTracingExcludes: {
    "next-server": [
      "./assets/**/*", "./docs/**/*", "./performance/**/*", "./scripts/**/*",
      "./public/**/*", "./prisma/**/*", "./src/**/*", "./*.md", "./*.yaml",
      "./*.yml", "./*.tsbuildinfo", "./Dockerfile*",
    ],
  },
  reactCompiler: true,
  // 私有后台路由可明确返回 403，而非伪装成不存在。
  experimental: { authInterrupts: true },
  async headers() {
    const privateRouteHeaders = [
      { key: 'Cache-Control', value: 'no-store, max-age=0' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nocache' },
    ];
    return [
      '/login/:path*',
      '/authorize/:path*',
      '/bind-wechat/:path*',
      '/notifications/:path*',
      '/chat/:path*',
      '/create/:path*',
      '/c/:path*',
    ].map((source) => ({ source, headers: privateRouteHeaders })).concat({
      source: '/preview/:path*',
      headers: [
        ...privateRouteHeaders,
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
    });
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: '/',
          has: [{ type: 'query', key: 'pageNum' }],
          destination: '/home/paged',
        },
      ],
      afterFiles: [
        {
          source: '/.well-known/oauth-protected-resource/:path*',
          destination: '/api/oauth-protected-resource/:path*',
        },
        {
          source: '/.well-known/oauth-authorization-server',
          destination: '/api/oauth-authorization-server',
        },
      ],
      fallback: [],
    };
  },
  // instrumentation hook 在 Next.js 16 中默认启用，无需配置
  turbopack: {
    root: __dirname,
  },
  // 安全的images字段host配置
  images: {
    // 同时配置 remotePatterns
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'static.nnnnzs.cn',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '**.nnnnzs.cn',
        port: '',
        pathname: '/**',
      },
    ],
    // 图片格式
    formats: ['image/webp'],
    // 图片尺寸
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    // 最小缓存时间
    minimumCacheTTL: 60,
  },
};

export default nextConfig;
