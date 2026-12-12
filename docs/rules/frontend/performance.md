# 性能和 SEO

[返回规范索引](../frontend.md)

## 性能优化

### 图片优化
```typescript
import Image from 'next/image'

<Image
  src="/avatar.jpg"
  alt="头像"
  width={100}
  height={100}
  priority // 首屏图片使用 priority
/>
```

#### 腾讯云 CDN 图片压缩规范 ⚠️ IMPORTANT

项目使用 **腾讯云数据万象图片处理** 对 CDN 图片进行按比例/尺寸压缩，文档参考：
[`https://cloud.tencent.com/document/product/460/46823`](https://cloud.tencent.com/document/product/460/46823)。

统一使用 `src/lib/image.ts` 中的工具函数：

```typescript
// src/lib/image.ts
const CDN_PREFIX = 'https://static.nnnnzs.cn'

export enum ImageOptimizationType {
  POST_LIST_COVER = 'post_list_cover',     // 文章列表封面（600px 宽）
  POST_CARD_COVER = 'post_card_cover',     // 卡片封面（400px 宽）
  COLLECTION_COVER = 'collection_cover',   // 合集封面（600px 宽）
  SMALL_THUMBNAIL = 'small_thumbnail',     // 小缩略图（200px 宽）
  NONE = 'none',
}

export function optimizeImageUrl(
  url: string | null | undefined,
  type: ImageOptimizationType = ImageOptimizationType.NONE
): string {
  // 仅处理 https://static.nnnnzs.cn 域名的图片
  // 已包含 imageMogr2 参数的 URL 不会重复追加
}
```

**使用规范：**

1. **仅对 CDN 域名生效**
   - 只处理 `https://static.nnnnzs.cn` 开头的图片 URL
   - 其他域名（占位图、第三方图片等）保持原样，不添加任何参数

2. **必须关闭 Next.js 自带优化**
   - 所有使用腾讯云压缩的图片，统一写法：
   ```tsx
   import Image from 'next/image'
   import { optimizeImageUrl, ImageOptimizationType } from '@/lib/image'

   <Image
     src={optimizeImageUrl(post.cover, ImageOptimizationType.POST_LIST_COVER)}
     alt={post.title || ''}
     unoptimized={true}                 // 关键：关闭 Next.js 内置优化，避免与腾讯云冲突
     fill
     sizes="(max-width: 768px) 100vw, 40vw"
     className="object-cover"
   />
   ```

3. **典型场景对应优化类型**
   - 文章列表封面：`ImageOptimizationType.POST_LIST_COVER`
   - 文章卡片封面：`ImageOptimizationType.POST_CARD_COVER`
   - 合集封面：`ImageOptimizationType.COLLECTION_COVER`
   - 小尺寸封面/后台表格缩略图：`ImageOptimizationType.SMALL_THUMBNAIL`

4. **不使用 CDN 压缩的场景**
   - 所有头像（Avatar）图片
   - `Banner` 横幅背景图（使用 `backgroundImage`，并且不做压缩）

### 代码分割
```typescript
import dynamic from 'next/dynamic'

// 懒加载组件
const MarkdownEditor = dynamic(
  () => import('@/components/MarkdownEditor'),
  {
    ssr: false, // 禁用 SSR
    loading: () => <div>加载中...</div>
  }
)
```

### React 优化
```typescript
import { memo, useMemo, useCallback } from 'react'

// 使用 memo 避免不必要的重新渲染
const PostCard = memo(({ post }: { post: Post }) => {
  return <div>{post.title}</div>
})

// 使用 useMemo 缓存计算结果
const processedData = useMemo(() => {
  return data.map(item => processExpensive(item))
}, [data])

// 使用 useCallback 缓存回调函数
const handleClick = useCallback(() => {
  setCount(c => c + 1)
}, [])
```

## SEO 优化

### Metadata
```typescript
// src/app/posts/[id]/page.tsx
import { Metadata } from 'next'

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const post = await getPostById(params.id)

  return {
    title: post.title,
    description: post.description,
    openGraph: {
      title: post.title,
      description: post.description,
      images: [post.cover],
    },
  }
}
```

## 性能优化规范

**重要**：项目性能优化遵循 **Vercel React Best Practices** 规范。

### 使用方式

开发过程中遇到性能相关问题时，使用以下命令：

```bash
/vercel-react-best-practices
```

该 skill 包含 57 条规则，涵盖：
- 消除瀑布请求（CRITICAL）
- 包体积优化（CRITICAL）
- 服务端性能（HIGH）
- 客户端数据获取（MEDIUM-HIGH）
- 重渲染优化（MEDIUM）
- 渲染性能（MEDIUM）
- JavaScript 性能（LOW-MEDIUM）

### 参考文档
- [性能优化计划](../../designs/infra/performance-optimization-plan.md) - 项目实施记录
- [Vercel React Best Practices](https://github.com/vercel/next.js/tree/canary/packages/react-best-practices)

### 已优化的组件
1. `BackToTop` - useCallback + passive 事件监听
2. `PostListItem` - React.memo
3. `CollectionCard` - React.memo
4. `CollectionSelector` - React.memo + useCallback
5. 文章管理页 - resize 节流

## 重要注意事项

### 服务端组件限制
- ❌ 不能使用 `useState`, `useEffect` 等 Hooks
- ❌ 不能使用浏览器 API
- ❌ 不能使用事件监听器

### 客户端组件限制
- ❌ 不能直接访问数据库
- ❌ 不能直接使用 Prisma Client
- ✅ 必须通过 API 路由获取数据

### 常见陷阱
- 避免在客户端组件中使用大型库
- 避免过度使用客户端组件
- 注意 hydration 错误
- 合理使用缓存策略
