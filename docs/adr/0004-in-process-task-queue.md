# ADR-0004：进程内队列做调度，业务表记录状态

- 状态：已采纳（回溯）
- 基线：`main@e4ed3fc`
- 关联：[任务队列设计](../designs/infra/task-queue.md)、[向量队列](../designs/vector/queue.md)、[Issue #11](https://github.com/NNNNzs/react.nnnnzs.cn/issues/11)、[Issue #34](https://github.com/NNNNzs/react.nnnnzs.cn/issues/34)

## 背景

向量化、图片生成、TTS 等任务耗时且可能失败。HTTP 请求不应等任务执行完才返回，但后台需要看到进度、失败和可重试状态。

## 决策

Node 进程中复用 `TaskQueue`，负责优先级、并发限制、重试和按任务 ID 去重；业务适配器负责载荷、状态和恢复语义。向量化状态在 `tb_post.rag_status`；图片和 TTS 状态在 `tb_ai_job`。启动时，图片和 TTS 将残留 `PROCESSING` 标记失败，并重新入队可恢复的 `PENDING`；文章 slug 有自己的恢复逻辑。向量化在本基线没有同等启动恢复扫描。

证据：[通用队列](../../src/services/queue/task-queue.ts)、[向量化适配器](../../src/services/embedding/embedding-queue.ts)、[AI 任务恢复](../../src/services/ai-job.ts)、[Node 启动入口](../../src/instrumentation.node.ts)。

## 备选与取舍

- **请求内同步执行**：代码路径短，但模型超时、重试和排队成本会落到请求上。
- **直接使用持久化队列或 Outbox**：可以承担重启后的传递与重放，但需要任务租约、幂等、失败处理和运维支持。现阶段单实例先复用进程内调度，不宣称可靠投递或跨进程去重。

## 影响与重审条件

业务状态落库不等于任务已可靠交付。写完状态、尚未入队时退出可能留下待处理项；向量化基线按文章 ID 拒绝等待或处理中同 ID 的新任务，连续保存可能遗漏最新状态。[PR #33](https://github.com/NNNNzs/react.nnnnzs.cn/pull/33) 的向量任务合并及串行后继未计入本基线。需要跨重启保证处理、多实例 worker 或可审计重放时，按任务 10/19 重审，而不是扩大此队列的保证范围。

## 验证

- 用可控 worker 核对同一 ID 去重、不同 ID 并发上限、失败重试及最终失败回调。
- 隔离环境在任务等待和执行两种时点重启，检查图片/TTS 的 `PENDING` 恢复与 `PROCESSING` 标记失败，并核对向量遗留状态可从后台发现。多进程与提交后退出场景是后续方案的验收项。
