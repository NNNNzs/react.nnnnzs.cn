import { getPersonaApprovalAdmin } from '@/lib/persona-approval-auth';
import { approvalFailure, approvalOk, approvalRateLimit, approvalReject } from '@/lib/persona-approval-http';
import { listApprovalBatches } from '@/services/persona-approval';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const user = await getPersonaApprovalAdmin();
    if (!user) return approvalReject(403, '无权访问数字人审批');
    if (!await approvalRateLimit(`admin:${user.id}`, 180)) return approvalReject(429, '请求过于频繁');
    return approvalOk(await listApprovalBatches(user.id, new URL(request.url).searchParams.get("after") ?? undefined));
  } catch (error) { return approvalFailure(error); }
}
