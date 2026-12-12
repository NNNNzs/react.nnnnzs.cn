/**
 * API 接口注册表
 *
 * 统一声明 API 接口配置，用于：
 * 1. API 权限检查
 * 2. MCP 工具自动注册
 * 3. 管理界面配置
 *
 * 元数据的 Source of Truth 是各 route.ts 导出的 descriptor。
 * 本文件仅补充 MCP 专属字段（handler、mcpToolName、getOwnerId、apiPath）。
 * 新增/修改接口时，先修改对应 route.ts 的 descriptor，再通过 seed 脚本同步到数据库。
 */

import type { AuthUser } from '@/types/auth';
import type { Prisma } from '@/generated/prisma-client/client';
import { CONFIG_EDIT, FILE_UPLOAD } from '@/constants/permissions';
import { canViewPost, hasDataPermission } from '@/lib/permission';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { hasDraftAssetSelections } from '@/lib/content-draft-assets';
import { z } from 'zod';

// ---- 从 route.ts 导入 descriptor（元数据 Source of Truth）----
import { descriptor as postCreateRoute } from '@/app/api/post/create/route';
import { getDescriptor as postGetRoute, updateDescriptor as postUpdateRoute, deleteDescriptor as postDeleteRoute } from '@/app/api/post/[id]/route';
import { descriptor as postListRoute } from '@/app/api/post/list/route';
import { descriptor as postSeoIndexingRoute } from '@/app/api/post/seo-indexing/route';
import { descriptor as imageGenRoute } from '@/app/api/image-gen/route';
import { descriptor as imageRecognizeRoute } from '@/app/api/image-gen/recognize/route';
import { descriptor as ttsSynthesizeRoute } from '@/app/api/tts/synthesize/route';
import { descriptor as collectionCreateRoute } from '@/app/api/collection/create/route';
import { updateDescriptor as collectionUpdateRoute, deleteDescriptor as collectionDeleteRoute } from '@/app/api/collection/[id]/route';
import { descriptor as uploadRoute } from '@/app/api/fs/upload/route';
import { getDescriptor as aiProvidersGet, createDescriptor as aiProvidersCreate } from '@/app/api/config/ai/providers/route';
import { updateDescriptor as aiProviderUpdate, deleteDescriptor as aiProviderDelete } from '@/app/api/config/ai/providers/[id]/route';
import { descriptor as aiProviderFetchModels } from '@/app/api/config/ai/providers/[id]/fetch-models/route';
import { getDescriptor as aiBindingsGet, updateDescriptor as aiBindingsUpdate } from '@/app/api/config/ai/bindings/route';
import { descriptor as aiBindingActivate } from '@/app/api/config/ai/bindings/[id]/activate/route';
import { deleteDescriptor as aiBindingDelete } from '@/app/api/config/ai/bindings/[id]/route';
import { getDescriptor as aiScenariosGet, createDescriptor as aiScenarioCreate } from '@/app/api/config/ai/scenarios/route';
// ---- AI Lab Prompt 管理描述符 ----
import {
  listDescriptor as aiLabPromptsList,
  createDescriptor as aiLabPromptsCreate,
  createTemplateSchema,
} from '@/app/api/admin/ai-lab/prompts/route';
import {
  getDescriptor as aiLabPromptsGet,
  updateDescriptor as aiLabPromptsUpdate,
  updateTemplateSchema,
} from '@/app/api/admin/ai-lab/prompts/[slug]/route';
import {
  createDescriptor as aiLabPromptsCreateVersion,
  createVersionSchema,
} from '@/app/api/admin/ai-lab/prompts/[slug]/versions/route';
import { descriptor as aiLabPromptsDiff } from '@/app/api/admin/ai-lab/prompts/[slug]/diff/route';
import { descriptor as aiLabPromptsRender } from '@/app/api/admin/ai-lab/prompts/render/route';
import {
  createTopicSchema,
  createDescriptor as contentTopicCreateRoute,
  getDescriptor as contentTopicListRoute,
} from '@/app/api/create/topics/route';
import {
  deleteDescriptor as contentTopicDeleteRoute,
  getDescriptor as contentTopicGetRoute,
  updateDescriptor as contentTopicUpdateRoute,
  updateTopicSchema,
} from '@/app/api/create/topics/[id]/route';
import {
  createDescriptor as contentDraftCreateRoute,
  createDraftSchema,
  getDescriptor as contentDraftListRoute,
} from '@/app/api/create/drafts/route';
import {
  deleteDescriptor as contentDraftDeleteRoute,
  getDescriptor as contentDraftGetRoute,
  updateDescriptor as contentDraftUpdateRoute,
  updateDraftSchema,
} from '@/app/api/create/drafts/[id]/route';
import {
  createAssetSchema,
  createDescriptor as contentAssetCreateRoute,
  getDescriptor as contentAssetListRoute,
} from '@/app/api/create/assets/route';
import {
  deleteDescriptor as contentAssetDeleteRoute,
  getDescriptor as contentAssetGetRoute,
  updateAssetSchema,
  updateDescriptor as contentAssetUpdateRoute,
} from '@/app/api/create/assets/[id]/route';
import {
  descriptor as generateDraftImageRoute,
  generateDraftImageSchema,
} from '@/app/api/create/drafts/[id]/images/generate/route';

