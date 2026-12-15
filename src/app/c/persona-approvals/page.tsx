import { notFound } from 'next/navigation';
import { getPersonaApprovalAdmin } from '@/lib/persona-approval-auth';
import ApprovalDesk from './ApprovalDesk';

export const dynamic = 'force-dynamic';

export default async function PersonaApprovalPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string | string[] }>;
}) {
  if (!await getPersonaApprovalAdmin()) notFound();
  const { batch } = await searchParams;
  return <ApprovalDesk initialBatch={typeof batch === 'string' ? batch : undefined} />;
}
