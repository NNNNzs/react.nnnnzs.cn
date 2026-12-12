# 缓存策略

[返回规范索引](../backend.md)

## 缓存策略

### Redis 缓存
```typescript
import { getRedis } from '@/lib/redis'

/**
 * 获取用户信息（带缓存）
 */
export async function getUserInfo(userId: string) {
  const redis = await getRedis()
  const cacheKey = `user:${userId}`

  // 1. 尝试从缓存获取
  const cached = await redis.get(cacheKey)
  if (cached) return JSON.parse(cached)

  // 2. 从数据库查询
  const prisma = await getPrisma()
  const user = await prisma.tbUser.findUnique({ where: { id: userId } })
  if (!user) return null

  // 3. 写入缓存（24小时过期）
  await redis.setex(cacheKey, 86400, JSON.stringify(user))

  return user
}
```
