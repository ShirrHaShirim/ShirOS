# ShirOS v0.6.0：统一记忆架构首个兼容增量

本版本根据 Step Five 讨论启动重构。它交付可使用的存储、接口、审核与恢复基础，不宣称整份长期路线图已经完成。原通用记忆、音乐、文件、标签及客户端身份沿用；旧接口继续提供。

## 分层与权威存储

- L2 Detailed Memory：现有正式 Memory，保留全部 ID、正文、修订、证据等级和来源。音乐档案由音乐库持有，通过 `shiros://music/UUID` 引用，绝不复制成普通 Memory。
- L1 Domain Synthesis：受治理顶层标签下的领域综述。独立保存综述修订和全部依赖引用，综合长期情况、当前状态、变化、例外与未完成事项。
- L0 Global Core：经明确确认的全局核心候选与正式修订。依赖 L1 版本；普通 L2 写入、日常维护和 L1 发布均不会自动改写它。
- Evidence Store：既有 Source、来源记录和原件文件库。它独立于三层；L1/L0 的正文是综合判断，来源通过依赖引用保留，不伪造原始对话。

旧 `Summary` / `Snapshot` 表仍供旧上下文接口兼容使用，它们**不是**本版的新 L1/L0。新入口明确返回 `legacy_summary_is_l1=false`，不会把旧截断结果包装成领域综述。

当前 Canonical L2 适配器包括通用记忆与音乐；论文、研究、Git/Obsidian 文档的外部权威对象及项目过滤仍需下一阶段适配，不假装全部专业库已经实现。

## 领域治理与客户端流程

桌面「知识维护」页可将现有顶层标签显式启用为领域。只由本机管理员治理，不自动把每个标签注册成领域。音乐档案最多绑定一个维护领域；这个映射不会更改音乐的 Genre 或私人标签。

ChatGPT、Work、Codex、DeepSeek Harness、OpenCode 使用同一维护服务和契约。身份、Scope、权限从服务端绑定，客户端不能在 payload 中指定。reader 只读，proposer/editor 可以领取任务和提交候选。现行发布流程取决于本机所有者设置的发布策略。每日、每周及接力任务使用[领域综述维护提示词](chatgpt-tasks-maintenance.txt)。

每日和每周维护先读一次 `status`，从 `l1_maintenance` 与 `knowledge_publication_mode` 取得权限和策略，然后直接调用 `knowledge_maintain("schedule", {"reason":"daily"})` 或 weekly。策略字段缺失时才用 `knowledge_query("publication-policy", {})` 补读。领取任务后分页读取 L2 证据、保存进度并提交综述。在 automatic 模式，服务于同一事务内发布草稿；在 manual 模式，所有者在本机查看草稿与依赖后审核发布。

本版提供客户端提交的综合草稿，不内置调用付费模型，也不以拼接或 Mock 假装已生成正式 L1。尚未自动生成任何真实领域综述，也未批量改写已有记忆。

## MCP / API

新增两个 MCP 工具，原 20 个工具继续兼容，共 22 个：

| 工具 | action | 作用 |
|---|---|---|
| knowledge_query | domains | 领域目录、层级状态 |
| knowledge_query | publication-policy | 读取当前发布策略 mode |
| knowledge_query | schedule-preview | 只读预检 daily 或 weekly 调度，按领域显示预计新建、复用或无变化；定时执行直接调用 schedule |
| knowledge_query | search / object | 跨记忆与音乐检索、准确读取权威记录 |
| knowledge_query | layers | L1/L0 修订、依赖、过期状态 |
| knowledge_query | jobs / evidence | jobs 分页列出任务元数据，evidence 按任务 ID 读取状态、草稿、分页证据与进度 |
| knowledge_query | context | 按领域编译新层级与瞬时查询上下文 |
| knowledge_maintain | enqueue | 建立幂等任务，reason 支持 manual/daily/weekly/milestone/rebuild |
| knowledge_maintain | claim / checkpoint | 领取任务、保存可恢复的工作进度 |
| knowledge_maintain | draft | 提交完整候选，返回 published 或 awaiting_review |
| knowledge_maintain | publish | automatic 模式可凭任务 ID 和 expected_revision 发布现有草稿 |
| knowledge_maintain | cancel / schedule | 取消任务；检查全部已启用领域并排队 |

本机 `/ui-api/knowledge/{action}` 使用同一服务，额外提供管理员 `domain-enable`、策略设置与人工审核入口。manual 模式下，L0 的本机人工发布需要管理员权限和 `confirm=true`。日常与每周的 schedule 只排领域 L1。

`KnowledgeRequest` 禁止多余字段。列表默认 20、最多 100，单领域当前最多 2000 个详细对象，超限明确报错，不能把截断包当成全部领域证据。草稿正文及进度均通过 Privacy Gate。

### 维护候选示例

读取发布策略后，调用 `knowledge_query("domains", {})` 获得已经由本机启用的领域 ID。

```json
{"action":"enqueue","payload":{"domain_id":"领域 UUID","request_id":"新请求 UUID","reason":"manual"}}
```

维护明确包含 L0 时，先复核所有启用领域的当前 L1。全局任务使用 `layer="L0"` 并省略 `domain_id`。为这次建任务生成一个 UUID，结果未知时重用该 UUID。

```json
{"action":"enqueue","payload":{"layer":"L0","reason":"daily","request_id":"本次请求 UUID"}}
```

之后用返回的任务 UUID 调用 `claim`。调用 `evidence` 时必须遍历分页；每条依赖包含 canonical owner、对象 ID、revision、Source ID。音乐具体评价与历史可按对象调用 `object`。

