/**
 * 文章相关 DTO
 * 参考 api.nnnnzs.cn/src/post/dto
 */

import { TbPost } from '@/generated/prisma-client/client';

/**
 * 序列化后的文章类型（用于 API 响应）
 * - date 和 updated 字段转换为 ISO 字符串
 * - tags 字段从数据库的字符串格式转换为数组格式
 */
export type SerializedPost = Omit<TbPost, 'date' | 'updated' | 'tags' | 'rss_guid' | 'legacy_paths' | 'slug' | 'slug_pending'> & {
  date: string | null;
  updated: string | null;
  tags: string[];
};

/**
 * 创建文章 DTO
 */
export type CreatePostDto = Omit<TbPost, 'id' | 'likes' | 'visitors' | 'is_delete' | 'rss_guid' | 'legacy_paths' | 'slug'>;

/**
 * 更新文章 DTO
 */
export type UpdatePostDto = Partial<Omit<TbPost, 'rss_guid' | 'legacy_paths' | 'slug'>>;

/**
 * 列表查询 DTO
 */
export type ListPostDto = Omit<TbPost, 'content' | 'rss_guid' | 'legacy_paths' | 'slug'>;

/**
 * 查询条件
 */
export interface QueryCondition {
  pageSize: number;
  pageNum: number;
  hide?: string;
  query?: string;
  created_by?: number; // 按创建者过滤
  is_delete?: number; // 是否包含已删除文章（0=未删除，1=已删除）
  seo_indexable?: boolean; // SEO 收录状态
}

export interface BatchPostSeoIndexingResult {
  updatedCount: number;
  seoIndexable: boolean;
}

/**
 * 分页响应
 */
export interface PageQueryRes<T> {
  record: T[];
  total: number;
  pageNum: number;
  pageSize: number;
}

/**
 * 归档数据
 */
export interface Archive {
  year: string;
  posts: SerializedPost[];
}
