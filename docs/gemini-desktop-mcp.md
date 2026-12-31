# Gemini 通过 HTTPS 接入 ShirOS

2026-10-22：Gemini 的“连接到 MCP 服务器”窗口接收 HTTPS MCP URL。这条路线使用远程 Streamable HTTP 和 OAuth，不读取 Claude Desktop 的本地 stdio 配置。

Google 官方说明要求服务器遵循标准 MCP，并提供动态客户端注册（DCR），或在高级设置中输入预注册客户端凭据。当前实现使用 DCR、OAuth Authorization Code 与 S256 PKCE；无需在 Gemini 的高级设置中预填客户端密码。

## 本机准备

服务器复用独立的 `gemini-desktop` 身份。2026-10-22 已按用户要求开放记忆编辑、音乐写入及艺术写入；敏感记忆仍进入人工审核。`src/shiros/adapters/mcp/remote.py` 为既有工具增加 OAuth 边界，当前公开 25 个工具；本机服务监听 `127.0.0.1:8015`。只有经过认证的请求能执行工具，具体动作仍检查 ShirOS 中该身份的授权。

私密状态保存在 `.local/gemini-remote/`，Windows ACL 限定为本机用户：

- `接入密码.txt`：所有者在 ShirOS 授权页中输入的接入密码。
- `owner.json`：用于验证接入密码的 scrypt 派生值。
- `oauth-<issuer>.sqlite3`：注册客户端和有期限的授权；访问与刷新令牌按摘要索引，不保存原始令牌。
- `runtime.json`、`MCP地址.txt`：启动成功后生成的地址与进程信息。
- `tunnel.log`、`server.log`：排错日志。
- `requests.jsonl`：调用诊断，仅记录时间、预定义的路径/协议方法/工具名、HTTP 状态、耗时及可判定的工具错误标志。不记录参数、记忆正文、请求 ID、查询字符串或凭据；响应过大时不解析工具结果。达到 2 MiB 后轮换，最多保留当前文件和上一份。

这些文件不提交、不粘贴到聊天，也不复制给 Gemini。只有生成的 HTTPS `/mcp` 地址需要填入 Gemini。

## 没有域名的接入步骤

