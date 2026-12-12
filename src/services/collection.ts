/**
 * 合集服务层
 * 参考 docs/blog-collection-design.md
 */

import { getPostPublicPath } from "@/lib/post-path";
import { getPrisma } from '@/lib/prisma';
import {
  SerializedCollection,
  CollectionDetail,
  ArticleInCollection,
  PostCollectionInfo,
  CreateCollectionDto,
  UpdateCollectionDto,
  CollectionQueryCondition,
  CollectionPageQueryRes,
  CollectionShowcaseItem,
} from '@/dto/collection.dto';
import { TbCollection, TbPost } from '@/generated/prisma-client/client';
import { Prisma } from '@/generated/prisma-client/client';
import { serializePost } from './post';
import { detectChanges } from '@/services/entity-change-detector';
import { createChangeLogs, createChangeLogsAsync } from '@/services/entity-change-log';
import { EntityType, ValueType } from '@/types/entity-change';
import { parseCollectionVisualConfig } from '@/lib/collection-visual';
import {
  getPublicCollectionArticleCounts,
  refreshCollectionArticleCount,
} from '@/services/collection-count';
import type { AuthUser } from '@/types/auth';
import { readablePostWhere } from '@/lib/permission';
import { INDEXABLE_POST_WHERE } from '@/lib/post-visibility';

/**
 * 将 Prisma 实体序列化为纯对象
 */
export function serializeCollection(collection: TbCollection): SerializedCollection {
  return {
    ...collection,
    extends_json: parseCollectionVisualConfig(collection.extends_json),
    created_at: collection.created_at?.toISOString() || '',
    updated_at: collection.updated_at?.toISOString() || '',
  };
}

/**
 * 获取合集列表
 */
export async function getCollectionList(
  params: CollectionQueryCondition
): Promise<CollectionPageQueryRes> {
  const { pageSize, pageNum, status, query, indexableOnly = false } = params;
  const prisma = await getPrisma();

  // 构建 where 条件
  const where: {
    is_delete: number;
    status?: number;
    OR?: Array<{
      title?: { contains: string };
      slug?: { contains: string };
      description?: { contains: string };
    }>;
  } = {
    is_delete: 0,
  };

  if (status !== undefined && !isNaN(status)) {
    where.status = status;
  }

  // 添加搜索条件
  if (query && query.trim()) {
    where.OR = [
      { title: { contains: query.trim() } },
      { slug: { contains: query.trim() } },
      { description: { contains: query.trim() } },
    ];
  }

  const [data, total] = await Promise.all([
    prisma.tbCollection.findMany({
      where,
      orderBy: [{ sort_order: 'desc' }, { created_at: 'desc' }],
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
    }),
    prisma.tbCollection.count({
      where,
    }),
  ]);

  const publicArticleCounts = await getPublicCollectionArticleCounts(
    data.map((collection) => collection.id),
    prisma,
    indexableOnly,
  );

  return {
    record: data.map((collection) => ({
      ...serializeCollection(collection),
      article_count: publicArticleCounts.get(collection.id) || 0,
    })),
    total,
    pageNum,
    pageSize,
  };
}

/**
 * 获取合集首页的档案盒与展开目录数据。
 * 每个合集只携带前 11 篇可见文章，避免把正文或完整文章对象传给客户端。
 */
export async function getCollectionShowcaseList(articleLimit = 11, collectionLimit?: number): Promise<CollectionShowcaseItem[]> {
  const prisma = await getPrisma();
  const data = await prisma.tbCollection.findMany({
    where: {
      is_delete: 0,
      status: 1,
    },
    orderBy: [{ sort_order: 'desc' }, { id: 'asc' }],
    take: collectionLimit,
    include: {
      collectionPosts: {
        where: {
          post: INDEXABLE_POST_WHERE,
        },
        orderBy: [{ sort_order: 'desc' }, { post: { date: 'desc' } }, { id: 'desc' }],
        take: articleLimit,
        select: {
          sort_order: true,
          post: {
            select: {
              id: true,
              title: true,
              path: true,
              slug: true,
              date: true,
              updated: true,
            },
          },
        },
      },
    },
  });

  const publicArticleCounts = await getPublicCollectionArticleCounts(
    data.map((collection) => collection.id),
    prisma,
    true,
  );

  return data.map(({ collectionPosts, ...collection }) => ({
    ...serializeCollection(collection),
    article_count: publicArticleCounts.get(collection.id) || 0,
    articles: collectionPosts.map(({ post, sort_order }) => ({
      id: post.id,
      title: post.title,
      path: getPostPublicPath(post),
      date: post.date?.toISOString() || null,
      updated: post.updated?.toISOString() || null,
      sort_order,
    })),
  }));
}

