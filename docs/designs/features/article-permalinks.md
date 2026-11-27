# 文章固定链接与旧地址迁移

## 链接规则

正式文章地址使用 `https://www.nnnnzs.cn/post/<slug>`。`/post/` 为文章保留独立路径空间，浏览器地址栏、站内链接和分享复制均使用该地址。文章显示标题、发布时间、评论、浏览量与点赞继续关联原有文章 ID。

| 用途 | 示例 |
| --- | --- |
| 历史地址 | `/2026/11/27/Next.js-缓存实践` |
| 技术文章的正式地址 | `/post/nextjs-cache` |
| 中文文章的拼音地址 | `/post/bo-ke-qian-yi` |
| 自动生成结果重名 | `/post/nextjs-cache-2` |

- 编辑器在首次保存前支持手填 `slug` 并预览对应 URL。留空时，HTTP 创建接口和 MCP 发布共用 `createPost`：先保存文章和日期地址，再将 AI 生成任务放入后台队列，响应不等待模型。任务使用 `post_slug` 场景，只发送文章标题。`TbPost.slug_pending` 标记待处理状态；队列会重试失败任务，应用启动时也会恢复未完成任务。生成失败不影响文章保存，文章继续使用日期地址。
- 保存值只允许小写 ASCII 字母、数字和单个连字符，匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度上限为 60 字符。纯数字保留给潜在的数字 ID 路由。生成器遇到数据库中已占用的 slug 时，会将该名称作为明确禁止项再次提示模型；数据库查询与 slug 唯一约束负责最终裁决。手填重名时提示编辑者调整。
- 新文章保存后锁定地址。历史文章可在回填清单中人工整理英文关键词，确认后锁定。普通编辑、改名、改发布日期、版本回滚、隐藏、软删除和恢复均保留已经分配的 URL。保留软删除文章对 URL 的占用。

## 路由与数据

历史文章保留 `TbPost.path` 中的日期地址。新地址由 `TbPost.slug` 生成，数据库唯一索引裁决重名。文章列表、归档、合集、搜索及 API 对外返回当前正式地址。手填 slug 的新文章在一次创建操作中写入正式地址；未填写时，先保存日期地址，后台完成 AI 生成后再更新 slug 并登记日期地址别名。

`TbPost.legacy_paths` 保存已确认归属的日期地址和历史别名，`TbPost.rss_guid` 保存订阅身份。回填只更新这三个字段，旧版应用继续用原 `path`。历史别名长期保留。

| 请求 | 公开文章 | 隐藏、删除或找不到文章 |
| --- | --- | --- |
| `/post/<slug>` | 文章详情、元数据、JSON-LD 和 ISR | 404 |
| 已有短链接的历史地址 | 服务端 HTTP `308`，直接到对应短地址 | 404 |
| 尚未分配 slug 的现有日期地址 | 直接显示文章，canonical 使用日期地址 | 404 |
| 未登记且没有文章使用的日期地址 | 404 | 404 |

- 日期请求由限定日期路由的 Next.js Proxy 先解析，已回填文章立即返回 HTTP `308`，保留查询参数。无 slug 的公开文章交给日期页面渲染。短地址和日期页面复用文章内容与元数据代码。历史地址匹配按 URL 的大小写规则进行。[Next.js Proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)
- 文章详情复用公开可见性规则。公开且 `seo_indexable=false` 的文章可访问，页面继续输出 `noindex, follow`。旧路径的归属查询优先检查已回填别名，并对当前日期路径做精确匹配。
- `GET /api/post/detail?path=...` 和 `GET /api/post/by-path/[...path]` 接受两种路径。原始请求路径先分段再逐段解码一次，框架已解码的参数段直接使用。命中后返回对应文章及当前正式路径，沿用访问控制和响应格式。

## SEO 与站内链接

