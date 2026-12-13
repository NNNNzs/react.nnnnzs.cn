/**
 * 向量嵌入服务
 * 使用 LangChain OpenAI SDK 调用嵌入模型 API
 * 从数据库读取配置
 */

import { OpenAIEmbeddings } from '@langchain/openai';
import { getAIConfig } from '@/lib/ai-config';

/**
 * Ollama 的 OpenAI-compatible API 位于 /v1。
 * 后台 provider 常会填根地址（如 http://127.0.0.1:11434），这里做一次兼容归一化。
 */
function normalizeEmbeddingBaseUrl(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    const isOllamaDefaultPort = url.port === '11434';
    const isRootPath = url.pathname === '' || url.pathname === '/';

    if (isOllamaDefaultPort && isRootPath) {
      url.pathname = '/v1';
      return url.toString().replace(/\/$/, '');
    }
  } catch {
    // 非标准 URL 交给 OpenAI SDK 继续报错，避免掩盖配置问题。
  }

  return baseUrl;
}

/**
 * 获取嵌入模型实例
 */
async function getEmbeddingModel(signal?: AbortSignal): Promise<OpenAIEmbeddings> {
  // 从数据库读取配置（如果配置缺失会直接抛错）
  const config = await getAIConfig('embedding');

  // 验证 API key 格式（SiliconFlow API key 通常以 sk- 开头）
  if (!config.api_key.startsWith('sk-')) {
    console.warn('⚠️ API key 格式可能不正确，SiliconFlow API key 通常以 "sk-" 开头');
  }

  const configuredDimensions = config.dimensions || 1024;

  return new OpenAIEmbeddings({
    apiKey: config.api_key,
    openAIApiKey: config.api_key, // 同时设置两个参数以确保兼容性
    model: config.model,
    configuration: {
      baseURL: normalizeEmbeddingBaseUrl(config.base_url),
      ...(signal ? {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => {
          signal.throwIfAborted();
          return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal });
        },
      } : {}),
    },
    // 不同供应商对 dimensions 参数的支持不同，由 Provider 模型配置决定是否发送。
    ...(config.send_dimensions !== false ? { dimensions: configuredDimensions } : {}),
  });
}

/**
 * 生成单个文本的向量嵌入
 * 
 * @param text 要嵌入的文本
 * @returns 向量数组（1024 维）
 */
export async function embedText(text: string): Promise<number[]> {
  if (!text || text.trim().length === 0) {
    throw new Error('文本不能为空');
  }

  const embeddings = await getEmbeddingModel();
  const vector = await embeddings.embedQuery(text);

  return vector;
}

/**
 * 批量生成多个文本的向量嵌入
 * 自动分批处理，避免请求体过大（413 错误）
 * 
 * @param texts 要嵌入的文本数组
 * @param batchSize 每批处理的文本数量（默认 50，避免 413 错误）
 * @returns 向量数组（每个文本对应一个 1024 维向量）
 */
export async function embedTexts(
  texts: string[],
  batchSize: number = 50,
  signal?: AbortSignal,
): Promise<number[][]> {
  if (!texts || texts.length === 0) {
    return [];
  }

  signal?.throwIfAborted();
  // 过滤空文本
  const validTexts = texts.filter((text) => text && text.trim().length > 0);
  if (validTexts.length === 0) {
    return [];
  }

  // 分批处理
  const embeddings = await getEmbeddingModel(signal);
  const allVectors: number[][] = [];

  for (let i = 0; i < validTexts.length; i += batchSize) {
    signal?.throwIfAborted();
    const batch = validTexts.slice(i, i + batchSize);

    try {
      const vectors = await embeddings.embedDocuments(batch);
      allVectors.push(...vectors);
    } catch (error) {
      // 检查是否为 413 错误（请求体过大）
      const is413Error =
        error instanceof Error &&
        (error.message.includes('413') ||
          error.message.includes('Request Entity Too Large') ||
          'status' in error && (error as { status: number }).status === 413);

      if (is413Error && batchSize > 10) {
        console.warn(
          `⚠️ 遇到 413 错误，减小批次大小从 ${batchSize} 到 ${Math.max(10, Math.floor(batchSize / 2))} 重试`
        );
        // 递归调用，使用更小的批次大小
        const smallerBatchSize = Math.max(10, Math.floor(batchSize / 2));
        const retryVectors = await embedTexts(batch, smallerBatchSize, signal);
        allVectors.push(...retryVectors);
      } else {
        throw error;
      }
    }
  }

  return allVectors;
}