/**
 * 根据条件获取合集详情及文章
 */
async function getCollectionDetail(
  where:
    | { id: number }
    | { slug: string }
    | { OR: Array<{ slug: string } | { title: string }> },
): Promise<CollectionDetail | null> {
  const prisma = await getPrisma();

  const collection = await prisma.tbCollection.findFirst({
    where: { ...where, status: 1, is_delete: 0 },
    include: {
      // 通过中间表关联文章，按 sort_order 排序
      collectionPosts: {
        select: {
          sort_order: true,
          post: {
            select: {
              id: true,
              title: true,
              path: true,
              slug: true,
              description: true,
              cover: true,
              date: true,
              visitors: true,
              likes: true,
              tags: true,
              category: true,
              layout: true,
              updated: true,
              hide: true,
              is_delete: true,
              seo_indexable: true,
              created_by: true,
            },
          },
        },
        // 合集详情：序号越大越靠前；同序时，较新的文章排在前面。
        orderBy: [{ sort_order: 'desc' }, { post: { date: 'desc' } }, { id: 'desc' }],
        where: {
          post: INDEXABLE_POST_WHERE,
        },
      },
    },
  });

  if (!collection) return null;

  // 处理文章数据，提取 sort_order
  const articles: ArticleInCollection[] = collection.collectionPosts
    .map((cp) => {
      const post = serializePost(cp.post as TbPost);
      return {
        ...post,
        sort_order: cp.sort_order,
      };
    })
    .filter((article) => article !== null) as ArticleInCollection[];

  // 更新浏览量（异步执行，不阻塞响应）
  incrementCollectionViews(collection.id).catch((error) => {
    console.error(`❌ 更新合集 ${collection.id} 浏览量失败:`, error);
  });

  return {
    ...serializeCollection(collection),
    article_count: articles.length,
    articles,
  };
}

/**
 * 根据slug获取合集详情及文章
 */
export async function getCollectionBySlug(slug: string): Promise<CollectionDetail | null> {
  return getCollectionDetail({ slug });
}

/** 根据 ID 获取公开可见的合集详情及文章。 */
export async function getPublicCollectionById(id: number): Promise<CollectionDetail | null> {
  return getCollectionDetail({ id });
}

/**
 * 根据 slug 或中文标题获取合集详情及文章
 */
export async function getCollectionByIdentifier(identifier: string): Promise<CollectionDetail | null> {
  const trimmedIdentifier = identifier.trim();

  if (!trimmedIdentifier) return null;

  return getCollectionDetail({
    OR: [
      { slug: trimmedIdentifier },
      { title: trimmedIdentifier },
    ],
  });
}

/**
 * 根据ID获取合集详情
 */
export async function getCollectionById(id: number): Promise<SerializedCollection | null> {
  const prisma = await getPrisma();

  const collection = await prisma.tbCollection.findFirst({
    where: { id, is_delete: 0 },
  });

  if (!collection) return null;

  const article_count = await getPublicCollectionArticleCounts([id], prisma);
  return {
    ...serializeCollection(collection),
    article_count: article_count.get(id) || 0,
  };
}

