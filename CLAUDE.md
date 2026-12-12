# Claude Code 项目入口

@docs/agent/core.md

参阅[共享协作规范](docs/agent/core.md)中的任务索引和验收标准。Claude Skills 通过软链接使用 `.agents/skills/`，请编辑源文件。

## 🚀 部署

- **正式站点 URL**: `https://www.nnnnzs.cn`。`react.nnnnzs.cn` 是仓库及 npm 包名，不代表线上访问域名；线上页面、API、canonical 与 sitemap 核验均使用正式站点 URL。
- **CI/CD**: GitHub Actions (`Docker Release` workflow)，push 到 `main` 分支自动触发
- **部署目标**: Docker 镜像构建后部署到 `www.nnnnzs.cn`（非 Vercel）
- **构建命令**: `pnpm build`（含 `npx prisma generate && next build`）
- **注意**: 不是 Vercel 部署，不要使用 `vercel` CLI

## 🔑 核心概念

### 权限系统
项目使用**多层权限防护**，所有 API 必须实现权限验证：
- 前端 UI 控制（仅用户体验）
- 路由守卫
- **API 权限验证**（核心防护）
- 服务层过滤

详见：[权限系统](docs/rules/permission.md)

### 昼夜风格语义系统
项目的日间/夜间不只是样式切换，而是站点级双重风格：
- 日间：温和、明亮、文艺、适合阅读和创作
- 夜间：赛博朋克、霓虹、雨夜、终端、记忆芯片和城市边缘感

新增或修改前台文案、模块名称、空状态、按钮、`/chat` 回答风格时，应优先参考 [站点级昼夜风格语义系统](docs/designs/homepage/day-night-style-system.md)。夜间模式相关命名和视觉母题参考 [赛博朋克风格元素资料库](docs/reference/cyberpunk-style-elements.md)。

### 管理后台布局
管理后台页面使用 `overflow-hidden` 固定高度，需遵循统一布局和组件规范：
```tsx
<div className="w-full h-full flex flex-col">
  <div className="flex-1 flex flex-col min-h-0">
    <AdminPageHeader title="页面标题" extra={...} />
    <div className="mb-4 shrink-0">筛选栏</div>
    <ResponsiveTable ... />
  </div>
</div>
```

- `src/app/c/layout.tsx` 统一负责后台内容区背景和桌面端内边距，页面不要再用 `container mx-auto` 包裹列表页。
- 后台标题统一使用 `AdminPageHeader`，不要在页面里自行写不同尺寸的 `h1` / `Typography.Title`。
- 页面头部操作按钮使用 `size="small"`，筛选控件一般使用 `size="middle"`。
- 表格操作列统一使用 `AdminTableActions` + `AdminActionButton`，桌面端按钮采用「图标 + 文字」的小按钮样式，危险操作使用 `color="danger"`。

详见：[前端开发规范](docs/rules/frontend.md)

### AI 工具选择
根据模型提供商选择对应工具：
- **Anthropic Claude**: `@anthropic-ai/sdk`（官方 SDK）
- **OpenAI**: `@langchain/openai`（LangChain 包装）

详见：[后端开发规范](docs/rules/backend.md)
