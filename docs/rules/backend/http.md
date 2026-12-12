# 路由、响应与校验

[返回规范索引](../backend.md)

## API 路由规范

### 路由结构
- 位置：`src/app/api/` 目录
- 文件名：`route.ts`
- HTTP 方法：GET, POST, PUT, DELETE, PATCH

```typescript
/**
 * 用户信息API
 * GET /api/user/info
 */
import { NextRequest, NextResponse } from 'next/server'
import { getUserFromToken } from '@/lib/auth'
import { successResponse, errorResponse } from '@/dto/response.dto'

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromToken(request)
    if (!user) {
      return NextResponse.json(errorResponse('未登录'), { status: 401 })
    }

    const userInfo = await getUserInfo(user.id)
    return NextResponse.json(successResponse(userInfo, '获取成功'))
  } catch (error) {
    console.error('获取用户信息失败:', error)
    return NextResponse.json(
      errorResponse('获取用户信息失败'),
      { status: 500 }
    )
  }
}
```

### 动态路由参数
```typescript
interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { id } = await params
  // 处理逻辑
}
```

## 响应格式规范

### 统一响应格式
```typescript
// src/dto/response.dto.ts
export interface ApiResponse<T = unknown> {
  status: boolean      // true: 成功, false: 失败
  message: string      // 提示信息
  data: T | null       // 响应数据
}

export function successResponse<T>(data: T, message = '操作成功'): ApiResponse<T> {
  return { status: true, message, data }
}

export function errorResponse(message = '操作失败', data: unknown = null): ApiResponse {
  return { status: false, message, data }
}
```

### API 错误响应规范
**所有 API 路由必须使用统一的 errorResponse DTO**，禁止手动构建响应对象：

```typescript
// ✅ 正确：使用 errorResponse DTO
import { successResponse, errorResponse } from '@/dto/response.dto';

export async function POST(request: NextRequest) {
  if (!identifier) {
    return NextResponse.json(errorResponse('identifier 参数缺失'), { status: 400 });
  }

  if (!canLikeThis) {
    return NextResponse.json(errorResponse('您已经点过赞了'), { status: 429 });
  }

  return NextResponse.json(successResponse({ message: '操作成功' }));
}

// ❌ 错误：手动构建响应对象
export async function POST(request: NextRequest) {
  if (!identifier) {
    return NextResponse.json({
      status: false,
      message: 'identifier 参数缺失',
    }, { status: 400 });
  }
}
```

### HTTP 状态码
- **200**: 成功
- **201**: 创建成功
- **400**: 请求参数错误
- **401**: 未授权/未登录
- **403**: 无权限
- **404**: 资源不存在
- **429**: 请求过于频繁（防刷限制）
- **500**: 服务器错误

### CDN 缓存与用户态 API

部署在 CDN 或反向代理之后时，用户态、权限态、管理后台、聊天记录、Token/OAuth、实时状态等接口必须显式禁止缓存。

**后端响应要求：**
- 返回用户私有数据、权限过滤数据、会随操作立即变化的数据时，响应头必须包含 `Cache-Control: no-store`。
- 兼容旧代理时同时加 `Pragma: no-cache`。
- 不要依赖“接口需要 Cookie/Authorization 就不会被缓存”的假设，CDN 配置或中间层规则可能仍然缓存 GET 响应。

```typescript
return NextResponse.json(successResponse(data), {
  headers: {
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
  },
})
```

**适用场景示例：**
- 管理后台列表和详情接口
- 聊天会话、聊天记录、消息详情
- 登录态用户信息、权限菜单、个人配置
- 删除、更新后需要立即刷新验证的数据

公共内容接口（文章详情、标签、合集、站点元数据等）只有在明确可公开缓存并具备 revalidate/清理机制时，才允许设置 `public`、`s-maxage` 或 `force-cache`。

## 数据验证

### 使用 Zod 验证
```typescript
import { z } from 'zod'

const createPostSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(100, '标题不能超过100个字符'),
  content: z.string().min(1, '内容不能为空'),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  hide: z.enum(['0', '1']).default('0'),
})

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const validatedData = createPostSchema.parse(body)

    const post = await createPost(validatedData)
    return NextResponse.json(successResponse(post, '创建成功'))
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        errorResponse(error.errors[0].message),
        { status: 400 }
      )
    }
    return NextResponse.json(errorResponse('创建失败'), { status: 500 })
  }
}
```

## 错误处理

### 分层错误处理
```typescript
// 业务错误类
export class BusinessError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400
  ) {
    super(message)
    this.name = 'BusinessError'
  }
}

// 服务层抛出错误
export async function createPost(data: PostData) {
  if (!data.title) {
    throw new BusinessError('标题不能为空', 400)
  }

  const existing = await getPostByTitle(data.title)
  if (existing) {
    throw new BusinessError('标题已存在', 409)
  }

  return await prisma.tbPost.create({ data })
}

// API 路由捕获错误
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const post = await createPost(body)
    return NextResponse.json(successResponse(post, '创建成功'))
  } catch (error) {
    if (error instanceof BusinessError) {
      return NextResponse.json(
        errorResponse(error.message),
        { status: error.statusCode }
      )
    }

    console.error('创建文章失败:', error)
    return NextResponse.json(errorResponse('创建文章失败'), { status: 500 })
  }
}
```
