# AI 与流式响应

[返回规范索引](../backend.md)

## 流式响应规范

### 概述
本项目默认使用**流式响应**处理 AI 相关的 API 请求，提供实时的打字机效果和更好的用户体验。

### AI 服务技术栈（两套独立工具）

本项目使用**两套独立的 AI 工具**，根据不同的模型提供商选择：

#### 1. Anthropic Claude（官方 SDK）
- **位置**：`@/services/ai/anthropic`
- **SDK**：`@anthropic-ai/sdk` 官方 SDK
- **特点**：直接调用，支持中转服务，无需 LangChain 包装
- **使用场景**：所有 Anthropic Claude 模型调用

#### 2. OpenAI（LangChain 包装）
- **位置**：`@/lib/ai.ts`
- **SDK**：`@langchain/openai` + LangChain.js
- **特点**：使用 LangChain LCEL 规范，统一的链式调用接口
- **使用场景**：所有 OpenAI 模型调用

### 工具选择规范

**重要：必须根据模型提供商明确选择使用哪套工具**

#### Anthropic Claude 使用规范

```typescript
// ✅ 正确：使用官方 SDK 工具
import {
  streamAnthropicMessagesWithSystem,
  type AnthropicModelConfig,
} from '@/services/ai/anthropic';

// 调用方式
const stream = await streamAnthropicMessagesWithSystem(
  systemInstruction,  // 系统消息（字符串）
  messages,           // 消息数组 [{ role: 'user' | 'assistant', content: string }]
  config              // AnthropicModelConfig
);
```

**特点**：
- 直接返回 `ReadableStream<Uint8Array>`
- 流式数据是**纯文本**，直接解码即可
- 支持中转服务（通过 baseURL 配置）
- 消息格式：使用 `system` 参数传递系统消息，`messages` 数组传递对话消息

#### OpenAI 使用规范

```typescript
// ✅ 正确：使用 LangChain 工具
import {
  ChatPromptTemplate,
  createAIChain,
  streamFromChain,
  type AIModelConfig,
} from '@/lib/ai';

// 创建提示词模板
const prompt = ChatPromptTemplate.fromMessages([
  ['system', '系统指令'],
  ['human', '{input}'],
]);

// 创建 AI 链（使用 LCEL）
const chain = createAIChain<{ input: string }>(prompt, {
  model: 'gpt-4o-mini',
  temperature: 0.7,
  maxTokens: 2000,
});

// 执行流式响应
const stream = await streamFromChain(chain, { input: '用户输入' });
```

**特点**：
- 使用 LangChain LCEL 规范：`prompt.pipe(model).pipe(outputParser)`
- 返回 `ReadableStream<Uint8Array>`
- 流式数据是**纯文本**，直接解码即可
- 支持提示词模板和链式调用

### 前端解析方案

**重要：两套工具返回的流式数据格式相同，但解析方式需要统一处理**

#### 统一的前端解析方案

```typescript
/**
 * 处理流式响应（适用于 Anthropic 和 OpenAI）
 * @param response Response 对象
 * @param onChunk 每个数据块的回调
 * @param onComplete 完成回调
 */
const handleStreamResponse = async (
  response: Response,
  onChunk: (text: string) => void,
  onComplete?: (fullText: string) => void
) => {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('无法读取响应流');
  }

  const decoder = new TextDecoder('utf-8');
  let fullText = '';

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        onComplete?.(fullText);
        break;
      }

      if (value) {
        // 直接解码为文本（两套工具都返回纯文本）
        const text = decoder.decode(value, { stream: true });
        fullText += text;
        onChunk(text);
      }
    }
  } catch (error) {
    console.error('处理流式响应错误:', error);
    throw error;
  } finally {
    reader.releaseLock();
  }
};
```

#### 使用示例

```typescript
// 调用 Anthropic API
const response = await fetch('/api/ai/description', {
  method: 'POST',
  body: JSON.stringify({ content: '文章内容' }),
});

// 使用统一的解析方案
await handleStreamResponse(
  response,
  (chunk) => {
    // 实时更新显示
    setContent((prev) => prev + chunk);
  },
  (fullText) => {
    // 完成处理
    console.log('完整内容:', fullText);
  }
);
```

**注意**：
- 两套工具返回的都是 `ReadableStream<Uint8Array>`
- 流式数据都是**纯文本**，使用 `TextDecoder` 直接解码
- 不需要区分是哪个工具返回的，统一使用相同的解析方案
- HTTP 响应头都是 `text/plain; charset=utf-8` 或 `text/event-stream; charset=utf-8`

