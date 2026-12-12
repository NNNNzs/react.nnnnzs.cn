# 路由、组件边界与导航

[返回规范索引](../frontend.md)

## Next.js App Router 约定

### 路由文件
- `page.tsx` - 页面组件
- `layout.tsx` - 布局组件
- `loading.tsx` - 加载状态
- `error.tsx` - 错误处理
- `not-found.tsx` - 404 页面

### 动态路由参数
```typescript
// src/app/[year]/[month]/[date]/[title]/page.tsx
interface PageProps {
  params: Promise<{
    year: string
    month: string
    date: string
    title: string
  }>
}

export default async function PostPage({ params }: PageProps) {
  const { year, month, date, title } = await params
  const path = `/${year}/${month}/${date}/${title}`
  const post = await getPostByPath(path)
  return <div>{post.title}</div>
}
```

## 客户端 vs 服务端组件

### 服务端组件（默认）
- 默认所有组件都是服务端组件
- 可以直接访问数据库和服务端资源
- 不能使用浏览器 API 和 React Hooks
- 适用于数据获取、SEO 优化

```typescript
// 服务端组件示例
export default async function HomePage() {
  const posts = await getPosts() // 直接查询数据库
  return <div>{posts.map(post => <PostCard key={post.id} post={post} />)}</div>
}
```

### 客户端组件
- 必须在文件顶部使用 `'use client'` 指令
- 可以使用 React Hooks 和浏览器 API
- 不能直接访问数据库（需通过 API 路由）
- 适用于交互式 UI、事件监听器

```typescript
// 客户端组件示例
'use client'

import { useState } from 'react'

export default function Header() {
  const [isOpen, setIsOpen] = useState(false)
  return <header onClick={() => setIsOpen(!isOpen)}>...</header>
}
```

### ⚠️ 最小水合组件原则（重要）

**原则：尽量将需要客户端渲染的部分抽离成最小的客户端组件**

这样可以：
- 减少客户端 JavaScript Bundle 大小
- 提升页面加载性能
- 保持更多服务端渲染的优势

```typescript
// ❌ 不好的做法 - 整个页面都是客户端组件
'use client'

import { useState } from 'react'

export default function PostPage({ post }) {
  const [likes, setLikes] = useState(post.likes)

  return (
    <div>
      <h1>{post.title}</h1>
      <div>{post.content}</div>
      <button onClick={() => setLikes(likes + 1)}>
        点赞 ({likes})
      </button>
    </div>
  )
}

// ✅ 好的做法 - 将交互部分抽离为最小客户端组件
// PostPage.tsx - 服务端组件
export default function PostPage({ post }) {
  return (
    <div>
      <h1>{post.title}</h1>
      <div>{post.content}</div>
      <LikeButton initialLikes={post.likes} postId={post.id} />
    </div>
  )
}

// LikeButton.tsx - 最小客户端组件
'use client'

import { useState } from 'react'

export function LikeButton({ initialLikes, postId }) {
  const [likes, setLikes] = useState(initialLikes)

  const handleLike = async () => {
    setLikes(likes + 1)
    await fetch(`/api/post/${postId}/like`, { method: 'POST' })
  }

  return (
    <button onClick={handleLike}>
      点赞 ({likes})
    </button>
  )
}
```

**最佳实践：**
1. 优先使用服务端组件作为页面主体
2. 只在必要时使用 `'use client'`（需要交互、Hooks、浏览器 API）
3. 将交互逻辑封装到独立的小组件中
4. 通过 props 传递数据给客户端组件

### 用户态数据与 CDN 缓存

管理后台、聊天记录、弹窗详情、个人中心、权限菜单等用户态数据不要放在可被 CDN 缓存的 SSR HTML 中作为唯一数据来源。

**客户端获取要求：**
- 弹窗详情、实时状态、删除后刷新列表等交互数据，应在客户端组件中打开时通过 API 获取。
- 对用户态 GET 请求使用 `fetch(url, { cache: 'no-store' })`，避免浏览器、Next.js fetch cache 或中间层复用旧响应。
- 删除、更新成功后重新请求接口，不要只依赖本地列表状态推断服务端结果。

```typescript
const response = await fetch(`/api/chat/sessions/${sessionId}`, {
  cache: 'no-store',
})
```

**排查提示：**
- 如果接口返回成功但刷新页面仍显示旧数据，优先检查接口响应头、客户端 fetch cache、CDN 规则和是否实际请求了 JSON API。
- 服务端也必须配套返回 `Cache-Control: no-store`，前端 `cache: 'no-store'` 不能替代后端响应头。

## 路由和导航

### Link 组件
```typescript
import Link from 'next/link'

// ✅ 正确 - 使用 Next.js Link
<Link href="/posts">文章列表</Link>

// ❌ 错误 - 不要使用 <a> 标签
<a href="/posts">文章列表</a>
```

### useRouter Hook
```typescript
'use client'

import { useRouter } from 'next/navigation'

export default function LoginButton() {
  const router = useRouter()

  const handleLogin = async () => {
    await login()
    router.push('/dashboard')
    router.refresh() // 刷新数据
  }

  return <button onClick={handleLogin}>登录</button>
}
```
