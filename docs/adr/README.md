# 架构决策记录（ADR）

ADR 记录已经做出或正在讨论的架构选择：为什么选、放弃了什么、有什么代价、如何验证。实现细节放在 [设计文档](../designs/README.md)，开发约束放在 [开发规范](../rules/README.md)，未完成工作用 [Issue #34](https://github.com/NNNNzs/react.nnnnzs.cn/issues/34) 等 Issue 跟踪。

## 索引

以下首批记录以 `main@e4ed3fc` 为实现基线。「已采纳」表示基线代码已体现该决策，不代表已做生产验收；[草稿 PR #33](https://github.com/NNNNzs/react.nnnnzs.cn/pull/33) 的变化单独注明，不当作主线现状。

| 编号 | 决策 | 状态 |
| --- | --- | --- |
| 0001 | [保留 Next.js 全栈模块化单体](0001-nextjs-modular-monolith.md) | 已采纳 |
| 0002 | [有限预生成 + ISR，分开处理源站预热与 CDN](0002-bounded-prerender-and-isr.md) | 已采纳 |
| 0003 | [Qdrant 做候选检索，MySQL 决定文章可见性和收录状态](0003-qdrant-and-post-visibility.md) | 已采纳 |
| 0004 | [进程内队列做调度，业务表记录状态](0004-in-process-task-queue.md) | 已采纳 |
| 0005 | [文章索引按数据库指针发布](0005-post-index-publication.md) | 提议 |

## 维护方式

1. 跨模块、数据一致性、外部依赖或部署方式有实质变化时，从 [模板](template.md) 创建下一号 `NNNN-short-title.md`，同时登记索引；普通修复不用单开 ADR。
2. 评审中的记录标为「提议」。采纳后改为「已采纳」，附代码或 PR 证据；尚未上线或未完成联调的部分写明。
3. 后来改变方向时，新建 ADR，并在旧记录标「已替代」和新编号，在新记录回链旧编号。撤回尚未采纳的方案时标「已撤回」。编号不复用，不把旧决策改写成新决策。
4. 验证项写清环境、步骤和预期结果。未执行的检查写成验收步骤，不写成通过。
