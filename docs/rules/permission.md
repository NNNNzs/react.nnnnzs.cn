# 权限系统开发规范

> **本文档定位**: 开发者操作手册 - 说明如何正确实现权限检查
>
> 本规范定义了项目中所有 API 的权限验证标准，所有开发人员必须严格遵守。
>
> **RBAC 设计文档**: [RBAC 可配置权限设计](../designs/infra/rbac-config-design.md)

## 核心原则

### 1. 多层防护原则

权限检查必须在多个层面实现，确保没有任何单点故障：

```
Layer 1: 前端 UI 控制（用户体验）
   ├─ 动态菜单生成（基于权限码）
   ├─ 按钮显隐控制
   └─ 路由访问拦截
   ↓
Layer 2: API 权限验证（核心防护）✅ 必须实现
   ├─ 身份验证（Token）
   ├─ 功能权限检查（权限码）
   ├─ 数据权限检查（data_scope: self/all）
   └─ 操作类型检查
   ↓
Layer 3: 服务层过滤（最后一道防线）
   ├─ 查询条件过滤
   └─ 数据返回控制
```

**关键原则**：前端控制只负责用户体验，真正的权限验证必须在 API 层完成。

### 2. 防御性编程原则

- ✅ **永远不信任客户端请求**：角色、用户ID等必须从服务端 Token 中验证
- ✅ **默认拒绝**：除非明确授权，否则拒绝访问
- ✅ **最小权限**：用户只能访问其职责范围内的最小权限集合
- ❌ **不信任前端隐藏**：前端隐藏的功能不代表有权限保护

## 权限模型

### 数据库表结构

| 表名 | 说明 |
|------|------|
| `tb_role` | 角色表 |
| `tb_permission` | 权限码表 |
| `tb_role_permission` | 角色-权限关联（含 data_scope） |
| `tb_user_role` | 用户-角色关联 |
| `tb_api_registry` | API 接口注册表 |

### 权限码规范

权限码格式：`{module}:{action}`。

权限码的后台配置源是 `tb_permission`：权限管理页、角色授权弹窗、模块筛选、权限名称、类型、状态和排序都从数据库读取。`src/constants/permissions.ts` 只保留代码编译期引用的字符串常量，用于 `requirePermission`、`hasDataPermission` 和 `ApiDescriptor.permissionCode`，避免魔法字符串；它不维护后台展示配置、权限全集或模块分组。

| 模块 | 权限码 | 说明 |
|------|--------|------|
| **文章** | `post:view` | 查看文章 |
| | `post:create` | 创建文章 |
| | `post:edit` | 编辑文章 |
| | `post:delete` | 删除文章 |
| | `post:restore` | 恢复文章 |
| | `post:hide` | 隐藏文章 |
| | `post:view_deleted` | 查看回收站 |
| **评论** | `comment:manage` | 管理评论 |
| **合集** | `collection:view` | 查看合集 |
| | `collection:create` | 创建合集 |
| | `collection:edit` | 编辑合集 |
| | `collection:delete` | 删除合集 |
| **配置** | `config:view` | 查看配置 |
| | `config:edit` | 修改配置 |
| **用户** | `user:view` | 查看用户 |
| | `user:manage` | 管理用户 |
| | `user:role:assign` | 分配角色 |
| **工具** | `queue:view` | 队列监控 |
| | `vector:view` | 向量检索 |
| | `tts:view` | 语音合成 |
| | `image:view` | AI 图片生成/编辑/识图 |
| | `file:upload` | 文件上传 |
| **访问统计** | `analytics:view` | 访问统计看板，仅允许 `all` 范围 |
| **数字人审批** | `persona-approval:manage` | 管理共享审批，须手动授予 `all`；审批 MCP 仅接受现有账号 LTK |
| **聊天记录** | `chat:log:view` | 查看聊天记录 |
| | `chat:log:delete` | 删除聊天记录 |
| **内容创作** | `content:view` | 查看创作中台 |
| | `content:create` | 创建内容 |
| | `content:edit` | 编辑内容 |
| | `content:delete` | 删除内容 |

