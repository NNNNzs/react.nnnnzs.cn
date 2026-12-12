export const preloadSettings = [
  { key: 'BUILD_PREGENERATE_RECENT_POSTS', title: '文章缓存·构建最近文章数', min: 0, max: 100, fallback: 5 },
  { key: 'BUILD_PREGENERATE_HOT_POSTS', title: '文章缓存·构建热门文章数', min: 0, max: 100, fallback: 5 },
  { key: 'WARMUP_RECENT_POSTS', title: '文章缓存·预热最近文章数', min: 0, max: 500, fallback: 30 },
  { key: 'WARMUP_HOT_POSTS', title: '文章缓存·预热热门文章数', min: 0, max: 500, fallback: 30 },
  { key: 'WARMUP_COLLECTION_LIMIT', title: '文章缓存·预热合集数', min: 0, max: 100, fallback: 20 },
  { key: 'WARMUP_COLLECTION_POSTS', title: '文章缓存·每个合集预热文章数', min: 0, max: 100, fallback: 20 },
  { key: 'WARMUP_CONCURRENCY', title: '文章缓存·预热并发数', min: 1, max: 16, fallback: 3 },
  { key: 'WARMUP_TIMEOUT_MS', title: '文章缓存·预热单页超时毫秒数', min: 1, max: 60000, fallback: 10000 },
] as const;

type Setting = typeof preloadSettings[number];

export function preloadHint(setting: Setting) {
  const phase = setting.key.startsWith('BUILD_') ? '构建' : '部署预热';
  return `整数 ${setting.min}–${setting.max}，默认 ${setting.fallback}。下次${phase}生效，禁用后使用默认值。`;
}

export function validPreloadValue(setting: Setting, value: unknown) {
  return typeof value === 'string' && /^\d+$/.test(value.trim())
    && Number(value) >= setting.min && Number(value) <= setting.max;
}

export function resolvePreloadConfig(rows: Record<string, { status: number | null; value: string | null }>) {
  const values = {} as Record<Setting['key'], number>;
  for (const setting of preloadSettings) {
    const row = rows[setting.key];
    values[setting.key] = row?.status === 1 && validPreloadValue(setting, row.value)
      ? Number(row.value) : setting.fallback;
  }
  return {
    build: { recentCount: values.BUILD_PREGENERATE_RECENT_POSTS, hotCount: values.BUILD_PREGENERATE_HOT_POSTS },
    warmup: {
      recentCount: values.WARMUP_RECENT_POSTS, hotCount: values.WARMUP_HOT_POSTS,
      collectionLimit: values.WARMUP_COLLECTION_LIMIT, collectionPosts: values.WARMUP_COLLECTION_POSTS,
      concurrency: values.WARMUP_CONCURRENCY, timeoutMs: values.WARMUP_TIMEOUT_MS,
    },
  };
}
