import { createHash } from 'node:crypto';
import { z } from 'zod';

export class ApprovalError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}
export function conflict(message = '批次已变化，请刷新后核对'): never {
  throw new ApprovalError(409, 'approval_conflict', message);
}
export function invalid(): never {
  throw new ApprovalError(400, 'invalid_approval', '请检查审批参数和脱敏内容');
}
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) invalid();
  return result.data;
}

// 只接收 Hermes 已脱敏的结构化候选。以下是第二道明显敏感模式拦截，不能代替私有侧复核。
// 严禁记录原始请求或 Zod 错误：错误上下文也可能带用户输入。
const unsafe = /https?:|:\/\/|www\.|(?:^|[^\d])(?:\d{1,3}\.){3}\d{1,3}|(?:[a-f\d]{0,4}:){2,}|(?:[a-z\d-]+\.)+(?:com|org|net|cn|io|local|lan|internal|dev|test)\b|localhost|@|[\\/<>{}]|\d{11,}|(?:user|assistant|system|用户|助手|系统)\s*[:：]|(?:password|passwd|secret|token|authorization|bearer|api[\s_-]?key|密钥|密码|凭据|私钥|口令|验证码|原始对话|原文[:：])|(?:sk-|ghp_|github_pat_|AKIA)[\w-]{6,}|[a-z\d_-]{36,}/i;
function safeText(max: number) {
  return z.string().trim().min(1).max(max).refine(value =>
    !/[\p{Cc}\p{Cf}]/u.test(value) && !unsafe.test(value.normalize('NFKC')));
}
const opaque = (min: number, max: number) => z.string().min(min).max(max)
  .regex(/^[a-zA-Z0-9_-]+$/)
  .refine(value => !/(?:^|[-_])(?:sk-|ghp_|github_pat_|AKIA|bearer|api[_-]?key|secret|password|token[-_])/i.test(value));
export const idSchema = opaque(1, 80);
const level = z.enum(['none', 'generalized', 'summary']);
const decision = z.enum(['approve', 'reject', 'defer', 'edit_approve']);
const outcome = z.enum(['published', 'skipped', 'failed']);
const failure = z.enum(['review_failed', 'publish_failed', 'expired', 'withdrawn', 'other']);
const status = z.enum(['draft', 'ready', 'submitted', 'processing', 'completed', 'failed', 'withdrawn']);
const revision = z.number().int().positive().max(2147483647);
const candidate = z.strictObject({
  id: idSchema, version: revision, summary: safeText(360), score: z.number().min(0).max(100),
  risk: safeText(180), suggestedLevel: level, sourceRef: opaque(8, 128),
  sourceType: opaque(1, 32), sourceDate: z.iso.date(), generatedBy: opaque(1, 64),
});
const upsert = z.strictObject({
  id: idSchema, title: safeText(96), ready: z.boolean(),
  candidates: z.array(candidate).min(1).max(100),
});
const op = z.strictObject({
  id: idSchema, action: z.enum(['claim', 'result', 'finish', 'fail']), operationId: z.uuid(),
  candidateId: idSchema.optional(), result: outcome.optional(),
  publicVersion: opaque(1, 96).optional(), failureCode: failure.optional(),
});
const byId = z.strictObject({ id: idSchema });
export const approvalToolSchemas = {
  persona_batch_upsert: upsert,
  persona_batch_list: z.strictObject({
    status: z.enum(['submitted', 'processing', 'failed']).optional(), after: idSchema.optional(), limit: z.number().int().min(1).max(100).optional(),
  }),
  persona_batch_status: byId,
  persona_batch_decisions: byId,
  persona_batch_result: op,
};
export const patchSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('decide'), candidateId: idSchema, decision, level,
    publicSummary: safeText(360).optional(), revision,
  }),
  z.strictObject({ action: z.literal('submit'), revision }),
  z.strictObject({ action: z.literal('withdraw'), revision }),
]);
const storedCandidate = candidate.extend({
  decision: decision.nullable(), level: level.nullable(), publicSummary: safeText(360).nullable(),
  decidedAt: z.iso.datetime().nullable(), result: outcome.nullable(),
  publicVersion: opaque(1, 96).nullable(), failureCode: failure.nullable(),
  receivedAt: z.iso.datetime(), resultAt: z.iso.datetime().nullable(),
});
export const snapshotSchema = z.array(storedCandidate).min(1).max(100);
type Item = z.infer<typeof storedCandidate>;
type Candidate = z.infer<typeof candidate>;
type Patch = z.infer<typeof patchSchema>;
type Report = z.infer<typeof op>;
export type Batch = {
  id: string;
  title: string;
  revision: number;
  status: z.infer<typeof status>;
  items: Item[];
  claimHash: string | null;
  failureCode: z.infer<typeof failure> | null;
  submittedBy: number | null;
  submittedAt: string | null;
};
export const batchStatus = status;
export const failureCode = failure;
function fresh(item: Candidate, time: string): Item {
  return { ...item, receivedAt: time, decision: null, level: null, publicSummary: null,
    decidedAt: null, result: null, publicVersion: null, failureCode: null, resultAt: null };
}

