type Article = {
  content: string;
  title: string | null;
  hide: string | null;
  is_delete: number;
  rag_status: string | null;
};

export type EmbedAction = 'metadata' | 'rebuild';

export function postEmbeddingAction(before: Article, after: Article): EmbedAction | null {
  if (after.is_delete !== 0) return null;
  if (before.content !== after.content) return 'rebuild';
  if (before.title === after.title && before.hide === after.hide) return null;
  // 上次未成功的文章可能只留下部分向量，不能靠更新元数据标记为完成。
  return before.rag_status === 'completed' ? 'metadata' : 'rebuild';
}

export function mergeEmbeddingActions(a?: EmbedAction, b?: EmbedAction): EmbedAction {
  return a === 'metadata' && b === 'metadata' ? 'metadata' : 'rebuild';
}

export async function syncEmbedding(
  action: EmbedAction | undefined,
  updateMetadata: () => Promise<boolean>,
  rebuild: () => Promise<unknown>,
) {
  if (action === 'metadata' && await updateMetadata()) return;
  await rebuild();
}
