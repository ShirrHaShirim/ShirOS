# Shared Memory Clients — 0.7.20

MCP 客户端通过同一 MemoryGateway 与领域服务访问 ShirOS。Profile 名称是本机独立身份配置，不证明某个外部产品已经连接。

## 初始化与授权

先准备数据库并迁移，再创建只读客户端：

```powershell
uv run python scripts/mcp_shiros_client.py init --client codex
uv run python scripts/mcp_shiros_client.py status --client codex
```

支持的标识：`codex`、`chatgpt`、`work`、`deepseek`、`opencode`、`deepseek-harness`、`antigravity`、`gemini-desktop`、`claude-desktop`、`zcode`、`mcode`。私密 Profile 位于 `.local/memory-clients/`，包含服务端绑定的 actor、scope 和 token，不提交、不共享。

本机所有者按需求分别授权：

```powershell
uv run python scripts/mcp_shiros_client.py access --client codex --mode proposer
uv run python scripts/mcp_shiros_client.py access --client codex --mode editor
uv run python scripts/mcp_shiros_client.py music-access --client codex --music enabled
```

Reader 只读；proposer 可以提交受服务端政策检查的候选；editor 可以按明确请求修订或撤销记忆。角色不授予审核、管理员、原始 SQL 或任意文件访问。音乐写入是独立 capability。

降回 `--mode reader`、使用 `--music disabled` 或 `revoke --client codex` 可以收回对应权限。收回后已有进程的后续操作仍会重新检查授权。

## 本地 stdio

在客户端中注册以下命令；路径改为实际克隆位置：

```json
{
  "mcpServers": {
    "shiros": {
      "command": "<repo>/.venv/Scripts/python.exe",
      "args": ["<repo>/scripts/mcp_shiros_client.py", "serve", "--client", "codex"]
    }
  }
}
```

Unix 使用 `.venv/bin/python`。需要其他客户端时替换标识，先创建其独立 Profile。OpenCode 使用其自己的 `mcp` 配置形状，不能原样复制通用 `mcpServers` JSON：

```json
{
  "mcp": {
    "shiros": {
      "type": "local",
      "command": ["<repo>/.venv/Scripts/python.exe", "<repo>/scripts/mcp_shiros_client.py", "serve", "--client", "opencode"],
      "enabled": true
    }
  }
}
```

以上为模板，不包含维护者的本机配置。支持本地 MCP 的客户端负责启动进程；仅生成 JSON 不等于实际连接。

## HTTP 与外部连接

```powershell
uv run python scripts/mcp_shiros_client.py serve --client chatgpt --transport http --port 8002
```

HTTP 保持 loopback 和 bearer 认证。外部产品若要求远程 URL，应另行部署符合其认证要求的受控通道；不能直接公开裸端口或把 stdio JSON 填作服务器 URL。既有隧道是本机可选配置，不在仓库附带凭据。

## 按问题检索原文

Agent 使用 `rag_search` 从数学知识卡和普通记忆中找回答问题的原文。省略 `sources` 同查两库，传 `["knowledge"]` 或 `["memory"]` 限定范围。默认使用深入搜索，返回最多 8 项证据，正文预算合计 8,000 个字符，可用 `context_chars` 调整，上限 48,000。返回的 `start` 含、`end` 不含，按 Unicode 字符定位于当前版本的检索全文。知识卡的正文位于开头，独立摘要与 Lean 源码追加在各自标题下。

```json
{"query":"König 定理怎样构造对角元？","sources":["knowledge"],"limit":5,"context_chars":6000}
```

桌面的「问知识库」与 MCP 搜索使用三种强度。省略强度时使用深入搜索。

| 强度 | MCP 参数 | 如何搜索 |
| --- | --- | --- |
| 轻度 | `mode="light"` | 原问直接进行关键词匹配和 E5 语义匹配，适合名称、术语和日常查找。 |
| 中度 | `mode="medium"` | 在轻度召回的候选中，用 MiniLM 将原问与每个片段配对评分，适合区分相近定义、证明或作品。 |
| 深入 | `mode="deep"` | 本机 Gemma 提出补充检索式，原问和改写分别召回。MiniLM 按原问排序后，学术知识卡还会按标题反查和首段内容再排一次。 |

例如，提问只描述“双向连续且互逆”时，第一轮可能先找到讲连续映射的综述。深入搜索会查看靠前的 8 张知识卡，从它们的标题中找出库内名称唯一的独立卡，例如《同胚》。接着把最多 8 张新找到的卡与首轮靠前的 16 张放在一起，用原问评估首段；已有评分可直接复用。明确询问定义或术语时，定义段的匹配也参与排序。Agent 收到的仍是可按修订与字符位置回读的正文片段。记忆与知识一起查询时，只在知识卡的位置间调整顺序。各结果共用字符预算，知识卡变长或变短也可能改变同一记忆片段的摘录长度。

