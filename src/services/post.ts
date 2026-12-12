import type { AuthUser } from '@/types/auth';
import { readablePostWhere } from '@/lib/permission';
import { getPrisma } from '@/lib/prisma';
import type {
  QueryCondition,
  PageQueryRes,
  Archive,
  SerializedPost,
  BatchPostSeoIndexingResult,
} from '@/dto/post.dto';
import { Prisma, type TbPost } from '@/generated/prisma-client/client';
import dayjs from 'dayjs';
import { createPostVersion } from '@/services/post-version';
import { postEmbeddingAction } from '@/services/embedding/post-impact';
import { queueEmbedPost } from '@/services/embedding';
import { detectChanges } from '@/services/entity-change-detector';
import { createChangeLogs } from '@/services/entity-change-log';
import { EntityType } from '@/types/entity-change';
import { refreshCollectionArticleCountsForPost } from '@/services/collection-count';
import { INDEXABLE_POST_WHERE, PUBLIC_POST_WHERE } from '@/lib/post-visibility';
import { decodePostPath, getPostPublicPath, isPostPermalink, isPostSlug, postPath, POST_PATH_PREFIX, POST_SLUG_ERROR, resolvePostPath, splitPostPath } from '@/lib/post-path';
import { findPublicLegacyPost } from './post-permalink';
import { numberedPostSlug, suggestPostSlug } from '@/lib/post-slug';
import { queuePostSlugGeneration } from '@/services/post-slug-job';

/**
 * 将字符串标签转换为数组
 * @param tags 数据库中的标签字符串 'tag1,tag2,tag3'
 * @returns 标签数组 ['tag1', 'tag2', 'tag3']
 */
function parseTagsString(tags: string | null | undefined): string[] {
  if (!tags || typeof tags !== 'string') {
    return [];
  }
  return tags
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean);
}

/**
 * 将 Prisma 实体序列化为纯对象
 *
 * 说明：
 * - tags: 手动将数据库字符串 'tag1,tag2,tag3' 转换为数组 ['tag1', 'tag2', 'tag3']
 * - date/updated: 转换为 ISO 字符串格式，便于 JSON 序列化
 */
export function serializePost(post: TbPost): SerializedPost {
  const result: SerializedPost & Partial<Pick<TbPost, 'rss_guid' | 'legacy_paths' | 'slug' | 'slug_pending'>> = {
    ...post,
    path: getPostPublicPath(post),
    // 手动将字符串转换为数组
    tags: parseTagsString(post.tags),
    // 日期字段转换为 ISO 字符串
    date: post.date ? new Date(post.date).toISOString() : null,
    updated: post.updated ? new Date(post.updated).toISOString() : null,
  };
  delete result.rss_guid;
  delete result.legacy_paths;
  delete result.slug;
  delete result.slug_pending;
  return result;
}

/**
 * 获取公开且未删除的文章总数
 */
export async function getPublicPostCount(): Promise<number> {
  const prisma = await getPrisma();

  return prisma.tbPost.count({
    where: INDEXABLE_POST_WHERE,
  });
}

/**
 * 生成背景图
 */
function genCover(date: Date | string): string {
  const dateStr = dayjs(date).format('YYYYMMDD');
  return `https://static.nnnnzs.cn/bing/${dateStr}.png`;
}

/**
 * 获取文章列表
 */
