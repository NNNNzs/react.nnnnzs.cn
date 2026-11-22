import { createHash } from 'node:crypto';
import type { SerializedPost } from '@/dto/post.dto';

// 计数器不参与版本校验，避免正常浏览或点赞使待执行的刷新任务过期。
export function getPostCacheVersion(post: SerializedPost): string {
  return createHash('sha256').update(JSON.stringify([
    post.id, post.path, post.title, post.date, post.updated, post.category,
    post.tags, post.cover, post.layout, post.content, post.description,
    post.seo_indexable, post.hide, post.is_delete,
  ])).digest('hex');
}