/** 获取后台合集文章，只包含当前用户可读的未删除文章。 */
export async function getCollectionArticlesForManagement(
  id: number,
  user: AuthUser | null = null,
): Promise<ArticleInCollection[] | null> {
  const prisma = await getPrisma();
  const collection = await prisma.tbCollection.findFirst({
    where: { id, is_delete: 0 },
    select: {
      collectionPosts: {
        orderBy: [{ sort_order: 'desc' }, { post: { date: 'desc' } }, { id: 'desc' }],
        where: { post: readablePostWhere(user) },
        select: {
          sort_order: true,
          post: {
            select: {
              id: true,
              title: true,
              path: true,
              slug: true,
              description: true,
              cover: true,
              date: true,
              visitors: true,
              likes: true,
              tags: true,
              category: true,
              layout: true,
              updated: true,
              hide: true,
              is_delete: true,
              seo_indexable: true,
              created_by: true,
            },
          },
        },
      },
    },
  });

  if (!collection) return null;

  return collection.collectionPosts.map((item) => ({
    ...serializePost(item.post as TbPost),
    sort_order: item.sort_order,
  }));
}

/**
 * 创建合集
 */
export async function createCollection(data: CreateCollectionDto): Promise<SerializedCollection> {
  const prisma = await getPrisma();

  const collection = await prisma.tbCollection.create({
    data: {
      title: data.title,
      slug: data.slug,
      description: data.description || null,
      cover: data.cover || null,
      background: data.background || null,
      color: data.color || null,
      ...(data.extends_json
        ? { extends_json: data.extends_json as Prisma.InputJsonValue }
        : {}),
      sort_order: data.sort_order ?? 0,
      created_by: data.created_by || null,
    },
  });

  return serializeCollection(collection);
}

/**
 * 更新合集
 */
export async function updateCollection(
  id: number,
  data: UpdateCollectionDto
): Promise<SerializedCollection | null> {
  const prisma = await getPrisma();

  try {
    // 先获取现有合集数据
    const existingCollection = await prisma.tbCollection.findUnique({
      where: { id },
    });

    if (!existingCollection) {
      return null;
    }

    // 准备更新数据
    const updateData: Record<string, unknown> = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.cover !== undefined) updateData.cover = data.cover;
    if (data.background !== undefined) updateData.background = data.background;
    if (data.color !== undefined) updateData.color = data.color;
    if (data.extends_json !== undefined) {
      updateData.extends_json = data.extends_json === null
        ? Prisma.DbNull
        : data.extends_json as Prisma.InputJsonValue;
    }
    if (data.status !== undefined) updateData.status = data.status;
    if (data.sort_order !== undefined) updateData.sort_order = data.sort_order;

    // 执行更新
    const collection = await prisma.tbCollection.update({
      where: { id },
      data: updateData,
    });

    // 检测字段变更并记录日志（异步执行，不阻塞响应）
    const changeData = {
      ...updateData,
      ...(data.extends_json !== undefined ? { extends_json: data.extends_json } : {}),
    };
    const changes = detectChanges(
      EntityType.COLLECTION,
      existingCollection,
      changeData
    );

    if (changes.length > 0) {
      createChangeLogsAsync({
        entityId: id,
        entityType: EntityType.COLLECTION,
        changes,
        userId: data.updated_by,
      });
    }

    return serializeCollection(collection);
  } catch {
    // 记录不存在
    return null;
  }
}

/**
 * 删除合集（软删除）
 */
export async function deleteCollection(id: number): Promise<boolean> {
  const prisma = await getPrisma();

  try {
    await prisma.tbCollection.update({
      where: { id },
      data: { is_delete: 1 },
    });

    return true;
  } catch {
    return false;
  }
}

/**
 * 将文章添加到合集
 */
