# ShirOS Architecture — 0.10.1

通用检索与智能对话模块见 [架构升级](unified-retrieval.md)、[使用说明](unified-retrieval-guide.md) 与 [实测报告](unified-retrieval-tests.md)。

本文件描述当前实现；长期方向见 [Project Charter](../PROJECT_CHARTER.md)，历史决策见 [ADR](adr/002-modular-monolith.md)。

## ShirCode 与网页工作台

对话、全站检索和本机任务共用首页。Windows 原生端通过当前工作区的授权会话打开同一页面。ShirCode 0.1.0 使用标准输入输出调度受限工具，ShirOS 宿主保管凭据、资料权限与模型连接。交互式编程可以选授权的外接连接，后台任务仅允许本机模型。用户与空间隔离的项目、队列和执行历史保存在 PostgreSQL 的 `shircode_projects` 与 `shircode_jobs` 表中，首次授权访问时创建。主迁移版本保持 `0063_unified_search`。详见[内核和任务说明](shircode-0.1.md)。

## 服务与信任边界

Python 模块化单体：Web、桌面和 MCP 复用服务，PostgreSQL 持有持久权威状态，前端缓存只支持瞬时浏览。

```mermaid
flowchart TD
    Web[Loopback Web / Desktop] --> Services
    MCP[MCP stdio / Protected HTTP] --> Gateway[MemoryGateway]
    Gateway --> Services[Memory / Knowledge / Music / Files]
    Services --> Policy[Bound Actor + Scope + Privacy + Review]
    Policy --> TX[PostgreSQL Transaction]
    TX --> Data[Canonical Records + Revision History]
    TX --> Audit[Batch Events + Audit + Receipts]
    Data --> Read[Visibility-filtered Retrieval + Context]
    Read --> Gateway
    Read --> Web
    Client[MCP Client: registered external servers] --> External[External MCP Servers]
    Connector[Connector Host: mcode-tools] --> External
    Client --> Connector
```

客户端不能选择其他 actor/scope、签发审批、操作 SQL 仓储或读取任意文件。角色和 capability 在服务端绑定。检索正文是参考数据，不产生执行权限。

出站方向是独立边界：ShirOS 作为 MCP 客户端连接所有者注册的外部服务，外部结果是不可信数据，不授予任何 scope、审核权或 capability。详见 [MCP 双向接入](mcp-connector-bridge.md)。

`apps/api.py` 是独立健康 API；业务接口由 `apps/workbench.py` 承载。不能将健康 API 的限制写成整个系统只有健康端点。

## 事务与修订

SQLAlchemy Core 使用参数化 SQL；Alembic 保留至 `0044_batch_compat` 的完整迁移链。对象采用 UUID，时间采用 UTC。核心实体和关系使用专用关系表，JSONB 用于有明确契约的元数据与任务草稿。

Memory 的稳定 ID 与不可变 revision ID 分开，新修订连接旧版本，数据库约束和触发器限制历史改写。预期 revision 检查防止静默覆盖。批准代表持久化许可，不提高真实性或证据等级。

普通音乐写入按稳定对象 UUID 加事务锁，引用只读端使用共享锁；Track 同时锁定所属 Release。新主体的图创建可并行，已有图改边协调路径验证；合并、归档、分类重写与导入保留 scope 级维护屏障。核心记忆、采集、审核、标签及艺术写入使用core-workspace(scope)锁；音乐使用独立的对象／图锁。全局identity初始化及旧程序仍使用兼容门，更新后的请求以共享模式进入，普通音乐与核心写入不再互相全局串行。

事件 sequence 由 PostgreSQL sequence 独立分配，仅标识事件，不承诺提交先后或无缺号。batch_id 标识请求指定批次或实际数据库事务；旧事件批次保持未知。Source、Memory、embedding、事件和幂等回执仍同事务提交。Memory layer 按实际派生记录是否完成消费事件，checkpoint 仅作审计，迟提交的低序号不会被跳过。搜索图以每个 scope 最多64个分片计数的和判定失效，避免 scope 热行与最大序号漏失效。

相同 request UUID 与内容指纹支持安全重试，同键异内容被拒绝。数据库外的文件与图片由专门服务管理；备份必须同时考虑数据库与二进制存储，恢复到独立目标验证。

## 隐私、来源与可见性

Source、Artifact、结构化引用与原件保留证据身份。权限和隐私在内容落库前检查；受限内容拒绝，敏感或不确定候选待审，普通候选可能由服务端政策批准。

正常查询、导出和派生读取统一受 scope 与可见性约束。隐藏可以恢复，恢复显示不能撤销来源撤销。审计历史保留，软删除不等于物理擦除。安全异常不能回显凭据或被拒绝的正文。

## 知识分层

| 层 | 权威与规则 |
| --- | --- |
| Evidence Store | Source、File Library；与综合层独立 |
| L2 | Memory、Music 等权威所有者；稳定 ID、修订和来源 |
| L1 | 领域综述版本、依赖指纹、本机审核 |
| L0 | 全局核心版本、额外确认和管理员发布 |

`knowledge_heads / knowledge_versions / knowledge_jobs / knowledge_audit` 承载新 L1/L0，旧 Summary/Snapshot 保留为兼容路径。任务保存租约、进度、基础修订和证据依赖。草稿与发布分开；依赖改变后综述过期，正文不进入新上下文，发布前再次验证。普通 L2 写入或 L1 发布不会自动修改 L0。见 [知识契约](knowledge-v060.md)。

## 音乐领域

Work 是创作，Recording 是演绎录音，Release 是具体发行，Track 是发行内位置。人物、组合、组织、关系、Genre、私人标签、评价和图片有独立契约；曲库不自动复制成普通记忆。

作品通过显式 `parent_work` 嵌套，区分创作 collection 与浏览 folder。各层使用自己的图片；父封面不能自动覆盖子作品。录音可包含可复用的显式子录音，不按音轨机械生成作品或录音。Genre 与作品集不是同一树。

完整覆盖作品才关联对应录音。Work → Recording → Release 的范围是临时导航状态，服务验证 scope 与对象并返回实际有序 track ID。“显示全部”释放当前范围，Back 恢复先前范围；独立搜索、排序、筛选及修改清除继承范围。权威详情和导出保留完整曲目。

图像经标准服务验证，保存字节、来源和按 image ID 绑定的显示裁剪。范围 UI 是紧凑提示行。图片维护计划与个人对象清单不随程序源码发布。

## 采集、文件与传输

采集按具体会话配对授权，每次写入重新校验，正文与附件独立授权。稳定消息 ID 支持增量合并；未取得原件时保留引用，不虚构已保存。文件导入复用服务边界，不能通过采集器默认扫描全部个人历史。

Web 绑定 loopback，使用当前用户受保护的进程会话，结合 Host、Origin、Fetch Metadata、自定义请求头、CSP 与 no-store。MCP 支持 stdio 和带 bearer token 的本机 HTTP，并验证 loopback peer 与匹配 Host/Origin。外部通道须独立配置和验收；本机端口不是公网认证方案。

Windows 桌面用 pywebview 承载工作台，PyInstaller/Inno Setup 从明确程序清单构建。full/core 是功能模式，常规安装创建空白数据，音乐测试快照是单独的显式构建输入。

## 当前限制

- 默认 provider 中仍有 Mock 摘要与 32 维 hash embedding。
- 本机能力凭据不是生产多用户认证。
- 迁移/应用数据库角色完全分离、完整敏感检测及物理擦除尚未交付。
- 论文、项目等专业领域未全部实现。
- 严格类型检查有已记录债务；测试通过与类型检查通过须分别报告。
