# 向量存储 (Qdrant)

> **状态**: ✅ 已实施
> **创建日期**: 2026-01-17
> **相关文档**: [向量化总览](./overview.md) | [文本切片](./chunking.md)

## 概述

向量存储模块负责管理与 Qdrant 向量数据库的交互，包括集合创建、向量插入/更新/删除、相似度检索等操作。

### 核心特性

- **集合管理**：自动创建和配置 Qdrant 集合
- **批量操作**：支持批量插入和删除向量
- **索引优化**：使用 Cosine 相似度，高效检索
- **错误处理**：完善的错误重试和日志记录

## 文件位置

**实现文件**：`src/services/embedding/vector-store.ts`
**初始化脚本**：`src/instrumentation.ts`

## Qdrant 配置

### Collection 配置

```typescript
// src/lib/qdrant.ts

export const QDRANT_COLLECTION_CONFIG = {
  COLLECTION_NAME: 'post_vectors',    // 集合名称
  DIMENSION: 1024,        // BAAI/bge-large-zh-v1.5 向量维度
  VECTOR_FIELD: 'embedding',
  POST_ID_FIELD: 'post_id',
  CHUNK_INDEX_FIELD: 'chunk_index',
  CHUNK_TEXT_FIELD: 'chunk_text',
  HIDE_FIELD: 'hide',
  METADATA_FIELDS: ['post_id', 'chunk_index', 'chunk_text', 'title', 'created_at', 'hide'] as const,
};
```

### 配置读取

- **数据库配置**（推荐）：通过 `src/lib/vector-db-config.ts` 从 `tb_config` 表读取
  - `qdrant.url`: 服务地址
  - `qdrant.api_key`: API 密钥（可选）
  - `qdrant.timeout`: 超时时间（可选，默认 30000ms）
- **环境变量回退**：数据库配置不存在时回退到 `QDRANT_URL`、`QDRANT_API_KEY`、`QDRANT_TIMEOUT`
- **客户端缓存**：5 分钟 TTL，支持配置热更新

export interface VectorDataItem {
  postId: number;
  chunkIndex: number;
  chunkText: string;
  title: string;
  hide?: string;
  embedding: number[];
  createdAt: number;
}
```

### Payload 结构

```typescript
{
  post_id: number;      // 文章 ID
  chunk_index: number;   // 块索引（从 0 开始）
  chunk_text: string;    // 块内容
  title: string;         // 文章标题
  hide: string;          // 是否隐藏（'0' 或 '1'）
  created_at: number;    // 创建时间戳
}
```

## 切片发布与查询

[向量存储适配器](../../../src/services/embedding/vector-store.ts)把每个切片写到独立 UUID。payload.generation 是本次租约。每批最多 100 个点，全部确认后由数据库条件更新切换可见代次。元数据更新分页复制当前向量并改写标题和 hide，无需再次调用模型。删除操作发布空代次。

查询先筛选公开候选，再批量读取数据库中的 active_generation 并跳过未发布切片。不带 generation 的历史数据只在指针为空时可见。公开搜索和 RAG 还要按业务可见性重新检查文章。直接使用 Qdrant SDK 的外部读取方必须自行实现相同过滤。

失败只清理本次暂存数据。成功只清理此前的代次。无法确定数据库提交结果时保留数据，由租约恢复机制接管。详见[发布与回退](queue.md)。

## 环境变量

```env
# Qdrant 配置（已迁移至数据库，以下作为后备配置）
QDRANT_URL=http://localhost:6333
QDRANT_API_KEY=your-api-key  # 可选，如果启用了鉴权
QDRANT_TIMEOUT=30000
```

> Embedding API 配置已迁移到数据库 `tb_config` 表（`embedding.*` 键），不再使用环境变量。

## 部署方式

### Docker

```bash
docker run -p 6333:6333 -p 6334:6334 \
  -v $(pwd)/qdrant_storage:/qdrant/storage \
  -e QDRANT__SERVICE__API_KEY=your-api-key \
  qdrant/qdrant:latest
```

### Docker Compose

```yaml
version: '3.8'
services:
  qdrant:
    image: qdrant/qdrant:latest
    ports:
      - "6333:6333"
      - "6334:6334"
    volumes:
      - ./qdrant_storage:/qdrant/storage
    environment:
      - QDRANT__SERVICE__API_KEY=your-api-key
```

### Qdrant Cloud

```bash
# 安装 Qdrant CLI
curl -L https://github.com/qdrant/qdrant-cloud/releases/latest/download/qdrant-cloud-linux-x64 -o qdrant-cloud
chmod +x qdrant-cloud

# 连接到云服务
./qdrant-cloud connect
```

## 性能优化

### 1. 批量操作

- 使用 `upsert` 批量插入，减少网络往返
- 批量大小建议：100-1000 个向量

### 2. 索引优化

```typescript
// 创建集合时配置索引
await qdrantClient.createCollection(COLLECTION_NAME, {
  vectors: {
    size: 1024,
    distance: 'Cosine',
  },
  optimizers_config: {
    default_segment_number: 2,  // 默认段数
    indexing_threshold: 20000,  // 索引阈值
  },
  hnsw_config: {
    m: 16,      // 连接数
    ef_construct: 100,  // 构建时的搜索深度
  },
});
```

### 3. 过滤优化

```typescript
// 使用 Payload Index 加速过滤
await qdrantClient.createPayloadIndex(COLLECTION_NAME, {
  field_name: 'post_id',
  field_schema: 'integer',
});

await qdrantClient.createPayloadIndex(COLLECTION_NAME, {
  field_name: 'hide',
  field_schema: 'keyword',
});
```

## 监控指标

- **存储大小**：集合占用的存储空间
- **向量数量**：当前存储的向量总数
- **查询延迟**：平均查询响应时间
- **写入吞吐**：每秒写入的向量数量

## 安全考虑

### API Key 认证

```bash
# 启动时设置 API Key
docker run -p 6333:6333 \
  -e QDRANT__SERVICE__API_KEY=your-secret-key \
  qdrant/qdrant:latest
```

```typescript
// 客户端连接（通过配置管理器）
import { getQdrantClient } from '@/lib/qdrant';

const client = await getQdrantClient();
// 配置从数据库 tb_config 读取，回退到环境变量
```

### 网络隔离

- 生产环境建议使用 VPC 网络隔离
- 限制 Qdrant 端口的外部访问

## 故障排查

### 连接失败

```bash
# 检查 Qdrant 服务状态
curl http://localhost:6333/

# 检查集合列表
curl http://localhost:6333/collections
```

### 性能问题

```typescript
// 查看集合信息
const collectionInfo = await qdrantClient.getCollectionInfo(COLLECTION_NAME);
console.log(collectionInfo);

// 输出示例：
// {
//   status: 'green',
//   vectors_count: 10000,
//   segments_count: 2,
//   points_count: 10000,
//   config: { ... }
// }
```

## 参考资料

- [Qdrant 官方文档](https://qdrant.tech/documentation/)
- [Qdrant JavaScript Client](https://github.com/qdrant/qdrant-js)
- [Qdrant Cloud](https://cloud.qdrant.io/)
- [HNSW 算法说明](https://qdrant.tech/documentation/guides/quantization/)

---

**文档版本**：v1.0
**创建日期**：2026-01-17
**最后更新**：2026-03-12
**状态**：✅ 已实现