### 流式响应原则
1. **默认使用流式**：所有 AI 处理相关的 API 都应该使用流式响应
2. **移除非流式代码**：删除冗余的非流式处理逻辑，减少代码复杂度
3. **统一接口**：客户端调用方式保持一致，无需关心是否流式

### 服务层实现

#### Anthropic 服务实现示例

```typescript
// src/services/ai/text/index.ts - AI文本处理服务（使用 Anthropic）
import {
  streamAnthropicMessagesWithSystem,
  type AnthropicModelConfig,
} from '../anthropic';
import { AI_PROMPTS, type AIProcessParams, type AIActionType } from '@/lib/ai-text';

/**
 * AI文本处理（流式）
 * @param params 处理参数
 * @returns ReadableStream 流式响应
 */
export const processAITextStream = async (
  params: AIProcessParams
): Promise<ReadableStream> => {
  const { text, action, context } = params;

  // 输入验证
  if (!text || text.trim().length === 0) {
    throw new Error('文本内容不能为空');
  }

  if (text.length > 5000) {
    throw new Error('文本长度超过限制（5000字符）');
  }

  // 获取指令
  const instruction = AI_PROMPTS[action];

  // 构建系统指令
  const systemInstruction = `请使用中文回复。

${instruction}`;

  // 构建用户消息
  let userContent = '';
  if (context) {
    userContent = `上下文信息：${context}\n\n需要处理的文本：${text}`;
  } else {
    userContent = text;
  }

  const messages = [
    {
      role: 'user' as const,
      content: userContent,
    },
  ];

  // 使用 Anthropic 官方 SDK
  return streamAnthropicMessagesWithSystem(
    systemInstruction,
    messages,
    {
      model: 'claude-haiku-4-5-20251001',
      temperature: 0.7,
      maxTokens: 2000,
    }
  );
};
```

#### OpenAI 服务实现示例

```typescript
// src/app/api/chat/route.ts - OpenAI LangChain 调用示例
// 注意：实际聊天 API 使用 ReAct Agent（详见 designs/chat/rag-chat.md）
import {
  ChatPromptTemplate,
  createAIChain,
  streamFromChain,
  type AIModelConfig,
} from '@/lib/ai';

// 创建提示词模板
const prompt = ChatPromptTemplate.fromMessages([
  ['system', systemInstruction],
  ['human', userTemplate],
]);

// 创建 AI 链（使用 LCEL）
const chain = createAIChain<{ message: string }>(prompt, {
  model: 'gpt-4o-mini',
  temperature: 0.7,
  maxTokens: 2000,
});

// 执行流式响应
const stream = await streamFromChain(chain, { message });
```

#### 工具函数说明

**注意**：`src/services/ai/utils/prompt.ts` 中的工具函数主要用于 OpenAI 的 LangChain 提示词模板创建。对于 Anthropic，直接使用字符串构建系统指令和消息即可。

```typescript
// src/services/ai/utils/prompt.ts - 提示词工具函数（主要用于 OpenAI）
import { ChatPromptTemplate } from '@/lib/ai';

// 这些函数返回 ChatPromptTemplate，用于 OpenAI 的 LangChain 链
export const createBasePrompt = (
  systemInstruction: string,
  userTemplate: string
): ChatPromptTemplate => {
  return ChatPromptTemplate.fromMessages([
    ['system', systemInstruction],
    ['human', userTemplate],
  ]);
};
```

**Anthropic 不需要这些工具函数**，直接构建字符串即可：

```typescript
// ✅ Anthropic 方式：直接使用字符串
const systemInstruction = `请使用中文回复。

你是一个AI助手。`;
const messages = [{ role: 'user' as const, content: '用户输入' }];
```

### API 路由实现

#### 编辑器 AI 流式接口

`POST /api/ai/process` 和 `POST /api/ai/generate/description` 统一经过 `handleEditorRequest`。请求须具备 `content:edit`，未登录返回 401，权限不足或浏览器来源不符返回 403。生产环境使用站点配置校验 Origin，不开放跨域。入口代理须覆盖真实 IP 请求头，无法识别的地址共用一个 IP 额度。

| 限制 | 文本处理 | 生成描述 |
|---|---|---|
| 正文 | 5 至 5000 字符，上下文最多 5000 字符 | 1 至 24000 字符 |
| 输出上限 | 2048 Token | 512 Token |

请求体最多 96 KiB。按用户输入的 UTF-8 字节数除以 3 向上取整估算，最多 16000 Token。模型场景配置中的更低输出上限优先。

