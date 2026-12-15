import { getPersonaApprovalAdmin } from '@/lib/persona-approval-auth';
import { approvalFailure, approvalOk } from '@/lib/persona-approval-http';

export const dynamic = 'force-dynamic';
export async function GET() {
  try { return approvalOk({ allowed: !!await getPersonaApprovalAdmin() }); }
  catch (error) { return approvalFailure(error); }
}