- 文章页使用当前正式地址作为 canonical，同步更新 `og:url`、`BlogPosting` 的 URL、`mainEntityOfPage` 和面包屑。`sitemap.xml` 仅列出符合现有收录条件的正式地址。日期路由保持可抓取，让爬虫收到永久跳转。Google 接受服务端 `301` 与 `308` 作为目标地址的 canonical 信号。 [Google Search Central 重定向指南](https://developers.google.com/search/docs/crawling-indexing/301-redirects)
- 首页、归档、标签、分类、合集、文章卡片、搜索结果、RAG 引用和新生成的评论通知直接用新地址。文章页提供「复制链接」入口，从正式 URL 生成分享文本，省略当前访问携带的查询参数和页内锚点。现有文章正文和已发出的通知通过历史映射继续访问。
- RSS 的 `<link>` 改用新地址。迁移条目沿用原 `<guid>`，新条目使用首次发布 URL 作为 GUID。共享过同一个旧路径的文章，由确认的归属文章保留原 GUID，其余使用新 URL。迁移仅改 URL 相关数据，保留文章的发布时间、修订时间和 sitemap `lastmod`。
- 更新 `src/lib/routes.ts` 中的文章路由识别和依赖它的页面行为。缓存影响与部署预热同时识别 `/post/` 详情和日期重定向，处理切换前缓存的旧 `200`、新详情以及首页、聚合页、RSS、sitemap。沿用「Next.js 缓存失效 → 源站预热与校验 → CDN 刷新 → 公网校验」的顺序。

## 迁移与验收

1. **盘点地址。** 导出文章 ID、现有 `path` 和可见性，结合旧 sitemap、Search Console、站内内容以及可用访问日志，补齐曾因改标题、改日期或旧标题兜底而成功访问的历史地址。以完整路径逐条确认归属。同一个旧路径出现多篇候选时先人工定归属，无法确认的保留在核查清单。用已经确认的历史映射取代现有按标题查找首篇公开文章的兜底。
2. **生成映射。** 先同步 `tb_post` 的字段与索引，再生成回填清单。清单保留原始 `path`、目标 `slug`、已确认的别名及原 RSS GUID。检查重名归属及空路径。已应用的同一份清单可重跑验证。
3. **切换流量。** 回填事务复核清单并写入 slug、别名及 RSS GUID，现有 `path` 保留。可在新版本上线前预先回填，现网旧版继续使用日期地址。新版本上线后，未及时回填的旧文章也能继续展示，补齐 slug 即启用永久跳转。首次上线通过新路由验证源站，再刷新 CDN。
4. **检查响应。** 代表性的旧中文地址、百分号编码地址、带查询参数的地址、同名不同文章、迁移前改过标题的文章及 `HEAD` 请求均应一次 `308` 后到达对应的新 `200` 页面。未知旧地址、隐藏或删除文章的旧新路径均应为 `404`。检查新页 robots、canonical、结构化数据、分享内容、RSS GUID 和 sitemap。新建、改标题、改日期、回滚和隐藏后恢复也要确认地址归属。
5. **跟踪收录。** 上线后在 Search Console 提交同一站点的新版 sitemap，用 URL 检查抽查新旧地址，并监测旧路径 `404`、错误重定向和新路径收录。历史重定向长期保留。公开发出永久重定向后，故障修复继续保持新地址可访问，避免旧新路径双向跳转。[Google Search Central URL 迁移指南](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes)

### 迁移命令

在当前 shell 显式导出目标库的 `DATABASE_URL`。生成清单只读，应用时校验数据库标识和数据快照。对归属不明的历史地址，先按访问记录核对，再补到覆盖文件。

```bash
pnpm --silent post:permalinks --plan overrides.json > plan.json
pnpm post:permalinks --apply plan.json
pnpm --silent post:permalinks --plan overrides.json
```

`overrides.json` 可省略。地址字段接受带前导斜杠的 URL 路径，百分号等保留字符按 URL 编码。该文件和清单保存在仓库外。

```json
{
  "slugs": { "123": "nextjs-cache" },
  "aliases": [{ "path": "/2026/11/27/Next.js-%E7%BC%93%E5%AD%98", "postId": 123 }]
}
```

## AI 批量重生成

后台在「配置 → 场景绑定 → 文章固定链接」选择并激活模型。批量命令使用单独传入的 OpenAI 兼容 Base URL 和模型，复用业务层的提示词及输出校验。网关需要鉴权时设置 API Key。预览仅将公开、未删除文章的标题发送给模型，失败条目保留原链接，以文章 ID 列入 `failedIds`。

在当前 shell 设置以下变量。Base URL 填网关的 API 基地址，例如以 `/v1` 结尾。将数据库地址和密钥保存为本地环境变量。

```bash
export DATABASE_URL='目标数据库连接地址'
export POST_SLUG_AI_BASE_URL='https://your-model-gateway.example/v1'
export POST_SLUG_AI_MODEL='模型名称'
export POST_SLUG_AI_API_KEY='模型密钥'  # 仅在网关需要鉴权时设置

pnpm post:slugs:ai --plan /tmp/blog-slugs-preview.json --limit 5
pnpm post:slugs:ai --plan /tmp/blog-slugs-all.json
pnpm post:slugs:ai --apply /tmp/blog-slugs-all.json
```

`--plan` 只读数据库并生成清单。核对每篇文章的旧、新名称后执行 `--apply`，此阶段只写数据库，不调用模型。应用保留原日期路径、旧短路径和 RSS GUID，并在同一事务内验证目标库、文章标题、可见性、当前 slug 和地址归属。新版本首次上线前可先完成批量回填。若短链接已上线，执行后按部署缓存流程失效 Next.js 页面缓存并刷新受影响的 CDN 地址，再验证旧地址跳转。
