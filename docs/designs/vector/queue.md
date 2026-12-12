# 向量任务、恢复与发布

## 事务和执行

文章写入和 `tb_post_index_job` 在同一个事务内提交。每篇文章只有一条最新意图，包括 rebuild、metadata 或 delete。新意图清除旧租约。消息不保存正文，执行时锁定文章行并读取已提交版本。缓存仍由提交后的独立逻辑刷新。

[调度器](../../../src/services/embedding/embedding-queue.ts)在提交后唤醒内存队列，并在 Node 启动及每 15 秒读取至多 100 条到期记录。进程内并发 2。等待时合并，处理中最多保留一个后继。数据库记录决定是否真的执行。

[消费者](../../../src/services/embedding/index-outbox.ts)把状态从 pending 置为 processing，租约 5 分钟。租约过期可以重新领取，慢任务可能重复调用模型，只有最后仍持有租约者可以发布。普通失败后分别延迟 5、10 秒再等待扫描，第 3 次失败转 failed。手动重建会重置尝试次数。

## 上线与回退

1. 备份并检查当前 Schema 差异。先创建 TbPostIndexJob 表及索引、生成 Prisma Client，再部署代码。禁止新旧写入器并行操作同一集合。旧版没有 generation 过滤，不能让它读取已经开始写入暂存切片的集合。
2. 老文章无需全量重算。检查没有任务行的历史 pending 或 processing 文章，确认后从管理后台按需重排，避免自动触发全站模型调用。
3. 在隔离的本机 MySQL 兼容测试库（库名以 _test 结尾）和 Qdrant（127.0.0.1:6333）运行 `pnpm test:post-integration`。设置 DATABASE_URL、QDRANT_URL，先同步测试结构。测试写入随机用户和文章，使用固定向量和独立集合，结束后删除该临时集合。使用可丢弃的测试数据库。
4. 回退前暂停写入，保留代次读取逻辑，或按同一时间点恢复数据库与向量快照。不要直接移除任务表。清理失败的代次不会被应用检索，但可能占用空间。核对 active_generation 和处理中的 lease 后再安排维护。

## 入口与监控

| 端点 | 方法 | 说明 |
|---|---|---|
| `/api/post/[id]/embed` | POST | 单篇文章入队 |
| `/api/post/embed/batch` | POST | 批量入队 |
| `/api/post/embed/queue` | GET | 当前进程的向量队列快照 |
| `/c/vector-search` | 页面 | 向量搜索与向量化运维 |
| `/c/queue` | 页面 | 与图片生成、TTS 一起展示队列状态 |

队列快照包含 `queueLength`、`processingCount`、`queueTasks`、`processingTasks` 和 `isRunning`。

## 运维检查

```bash
curl http://localhost:3000/api/post/embed/queue
curl -X POST http://localhost:3000/api/post/123/embed
```

```sql
SELECT id, title, rag_status, rag_error, rag_updated_at
FROM tb_post
WHERE rag_status <> 'completed' OR rag_status IS NULL;
```

## 相关文档

- [向量化总览](./overview.md)
- [向量存储](./storage.md)
- [后台任务队列系统](../infra/task-queue.md)
