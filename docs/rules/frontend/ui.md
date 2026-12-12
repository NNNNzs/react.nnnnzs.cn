# UI、状态和数据获取

[返回规范索引](../frontend.md)

## UI 组件库使用

### Ant Design 规范

**重要：项目使用 Ant Design 6.1.1 版本**

#### 版本信息
- **antd**: `6.1.1`（固定版本，不要使用其他版本）
- **@ant-design/icons**: `^6.1.0`
- **@ant-design/nextjs-registry**: `^1.3.0`

#### API 变更注意事项（Ant Design 6.x）

**⚠️ 重要：Ant Design 6.x 有 API 变更，必须使用新 API**

1. **必读手册**：使用或修改 Ant Design 组件前，先查阅 [Ant Design v6 迁移手册](../antd-v6-migration.md)。
2. **官方参考**：本文未覆盖的组件 API，继续查阅 [Ant Design 6.x 迁移指南](https://ant.design/docs/react/migration-v6-cn) 和组件官方文档。
3. **扫描命令**：迁移后运行 `pnpm dlx @ant-design/cli --version 6.1.1 --lang zh --format markdown lint --only deprecated src`，确保没有 deprecated warning。
4. **更新规范**：如果遇到新的错误 API 并完成修正，必须把新旧写法补充到 [Ant Design v6 迁移手册](../antd-v6-migration.md)。


#### 基础使用规范
- 使用 `ConfigProvider` 全局配置
- 中文语言包：`zhCN`
- 按需导入组件

```typescript
import { Button, Form, Input, message } from 'antd'

// 表单使用示例
const LoginForm = () => {
  const [form] = Form.useForm()

  const onFinish = async (values: LoginFormValues) => {
    try {
      await login(values)
      message.success('登录成功')
    } catch (error) {
      message.error('登录失败')
    }
  }

  return (
    <Form form={form} onFinish={onFinish}>
      <Form.Item name="account" rules={[{ required: true, message: '请输入账号' }]}>
        <Input placeholder="请输入账号" />
      </Form.Item>
      <Form.Item>
        <Button color="primary" variant="solid" htmlType="submit">登录</Button>
      </Form.Item>
    </Form>
  )
}
```

### Tailwind CSS 规范
- 优先使用 Tailwind 工具类处理布局、间距、颜色
- 复杂自定义样式使用 CSS Modules
- 使用断点实现响应式：`sm` (640px), `md` (768px), `lg` (1024px), `xl` (1280px), `2xl` (1536px)

```typescript
// 响应式示例
<div className="
  w-full md:w-1/2 lg:w-1/3
  px-4 md:px-6
  bg-white dark:bg-slate-800
  text-slate-900 dark:text-white
">
  内容
</div>
```

## 状态管理

### Context API
```typescript
// src/contexts/AuthContext.tsx
'use client'

import { createContext, useContext, useState } from 'react'
import type { User } from '@/types'

interface AuthContextType {
  user: User | null
  login: (account: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  // 实现认证逻辑
  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
```

## 数据获取

### 服务端数据获取
```typescript
// src/app/posts/page.tsx
import { getPosts } from '@/services/post'

export default async function PostsPage() {
  const posts = await getPosts()
  return <div>{posts.map(post => <PostCard key={post.id} post={post} />)}</div>
}
```

### 客户端数据获取
```typescript
'use client'

import { useState, useEffect } from 'react'
import axios from 'axios'

export default function PostList() {
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchPosts = async () => {
      try {
        const response = await axios.get('/api/post/list')
        if (response.data.status) {
          setPosts(response.data.data.record)
        }
      } catch (error) {
        console.error('获取文章列表失败:', error)
      } finally {
        setLoading(false)
      }
    }
    fetchPosts()
  }, [])

  if (loading) return <div>加载中...</div>
  return <div>{posts.map(post => <PostCard key={post.id} post={post} />)}</div>
}
```

## 错误处理

### 全局错误边界
```typescript
// src/app/error.tsx
'use client'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen">
      <h2>出错了!</h2>
      <p>{error.message}</p>
      <button onClick={() => reset()}>重试</button>
    </div>
  )
}
```
