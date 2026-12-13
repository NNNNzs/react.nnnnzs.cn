# 数据库开发规范

> 本文档是 Prisma 与 MySQL 开发的 source of truth。数据库结构的最终事实来源是 `prisma/schema/*.prisma`。

## 技术栈与配置

- ORM：Prisma 7.8.0
- 数据库：MySQL
- Driver adapter：`@prisma/adapter-mariadb` 7.8.0
- 结构同步：`prisma db push`
- Client 封装：`src/lib/prisma.ts`
- Client 输出：`src/generated/prisma-client`

`DATABASE_URL` 由 `prisma.config.ts` 读取。`prisma/schema/base.prisma` 只声明 MySQL provider，不要把 URL 写回 schema。

## Schema 布局

| 文件 | 当前模型 |
|---|---|
| `base.prisma` | generator、datasource |
| `blog.prisma` | `TbPost`、`TbConfig`、`TbPostVersion`、`TbCollection`、`TbCollectionPost`、`TbComment`、`TbNotification`、`TbNotificationDelivery`、`TbLikeRecord`、`TbEntityChangeLog` |
| `rbac.prisma` | `TbUser`、`LongTermToken`、`TbRole`、`TbPermission`、`TbRolePermission`、`TbUserRole`、`TbApiRegistry` |
| `ai.prisma` | `TbAiProvider`、`TbAiScenario`、`TbAiScenarioBinding`、`TbAiJob`、`TbAiTemplate`、`TbAiTemplateVersion`、`TbImageGenLogLegacy`、`TbChatSession`、`TbChatMessage`、`TbAiLabRun` |
| `content.prisma` | `ContentTopic`、`ContentDraft`、`ContentDraftSlide`、`ContentDraftAsset`、`ContentAsset` |

不要在文档或业务代码中假设存在单文件 `prisma/schema.prisma`。图片与 TTS 新任务写入 `TbAiJob`；`TbImageGenLogLegacy` 仅保留旧表兼容，不接收新任务。

## 当前关键数据约定

### 博客与互动

- `TbPost` 使用 `Int` 自增主键，通过 `created_by` 关联 `TbUser`。
- `TbPost.path` 保留历史文章原地址，`TbPost.slug` 唯一并生成正式短链接。`TbPost.legacy_paths` 保存已确认的历史别名。
- 向量化状态位于 `TbPost.rag_status`、`rag_error`、`rag_updated_at`。
- 合集与文章通过 `TbCollectionPost` 多对多关联，`[collection_id, post_id]` 唯一。
- 评论回复使用 `TbComment.parent_id` 自关联。
- 通知由 `TbNotification` 持久化，外部投递审计位于 `TbNotificationDelivery`。
- 点赞防刷记录位于 `TbLikeRecord`，实体审计位于 `TbEntityChangeLog`。

### 访问统计

- 全站 PV、UV 和会话由 GA4 Data API 查询，不建立本地访客、会话、浏览明细或每日汇总表。
- GA4 数字媒体资源 ID、可选统计起始日期沿用 `TbConfig`；报表凭据仅保存在服务端文件或环境变量。
- `pnpm analytics:install --apply` 只补齐本功能配置、权限和只读接口，不运行全量 RBAC seed。
- 文章阅读量继续使用 `TbPost.visitors`，点赞防刷继续使用 `TbLikeRecord`，与 GA4 全站报表口径独立。

### 用户与 RBAC

- 用户、角色、权限通过 `TbUserRole` 与 `TbRolePermission` 关联。
- `TbUser` 不保存单值角色字段；每个登录用户必须至少关联一个启用角色。
- `admin`、`user` 是受保护的系统角色编码，匿名访客不写入角色表。
- 权限码配置源是 `TbPermission`；API 自描述同步到 `TbApiRegistry`。
- 长期 Token 使用 `LongTermToken`，不要另建后台 Token 页面专用表。

### AI 与任务

- Provider 与模型清单位于 `TbAiProvider`。
- 场景绑定位于 `TbAiScenarioBinding`，内置/自定义场景元数据位于 `TbAiScenario`。
- 通用异步任务位于 `TbAiJob`，`type` 当前包括 `image-gen`、`tts`、`text-gen`。
- `TbAiJob.job_id` 是对外 UUID；状态为 `PENDING`、`PROCESSING`、`SUCCESS`、`FAILED`。
- 图片专属参数存入 `ext_json`，生成资源使用 `reserved_cdn_url`、`cos_key`、`cdn_url`。
- Prompt 模板正文版本化存储在 `TbAiTemplateVersion`，主表只保存身份与当前版本。

