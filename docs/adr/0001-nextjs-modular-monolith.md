# ADR-0001：保留 Next.js 全栈模块化单体

- 状态：已采纳（回溯）
- 基线：`main@e4ed3fc`
- 关联：[项目概述](../rules/project-overview.md)、[后端规范](../rules/backend.md)、[Issue #34](https://github.com/NNNNzs/react.nnnnzs.cn/issues/34)

## 背景

博客的公开页面、后台、HTTP API、MCP 和 Agent 都围绕同一份内容和权限运行。目前没有独立部署每块业务的要求，更紧迫的是把各入口的业务行为对齐。

## 决策

继续用一个 Next.js 应用和一套发布流程。App Router 承载页面与 API，业务逻辑主要放在 `src/services`，Prisma/MySQL 持有文章等业务数据；MCP 通过注册表和适配器公开选定能力，Agent 使用自身工具装配。这里的「模块化」指代码按职责组织，不表示已经实现强制的领域边界、无环依赖或统一写入事务。

证据：[生产 Compose](../../docker-compose.prod.yml)、[文章路由](../../src/app/api/post/%5Bid%5D/route.ts)、[MCP 路由](../../src/app/api/mcp/route.ts)、[API 注册表](../../src/lib/api-registry.ts)。

## 备选与取舍

- **把后台、API 或 Agent 拆成独立服务**：可以独立扩缩容和发布，但要先解决网络契约、鉴权及跨服务一致性，不能单靠拆部署消除业务逻辑重复。
- **业务全部留在路由里**：新增入口改动小，但 HTTP、MCP、Agent 容易在权限、事务和副作用上分叉。保留服务层，并优先在现有进程内收敛。

## 影响与重审条件

一个镜像便于维护，但应用内依赖并未被完全隔离，API 注册表仍直接引用 route descriptor。文章编辑的 HTTP/MCP 共用入口和事务改造在 [PR #33](https://github.com/NNNNzs/react.nnnnzs.cn/pull/33) 中，尚不计入本 ADR 基线。某个模块确有独立资源、发布节奏或故障隔离需求时，再评估拆服务，并先验证服务契约。

## 验证

- 静态核对一个页面、一个 HTTP route 和一个已登记的 MCP 能力可追到现有服务，确认 Compose 不依赖另一个自研后端进程。
- 隔离环境用同一账号在 HTTP 与 MCP 比较读同一篇文章的访问范围；写入行为及事务等价性按任务 17/18 单独验收，不以本 ADR 代替。
