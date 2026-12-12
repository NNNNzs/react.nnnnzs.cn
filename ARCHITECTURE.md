# 博客系统架构

这是运行在 Node.js 上的 Next.js 全栈应用。公开站点、后台、创作台和 API 通过同一应用发布。生产域名为 www.nnnnzs.cn。当前分支的代码决定实际行为，[ADR](docs/adr/README.md) 记录各次决策所依据的版本。

## 一篇文章从保存到召回

1. 后台 PUT、PATCH 与 MCP 的 update_article 分别在入口做认证和参数校验。MCP 注册表把工具映射到服务，不需要向本站发 HTTP 请求。
2. [共享编辑服务](src/modules/post/application.ts) 读取作者并检查数据范围，在同一事务内写正文、合集、计数、审计、版本和索引任务。失败时事务回滚。
3. 对公开状态有影响时，[缓存策略](src/lib/cache-impact.ts) 根据前后快照计算路径与标签，[刷新服务](src/services/cache-refresh.ts) 负责框架缓存、源站校验和 CDN。数据库提交与外部刷新之间存在时间差。
4. [向量策略](src/services/embedding/post-impact.ts) 区分重建、同步元数据和跳过。Qdrant 提供候选，公开检索必须回查 MySQL 的可收录状态。详见[文章不变量](docs/invariants/post.md)。

## 模块与依赖

| 区域 | 职责与边界 |
|---|---|
| src/app | 页面和协议适配。客户端组件通过接口取得服务端数据 |
| src/lib/api-registry.ts | 从路由 descriptor 派生 MCP 元数据及 handler。仅在这里适配 MCP 参数 |
| src/services | 用例编排、数据访问与外部适配。共享业务不依赖 NextRequest 或 NextResponse |
| src/services/ai | 按场景组装工具、加载模板、调用模型并输出事件 |
| src/lib | 可见性、缓存计算等纯规则与基础设施客户端并存，纯规则只依赖类型 |
| prisma/schema | 持久化结构。变更前核对目标环境，生成客户端和同步数据库分开执行 |

## 运行与故障定位

- [部署与缓存](docs/designs/infra/cache-invalidation.md)采用有限预生成和按需 ISR。先比较源站与 CDN，再检查 canonical 及旧地址重定向。
- 后台队列由 [Node 启动入口](src/instrumentation.node.ts) 初始化。查[向量任务](docs/designs/vector/queue.md)时区分等待、执行、失败和实际可召回状态。
- 登录和数据范围按[权限规范](docs/rules/permission.md)核对。模型请求和工具调用遵循 [AI 工程规范](docs/rules/ai-engineering.md)。
- 提交前按[协作入口](docs/agent/core.md)运行验证。规划和未完成项在 [#34](https://github.com/NNNNzs/react.nnnnzs.cn/issues/34) 维护。