### 内容创作中台

- `ContentTopic` 管理选题。
- `ContentDraft` 管理平台草稿，`ContentDraftSlide` 管理小红书等分页内容。
- `ContentAsset` 管理上传、外链与 AI 生成素材。
- `ContentDraftAsset` 管理草稿与素材的多对多使用关系；同一草稿内素材唯一，排序和备注属于关联记录。
- 删除草稿时级联删除 `ContentDraftAsset` 与图卡；删除素材时由草稿关联和图卡引用共同限制，不允许静默解除。
- 从草稿解除素材关联时，业务事务必须先清空同一草稿内引用该素材的 `ContentDraftSlide.asset_id`。

字段、relation、index、default 与物理表名必须直接查看对应 `.prisma` 文件，不在规范中复制可能漂移的完整模型。

## 命名与建模

- Prisma model 沿用现有 `Tb*` 或 `Content*` 风格。
- 物理表通过 `@@map` 使用 `tb_*` 或 `content_*`。
- 现有字段使用 snake_case；新字段跟随所在模型风格。
- 主键默认使用 `Int @id @default(autoincrement())`，除非当前 schema 明确采用其他类型。
- 时间字段按语义选择 `@default(now())`、`@updatedAt` 或 nullable，不要机械补齐。
- 软删除只用于已有 `is_delete` 约定的模型，不要假设所有表都有软删除。
- relation 删除行为必须显式审查；审计记录通常使用 `SetNull`，强所有权子项才使用 `Cascade`。
- 高频筛选、排序和通知轮询必须有与查询顺序匹配的索引。

## 环境与项目边界

- [mac] `/Users/nnnnzs/project/react.nnnnzs.cn` 是开发工作区；Mac 开发流程使用本项目的 Prisma 结构同步。
- 数据库位于云端或使用 RDS 域名不代表生产库，环境归属以当前项目配置和用户说明为准。
- 已授权功能所需的开发库新增模型、`db push` 和最小初始化直接完成，不逐条重复申请确认；同步前审查差异，不接受数据丢失或范围外变更。
- 其他项目的 SQL 发布、按日迁移和生产基线规则只在对应项目生效，不跨项目套用。

## 开发流程

1. 修改 `prisma/schema/` 下的对应模块。
2. 格式化并验证 schema。
3. 审查 `db push` 的 destructive change 提示；本项目以 `pnpm prisma:push` 同步开发结构，不生成常规 migration。
4. 确认 `DATABASE_URL` 可用后执行 `pnpm prisma:push` 同步开发数据库；缺失或连接失败时如实记录阻塞，不得生成错误 migration 或声称已同步。
5. 重新生成 Client。
6. 更新消费该模型的服务、类型、脚本与文档。
7. 运行 typecheck。

```bash
npx prisma format
npx prisma validate
pnpm prisma:push
pnpm prisma:generate
pnpm typecheck
```

项目不使用 `prisma migrate dev` 作为常规结构同步流程。生产环境执行 `db push` 前必须备份数据库。

生产发布统一使用 `main` 和同一把生产锁；标签不触发，其他分支的手动运行不部署。正式切换前，推送只在 Docker Release 摘要中提示等待，**工作流成功不代表已经上线**。PR 检查只使用隔离测试服务。GitHub Actions 不导出生产数据库，不上传备份；备份和恢复由维护者在可信环境完成。

### 首次切换操作清单