### 数据权限（data_scope）

每个角色-权限关联都有 `data_scope` 字段：

| 值 | 说明 | 示例 |
|----|------|------|
| `all` | 可操作所有数据 | 管理员编辑所有文章 |
| `self` | 仅可操作自己的数据 | 普通用户编辑自己的文章 |

角色授权的真实来源是 `tb_role_permission`。角色管理页展示某个角色已绑定的权限和数据范围，保存时全量替换该角色在 `tb_role_permission` 中的记录；未绑定的权限即使存在于 `tb_permission`，也不代表角色拥有该权限。

### 内置角色

| 角色 | 说明 | 默认权限 |
|------|------|----------|
| `admin` | 管理员 | 数据库配置，但必须保留 user:view/manage/role:assign，data_scope=all |
| `user` | 普通用户 | 数据库配置；作为新注册用户的默认角色 |

> 内置角色不可改编码、删除或停用。匿名访客不是数据库角色；所有登录用户必须至少拥有一个启用角色。

## API 权限实现标准

### 推荐方式：requirePermission（一步到位）

```typescript
import { requirePermission } from '@/lib/permission';
import { COLLECTION_CREATE } from '@/constants/permissions';

export async function POST(request: NextRequest) {
  // 一步完成身份验证 + 功能权限检查
  const check = await requirePermission(request, COLLECTION_CREATE);
  if ('error' in check) {
    return NextResponse.json(errorResponse(check.error), { status: check.status });
  }

  const { user } = check;
  // 业务逻辑...
}
```

### 数据权限检查

当需要限制用户只能操作自己的数据时，配合 `hasDataPermission`：

```typescript
import { requirePermission, hasDataPermission } from '@/lib/permission';
import { POST_EDIT } from '@/constants/permissions';

export async function PUT(request: NextRequest) {
  const check = await requirePermission(request, POST_EDIT);
  if ('error' in check) {
    return NextResponse.json(errorResponse(check.error), { status: check.status });
  }

  const { user } = check;
  const post = await getPostById(id);

  // 数据权限检查：普通用户只能编辑自己的文章
  if (!hasDataPermission(user, POST_EDIT, post.created_by)) {
    return NextResponse.json(errorResponse('无权限编辑此文章'), { status: 403 });
  }

  // 业务逻辑...
}
```

### 仅需认证（不限权限）

```typescript
import { requireAuth } from '@/lib/permission';

export async function GET(request: NextRequest) {
  const check = await requireAuth(request);
  if ('error' in check) {
    return NextResponse.json(errorResponse(check.error), { status: check.status });
  }

  const { user } = check;
  // 业务逻辑...
}
```

### 公开接口（无需认证）

公开接口不需要调用任何权限函数，直接处理业务逻辑即可：

```typescript
export async function GET(request: NextRequest) {
  const posts = await getPostList({ is_delete: 0, hide: '0' });
  return NextResponse.json(successResponse(posts));
}
```

### 文章读取权限

公开页面与历史路径只查询 `hide = '0'` 且 `is_delete = 0` 的文章。旧地址按登记路径匹配并以 308 跳转到已有的短链接。标题查询只接受可见范围内唯一的结果。

HTTP 详情、列表和 MCP 通过服务端解析的 `AuthUser` 限制查询范围。服务层的 `getPostById`、`getPostByTitle` 和 `getPostList` 省略用户时只读公开文章。`readablePostWhere` 在分页、计数和重名判断前执行以下过滤。

| 内容 | 所需权限 | self 范围 | all 范围 |
|---|---|---|---|
| 公开未删除 | 无 | 全部 | 全部 |
| 隐藏未删除 | `post:view` | 本人创建 | 全部 |
| 回收站 | `post:view_deleted` | 本人创建 | 全部 |

回收站只向显式请求该范围的管理入口开放。MCP 的 `get_article` 仅接受 ID 或标题之一，`list_articles` 的可见性过滤不能扩大用户的数据范围。返回非公开内容时设置 `Cache-Control: private, no-store` 与 `Vary: Cookie, Authorization`。

