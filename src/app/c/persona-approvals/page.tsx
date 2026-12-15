import { forbidden, redirect } from 'next/navigation';
import { getPersonaApprovalSession, personaApprovalLoginPath } from '@/lib/persona-approval-auth';
import ApprovalDesk from './ApprovalDesk';

export const dynamic = 'force-dynamic';

export default async function PersonaApprovalPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string | string[] }>;
}) {
  const { batch } = await searchParams;
  const session = await getPersonaApprovalSession();
  if (session.status === 401) redirect(personaApprovalLoginPath(typeof batch === 'string' ? batch : undefined));
  if (session.status === 403) forbidden();
  return <ApprovalDesk initialBatch={typeof batch === 'string' ? batch : undefined} />;
}