// 同一版本不可变；只允许收集中追加或升级。ready 之后的重放只能是已有内容。
export function ingest(existing: Batch | null, input: z.infer<typeof upsert>, time: string): Batch {
  const current: Batch = existing ?? {
    id: input.id, title: input.title, revision: 0, status: 'draft', items: [],
    submittedBy: null, submittedAt: null, claimHash: null, failureCode: null,
  };
  if (input.title !== current.title) conflict('批次名称与原批次不一致');
  const items = new Map(current.items.map(item => [item.id, item]));
  const ids = new Set<string>();
  let changed = false;
  for (const incoming of input.candidates) {
    const key = incoming.id.toLowerCase();
    if (ids.has(key)) invalid();
    ids.add(key);
    const previous = items.get(incoming.id);
    if (previous && previous.version === incoming.version) {
      if (Object.entries(incoming).some(([key, value]) => previous[key as keyof Item] !== value)) {
        conflict('同一候选版本不可改写');
      }
      continue;
    }
    if (current.status !== 'draft' || (previous && previous.version > incoming.version)) {
      conflict('只允许更新收集中的批次，纠错请另建新版本');
    }
    changed = true;
    items.set(incoming.id, fresh(incoming, time));
  }
  if (items.size > 100 || new Set([...items.keys()].map(id => id.toLowerCase())).size !== items.size) invalid();
  if (!changed && (current.status !== 'draft' || !input.ready)) return current;
  // ready 必须显式列出全批，避免旧请求意外封存其他候选。
  if (input.ready && input.candidates.length !== items.size) conflict('请核对批次候选数量');
  return { ...current, items: [...items.values()], revision: current.revision + 1, status: input.ready ? 'ready' : 'draft' };
}

export function decide(current: Batch, patch: Patch, actorId: number, time: string): Batch {
  if (patch.revision !== current.revision) conflict();
  const next = { ...current, revision: current.revision + 1 };
  if (patch.action === 'withdraw') {
    if (!['ready', 'submitted'].includes(current.status)) conflict('该批次不可撤回');
    return { ...next, status: 'withdrawn' };
  }
  if (current.status !== 'ready') conflict('只能修改待审批次');
  if (patch.action === 'submit') {
    if (current.items.some(item => !item.decision)) conflict('还有候选未作决定');
    const items = current.items.map((item): Item => item.level === 'none'
      ? { ...item, result: 'skipped', resultAt: time } : item);
    return { ...next, items, status: 'submitted', submittedBy: actorId, submittedAt: time };
  }
  const { candidateId, decision, level, publicSummary } = patch;
  const item = current.items.find(entry => entry.id === candidateId);
  if (!item) invalid();
  const skip = decision === 'reject' || decision === 'defer';
  if (skip ? level !== 'none' || publicSummary : level === 'none') invalid();
  if (decision === 'edit_approve' && !publicSummary) invalid();
  if (decision === 'approve' && publicSummary && publicSummary !== item.summary) invalid();
  const updated = { ...item, level, decision, decidedAt: time,
    publicSummary: skip ? null : publicSummary ?? item.summary };
  return { ...next, items: current.items.map(entry => entry === item ? updated : entry) };
}

export function report(current: Batch, call: Report, time: string): Batch {
  const claimHash = createHash('sha256').update(call.operationId).digest('hex');
  if (current.claimHash && current.claimHash !== claimHash) conflict('批次已由其他操作认领');
  const next = { ...current, revision: current.revision + 1 };
  const { action, candidateId, result, publicVersion, failureCode } = call;
  if (action !== 'result' && (candidateId || result || publicVersion || (action !== 'fail' && failureCode))) invalid();
  if (action === 'claim') {
    if (current.claimHash && ['processing', 'completed'].includes(current.status)) return current;
    if (!['submitted', 'failed'].includes(current.status)) conflict('只可处理已提交的有效批次');
    return { ...next, claimHash, status: 'processing', failureCode: null };
  }
  if (!current.claimHash) conflict('请先认领批次');
  if (action === 'result') {
    if (!candidateId || !result) invalid();
    const item = current.items.find(entry => entry.id === candidateId);
    if (!item) invalid();
    if (item.result === result && item.publicVersion === (publicVersion ?? null)
      && item.failureCode === (failureCode ?? null)) return current;
    if (current.status !== 'processing' || item.result === 'published' || item.result === 'skipped'
      || !item.publicSummary || item.level === 'none' || !['approve', 'edit_approve'].includes(item.decision ?? '')) {
      conflict('此候选不能变更发布结果');
    }
    if (result === 'published' ? !publicVersion || failureCode : publicVersion || !failureCode) invalid();
    if (result === 'skipped' && !['expired', 'withdrawn'].includes(failureCode ?? '')) invalid();
    const updated = { ...item, result, publicVersion: publicVersion ?? null, failureCode: failureCode ?? null, resultAt: time };
    return { ...next, items: current.items.map(entry => entry === item ? updated : entry) };
  }
  if (action === 'fail') {
    if (!failureCode) invalid();
    if (current.status === 'failed' && current.failureCode === failureCode) return current;
    if (current.status !== 'processing') conflict();
    return { ...next, status: 'failed', failureCode };
  }
  if (['completed', 'failed'].includes(current.status)) return current;
  if (current.status !== 'processing' || current.items.some(item => !item.result)) conflict('还有未处理的候选');
  const failed = current.items.find(item => item.result === 'failed');
  return { ...next, status: failed ? 'failed' : 'completed', failureCode: failed?.failureCode ?? null };
}