例如 `rag_search(query="两种对称变换何时把一个点送到同一处？", sources=["knowledge"], mode="deep")`。在桌面可以展开「查看 Gemma 检索式」。Agent 可读 `query_expansion` 确认改写是否实际参与，按 `citation` 读回正文。Gemma 返回空串、复述原问、返回拒答套话，或改写丢失中文问题里可识别的拉丁字母专名或编号时，深入搜索会继续用原问召回和精排。Gemma 忙碌或离线时也采用原问。原有 `hybrid`、`semantic`、`keyword` 仍可用于显式指定段落检索方式。

三档也用于记忆搜索、上下文、文件名、学术卡片目录及链接目标、知识和归档搜索、音乐和艺术资料检索，以及财务流水的分类或类型检索。支持搜索的 MCP 工具可以传顶层 `mode`。例如 `music_query(action="list", payload={"kind":"work","query":"钢琴协奏曲"}, mode="medium")`。各业务目录先按权限、实体类型和已有筛选取得候选，再在有限窗口内计算相关性。文件检索使用文件名等元数据。空查询浏览、显式目录排序和直接按 ID 读取保留原有行为。独立连接器目录的 `mcode_connector_tools(keyword=..., mode=...)` 在已发现的工具名称与说明中排序。

当前 `rag_search` 的规划由 ShirOS 独立运行的 Gemma 3 4B 完成，省略 `backend` 即可。查询改写、扩展、模型调用及降级信息以本次返回的 `trace` 为准。独立业务目录的单句改写器使用 `shiros-retriever:4b` 权重。模型 ID 是本地登记名，历史打包脚本及提示文件仅供追溯。参见[部署与验证](standalone-inference.md)。

本机研究目录 `.local/gemma-retrieval-v2/weights/` 保存已逐字节核对的 `retriever-study2.gguf`、训练脚本 `train_candidate.py`、打包注册脚本 `register.py` 和校验记录 `package-audit.json`。同目录 `RESULT.md` 记录权重验证结果。固定题集上的目标卡排名、原文引用回读，以及原权重／新权重和原提示／新提示的四组对照，见本机 `.local/gemma-retrieval-v2/eval/RESULT.md`；逐题数据可用同目录的 `compare.py` 汇总。

Agent 从结果中选取支持回答的段落。要补齐假设、定义或证明步骤，调用 `rag_read`，传入结果的 `citation` 和相邻段数 `before`、`after`；长文可沿返回的续读引用翻页。如果原文给出了定义，问题涉及的证明或反例仍缺失，可沿用卡片里的术语、符号或中文名称再查一次。引用随答案一起返回，方便读者核对。学术工具 `kb_query` 也支持 `retrieve` 与 `read_passage`。文档修订后应重新检索，以取得当前引用。

本地部署先运行以下命令准备模型、迁移数据库并建立索引。模型下载完成后，正文、提问和向量计算都在本机。工作台在后台补索引，`rag-status` 可查看各库的已索引、排除和待处理数量。

```powershell
uv sync
uv run python scripts/setup_rag_model.py --reranker
uv run shiros migrate
uv run shiros rag-index
uv run shiros rag-status
```

## 验收

分开检查 Profile 创建、initialize、tools/list、status 和客户端内实际调用。用 rag_search 检索一段正文，再用该结果的 citation 调用 rag_read 并核对原文位置。具体能力受角色和 capability 限制。检查 proposal 的 `applied/pending/blocked`，不把待审候选报为正式记忆。证据等级调整使用 `set_evidence_level`，需要显式用户请求；E5 还需 `confirm=true`。

文件和财务写入独立授权：

```powershell
uv run python scripts/mcp_shiros_client.py file-access --client chatgpt --files enabled
uv run python scripts/mcp_shiros_client.py finance-access --client chatgpt --finance enabled
```

将 `enabled` 改为 `disabled` 可收回对应权限。`write_file` 支持新建及按版本或 SHA256 校验后改写；`file_versions` 和 `read_file(revision=...)` 可读取保留的历史。模型引用文件证据时，应把 `read_file` 返回的版本化 locator 放进 `evidence_ids`。`finance_query` / `finance_mutate` 操作独立的个人账本，支持账户、收支、转账和更正流水。

Claude Desktop 配置见 [接入说明](claude-desktop-mcp.md)。Gemini 桌面支持情况见 [接入边界](gemini-desktop-mcp.md)。完整工具与传输契约见 [MCP README](../src/shiros/adapters/mcp/README.md)。
