type Editable = {
  title: string | null;
  tags: string | string[] | null;
  date: Date | null;
  hide: string | null;
  cover: string | null;
  content: string;
  category: string | null;
  description: string | null;
  layout: string | null;
  seo_indexable: boolean;
  visitors: number | null;
  likes: number | null;
};

export function normalizeTags(tags: Editable['tags'] | undefined) {
  const csv = Array.isArray(tags) ? tags.join(',') : tags;
  return csv?.split(',').map(tag => tag.trim()).filter(Boolean).join(',') || null;
}

/** 只接受可编辑字段。隐藏会撤销收录许可，重新公开时需显式选择收录。 */
export function postChanges(
  previous: Pick<Editable, 'date' | 'hide' | 'content'>,
  data: Partial<Editable>,
  now: Date,
  cover: (date: Date) => string,
) {
  const updateData: Record<string, unknown> = { updated: now };
  for (const field of ['category', 'description', 'layout', 'content', 'hide', 'visitors', 'likes'] as const) {
    if (data[field] !== undefined) updateData[field] = data[field];
  }
  if (data.title) updateData.title = data.title;
  if (data.tags !== undefined) updateData.tags = normalizeTags(data.tags);
  if (data.date) updateData.date = new Date(data.date);
  if (data.cover !== undefined) updateData.cover = data.cover || cover(data.date ?? previous.date ?? now);
  if ((data.hide ?? previous.hide) === '1') updateData.seo_indexable = false;
  else if (data.seo_indexable !== undefined) updateData.seo_indexable = data.seo_indexable;
  return { updateData, hasContentUpdate: data.content !== undefined && data.content !== previous.content };
}