### 公开接口 + 资源归属校验

聊天这类公开接口允许匿名使用，但对已有资源操作必须做归属校验。登录用户使用服务端 Token 解析出的用户 ID，游客使用服务端接收到的设备标识。

```typescript
export async function POST(request: NextRequest) {
  const user = await getUserFromToken(request);
  const deviceId = user ? undefined : request.headers.get('X-Device-Id') || undefined;

  if (sessionId) {
    const session = await getSessionDetail({
      sessionId,
      userId: user?.id,
      deviceId,
    });

    if (!session) {
      return NextResponse.json(errorResponse('会话不存在或无权访问'), { status: 404 });
    }
  }

  // 业务逻辑...
}
```

后台查看所有聊天记录必须使用 `chat:log:view`，删除必须使用 `chat:log:delete`。不要用删除权限代替查看权限。

## 权限工具库

### 文件结构

| 文件 | 用途 |
|------|------|
| `src/constants/permissions.ts` | 权限码字符串常量（仅供代码引用，不参与后台展示配置） |
| `src/lib/permission.ts` | 权限检查函数 |
| `src/services/permission.ts` | 权限查询服务（数据库） |
| `src/types/api-descriptor.ts` | API 接口自描述类型定义 |
| `src/lib/api-registry.ts` | MCP handler 注册表（从 route.ts descriptor 展开元数据，补充 MCP 专属字段） |
| `src/lib/mcp-adapter.ts` | MCP 适配器（权限检查） |
| `scripts/db/sync-api-registry.ts` | 接口扫描同步脚本（从 route.ts descriptor 扫描元数据） |

### API 接口自描述

单操作 `route.ts` 导出 `descriptor`，多操作按 `getDescriptor`、`updateDescriptor` 等名称导出（扫描器识别以 `Descriptor` 结尾的导出），定义接口元数据。**descriptor 是元数据的唯一 Source of Truth**，`api-registry.ts` 通过 import 展开使用，不再重复定义。

后台三类配置来源不要混用：

| 页面 | 数据来源 | 说明 |
|------|----------|------|
| 权限管理 `/c/permissions` | `tb_permission` | 系统可配置的权限码全集与展示信息 |
| 角色管理 `/c/roles` | `tb_role` + `tb_role_permission` + `tb_permission` | 角色本身及其已授权权限、数据范围 |
| 接口管理 `/c/api-registry` | `tb_api_registry` | API 元数据、MCP 开关、接口绑定的权限码 |

```typescript
import type { ApiDescriptor } from '@/types/api-descriptor';
import { POST_CREATE } from '@/constants/permissions';

/** 接口自描述信息 */
export const descriptor: ApiDescriptor = {
  code: 'post_create',
  name: '创建文章',
  description: '创建新博客文章',
  module: 'post',
  method: 'POST',
  permissionCode: POST_CREATE,
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '文章标题' },
      content: { type: 'string', description: '文章内容' },
    },
    required: ['title', 'content'],
  },
};
```

一个文件有多个接口时，使用 `xxxDescriptor` 命名：

```typescript
export const getDescriptor: ApiDescriptor = { /* GET 接口 */ };
export const updateDescriptor: ApiDescriptor = { /* PUT 接口 */ };
export const deleteDescriptor: ApiDescriptor = { /* DELETE 接口 */ };
```

### 同步脚本

使用 `pnpm sync:api-registry` 扫描所有 route.ts 并同步到数据库 `tb_api_registry` 表。

脚本通过动态 import 读取每个文件的 descriptor 导出，支持：
- 权限码常量自动解析
- 多 descriptor 导出（xxxDescriptor 模式）
- 自动禁用已删除的接口

### 核心函数

#### `requirePermission(request, code)`
身份验证 + 功能权限检查，推荐用于所有需要权限的 API。

#### `requireAuth(request)`
仅身份验证，不限制权限。

#### `hasPermissionCode(user, code)`
检查用户是否有指定权限码。