两接口共用 Redis 额度。每用户 60 秒内最多 10 次、每 IP 60 秒内最多 30 次、每用户 24 小时内最多 100 次，各窗口从首次获准请求起算。同时生成最多每用户 2 个、全站 8 个。超限返回 429。Redis 额度检查失败或同场景在 60 秒窗口内累计 5 次上游失败时返回 503，故障计数到期后恢复。

模型调用限时 60 秒，覆盖建流和流式输出。建流超时返回 504，已开始的响应中断输出。取消请求会终止生成并释放并发名额。`ai.editor` 日志记录用户、场景、结果、耗时和 Token 用量，供应商未提供用量时标记估算值。日志不包含正文或凭据。

### 客户端调用

#### 统一的流式处理客户端

**重要**：两套工具返回的流式数据格式相同，前端使用统一的解析方案。

```typescript
// src/components/AITextProcessor/ProcessingModal.tsx
const processText = useCallback(async () => {
  setIsLoading(true);
  setError(null);
  setStreamText('');

  try {
    // 调用流式 API（无论是 Anthropic 还是 OpenAI）
    const response = await callAIAPI({
      text: originalText,
      action: action,
    });

    // 统一的流式响应解析（适用于两套工具）
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('无法读取响应流');
    }

    const decoder = new TextDecoder('utf-8');
    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      // 直接解码为文本（两套工具都返回纯文本）
      const chunk = decoder.decode(value, { stream: true });
      fullText += chunk;
      setStreamText(fullText); // 实时更新显示
    }

    setResult(fullText);
    setIsLoading(false);
  } catch (error) {
    setError(error instanceof Error ? error.message : '处理失败');
    setIsLoading(false);
  }
}, [originalText, action]);
```

**关键点**：
- 两套工具返回的都是 `ReadableStream<Uint8Array>`
- 流式数据都是**纯文本**，使用 `TextDecoder` 直接解码
- **不需要区分**是哪个工具返回的，统一使用相同的解析方案
- HTTP 响应头都是 `text/plain; charset=utf-8` 或 `text/event-stream; charset=utf-8`

### 客户端工具函数

```typescript
// src/services/ai-text.ts
/**
 * 调用AI处理API（流式）
 * @param params 处理参数
 * @returns Response 对象用于流式读取
 */
export const callAIAPI = async (
  params: AIProcessParams
): Promise<Response> => {
  const response = await fetch('/api/ai/process', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params), // 不需要 stream 参数
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response; // 直接返回 Response 用于流式读取
};
```

### 流式处理工具

```typescript
// src/lib/stream.ts
/**
 * 处理流式响应
 */
export const processStreamResponse = async (
  response: Response,
  options: StreamProcessOptions
): Promise<string> => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let accumulatedText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    accumulatedText += chunk;
    options.onChunk?.(chunk);
  }

  options.onComplete?.(accumulatedText);
  return accumulatedText;
};
```

### 优势

1. **实时反馈**：用户可以立即看到 AI 生成的内容
2. **更好的 UX**：打字机效果提供更好的用户体验
3. **代码简化**：移除非流式逻辑，减少代码复杂度
4. **统一接口**：所有 AI 处理都使用相同的模式

### 工具选择决策树

**如何选择使用哪套工具？**

```
需要调用 AI 模型
├── 模型提供商是 Anthropic Claude？
│   └── 是 → 使用 @/services/ai/anthropic（官方SDK）
│       └── 支持中转服务，直接调用
│
└── 模型提供商是 OpenAI？
    └── 是 → 使用 @/lib/ai（LangChain 包装）
        └── 使用 LCEL 链式调用
```

**明确指定工具的使用方式**：

1. **Anthropic 场景**：
   - 文章描述生成 → 使用 `@/services/ai/anthropic`
   - AI 文本处理 → 使用 `@/services/ai/anthropic`
   - 需要支持中转服务 → 使用 `@/services/ai/anthropic`

2. **OpenAI 场景**：
   - 聊天对话（知识库检索） → 使用 `@/lib/ai`（LangChain）
   - 需要 LCEL 链式调用 → 使用 `@/lib/ai`（LangChain）

### 注意事项

- **工具选择**：必须根据模型提供商明确选择工具，不要混用
- **流式响应**：所有 AI 相关 API 必须支持流式响应
- **统一格式**：两套工具返回的流式数据格式相同，前端使用统一解析方案
- **HTTP 头**：流式响应需要设置正确的 HTTP 头（`Cache-Control: no-cache`）
- **错误处理**：错误信息也应该通过流式返回，避免客户端等待超时
- **中转服务**：Anthropic 使用官方 SDK 可以支持中转服务，LangChain 包装可能不支持
