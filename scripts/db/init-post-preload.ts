import { createScriptPrismaClient } from '../prisma-client';
import { preloadHint, preloadSettings } from '../../src/lib/post-preload-config';

const prisma = createScriptPrismaClient();
try {
  const count = await prisma.$transaction(async (tx) => {
    const existing = await tx.tbConfig.findMany({
      where: { key: { in: preloadSettings.map(item => item.key) } }, select: { key: true },
    });
    const missing = preloadSettings.filter(item => !existing.some(row => row.key === item.key));
    if (!missing.length) return 0;
    const now = new Date();
    const result = await tx.tbConfig.createMany({
      data: missing.map(item => ({
        key: item.key, title: item.title, value: String(item.fallback), status: 1,
        remark: preloadHint(item), created_at: now, updated_at: now,
      })),
    });
    return result.count;
  }, { isolationLevel: 'Serializable' });
  console.info(`新增文章缓存配置 ${count} 项`);
} finally {
  await prisma.$disconnect();
}
