import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ['src/modules/*/domain/**/*.ts', 'src/services/embedding/post-impact.ts', 'src/lib/post-visibility.ts', 'src/lib/cache-impact.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['next', 'next/*', 'react', '@prisma/*', '@/lib/prisma', '@/generated/*', '@/app/*'],
          message: '纯规则不得依赖框架、路由或数据库。' }],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    "next-env.d.ts",
    // Dependencies
    "node_modules/**",
    // Prisma generated files
    "src/generated/**",
    // Node.js scripts
    "scripts/**",
    // Environment files
    ".env*",
    // Logs
    "*.log",
    // OS files
    ".DS_Store",
  ]),
]);

export default eslintConfig;
