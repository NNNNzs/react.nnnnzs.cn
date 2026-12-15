# 数字人审批：Hermes 每日检查与切换

适用 [#36](https://github.com/NNNNzs/react.nnnnzs.cn/issues/36)。博客是审批记录的唯一新入口；邮件切换前，旧链路仍是既有批次的权威来源。博客不负责 OpenViking 私有数据、发布凭据、定时任务或微信。公开资料格式沿用 [#18](https://github.com/NNNNzs/react.nnnnzs.cn/issues/18)，不变更 `/chat`。

## 运行边界

[worker](../../scripts/persona-approval-hermes.mjs) 在 Hermes 主机单次运行，要求 Node.js 24、仓库锁定的 MCP SDK。只把下面第一条命令用于离线验证。后两条命令要求主机已有受控适配器；`daily` 可以实际写入、发布和发送消息，必须先在隔离环境演练并获准切换。

```sh
node --test scripts/persona-approval-hermes.test.cjs
node scripts/persona-approval-hermes.mjs inventory
node scripts/persona-approval-hermes.mjs daily
```

| 配置 | 说明 |
| --- | --- |
| `HERMES_PERSONA_ADAPTER` | 受信任的本机 ESM 文件绝对路径，只有 Hermes 运维身份可写，不从候选、网络或命令行接收 |
| `HERMES_PERSONA_ORIGIN` | 已核对的 HTTPS 博客源，例如 `https://www.nnnnzs.cn`，不带路径或末尾斜杠 |
| `PERSONA_APPROVAL_HERMES_TOKEN` | 服务端与 Hermes 独享的独立随机凭据，43–160 个 base64url 字符，不能复用 reader、站长 Cookie 或私有侧凭据 |
| `HERMES_PERSONA_JOURNAL` | 独占本机持久盘上的 SQLite 绝对路径；目录限本用户读写，定期加密备份。不要存到博客仓库、容器临时盘或共享网络盘 |
| `HERMES_PERSONA_ENABLED` | 默认不开启；仅在确认切换时设为 `1`。不要在博客构建、部署或测试进程中设置 |

按主机现有调度配置每日一次，时区使用站长选定的本地时区。锁文件保证同主机不重入；不要在不同主机并行使用不同账本。检查非零退出，不自动清空状态重试。日志只记录阶段和不透明编号，不记录源内容、返回体、请求头或完整异常。

## 私有侧适配器

仓库不假设已有邮件 outbox、微信或发布器的私有文件格式。由 Hermes 主机的受信代码对接下列异步导出函数；未配置时不具备实际发布能力。私有侧负责限制超时、重试和 ACL。

- `inventory()`：只读返回 `{candidates,outbox,approvals}`，各为 `{id,version}` 数组，由私有侧先将重复投递记录按业务键归并；如有互相冲突的决定，先在私有侧停下人工核对。CLI 仅输出数量。可导入 worker 的 `reconcile()` 在本机核对键，不输出到博客。
- `pendingBatches()`（可选，异步生成器）和 `acknowledge(id)`：按本机持久 outbox 枚举已脱敏完整批次 `{id,title,sanitized:true,candidates}`。若已有独立 MCP 录入器，可省略两者。只允许结构化字段 `id,version,summary,score,risk,suggestedLevel,sourceRef,sourceType,sourceDate,generatedBy`；ID 不承载秘密，定位是本地查表用的不透明随机标识，禁止路径、URL、原文和凭据。相同业务版本固定批次 ID、候选 ID 和版本；仅当整批 `ready:true` 入库确认后前移 outbox 游标。每批最多 100 项。
- `review(request)`：按本地映射回查真实版本与审批有效期，独立复核脱敏、授权范围和项目白名单；返回 `approved`、`expired` 或 `withdrawn`，其他结果按失败处理。只接受 `generalized` 或 `summary`；未通过白名单的名称不得发布，不得把审批后的摘要扩大为原文。不可用时抛错。
- `lookup(request)`：使用持久幂等键查询受限发布器。已发布返回 UUID，**确定从未发布**才返回 `null`；未知、并发中或无法查询时抛错，不能盲目重发。
- `publish(request)`：受限发布器按幂等键原子认领，重新验证版本及有效性，合并已有公开资料，只接受获准的 `publicSummary`；同一 UUID 的 profile/feed 写入并校验后，最后更新 `current.json`，返回 UUID。禁止自定义目标路径。
- `verify({...request,publicVersion})`：从公开侧读取并核对清单、匹配的 UUID 文件和获批内容，确认成功才返回 `true`。若已有更新的版本，须借助发布历史对账而非回滚清单。微信和发布器都须按幂等键恢复不确定结果；本机 SQLite 本身不保证跨服务 exactly-once。
- `notify({dedupeKey,text})`：只发送给 Hermes 既有的站长微信收件人，提供持久消息去重；已核实送达才返回 `{delivered:true}`。不接受调用方提供的收件地址。不向群聊转发。

上述 `request` 仅含 `batchId,candidateId,version,sourceRef,level,publicSummary,dedupeKey`。批准不等于已发布。先以独立服务身份扫描 `persona_batch_list`，待审只提醒；已提交后先用 `persona_batch_result` 认领，再读取 `persona_batch_decisions`。拒绝、暂缓、私有不发布；过期或撤回记为跳过。单项失败不掩盖其他项。每次回写使用原 operationId，最终完成或失败均回写并通知。每轮从首个 ID 分页，避免较早的待审批次今天提交却被时间游标漏掉。已完成批次只补发本机未确认的结果提醒。账本只含摘要哈希键、操作 UUID、发布 UUID 和通知标志；若丢失，先恢复账本并核对远端回执，不抢占其他任务。

## 邮件迁移与回滚

1. 切换前只读备份 outbox、`approvals.json`、候选版本和已发布映射，生成私有对账快照，记录切点。不能由缺失审批推断为批准。重复、无版本、孤立引用、中途修改均需核实。无真实主机快照时不得宣称已完成迁移。
2. 对每个 `(id,version)` 记录唯一处理入口。已决定的条目保留原链路审计，未核对过的决定、已发布或在途版本进入人工队列，不能直接转成页面提交。确认未处理的候选才可按稳定映射创建新待审批次。先禁止同一业务键在两条链路同时执行；未获切换确认时只使用合成批次。
3. 隔离验收：校验两端键集合与总数、抽样定位、无重复版本。用手机保存草稿，确认无法从服务身份读取结果；显式提交后运行每日任务，验证拒绝/暂缓不公开、发布 UUID 回读一致、重复轮询静默。模拟连接中断、发布已生效但回包丢失、通知失败后重启验证幂等。私有侧与 reader 分别验证 ACL。保留失败和恢复证据。
4. 确认两端对账无差异、完整链路通过且站长明确同意后，再切换新候选来源并停用旧邮件中继。保留原始邮件、脚本和账本。回滚先暂停新任务，逐项核对在途 operationId 和发布 UUID，已发布条目不得重放。仅将确认未提交、未发布且无在途认领的条目交回原链路；已提交的决定人工对账。撤回已公开内容走受限发布器的新版清单和回读，不能删除审批历史或直接修改 reader。


## 博客侧启用

- 管理入口：`/c/persona-approvals`。在博客运行环境显式设置 `PERSONA_APPROVAL_ADMIN_USER_ID` 为站长的数字用户 ID。账号须保有 `admin` 角色与全量 `user:manage` 权限。未配置时不开放入口。
- MCP 是单独的 `/api/mcp/persona-approval`，不会把工具注册到原有公共 MCP。仅接受配置的 Hermes 服务凭据，不接受站长 Cookie、通用 MCP/OAuth 凭据或 OpenViking reader；应配置全新的随机密钥，不要修改公开资料读取环境。
- 审批新增三张独立表（批次、候选版本去重、审计），不迁移或删除现有 persona / 邮件数据。先用隔离数据库核对 Schema 差异和权限，再按现有发布流程安排上线；本功能不修改自动部署或数据库同步配置。
- 提交前可逐条改；提交后不可编辑。Hermes 认领前可撤回并保留审计；需要重新送审时由私有端生成新候选版本和批次、重新人工提交。认领后不支持博客强制撤回，失效由私有复核处理，已发布撤回走受限发布流程。
