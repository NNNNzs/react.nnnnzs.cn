# 服务与数据库

[返回规范索引](../backend.md)

## 服务层规范

### 文章编辑事务

- HTTP PUT、PATCH 与 MCP 的 `post_update` 统一调用 [editArticle](../../../src/modules/post/application.ts)。入口保留协议校验及认证，服务内复核功能权限和数据范围。
- 合集增删、文章、计数、变更日志和版本共用同一个 Prisma 事务。涉及这些操作的辅助函数须接收事务客户端，禁止在事务中另开数据库连接执行写入。
- 只有事务提交后才调度缓存刷新和向量任务。遵循[文章变更矩阵](../vector-search.md)，回收站内修改不触发公开刷新。
- 文章写入统一从 `@/modules/post` 导入。回滚走共享编辑事务，仅生成一次版本。行锁串行化版本分配，向量任务在事务内登记，见[发布说明](../../designs/vector/queue.md)。

### 服务层组织
- 位置：`src/services/` 目录
- 命名：按业务模块命名（如 `post.ts`, `user.ts`）
- 职责：封装业务逻辑和数据库操作

#### AI 服务目录结构
AI 相关服务统一组织在 `src/services/ai/` 目录下，按功能拆分：

```
src/services/ai/
├── anthropic/        # Anthropic 官方 SDK 工具类
│   ├── client.ts     # 客户端和配置
│   ├── stream.ts     # 流式响应处理
│   └── index.ts      # 统一导出
├── chat-agent/       # Chat Agent 编排服务（LangGraph + DeepSeek think）
├── langgraph-debugger.ts # LangGraph 本地 NDJSON 调试器（开发环境）
├── rag/              # 历史兼容目录 + 旧版 RAG helper
│   ├── langgraph-agent.ts  # 兼容导出，主实现位于 chat-agent/
│   └── index.ts      # Agent 统一导出
├── tools/            # ReAct Agent 工具系统
│   ├── article-tools.ts      # 共享文章 StructuredTool 定义
│   ├── prompt-template-tools.ts # Prompt 查询/加载定义与 scope 策略实例
│   ├── prompt-policy.ts # Chat/Create/Topic Prompt scope 白名单
│   ├── web-tools.ts          # 共享网页 StructuredTool 定义
│   ├── chat-tools.ts         # Chat 能力白名单
│   ├── tool-assembly.ts      # 装配与重复名称检测
│   ├── create-tools/         # 草稿请求级工具 + Create 白名单
│   └── topic-tools/          # 选题请求级工具 + Topic 白名单
├── create-agent/     # 创作助手 Agent（SSE 版，独立于 chat-agent）
│   ├── prompt.ts      # 从 tb_ai_template 加载 system prompt
│   ├── create-agent.ts # LangGraph Agent + SSE 编码
│   └── index.ts       # 导出 createAgentStream
├── text/              # AI文本处理服务（使用 Anthropic）
│   └── index.ts
├── description/       # 文章描述生成服务（使用 Anthropic）
│   └── index.ts
├── utils/            # 共享工具函数（提示词模板创建等，用于 OpenAI）
│   └── prompt.ts
└── index.ts          # 统一导出接口
```

**导入规范**：
```typescript
// ✅ 正确：从统一入口导入服务
import { processAITextStream, generDescriptionStream } from '@/services/ai';

// ✅ 正确：直接导入 Anthropic 工具类（需要直接调用时）
import { streamAnthropicMessagesWithSystem } from '@/services/ai/anthropic';

// ✅ 正确：导入 OpenAI LangChain 工具（需要 OpenAI 时）
import { createAIChain, streamFromChain } from '@/lib/ai';

// ✅ 正确：导入 LangGraph Agent
import { chatAgentStream } from '@/services/ai/chat-agent';

// ✅ 正确：导入 LangChain 格式工具
import { chatTools } from '@/services/ai/tools/chat-tools';

// ❌ 错误：不要混用两套工具
// 不要用 LangChain 调用 Anthropic，不要用官方 SDK 调用 OpenAI
```

**目录职责**：
- `anthropic/` - Anthropic 官方 SDK 工具类，提供直接调用接口
- `chat-agent/` - Chat Agent 主实现，包含 LangGraph 编排、系统提示词注入和 DeepSeek think 流式映射
- `rag/` - 历史兼容目录和旧版 RAG helper；新代码不要从这里接入 Chat Agent
- `tools/` - ReAct Agent 的工具系统，包含自定义格式和 LangChain 格式
- `text/` - AI 文本处理相关功能（使用 Anthropic）
- `description/` - 文章描述生成功能（使用 Anthropic）
- `utils/` - 共享的工具函数（主要用于 OpenAI 的 LangChain 提示词模板）
- `index.ts` - 统一导出所有核心接口，方便其他模块使用

```typescript
// src/services/post.ts
import { getPrisma } from '@/lib/prisma'

/**
 * 获取文章列表
 */
export async function getPostList(params: {
  pageNum?: number
  pageSize?: number
  hide?: string
}) {
  const { pageNum = 1, pageSize = 10, hide = '0' } = params
  const prisma = await getPrisma()

  const where = {
    is_delete: 0,
    ...(hide !== 'all' && { hide }),
  }

  const [record, total] = await Promise.all([
    prisma.tbPost.findMany({
      where,
      orderBy: { date: 'desc' },
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
    }),
    prisma.tbPost.count({ where }),
  ])

  return { record, total, pageNum, pageSize }
}
```

## 性能优化

### 数据库查询优化
```typescript
// ✅ 并行查询
const [posts, count] = await Promise.all([
  prisma.tbPost.findMany({ where }),
  prisma.tbPost.count({ where }),
])

// ✅ 只查询需要的字段
const posts = await prisma.tbPost.findMany({
  select: {
    id: true,
    title: true,
    date: true,
    // 不查询 content 字段
  },
})

// ✅ 使用 include 避免 N+1 查询
const posts = await prisma.tbPost.findMany({
  include: {
    user: true,
  },
})
```

## 数据库集成

### 数据库操作规范
本项目使用 Prisma 作为 ORM，使用 **`prisma db push`** 同步数据库结构。

详细规范请参考：`database.mdc`

#### 常用命令
```bash
# 生成 Prisma Client
pnpm prisma generate

# 查看 Schema
pnpm prisma studio

# 同步数据库结构（开发环境）
pnpm prisma db push

# 从数据库同步 Schema（反向工程）
pnpm prisma db pull
```
