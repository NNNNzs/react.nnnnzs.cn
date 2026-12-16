# 设计文档

本目录包含项目各功能模块的详细设计文档。需要了解架构选择的依据、代价及验证方式时，先看 [架构决策索引](../adr/README.md)。

## 📚 目录结构

```
docs/designs/
├── ai/                          # AI 系统
│   ├── ai-config-profiles.md    # AI Provider 配置管理
│   ├── ai-lab.md                # AI Lab / LLM 学习实验台
│   ├── ai-template-mentions-migration.md # AI 模板 mentions 迁移
│   ├── image-gen.md             # AI 图片生成
│   ├── tts-page.md              # TTS 语音合成
│   ├── topic-draft-workflow.md  # 选题完善与多平台草稿转换
│   └── topic-agent.md           # 选题库 Topic Agent
├── chat/                        # 聊天系统
│   └── rag-chat.md              # Agent 聊天系统（RAG 检索工具）
├── features/                    # 业务功能
│   ├── collection-design.md     # 博客合集功能
│   ├── comment-system-design.md # 评论系统设计
│   ├── content-creation-platform.md # 内容创作中台
│   ├── entity-change-design.md  # 实体变更日志系统
│   └── analytics-system-design.md # 统计系统设计
├── homepage/                    # 首页与风格
│   ├── homepage-3d-day-night.md         # 首页 3D 昼夜双主题
│   ├── room-visual-quality.md          # 房间美术与昼夜光照需求
│   ├── cyberpunk-homepage-room-layout.md # 首页 3D 房间布局规范
│   └── day-night-style-system.md        # 站点级昼夜风格语义系统
├── infra/                       # 基础设施
│   ├── rbac-config-design.md    # 配置化 RBAC 权限系统
│   ├── mcp-oauth-design.md      # MCP OAuth 2.0 认证
│   ├── open-platform-oauth-integration.md # 开放平台 OAuth 集成
│   ├── seo-indexing.md            # SEO 收录与 AdSense 内容质量策略
│   ├── task-queue.md            # 后台任务队列系统
│   └── performance-optimization-plan.md # 性能优化计划
├── search/                      # 检索系统
│   └── semantic-search.md       # 语义搜索
├── vector/                      # 向量化系统
│   ├── overview.md              # 向量化系统总览
│   ├── chunking.md              # 文本切片策略
│   ├── storage.md               # 向量存储 (Qdrant)
│   └── queue.md                 # 向量化队列系统
└── archive/                     # 归档文档
    ├── rag-system-refactor.md
    ├── chat-langchain-migration.md
    ├── admin-mobile-ux.md
    └── prisma-7-upgrade.md
```

## 🔍 快速导航

### AI 系统

| 文档 | 说明 | 状态 |
|------|------|------|
| [AI Provider 配置管理](ai/ai-config-profiles.md) | Provider、模型清单和场景绑定配置 | 🚧 执行中 |
| [AI Lab / LLM 学习实验台](ai/ai-lab.md) | Run 观测、RAG 评测、系统级 Prompt 模板、检索实验与 LangSmith 集成设计 | 🚧 执行中 |
| [AI 模板 mentions 迁移](ai/ai-template-mentions-migration.md) | AI 模板 mentions 字段迁移设计 | ✅ 已实施 |
| [TTS 语音合成](ai/tts-page.md) | 小米 MiMo TTS 集成 | ✅ 已实施 |
| [AI 图片工作台](ai/image-gen.md) | GPT Image 2 图片生成、参考图生成与图片识别 | ✅ 已实施 |
| [草稿库创作 Agent 助手](ai/create-agent.md) | LangGraph ReAct Agent + SSE 多事件流 + 草稿回填（方案 B） | ✅ 已落地 |
| [选题库 Topic Agent](ai/topic-agent.md) | 复用创作助手组件的选题整理、去重和 TopicPatch 确认流程 | 🔄 待联调 |
| [选题完善与多平台草稿转换](ai/topic-draft-workflow.md) | Topic Agent、选题上下文注入、小红书图文与知乎 Markdown 草稿链路 | 🔄 待联调 |

### 聊天系统

| 文档 | 说明 | 状态 |
|------|------|------|
| [Agent 聊天系统](chat/rag-chat.md) | LangGraph ReAct Agent 聊天机器人 + RAG 检索工具 + 聊天记录持久化 | ✅ 已实施 |

### 向量化和检索