#### `hasDataPermission(user, code, resourceOwnerId?)`
检查用户是否有指定权限码 + 数据权限。

#### `getAuthUserFromRequest(headers)`
从请求中获取已认证用户信息（含权限），不强制要求认证。

## 前端权限控制

### AuthContext

```typescript
const { hasPermission, hasDataPermission } = useAuth();

// 功能权限
if (hasPermission(COLLECTION_CREATE)) {
  // 显示创建按钮
}

// 数据权限
if (hasDataPermission(POST_EDIT, post.created_by)) {
  // 显示编辑按钮
}
```

### 管理后台菜单

菜单项在 `src/app/c/layout.tsx` 中基于权限码动态生成：

```typescript
if (hasPermission(COLLECTION_VIEW)) {
  items.push({ key: "/c/collections", label: "合集管理" });
}
```

### 管理后台页面

| 路由 | 说明 | 权限 |
|------|------|------|
| `/c/roles` | 角色管理 | `user:manage` |
| `/c/permissions` | 权限管理 | `user:view` |

## HTTP 状态码规范

| 状态码 | 场景 | 示例消息 |
|--------|------|----------|
| **200** | 操作成功 | 更新成功、删除成功 |
| **400** | 请求参数错误 | pageSize 超出范围、无效的 ID |
| **401** | 未登录或 Token 无效 | 未授权、登录已过期 |
| **403** | 已登录但权限不足 | 无权限访问、无权限编辑此文章 |
| **404** | 资源不存在 | 文章不存在、用户不存在 |
| **500** | 服务器内部错误 | 数据库连接失败 |

## 开发检查清单

在开发新的 API 时，请按照以下清单检查：

- [ ] 权限码是否已存在于 `tb_permission`（通过 seed、迁移或权限管理维护）？
- [ ] 代码中需要引用该权限码时，是否在 `src/constants/permissions.ts` 中定义了字符串常量？
- [ ] 是否使用 `requirePermission` 进行权限检查？
- [ ] 是否使用权限码常量而非魔法字符串？
- [ ] 需要数据权限时是否使用了 `hasDataPermission`？
- [ ] 公开接口是否跳过了权限检查？
- [ ] 是否返回了正确的 HTTP 状态码？
- [ ] 是否在 `route.ts` 中导出了 `ApiDescriptor`？
- [ ] 是否在角色管理中给目标角色授权，确认写入 `tb_role_permission`？

## 相关文档

- **RBAC 设计文档**: [docs/designs/infra/rbac-config-design.md](../designs/infra/rbac-config-design.md)
- **权限码配置源**: `tb_permission`
- **权限码常量**: `src/constants/permissions.ts`（仅代码引用）
- **权限检查函数**: `src/lib/permission.ts`
- **权限查询服务**: `src/services/permission.ts`

### 注册表与路由验收

执行 `pnpm test:offline` 会扫描 route.ts 的 descriptor 和多方法导出，核对 API_REGISTRY 的路径、方法、权限、工具名和 handler。素材创建、图片生成和语音工具存在协议专用参数，差异在 scripts/checks/contracts.test.cjs 内逐字段列出。配置编辑使用 /api/config/[id]，发布后按既有流程同步注册表。


### MCP 专属逻辑接口

`API_REGISTRY` 可收录没有独立 HTTP 路由的 MCP 操作（`mcpOnly`），例如数字人审批的五个批次操作。同一路由上的 `/api/mcp#编码` 仅用于区分注册表记录，不参与 HTTP 路由匹配。同步脚本按稳定编码补齐描述和 schema；MCP 专属条目新装默认关闭，已配置的工具名、权限和开关不覆盖。运行时仅从已启用的数据库记录解析，缺 handler、重复工具名、错误权限绑定时拒绝暴露。审批工具执行前重新读取注册配置和 LTK 账号权限。

数字人审批沿用 `pnpm exec tsx prisma/seed-rbac.ts`：该入口初始化权限与审批接口项，通用接口同步也复用同一套接口元数据逻辑。两者不会保留已退役的 `persona_status` / `persona_action` 注册记录。