/** MCP 工具调用的 handler 类型 */
export type McpHandler = (
  args: Record<string, unknown>,
  user: AuthUser,
) => Promise<unknown>;

/** 接口注册表条目（继承 ApiDescriptor，仅补充运行时字段） */
export interface ApiRegistryEntry extends ApiDescriptor {
  /** API 路径模式 */
  apiPath: string;
  /** 是否暴露为 MCP 工具 */
  mcpEnabled: boolean;
  /** MCP 工具名（为空则自动生成） */
  mcpToolName?: string;
  /** MCP 工具的处理函数，直接引用 service 层方法 */
  handler?: McpHandler;
  /** 数据权限检查时，从资源中提取 owner_id 的函数 */
  getOwnerId?: (resource: unknown) => number | undefined;
}

function getPositiveId(args: Record<string, unknown>, resourceName: string) {
  const id = Number(args.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`无效的${resourceName} ID`);
  }
  return id;
}

function getScopedUserId(user: AuthUser, permissionCode: string) {
  return hasDataPermission(user, permissionCode) ? undefined : user.id;
}

function parseMcpInput<T>(
  result: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } },
): T {
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join('；'));
  }
  return result.data;
}

/**
 * 接口注册表声明
 *
 * 元数据来自 route.ts descriptor，本文件仅补充 MCP 专属字段。
 */
