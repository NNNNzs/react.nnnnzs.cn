import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { getPersonaApprovalSession } from '@/lib/persona-approval-auth';
import { approvalFailure, approvalOk, approvalRateLimit, approvalReject } from '@/lib/persona-approval-http';
import { listApprovalBatches } from '@/services/persona-approval';

export const dynamic = 'force-dynamic';

export const descriptor: ApiDescriptor = {
  code: 'persona_approval_list', name: '查看数字人审批批次列表', module: 'persona-approval', method: 'GET',
  permissionCode: PERSONA_APPROVAL_MANAGE,
};

export async function GET(request: Request) {
  try {
    const session = await getPersonaApprovalSession();
    if (session.status !== 200) return approvalReject(session.status, session.message);
    const { user } = session;
    if (!await approvalRateLimit(`user:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    return approvalOk(await listApprovalBatches(user.id, new URL(request.url).searchParams.get("after") ?? undefined));
  } catch (error) { return approvalFailure(error); }
}
