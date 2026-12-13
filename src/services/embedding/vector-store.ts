/**
 * 向量存储服务
 * 将向量数据存储到 Qdrant 向量数据库
 */

import { randomUUID } from 'node:crypto';
import { getPrisma } from '@/lib/prisma';
import { splitMarkdownIntoChunks } from './text-splitter';
import { getQdrantClient, QDRANT_COLLECTION_CONFIG } from '@/lib/qdrant';

/**
 * 向量数据项
 */
export interface VectorDataItem {
  /** 文章ID */
  postId: number;
  /** 稳定的 Chunk ID（用于一致性标识） */
  chunkId?: string;
  /** 片段索引 */
  chunkIndex: number;
  /** 片段文本 */
  chunkText: string;
  /** 文章标题 */
  title: string;
  /** 是否隐藏（'0' 表示不隐藏，'1' 表示隐藏） */
  hide: string;
  /** 向量嵌入 */
  embedding: number[];
  /** 创建时间戳 */
  createdAt: number;
}

/**
 * 插入向量数据到 Qdrant
 * 
 * @param items 向量数据项数组
 * @returns 插入成功的数量
 */
export async function insertVectors(items: VectorDataItem[], generation: string, signal?: AbortSignal): Promise<number> {
  if (!items || items.length === 0) {
    return 0;
  }

  const client = await getQdrantClient();
  const { COLLECTION_NAME, DIMENSION } = QDRANT_COLLECTION_CONFIG;

  // 验证集合是否存在并检查配置
  try {
    const collectionInfo = await client.getCollection(COLLECTION_NAME);
    
    const collectionDimension = collectionInfo.config.params.vectors?.size;


    if (collectionDimension !== DIMENSION) {
      throw new Error(
        `集合向量维度 (${collectionDimension}) 与配置维度 (${DIMENSION}) 不匹配`
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('does not exist')) {
      throw new Error(`集合 ${COLLECTION_NAME} 不存在，请先初始化集合`);
    }
    throw error;
  }

  // 验证向量维度
  const expectedDimension = QDRANT_COLLECTION_CONFIG.DIMENSION;
  const firstEmbedding = items[0]?.embedding;
  if (firstEmbedding && firstEmbedding.length !== expectedDimension) {
    throw new Error(
      `向量维度不匹配：期望 ${expectedDimension}，实际 ${firstEmbedding.length}`
    );
  }

  // 准备 Qdrant 格式的数据点
  const points = items.map((item, index) => {
    // 验证向量维度
    if (item.embedding.length !== expectedDimension) {
      throw new Error(
        `第 ${index} 个向量的维度不匹配：期望 ${expectedDimension}，实际 ${item.embedding.length}`
      );
    }

    // 验证向量数据有效性
    const invalidValues = item.embedding.filter(
      (val) => !Number.isFinite(val) || isNaN(val)
    );
    if (invalidValues.length > 0) {
      throw new Error(
        `第 ${index} 个向量包含无效值（NaN 或 Infinity），共 ${invalidValues.length} 个`
      );
    }

    // 确保向量是普通数组，不是 TypedArray
    const vector = Array.from(item.embedding);

    const pointId = randomUUID();
    return {
      id: pointId,
      vector,
      payload: {
        generation,
        [QDRANT_COLLECTION_CONFIG.POST_ID_FIELD]: Number(item.postId), // 确保是数字类型
        [QDRANT_COLLECTION_CONFIG.CHUNK_INDEX_FIELD]: Number(item.chunkIndex), // 确保是数字类型
        [QDRANT_COLLECTION_CONFIG.CHUNK_TEXT_FIELD]: String(item.chunkText),
        title: String(item.title),
        [QDRANT_COLLECTION_CONFIG.HIDE_FIELD]: String(item.hide), // 确保是字符串类型
        created_at: Number(item.createdAt), // 确保是数字类型
        chunk_id: item.chunkId || String(pointId), // 保存 Chunk ID 用于删除
      },
    };
  });

  for (let i = 0; i < points.length; i += 100) {
    signal?.throwIfAborted();
    await client.upsert(COLLECTION_NAME, { wait: true, points: points.slice(i, i + 100) });
  }
  return points.length;
}

function generationFilter(postId: number, generation: string | null) {
  return { must: [
    { key: QDRANT_COLLECTION_CONFIG.POST_ID_FIELD, match: { value: postId } },
    generation ? { key: 'generation', match: { value: generation } } : { is_empty: { key: 'generation' } },
  ] };
}

export async function discardGeneration(postId: number, generation: string | null) {
  const client = await getQdrantClient();
  await client.delete(QDRANT_COLLECTION_CONFIG.COLLECTION_NAME, {
    wait: true, filter: generationFilter(postId, generation),
  });
}

/** 复用已发布向量，无需调用模型。复制到新代次，避免迟到的元数据任务覆盖当前数据。 */
export async function stageMetadata(
  postId: number, previous: string | null, generation: string, title: string, hide: string,
  content: string, signal?: AbortSignal,
) {
  const client = await getQdrantClient();
  const collection = QDRANT_COLLECTION_CONFIG.COLLECTION_NAME;
  let offset: string | number | undefined;
  let count = 0;
  // 旧数据没有发布指针。核对所有切片后才能复用，不能把分批失败留下的残片当成完整正文。
  const legacy = previous === null ? splitMarkdownIntoChunks(content) : null;
  const matched = new Set<number>();
  do {
    signal?.throwIfAborted();
    const page = await client.scroll(collection, {
      filter: generationFilter(postId, previous), offset, limit: 100, with_payload: true, with_vector: true,
    });
    signal?.throwIfAborted();
    const points = page.points.map(point => {
      if (legacy) {
        const index = point.payload?.[QDRANT_COLLECTION_CONFIG.CHUNK_INDEX_FIELD];
        if (typeof index === 'number' && legacy[index]
          && point.payload?.[QDRANT_COLLECTION_CONFIG.CHUNK_TEXT_FIELD] === legacy[index].text) matched.add(index);
      }
      if (!Array.isArray(point.vector)) throw new Error('文章切片缺少向量');
      return {
        id: randomUUID(), vector: point.vector,
        payload: { ...point.payload, generation, title, [QDRANT_COLLECTION_CONFIG.HIDE_FIELD]: hide },
      };
    });
    if (points.length) await client.upsert(collection, { wait: true, points });
    count += points.length;
    const next = page.next_page_offset;
    if (next != null && typeof next !== 'string' && typeof next !== 'number') throw new Error('无效的切片游标');
    offset = next ?? undefined;
  } while (offset !== undefined);
  if (legacy && count > 0 && (matched.size !== legacy.length || count !== legacy.length)) {
    // 同一次重建会使用本次租约作为新代次。清理失败必须中止，禁止混入刚复制的残片。
    await discardGeneration(postId, generation);
    return 0;
  }
  return count;
}

export async function searchSimilarVectors(
  queryVector: number[],
  limit: number = 10,
  filter?: unknown,
  maxRetries: number = 2
): Promise<Array<{
  postId: number;
  chunkIndex: number;
  chunkText: string;
  title: string;
  score: number;
}>> {
  const client = await getQdrantClient();
  const {
    COLLECTION_NAME,
    POST_ID_FIELD,
    CHUNK_INDEX_FIELD,
    CHUNK_TEXT_FIELD,
    HIDE_FIELD,
  } = QDRANT_COLLECTION_CONFIG;

  // ✅ 安全过滤：只搜索 hide='0' 的公开文章
  // 使用 must 确保 hide 字段必须等于 '0'
  const defaultHideFilter = {
    must: [
      {
        key: HIDE_FIELD,
        match: {
          value: '0',
        },
      },
    ],
  };

  let combinedFilter: {
    must?: Array<unknown>;
    must_not?: Array<unknown>;
  };

  if (filter && typeof filter === 'object') {
    // 如果提供了自定义 filter，合并过滤条件
    const customFilter = filter as { must?: Array<unknown>; must_not?: Array<unknown> };
    combinedFilter = {
      must: [
        ...(defaultHideFilter.must || []),  // ✅ 始终要求 hide='0'
        ...(customFilter.must || []),
      ],
      must_not: customFilter.must_not || [],
    };
  } else {
    // 只使用默认的 hide 过滤条件
    combinedFilter = {
      must: defaultHideFilter.must,
    };
  }

  let lastError: Error | unknown;
  
  // 重试逻辑
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        // 指数退避：第 1 次重试等待 1 秒，第 2 次等待 2 秒
        const delay = attempt * 1000;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      const db = await getPrisma();
      const pageSize = Math.max(limit * 2, 32);
      // Qdrant 返回旧候选后、读取 MySQL 指针前可能刚好换代。最多从首页重查一次；
      // 每次从空结果、空指针缓存开始，不把两次结果拼在一起，也不无限重试长期残留的旧点。
      for (let pass = 0; ; pass++) {
        const results = [];
        let mismatch = false;
        const seen = new Set<string | number>();
        // 同一请求固定每篇文章第一次观察到的代次，过渡期的旧点或半成品不占最终名额。
        const active = new Map<number, string | null>();
        for (let offset = 0; results.length < limit; offset += pageSize) {
          const hits = await client.search(COLLECTION_NAME, {
            vector: queryVector, limit: pageSize, offset, filter: combinedFilter,
            with_payload: true, with_vector: false,
          });
          const ids = [...new Set(hits.map(hit => Number(hit.payload?.[POST_ID_FIELD]))
            .filter(id => Number.isSafeInteger(id) && !active.has(id)))];
          if (ids.length) {
            const jobs = await db.tbPostIndexJob.findMany({
              where: { post_id: { in: ids } }, select: { post_id: true, active_generation: true },
            });
            for (const id of ids) active.set(id, null);
            for (const job of jobs) active.set(job.post_id, job.active_generation);
          }
          for (const hit of hits) {
            const postId = Number(hit.payload?.[POST_ID_FIELD]);
            if (active.get(postId) !== (hit.payload?.generation ?? null)) {
              mismatch = true;
              continue;
            }
            if (seen.has(hit.id)) continue;
            seen.add(hit.id);
            results.push({
              postId, chunkIndex: Number(hit.payload?.[CHUNK_INDEX_FIELD]),
              chunkText: String(hit.payload?.[CHUNK_TEXT_FIELD] || ''),
              title: String(hit.payload?.title || ''), score: hit.score || 0,
            });
            if (results.length === limit) break;
          }
          if (hits.length < pageSize) break;
        }
        if (!mismatch || pass > 0) return results;
      }
    } catch (error) {
      lastError = error;
      
      // 检查是否是连接超时或网络错误
      const isNetworkError = 
        error instanceof Error && (
          error.message.includes('timeout') ||
          error.message.includes('TIMEOUT') ||
          error.message.includes('fetch failed') ||
          error.message.includes('Connect Timeout') ||
          error.message.includes('UND_ERR_CONNECT_TIMEOUT')
        );

      // 如果是网络错误且还有重试机会，继续重试
      if (isNetworkError && attempt < maxRetries) {
        continue;
      }

      // 如果不是网络错误，或者已经重试完，直接抛出错误
      throw error;
    }
  }

  // 所有重试都失败，抛出最后一次的错误
  throw lastError || new Error('向量搜索失败：未知错误');
}