export async function getPostList(params: QueryCondition, user: AuthUser | null = null): Promise<PageQueryRes<SerializedPost>> {
  const {
    pageNum = 1,
    pageSize = 10,
    hide = '0',
    query = '',
    created_by,
    is_delete,
    seo_indexable,
  } = params;

  const prisma = await getPrisma();

  // 构建查询条件
  const whereConditions: Prisma.TbPostWhereInput = {
    AND: [readablePostWhere(user, is_delete === 1)],
  };

  // is_delete 参数：明确指定时使用指定值，否则默认为 0（未删除）
  if (is_delete !== undefined) {
    whereConditions.is_delete = is_delete;
  } else {
    whereConditions.is_delete = 0;
  }

  if (hide !== 'all') {
    whereConditions.hide = hide;
  }

  // 按创建者过滤
  if (created_by !== undefined) {
    whereConditions.created_by = created_by;
  }

  if (seo_indexable !== undefined) {
    whereConditions.seo_indexable = seo_indexable;
  }

  if (query) {
    whereConditions.OR = [
      { content: { contains: query } },
      { title: { contains: query } }
    ];
  }

  // 查询数据
  const [data, count] = await Promise.all([
    prisma.tbPost.findMany({
      where: whereConditions,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
      select: {
        id: true,
        path: true,
        slug: true,
        title: true,
        category: true,
        tags: true,
        date: true,
        updated: true,
        cover: true,
        layout: true,
        description: true,
        visitors: true,
        likes: true,
        hide: true,
        is_delete: true,
        seo_indexable: true,
        created_by: true,
        rag_status: true,
        rag_error: true,
        rag_updated_at: true,
        // content 不在列表中返回
        content: false,
      },
    }),
    prisma.tbPost.count({ where: whereConditions }),
  ]);

  // 序列化日期对象并确保 tags 是数组格式
  const serializedData = data.map(post => serializePost(post as TbPost));

  return {
    record: serializedData,
    total: count,
    pageNum,
    pageSize,
  };
}

async function getPublicPostAtPath(path: string): Promise<SerializedPost | null> {
  const prisma = await getPrisma();
  if (isPostPermalink(path)) {
    const slug = path.slice(POST_PATH_PREFIX.length);
    const post = await prisma.tbPost.findUnique({ where: { slug, ...PUBLIC_POST_WHERE } });
    if (post?.slug === slug) return serializePost(post);
  }

  const legacy = await findPublicLegacyPost(path);
  if (!legacy) return null;
  const post = await prisma.tbPost.findUnique({ where: { id: legacy.id, ...PUBLIC_POST_WHERE } });
  return post ? serializePost(post) : null;
}

/** 路由参数已由 Next.js 逐段解码。 */
export async function getPostByPathSegments(segments: readonly string[]): Promise<SerializedPost | null> {
  const path = resolvePostPath(segments);
  return path ? getPublicPostAtPath(path) : null;
}

/** 详情 API 的 path 值兼容编码过的 URL 和旧数据库中的原始路径。 */
export async function getPostByPath(path: string): Promise<SerializedPost | null> {
  const encoded = resolvePostPath(decodePostPath(path));
  const raw = resolvePostPath(splitPostPath(path));
  if (!encoded || !raw || encoded === raw) {
    const match = encoded ?? raw;
    return match ? getPublicPostAtPath(match) : null;
  }

  const [encodedPost, rawPost] = await Promise.all([
    getPublicPostAtPath(encoded),
    getPublicPostAtPath(raw),
  ]);
  if (encodedPost && rawPost && encodedPost.id !== rawPost.id) return null;
  return encodedPost ?? rawPost;
}

/** 只在当前读者可见的未删除文章中匹配，重名时要求改用 ID。 */
export async function getPostByTitle(title: string, user: AuthUser | null = null): Promise<SerializedPost | null> {
  if (typeof title !== 'string' || !title.trim()) return null;
  const prisma = await getPrisma();
  const matches = await prisma.tbPost.findMany({
    where: { title, ...readablePostWhere(user) },
    take: 2,
  });
  return matches.length === 1 ? serializePost(matches[0]) : null;
}

/** 默认只读公开文章，管理入口必须传入服务端身份。 */
export async function getPostById(
  id: number,
  user: AuthUser | null = null,
  options: { includeDeleted?: boolean } = {},
): Promise<SerializedPost | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const prisma = await getPrisma();
  const post = await prisma.tbPost.findUnique({
    where: { id, AND: readablePostWhere(user, options.includeDeleted) },
  });
  return post ? serializePost(post) : null;
}

/** 批量获取可索引文章，供搜索和 RAG 做数据库最终过滤。 */
export async function getIndexablePostsByIds(ids: number[]): Promise<Map<number, SerializedPost>> {
  if (ids.length === 0) return new Map();

  const prisma = await getPrisma();
  const posts = await prisma.tbPost.findMany({
    where: {
      ...INDEXABLE_POST_WHERE,
      id: { in: ids },
    },
  });

  return new Map(posts.map((post) => [post.id, serializePost(post)]));
}

