# 认证、权限与请求来源

[返回规范索引](../backend.md)

## 认证和授权

### Token 认证

#### 带权限码的接口

使用 `requirePermission(request, code)` 校验登录和功能权限，按返回状态处理错误。涉及具体资源时还要复核 `hasDataPermission`，详见[权限规范](../permission.md)。公开接口按访问策略单独处理。

#### 仅需要认证的接口

**推荐方式**：使用 `withAuth` 中间件可以简化认证逻辑，同时支持普通Token和长期Token。

```typescript
// src/app/api/example/protected/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/long-term-token-auth';
import { successResponse } from '@/dto/response.dto';

/**
 * GET /api/example/protected - 需要认证的API示例
 * 支持两种认证方式：
 * 1. 普通Token: Authorization: Bearer <token> (7天有效期)
 * 2. 长期Token: Authorization: Bearer <LTK_xxx> (30天或永久)
 */
export const GET = withAuth(async (userId, request) => {
  // 在这里处理业务逻辑，userId是已验证的用户ID
  // 可以访问 userId 来获取用户特定的数据

  return NextResponse.json(
    successResponse({
      message: '认证成功！',
      userId,
      timestamp: new Date().toISOString(),
      data: {
        note: '这是一个受保护的API示例',
        supportedAuth: ['regular token', 'long-term token'],
      },
    })
  );
});

/**
 * POST /api/example/protected - 需要认证的POST示例
 */
export const POST = withAuth(async (userId, request) => {
  try {
    const body = await request.json();

    // 处理业务逻辑
    // userId 是已验证的用户ID

    return NextResponse.json(
      successResponse({
        message: '数据处理成功！',
        userId,
        receivedData: body,
        timestamp: new Date().toISOString(),
      })
    );
  } catch (error) {
    // 如果JSON解析失败
    return NextResponse.json(
      successResponse({
        message: '处理成功（无请求体数据）',
        userId,
        timestamp: new Date().toISOString(),
      })
    );
  }
});
```

**withAuth 中间件的特点**：
- ✅ 自动处理认证逻辑，减少重复代码
- ✅ 同时支持普通Token和长期Token（以 `LTK_` 开头）
- ✅ 自动返回 401 未授权错误
- ✅ 处理函数自动接收已验证的 `userId` 参数
- ✅ 统一错误处理

**使用场景**：
- 需要认证的API端点
- 同时支持短期和长期Token的场景
- 简化认证代码，提高可维护性

## 安全规范

### 密码安全
```typescript
import bcrypt from 'bcryptjs'

// 密码加密
const hashedPassword = await bcrypt.hash(password, 10)

// 密码验证
const isValid = await bcrypt.compare(password, hashedPassword)
```

### 敏感信息保护
```typescript
// ✅ 不返回敏感字段
const user = await prisma.tbUser.findUnique({
  where: { id },
  select: {
    id: true,
    nickname: true,
    avatar: true,
    // 不返回 password 字段
  },
})

```

## IP 地址获取规范

### 概述
项目提供统一的客户端 IP 地址获取工具，支持多种代理和 CDN 环境。

### IP 获取工具
**位置**：`src/lib/ip.ts`

```typescript
import { getClientIp } from '@/lib/ip';

// 在 API 路由中使用
export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  // 使用 IP 进行防刷、限流等操作
}
```

### 支持的代理头部
按优先级依次检查：
1. `x-forwarded-for` - 代理服务器（取第一个 IP）
2. `x-real-ip` - Nginx 等
3. `cf-connecting-ip` - Cloudflare

### IP 格式验证
工具会自动验证 IP 格式（IPv4/IPv6），无效的 IP 会被跳过。

### 环境差异处理
- **开发环境**：无法获取 IP 时返回 `127.0.0.1` 并记录警告日志
- **生产环境**：无法获取 IP 时抛出错误

```typescript
// 开发环境警告
⚠️ 无法获取客户端 IP，使用开发环境固定值。生产环境请确保配置正确的代理头部。

// 生产环境错误
Error: 无法获取客户端真实 IP 地址，请检查代理服务器配置（x-forwarded-for、x-real-ip 或 cf-connecting-ip）
```

### 使用场景
- IP 防刷（点赞、投票等）
- 访问限流
- 地理位置分析
- 安全审计

### 防刷实现示例
```typescript
import { getClientIp } from '@/lib/ip';
import { getRedisClient } from '@/lib/redis';

export async function canLike(targetType: string, targetId: number, request: NextRequest) {
  const ip = getClientIp(request);
  const redis = getRedisClient();
  const cacheKey = `like:${targetType}:${targetId}:${ip}`;

  // 检查缓存
  const cached = await redis.get(cacheKey);
  if (cached) return false;

  // 检查数据库
  const existing = await prisma.tbLikeRecord.findFirst({
    where: {
      target_type: targetType,
      target_id: targetId,
      ip_address: ip,
      created_at: { gte: timeLimit }
    }
  });

  return !existing;
}
```

### 注意事项
1. **代理配置**：确保反向代理正确传递 IP 头部
2. **IP 伪造**：`x-forwarded-for` 可被伪造，不应作为唯一安全依据
3. **IPv6 支持**：工具自动支持 IPv6 地址格式
4. **缓存策略**：建议使用 Redis 缓存减少数据库查询