/**
 * 根据 Chunk ID 列表删除向量数据
 * 
 * @param chunkIds Chunk ID 列表（与 embedding_id 对应）
 * @returns 删除成功的数量
 */
export async function deleteVectorsByChunkIds(chunkIds: string[]): Promise<number> {
  if (!chunkIds || chunkIds.length === 0) {
    return 0;
  }

  const client = await getQdrantClient();
  const { COLLECTION_NAME } = QDRANT_COLLECTION_CONFIG;

  try {
    // 将 chunkId 转换为数字 ID（如果是旧格式的数字 ID）
    // 新格式的 chunkId 是字符串，需要通过 payload 过滤删除
    const numericIds: number[] = [];
    const stringIds: string[] = [];

    for (const id of chunkIds) {
      const numId = parseInt(id, 10);
      if (!isNaN(numId) && String(numId) === id) {
        numericIds.push(numId);
      } else {
        stringIds.push(id);
      }
    }

    let deletedCount = 0;

    // 删除数字 ID 的向量（旧格式）
    if (numericIds.length > 0) {
      await client.delete(COLLECTION_NAME, {
        wait: true,
        points: numericIds,
      });
      deletedCount += numericIds.length;
    }

    // 删除字符串 ID 的向量（新格式，通过 chunk_id payload 过滤）
    if (stringIds.length > 0) {
      // Qdrant 不支持批量按 payload 删除，需要逐个删除
      // 或者使用 filter 条件删除
      await client.delete(COLLECTION_NAME, {
        wait: true,
        filter: {
          should: stringIds.map((id) => ({
            key: 'chunk_id',
            match: { value: id },
          })),
        },
      });
      deletedCount += stringIds.length;
    }

    return deletedCount;
  } catch (error) {
    throw error;
  }
}
