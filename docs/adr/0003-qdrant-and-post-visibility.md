# ADR-0003：Qdrant 做候选检索，MySQL 决定文章可见性和收录状态

- 状态：已采纳（回溯）
- 基线：`main@e4ed3fc`
- 关联：[向量设计](../designs/vector/overview.md)、[语义搜索](../designs/search/semantic-search.md)、[聊天 Agent](../designs/chat/rag-chat.md)、[Issue #11](https://github.com/NNNNzs/react.nnnnzs.cn/issues/11)

## 背景

仅按标题或关键词难以命中正文中的同义表达。文章的向量是异步生成的，可能落后于主库；特别是隐藏、删除或取消收录后，不能因为旧向量仍在就把文章片段交给搜索用户或 Agent。

## 决策

将 Markdown 切片，用配置的 Embedding Provider 生成向量，以 Qdrant 做相似度候选检索。向量端的 `hide` 限制只是前置过滤；向量搜索 API 与 Agent 的文章检索都以 MySQL 当前的 `hide`、`is_delete` 和 `seo_indexable` 作最终核验。Agent 文章工具再按文章归并切片，使用主库中的标题和路径，而不是把向量索引当作内容状态的权威来源。

证据：[向量搜索 API](../../src/app/api/search/vector/route.ts)、[Agent 文章检索](../../src/services/ai/tools/search-articles.ts)、[向量存储](../../src/services/embedding/vector-store.ts)、[全量重建](../../src/services/embedding/simple-embedder.ts)。

## 备选与取舍

- **只用 MySQL 关键词或元数据搜索**：依赖更少，适合精确条件和标题查询，但不等价于基于正文的语义候选检索。
- **只相信 Qdrant payload**：少一次主库查询，但旧副本可能继续曝光不应被检索的内容，不接受。
- **每次编辑同步重建向量**：减少索引延迟，但把模型与向量库的耗时、失败耦合到内容保存，且不自动获得跨存储原子性。

## 影响与重审条件

Qdrant 是可重建索引，既不能保证正文总是最新，也不能保证召回完整。基线重建会先删除旧向量再生成和写入，模型失败可能留下召回空窗；过滤发生在候选选出之后，也可能导致实际返回条数小于请求条数。[PR #33](https://github.com/NNNNzs/react.nnnnzs.cn/pull/33) 的元数据同步未计入基线；原子替换由 #34 的任务 09 跟踪。若重建空窗频繁，优先评估版本化索引切换，不移除主库复核。

## 验证

- 在隔离 MySQL/Qdrant 中索引一篇公开、可收录的文章。保留旧索引，分别令文章隐藏、删除或取消收录，两条入口都不得返回该文片段；其他公开结果应仍可返回。
- 用已知文章的同义查询核对分组、标题和链接；模拟模型失败或中断重建，记录召回空窗，不把可见性过滤当成索引一致性验收。
