/**
 * OpenAI LangChain 服务抽象层
 * 使用 LangChain.js 规范，支持从数据库读取配置
 * 配置场景：chat（对话）、ai_text（文本处理）、description（描述生成）
 */

import { ChatOpenAI } from '@langchain/openai';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { StringOutputParser } from '@langchain/core/output_parsers';
import type { Runnable } from '@langchain/core/runnables';
import { RunnableLambda } from '@langchain/core/runnables';
import { getAIConfig, type AIConfigScenario } from './ai-config';

// 导出 LangChain 核心类型和工具，方便其他模块使用
export { ChatPromptTemplate } from '@langchain/core/prompts';
export { StringOutputParser } from '@langchain/core/output_parsers';

/**
 * OpenAI 模型配置接口
 */
export interface AIModelConfig {
  /** 模型名称 */
  model?: string;
  /** 温度参数 */
  temperature?: number;
  /** 最大 token 数 */
  maxTokens?: number;
  /** 对场景配置再施加上限，不提高已有的低额度。 */
  tokenCeiling?: number;
  maxRetries?: number;
  /** 是否启用流式响应 */
  streaming?: boolean;
  /** 透传给 OpenAI 兼容接口的额外模型参数 */
  modelKwargs?: Record<string, unknown>;
  /** 配置场景（用于从数据库读取配置） */
  scenario?: AIConfigScenario;
}

/**
 * 创建 OpenAI 模型实例（从数据库读取配置）
 * @param config 模型配置（会与数据库配置合并）
 * @returns ChatOpenAI 实例
 */
export async function createOpenAIModel(
  config: AIModelConfig = {}
): Promise<ChatOpenAI> {
  const scenario = config.scenario || 'chat';

  // 从数据库读取配置（如果配置缺失会直接抛错）
  const dbConfig = await getAIConfig(scenario);

  // 合并配置：数据库配置作为基础，传入的 config 可以覆盖
  const mergedConfig = {
    model: config.model || dbConfig.model,
    temperature: config.temperature ?? dbConfig.temperature ?? 0.7,
    maxTokens: config.maxTokens ?? dbConfig.max_tokens ?? 2000,
  };

  const { maxTokens } = mergedConfig;
  return new ChatOpenAI({
    apiKey: dbConfig.api_key,
    configuration: {
      baseURL: dbConfig.base_url,
    },
    streaming: config.streaming ?? true,
    model: mergedConfig.model,
    temperature: mergedConfig.temperature,
    maxTokens: config.tokenCeiling
      ? Math.min(maxTokens > 0 ? maxTokens : config.tokenCeiling, config.tokenCeiling)
      : maxTokens,
    ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}),
    modelKwargs: config.modelKwargs,
  });
}

/**
 * 创建 StringOutputParser 实例
 * @returns StringOutputParser 实例
 */
export const createStringOutputParser = (): StringOutputParser => {
  return new StringOutputParser();
};

/** 通用 LCEL 文本流，不输出请求或响应内容到日志。 */
export async function streamFromChain<T extends Record<string, unknown>>(
  chain: Runnable<T, string>,
  input: T,
): Promise<ReadableStream<Uint8Array>> {
  const stream = await chain.stream(input);
  return stream.pipeThrough(new TextEncoderStream());
}

export interface EditorStreamOptions {
  signal: AbortSignal;
  onUsage: (input: number, output: number) => void;
}

/** 编辑器只向客户端发送文本，保留供应商用量供审计，不记录正文。 */
export async function streamEditorText(
  scenario: 'ai_text' | 'description',
  system: string,
  text: string,
  { signal, onUsage }: EditorStreamOptions,
): Promise<ReadableStream<Uint8Array>> {
  signal.throwIfAborted();
  const model = await createOpenAIModel({
    scenario,
    tokenCeiling: scenario === 'description' ? 512 : 2048,
    maxRetries: 0,
  });
  signal.throwIfAborted();
  const chunks = await model.stream([['system', system], ['human', text]], { signal });
  const encoder = new TextEncoder();
  return chunks.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      const usage = chunk.usage_metadata;
      if (usage) onUsage(usage.input_tokens, usage.output_tokens);
      if (chunk.text) controller.enqueue(encoder.encode(chunk.text));
    },
  }), { signal });
}

/**
 * 从消息块中提取文本内容
 * 处理 LangChain 的消息对象，提取文本内容，忽略元数据
 */
const extractTextFromMessage = (message: unknown): string => {
  if (typeof message === 'string') {
    return message;
  }
  
  if (message && typeof message === 'object') {
    // 处理 LangChain 的消息块格式
    // AIMessageChunk 或类似对象
    if ('content' in message) {
      const content = message.content;
      if (typeof content === 'string') {
        return content;
      }
      // 如果 content 是数组（多部分消息），提取文本部分
      if (Array.isArray(content)) {
        return content
          .map((part) => {
            if (typeof part === 'string') return part;
            if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
              return part.text;
            }
            return '';
          })
          .join('');
      }
    }
    
    // 处理 lc_kwargs 格式（LangChain 内部格式）
    if ('lc_kwargs' in message && typeof message.lc_kwargs === 'object') {
      const kwargs = message.lc_kwargs as Record<string, unknown>;
      if (kwargs.content) {
        if (typeof kwargs.content === 'string') {
          return kwargs.content;
        }
        if (Array.isArray(kwargs.content)) {
          return kwargs.content
            .map((part) => {
              if (typeof part === 'string') return part;
              if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
                return part.text;
              }
              return '';
            })
            .join('');
        }
      }
    }
  }
  
  return '';
};

/**
 * 创建文本提取器（用于流式响应）
 * 从模型的消息块中提取文本，忽略元数据
 */
const createTextExtractor = () => {
  return new RunnableLambda({
    func: async (input: unknown) => {
      return extractTextFromMessage(input);
    },
  });
};

/**
 * 创建 OpenAI AI 处理链
 * 使用 LCEL 规范：prompt.pipe(model).pipe(textExtractor)
 * 注意：不使用 StringOutputParser，因为它无法处理包含元数据的流式响应
 * @param prompt ChatPromptTemplate 提示词模板
 * @param config 模型配置（包含 scenario 用于指定配置场景）
 * @returns Promise<Runnable> 链（异步创建）
 */
export async function createAIChain<T extends Record<string, unknown>>(
  prompt: ChatPromptTemplate,
  config: AIModelConfig = {}
): Promise<Runnable<T, string>> {
  const model = await createOpenAIModel(config);
  const textExtractor = createTextExtractor();
  // 使用自定义的文本提取器，而不是 StringOutputParser
  // 这样可以正确处理包含元数据的流式响应
  return prompt.pipe(model).pipe(textExtractor) as Runnable<T, string>;
}
