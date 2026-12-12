import type { Prisma } from '@/generated/prisma-client/client';

export async function resolveCollections(tx: Prisma.TransactionClient, raw = '') {
  const ids = new Set<number>();
  for (const token of raw.split(',').map(value => value.trim()).filter(Boolean)) {
    const id = Number(token);
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
    else {
      const collection = await tx.tbCollection.findFirst({
        where: { slug: token, status: 1, is_delete: 0 }, select: { id: true },
      });
      if (collection) ids.add(collection.id);
    }
  }
  return ids;
}