| 文档 | 说明 | 状态 |
|------|------|------|
| [向量化总览](vector/overview.md) | 向量化系统完整介绍 | ✅ 已实施 |
| [文本切片](vector/chunking.md) | Markdown 分块策略 | ✅ 已实施 |
| [向量存储](vector/storage.md) | Qdrant 集成和操作 | ✅ 已实施 |
| [向量化队列](vector/queue.md) | 异步队列系统 | ✅ 已实施 |
| [语义搜索](search/semantic-search.md) | 向量检索实现 | ✅ 已实施 |

### 业务功能

| 文档 | 说明 | 状态 |
|------|------|------|
| [博客合集功能](features/collection-design.md) | 文章合集管理 | ✅ 已实施 |
| [文章固定链接与旧地址迁移](features/article-permalinks.md) | 英文或拼音短链接、旧地址 308 与 SEO 切换 | 🔄 待迁移上线 |
| [评论系统](features/comment-system-design.md) | 评论功能设计 | ✅ 已实施 |
| [内容创作中台](features/content-creation-platform.md) | 独立 `/create` 创作后台，整合博客文章与 xhs 本地工作流；支持选题 Agent 和多平台草稿 | ✅ 已实施 |
| [实体变更日志](features/entity-change-design.md) | 数据变更追踪 | ✅ 已实施 |
| [统计系统](features/analytics-system-design.md) | 点赞防刷 + GA4 | ✅ 已实施 |
| [全站访客与访问统计](features/visitor-analytics.md) | GA4 报表、首页累计 PV/UV 与后台看板 | 凭据及 VPC 代理已配置；待真实报表与页面验收 |

### 首页与风格

| 文档 | 说明 | 状态 |
|------|------|------|
| [站点级昼夜风格语义系统](homepage/day-night-style-system.md) | 日间温和文艺、夜间赛博朋克的全站视觉、文案和 `/chat` 回答风格语义系统 | 📋 计划中 |
| [首页 3D 昼夜双主题](homepage/homepage-3d-day-night.md) | 同一 3D 房间的日间文艺、夜间赛博朋克主题，以及文章列表衔接方向 | 🔄 进行中 |
| [首页 3D 房间美术与昼夜光照需求](homepage/room-visual-quality.md) | 现有布局与交互约束、分区建模、材质、双光照和实机验收依据 | [计划索引](../plans/README.md) |
| [首页 3D 房间布局规范](homepage/cyberpunk-homepage-room-layout.md) | 三视图原型与家具空间关系基准 | 🔄 进行中 |

### 基础设施

| 文档 | 说明 | 状态 |
|------|------|------|
| [配置化 RBAC](infra/rbac-config-design.md) | 角色权限配置化 + 统一接口注册表 + MCP 自动注册 | ✅ 已实施 |
| [MCP OAuth 2.0](infra/mcp-oauth-design.md) | MCP 服务认证 | ✅ 已实施 |
| [开放平台 OAuth 集成](infra/open-platform-oauth-integration.md) | 第三方应用 OAuth 接入 | ✅ 已实施 |
| [SEO 收录与 AdSense 内容质量策略](infra/seo-indexing.md) | 文章人工收录开关、聚合页阈值、sitemap、缓存与广告排除 | ✅ 已实施 |
| [后台任务队列系统](infra/task-queue.md) | 通用 TaskQueue、业务适配器、图片生成队列监控与重试 | ✅ 已实施 |
| [性能优化计划](infra/performance-optimization-plan.md) | 性能优化实施记录 | ✅ 已完成 |

## 📋 归档文档

- [RAG 系统重构](archive/rag-system-refactor.md) - 向量化系统重构记录 (已完成)
- [LangChain/LangGraph 迁移](archive/chat-langchain-migration.md) - 聊天系统迁移至 LangGraph
- [管理后台移动端适配](archive/admin-mobile-ux.md) - 响应式 Sider/Drawer 切换
- [Prisma 7 升级](archive/prisma-7-upgrade.md) - Prisma 7.8.0、MariaDB adapter 与 multi-file schema 升级

## 📝 文档状态

| 状态 | 说明 |
|------|------|
| ✅ 已实施 | 功能已实现并上线 |
| 🔄 进行中 | 正在开发中 |
| 📋 计划中 | 已规划，待开发 |
| 📦 已归档 | 已完成并归档 |

## 🔗 相关资源

- [开发规范](../rules/) - 项目开发规范
- [技术参考](../reference/) - 技术文档索引
- [计划文档](../plans/) - 开发计划

---

**最后更新**: 2026-08-16
