/**
 * 文章描述生成服务
 * 使用 OpenAI + LangChain，从数据库读取配置
 */

import { streamEditorText, type EditorStreamOptions } from '@/lib/ai';
import { loadActivePrompt } from '@/services/ai-template';

const ARTICLE_DESCRIPTION_PROMPT_SLUG = 'blog-post-description';

async function loadArticleDescriptionPrompt() {
  const result = await loadActivePrompt({
    slug: ARTICLE_DESCRIPTION_PROMPT_SLUG,
    policy: {
      allowedScopes: ['content'],
      allowedSlugs: [ARTICLE_DESCRIPTION_PROMPT_SLUG],
    },
  });

  if (!result.version.content.trim()) {
    throw new Error('文章导语 Prompt 模板为空');
  }

  return result.version.content;
}

/**
 * 生成文章描述（流式）
 * @param content 文章内容
 * @returns ReadableStream 流式响应
 */
export const generDescriptionStream = async (
  content: string,
  options: EditorStreamOptions,
): Promise<ReadableStream<Uint8Array>> => {
  const systemInstruction = await loadArticleDescriptionPrompt();

  return streamEditorText('description', systemInstruction, content, options);
};
