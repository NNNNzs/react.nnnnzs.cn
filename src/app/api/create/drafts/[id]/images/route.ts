import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { CONTENT_CREATE, CONTENT_EDIT, CONTENT_VIEW } from '@/constants/permissions';
import { errorResponse, successResponse } from '@/dto/response.dto';
import { requirePermission, hasDataPermission, hasPermissionCode } from '@/lib/permission';
import { appendConfirmedImages, getContentDraft } from '@/services/content-creation';
import { ContentDraftAssetPermissionError, ContentDraftAssetValidationError, proposedImagesSchema } from '@/lib/content-draft-assets';
import { validationErrorResponse } from '../../../_utils';

const input = z.object({ images: proposedImagesSchema }).strict();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const check = await requirePermission(request, CONTENT_EDIT);
    if ('error' in check) return NextResponse.json(errorResponse(check.error), { status: check.status });
    const { user } = check;
    if (!hasPermissionCode(user, CONTENT_CREATE) || !hasPermissionCode(user, CONTENT_VIEW)) {
      return NextResponse.json(errorResponse('需要素材创建和查看权限'), { status: 403 });
    }
    const id = Number((await context.params).id);
    if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json(errorResponse('无效的草稿 ID'), { status: 400 });
    const draft = await getContentDraft(id);
    if (!draft) return NextResponse.json(errorResponse('草稿不存在'), { status: 404 });
    if (![CONTENT_EDIT, CONTENT_VIEW].every(code => hasDataPermission(user, code, draft.created_by))) {
      return NextResponse.json(errorResponse('无权限操作此资源'), { status: 403 });
    }
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse(parsed.error);
    const result = await appendConfirmedImages(id, user.id, parsed.data.images,
      hasDataPermission(user, CONTENT_VIEW) ? undefined : user.id);
    return NextResponse.json(successResponse(result));
  } catch (error) {
    if (error instanceof ContentDraftAssetPermissionError) return NextResponse.json(errorResponse(error.message), { status: 403 });
    if (error instanceof ContentDraftAssetValidationError) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(errorResponse('保存草稿图片失败'), { status: 500 });
  }
}
