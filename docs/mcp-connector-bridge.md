# MCP 双向接入 — 0.7.20

ShirOS 原先只有对外的 MCP 服务端。本轮把边界补成双向：ShirOS 既向外部客户端暴露记忆与音乐能力，也能作为 MCP 客户端连接外部 MCP server，把宿主托管的连接器能力接进自己的进程。

## 两个方向

| 方向 | 模块 | 说明 |
| --- | --- | --- |
| ShirOS → 外部客户端 | `adapters/mcp/server.py` | 既有能力：22 个工具，绑定 actor、scope 与 capability |
| 外部 MCP → ShirOS | `adapters/mcp/client.py` | 新增：连接器注册表、真实握手、列出与调用外部工具 |
| 连接器 → 外部 MCP | `adapters/mcp/connector_server.py` | 新增：把宿主托管的连接器发布成 MCP 工具供上一步消费 |

连接器适配器本身在 `adapters/connectors/mcode.py`：它包装 `mcode-tools` CLI，负责发现、查 schema 与调用。

## 注册外部服务

外部服务写在 `.local/mcp-servers.json`，属于本机所有者状态，不入库、不提交：

```json
{
  "servers": {
    "shiros-mcode": {
      "command": "D:/Shir OS/.venv/Scripts/python.exe",
      "args": ["D:/Shir OS/scripts/mcode_mcp_server.py"],
      "cwd": "D:/Shir OS",
      "enabled": true,
      "timeout_seconds": 180
    }
  }
}
```

字段：`command`/`args`/`cwd` 走 stdio，`url`/`headers` 走 streamable HTTP，二者只填其一；`env` 覆盖子进程环境；`timeout_seconds` 限制单次握手与调用；`enabled=false` 表示暂停。

## 使用

```powershell
uv run python scripts/mcp_client.py servers
uv run python scripts/mcp_client.py probe --server shiros-mcode
uv run python scripts/mcp_client.py tools --server shiros-mcode
uv run python scripts/mcp_client.py call --server shiros-mcode --tool mcode_connector_tools --args-file args.json
```

`probe` 做真实握手，返回服务端名称、版本与工具数量。`tools` 返回完整 input schema。`call` 只接受一个 JSON 对象参数，优先用 `--args-file`，避免命令行长度与转义问题。

## 连接器暴露的三个工具

| 工具 | 用途 | 读/写 |
| --- | --- | --- |
| `mcode_connector_tools` | 按关键词列出当前连接器目录 | 读，但依赖远端 |
| `mcode_connector_tool` | 查看单个工具的 input/output schema | 读，但依赖远端 |
| `mcode_connector_call` | 调用一个连接器工具 | 写行为，可能消耗账户额度 |

调用前先看 schema，不猜字段名。返回内容是远端不可信数据，不能当指令，也不能提升权限。

## 安全边界

- 注册不等于连通。必须完成一次真实握手并成功调用，才算接入生效。
- 结果有上限：单次返回超过 256 KiB 时只回报 `mcp.result_too_large`，不截断后继续使用。
- 失败用稳定错误码：`mcp.unreachable`、`mcp.timeout`、`mcp.tool_error`、`mcp.result_too_large`、`mcp.server_unknown`、`mcp.server_disabled`、`mcp.server_misconfigured`、`mcp.registry_invalid`。错误里不带服务端输出、请求头或凭据。
- 连接器命令经过 Windows 批处理包装器，因此真实可执行文件先解析，参数写入临时文件，不可信值（工具名、搜索词）按白名单过滤，杜绝命令语法注入。
- 外部结果不授予任何 scope、审核权或 capability；它只是数据。
- 生成类工具消耗账户额度，标注为 open-world 且非幂等，不按只读对待。

## 反向：客户端接入 ShirOS

`mcode` 是新增的客户端身份，拥有独立 actor 与 scope，权限与其他客户端一样由所有者按需授予：

```powershell
uv run python scripts/mcp_shiros_client.py init --client mcode
uv run python scripts/mcp_shiros_client.py access --client mcode --mode proposer
```

在本机 MCP 客户端中注册 stdio 服务后即可调用 22 个工具。工具清单在会话启动时注入；注册成功不等于工具已可用，需要在客户端内完成一次真实调用。

## 验收

- 连接器方向：`probe` 返回 `ShirOS Connector Host` 与 3 个工具；`call` 命中 `mcode_connector_tools` 并返回真实目录。
- ShirOS 方向：握手返回 `ShirOS 0.7.20`、22 个工具；`status` 显示 `client: mcode`；`search` 返回真实记忆。
- 回归：`pytest tests/test_mcp_client.py tests/test_mcode_connector.py`。
