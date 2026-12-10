/**
 * 自动相关推荐服务
 *
 * 定稿算法（2026-12-10，用户确认）：
 *   日均阅读(B) = 阅读量(B) ÷ max(发布天数, 1)
 *   分数(A, B) = 标签权重 × 共用标签数 × 合集系数 + W × ln(1 + 日均阅读(B))
 *   合集系数 = 共用 A 的第一合集 → collectionBoost，否则 → 1.0
 *   第一合集 = A 所属合集中全局名次 r(c) 最小的一个（合集全局按 TbCollection.sort_order
 *   降序排，并列取最小合集 id；无合集则无第一合集）
 *   门槛：候选须与当前文章共用 ≥1 标签或 ≥1 合集，否则不进打分榜
 *   点赞、分类不进公式。
 *
 * 四个参数全部读 TbConfig（tb_config 键值表），缺失或非法时回退默认值：
 *   related_posts.popularity_weight      W，默认 0.5，范围 0–2
 *   related_posts.collection_boost       合集系数，默认 1.5，范围 1.0–2.0
 *   related_posts.tag_weight             每共用标签权重，默认 2，范围 1–5
 *   related_posts.require_relevance_gate 门槛开关，默认开（true）
 */

import { getPrisma } from '@/lib/prisma';
import { getPostList } from './post';
import { configByKeys } from './config';
import type { SerializedPost } from '@/dto/post.dto';

export type RelatedPostItem = SerializedPost & { score: number };

export type RelatedPostsParams = {
  /** 热门权重 W */
  popularityWeight: number;
  /** 共用第一合集的系数 */
  collectionBoost: number;
  /** 每共用标签的权重 */
  tagWeight: number;
  /** 门槛开关：候选须与当前文章共用 ≥1 标签或 ≥1 合集 */
  requireRelevanceGate: boolean;
};

const PARAM_KEYS = {
  popularityWeight: 'related_posts.popularity_weight',
  collectionBoost: 'related_posts.collection_boost',
  tagWeight: 'related_posts.tag_weight',
  requireRelevanceGate: 'related_posts.require_relevance_gate',
} as const;

const DEFAULT_PARAMS: RelatedPostsParams = {
  popularityWeight: 0.5,
  collectionBoost: 1.5,
  tagWeight: 2,
  requireRelevanceGate: true,
};

