import { getPrisma } from '@/lib/prisma';
import { TaskQueue, type QueueTask } from '@/services/queue/task-queue';
import { simpleEmbedPost, type SimpleEmbedParams } from './simple-embedder';
import { dueIndexJobs, lockPost, processIndexJob, recordIndexJob, type IndexWriter } from './index-outbox';
import { stageMetadata, discardGeneration } from './vector-store';
import { syncEmbedding } from './post-impact';

export enum EmbedStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export const indexWriter: IndexWriter = {
  discard: discardGeneration,
  async stage({ job, lease, post }, signal) {
    const postId = job.post_id;
    const title = post.title ?? '';
    const hide = post.hide ?? '0';
    let count = 0;
    await syncEmbedding(job.action === 'metadata' ? 'metadata' : 'rebuild', async () => {
      count = await stageMetadata(postId, job.active_generation, lease, title, hide, post.content, signal);
      return count > 0;
    }, async () => {
      count = (await simpleEmbedPost({ postId, title, content: post.content, hide }, lease, signal)).insertedCount;
    });
    return count;
  },
};

export type EmbedTask = { postId: number; title: string; priority: number };

class EmbeddingQueue {
  private timer?: ReturnType<typeof setInterval>;
  private scanning = false;
  private queue = new TaskQueue<QueueTask<'embedding', number>>(
    { name: 'embedding', concurrency: 2, maxRetries: 0 },
    { process: async task => { await processIndexJob(task.payload, indexWriter); } },
  );

  start() {
    if (this.timer) return;
    const scan = async () => {
      if (this.scanning) return;
      this.scanning = true;
      try {
        for (const job of await dueIndexJobs()) {
          if (!this.queue.has(String(job.post_id))) this.add({ postId: job.post_id, title: '', priority: 10 });
        }
      } catch (error) {
        console.error('读取待处理文章索引失败', error);
      } finally {
        this.scanning = false;
      }
    };
    this.queue.start();
    this.timer = setInterval(scan, 15_000);
    this.timer.unref();
    void scan();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.queue.stop();
  }

  add(task: EmbedTask) {
    this.queue.addLatest({
      id: String(task.postId), type: 'embedding', payload: task.postId, title: task.title,
      priority: task.priority, addTime: Date.now(),
    }, (prev, next) => ({ ...next, priority: Math.min(prev.priority, next.priority) }));
  }

  getStatus() {
    const status = this.queue.getStatus();
    return {
      ...status,
      queueTasks: status.queueTasks.map(t => ({ postId: Number(t.id), title: t.title || '', priority: t.priority })),
      processingTasks: status.processingTasks.map(Number),
    };
  }
}

// Next.js 的路由与 instrumentation 可能持有不同的模块缓存。
const runtime = globalThis as typeof globalThis & { blogIndexQueue?: EmbeddingQueue };
export const embeddingQueue = runtime.blogIndexQueue ??= new EmbeddingQueue();

export function wakeIndexJob(postId: number, title: string | null, priority = 5) {
  embeddingQueue.add({ postId, title: title ?? '', priority });
}

export async function queueEmbedPost(params: SimpleEmbedParams & { priority?: number }) {
  const db = await getPrisma();
  await db.$transaction(async tx => {
    await lockPost(tx, params.postId);
    await tx.tbPost.findUniqueOrThrow({ where: { id: params.postId, is_delete: 0 }, select: { id: true } });
    await recordIndexJob(tx, params.postId, 'rebuild');
  });
  wakeIndexJob(params.postId, params.title, params.priority ?? 10);
}

export async function queueEmbedPosts(postIds: number[]) {
  const db = await getPrisma();
  const posts = await db.tbPost.findMany({
    where: { id: { in: postIds }, is_delete: 0 }, select: { id: true, title: true },
  });
  for (const post of posts) {
    await queueEmbedPost({ postId: post.id, title: post.title ?? '', content: '' });
  }
}

export function getQueueStatus() {
  return embeddingQueue.getStatus();
}