1. 先确认 [隔离升级测试](../../tests/integration/upgrade-post-index.ts) 和集成测试通过。本测试专用空库为本机 MySQL 的 `blog_test`，先创建旧结构和有冲突的样本，再验证冲突阻断、完整历史保留、联合唯一、Outbox 建表和重复运行。
2. 检查部署目录处于干净的 main 分支。`DEPLOY_SCRIPT` 指向仓库 [deploy.sh](../../scripts/deploy/deploy.sh) 或经审查的包装脚本。包装脚本须含独立一行 `# blog-release-contract: digest-v1`，把 `RELEASE_DIGEST` 和 `RELEASE_IMAGE` 原样传给仓库脚本，禁止另拉 latest。预检不执行旧版未知脚本。确认 Vercel 等独立发布通道不会在维护期间提前切换、连接受影响的生产库或与旧读写器混用集合。
3. 在维护窗口内暂停旧读写和消费者、核对下方重复版本查询，完成同一时间点的数据库与 Qdrant 备份并确认可恢复。使用 Actions → Docker Release → Run workflow，选择 main 并勾选 `confirm_index_cutover`。有冲突时先处理，不勾选。
4. [定向升级](../../scripts/deploy/upgrade-post-index.ts) 只接受已知旧结构、已升级结构或两步间的中间状态；新增唯一索引时在同一条 ALTER 中替换旧索引，再创建索引任务表。MySQL DDL 隐式提交，失败不得假定自动回滚；核实差异后可重复执行。差异超出本次范围时停止，绝不全局接受数据损失。核验后按构建 digest 部署，校验实际容器镜像和健康状态。
5. 验收文章保存、索引代次、旧链接、服务健康与回退方案后，再恢复写入，在仓库 Actions Variables 中设置 `POST_INDEX_CUTOVER_COMPLETE=true`。此后普通发布只读比较生产 Schema，有差异即停止；未来其他结构变更须单独审查和迁移。需要暂停后续自动发布时移除该变量。回退按[向量上线与回退](../designs/vector/queue.md)执行，不能直接让旧读写器访问已包含暂存切片的集合。

## Prisma Client 使用

业务代码统一复用：

```typescript
import { prisma } from '@/lib/prisma';
```

需要延迟初始化的旧调用可使用 `getPrisma()`，但不要直接 `new PrismaClient()`。开发环境通过 `global.prisma` 复用连接；生成 Client 后若 delegate 仍是旧版本，重启 dev server。

查询规则：

- 用 `select` 限定返回字段，避免返回密码、API key、Token 等敏感列。
- 列表接口必须分页并设置稳定排序。
- 独立写操作需要原子性时使用 `$transaction`。
- 避免 N+1；合理使用 relation `include`、聚合或批量查询。
- 批量写入优先 `createMany` / `updateMany`，同时确认返回值语义。
- 用户输入不得拼接进 `$queryRawUnsafe` / `$executeRawUnsafe`。

## Schema 变更检查

- 是否修改了正确的模块文件？
- model / field 映射是否与现有物理表一致？
- relation、unique、index 与删除行为是否完整？
- 草稿公开预览是否只签名草稿 ID 与有效期，且不将预览参数或敏感内容持久化？
- 是否影响 seed、同步脚本、权限注册或队列恢复？
- 是否运行 format、validate、`pnpm prisma:push`（或如实记录 `DATABASE_URL` / 连接阻塞）、generate、typecheck？
- 是否同步更新 `docs/rules/`、相关设计文档和 README？
- 生产同步前是否完成备份和 destructive change 审查？

## 相关文档

- [Prisma 版本与项目配置](../reference/PRISMA_VERSION_NOTE.md)
- [实体变更日志设计](../designs/features/entity-change-design.md)
- [评论系统设计](../designs/features/comment-system-design.md)
- [合集功能设计](../designs/features/collection-design.md)
- [后台任务队列系统](../designs/infra/task-queue.md)
- [Agent 聊天系统](../designs/chat/rag-chat.md)

最后更新：2026-12-13。

`prisma/schema/persona.prisma` 中的 `TbPersonaRun` 和 `TbPersonaVersion` 是旧版会话整理流程留下的历史表，当前博客运行时不再使用。保留 Prisma 模型以避免同步时删除包含历史记录的表；相关旧提示词、场景绑定和 `persona.policy` 配置已从开发库清理。

### 文章索引任务

TbPostIndexJob 使用 post_id 主键合并任务，按 state 与 available_at 扫描。写入顺序为文章行、版本或关联、索引任务。版本分配前锁定文章行，TbPostVersion 通过 (post_id, version) 联合唯一约束拦截绕过应用锁的重复写入。详见[发布、验证和回退](../designs/vector/queue.md)。

### 已有文章版本表的升级检查

暂停写入并备份后，在目标库执行只读检查。空结果表示当前没有重复版本。

```sql
SELECT post_id, version, COUNT(*) AS copies
FROM tb_post_version
GROUP BY post_id, version
HAVING COUNT(*) > 1;
```

如有结果，停止同步并按记录 ID、时间、内容和引用核对冲突，保留完整历史，不自动覆盖或删除。复查通过后检查 Prisma 差异，确认仅包含预期变更再同步。不要自动接受数据丢失提示。用 `SHOW INDEX FROM tb_post_version` 核对唯一索引的字段顺序及 Non_unique = 0。应用回退时可保留该约束。