/** 仅获取可索引文章 ID，供不需要正文的搜索 API 使用。 */
export async function getIndexablePostIds(ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();

  const prisma = await getPrisma();
  const posts = await prisma.tbPost.findMany({
    where: {
      ...INDEXABLE_POST_WHERE,
      id: { in: ids },
    },
    select: { id: true },
  });

  return new Set(posts.map((post) => post.id));
}

/**
 * 根据 ID 获取文章，包含软删除记录。
 *
 * 仅供已经在路由层完成回收站权限校验的后台流程使用；公开读取仍应使用
 * getPostById，以避免意外暴露已删除文章。
 */
export async function getPostByIdIncludingDeleted(id: number): Promise<SerializedPost | null> {
  const prisma = await getPrisma();
  const post = await prisma.tbPost.findUnique({
    where: {
      id,
    },
  });

  return post ? serializePost(post) : null;
}

/**
 * 获取归档数据
 * 
 * 注意：查询所有字段以满足 SerializedPost 类型要求
 * 虽然归档页面可能只需要部分字段，但保持类型一致性很重要
 */
export async function getArchives(): Promise<Archive[]> {
  const prisma = await getPrisma();
  const posts = await prisma.tbPost.findMany({
    where: INDEXABLE_POST_WHERE,
    orderBy: {
      date: 'desc',
    },
  });

  // 按年份分组
  const archivesMap = new Map<string, SerializedPost[]>();
  
  posts.forEach((post) => {
    const serializedPost = serializePost(post);

    if (serializedPost.date) {
      const year = dayjs(serializedPost.date).format('YYYY');
      if (!archivesMap.has(year)) {
        archivesMap.set(year, []);
      }
      archivesMap.get(year)?.push(serializedPost);
    }
  });

  // 转换为数组并排序
  const archives: Archive[] = Array.from(archivesMap.entries())
    .map(([year, posts]) => ({
      year,
      posts,
    }))
    .sort((a, b) => Number(b.year) - Number(a.year));

  return archives;
}

export class PostSlugError extends Error {
  constructor(message: string, public readonly status: 400 | 409) {
    super(message);
    this.name = 'PostSlugError';
  }
}