用 `knowledge_maintain` 的 `checkpoint` 动作提交进度。例如，实际已核对前 12 项时可使用以下 payload：

```json
{"id":"任务 UUID","progress":{"next_offset":"12","checked":"本页核对摘要"}}
```

每次提交包含 1–8 项的完整进度对象。接力时重新领取原任务，核对 `claim.progress` 或 `evidence.progress` 后继续。任务的正式依赖检查点在发布时推进。

`draft` 的 body 必须包含五个非空段落：

```json
{
  "id":"任务 UUID",
  "body":{
    "long_term":"有依据的长期规律、目标与发展脉络",
    "current":"当前状态和证据支持的综合判断",
    "changes":"重要变化、演变与纠正，保留时间和前后关系",
    "exceptions":"例外、矛盾、约束和证据不足之处",
    "unfinished":"仍未完成或需要核验的事项"
  }
}
```

五段须综合当前证据。按 draft 响应汇报结果。返回 `published` 表示正式发布，`checkpoint_advanced=false` 表示沿用原修订。返回 `awaiting_review` 表示草稿已提交，等待本机审核。发布保留 `model_guess` 证据等级。

## 过期、版本与恢复

依赖指纹覆盖领域配置、可见 L2 集合、对象修订、来源及音乐证据可用性。隐藏、撤销、增删关联或 L2/音乐修订后，查询立即显示受影响综述过期；不需要模型先发现变化。

2026-11-07 更新：过期与正文可见性分开处理。本机所有者界面保留已发布正文、历史版本和版本对照，逐版显示 `stale`，标明依赖已变化。模型的 domains/layers/context 等常规查询仍隐藏过期正文；只有 `knowledge_query("versions", {"id":"<综述 head UUID>","include_stale":true,"offset":0,"limit":20})` 才按指定综述读取过期历史，仍检查来源撤销与可见性。每版返回 `stale` 和 `body_status`（available / stale_hidden / dependency_unavailable），历史正文不代表当前有效结论。

记忆依赖还包括当前证据状态、可见性记录、标签调整记录及标签归属。正式记忆新增、撤销、修改正文/标题/来源、重新分级或调整标签后，下一次查询即重新判定相关领域过期；跨领域移动影响前后两个领域，其他领域不受影响。L0 随受影响的 L1 过期。本次扩展依赖指纹后，按旧指纹生成的综述需要重新核对。候选尚未发布不改变正式记忆依赖。

同一领域只允许一个活动任务；相同 request_id 返回同一任务，改变请求内容拒绝。新依赖使旧任务失效时，保留旧任务与审计，取消旧任务并建立新任务。领取租约为 15 分钟；过期后其他授权客户端可接力，保存的 progress 保留。发布前重新比较依赖及基础 revision，拒绝覆盖已改变的结果。

progress 是工作进度，不是成功检查点。只有正式发布才推进 head checkpoint。每日无变化不产生新任务；每周可建立审核任务，但相同正文和依赖不重复产生修订。任务、草稿及动作日志持久化，综述修订和审计采用不可变历史表。

### 查一次维护调用的结果

在工程目录读取最近的 MCP 知识调用。时间为 UTC，上海时间需加 8 小时。

```powershell
.\.venv\Scripts\python.exe -m shiros.mcp_trace --limit 40
```

按 `client`、`tool`、`action` 和时间找到目标，再用 `call_id` 对照 `started` 与终态。终态含 `duration_ms`，业务错误另含 `code`。正式调度完成记录包含 `total`、`states`、`created`、`reused`；预检记录包含 `counts`。只有 `started` 时仅能确认本机已接到调用，终态缺失。无匹配记录时，结合连接器原始错误和隧道转发时间定位。

本机数据库 `.local/runtime/mcp-knowledge.sqlite3` 保留最近 4096 条事件，覆盖经过 MCP 的 `knowledge_query` 和 `knowledge_maintain`。外部排队脚本直接调用服务，运行结果见该次标准输出。

当前提供版本历史与重建；没有一键回滚到旧正文，避免绕开当前依赖审核。失败原因通过接口返回，尚未提供完整的运营告警面板或模型语义冲突检测器。

## 主题修复

配色从仅依赖 localStorage 改为由 `workspace_preferences` 按 scope + actor 保存。工作台 POST `/ui-api/preferences/theme` 读取，传入 `theme` 保存；仅允许五种配色，沿用本机会话鉴权。新桌面进程、新端口、新浏览环境都能读取同一个用户偏好。

localStorage 保留作为启动缓存。桌面 WebView 使用专用持久目录，减少其他外观偏好丢失；授权会话仍使用既有短期 token，不把 token 放进报告或同步到 GitHub。

## 验收与后续

新增迁移 `0014_knowledge_layers` 是附加表，不修改任何旧记录。升级前真实备份已在独立数据库恢复，七类旧数据校验一致；在恢复副本上验证升级、回退、再升级，旧数据校验仍一致。

已通过真实 PostgreSQL 测试：跨会话主题保留、L1 依赖与审核、L0 确认、隐藏证据阻断历史正文、任务幂等、五种客户端身份、并发租约争抢、过期接力和音乐权威引用。真实 WebView 验证已选择主题后完全退出，在全新临时 WebView 进程中仍恢复相同主题。

仍待后续：模型自动生成与质量评估、专业论文/研究适配、项目过滤、自动候选提取与语义冲突、完整差异预览、跨系统投影，以及 ChatGPT Tasks 真实定时执行环境的接入验收。
