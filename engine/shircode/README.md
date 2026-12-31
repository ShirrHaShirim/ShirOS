# ShirCode 内核构建与来源

ShirCode 面向 Windows x64。编译产物内置 Bun 运行时。运行时无须安装 Node.js、Bun 或 OpenCode，ShirOS 通过标准输入和输出与其交换任务。配置、凭据与业务访问在 ShirOS 宿主中处理。

## 源码范围

源码基线选用 [OpenCode v1.3.14](https://github.com/anomalyco/opencode/tree/cc50b778eb1dfb909b667af0d08d26ba88e8e529)。[UPSTREAM.json](UPSTREAM.json) 记录提交号、文件位置和上游原文件的 SHA-256。

| 文件 | 作用 |
| --- | --- |
| `src/effect/runner.ts` | 沿用上游任务运行器 |
| `src/permission/evaluate.ts` 和 `src/util/wildcard.ts` | 沿用权限求值与通配符匹配 |
| `src/util/token.ts` | 沿用文本长度估算 |
| `src/tool/tool.ts` | 移植上游工具定义与校验。对工具结果施加内存上限，关闭上游全局文件落盘 |
| `src/shircode.ts` | 实现 ShirCode 专用调度、角色、授权工具和通信协议 |

本目录包含构建所需的裁剪源码。上游终端界面、插件加载器、账号管理与自动更新均未纳入运行图。构建脚本核对原样保留的文件，并检查 Bun 输出的依赖图是否包含全部五份上游 TypeScript 模块。

## 构建

从 ShirOS 根目录运行。需要 Python 3.12 或更新版本，以及带 npm 的 Node.js。首次构建会下载固定版本的 Bun 和锁文件指定的 npm 依赖。

```powershell
python scripts/build_shircode.py --fetch-bun
python scripts/build_shircode.py --check
```

默认编译器在 `.local/sc-toolchain/bun.exe`。脚本校验 npm 包 `@oven/bun-windows-x64@1.3.11` 的 SHA-512 和解包后的 SHA-256，npm 依赖通过 `npm ci --ignore-scripts` 安装到本目录。编译器和 npm 缓存保留在工作区内。

已有可信的 Bun 1.3.11 时，可以用 `--bun` 直接指定可执行文件，此时只核对编译器版本。确认已安装对应锁文件的依赖后，可用以下命令离线复编，并附加核对上游 Git 对象。

```powershell
python scripts/build_shircode.py --skip-install --bun .local/sc-toolchain/bun.exe --upstream .local/shircode-src
```

`--upstream` 可省略。使用时需要本地仓库包含 `v1.3.14` 标签以及对应提交。升级上游时先比对移植文件，再核对 `UPSTREAM.json`、协议身份和锁文件。更换 Bun 或 remeda 时应重新核实许可正文和固定校验值。

## 产物与验收

编译在临时目录进行。版本、上游提交、协议与依赖图通过检查后，脚本在本目录的 `dist` 下写出三个文件。

- `ShirCode.exe` 为独立内核。单独使用 `--version` 可查看构建身份。
- `ShirCode.sha256` 包含一行十六进制摘要。校验可发现损坏，发布者身份需另外通过可信分发渠道确认。
- `THIRD_PARTY_NOTICES.txt` 汇集 OpenCode、Bun 和实际打包的 npm 模块的许可说明。请与程序一起保留，另见 [OpenCode 许可](LICENSE) 与 [Bun 许可及重链接说明](https://github.com/oven-sh/bun/blob/bun-v1.3.11/LICENSE.md)。

`--check` 先比对摘要，再运行身份查询。完整功能测试还需在 ShirOS 中确认任务发送和结果回读。单独运行构建检查的测试命令如下。

```powershell
python -m pytest -q tests/test_shircode_build.py
```
