# ShirOS 独立本地推理

版本 unified-1.2，2026 年 12 月 22 日。工作台、知识库、MCP、独立模块的旧改写器和内容审核都通过 `src/shiros/local_gguf.py` 运行。无需安装或启动 Ollama。模型名仅用于映射本地文件，不解析外部服务的模型清单。

## 运行文件

- 运行程序为 [llama.cpp b13368](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) 的 Windows CUDA 12.4 x64 版本，位于 `%LOCALAPPDATA%\ShirOS\inference\b13368\bin\llama-server.exe`。同目录包含 CUDA、cuBLAS 和 CPU 运行库。参数见[对应版本的服务器文档](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/server/README.md)。
- 现有 GGUF 存放于 `D:\Shir OS\.local\models\gguf`。本机用同卷硬链接给原权重增加独立文件名。删除原目录的文件名不会删除 ShirOS 的文件，原位修改任一链接的文件内容则会影响另一端。升级时请使用新文件并更新校验值。迁移到其他磁盘时按普通文件复制这三个文件及 `GEMMA-LICENSE.txt`。
- 新安装需要自行提供已有权重、适用许可及上述版本的两个运行包。核验工具没有联网下载功能。默认设置下外接服务未启用。旧的 Modelfile 只作为历史实验材料保存，里面的示例不会发送给模型。

| 文件 | 用途 | SHA-256 |
| --- | --- | --- |
| gemma-3-4b-it-Q4_K_M.gguf | 规划、摘要、问答、内容审核与图像理解 | `f06e91e18fc74295d0c781bf91622508c75655e2c18ed869d52447ffe1e667e1` |
| shiros-retriever-4b.gguf | 业务页单句改写、可选改写角色 | `ff51be7561b175b1c7cac8c37c0562d58d7e4a4b1439da4df2793257ca14688e` |
| mmproj-gemma-3-4b.gguf | 视觉与 OCR 投影 | `7a50f9607a47389c028f2598c1f2d3e23b61913b4ce3c4a9eaaca62de1b9e098` |

## 安装与复核

在项目根目录运行以下 PowerShell 命令。第一条脚本只检查文件，第二条使用合成图像与文本实测，第三条按正式 Codex 参数新开 MCP 进程并回读当前有权访问的引文。

```powershell
$env:PYTHONPATH = 'src'
$py = '.\.venv\Scripts\python.exe'
& $py scripts/setup_local_gguf.py
& $py scripts/verify_local_gemma.py
& $py scripts/unified_mcp_smoke.py '连续函数在闭区间上为什么有界？' --mode deep
```

重新部署运行库时，可在第一条脚本后追加 `--archives <ZIP目录>`。脚本验证两个运行包的 SHA-256 并安装到版本目录，目录已存在时逐个校验运行文件。权重可通过 `--base <文件> --retriever <文件> --projector <文件>` 导入，跨卷请追加 `--copy`。已有目标文件会保留并接受检查。归档的数据库备份不含这些模型与运行文件。

可通过 `SHIROS_LLAMA_SERVER` 指定独立可执行文件的绝对路径，通过 `SHIROS_GGUF_ROOT` 指定含上述文件的绝对目录。显存紧张时可设 `SHIROS_LLAMA_GPU_LAYERS=0` 使用 CPU。修改环境设置后重启工作台并重连 MCP。工作台页面按 F5 刷新。

## 调用过程与故障定位

每次进程启动选用回环临时端口、随机模型别名及临时访问密钥，关闭网页、工具代理、上下文移位和提示缓存。子进程只继承必要的系统变量，DLL 从本版运行目录和系统目录加载。Windows 使用作业对象在宿主退出后结束子进程。多个工作台与 MCP 进程通过独占文件句柄串行占用本地模型，默认空闲 12 秒后释放。其他进程等待时可提前释放空闲模型，正在生成的回答会先完成。切换权重、上下文长度或图像任务会重载。调用明细的 `load_and_queue_ms` 表示本地排队和启动的耗时，已计入 `ms`。

| 提示 | 检查操作 |
| --- | --- |
| server_missing / runner_not_ready | 核对程序、运行库、显存与启动超时 |
| gguf_unavailable / invalid_gguf / model_digest_mismatch | 核对文件名并运行离线检查，替换损坏的权重 |
| runner_busy | 其他进程正在推理，空闲退出后重试 |
| vision_requires_base | 为视觉和 OCR 分配 Gemma 3 4B 基础模型 |
| context_overflow / output_limit | 调整输入范围、模型窗口或输出上限 |