1. 双击仓库根目录的 `启动Gemini接入.cmd`。它运行 `scripts/gemini_mcp.py start`，通过现有 `cloudflared.exe` 建立临时 HTTPS 隧道，再启动 OAuth 服务。
2. 等待窗口打印 `Gemini MCP URL`。脚本会先检查本地服务、公开 OAuth 元数据和匿名请求返回 401，再保存 `MCP地址.txt`。若失败，读取上述日志。
3. 将该 URL 填入 Gemini 的“MCP 服务器网址”，点击“下一步”。无需展开高级设置填写其他凭据。
4. 在随后打开的 **ShirOS 授权页** 输入本机 `接入密码.txt` 中的密码，确认连接。成功后会显示“已授权，正在返回 Gemini”，然后自动跳转；也可点击结果页中的“返回 Gemini”。不要将这个密码填到 Gemini 对话或 URL 中。
5. 使用英文界面的 [Gemini](https://gemini.google.com/app?hl=en)，确认输入框为
   `Ask Gemini`，在新对话输入 `@` 并从菜单点选 ShirOS 应用，然后请求：

   > 调用 ShirOS 的 status，确认 client 为 gemini-desktop；搜索“ShirOS”，并概述实际找到的结果。

Gemini 内实际调用成功后才完成接入验收。启动脚本检查成功只证明公开服务可访问。

临时 Cloudflare 地址在隧道停止或电脑关闭后失效；新建隧道会换地址，需要在 Gemini 中重新关联。该方案没有长期可用性保证。服务使用无状态 JSON 响应，不依赖 Quick Tunnel 不支持的 SSE。长期使用应改为固定域名的受控隧道或服务器。

## 维护

### Tailscale 固定入口（2026-10-23）

当前固定地址为 `https://caesar.tail99a5af.ts.net/mcp`，后端仍只监听本机
`127.0.0.1:8017`。Tailscale 1.104.2 已安装为自动启动的 Windows 服务，设备已加入
用户的 tailnet，Funnel 使用 `--bg --https=443` 转发至该端口。官方说明确认 `--bg`
配置在 Tailscale 重启及设备重启后恢复；电脑仍须开机联网。

`.local/gemini-remote/fixed-endpoint.json` 保存固定 origin 与端口；默认启动命令和
`启动Gemini接入.cmd` 优先使用它。配置无效会报错，不会悄悄退回随机 Cloudflare
地址。显式 `--public-url` 可覆盖保存的地址。换域名后，Gemini 需要重新关联并授权；
原接入密码继续使用，OAuth 授权状态按 issuer 隔离。

Windows 任务 `ShirOS-Gemini-Fixed-MCP` 在当前用户登录后启动后端，每 5 分钟
检查并在后端退出时重启；不需要额外保存 Windows 密码。它使用现有启动脚本，
已运行时只检查本地就绪状态。Tailscale 服务和 Funnel 负责外部转发。

固定入口已通过公网健康检查、OAuth 元数据和匿名拒绝验证，以及独立诊断授权的
24 个工具发现、status、list_memories、search、fetch。诊断授权用后撤销，未改动
记忆数据。

2026-10-23 03:25:00（北京时间），Gemini 在英文新会话中通过应用菜单选中 ShirOS
后，实际调用 `list_memories`，HTTP 200、`tool_error=false`、服务端耗时 359 ms。
用户贴回两条真实记忆，与调用记录对应，固定入口端到端读取验收通过。核对时旧
Cloudflare 后端已不可用，且没有未过期访问令牌；本轮记录对应新的固定入口。

同一次排查中，中文界面会话虽已授权并发现工具，仍自述没有访问能力，而且没有
发出 `tools/call`。Google 当前官方说明自定义关联应用仅支持英文，因此先保持
英文界面、新建会话并从 `@` 菜单点选应用；仅将问题写成英文不等于已切换界面语言。
这次验证同时改变了界面语言、会话及应用选择步骤，不能将单一因素认定为唯一原因。

已主动停止本次固定入口的后端，随后通过上述 Windows 任务重新拉起；新进程继续
使用原固定地址与端口，公网 OAuth 就绪检查通过。此为后端恢复实测，未执行整机重启。

证据在私密状态目录的 `funnel-local-verification.json`、
`funnel-public-verification.json`、`funnel-read-verification.json`、
`funnel-recovery-verification.json`、`funnel-gemini-verification.json`。
先前 Cloudflare 运行状态暂存在 `legacy-cloudflare-runtime.json`，用于迁移核对。

```powershell
# 检查本地服务
& .venv/Scripts/python.exe scripts/gemini_mcp.py status

# 只停止该 Gemini 接入的已核对进程
& .venv/Scripts/python.exe scripts/gemini_mcp.py stop

# 将来有固定 HTTPS 域名时，用其作为 OAuth issuer
& .venv/Scripts/python.exe scripts/gemini_mcp.py serve --public-url https://your-domain.example
```

固定域名模式需要外部反向代理把该域名路由到本机 8015，并保留原始 Host。应用不会信任来自网络的 forwarded headers，所有上游请求必须由本机 loopback 转入。可通过 `SHIROS_TUNNEL_PROXY` 指定隧道控制请求和公开探测使用的 HTTP 代理；未指定时优先使用现有环境代理，其次读取 ShirOS runtime 中仍可连接的本机代理。

授权服务拒绝非 HTTPS 回调、错误 Host/Origin、过大请求体及匿名工具调用。授权码限时且单次使用，访问令牌一小时过期，刷新令牌轮换，旧刷新令牌重用会撤销其整组授权。可撤销授权；重启服务保留同一 issuer 的未过期授权，换域名不继承。

## 本次验收与调用排查

- OAuth 与诊断的 4 项回归测试通过；Ruff 与所改生产模块 Mypy 检查通过。授权页使用同源结果页后的正常导航，保留严格 form-action 策略；此前已以真实 Edge 浏览器完成合成授权、两次跨域回跳和 PKCE 令牌交换。
- 用户提供的 Gemini `status` 返回确认连接成功且编辑权限已开启。不过，后续自然语言请求中 Gemini 仍可能声称无法访问，不能仅凭模型的自述判断服务是否故障。
- 已通过当前公网 HTTPS 地址，使用独立、用后撤销的诊断授权和真实 `gemini-desktop` 身份，完成 initialize、24 个工具的发现、status、list_memories、fetch、search、list_tags。此结果证明公网读取链路可工作；它与 Gemini 客户端自身的实际调用验收分开记录。检查摘要位于私密状态目录的 `public-read-verification.json`。
- 当前增加了不含内容的调用记录。遇到客户端声称“没有访问能力”时，核对对应时间是否有 `tools/call`：没有请求则继续调查客户端工具选择；401 则检查授权刷新；HTTP 200 仍需结合工具错误标志和实际返回判断。`status` 成功不代表后续记忆读取请求已经发出。
- 2026-10-22 13:36:10（北京时间），在操作者公网探测授权已撤销后，接入端实际收到客户端 `list_memories` 请求，HTTP 200、`tool_error=false`、服务端耗时 63 ms。其前的 initialize、tools/list 也成功；记录摘要为 `gemini-observed-read.json`。用户随后贴回 Gemini 的实际 JSON：两条记忆、total=261、offset=0、limit=2，完成本轮端到端读取验收。此前失败没有相应调用记录，不能据此追溯每一次失败的具体原因。

实际记忆读取工具是 `search`、`fetch`、`list_memories`、`list_tags`，不要使用模型猜测的 `memory_list`、`memory_search`、`get_tags` 或 `help`。最小只读测试为在输入框的应用菜单中点选 ShirOS 后发送：

> Call the ShirOS list_memories tool with {"offset":0,"limit":2}. Return only the actual tool result.

## 参考

- [Google：关联和管理自定义应用](https://support.google.com/gemini/answer/17209137)
- [Cloudflare：Quick Tunnels 及限制](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
- [MCP Python SDK：授权](https://github.com/modelcontextprotocol/python-sdk/blob/main/docs/run/authorization.md)
