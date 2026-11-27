import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { Prisma } from '../../src/generated/prisma-client/client';
import { decodePostPath, getLegacyPostPaths, isPostSlug, legacyPostPath, splitPostPath } from '../../src/lib/post-path';
import { numberedPostSlug, suggestPostSlug } from '../../src/lib/post-slug';
import { getRssBaseUrl, getRssPostUrl } from '../../src/lib/rss-post-url';

const overridesSchema = z.object({
  slugs: z.record(z.string().regex(/^[1-9]\d*$/), z.string().refine(isPostSlug)).default({}),
  aliases: z.array(z.object({ path: z.string(), postId: z.number().int().positive() })).default([]),
}).strict();

const planSchema = z.object({
  database: z.string(),
  overrides: overridesSchema,
  changes: z.array(z.object({
    id: z.number().int().positive(),
    path: z.string(),
    slug: z.string().refine(isPostSlug),
    legacyPaths: z.array(z.string()),
    rssGuid: z.string().nullable(),
  })),
});

type Plan = z.infer<typeof planSchema>;

async function buildPlan(db: Prisma.TransactionClient, database: string, overrides: Plan['overrides']) {
  const rows = await db.tbPost.findMany({
    select: { id: true, path: true, title: true, slug: true, legacy_paths: true, rss_guid: true },
    orderBy: { id: 'asc' },
  });
  const posts = new Map(rows.map((row) => [row.id, row]));
  const slugs = new Set(rows.flatMap(({ slug }) => slug ? [slug] : []));
  const assignedSlugs = new Map<number, string>();
  const owners = new Map<string, number>();
  const candidates = new Map<string, number[]>();

  function register(path: string, id: number) {
    const prior = owners.get(path);
    if (prior !== undefined && prior !== id) throw new Error(`旧地址归属冲突：${path}`);
    owners.set(path, id);
  }

  for (const row of rows) {
    const path = legacyPostPath(splitPostPath(row.path));
    if (path) candidates.set(path, [...(candidates.get(path) ?? []), row.id]);
    for (const alias of getLegacyPostPaths(row.legacy_paths)) register(alias, row.id);
  }

  for (const { path, postId } of overrides.aliases) {
    const alias = legacyPostPath(decodePostPath(path));
    if (!alias || !posts.has(postId)) throw new Error(`无效的历史路径或文章 ID：${path} → ${postId}`);
    register(alias, postId);
  }

  for (const [path, ids] of candidates) {
    const owner = owners.get(path);
    if (owner !== undefined) {
      if (!ids.includes(owner)) throw new Error(`已登记的旧地址与当前文章路径冲突：${path}`);
    } else if (ids.length === 1) {
      register(path, ids[0]);
    } else {
      throw new Error(`请在 aliases 中确认 ${path} 的归属，候选文章：${ids.join(', ')}`);
    }
  }

  for (const [key, slug] of Object.entries(overrides.slugs)) {
    const id = Number(key);
    const post = posts.get(id);
    if (!post) throw new Error(`找不到文章 ${id}`);
    if (post.slug === slug) continue;
    if (post.slug) throw new Error(`文章 ${id} 已有固定链接`);
    if (slugs.has(slug)) throw new Error(`短链接已占用：${slug}`);
    slugs.add(slug);
    assignedSlugs.set(id, slug);
  }

  const aliasesByPost = new Map<number, string[]>();
  for (const [path, id] of owners) {
    const paths = aliasesByPost.get(id) ?? [];
    paths.push(path);
    aliasesByPost.set(id, paths);
  }

  const desired = new Map<number, Plan['changes'][number]>();
  const changes: Plan['changes'] = [];
  const baseUrl = getRssBaseUrl();
  for (const post of rows) {
    let slug = post.slug ?? assignedSlugs.get(post.id);
    if (!slug) {
      const base = suggestPostSlug(post.title ?? '');
      slug = base;
      for (let index = 2; slugs.has(slug); index++) slug = numberedPostSlug(base, index);
      slugs.add(slug);
    }
    const legacyPaths = (aliasesByPost.get(post.id) ?? []).sort();
    const currentAlias = legacyPostPath(splitPostPath(post.path));
    const rssGuid = post.rss_guid ?? (currentAlias && owners.get(currentAlias) === post.id && post.title
      ? getRssPostUrl(baseUrl, post.path)
      : null);
    const entry = { id: post.id, path: post.path, slug, legacyPaths, rssGuid };
    desired.set(post.id, entry);
    if (slug !== post.slug || rssGuid !== post.rss_guid ||
        JSON.stringify(legacyPaths) !== JSON.stringify(getLegacyPostPaths(post.legacy_paths).sort())) {
      changes.push(entry);
    }
  }

  return { plan: { database, overrides, changes }, desired };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function main() {
  const [mode, file, ...extra] = process.argv.slice(2);
  if (extra.length || (mode !== undefined && mode !== '--plan' && mode !== '--apply') || (mode === '--apply' && !file)) {
    throw new Error('用法：pnpm post:permalinks --plan [overrides.json] 或 pnpm post:permalinks --apply plan.json');
  }
  if (!process.env.DATABASE_URL) throw new Error('请显式为迁移命令设置目标数据库的 DATABASE_URL');
  const url = new URL(process.env.DATABASE_URL);
  const database = `${url.hostname}:${url.port || '3306'}${url.pathname}`;
  const { createScriptPrismaClient } = await import('../prisma-client');
  const db = createScriptPrismaClient();
  try {
    if (mode !== '--apply' || !file) {
      const overrides = overridesSchema.parse(file ? await readJson(file) : {});
      const { plan } = await buildPlan(db, database, overrides);
      console.log(JSON.stringify(plan, null, 2));
      return;
    }
    const reviewed = planSchema.parse(await readJson(file));
    if (reviewed.database !== database) throw new Error('迁移清单属于另一数据库');
    const count = await db.$transaction(async (tx) => {
      const { plan, desired } = await buildPlan(tx, database, reviewed.overrides);
      if (!plan.changes.length && reviewed.changes.every((entry) =>
        JSON.stringify(entry) === JSON.stringify(desired.get(entry.id)))) return 0;
      if (JSON.stringify(plan) !== JSON.stringify(reviewed)) {
        throw new Error('文章或路径映射已变化，请重新生成并核对迁移清单');
      }
      for (const { id, slug, legacyPaths, rssGuid } of plan.changes) {
        const result = await tx.tbPost.updateMany({
          where: { id },
          data: { slug, legacy_paths: legacyPaths, rss_guid: rssGuid },
        });
        if (result.count !== 1) throw new Error(`文章 ${id} 的迁移未写入`);
      }
      return plan.changes.length;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120_000 });
    console.log(count ? `已补齐 ${count} 篇文章的短链接和旧地址映射` : '链接迁移已完成，无需重复写入');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
