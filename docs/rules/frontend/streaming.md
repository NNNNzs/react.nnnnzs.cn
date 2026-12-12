# AI 流式交互

[返回规范索引](../frontend.md)

## AI 流式响应处理

### 概述
本项目使用流式响应处理 AI 相关的 API 请求。**重要**：无论是 Anthropic 还是 OpenAI，返回的流式数据格式相同，前端使用统一的解析方案。

### 统一的流式响应解析

**关键点**：
- 两套工具（Anthropic 官方 SDK 和 OpenAI LangChain）都返回 `ReadableStream<Uint8Array>`
- 流式数据都是**纯文本**，使用 `TextDecoder` 直接解码
- **不需要区分**是哪个工具返回的，统一使用相同的解析方案

#### 基础流式处理
```typescript
'use client'

import { useState, useCallback } from 'react'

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
  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('无法读取响应流')
  }

  const decoder = new TextDecoder('utf-8')
  let fullText = ''

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) {
        onComplete?.(fullText)
        break
      }

      if (value) {
        // 直接解码为文本（两套工具都返回纯文本）
        const text = decoder.decode(value, { stream: true })
        fullText += text
        onChunk(text)
      }
    }
  } catch (error) {
    console.error('处理流式响应错误:', error)
    throw error
  } finally {
    reader.releaseLock()
  }
}

// 使用示例
const [content, setContent] = useState('')
const [loading, setLoading] = useState(false)

const processText = useCallback(async () => {
  setLoading(true)
  setContent('')

  try {
    const response = await fetch('/api/ai/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '输入文本', action: 'polish' }),
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    // 使用统一的解析方案
    await handleStreamResponse(
      response,
      (chunk) => {
        // 实时更新显示
        setContent((prev) => prev + chunk)
      },
      (fullText) => {
        // 完成处理
        console.log('完整内容:', fullText)
        setLoading(false)
      }
    )
  } catch (error) {
    console.error('处理失败:', error)
    setLoading(false)
  }
}, [])
```

#### SSE 格式流式处理（标准方案）

标准 SSE（`text/event-stream`）流式响应统一使用 `src/lib/sse.ts` 的 `parseSSEStream`，不要在内联复制解析逻辑：

```typescript
import { parseSSEStream, parseSSEData } from '@/lib/sse'

// 后端用 createSSEResponse + encodeSSE 产出多事件流
// 前端用 parseSSEStream 逐帧消费，按 event 分发
await parseSSEStream(
  response,
  (frame) => {
    const data = parseSSEData(frame.data)
    if (frame.event === 'token') onContent((data as { content?: string }).content ?? '')
    else if (frame.event === 'done') onComplete()
  },
  abortController.signal, // 可选，支持中断
)
```

`src/lib/sse.ts` 是站点级公用 SSE 基础设施，`create-agent` 已接入，`chat-agent` 后续迁移复用。新增 SSE 流式接口时优先复用，不要自造解析器。

### 使用场景说明

#### 场景 1：纯文本流式响应（Anthropic 和 OpenAI 通用）
```typescript
// API 返回：纯文本流
// Content-Type: text/plain; charset=utf-8
// 使用：handleStreamResponse（基础方案）
```

#### 场景 2：SSE 格式流式响应（带元数据）
```typescript
// API 返回：SSE 格式
// Content-Type: text/event-stream; charset=utf-8
// 格式：data: {"type": "content", "data": "文本内容"}
// 使用：handleSSEStreamResponse（SSE 方案）
```

### 注意事项

1. **统一解析方案**：两套工具返回的流式数据格式相同，前端不需要区分
2. **错误处理**：确保在 `finally` 中释放 reader，避免资源泄漏
3. **编码格式**：始终使用 `utf-8` 编码解码
4. **流式特性**：使用 `{ stream: true }` 选项确保正确处理多字节字符
5. **性能优化**：实时更新 UI，提供打字机效果，提升用户体验