生成服务不可用时，规划与改写保留原查询并报告降级。审核失败或输出格式异常时转人工。工作台的外接兼容服务仍需手动配置角色、启用并授予资料范围，MCP 和内容审核只走本机。

## 本机验收

本次备份在 D 盘生成，版本 `0063_unified_search`，文件 `shiros-20261222T102112Z-e831d2d1c0804068a491b28fa168f77f.dump`。已重新计算大小和 SHA-256，与清单相同。归档大小为 5,896,529,754 字节，摘要为 `5ca5ac40229ed36ba8bc17b6dc1de298ee62303b567342b41e2afc9c25aa7c08`。按指定删除 `070639Z` 的归档与清单，保留 `081356Z`。本次没有调整表结构。

| 核验范围 | 实际结果 |
| --- | --- |
| 进程和文件 | 关闭原服务期间执行全部独立推理测试。实际加载的 llama、CUDA、cuBLAS 文件都位于本版运行目录。原服务端口无监听，程序和脚本不再引用旧端点和安装目录。三个 GGUF 文件通过完整摘要校验。 |
| 本地合成测试 | 计算得到 95，独立改写器输出中文检索句。图像背景识别为蓝色，OCR 读出 BLUE 37。两份公开样本通过内容审核，涉及住址和家庭情况的样本转人工。 |
| 工作台 | 正式 8001 返回 unified-1.2。知识库深度查询返回 6 条，规划使用 llama.cpp。真实图片经 OCR 和对话两次本地调用返回 BLUE 37，历史中读回一轮，验收会话已清理。 |
| 页面 | 正式页面使用 Edge 验证检索、原文高亮、固定、模型设置，1366 和 390 像素两种宽度均无横向溢出，页面错误为零。 |
| MCP | 使用正式 Codex stdio 启动参数新建连接。未指定后端的深度查询返回 unified-1.2。同胚问题耗时 33.125 秒，其中规划排队及启动 18.250 秒，8 条引文按 ID 和正文一致回读，无降级。与工作台及回归同时运行，时间包含资源竞争。 |
| 旧连接 | 运行中的本次 Codex 会话实测仍返回 unified-1。已经加载的旧 stdio 进程需重连。 |
| 外接服务 | 兼容接口使用 HTTP 模拟验证，未发起外接计费调用。 |

最终回归在专用 PostgreSQL 测试库执行，299 项通过，用时 114.25 秒。覆盖检索、权限、会话、模型、审核、工作台、MCP、音乐和文件访问。结果见本机 `.local/unified-regression-standalone-deployed.log`。

### 证据核对的变化与限制

原路径要求本地模型抄录原文。一次闭区间问题的核对输出用满 512 Token，核对失败后将所有候选传给回答模型，造成无编号引用且包含错误的说明。修改后，原文片段由程序编号，模型只能选择候选编号，再从本轮正文取回相应内容。核对失败时保留展示结果，只有用户固定的来源可进入回答。原有外接角色保持逐字引文检查。

复测中同一问题的核对输出为 61 Token，保留 2 份来源，引用编号有效。模型只给出了可数紧空间上的有界性结论，缺少说明闭区间满足相应条件的关键一步。另一道群同态问题中，有一条改写混淆了变量，最终选中定义原文并给出了正确公式及有效引用。改写不进入证据区。以上是开发回归，不能证明对未知问题的普遍改善。当前小模型在复杂推理中仍需看原文核对条件。

### 修改范围

- `local_gguf.py`、`ai_models.py` 管理模型文件、进程、角色、结构化响应、图像投影、用量和并发交接。
- `rag_gemma.py`、`content_reviewer.py`、`content_review.py` 使用独立权重进行查询改写及本机审核。
- `rag_gateway.py`、`unified_search.py`、`rag_plan.py`、`adapters/mcp/server.py`、`apps/workbench.py` 统一默认本机后端与版本。
- `ai_context.py`、`ai_evidence.py`、`apps/assistant.py`、`apps/web/assistant.js`、`apps/web/kb.js` 更新资料核对、设置界面和知识库入口。
- `setup_local_gguf.py`、`verify_local_gemma.py`、`unified_mcp_smoke.py` 提供离线复核及正式连接测试。协议、未知权重、跨进程交接与审核失败路径均有回归测试。