export const API_REGISTRY: ApiRegistryEntry[] = [
  // ---- 文章模块 ----
  {
    ...postCreateRoute,
    apiPath: '/api/post/create',
    mcpEnabled: true,
    mcpToolName: 'create_article',
    handler: async (args, user) => {
      const { createPost } = await import('@/services/post');
      const { addPostsToCollection, getCollectionBySlug, getCollectionsByPostId } = await import('@/services/collection');
      const { collectPostCacheImpact } = await import('@/lib/cache-impact');
      const { scheduleCacheImpact } = await import('@/services/cache-refresh');
      const { bestEffortCacheRead } = await import('@/services/cache-impact-snapshot');
      const { collections, ...postArgs } = args;

      const post = await createPost({ ...postArgs, created_by: user.id });

      if (collections) {
        const tokens = String(collections).split(',').map(s => s.trim()).filter(Boolean);
        for (const token of tokens) {
          const num = Number(token);
          const collectionId = !isNaN(num)
            ? num
            : (await getCollectionBySlug(token))?.id;

          if (collectionId) {
            await addPostsToCollection(collectionId, [post.id], user.id);
          }
        }
      }

      scheduleCacheImpact(collectPostCacheImpact({
        kind: 'create',
        after: post,
        afterCollections: await bestEffortCacheRead(
          `post:${post.id}:mcp-create-collections`,
          () => getCollectionsByPostId(post.id),
          [],
        ),
      }));
      return post;
    },
  },
  {
    ...postSeoIndexingRoute,
    apiPath: '/api/post/seo-indexing',
    mcpEnabled: false,
  },
  {
    ...contentTopicListRoute,
    apiPath: '/api/create/topics',
    mcpEnabled: true,
    mcpToolName: 'list_content_topics',
    handler: async (args, user) => {
      const { listContentTopics } = await import('@/services/content-creation');
      return listContentTopics({
        pageNum: args.pageNum as number | undefined,
        pageSize: args.pageSize as number | undefined,
        query: args.query as string | undefined,
        status: args.status as string | undefined,
        sourcePostId: args.sourcePostId as number | undefined,
        userId: getScopedUserId(user, contentTopicListRoute.permissionCode!),
      });
    },
  },
  // ---- 内容创作模块 ----
  {
    ...contentTopicCreateRoute,
    apiPath: '/api/create/topics',
    mcpEnabled: true,
    mcpToolName: 'create_content_topic',
    handler: async (args, user) => {
      const { createContentTopic } = await import('@/services/content-creation');
      const validation = createTopicSchema.safeParse(args);
      if (!validation.success) {
        throw new Error(validation.error.issues.map((issue) => issue.message).join('；'));
      }
      return createContentTopic({
        ...validation.data,
        created_by: user.id,
      });
    },
  },
  {
    ...contentTopicGetRoute,
    apiPath: '/api/create/topics/[id]',
    mcpEnabled: true,
    mcpToolName: 'get_content_topic',
    handler: async (args) => {
      const { getContentTopic } = await import('@/services/content-creation');
      return getContentTopic(getPositiveId(args, '选题'));
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentTopicUpdateRoute,
    apiPath: '/api/create/topics/[id]',
    mcpEnabled: true,
    mcpToolName: 'update_content_topic',
    handler: async (args) => {
      const { updateContentTopic } = await import('@/services/content-creation');
      const id = getPositiveId(args, '选题');
      const { id: _id, ...input } = args;
      void _id;
      return updateContentTopic(id, parseMcpInput(updateTopicSchema.safeParse(input)));
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentTopicDeleteRoute,
    apiPath: '/api/create/topics/[id]',
    mcpEnabled: true,
    mcpToolName: 'delete_content_topic',
    handler: async (args) => {
      const { deleteContentTopic } = await import('@/services/content-creation');
      return deleteContentTopic(getPositiveId(args, '选题'));
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentDraftListRoute,
    apiPath: '/api/create/drafts',
    mcpEnabled: true,
    mcpToolName: 'list_content_drafts',
    handler: async (args, user) => {
      const { listContentDrafts } = await import('@/services/content-creation');
      return listContentDrafts({
        pageNum: args.pageNum as number | undefined,
        pageSize: args.pageSize as number | undefined,
        query: args.query as string | undefined,
        platform: args.platform as string | undefined,
        type: args.type as string | undefined,
        status: args.status as string | undefined,
        topicId: args.topicId as number | undefined,
        userId: getScopedUserId(user, contentDraftListRoute.permissionCode!),
      });
    },
  },
  {
    ...contentDraftCreateRoute,
    apiPath: '/api/create/drafts',
    mcpEnabled: true,
    mcpToolName: 'create_content_draft',
    handler: async (args, user) => {
      const [{ createContentDraft }, { assertContentDraftPreviewSigningConfigured, withContentDraftPreviewUrl }] = await Promise.all([
        import('@/services/content-creation'),
        import('@/lib/content-draft-preview'),
      ]);
      assertContentDraftPreviewSigningConfigured();
      const input = parseMcpInput(createDraftSchema.safeParse(args));
      if (
        hasDraftAssetSelections(input.assets)
        && contentAssetListRoute.permissionCode
        && !user.permissions.includes(contentAssetListRoute.permissionCode)
      ) {
        throw new Error(`无权限：需要 ${contentAssetListRoute.permissionCode}`);
      }
      return withContentDraftPreviewUrl((await createContentDraft({
        ...input,
        created_by: user.id,
        asset_user_id: getScopedUserId(user, contentAssetListRoute.permissionCode!),
      }))!);
    },
  },
  {
    ...contentDraftGetRoute,
    apiPath: '/api/create/drafts/[id]',
    mcpEnabled: true,
    mcpToolName: 'get_content_draft',
    handler: async (args) => {
      const [{ getContentDraft }, { assertContentDraftPreviewSigningConfigured, withContentDraftPreviewUrl }] = await Promise.all([
        import('@/services/content-creation'),
        import('@/lib/content-draft-preview'),
      ]);
      assertContentDraftPreviewSigningConfigured();
      const draft = await getContentDraft(getPositiveId(args, '草稿'));
      return draft ? withContentDraftPreviewUrl(draft) : null;
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentDraftUpdateRoute,
    apiPath: '/api/create/drafts/[id]',
    mcpEnabled: true,
    mcpToolName: 'update_content_draft',
    handler: async (args, user) => {
      const [{ updateContentDraft }, { assertContentDraftPreviewSigningConfigured, withContentDraftPreviewUrl }] = await Promise.all([
        import('@/services/content-creation'),
        import('@/lib/content-draft-preview'),
      ]);
      assertContentDraftPreviewSigningConfigured();
      const id = getPositiveId(args, '草稿');
      const { id: _id, ...input } = args;
      void _id;
      const parsed = parseMcpInput(updateDraftSchema.safeParse(input));
      if (
        hasDraftAssetSelections(parsed.assets)
        && contentAssetListRoute.permissionCode
        && !user.permissions.includes(contentAssetListRoute.permissionCode)
      ) {
        throw new Error(`无权限：需要 ${contentAssetListRoute.permissionCode}`);
      }
      return withContentDraftPreviewUrl((await updateContentDraft(id, {
        ...parsed,
        asset_user_id: getScopedUserId(user, contentAssetListRoute.permissionCode!),
      }))!);
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentDraftDeleteRoute,
    apiPath: '/api/create/drafts/[id]',
    mcpEnabled: true,
    mcpToolName: 'delete_content_draft',
    handler: async (args) => {
      const { deleteContentDraft, getContentDraft } = await import('@/services/content-creation');
      const id = getPositiveId(args, '草稿');
      const draft = await getContentDraft(id);
      if (!draft) return null;
      await deleteContentDraft(id);
      return draft;
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentAssetListRoute,
    apiPath: '/api/create/assets',
    mcpEnabled: true,
    mcpToolName: 'list_content_assets',
    handler: async (args, user) => {
      const { listContentAssets } = await import('@/services/content-creation');
      const source = args.source === 'generated' || args.source === 'uploaded' ? args.source : undefined;
      return listContentAssets({
        pageNum: args.pageNum as number | undefined,
        pageSize: args.pageSize as number | undefined,
        query: args.query as string | undefined,
        group: args.group as string | undefined,
        source,
        favorite: args.favorite as boolean | undefined,
        draftId: args.draftId as number | undefined,
        topicId: args.topicId as number | undefined,
        userId: getScopedUserId(user, contentAssetListRoute.permissionCode!),
      });
    },
  },
  {
    ...contentAssetCreateRoute,
    inputSchema: {
      ...contentAssetCreateRoute.inputSchema,
      properties: {
        ...((contentAssetCreateRoute.inputSchema?.properties ?? {}) as Record<string, unknown>),
        draft_id: { type: 'number', description: '可选；创建素材后立即关联的草稿 ID' },
      },
    },
    apiPath: '/api/create/assets',
    mcpEnabled: true,
    mcpToolName: 'create_content_asset',
    handler: async (args, user) => {
      const { createLinkedContentImageAsset } = await import('@/services/content-creation');
      const input = parseMcpInput(createAssetSchema.extend({
        draft_id: z.coerce.number().int().positive().optional().nullable(),
      }).safeParse(args));
      if (
        input.draft_id
        && contentDraftUpdateRoute.permissionCode
        && !user.permissions.includes(contentDraftUpdateRoute.permissionCode)
      ) {
        throw new Error(`无权限：需要 ${contentDraftUpdateRoute.permissionCode}`);
      }
      return createLinkedContentImageAsset({
        imageUrl: input.image_url,
        title: input.title,
        group: input.group,
        created_by: user.id,
        draft_id: input.draft_id,
        asset_user_id: getScopedUserId(user, contentAssetListRoute.permissionCode!),
        draft_user_id: getScopedUserId(user, contentDraftUpdateRoute.permissionCode!),
      });
    },
  },
  {
    ...contentAssetGetRoute,
    apiPath: '/api/create/assets/[id]',
    mcpEnabled: true,
    mcpToolName: 'get_content_asset',
    handler: async (args) => {
      const { getContentImageAsset } = await import('@/services/content-creation');
      return getContentImageAsset(getPositiveId(args, '素材'));
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentAssetUpdateRoute,
    apiPath: '/api/create/assets/[id]',
    mcpEnabled: true,
    mcpToolName: 'update_content_asset',
    handler: async (args) => {
      const { updateContentImageAsset } = await import('@/services/content-creation');
      const id = getPositiveId(args, '素材');
      const { id: _id, ...input } = args;
      void _id;
      const parsed = parseMcpInput(updateAssetSchema.safeParse(input));
      return updateContentImageAsset(id, {
        title: parsed.title,
        group: parsed.group,
        isFavorite: parsed.is_favorite,
      });
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...contentAssetDeleteRoute,
    apiPath: '/api/create/assets/[id]',
    mcpEnabled: true,
    mcpToolName: 'delete_content_asset',
    handler: async (args) => {
      const { deleteContentImageAsset } = await import('@/services/content-creation');
      return deleteContentImageAsset(getPositiveId(args, '素材'));
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...generateDraftImageRoute,
    apiPath: '/api/create/drafts/[id]/images/generate',
    mcpEnabled: true,
    mcpToolName: 'generate_draft_image',
    handler: async (args, user) => {
      const { generateContentDraftImage } = await import('@/services/content-creation');
      const input = parseMcpInput(generateDraftImageSchema.safeParse(args));
      const draftId = Number(args.draft_id);
      if (!Number.isInteger(draftId) || draftId <= 0) {
        throw new Error('无效的草稿 ID');
      }

      return generateContentDraftImage({
        draftId,
        options: {
          prompt: input.prompt,
          image: input.image,
          images: input.images,
        },
        title: input.title,
        group: input.group,
        createdBy: user.id,
        source: 'MCP',
      });
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...postUpdateRoute,
    apiPath: '/api/post/[id]',
    mcpEnabled: true,
    mcpToolName: 'update_article',
    handler: async (args, user) => {
      const { getPostByIdIncludingDeleted, updatePost } = await import('@/services/post');
      const { addPostsToCollection, removePostsFromCollection, getCollectionBySlug, getCollectionsByPostId } = await import('@/services/collection');
      const { collectPostCacheImpact } = await import('@/lib/cache-impact');
      const { scheduleCacheImpact } = await import('@/services/cache-refresh');
      const { bestEffortCacheRead } = await import('@/services/cache-impact-snapshot');
      const postId = args.id as number;
      const [before, beforeCollections] = await Promise.all([
        bestEffortCacheRead(
          `post:${postId}:mcp-before-update`,
          () => getPostByIdIncludingDeleted(postId),
          null,
        ),
        bestEffortCacheRead(
          `post:${postId}:mcp-before-collections`,
          () => getCollectionsByPostId(postId),
          [],
        ),
      ]);

      // 提取合集操作参数，不传给 updatePost
      const { add_to_collections, remove_from_collections, ...postArgs } = args;

      // 解析合集标识（支持 slug 或 ID）为数字 ID
      const resolveCollectionIds = async (raw: string | undefined): Promise<number[]> => {
        if (!raw) return [];
        const tokens = String(raw).split(',').map(s => s.trim()).filter(Boolean);
        const ids: number[] = [];
        for (const token of tokens) {
          const num = Number(token);
          if (!isNaN(num)) {
            ids.push(num);
          } else {
            // 尝试按 slug 查找
            const col = await getCollectionBySlug(token);
            if (col) ids.push(col.id);
          }
        }
        return ids;
      };

      // 处理添加到合集
      if (add_to_collections) {
        const colIds = await resolveCollectionIds(add_to_collections as string);
        for (const colId of colIds) {
          await addPostsToCollection(colId, [postId], user.id);
        }
      }

      // 处理从合集移除
      if (remove_from_collections) {
        const colIds = await resolveCollectionIds(remove_from_collections as string);
        for (const colId of colIds) {
          await removePostsFromCollection(colId, [postId], user.id);
        }
      }

      const after = await updatePost(postId, postArgs, user.id);
      if (after) {
        scheduleCacheImpact(collectPostCacheImpact({
          kind: 'update',
          before,
          after,
          beforeCollections,
          afterCollections: await bestEffortCacheRead(
            `post:${postId}:mcp-after-collections`,
            () => getCollectionsByPostId(postId),
            [],
          ),
          changedFields: [
            ...Object.keys(postArgs),
            ...(add_to_collections || remove_from_collections ? ['collections'] : []),
          ],
        }));
      }
      return after && !canViewPost(user, after) ? { id: after.id } : after;
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...postDeleteRoute,
    apiPath: '/api/post/[id]',
    mcpEnabled: true,
    mcpToolName: 'delete_article',
    handler: async (args, user) => {
      const { getPostByIdIncludingDeleted, deletePost } = await import('@/services/post');
      const { getCollectionsByPostId } = await import('@/services/collection');
      const { collectPostCacheImpact } = await import('@/lib/cache-impact');
      const { scheduleCacheImpact } = await import('@/services/cache-refresh');
      const { bestEffortCacheRead } = await import('@/services/cache-impact-snapshot');
      const postId = args.id as number;
      const post = await getPostByIdIncludingDeleted(postId);
      const beforeCollections = await bestEffortCacheRead(
        `post:${postId}:mcp-before-delete-collections`,
        () => getCollectionsByPostId(postId),
        [],
      );
      const success = await deletePost(postId);
      if (success && post) {
        scheduleCacheImpact(collectPostCacheImpact({
          kind: 'delete',
          before: post,
          after: null,
          beforeCollections,
        }));
      }
      return { success, post: post && canViewPost(user, post) ? post : null };
    },
    getOwnerId: (resource) => (resource as { created_by?: number })?.created_by,
  },
  {
    ...postGetRoute,
    apiPath: '/api/post/[id]',
    mcpEnabled: true,
    mcpToolName: 'get_article',
    handler: async (args, user) => {
      const { getPostById, getPostByTitle } = await import('@/services/post');
      const { getCollectionsByPostId } = await import('@/services/collection');
      if ((args.id !== undefined) === (args.title !== undefined)) {
        throw new Error('请提供文章 ID 或标题，二选一');
      }
      const post = args.id !== undefined
        ? await getPostById(args.id as number, user)
        : await getPostByTitle(args.title as string, user);
      if (post) {
        return { ...post, collections: await getCollectionsByPostId(post.id) };
      }
      return null;
    },
  },
  {
    ...postListRoute,
    apiPath: '/api/post/list',
    mcpEnabled: true,
    mcpToolName: 'list_articles',
    handler: async (args, user) => {
      const { getPostList } = await import('@/services/post');
      const { getCollectionsByPostId } = await import('@/services/collection');
      const result = await getPostList({
        pageNum: (args.pageNum as number) ?? 1,
        pageSize: (args.pageSize as number) ?? 10,
        query: args.keyword as string | undefined,
        hide: args.hide as string | undefined,
        seo_indexable: args.seo_indexable as boolean | undefined,
      }, user);
      // 批量查询文章合集信息
      const postIds = result.record.map(p => p.id);
      const colMap: Record<number, unknown[]> = {};
      if (postIds.length > 0) {
        const colPromises = postIds.map(async (id) => {
          colMap[id] = await getCollectionsByPostId(id);
        });
        await Promise.all(colPromises);
      }
      return {
        ...result,
        record: result.record.map(p => ({
          ...p,
          collections: colMap[p.id] || [],
        })),
      };
    },
  },
  // ---- 图片生成模块 ----
  {
    ...imageGenRoute,
    apiPath: '/api/image-gen',
    mcpEnabled: true,
    mcpToolName: 'generate_image',
    description: '创建 AI 图片生成异步任务；可选传入参考图，立即返回 jobId、预分配 CDN URL 和 MCP resourceUri。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '图片描述提示词' },
        images: { type: 'array', items: { type: 'string' }, description: '可选参考图片 URL 列表' },
        group: { type: 'string', description: '图片任务分组，仅用于管理和筛选' },
      },
      required: ['prompt'],
    },
    handler: async (args, user) => {
      const { createImageGenerationJob } = await import('@/services/image-gen-job');
      return createImageGenerationJob({
        options: {
          prompt: args.prompt as string,
          images: Array.isArray(args.images)
            ? args.images.filter((item): item is string => typeof item === 'string')
            : undefined,
        },
        userId: user.id,
        source: 'MCP',
        group: args.group as string | undefined,
      });
    },
  },
  // ---- 图片识别模块 ----
  {
    ...imageRecognizeRoute,
    apiPath: '/api/image-gen/recognize',
    mcpEnabled: true,
    mcpToolName: 'recognize_image',
    handler: async (args) => {
      const { recognizeImage } = await import('@/services/image-recognition');
      const detail = ['low', 'high', 'auto'].includes(String(args.detail))
        ? String(args.detail) as 'low' | 'high' | 'auto'
        : undefined;
      return recognizeImage({
        imageUrl: args.imageUrl as string | undefined,
        base64: args.base64 as string | undefined,
        mimeType: args.mimeType as string | undefined,
        prompt: args.prompt as string | undefined,
        detail,
        maxTokens: args.maxTokens as number | undefined,
      });
    },
  },
  // ---- TTS 语音合成模块 ----
  {
    ...ttsSynthesizeRoute,
    apiPath: '/api/tts/synthesize',
    mcpEnabled: true,
    mcpToolName: 'synthesize_speech',
    description: '创建 TTS 语音合成异步任务，立即返回 jobId、预分配 CDN URL 和 MCP resourceUri；通过 resourceUri 轮询任务状态，ready 后取 audioUrl 播放/下载。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要合成的文本（必填）' },
        model: { type: 'string', description: 'TTS 模型，如 mimo-v2.5-tts（默认取系统配置）' },
        voice: { type: 'string', description: '音色名称，如 冰糖/茉莉（默认取系统配置）' },
        instruction: { type: 'string', description: '风格指令（可选）' },
      },
      required: ['text'],
    },
    handler: async (args, user) => {
      const { createTTSJob } = await import('@/services/tts-job');
      return createTTSJob({
        options: {
          text: args.text as string,
          model: args.model as string | undefined,
          voice: args.voice as string | undefined,
          instruction: args.instruction as string | undefined,
        },
        userId: user.id,
        source: 'MCP',
      });
    },
  },
  // ---- 图片上传模块（MCP 可用）----
  {
    ...uploadRoute,
    apiPath: '/api/fs/upload',
    mcpEnabled: true,
    mcpToolName: 'upload_file',
    permissionCode: FILE_UPLOAD,
    handler: async (args) => {
      const { base64ToBuffer, downloadFileFromUrl, normalizeCosKey, uploadFileToCOS } = await import('@/services/file-upload');
      const filename = (args.filename as string | undefined) || 'attachment.bin';
      const key = (args.key || args.cosKey) as string | undefined;

      if (args.url) {
        const downloadedFile = await downloadFileFromUrl(args.url as string, args.filename as string | undefined);
        const url = await uploadFileToCOS({
          ...downloadedFile,
          ext: args.ext as string | undefined,
          key,
        });
        return { url, ...(key ? { key: normalizeCosKey(key) } : {}) };
      }

      if (!args.base64) {
        throw new Error('缺少文件内容：请传 base64 或 url');
      }

      const url = await uploadFileToCOS({
        buffer: base64ToBuffer(args.base64 as string),
        filename,
        mimetype: args.mimeType as string | undefined,
        ext: args.ext as string | undefined,
        key,
      });
      return { url, ...(key ? { key: normalizeCosKey(key) } : {}) };
    },
  },
  // ---- 合集模块（仅 API，不暴露 MCP）----
  {
    ...collectionCreateRoute,
    apiPath: '/api/collection/create',
    mcpEnabled: false,
  },
  {
    ...collectionUpdateRoute,
    apiPath: '/api/collection/[id]',
    mcpEnabled: false,
  },
  {
    ...collectionDeleteRoute,
    apiPath: '/api/collection/[id]',
    mcpEnabled: false,
  },
  // ---- 配置模块（无 descriptor，保持内联）----
  {
    code: 'config_update',
    name: '修改配置',
    module: 'config',
    apiPath: '/api/config/[key]',
    method: 'PUT',
    mcpEnabled: false,
    permissionCode: CONFIG_EDIT,
  },
  // ---- AI 供应商管理 ----
  { ...aiProvidersGet, apiPath: '/api/config/ai/providers', mcpEnabled: false },
  { ...aiProvidersCreate, apiPath: '/api/config/ai/providers', mcpEnabled: false },
  { ...aiProviderUpdate, apiPath: '/api/config/ai/providers/[id]', mcpEnabled: false },
  { ...aiProviderDelete, apiPath: '/api/config/ai/providers/[id]', mcpEnabled: false },
  { ...aiProviderFetchModels, apiPath: '/api/config/ai/providers/[id]/fetch-models', mcpEnabled: false },
  // ---- AI 场景绑定 ----
  { ...aiBindingsGet, apiPath: '/api/config/ai/bindings', mcpEnabled: false },
  { ...aiBindingsUpdate, apiPath: '/api/config/ai/bindings', mcpEnabled: false },
  { ...aiBindingActivate, apiPath: '/api/config/ai/bindings/[id]/activate', mcpEnabled: false },
  { ...aiBindingDelete, apiPath: '/api/config/ai/bindings/[id]', mcpEnabled: false },
  // ---- AI 场景管理 ----
  { ...aiScenariosGet, apiPath: '/api/config/ai/scenarios', mcpEnabled: false },
  { ...aiScenarioCreate, apiPath: '/api/config/ai/scenarios', mcpEnabled: false },
  // ---- AI Lab Prompt 管理 ----
  {
    ...aiLabPromptsList,
    apiPath: '/api/admin/ai-lab/prompts',
    mcpEnabled: true,
    mcpToolName: 'list_prompt_templates',
    handler: async (args) => {
      const { listAiTemplates } = await import('@/services/ai-template');
      return listAiTemplates({
        pageNum: args.pageNum ? Number(args.pageNum) : undefined,
        pageSize: args.pageSize ? Number(args.pageSize) : undefined,
        query: args.query as string | undefined,
        type: args.type as string | undefined,
        scope: args.scope as string | undefined,
        status: args.status as string | undefined,
      });
    },
  },
  {
    ...aiLabPromptsCreate,
    apiPath: '/api/admin/ai-lab/prompts',
    mcpEnabled: true,
    mcpToolName: 'create_prompt_template',
    handler: async (args, user) => {
      const { createAiTemplate } = await import('@/services/ai-template');
      const parsed = parseMcpInput(createTemplateSchema.safeParse(args));
      return createAiTemplate({
        ...parsed,
        metadata: (parsed.metadata as Prisma.InputJsonValue | null) ?? undefined,
        createdBy: user.id,
      });
    },
  },
  {
    ...aiLabPromptsGet,
    apiPath: '/api/admin/ai-lab/prompts/[slug]',
    mcpEnabled: true,
    mcpToolName: 'get_prompt_template',
    handler: async (args) => {
      const slug = String(args.slug || '').trim();
      if (!slug) throw new Error('缺少参数 slug');
      const { getAiTemplateBySlug } = await import('@/services/ai-template');
      const template = await getAiTemplateBySlug(slug);
      if (!template) throw new Error(`模板 ${slug} 不存在`);
      return template;
    },
  },
  {
    ...aiLabPromptsUpdate,
    apiPath: '/api/admin/ai-lab/prompts/[slug]',
    mcpEnabled: true,
    mcpToolName: 'update_prompt_template',
    handler: async (args) => {
      const slug = String(args.slug || '').trim();
      if (!slug) throw new Error('缺少参数 slug');
      const { updateAiTemplate, activateAiTemplateVersion, getAiTemplateBySlug } = await import('@/services/ai-template');
      const { slug: _slug, ...rest } = args;
      void _slug;
      const parsed = parseMcpInput(updateTemplateSchema.safeParse(rest));
      const { currentVersion, ...templateUpdates } = parsed;
      const hasTemplateUpdates = Object.keys(templateUpdates).length > 0;

      if (hasTemplateUpdates) {
        await updateAiTemplate(slug, {
          ...templateUpdates,
          metadata: (templateUpdates.metadata as Prisma.InputJsonValue | null) ?? undefined,
        });
      }

      if (currentVersion !== undefined) {
        return activateAiTemplateVersion(slug, currentVersion);
      }

      if (hasTemplateUpdates) {
        return getAiTemplateBySlug(slug);
      }

      throw new Error('至少提供一个需要更新的模板字段或 currentVersion');
    },
  },
  {
    ...aiLabPromptsCreateVersion,
    apiPath: '/api/admin/ai-lab/prompts/[slug]/versions',
    mcpEnabled: true,
    mcpToolName: 'create_prompt_version',
    handler: async (args, user) => {
      const slug = String(args.slug || '').trim();
      if (!slug) throw new Error('缺少参数 slug');
      const { createAiTemplateVersion } = await import('@/services/ai-template');
      const { slug: _slug, ...rest } = args;
      void _slug;
      const parsed = parseMcpInput(createVersionSchema.safeParse(rest));
      return createAiTemplateVersion({
        slug,
        content: parsed.content,
        metadata: (parsed.metadata as Prisma.InputJsonValue | null) ?? undefined,
        changeNote: parsed.changeNote,
        activate: parsed.activate ?? true,
        createdBy: user.id,
      });
    },
  },
  { ...aiLabPromptsDiff, apiPath: '/api/admin/ai-lab/prompts/[slug]/diff', mcpEnabled: false },
  { ...aiLabPromptsRender, apiPath: '/api/admin/ai-lab/prompts/render', mcpEnabled: false },
];

// ============ 运行时查询 ============

/** 精确路径索引（静态路径，如 /api/post/list） */
const registryByPath: Map<string, ApiRegistryEntry> = new Map();
/** 模式路径列表（动态路径，如 /api/post/[id]） */
const registryByPattern: ApiRegistryEntry[] = [];
/** MCP 工具名索引 */
const registryByMcpTool: Map<string, ApiRegistryEntry> = new Map();

// 构建索引
for (const entry of API_REGISTRY) {
  const key = `${entry.method}:${entry.apiPath}`;

  // 区分精确路径和模式路径（含 [id] 等动态段）
  if (entry.apiPath.includes('[')) {
    registryByPattern.push(entry);
  } else {
    registryByPath.set(key, entry);
  }

  if (entry.mcpEnabled && entry.mcpToolName) {
    registryByMcpTool.set(entry.mcpToolName, entry);
  }
}

/**
 * 匹配路由模式
 *
 * 支持：
 * - /api/post/[id] 匹配 /api/post/123
 * - /api/post/[...path] 匹配 /api/post/a/b/c
 */
function matchRoutePattern(pattern: string, pathname: string): boolean {
  // 将模式转换为正则表达式
  const regexStr = pattern
    .replace(/\[([^\]]+)\]/g, (_, param) => {
      if (param.startsWith('...')) {
        // 捕获剩余所有路径
        return '(.+)';
      }
      // 捕获单个路径段
      return '([^/]+)';
    })
    .replace(/\//g, '\\/');

  const regex = new RegExp(`^${regexStr}$`);
  return regex.test(pathname);
}

/**
 * 根据请求路径和方法查找接口配置
 *
 * 匹配优先级：
 * 1. 精确匹配（静态路径，如 /api/post/list）
 * 2. 模式匹配（动态路径，如 /api/post/[id]）
 *
 * 注意：精确路径和模式路径不会冲突，因为：
 * - /api/post/list → 精确匹配
 * - /api/post/123 → 模式匹配 /api/post/[id]
 */
export function matchApiRegistry(pathname: string, method: string): ApiRegistryEntry | null {
  // 1. 精确匹配（O(1) 查找）
  const exact = registryByPath.get(`${method}:${pathname}`);
  if (exact) return exact;

  // 2. 模式匹配（遍历动态路径模式）
  for (const entry of registryByPattern) {
    if (entry.method !== method) continue;
    if (matchRoutePattern(entry.apiPath, pathname)) {
      return entry;
    }
  }
  return null;
}

/** 获取所有启用了 MCP 的接口（从数据库读取） */
export async function getMcpEnabledEntries(): Promise<ApiRegistryEntry[]> {
  const { prisma } = await import('@/lib/prisma');
  const dbEntries = await prisma.tbApiRegistry.findMany({
    where: { mcp_enabled: 1, status: 1 },
  });

  return dbEntries
    .map(db => {
      const codeEntry = API_REGISTRY.find(e => e.code === db.code);
      if (!codeEntry || !codeEntry.handler) {
        return null;
      }
      return {
        ...codeEntry,
        mcpEnabled: true,
        mcpToolName: db.mcp_tool_name || codeEntry.mcpToolName,
        permissionCode: db.permission_code || codeEntry.permissionCode,
      };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);
}

/** 根据 MCP 工具名查找接口配置 */
export function getEntryByMcpToolName(toolName: string): ApiRegistryEntry | undefined {
  return registryByMcpTool.get(toolName);
}

/** 根据接口编码查找接口配置 */
export function getEntryByCode(code: string): ApiRegistryEntry | undefined {
  return API_REGISTRY.find(e => e.code === code);
}
