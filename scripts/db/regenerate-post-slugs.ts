import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { Prisma } from '../../src/generated/prisma-client/client';
import { createPostSlugGenerator } from '../../src/lib/ai-post-slug';
import { getLegacyPostPaths, getPostPublicPath, isPostPermalink, isPostSlug, postPath, POST_PATH_PREFIX } from '../../src/lib/post-path';
import { numberedPostSlug } from '../../src/lib/post-slug';
import { isPublicPost } from '../../src/lib/post-visibility';
import { getRssBaseUrl, getRssPostUrl } from '../../src/lib/rss-post-url';

const planSchema = z.object({
  database: z.string(),
  changes: z.array(z.object({
    id: z.number().int().positive(),
    title: z.string(),
    fromSlug: z.string().nullable(),
    toSlug: z.string().refine(isPostSlug),
  })),
  failedIds: z.array(z.number().int().positive()),
}).strict();

type Plan = z.infer<typeof planSchema>;

const USAGE = '用法：pnpm post:slugs:ai --plan plan.json [--limit 5] 或 pnpm post:slugs:ai --apply plan.json';

const postSelect = {
  id: true, title: true, path: true, slug: true, slug_pending: true, legacy_paths: true, rss_guid: true,
  hide: true, is_delete: true, seo_indexable: true,
} as const;

function readPosts(db: Prisma.TransactionClient) {
  return db.tbPost.findMany({ select: postSelect, orderBy: { id: 'asc' } });
}

type Post = Awaited<ReturnType<typeof readPosts>>[number];

function getSlugOwners(posts: Post[]) {
  const owners = new Map<string, number>();
  for (const post of posts) {
    const aliases = getLegacyPostPaths(post.legacy_paths)
      .filter(isPostPermalink)
      .map((path) => path.slice(POST_PATH_PREFIX.length));
    for (const slug of [...aliases, ...(post.slug ? [post.slug] : [])]) {
      const owner = owners.get(slug);
      if (owner !== undefined && owner !== post.id) throw new Error(`链接名称归属冲突：${slug}`);
      owners.set(slug, post.id);
    }
  }
  return owners;
}

function getModelConfig() {
  const baseUrl = process.env.POST_SLUG_AI_BASE_URL?.trim();
  const model = process.env.POST_SLUG_AI_MODEL?.trim();
  const apiKey = process.env.POST_SLUG_AI_API_KEY?.trim() || 'not-needed';
  if (!baseUrl || !model) {
    throw new Error('请设置 POST_SLUG_AI_BASE_URL 和 POST_SLUG_AI_MODEL');
  }
  if (!['http:', 'https:'].includes(new URL(baseUrl).protocol)) throw new Error('模型地址须为 HTTP 或 HTTPS');
  return { base_url: baseUrl, model, api_key: apiKey };
}

async function buildPlan(db: Prisma.TransactionClient, database: string, limit?: number): Promise<Plan> {
  const generateSlug = createPostSlugGenerator(getModelConfig());
  const posts = await readPosts(db);
  const owners = getSlugOwners(posts);
  const publicPosts = posts.filter(isPublicPost).slice(0, limit);
  const plan: Plan = { database, changes: [], failedIds: [] };
  for (const [index, post] of publicPosts.entries()) {
    if (!post.title?.trim()) {
      plan.failedIds.push(post.id);
      continue;
    }
    let base = '';
    const unavailableSlugs: string[] = [];
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        base = await generateSlug(post.title, { unavailableSlugs });
        if (!owners.has(base) || owners.get(base) === post.id) break;
        unavailableSlugs.push(base);
        base = '';
      }
      if (!base) throw new Error('模型重复返回已占用链接');
    } catch {
      plan.failedIds.push(post.id);
      console.error(`文章 ${post.id} 生成失败，保留原链接`);
      continue;
    }

    let toSlug = base;
    for (let suffix = 2; owners.has(toSlug) && owners.get(toSlug) !== post.id; suffix++) {
      toSlug = numberedPostSlug(base, suffix);
    }
    owners.set(toSlug, post.id);
    if (post.slug !== toSlug) plan.changes.push({ id: post.id, title: post.title, fromSlug: post.slug, toSlug });
    if ((index + 1) % 20 === 0) console.error(`已检查 ${index + 1}/${publicPosts.length} 篇公开文章`);
  }
  return plan;
}

async function applyPlan(tx: Prisma.TransactionClient, plan: Plan) {
  const posts = await readPosts(tx);
  const byId = new Map(posts.map((post) => [post.id, post]));
  const owners = getSlugOwners(posts);
  const baseUrl = getRssBaseUrl();
  let updated = 0;
  if (new Set(plan.changes.map(({ id }) => id)).size !== plan.changes.length) throw new Error('预览清单含重复文章');

  for (const { id, title, fromSlug, toSlug } of plan.changes) {
    const post = byId.get(id);
    if (!post || !isPublicPost(post) || post.title !== title) {
      throw new Error(`文章 ${id} 的标题或可见性已变化，请重新生成预览`);
    }
    const owner = owners.get(toSlug);
    if (owner !== undefined && owner !== id) throw new Error(`短链接 ${toSlug} 已被占用`);
    const oldPath = fromSlug ? postPath(fromSlug) : null;
    const aliases = new Set(getLegacyPostPaths(post.legacy_paths));
    if (post.slug === toSlug && (!oldPath || aliases.has(oldPath))) continue;
    if (post.slug !== fromSlug) throw new Error(`文章 ${id} 的链接已变化，请重新生成预览`);
    if (oldPath) aliases.add(oldPath);
    owners.set(toSlug, id);

    const result = await tx.tbPost.updateMany({
      where: { id, slug: fromSlug },
      data: {
        slug: toSlug,
        slug_pending: false,
        legacy_paths: [...aliases].sort(),
        rss_guid: post.rss_guid ?? getRssPostUrl(baseUrl, getPostPublicPath(post)),
      },
    });
    if (result.count !== 1) throw new Error(`文章 ${id} 更新失败，事务已回退`);
    updated++;
  }
  return updated;
}

async function main() {
  const [mode, file, flag, value, ...extra] = process.argv.slice(2);
  if (mode === '--help' && !file) {
    console.log(USAGE);
    return;
  }
  if (!file || !['--plan', '--apply'].includes(mode) || extra.length ||
      (flag && (mode !== '--plan' || flag !== '--limit' || !/^[1-9]\d*$/.test(value ?? '')))) {
    throw new Error(USAGE);
  }
  if (!process.env.DATABASE_URL) throw new Error('请显式设置目标库的 DATABASE_URL');
  const target = new URL(process.env.DATABASE_URL);
  const database = `${target.hostname}:${target.port || '3306'}${target.pathname}`;
  const { createScriptPrismaClient } = await import('../prisma-client');
  const db = createScriptPrismaClient();
  try {
    if (mode === '--plan') {
      const plan = await buildPlan(db, database, value ? Number(value) : undefined);
      await writeFile(file, JSON.stringify(plan, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      console.log(`已生成预览：${plan.changes.length} 篇待改写，${plan.failedIds.length} 篇生成失败，清单 ${file}`);
      return;
    }
    const plan = planSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    if (plan.database !== database) throw new Error('预览清单属于另一数据库');
    const updated = await db.$transaction((tx) => applyPlan(tx, plan), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: 120_000,
    });
    console.log(`已更新 ${updated} 篇文章的短链接`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
