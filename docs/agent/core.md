# 项目协作与验收

先确认本次变更涉及的入口、数据和测试，再按下表查阅。计划进度只维护在[计划索引](../plans/README.md)，长期方案查[设计索引](../designs/README.md)。历史方案与实现不一致时，先核对当前分支和测试并记录差异。

## 按任务查阅

| 任务 | 入口 |
|---|---|
| 首次开发 | [项目概述](../rules/project-overview.md)、[目录](../rules/directory-structure.md)、[环境](../rules/environment-variables.md)、[命令](../rules/package-management.md) |
| 页面与后台 | [前端](../rules/frontend.md)、[Ant Design](../rules/antd-v6-migration.md)、[昼夜主题](../designs/homepage/day-night-style-system.md) |
| API、MCP、Agent 工具 | [后端](../rules/backend.md)、[权限和 descriptor](../rules/permission.md)、[Skills](../rules/agent-skills.md) |
| 文章编辑 | [共享事务](../../src/modules/post/application.ts)、[向量变更矩阵](../rules/vector-search.md)、[缓存](../designs/infra/cache-invalidation.md)、[SEO](../designs/infra/seo-indexing.md) |
| 数据库与队列 | [数据库](../rules/database.md)、[通用队列](../designs/infra/task-queue.md)、[向量队列](../designs/vector/queue.md) |
| 结构、规范与计划 | [代码风格](../rules/code-style.md)、[提交约定](../rules/git-conventions.md)、[计划管理](../rules/plans-management.md)、[全部规范](../rules/README.md) |

## 开发边界

- 使用中文回答、写注释和文档，保留技术术语。回答结束时称呼用户为站长。
- TypeScript 严格模式，禁止使用 any。缓存影响、文章可见性、向量变更判断和通用任务调度器只引入类型，外部读写由适配器或应用服务负责。
- HTTP 与 MCP 在协议入口认证及校验参数，文章编辑统一经过 editArticle。权限范围在服务内复核，数据库提交后再调度外部操作。
- 正式站点为 https://www.nnnnzs.cn，仓库名不代表站点地址。main 推送触发 Docker Release。只停止自己为本次任务启动的服务。
- 用户要求把功能、总结或计划写入博客时使用 MyBlog MCP，默认加入「小破站建设」。

## 完成标准

1. 使用 pnpm 安装锁定依赖。新工作区先按数据库规范生成 Prisma Client。生成客户端无需推送 Schema。
2. 修改行为时补回归测试。运行 `pnpm verify`，覆盖入口链接、核心依赖、类型、ESLint 和离线测试。离线测试使用 Node.js 22.6+ 的测试文件通配符，测试进程覆盖 DATABASE_URL，禁止依赖真实数据库。
3. 结构变更同步更新对应规范并在提交说明注明。报告实际运行的测试、失败及未验证项。需要真实环境的验证单列，例如 MySQL 并发回滚、Qdrant 切片、浏览器交互、CDN 和模型调用。

## 专项入口

- [架构与数据流](../../ARCHITECTURE.md)、[ADR](../adr/README.md)、[文章业务不变量](../invariants/post.md)
- [AI 工程与知识边界](../rules/ai-engineering.md)、[AI 实验台](../designs/ai/ai-lab.md)
- [部署与缓存](../designs/infra/cache-invalidation.md)、[3D 首页](../designs/homepage/homepage-3d-day-night.md)、[Blender 布局](../designs/homepage/cyberpunk-homepage-room-layout.md)
