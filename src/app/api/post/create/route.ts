/**
 * 创建博客文章API
 * POST /api/post/create
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createPost, PostSlugError } from '@/services/post';
import { requirePermission } from '@/lib/permission';
import { POST_CREATE } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { collectPostCacheImpact } from '@/lib/cache-impact';
import { scheduleCacheImpact } from '@/services/cache-refresh';
import { isPostSlug, POST_SLUG_ERROR } from '@/lib/post-path';

/** 接口自描述信息 */
export const descriptor: ApiDescriptor = {
  code: 'post_create',
  name: '创建文章',
  description: '创建新博客文章。创作前必须先从 MCP Prompts 加载 blog-writing-style-guide 并应用其中的标签、分类与合集规则，再读取 blog://tags 和 blog://collections 确认现有标签和合集。标签优先从动态受控词表（30 个）里选，每篇 2–5 个，结构为 1 个主题 + 1 个类型 + 0–2 个技术栈；词表里没有的标签先问用户，用户确认后可新增进词表，不要自行发明。产品名不单独成标签。',
  module: 'post',
  method: 'POST',
  permissionCode: POST_CREATE,
  cacheTags: ['post', 'home', 'post-list', 'tags', 'tag-list', 'archives'],
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '文章标题' },
      slug: { type: 'string', description: '可选的固定链接名称，仅使用小写字母、数字和连字符；留空时由 AI 生成' },
      content: { type: 'string', description: '文章内容（Markdown）' },
      category: { type: 'string', description: '分类' },
      tags: { type: 'string', description: '逗号分隔的标签；优先从 blog://tags 的动态受控词表里选，每篇 2–5 个' },
      collections: { type: 'string', description: '逗号分隔的合集ID或slug' },
      description: { type: 'string', description: '简短描述' },
      cover: { type: 'string', description: '封面图URL' },
      hide: { type: 'string', description: '1隐藏 0显示' },
      seo_indexable: { type: 'boolean', description: '是否允许搜索引擎索引，默认 true；隐藏文章强制为 false' },
    },
    required: ['title', 'content'],
  },
};

// 定义文章创建的验证schema
const createPostSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(200, '标题不能超过200个字符'),
  slug: z.string().trim().refine((slug) => !slug || isPostSlug(slug), POST_SLUG_ERROR).optional(),
  content: z.string().min(1, '内容不能为空'),
  category: z.string().optional().nullable(),
  tags: z.union([
    z.array(z.string()),
    z.string(),
  ]).optional().nullable(),
  description: z.string().max(500, '描述不能超过500个字符').optional().nullable(),
  cover: z.string().optional().nullable(),
  layout: z.string().optional().nullable(),
  date: z.union([
    z.string().transform(str => new Date(str)),
    z.date(),
  ]).optional().nullable(),
  hide: z.enum(['0', '1']).optional(),
  seo_indexable: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    // 权限检查
    const check = await requirePermission(request, POST_CREATE);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }
    const { user } = check;

    const body = await request.json();

    // 使用Zod验证输入
    const validationResult = createPostSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessages = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return NextResponse.json(
        errorResponse(`输入验证失败: ${errorMessages}`),
        { status: 400 }
      );
    }

    const result = await createPost({
      ...validationResult.data,
      // 创建人使用当前登录用户
      created_by: user.id,
    });

    // 注意：createPost 服务层已经自动将文章添加到向量化队列
    // 无需在此处手动调用向量化接口

    scheduleCacheImpact(collectPostCacheImpact({
      kind: 'create',
      after: result,
      afterCollections: [],
    }));

    return NextResponse.json(successResponse(result, '创建成功'));
  } catch (error) {
    if (error instanceof PostSlugError) {
      return NextResponse.json(errorResponse(error.message), { status: error.status });
    }
    console.error('创建文章失败:', error);
    return NextResponse.json(errorResponse('创建文章失败'), { status: 500 });
  }
}
