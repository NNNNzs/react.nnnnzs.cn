import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { getPersonaApprovalSession } from '@/lib/persona-approval-auth';
import { approvalFailure, approvalOk, approvalRateLimit, approvalReject, permitApprovalOrigin, readApprovalJson } from '@/lib/persona-approval-http';
import { getApprovalBatch, updateApprovalBatch } from '@/services/persona-approval';

export const dynamic = 'force-dynamic';

export const getDescriptor: ApiDescriptor = {
  code: 'persona_approval_get', name: '查看数字人审批批次', module: 'persona-approval', method: 'GET',
  permissionCode: PERSONA_APPROVAL_MANAGE,
};
export const updateDescriptor: ApiDescriptor = {
  code: 'persona_approval_update', name: '保存、提交或撤回人工审批', module: 'persona-approval', method: 'PATCH',
  permissionCode: PERSONA_APPROVAL_MANAGE,
};

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const session = await getPersonaApprovalSession();
    if (session.status !== 200) return approvalReject(session.status, session.message);
    const { user } = session;
    if (!await approvalRateLimit(`user:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    return approvalOk(await getApprovalBatch(user.id, (await context.params).id));
  } catch (error) { return approvalFailure(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    if (!permitApprovalOrigin(request)) return approvalReject(403, '不允许跨站提交审批');
    const session = await getPersonaApprovalSession();
    if (session.status !== 200) return approvalReject(session.status, session.message);
    const { user } = session;
    if (!await approvalRateLimit(`user:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    const input = await readApprovalJson(request, 16_384);
    return approvalOk(await updateApprovalBatch(user.id, (await context.params).id, input));
  } catch (error) { return approvalFailure(error); }
}
