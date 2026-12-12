/**
 * 向量化服务统一导出
 * 提供文章向量化的完整流程
 */

import { getPrisma } from '@/lib/prisma';
import { indexWriter } from './embedding-queue';
import { lockPost, processIndexJob, recordIndexJob } from './index-outbox';
export { embedTexts, embedText } from './embedding';

/**
 * 文章向量化参数
 */
export interface EmbedPostParams {
  /** 文章ID */
  postId: number;
  /** 文章标题 */
  title: string;
  /** 文章内容（Markdown 格式） */
  content: string;
  /** 是否强制更新（默认 false，如果已存在向量则跳过） */
  force?: boolean;
  /** 是否隐藏（'0' 表示不隐藏，'1' 表示隐藏，默认为 '0'） */
  hide?: string;
}

/**
 * 文章向量化结果
 */
export interface EmbedPostResult {
  /** 成功插入的向量数量 */
  insertedCount: number;
  /** 生成的文本片段数量 */
  chunkCount: number;
  /** 是否因为已存在向量而跳过 */
  skipped?: boolean;
}

/** 兼容同步接口。正文和可见性只取数据库中的已提交版本。 */
export async function embedPost({ postId, force }: EmbedPostParams): Promise<EmbedPostResult> {
  const db = await getPrisma();
  const requested = await db.$transaction(async tx => {
    await lockPost(tx, postId);
    const post = await tx.tbPost.findUniqueOrThrow({ where: { id: postId, is_delete: 0 } });
    if (!force && post.rag_status === 'completed') return false;
    await recordIndexJob(tx, postId, 'rebuild');
    return true;
  });
  const count = requested ? await processIndexJob(postId, indexWriter) : null;
  return count === null ? { insertedCount: 0, chunkCount: 0, skipped: true } : { insertedCount: count, chunkCount: count };
}

// 导出类型
export type { TextChunk } from './text-splitter';
export type { VectorDataItem } from './vector-store';

// 导出向量删除函数
export { deleteVectorsByChunkIds } from './vector-store';

// 导出简化的向量化服务
export { simpleEmbedPost } from './simple-embedder';
export type { SimpleEmbedParams, SimpleEmbedResult } from './simple-embedder';

// 导出异步队列系统
export {
  embeddingQueue,
  wakeIndexJob,
  queueEmbedPost,
  queueEmbedPosts,
  getQueueStatus,
  EmbedStatus,
} from './embedding-queue';
export type { EmbedTask } from './embedding-queue';
