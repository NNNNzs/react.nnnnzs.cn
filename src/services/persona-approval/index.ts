import { canManagePersonaApproval } from '@/lib/persona-approval-auth';
import type { AuthUser } from '@/types/auth';
import type { Prisma, TbPersonaApprovalBatch } from '@/generated/prisma-client/client';
import {
  ApprovalError, approvalToolSchemas, batchStatus, conflict, decide,
  failureCode, idSchema, ingest, invalid, parse, patchSchema, report, snapshotSchema,
  type Batch,
} from './domain';

export { ApprovalError, approvalToolSchemas } from './domain';
type Tx = Prisma.TransactionClient;
type Row = TbPersonaApprovalBatch;

// 人工动作使用服务端会话账号；MCP 动作使用经过授权的 LTK 对应账号。
function owner(actorId: number) {
  if (!Number.isSafeInteger(actorId) || actorId <= 0) throw new ApprovalError(403, 'forbidden', '无权操作');
  return 'admin:' + actorId;
}

function summary(row: Omit<Row, 'items' | 'claim_hash' | 'submitted_by'>) {
  return {
    id: row.id, title: row.title, revision: row.revision, status: row.status,
    createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
    candidateCount: row.candidate_count, decidedCount: row.decided_count,
    pendingCount: row.candidate_count - row.decided_count,
    submittedAt: row.submitted_at?.toISOString() ?? null, failureCode: row.failure_code,
  };
}
const summaryFields = {
  id: true, title: true, revision: true, status: true, created_at: true, updated_at: true,
  candidate_count: true, decided_count: true, submitted_at: true, failure_code: true,
} as const;
function readSnapshot(row: Row): Batch {
  return {
    id: row.id, title: row.title, revision: row.revision,
    status: parse(batchStatus, row.status), claimHash: row.claim_hash,
    failureCode: parse(failureCode.nullable(), row.failure_code),
    items: parse(snapshotSchema, row.items), submittedBy: row.submitted_by,
    submittedAt: row.submitted_at?.toISOString() ?? null,
  };
}
function detail(row: Row) {
  return { ...summary(row), items: readSnapshot(row).items };
}
function audit(tx: Tx, actor: string, action: string, row?: Row, detail: Prisma.InputJsonValue = {}) {
  return tx.tbPersonaApprovalAudit.create({
    data: { actor, action, batch_id: row?.id, revision: row?.revision, detail },
  });
}

// 所有状态写入都按 revision 比较更新；身份占位、审批状态和审计在同一事务中生效。
// 并发创建冲突、死锁或其他请求先完成时，重新读取并重新验证，绝不直接覆盖新状态。
async function transact<T>(run: (tx: Tx) => Promise<T>) {
  const { getPrisma } = await import('@/lib/prisma');
  const db = await getPrisma();
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(run, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (error instanceof ApprovalError) throw error;
      const code = error instanceof Error && 'code' in error ? error.code : null;
      if (!(error instanceof Retry) && code !== 'P2034' && code !== 'P2002') throw error;
      if (attempt >= 2) conflict('批次已变更或候选版本重复，请核对后重试');
    }
  }
}
class Retry extends Error {}

async function find(tx: Tx, id: string) {
  const row = await tx.tbPersonaApprovalBatch.findUnique({ where: { id } });
  if (row && row.id !== id) conflict('批次编号大小写不一致');
  return row;
}
async function required(tx: Tx, id: string) {
  const row = await find(tx, id);
  if (!row) throw new ApprovalError(404, 'approval_not_found', '未找到该批次');
  return row;
}