export async function addPostsToCollection(
  collectionId: number,
  postIds: number[],
  userId?: number,
  transaction?: Prisma.TransactionClient,
) {
  const mutate = async (tx: Prisma.TransactionClient) => {
    // 先查询现有文章，避免重复
    const existing = await tx.tbCollectionPost.findMany({
      where: {
        collection_id: collectionId,
        post_id: { in: postIds },
      },
      select: { post_id: true },
    });

    const existingIds = existing.map((e) => e.post_id);
    const newPostIds = postIds.filter((id) => !existingIds.includes(id));

    // 所有入口（后台、文章编辑页、REST、MCP）统一分配当前最大序号后的新值。
    // 重新排序只能通过 updateCollectionOrder 完成，避免不同入口写出相互冲突的序号。
    const lastRelation = await tx.tbCollectionPost.findFirst({
      where: { collection_id: collectionId },
      orderBy: [{ sort_order: 'desc' }, { id: 'desc' }],
      select: { sort_order: true },
    });
    const nextSortOrder = (lastRelation?.sort_order ?? -1) + 1;

    // 批量创建关联
    const createData = newPostIds.map((postId, index) => ({
      collection_id: collectionId,
      post_id: postId,
      sort_order: nextSortOrder + index,
    }));

    if (createData.length > 0) {
      await tx.tbCollectionPost.createMany({ data: createData });
    }

    // 更新合集的 article_count
    await refreshCollectionArticleCount(collectionId, tx);

    return { created: createData.length, addedPostIds: newPostIds };
  };
  const result = transaction ? await mutate(transaction) : await (await getPrisma()).$transaction(mutate);

  // 独立调用沿用异步日志，文章联合更新时日志随事务提交。
  if (userId && result.addedPostIds.length > 0) {
    const prisma = transaction ?? await getPrisma();
    // 获取合集当前所有文章
    const currentPosts = await prisma.tbCollectionPost.findMany({
      where: { collection_id: collectionId },
      select: {
        post: { select: { id: true, title: true, path: true, slug: true } },
      },
      orderBy: [{ sort_order: 'desc' }, { id: 'desc' }],
    });

    const currentPostSnapshots = currentPosts.map(({ post }) => ({
      id: post.id,
      title: post.title,
      path: getPostPublicPath(post),
    }));
    const addedPostIdSet = new Set(result.addedPostIds);

    // 保存变更时的标题和路径快照，避免文章之后改名导致历史内容漂移。
    const changes = [{
      fieldName: 'posts' as const,
      displayName: '关联文章',
      oldValue: currentPostSnapshots.filter(({ id }) => !addedPostIdSet.has(id)),
      newValue: currentPostSnapshots,
      valueType: ValueType.ARRAY,
    }];

    const log = {
      entityId: collectionId,
      entityType: EntityType.COLLECTION,
      changes,
      userId,
    };
    if (transaction) await createChangeLogs(log, transaction);
    else void createChangeLogsAsync(log);
  }

  return result;
}

/**
 * 从合集移除文章
 */
export async function removePostsFromCollection(
  collectionId: number,
  postIds: number[],
  userId?: number,
  transaction?: Prisma.TransactionClient,
) {
  const mutate = async (tx: Prisma.TransactionClient) => {
    const existingRelations = await tx.tbCollectionPost.findMany({
      where: {
        collection_id: collectionId,
        post_id: { in: postIds },
      },
      select: { post_id: true },
    });

    await tx.tbCollectionPost.deleteMany({
      where: {
        collection_id: collectionId,
        post_id: { in: postIds },
      },
    });

    // 更新计数
    await refreshCollectionArticleCount(collectionId, tx);

    return existingRelations.map(({ post_id }) => post_id);
  };
  const removedPostIds = transaction ? await mutate(transaction) : await (await getPrisma()).$transaction(mutate);

  // 独立调用沿用异步日志，文章联合更新时日志随事务提交。
  if (userId && removedPostIds.length > 0) {
    const prisma = transaction ?? await getPrisma();
    // 获取合集当前所有文章（已移除后的状态）
    const currentPosts = await prisma.tbCollectionPost.findMany({
      where: { collection_id: collectionId },
      select: {
        post: { select: { id: true, title: true, path: true, slug: true } },
      },
      orderBy: [{ sort_order: 'desc' }, { id: 'desc' }],
    });

    const currentPostSnapshots = currentPosts.map(({ post }) => ({
      id: post.id,
      title: post.title,
      path: getPostPublicPath(post),
    }));
    const removedPosts = await prisma.tbPost.findMany({
      where: { id: { in: removedPostIds } },
      select: { id: true, title: true, path: true, slug: true },
    });

    // 保存文章标题和路径快照，便于历史记录直接说明具体文章。
    const changes = [{
      fieldName: 'posts' as const,
      displayName: '关联文章',
      oldValue: [...currentPostSnapshots, ...removedPosts.map((post) => ({ id: post.id, title: post.title, path: getPostPublicPath(post) }))],
      newValue: currentPostSnapshots,
      valueType: ValueType.ARRAY,
    }];

    const log = {
      entityId: collectionId,
      entityType: EntityType.COLLECTION,
      changes,
      userId,
    };
    if (transaction) await createChangeLogs(log, transaction);
    else void createChangeLogsAsync(log);
  }

  return true;
}

