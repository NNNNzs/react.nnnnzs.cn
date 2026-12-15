import { cookies } from 'next/headers';
import { TOKEN_KEY, validateTokenWithPermissions } from '@/lib/auth';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { AuthUser } from '@/types/auth';

export function canManagePersonaApproval(user: AuthUser | null): user is AuthUser {
  return !!user && user.permissions.includes(PERSONA_APPROVAL_MANAGE)
    && user.dataScopes[PERSONA_APPROVAL_MANAGE] === 'all';
}

/** 页面和审批 HTTP API 只接受现有博客登录会话，不能用 LTK 代替人工提交。 */
type ApprovalSession = { status: 200; user: AuthUser } | { status: 401 | 403; message: string };

export async function getPersonaApprovalSession(): Promise<ApprovalSession> {
  return checkPersonaApprovalSession((await cookies()).get(TOKEN_KEY)?.value);
}

export async function checkPersonaApprovalSession(token: string | undefined): Promise<ApprovalSession> {
  const user = token && /^[A-F0-9]{32}$/i.test(token) ? await validateTokenWithPermissions(token) : null;
  if (!user) return { status: 401, message: '请先登录博客' };
  if (!canManagePersonaApproval(user)) return { status: 403, message: '未获数字人审批权限' };
  return { status: 200, user };
}

export function hasPersonaApprovalLtk(headers: Headers) {
  return headers.get('authorization')?.startsWith('Bearer LTK_') === true;
}

export function personaApprovalLoginPath(batch?: string | null) {
  const destination = '/c/persona-approvals' + (typeof batch === 'string' ? '?batch=' + encodeURIComponent(batch) : '');
  return '/login?redirect=' + encodeURIComponent(destination);
}
