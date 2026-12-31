# DeepSeek Harness 接入

工作台使用 Windows 上安装的 DeepSeek Harness。已在本机 0.2.2-rc.1 验证 ACP 进程的启动、流式回复、跨进程续聊、切换模型和取消操作。默认模型为 DeepSeek-V4.1-Flash（`deepseek-flash`），另可选 DeepSeek-V4-Pro（`deepseek-v4-pro`）。发送会按 DeepSeek 账号的 API 用量计费。

## 本机配置

本机安装目录为 `D:\DSHWIN`。工作台使用安装包自带的 Electron 和 CLI 入口，每次发送启动一个独立 ACP 进程。切换到其他安装位置时调整模块中的 `_INSTALL` 路径。

首次配置或更换密钥时，在已设好 `DEEPSEEK_API_KEY` 的同一 Windows 用户环境中，从项目根目录运行以下命令。

    .venv\Scripts\python.exe -c "from shiros.deepseek_bridge import provision; provision()"

密钥用当前 Windows 用户的 DPAPI 加密，保存在 `.local\agent-bridge\profiles\deepseek\key.dpapi`。工作台不需要读取桌面文件或其他客户端配置。密钥更换后会使用独立历史目录，切回原密钥可恢复其目录。

## 会话和权限

* 每次调用使用临时 `DSH_HOME` 和只读权限。覆盖配置关闭内置文件、终端、网页、子代理等工具，关闭日志上报、遥测、插件清单上报及额外的标题生成。由工作台服务端单独传入的协作 MCP 工具可以随会话挂载。
* 会话保存在本机工作台专用目录中，与桌面客户端已有会话分开。Harness 写入原生 v4 JSONL 记录，包含对话和运行事件。此目录下的对话记录为明文，DPAPI 仅用于 API 密钥。
* 工作台提取用户输入和助手正文，通过 ACP 的 `session/resume` 继续原会话。发送前核对账号、会话句柄、工作目录和历史版本。临时插件监听 Harness 的文本增量事件。停止时发送 `session/cancel`，重新打开会话可核对已保存的部分回复。
* 余额通过[官方余额接口](https://api-docs.deepseek.com/api/get-user-balance/)按币种显示。查询失败时保留空值。用量事件来自 Harness 的上下文占用统计，账单以官方账号为准。

## 本地验证

    .venv\Scripts\python.exe -m pytest -q tests/test_deepseek_bridge.py

测试使用合成密钥、临时目录和本机模拟的 Messages API。已安装 Harness 时，测试会拉起真实 ACP 子进程完成两轮对话，在第三轮中途停止并核对已保存的部分回复。缺少 Harness 或 Windows DPAPI 的环境会跳过相应测试。