async function persist(tx: Tx, actor: string, action: string, old: Row | null, next: Batch) {
  if (old && old.revision === next.revision) {
    await audit(tx, actor, action, old, { replay: true });
    return old;
  }
  const previous = new Map(old ? readSnapshot(old).items.map(item => [item.id, item]) : []);
  const changed = next.items.filter(item => {
    const before = previous.get(item.id);
    return !before || before.version !== item.version || before.decision !== item.decision
      || before.level !== item.level || before.publicSummary !== item.publicSummary
      || before.result !== item.result || before.failureCode !== item.failureCode
      || before.publicVersion !== item.publicVersion;
  });
  const data = {
    title: next.title, status: next.status, revision: next.revision,
    items: next.items, candidate_count: next.items.length,
    decided_count: next.items.filter(item => item.decision !== null).length,
    submitted_by: next.submittedBy,
    submitted_at: next.submittedAt ? new Date(next.submittedAt) : null,
    claim_hash: next.claimHash, failure_code: next.failureCode,
  };
  let row: Row;
  if (!old) {
    row = await tx.tbPersonaApprovalBatch.create({ data: { ...data, id: next.id } });
  } else {
    const { count } = await tx.tbPersonaApprovalBatch.updateMany({
      where: { id: next.id, revision: old.revision }, data,
    });
    if (!count) throw new Retry();
    row = await required(tx, next.id);
  }
  const identities = changed.filter(item => previous.get(item.id)?.version !== item.version);
  if (identities.length) {
    await tx.tbPersonaApprovalIdentity.createMany({
      data: identities.map(item => ({ candidate_id: item.id, version: item.version, batch_id: next.id })),
    });
  }
  await audit(tx, actor, action, row, {
    before: old?.status ?? null, after: next.status, failureCode: next.failureCode,
    changes: changed.map(item => ({ before: previous.get(item.id) ?? null, after: item })),
  });
  return row;
}

export async function listApprovalBatches(actorId: number, after?: string) {
  const cursor = after === undefined ? undefined : { id: parse(idSchema, after) };
  const actor = owner(actorId);
  return transact(async tx => {
    const rows = await tx.tbPersonaApprovalBatch.findMany({
      select: summaryFields, orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 100, cursor, skip: cursor ? 1 : 0,
    });
    await audit(tx, actor, 'list', undefined, { count: rows.length });
    return rows.map(summary);
  });
}

export async function getApprovalBatch(actorId: number, id: string) {
  const actor = owner(actorId);
  const batchId = parse(idSchema, id);
  return transact(async tx => {
    const row = await required(tx, batchId);
    await audit(tx, actor, 'read', row);
    return detail(row);
  });
}

export async function updateApprovalBatch(actorId: number, id: string, input: unknown) {
  const actor = owner(actorId);
  const batchId = parse(idSchema, id);
  const patch = parse(patchSchema, input);
  return transact(async tx => {
    const row = await required(tx, batchId);
    const next = decide(readSnapshot(row), patch, actorId, new Date().toISOString());
    return detail(await persist(tx, actor, patch.action, row, next));
  });
}

export async function executeApprovalTool(tool: string, input: unknown, user: AuthUser | null) {
  if (!canManagePersonaApproval(user)) throw new ApprovalError(403, 'forbidden', '未获数字人审批权限');
  const actor = 'mcp:' + user.id;
  switch (tool) {
    case 'persona_batch_upsert': {
      const request = parse(approvalToolSchemas[tool], input);
      return transact(async tx => {
        const row = await find(tx, request.id);
        const next = ingest(row && readSnapshot(row), request, new Date().toISOString());
        return summary(await persist(tx, actor, tool, row, next));
      });
    }
    case 'persona_batch_list': {
      const { status, after, limit = 25 } = parse(approvalToolSchemas[tool], input);
      return transact(async tx => {
        const rows = await tx.tbPersonaApprovalBatch.findMany({
          where: { submitted_at: { not: null }, status: status ?? { in: ['submitted', 'processing', 'failed'] }, id: after && { gt: after } }, orderBy: { id: 'asc' },
          select: summaryFields, take: limit + 1,
        });
        const items = rows.slice(0, limit).map(summary);
        await audit(tx, actor, tool, undefined, { count: items.length });
        return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null };
      });
    }
    case 'persona_batch_status':
    case 'persona_batch_decisions': {
      const { id } = parse(approvalToolSchemas[tool], input);
      return transact(async tx => {
        const row = await required(tx, id);
        if (tool === 'persona_batch_decisions'
          && (!row.submitted_at || !['submitted', 'processing', 'completed', 'failed'].includes(row.status))) {
          conflict('只可读取已提交且未撤回的批次');
        }
        await audit(tx, actor, tool, row);
        if (tool === 'persona_batch_status') return summary(row);
        return {
          ...summary(row),
          items: readSnapshot(row).items.map(({ id, version, sourceRef, decision, level, publicSummary, result, publicVersion, failureCode }) => ({
            id, version, sourceRef, decision, level, publicSummary, result, publicVersion, failureCode,
          })),
        };
      });
    }
    case 'persona_batch_result': {
      const request = parse(approvalToolSchemas[tool], input);
      return transact(async tx => {
        const row = await required(tx, request.id);
        const next = report(readSnapshot(row), request, new Date().toISOString());
        return summary(await persist(tx, actor, tool + ':' + request.action, row, next));
      });
    }
    default: invalid();
  }
}
