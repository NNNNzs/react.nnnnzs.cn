import { createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { TOKEN_KEY, validateTokenWithPermissions } from '@/lib/auth';
import type { AuthUser } from '@/types/auth';
import { USER_MANAGE } from '@/constants/permissions';

export function isPersonaApprovalAdmin(user: AuthUser | null, configuredId: string | undefined) {
  return !!user && !!configuredId && /^[1-9]\d{0,14}$/.test(configuredId)
    && user.id === Number(configuredId) && user.roles.includes('admin')
    && user.permissions.includes(USER_MANAGE) && user.dataScopes[USER_MANAGE] === 'all';
}

/** Approval is deliberately cookie-only; a general OAuth/MCP token is not an admin session. */
export async function getPersonaApprovalAdmin(): Promise<AuthUser | null> {
  const owner = process.env.PERSONA_APPROVAL_ADMIN_USER_ID;
  if (!owner || !/^[1-9]\d{0,14}$/.test(owner)) return null;
  const token = (await cookies()).get(TOKEN_KEY)?.value;
  if (!token || !/^[A-F0-9]{32}$/i.test(token)) return null;
  const user = await validateTokenWithPermissions(token);
  return isPersonaApprovalAdmin(user, owner) ? user : null;
}

export function authenticatePersonaHermes(header: string | null, configured: string | undefined): boolean {
  if (!configured || !/^[A-Za-z0-9_-]{43,160}$/.test(configured)) return false;
  const presented = /^Bearer ([A-Za-z0-9_-]{43,160})$/i.exec(header ?? '')?.[1];
  if (!presented) return false;
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(digest(configured), digest(presented));
}

/** This endpoint is machine-to-machine, not a browser MCP client. */
export function permitApprovalOriginForMcp(request: Request) {
  return !request.headers.has('origin') && !request.headers.has('sec-fetch-site');
}