function createLegacyPostPath(title: string, date: Date | string): string {
  const datePath = dayjs(date).format('YYYY/MM/DD');
  const legacySlug = title.trim()
    .replace(/[\s+#?/&=,;!$'()*\[\]@]+/g, '-')
    .replace(/[，；！？：""''（）【】《》]+/g, '-')
    .replace(/[:：]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `/${datePath}/${legacySlug || 'article'}`;
}

async function createPostWithPath(
  data: Omit<Prisma.TbPostUncheckedCreateInput, 'path' | 'slug' | 'slug_pending'>,
  slug: string | null,
  manual: boolean,
) {
  const prisma = await getPrisma();
  let baseSlug = slug;

  for (let index = 1, retries = 0; ;) {
    const candidate = baseSlug ? numberedPostSlug(baseSlug, index) : null;
    const path = candidate ? postPath(candidate) : createLegacyPostPath(data.title || '', data.date || new Date());
    try {
      const post = await prisma.$transaction(async (tx) => {
        const previous = await tx.tbPost.findFirst({
          where: {
            OR: [
              { path },
              { legacy_paths: { array_contains: path } },
            ],
          },
          select: { id: true },
        });
        return previous ? null : tx.tbPost.create({
          data: { ...data, path, slug: candidate, slug_pending: !manual },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (post) return post;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === 'P2034' && retries < 2) {
        // 事务冲突后重新检查当前名称及历史别名的占用。
        retries++;
        continue;
      }
      if (error.code !== 'P2002') throw error;
    }
    if (manual) throw new PostSlugError('此链接名称已被使用，请换一个名称', 409);
    if (!baseSlug) {
      // 日期链接冲突时用本地拼音短链临时承接，AI 任务仍会异步生成最终链接。
      baseSlug = suggestPostSlug(data.title || '');
      index = 1;
      retries = 0;
      continue;
    }
    index++;
    retries = 0;
  }
}

/**
 * 创建文章
 * 
 * 说明：
 * - tags: 接收数组或字符串，手动转换为逗号分隔的字符串存储
 * - date/updated: 接收 Date 对象
 */
export async function createPost(data: Partial<Omit<TbPost, 'tags'>> & { tags?: string | string[] | null }): Promise<SerializedPost> {
  const manualSlug = data.slug?.trim();
  if (manualSlug && !isPostSlug(manualSlug)) throw new PostSlugError(POST_SLUG_ERROR, 400);
  const now = new Date();
  
  // 处理日期：统一转换为 Date 对象
  const dateValue = data.date ? new Date(data.date) : now;
  
  // 生成或使用提供的 cover
  const cover = data.cover || genCover(dateValue);

  // 处理 tags: 手动转换为逗号分隔的字符串
  // 输入: ['tag1', 'tag2'] 或 'tag1,tag2'
  // 输出: 'tag1,tag2' (存储到数据库)
  let tagsString: string | null = null;
  if (data.tags !== undefined && data.tags !== null) {
    // 类型守卫：允许运行时接收 string 或 string[]
    const rawTags = data.tags as string | string[];
    if (Array.isArray(rawTags)) {
      // 数组 → 字符串
      const filteredTags = rawTags
        .filter(Boolean)
        .map((tag: string) => String(tag).trim())
        .filter(Boolean);
      tagsString = filteredTags.length > 0 ? filteredTags.join(',') : null;
    } else if (typeof rawTags === 'string') {
      // 字符串 → 清理后的字符串
      tagsString = rawTags.trim() || null;
    } else {
      throw new Error('tags must be an array or string');
    }
  }

  const result = await createPostWithPath({
    title: data.title || null,
    category: data.category || null,
    tags: tagsString,
    cover,
    layout: data.layout || null,
    content: data.content || '', // content 字段不允许为 null
    description: data.description || null,
    date: dateValue,
    updated: now,
    hide: data.hide || '0',
    is_delete: 0,
    // 隐藏文章会返回 404，不能同时保留搜索引擎索引许可。
    seo_indexable: data.hide === '1' ? false : data.seo_indexable ?? true,
    visitors: 0,
    likes: 0,
    // 创建人：允许上层传入，默认为空
    created_by: data.created_by ?? null,
    // RAG 状态初始化
    rag_status: 'pending',
    rag_error: null,
  }, manualSlug || null, Boolean(manualSlug));

  const changes = detectChanges(EntityType.POST, {}, result as unknown as Record<string, unknown>);
  if (changes.length > 0) {
    await createChangeLogs({
      entityId: result.id,
      entityType: EntityType.POST,
      changes,
      userId: data.created_by ?? undefined,
    });
  }

  if (result.content) {
    await createPostVersion(result.id, result.content, data.created_by ?? undefined);
  }

  // 异步添加到向量化队列（不阻塞响应）
  if (result.content) {
    (async () => {
      try {
        await queueEmbedPost({
          postId: result.id,
          title: result.title || '',
          content: result.content,
          hide: result.hide || '0',
          priority: 5, // 新文章优先级略高
        });
      } catch (error) {
        console.error(`❌ 添加文章 ${result.id} 到向量化队列失败:`, error);
      }
    })();
  }

  // 固定链接生成在后台执行；失败不会影响文章保存，slug_pending 会在下次启动时恢复任务。
  if (!manualSlug && result.slug_pending) {
    queuePostSlugGeneration({ postId: result.id, title: result.title || '' });
  }

  return serializePost(result);
}

/**
 * 更新文章
 *
 * 说明：
 * - tags: 接收数组或字符串，手动转换为逗号分隔的字符串存储
 * - date: 接收 Date 对象
 * - createdBy: 创建人ID（可选，用于版本管理）
 */
export async function updatePost(
  id: number,
  data: Partial<TbPost>,
  createdBy?: number
): Promise<SerializedPost | null> {
  const prisma = await getPrisma();
  const result = await prisma.$transaction(async tx => {
    const before = await tx.tbPost.findUnique({ where: { id } });
    if (!before) return null;
    const after = await writePostUpdate(tx, before, data, createdBy);
    return { before, after };
  });
  if (!result) return null;
  schedulePostEmbedding(result.before, result.after);
  return serializePost(result.after);
}

/** 只写当前事务，队列及缓存任务由调用方在提交后调度。 */
export async function writePostUpdate(
  prisma: Prisma.TransactionClient,
  existingPost: TbPost,
  data: Partial<TbPost>,
  createdBy?: number,
) {
  const id = existingPost.id;
  const now = new Date();
  const updateData: Record<string, unknown> = {
    updated: now,
  };

  // 检查内容是否有更新
  const hasContentUpdate = data.content !== undefined && data.content !== existingPost.content;

  // 处理 tags: 手动转换为字符串格式
  if (data.tags !== undefined) {
    if (data.tags === null) {
      updateData.tags = null;
    } else {
      const rawTags = data.tags as string | string[];
      if (Array.isArray(rawTags)) {
        // 数组 → 字符串
        const filteredTags = rawTags
          .filter(Boolean)
          .map((tag: string) => String(tag).trim())
          .filter(Boolean);
        updateData.tags = filteredTags.length > 0 ? filteredTags.join(',') : null;
      } else if (typeof rawTags === 'string') {
        // 字符串 → 清理后的字符串
        updateData.tags = rawTags.trim() || null;
      } else {
        throw new Error('tags must be an array, string, or null');
      }
    }
  }

  // 处理日期：统一转换为 Date 对象
  if (data.date !== undefined && data.date !== null) {
    const newDate = new Date(data.date);
    updateData.date = newDate;

    // 调试日志：比较日期
    const oldDate = existingPost.date;
    console.log('📅 日期变更检测:', {
      oldDate: oldDate?.toISOString(),
      newDate: newDate.toISOString(),
      oldTimestamp: oldDate ? Math.floor(oldDate.getTime() / 1000) : null,
      newTimestamp: Math.floor(newDate.getTime() / 1000),
      isChanged: oldDate ? Math.floor(oldDate.getTime() / 1000) !== Math.floor(newDate.getTime() / 1000) : 'no old date',
    });
  }

  if (data.title) updateData.title = data.title;

  // 处理 cover 字段
  // - undefined: 不传该字段，不更新 cover（保持原值）
  // - null 或空字符串: 自动生成 cover
  // - 具体值: 使用该值
  if (data.cover !== undefined) {
    if (data.cover === '' || data.cover === null) {
      // 显式设置为空时，自动生成
      const dateForCover = (updateData.date as Date) || existingPost.date;
      updateData.cover = genCover(dateForCover);
    } else {
      // 使用传入的值
      updateData.cover = data.cover;
    }
  }

  // 添加其他字段
  if (data.category !== undefined) updateData.category = data.category;
  if (data.layout !== undefined) updateData.layout = data.layout;
  if (data.content !== undefined) {
    updateData.content = data.content;
  }
  if (data.description !== undefined) updateData.description = data.description;
  if (data.hide !== undefined) updateData.hide = data.hide;
  const nextHide = data.hide ?? existingPost.hide;
  if (nextHide === '1') {
    // 隐藏文章会返回 404；即使请求同时传入 true，也必须禁止索引。
    updateData.seo_indexable = false;
  } else if (data.seo_indexable !== undefined) {
    updateData.seo_indexable = data.seo_indexable;
  }
  if (data.visitors !== undefined) updateData.visitors = data.visitors;
  if (data.likes !== undefined) updateData.likes = data.likes;


  const updatedPost = await prisma.tbPost.update({
    where: { id },
    data: updateData,
  });

  if (existingPost.hide !== updatedPost.hide || existingPost.is_delete !== updatedPost.is_delete) {
    await refreshCollectionArticleCountsForPost(id, prisma);
  }

  // 检测字段变更并记录日志，确保 MCP/HTTP 请求返回前日志已落库
  const changes = detectChanges(
    EntityType.POST,
    existingPost,
    updateData
  );

  if (changes.length > 0) {
    await createChangeLogs({
      entityId: id,
      entityType: EntityType.POST,
      changes,
      userId: createdBy,
    }, prisma);
  }

  // 内容修订始终保留版本；回收站中的文章在明确恢复前不能重新进入向量检索。
  if (hasContentUpdate && updatedPost.content) {
    await createPostVersion(id, updatedPost.content, createdBy, prisma);
  }

  return updatedPost;
}

export function schedulePostEmbedding(existingPost: TbPost, updatedPost: TbPost) {
  const id = updatedPost.id;
  const action = postEmbeddingAction(existingPost, updatedPost);
  if (action) {
    void queueEmbedPost({
      postId: id,
      title: updatedPost.title ?? '',
      content: updatedPost.content,
      hide: updatedPost.hide ?? '0',
      priority: 5,
      action,
    }).catch(error => console.error(`文章 ${id} 添加到向量化队列失败`, error));
  }
}

export class BatchPostSeoIndexingError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404,
  ) {
    super(message);
    this.name = 'BatchPostSeoIndexingError';
  }
}

export interface BatchPostSeoIndexingInput {
  postIds: number[];
  seoIndexable: boolean;
  userId: number;
  canEditAll: boolean;
}

export interface BatchPostSeoIndexingMutation extends BatchPostSeoIndexingResult {
  before: SerializedPost[];
  after: SerializedPost[];
}

/**
 * 原子批量修改文章 SEO 收录状态。
 *
 * 此操作刻意不复用 updatePost，避免修改正文更新时间、创建正文版本或触发向量化。
 */
export async function updatePostsSeoIndexing(
  input: BatchPostSeoIndexingInput,
): Promise<BatchPostSeoIndexingMutation> {
  const prisma = await getPrisma();
  const uniqueIds = [...new Set(input.postIds)];

  return prisma.$transaction(async (tx) => {
    const posts = await tx.tbPost.findMany({
      where: { id: { in: uniqueIds } },
      orderBy: { id: 'asc' },
    });

    if (posts.length !== uniqueIds.length) {
      throw new BatchPostSeoIndexingError('部分文章不存在', 404);
    }
    if (posts.some((post) => post.is_delete !== 0)) {
      throw new BatchPostSeoIndexingError('批量操作不能包含已删除文章', 400);
    }
    if (input.seoIndexable && posts.some((post) => post.hide === '1')) {
      throw new BatchPostSeoIndexingError('隐藏文章不能设置为允许搜索引擎索引', 400);
    }
    if (!input.canEditAll && posts.some((post) => post.created_by !== input.userId)) {
      throw new BatchPostSeoIndexingError('无权限编辑部分文章', 403);
    }

    const changedPosts = posts.filter(
      (post) => post.seo_indexable !== input.seoIndexable,
    );

    if (changedPosts.length > 0) {
      await tx.tbPost.updateMany({
        where: { id: { in: changedPosts.map((post) => post.id) }, is_delete: 0 },
        data: { seo_indexable: input.seoIndexable },
      });
      await tx.tbEntityChangeLog.createMany({
        data: changedPosts.map((post) => ({
          entity_id: post.id,
          entity_type: EntityType.POST,
          field_name: 'seo_indexable',
          old_value: String(post.seo_indexable),
          new_value: String(input.seoIndexable),
          value_type: 'boolean',
          created_by: input.userId,
        })),
      });
    }

    return {
      updatedCount: changedPosts.length,
      seoIndexable: input.seoIndexable,
      before: posts.map(serializePost),
      after: posts.map((post) => serializePost({
        ...post,
        seo_indexable: input.seoIndexable,
      })),
    };
  });
}

/**
 * 删除文章
 */
export async function deletePost(id: number): Promise<boolean> {
  const prisma = await getPrisma();
  const result = await prisma.tbPost.update({
    where: { id },
    data: {
      is_delete: 1,
    },
  });

  await refreshCollectionArticleCountsForPost(id, prisma);

  // 异步删除向量数据（不阻塞响应）
  if (result) {
    (async () => {
      try {
        const { removePostEmbeddings } = await import('@/services/embedding');
        await removePostEmbeddings(id);
      } catch (error) {
        console.error(`❌ 删除文章 ${id} 的向量数据失败:`, error);
      }
    })();
  }

  return !!result;
}

/**
 * 恢复软删除文章。
 *
 * 向量重建和公开缓存刷新由调用方在恢复成功后显式触发，避免编辑回收站内容时
 * 意外产生公开侧副作用。
 */
export async function restorePost(id: number): Promise<SerializedPost | null> {
  const prisma = await getPrisma();
  const existingPost = await prisma.tbPost.findUnique({ where: { id } });

  if (!existingPost || existingPost.is_delete === 0) {
    return null;
  }

  const restoredPost = await prisma.tbPost.update({
    where: { id },
    data: {
      is_delete: 0,
      updated: new Date(),
    },
  });

  await refreshCollectionArticleCountsForPost(id, prisma);

  return serializePost(restoredPost);
}
