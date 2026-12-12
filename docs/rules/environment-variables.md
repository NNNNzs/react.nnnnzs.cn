# 环境变量配置

## 命名规范

### 服务端变量
格式：`VARIABLE_NAME`
- 仅在服务端可访问
- 用于数据库、API 密钥等敏感信息

### 客户端变量
格式：`NEXT_PUBLIC_VARIABLE_NAME`
- 在浏览器中暴露
- 用于站点 URL、公共 CDN 等

## 必需环境变量

### 数据库配置
```bash
# 应用不读取以下 DB_* 变量；仅供外部运维/迁移脚本按需参考，可省略
DB_HOST=localhost
DB_PORT=3306
DB_USERNAME=root
DB_PASSWORD=your_mysql_password
DB_DATABASE=blog
DATABASE_URL="mysql://root:your_mysql_password@localhost:3306/blog"
```

> **说明**：
> - 应用不读取 `DB_*` 变量；它们仅供需要分项连接参数的外部运维/迁移脚本按需参考
> - Prisma 仅使用 `DATABASE_URL`

### Redis 配置
```bash
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=1
```

### 应用配置
```bash
NODE_ENV=development
PORT=3000
JWT_SECRET=your-secret-key-here-change-in-production
```

### GitHub OAuth
```bash
GITHUB_CLIENT_ID=your-github-client-id
GITHUB_CLIENT_SECRET=your-github-client-secret
GITHUB_REDIRECT_URI=http://localhost:3000/api/github/callback
```

### 微信小程序
```bash
WX_APP_ID=your-wechat-app-id
WX_APP_SECRET=your-wechat-app-secret
```

### 腾讯 COS (文件上传)
```bash
SecretId=your-cos-secret-id
SecretKey=your-cos-secret-key
Bucket=your-bucket-name
Region=ap-shanghai
CDN_URL=https://static.your-domain.com
```

> **双重命名支持**：代码同时支持 `COS_` 前缀命名（`COS_SECRET_ID`、`COS_SECRET_KEY`、`COS_BUCKET`、`COS_REGION`、`COS_CDN_URL`），优先使用无前缀的变量名。

### 腾讯云页面 CDN 刷新
```bash
CDN_SITE_URL=https://www.your-domain.com
CDN_PURGE_SECRET=replace-with-a-long-random-secret
CACHE_ORIGIN_URL=http://127.0.0.1:3000
```

> - `CDN_SITE_URL`：博客 HTML 页面使用的腾讯云 CDN 域名，与 COS 静态资源的 `CDN_URL` 分开。
> - `CDN_PURGE_SECRET` 供部署脚本通过回环地址调用源站预热和 CDN 清单消费接口。
> - `CACHE_ORIGIN_URL` 指定单实例源站地址，默认 `http://127.0.0.1:${PORT:-3000}`。
> - 生产 Compose 将 `NEXT_ISR_CACHE_DIR` 设为容器路径 `/app/.isr-cache`，对应 `next-isr-cache` 卷。需要同一镜像重建后保留缓存时应保留该卷。
> - `CDN_PURGE_DEDUPE_MS` 控制同一 URL 和同一版本的成功提交去重窗口，默认 10000 毫秒。

### 文章预生成与部署预热

| 环境变量 | 默认值 | 范围 | 用途 |
| --- | ---: | --- | --- |
| `BUILD_PREGENERATE_RECENT_POSTS` | 5 | 0–100 | 构建期最近发布文章数 |
| `BUILD_PREGENERATE_HOT_POSTS` | 5 | 0–100 | 构建期访问量最高文章数 |
| `WARMUP_RECENT_POSTS` | 30 | 0–500 | 部署预热最近发布文章数 |
| `WARMUP_HOT_POSTS` | 30 | 0–500 | 部署预热热门文章数 |
| `WARMUP_CONCURRENCY` | 3 | 1–16 | 同时请求源站的最大数量 |
| `WARMUP_TIMEOUT_MS` | 10000 | 1–60000 | 单次源站请求的超时毫秒数 |

发布工作流从 GitHub Actions 同名仓库变量读取 `BUILD_PREGENERATE_*`，通过 Docker 构建参数传入。直接执行 `pnpm build` 时使用本地环境变量。两组构建数量同时为 0 时，详情页全部使用运行时 ISR。

`WARMUP_*` 由运行容器读取。数量为 0 时关闭对应候选来源，核心页、合集及关联文章独立预热。超出上限的安全整数按上限处理，空值和非法值使用默认值。部署预热复用 `CDN_PURGE_SECRET`，详见[缓存设计](../designs/infra/cache-invalidation.md)。

### 腾讯云人脸识别（IAI）
```bash
TENCENT_IAI_REGION=ap-shanghai
FACE_GROUP_ID=blog_users
```

> **说明**：
> - `TENCENT_IAI_REGION`：腾讯云 IAI 服务区域，默认 `ap-shanghai`
> - `FACE_GROUP_ID`：腾讯云人员库 GroupId，需在腾讯云控制台手动创建
> - 认证凭据复用腾讯云 COS 的 `SecretId` 和 `SecretKey` 环境变量

### 站点配置
```bash
# 本地开发
NEXT_PUBLIC_SITE_URL=http://localhost:3000
# 生产环境：NEXT_PUBLIC_SITE_URL=https://www.nnnnzs.cn
```

