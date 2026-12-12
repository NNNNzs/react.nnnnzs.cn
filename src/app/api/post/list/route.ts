/**
 * 博客文章列表API
 * GET /api/post/list
 */

import { NextRequest, NextResponse } from 'next/server';
import { getPostList } from '@/services/post';
import { successResponse, errorResponse } from '@/dto/response.dto';
import type { QueryCondition } from '@/dto/post.dto';
import { getAuthUserFromRequest } from '@/lib/auth';
import { hasDataPermission, hasPermissionCode } from '@/lib/permission';
import { POST_VIEW, POST_VIEW_DELETED } from '@/constants/permissions';
import type { ApiDescriptor } from '@/types/api-descriptor';

/** 接口自描述信息 */
export const descriptor: ApiDescriptor = {
  code: 'post_list',
  name: '文章列表',
  module: 'post',
  method: 'GET',
  permissionCode: POST_VIEW,
  inputSchema: {
    type: 'object',
    properties: {
      pageNum: { type: 'number', description: '页码（默认1）' },
      pageSize: { type: 'number', description: '每页数量（默认10）' },
      keyword: { type: 'string', description: '搜索关键词' },
      hide: { type: 'string', description: '可见性过滤' },
      seo_indexable: { type: 'boolean', description: 'SEO 收录状态过滤' },
    },
  },
};

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const pageNum = Number(searchParams.get('pageNum')) || 1;
    const pageSize = Number(searchParams.get('pageSize')) || 10;
    const hide = searchParams.get('hide') || '0';
    const query = searchParams.get('query') || '';
    const createdBy = searchParams.get('created_by');
    const isDelete = searchParams.get('is_delete'); // 是否包含已删除文章
    const seoIndexableParam = searchParams.get('seo_indexable');

    if (seoIndexableParam !== null && !['true', 'false'].includes(seoIndexableParam)) {
      return NextResponse.json(errorResponse('seo_indexable 必须为 true 或 false'), { status: 400 });
    }

    // 获取用户信息（可能为空）
    const user = await getAuthUserFromRequest(request.headers);

    if (!['0', '1', 'all'].includes(hide) || (isDelete !== null && !['0', '1'].includes(isDelete))) {
      return NextResponse.json(errorResponse('文章状态参数无效'), { status: 400 });
    }
    const permission = isDelete === '1' ? POST_VIEW_DELETED : POST_VIEW;
    if (isDelete === '1' || hide !== '0' || createdBy) {
      if (!user) return NextResponse.json(errorResponse('未授权'), { status: 401 });
      const owner = createdBy ? Number(createdBy) : user.id;
      if (!Number.isSafeInteger(owner) || owner <= 0) {
        return NextResponse.json(errorResponse('无效的作者 ID'), { status: 400 });
      }
      if (!hasPermissionCode(user, permission) || !hasDataPermission(user, permission, owner)) {
        return NextResponse.json(errorResponse('无权限查看该范围的文章'), { status: 403 });
      }
    }

    const params: QueryCondition = {
      pageNum,
      pageSize,
      hide,
      query,
      seo_indexable: seoIndexableParam === null ? undefined : seoIndexableParam === 'true',
    };

    if (createdBy) params.created_by = Number(createdBy);
    if (isDelete === '1') params.is_delete = 1;

    const result = await getPostList(params, user);
    return NextResponse.json(successResponse(result), {
      headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
    });
  } catch (error) {
    console.error('获取文章列表失败:', error);
    return NextResponse.json(errorResponse('获取文章列表失败'), {
      status: 500,
    });
  }
}