function parseBoundedNumber(
  raw: string | null | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === null || raw === undefined) return fallback;
  const value = Number.parseFloat(raw.trim());
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function parseBoolean(raw: string | null | undefined, fallback: boolean): boolean {
  if (raw === null || raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return fallback;
}

/**
 * 读四个推荐参数；TbConfig 里没有对应 key 或值非法时各自回退默认值。
 * 后台 /c/config 可直接改这四个值，改完不用部署，文章页 ISR 3600 内生效。
 */
export async function getRelatedPostsParams(): Promise<RelatedPostsParams> {
  try {
    const configs = await configByKeys(Object.values(PARAM_KEYS));
    const valueOf = (key: string): string | null => {
      const config = configs[key];
      return config?.value ?? null;
    };
    return {
      popularityWeight: parseBoundedNumber(
        valueOf(PARAM_KEYS.popularityWeight),
        DEFAULT_PARAMS.popularityWeight,
        0,
        2,
      ),
      collectionBoost: parseBoundedNumber(
        valueOf(PARAM_KEYS.collectionBoost),
        DEFAULT_PARAMS.collectionBoost,
        1.0,
        2.0,
      ),
      tagWeight: parseBoundedNumber(
        valueOf(PARAM_KEYS.tagWeight),
        DEFAULT_PARAMS.tagWeight,
        1,
        5,
      ),
      requireRelevanceGate: parseBoolean(
        valueOf(PARAM_KEYS.requireRelevanceGate),
        DEFAULT_PARAMS.requireRelevanceGate,
      ),
    };
  } catch (error) {
    console.error('读取相关推荐配置失败，使用默认值:', error);
    return { ...DEFAULT_PARAMS };
  }
}

function ageDays(date: string | null): number {
  if (!date) return 1;
  const ms = Date.now() - new Date(date).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 1;
  return Math.max(1, Math.floor(ms / 86400000));
}

function dailyViews(post: SerializedPost): number {
  return (post.visitors || 0) / ageDays(post.date);
}

/** 排序：分数降序 → 访客降序 → 日期降序 → id 升序（最后一级保证并列时结果稳定）。 */
function compareRelated(a: RelatedPostItem, b: RelatedPostItem): number {
  if (b.score !== a.score) return b.score - a.score;
  if ((b.visitors || 0) !== (a.visitors || 0)) return (b.visitors || 0) - (a.visitors || 0);
  if ((b.date || '') !== (a.date || '')) return (b.date || '') < (a.date || '') ? 1 : -1;
  return a.id - b.id;
}

function compareByPopularity(a: SerializedPost, b: SerializedPost): number {
  if ((b.visitors || 0) !== (a.visitors || 0)) return (b.visitors || 0) - (a.visitors || 0);
  if ((b.date || '') !== (a.date || '')) return (b.date || '') < (a.date || '') ? 1 : -1;
  return a.id - b.id;
}

/**
 * 纯计算：给定已加载的数据，算出当前文章的相关推荐。
 * 与数据加载分离，供全站模拟复用同一份逻辑。
 */
export function computeRelatedPosts(
  current: SerializedPost,
  currentCollectionIds: number[],
  candidates: SerializedPost[],
  membershipByPostId: Map<number, Set<number>>,
  rankByCollectionId: Map<number, number>,
  params: RelatedPostsParams,
  limit = 4,
): RelatedPostItem[] {
  const currentTagSet = new Set(current.tags || []);
  const currentCollectionSet = new Set(currentCollectionIds);

  // 第一合集：当前文章所属合集中全局名次最小的一个；并列取最小合集 id。
  let primaryCollectionId: number | null = null;
  let primaryRank = Number.POSITIVE_INFINITY;
  for (const collectionId of currentCollectionSet) {
    const rank = rankByCollectionId.get(collectionId);
    if (rank === undefined) continue;
    if (rank < primaryRank || (rank === primaryRank && (primaryCollectionId === null || collectionId < primaryCollectionId))) {
      primaryRank = rank;
      primaryCollectionId = collectionId;
    }
  }

  const scored: RelatedPostItem[] = [];
  for (const candidate of candidates) {
    if (candidate.id === current.id) continue;
    const candidateTags = candidate.tags || [];
    let sharedTags = 0;
    for (const tag of candidateTags) {
      if (currentTagSet.has(tag)) sharedTags += 1;
    }
    const candidateCollections = membershipByPostId.get(candidate.id) ?? new Set<number>();
    let sharedCollections = 0;
    let sharesPrimary = false;
    for (const collectionId of candidateCollections) {
      if (currentCollectionSet.has(collectionId)) {
        sharedCollections += 1;
        if (collectionId === primaryCollectionId) sharesPrimary = true;
      }
    }

    // 门槛：不共用标签也不共用合集的候选不进打分榜。
    if (params.requireRelevanceGate && sharedTags === 0 && sharedCollections === 0) {
      continue;
    }

    const coeff = sharesPrimary ? params.collectionBoost : 1.0;
    const score =
      params.tagWeight * sharedTags * coeff +
      params.popularityWeight * Math.log(1 + dailyViews(candidate));
    if (score <= 0) continue;
    scored.push({ ...candidate, score });
  }

  scored.sort(compareRelated);
  const picked = scored.slice(0, limit);
  const pickedIds = new Set(picked.map((item) => item.id));

  // 补齐：先取同第一合集里访客最高的，再取全站可索引里访客最高的。
  if (picked.length < limit) {
    const rest = candidates.filter(
      (candidate) => candidate.id !== current.id && !pickedIds.has(candidate.id),
    );
    const inPrimary = primaryCollectionId === null
      ? []
      : rest.filter((candidate) =>
          (membershipByPostId.get(candidate.id) ?? new Set<number>()).has(primaryCollectionId as number),
        );
    inPrimary.sort(compareByPopularity);
    for (const candidate of inPrimary) {
      if (picked.length >= limit) break;
      picked.push({ ...candidate, score: 0 });
      pickedIds.add(candidate.id);
    }
    if (picked.length < limit) {
      const siteWide = rest
        .filter((candidate) => !pickedIds.has(candidate.id))
        .sort(compareByPopularity);
      for (const candidate of siteWide) {
        if (picked.length >= limit) break;
        picked.push({ ...candidate, score: 0 });
        pickedIds.add(candidate.id);
      }
    }
  }

  return picked;
}

/**
 * 给文章页用的入口：加载候选、合集归属、合集全局名次与四个配置参数后打分。
 * 只查轻量字段（不取正文），不产生 N+1。
 */
export async function getRelatedPosts(
  post: SerializedPost,
  collections: Array<{ id: number }>,
  limit = 4,
): Promise<RelatedPostItem[]> {
  const [params, listResult, rankRows, membershipRows] = await Promise.all([
    getRelatedPostsParams(),
    getPostList({ pageNum: 1, pageSize: 200, hide: '0', seo_indexable: true }),
    (async () => {
      const prisma = await getPrisma();
      return prisma.tbCollection.findMany({
        where: { status: 1, is_delete: 0 },
        select: { id: true },
        orderBy: [{ sort_order: 'desc' }, { id: 'asc' }],
      });
    })(),
    (async () => {
      const prisma = await getPrisma();
      return prisma.tbCollectionPost.findMany({
        select: { post_id: true, collection_id: true },
      });
    })(),
  ]);

  const rankByCollectionId = new Map<number, number>();
  rankRows.forEach((row, index) => rankByCollectionId.set(row.id, index + 1));

  const visibleCollectionIds = new Set(rankByCollectionId.keys());
  const membershipByPostId = new Map<number, Set<number>>();
  for (const row of membershipRows) {
    // 只统计可见合集里的归属；隐藏合集不参与推荐。
    if (!visibleCollectionIds.has(row.collection_id)) continue;
    let set = membershipByPostId.get(row.post_id);
    if (!set) {
      set = new Set<number>();
      membershipByPostId.set(row.post_id, set);
    }
    set.add(row.collection_id);
  }

  return computeRelatedPosts(
    post,
    collections.map((collection) => collection.id),
    listResult.record,
    membershipByPostId,
    rankByCollectionId,
    params,
    limit,
  );
}