`NEXT_PUBLIC_SITE_URL` 用于生成公开页面的绝对 URL、canonical 和 sitemap。生产环境应配置为 `https://www.nnnnzs.cn`；`react.nnnnzs.cn` 只是仓库及 npm 包名，不能据此推断访问域名。`CDN_SITE_URL` 是页面 CDN 刷新目标，生产环境同样对应正式站点域名；`CDN_URL` 则用于静态资源。

### LangGraph 本地调试（可选）
```bash
# 仅 NODE_ENV=development 生效，日志默认写入 logs/langgraph/YYYY-MM-DD.ndjson
LANGGRAPH_DEBUG=true
# 默认脱敏所有字符串内容；排查 prompt、工具入参和输出时才临时开启
LANGGRAPH_DEBUG_CONTENT=true
# 可选：相对于项目根目录的日志目录
LANGGRAPH_DEBUG_DIR=logs/langgraph
```

> 该日志用于本地开发，不会在生产环境写入。日志可能包含私有草稿和用户输入，`LANGGRAPH_DEBUG_CONTENT=true` 使用后应及时关闭并清理 `logs/langgraph/`。

### Docker 部署配置（可选）
```bash
DOCKER_HUB_TOKEN=your-docker-hub-token
DOCKERHUB_USERNAME=your-dockerhub-username
```

### GitHub API（可选）
```bash
GITHUB_TOKEN=ghp_your_github_token
```

> **说明**：
> - `GITHUB_TOKEN` 用于页面首次请求或 Redis 快照过期时单飞刷新部署历史和 Git commit；未配置时使用 GitHub 匿名额度。
> - 不配置时仍可正常运行，但 GitHub API 匿名请求速率限制为 60 次/小时，可能触发限流。
> - 建议使用 fine-grained personal access token，仅需 `Contents` 只读权限。
> - 服务端 Redis 缓存 10 分钟，实际 API 调用频率很低。

## 已迁移至数据库的配置

以下 AI 模型配置已从环境变量迁移到数据库，通过 `/c/config` 的「AI 供应商」和「场景绑定」维护：

### AI 服务配置
- 聊天模型（`chat` 场景绑定）
- 向量化模型（`embedding` 场景绑定）
- AI 文本生成（`ai_text` 场景绑定）
- 描述生成（`description` 场景绑定）

详见：[AI Provider 配置管理设计](../designs/ai/ai-config-profiles.md)

### Qdrant 向量数据库
- `qdrant.url`：Qdrant 服务地址
- `qdrant.api_key`：API 密钥
- `qdrant.timeout`：超时时间

**后备环境变量**（可选）：
```bash
QDRANT_URL=http://localhost:6333
QDRANT_API_KEY=your-qdrant-api-key
QDRANT_TIMEOUT=30000
```

### OpenViking 公开资料检索（可选）

`/chat` 的普通 Agent 可以按需调用 `search_public_profile`。工具先读取 `viking://resources/persona/current.json`，再读取其中 `profile` 字段指向的已发布资料；`feed: null` 表示当前没有近况资料。该工具不做问题分类、不整理会话或发布资料；检索账号应只持有该公开资料所需的读取权限。

```bash
OPENVIKING_PROFILE_URL=https://memory.example.com
OPENVIKING_PROFILE_API_KEY=由管理员签发的只读用户密钥
```

### TTS 语音合成
- `tts.api_key`：MiMo API 密钥
- `tts.base_url`：API 基地址
- `tts.default_model`：默认模型
- `tts.default_voice`：默认音色

详见：[TTS 功能设计](../designs/ai/tts-page.md)

## 配置文件

### 开发环境
复制 `.env.example` 到 `.env`：
```bash
cp .env.example .env
```

### 生产环境
在部署平台配置环境变量，或使用 `.env.production`（注意不要提交到版本控制）。

## 安全注意事项

⚠️ **重要**：
- 永远不要将包含真实密钥的 `.env` 文件提交到 Git
- `.env.local` 和 `.env.production` 已在 `.gitignore` 中
- 仅提交 `.env.example` 作为模板
- 生产环境使用平台的环境变量配置功能

## GA4 访问统计

以下变量仅供服务端读取，不使用 `NEXT_PUBLIC_` 前缀。

| 变量 | 作用 |
| --- | --- |
| `GA4_PROPERTY_ID` | 数字媒体资源 ID，优先于数据库 `ga4.property_id`；不能填写 G- 开头的测量 ID |
| `GA4_STATS_START_DATE` | 可选累计起始日期 YYYY-MM-DD，优先于数据库 `ga4.stats_start_date`；留空读取可查询历史 |
| `GA4_REPORT_HOSTNAME` | 精确匹配的站点主机名，默认 `www.nnnnzs.cn`，不随本地 URL 改变 |
| `GOOGLE_APPLICATION_CREDENTIALS` | 可选的仓库外服务账号 JSON 文件路径；容器中使用只读挂载路径 |
| `GA4_SERVICE_ACCOUNT_JSON` | 推荐的服务端完整 JSON 字符串；本地与 VPC 各自在未提交的 `.env` 配置，Compose 运行时注入，优先于文件路径 |

凭据需拥有目标 GA4 媒体资源的查看者权限，所属 Google Cloud 项目需启用 Analytics Data API。测量 ID 与 Measurement Protocol 上报密钥不具备报表读取权限。初始化、缓存及网络要求见[全站访客与访问统计](../designs/features/visitor-analytics.md)。
