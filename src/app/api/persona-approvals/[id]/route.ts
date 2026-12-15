import { getPersonaApprovalAdmin } from '@/lib/persona-approval-auth';
import { approvalFailure, approvalOk, approvalRateLimit, approvalReject, permitApprovalOrigin, readApprovalJson } from '@/lib/persona-approval-http';
import { getApprovalBatch, updateApprovalBatch } from '@/services/persona-approval';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const user = await getPersonaApprovalAdmin();
    if (!user) return approvalReject(403, '无权访问数字人审批');
    if (!await approvalRateLimit(`admin:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    return approvalOk(await getApprovalBatch(user.id, (await context.params).id));
  } catch (error) { return approvalFailure(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    if (!permitApprovalOrigin(request)) return approvalReject(403, '不允许跨站提交审批');
    const user = await getPersonaApprovalAdmin();
    if (!user) return approvalReject(403, '无权访问数字人审批');
    if (!await approvalRateLimit(`admin:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    const input = await readApprovalJson(request, 16_384);
    return approvalOk(await updateApprovalBatch(user.id, (await context.params).id, input));
  } catch (error) { return approvalFailure(error); }
}
