import { randomUUID } from 'node:crypto';
import type { Prisma } from '@/generated/prisma-client/client';
import { getPrisma } from '@/lib/prisma';
import type { EmbedAction } from './post-impact';
import { LEASE_MS, MAX_ATTEMPTS, LostIndexLease, runWithIndexLease } from './index-lease';

type Action = EmbedAction | 'delete';

/** 同一事务内先锁文章再改任务，所有写入使用相同的加锁顺序。 */
export async function lockPost(tx: Prisma.TransactionClient, id: number) {
  await tx.$queryRaw`SELECT id FROM tb_post WHERE id = ${id} FOR UPDATE`;
}

export async function recordIndexJob(tx: Prisma.TransactionClient, postId: number, action: Action) {
  await tx.tbPost.update({ where: { id: postId }, data: { rag_status: 'pending', rag_error: null } });
  const data = { action, state: 'pending', available_at: new Date(), attempts: 0, lease: null };
  await tx.tbPostIndexJob.upsert({
    where: { post_id: postId }, create: { post_id: postId, ...data }, update: data,
  });
}

export async function dueIndexJobs(limit = 100) {
  const db = await getPrisma();
  return db.tbPostIndexJob.findMany({
    where: { state: { in: ['pending', 'processing'] }, available_at: { lte: new Date() } },
    orderBy: [{ available_at: 'asc' }, { post_id: 'asc' }], take: limit, select: { post_id: true },
  });
}

async function claim(postId: number) {
  const db = await getPrisma();
  return db.$transaction(async tx => {
    await lockPost(tx, postId);
    const lease = randomUUID();
    const claimed = await tx.tbPostIndexJob.updateMany({
      where: { post_id: postId, state: { in: ['pending', 'processing'] }, available_at: { lte: new Date() } },
      data: { lease, state: 'processing', attempts: { increment: 1 }, available_at: new Date(Date.now() + LEASE_MS) },
    });
    if (!claimed.count) return null;
    const job = await tx.tbPostIndexJob.findUniqueOrThrow({ where: { post_id: postId } });
    const post = await tx.tbPost.update({
      where: { id: postId }, data: { rag_status: 'processing', rag_error: null },
      select: { title: true, content: true, hide: true, is_delete: true },
    });
    return { post, job, lease };
  });
}

type Claim = NonNullable<Awaited<ReturnType<typeof claim>>>;
export type IndexWriter = {
  stage: (work: Claim, signal?: AbortSignal) => Promise<number>;
  discard: (id: number, generation: string | null) => Promise<unknown>;
};

async function renewLease({ job, lease }: Claim) {
  const db = await getPrisma();
  const now = new Date();
  const renewed = await db.tbPostIndexJob.updateMany({
    where: { post_id: job.post_id, lease, state: 'processing', available_at: { gt: now } },
    data: { available_at: new Date(now.getTime() + LEASE_MS) },
  });
  return renewed.count === 1;
}

async function finish({ job, lease }: Claim, failure?: { message: string }) {
  const db = await getPrisma();
  const retry = !!failure && job.attempts < MAX_ATTEMPTS;
  const state = failure ? (retry ? 'pending' : 'failed') : 'completed';
  return db.$transaction(async tx => {
    await lockPost(tx, job.post_id);
    const result = await tx.tbPostIndexJob.updateMany({
      where: {
        post_id: job.post_id, lease, state: 'processing',
        ...(!failure ? { available_at: { gt: new Date() } } : {}),
      },
      data: {
        state, lease: null, available_at: new Date(Date.now() + (retry ? 5000 * job.attempts : 0)),
        ...(!failure ? { active_generation: lease } : {}),
      },
    });
    if (!result.count) return false;
    await tx.tbPost.update({
      where: { id: job.post_id },
      data: { rag_status: state, rag_error: failure?.message ?? null, ...(!failure ? { rag_updated_at: new Date() } : {}) },
    });
    return true;
  });
}

/** 只有仍持有本次租约的消费者能切换可见代次。提交响应丢失时禁止猜测并删除新数据。 */
export async function processIndexJob(postId: number, writer: IndexWriter) {
  const work = await claim(postId);
  if (!work) return null;
  const clean = (generation: string | null) => writer.discard(postId, generation)
    .catch(() => console.warn('向量代次清理失败，需核查', postId, generation));
  let count: number;
  try {
    // 崩溃或租约被抢占时没有失败回调，仍要限制同一意图的实际执行总次数。
    if (work.job.attempts > MAX_ATTEMPTS) throw new Error('文章索引任务超过最大执行次数');
    count = work.post.is_delete || !work.post.content.trim() ? 0
      : await runWithIndexLease(() => renewLease(work), signal => writer.stage(work, signal));
  } catch (error) {
    await finish(work, { message: (error instanceof Error ? error.message : '向量写入失败').slice(0, 500) });
    await clean(work.lease);
    if (error instanceof LostIndexLease) return null;
    throw error;
  }
  const published = await finish(work);
  await clean(published ? work.job.active_generation : work.lease);
  return published ? count : null;
}
