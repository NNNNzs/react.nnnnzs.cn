/**
 * 合集相关 DTO
 * 参考 docs/blog-collection-design.md
 */

import { TbCollection } from '@/generated/prisma-client/client';
import { SerializedPost } from './post.dto';
import type { CollectionVisualConfig } from '@/lib/collection-visual';

/**
 * 序列化后的合集类型（用于 API 响应）
 * - created_at 和 updated_at 字段转换为 ISO 字符串
 */
export type SerializedCollection = Omit<TbCollection, 'created_at' | 'updated_at' | 'extends_json'> & {
  created_at: string;
  updated_at: string;
  extends_json: CollectionVisualConfig | null;
};

/**
 * 合集中的文章信息（包含排序序号）
 */
export type ArticleInCollection = SerializedPost & {
  sort_order: number;
};

/**
 * 合集详情（包含文章列表）
 */
export type CollectionDetail = SerializedCollection & {
  articles: ArticleInCollection[];
};

/** 合集首页展开面板使用的轻量文章信息。 */
export type CollectionShowcaseArticle = {
  id: number;
  title: string | null;
  path: string;
  date: string | null;
  updated: string | null;
  sort_order: number;
};

/** 合集首页展示数据，避免客户端切换合集时再次请求。 */
export type CollectionShowcaseItem = SerializedCollection & {
  articles: CollectionShowcaseArticle[];
};

/**
 * 文章所属的合集信息
 */
export type PostCollectionInfo = {
  id: number;
  title: string;
  slug: string;
  cover?: string | null;
  color?: string | null;
  sort_order: number;
};

/**
 * 创建合集 DTO
 */
export type CreateCollectionDto = {
  title: string;
  slug: string;
  description?: string | null;
  cover?: string | null;
  background?: string | null;
  color?: string | null;
  extends_json?: CollectionVisualConfig | null;
  sort_order?: number;
  created_by?: number;
};

/**
 * 更新合集 DTO
 */
export type UpdateCollectionDto = Partial<CreateCollectionDto> & {
  status?: number;
  updated_by?: number; // 更新人ID
};

/**
 * 合集查询条件
 */
export interface CollectionQueryCondition {
  pageSize: number;
  pageNum: number;
  status?: number;
  query?: string;
  /** 公开内容列表是否只统计允许搜索引擎发现的文章。 */
  indexableOnly?: boolean;
}

/**
 * 合集分页响应
 */
export type CollectionPageQueryRes = {
  record: SerializedCollection[];
  total: number;
  pageNum: number;
  pageSize: number;
};

/**
 * 文章关联到合集 DTO
 */
export type AddPostsToCollectionDto = {
  post_ids: number[];
};

/**
 * 调整合集内文章顺序 DTO
 */
export type UpdateCollectionOrderDto = {
  orders: {
    post_id: number;
    sort_order: number;
  }[];
};

/**
 * 调整合集全局顺序 DTO
 */
export type UpdateCollectionsOrderDto = {
  orders: {
    collection_id: number;
    sort_order: number;
  }[];
};