/**
 * 调整合集内文章顺序
 */
export async function updateCollectionOrder(
  collectionId: number,
  orders: { post_id: number; sort_order: number }[]
) {
  const prisma = await getPrisma();

  await prisma.$transaction(
    orders.map(({ post_id, sort_order }) =>
      prisma.tbCollectionPost.updateMany({
        where: { collection_id: collectionId, post_id },
        data: { sort_order },
      })
    )
  );

  return true;
}

/**
 * 调整合集全局顺序（合集本身的排序，越大越靠前）
 * 与 updateCollectionOrder 对应，只是写 tbCollection 而不是 tbCollectionPost。
 */
export async function updateCollectionsOrder(
  orders: { collection_id: number; sort_order: number }[]
) {
  const prisma = await getPrisma();

  await prisma.$transaction(
    orders.map(({ collection_id, sort_order }) =>
      prisma.tbCollection.updateMany({
        where: { id: collection_id },
        data: { sort_order },
      })
    )
  );

  return true;
}

/**
 * 获取文章所属的合集
 */
export async function getCollectionsByPostId(postId: number, tx?: Prisma.TransactionClient): Promise<PostCollectionInfo[]> {
  const prisma = tx ?? await getPrisma();

  const relations = await prisma.tbCollectionPost.findMany({
    where: {
      post_id: postId,
      collection: { status: 1, is_delete: 0 },
    },
    include: {
      collection: {
        select: {
          id: true,
          title: true,
          slug: true,
          cover: true,
          color: true,
        },
      },
    },
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });

  return relations.map((r) => ({
    ...r.collection,
    sort_order: r.sort_order,
  }));
}

/**
 * 增加合集浏览量
 */
export async function incrementCollectionViews(id: number) {
  const prisma = await getPrisma();

  try {
    await prisma.tbCollection.update({
      where: { id },
      data: { total_views: { increment: 1 } },
    });

    return true;
  } catch {
    return false;
  }
}

/**
 * 增加合集点赞数
 */
export async function incrementCollectionLikes(id: number) {
  const prisma = await getPrisma();

  try {
    await prisma.tbCollection.update({
      where: { id },
      data: { total_likes: { increment: 1 } },
    });

    return true;
  } catch {
    return false;
  }
}

/**
 * 合集简要信息（用于 RAG 上下文）
 */
export interface CollectionSummary {
  id: number;
  title: string;
  slug: string;
  description: string | null;
  articleCount: number;
  postIds: number[];
}

/**
 * 获取所有已发布合集的简要信息
 * 用于 Chat Agent 上下文，包含合集名称、描述和文章 ID 列表
 */
export async function getAllCollectionsSummary(): Promise<CollectionSummary[]> {
  const prisma = await getPrisma();

  const collections = await prisma.tbCollection.findMany({
    where: {
      status: 1,
      is_delete: 0,
    },
    select: {
      id: true,
      title: true,
      slug: true,
      description: true,
      collectionPosts: {
        select: {
          post_id: true,
        },
        where: {
          post: INDEXABLE_POST_WHERE,
        },
        orderBy: [{ sort_order: 'desc' }, { post: { date: 'desc' } }, { id: 'desc' }],
      },
    },
    orderBy: { id: 'asc' },
  });

  return collections
    .map((collection) => ({
      id: collection.id,
      title: collection.title,
      slug: collection.slug,
      description: collection.description,
      articleCount: collection.collectionPosts.length,
      postIds: collection.collectionPosts.map((cp) => cp.post_id),
    }))
    .sort((left, right) => right.articleCount - left.articleCount || left.id - right.id);
}
