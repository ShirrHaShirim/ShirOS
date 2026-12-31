# Claude Desktop 接入 ShirOS

Claude Desktop 通过本地 stdio 连接现有 ShirOS MCP，使用独立的 `claude-desktop` 身份。无需另起 HTTP 服务或公网隧道。

## 初始化

在 ShirOS 仓库根目录运行，先安装依赖并完成数据库迁移：

```powershell
& .venv/Scripts/python.exe scripts/mcp_shiros_client.py init --client claude-desktop
& .venv/Scripts/python.exe scripts/mcp_shiros_client.py status --client claude-desktop
```

`init` 创建只读身份；已存在的身份不要重复初始化，以免重置其授权。只读身份可查询授权范围内的记忆、知识与音乐资料。服务仍列出全部 25 个工具，写入操作由服务端授权控制。

## Claude 配置

在 Claude Desktop 的 **Settings → Developer → Edit Config** 打开当前应用实际使用的 `claude_desktop_config.json`，将下面的 `shiros` 项合入 `mcpServers`，保留其他设置。把 `<repo>` 替换为本机仓库的绝对路径；路径含空格时也无需在 JSON 字符串内另加引号。

```json
{
  "mcpServers": {
    "shiros": {
      "command": "<repo>/.venv/Scripts/python.exe",
      "args": [
        "<repo>/scripts/mcp_shiros_client.py",
        "serve",
        "--client",
        "claude-desktop"
      ],
      "env": {"PYTHONUTF8": "1"}
    }
  }
}
```

传统 Windows 安装通常使用 `%APPDATA%/Claude/claude_desktop_config.json`。MSIX 安装可能迁移数据目录，不能只凭这个默认路径创建配置。本次核对的 2.42304.2 安装已迁至 `%LOCALAPPDATA%/Claude-Data/<package-family>/claude_desktop_config.json`；以应用的 Edit Config 与启动日志为准。

保存后完全退出并重新打开 Claude Desktop。在新聊天中请求：

> 调用 ShirOS 的 status，确认 client 是 claude-desktop；然后 search 检索“ShirOS”，只概述找到的结果，未找到就说明未找到。

只有 Claude 内真实调用成功后，才确认桌面端接入完成。命令行协议验收只能证明该启动命令可用。排错可查看 Claude 的 `mcp.log` 与 `mcp-server-shiros.log`；该版本 MSIX 的日志位于 `%LOCALAPPDATA%/Claude/logs`。

## 按需授权

所有者需要 Claude 提交记忆候选时执行：

```powershell
& .venv/Scripts/python.exe scripts/mcp_shiros_client.py access --client claude-desktop --mode proposer
```

编辑已有记忆需要单独的 `--mode editor`；曲库写入另用 `music-access --client claude-desktop --music enabled`。接入本身不自动授予这两项权限。候选返回 `pending` 表示仍待审核，不能当作正式记忆已保存。

## 参考

- [MCP 官方：连接本地服务器](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
- [Claude 官方：桌面与远程连接器](https://support.claude.com/en/articles/11725091-when-to-use-desktop-and-web-connectors)
