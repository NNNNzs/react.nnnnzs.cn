# SEO 收录与 AdSense 内容质量策略

## 目标

站点通过人工文章开关和统一文章可见性策略控制搜索收录。内容质量规则只提供审核提示，不自动修改文章状态；禁止索引文章仍可直接访问，但不进入公开发现入口、RSS、搜索和 RAG。

## 文章收录状态

`TbPost.seo_indexable` 是文章的人工 SEO 状态，默认值为 `true`。

- `true`：公开文章允许进入 sitemap，并输出 `index, follow`。
- `false`：文章仍可访问和展示，但退出 sitemap，并输出 `noindex, follow`。
- `hide`、`is_delete` 与 `seo_indexable` 分别表示公开状态、删除状态和搜索收录状态，不能相互替代。

公开发现入口统一要求 `hide='0' AND is_delete=0 AND seo_indexable=true`；文章详情页只要求 `hide='0' AND is_delete=0`，因此 `seo_indexable=false` 不会导致正式 URL 变成 404。

后台编辑器显示以下风险，但不阻止保存或自动关闭开关：

1. Markdown/HTML 清洗后的正文少于 800 字。
2. 描述缺失或清洗后少于 50 字。
3. 标题为空或疑似占位标题。
4. 分类和标签同时缺失。

摘要由 `src/lib/seo-content.ts` 统一生成：移除 Markdown、HTML、代码标记与重复空白，然后按 Unicode 字符截断到 160 字。文章 metadata、Open Graph 和 `BlogPosting` JSON-LD 共用该结果。

SEO 审计由同一模块计算正文清洗字数、描述字数和风险列表：0 个风险为 A，1 个风险为 B，2 个及以上风险为 C。等级是只读启发式报告，不会自动修改 `seo_indexable`。

## API 与批量审核

创建、更新和列表接口均支持 `seo_indexable`。后台列表可以按该字段筛选，并跨分页保留选中项。

批量接口：

```http
PATCH /api/post/seo-indexing
Content-Type: application/json

{
  "postIds": [1, 2, 3],
  "seoIndexable": false
}
```

约束：

- 每次 1 至 50 篇，ID 必须是正整数且不能重复。
- 复用 `post:edit` 权限和数据范围。
- 任意文章不存在、已删除或超出用户数据权限时，事务整体拒绝。
- 仅更新 `seo_indexable`，不更新正文时间、不创建文章版本、不触发向量任务。
- 每篇实际发生变化的文章记录一条 `seo_indexable` 实体变更日志。

只读审计接口：

```http
GET /api/post/seo-audit?pageNum=1&pageSize=20&grade=C&seo_indexable=false&hide=0
```

接口需要 `post:view` 权限；`hide=all` 还需要已删除文章查看权限。命令行 `pnpm seo:audit` 输出全站 JSON 审计报告，不写入数据库。

## 页面收录矩阵

| 页面 | 收录规则 | canonical |
|------|----------|-----------|
| 文章详情 | 公开且 `seo_indexable=true` 时 index，否则 noindex | 始终使用正式 `post.path` |
| Tag 详情 | `noindex, follow` | self-canonical |
| 分类详情 | `noindex, follow` | self-canonical |
| 合集详情 | 合集已发布、未删除，且至少 3 篇允许索引的公开文章时 index | self-canonical |
| `/tags`、`/categories` | `noindex, follow` | self-canonical |
| `/collections` | 始终 index | self-canonical |
| `/archives` | `noindex, follow` | self-canonical |
| `/timeline` | 308 跳转到 `/archives` | 不单独输出 |
| 关于、联系、隐私政策、免责声明与服务条款、通知策略 | 始终 index | self-canonical |
| 登录、授权、绑定、通知、聊天、创作、预览、后台 | `noindex, nofollow, noarchive, nocache` | 不参与 sitemap |

历史日期路径通过文章表上的原地址与已登记别名解析。已分配 slug 的公开文章返回 308；待回填的公开文章继续在日期页展示。[文章固定链接与旧地址迁移](../features/article-permalinks.md)

## Sitemap 与 robots

Sitemap 只包含：

- 首页。
- About、Contact、Terms、合集顶层页。
- 允许索引的公开文章。
- 达到 3 篇阈值的已发布合集详情。
- 隐私政策和通知策略。

文章及聚合详情使用真实内容更新时间作为 `lastModified`；没有可靠更新时间的静态页省略该字段。归档、时间线、功能页、禁止索引文章和未达阈值聚合页不进入 sitemap。

`robots.txt` 继续禁止抓取 `/api/` 和 `/c/`，不禁止 `/login`。功能页通过 HTML metadata 与 `X-Robots-Tag` 暴露 noindex，避免爬虫因无法抓取而看不到该指令。

## 缓存影响

仅修改 `seo_indexable` 时刷新：

- 文章正式详情页。
- 首页、归档和 RSS。
- `/sitemap.xml`。
- 标签、分类、合集顶层页及受影响的合集详情页。

该操作不删除已有向量、不触发重新嵌入；搜索和 RAG 在数据库层过滤禁止索引文章。若一次普通文章保存同时修改正文和 SEO 状态，正文相关缓存影响仍然保留。

缓存执行顺序继续遵循：数据库写入成功 → Next.js tag/path 失效 → 源站预热与版本验证 → CDN 刷新 → 公网验证。

## AdSense 与信任信息

AdSense 脚本不在后台、创作、预览、登录、授权、绑定、通知、聊天、归档及政策页面加载。生产发布后仍需在 AdSense 后台同步 URL 排除规则。

主导航提供首页、文章、合集、About 与 `/chat` 入口；聊天页继续使用 `noindex, nofollow, noarchive, nocache`，导航入口不改变其索引策略。回想也位于移动端二级菜单和首页 Footer。Footer 和 `/about` 提供作者技术背景、站点定位、原创实践方向、邮箱和 GitHub。`/contact` 单独提供邮箱、GitHub 与数据请求渠道，`/terms` 提供免责声明与服务条款。隐私政策说明 AdSense、GA4、第三方广告 Cookie（含 DART 旧称）、第三方供应商、个性化广告退出入口、数据保存周期、用户控制权和联系渠道。联系、隐私、条款与通知策略页面不加载 AdSense。

文章发布时间使用 `TbPost.date`，修订时间使用 `TbPost.updated`；文章元数据与 sitemap 均使用数据库时间。构建时间由镜像构建参数写入 `public/version.json`，仅用于 Footer 的版本提示，不参与文章时间和 sitemap。没有有效版本文件时不显示构建时间。

## 发布与验收

1. 确认生产数据库已有 `seo_indexable` 字段且默认值为 `true`，本次代码不新增迁移。
2. 部署代码后，先运行只读 SEO 审计，再人工筛选和批量标记历史薄内容。
3. 分别验证源站与公网 HTML 的 `next-rendered-at`、canonical、robots 和 sitemap。
4. 使用浏览器和 Rich Results Test 验证 JSON-LD。
5. 在 Search Console 检查代表性文章、聚合页、归档和旧路径，再提交新版 sitemap。
6. 同步 AdSense URL 排除规则后重新提交审核。

初始迁移不得按内容规则自动批量 noindex。
