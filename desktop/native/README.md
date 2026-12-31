# ShirOS Windows 原生桌面端

## 启动

在已有工作区双击 `dist/native/ShirOS.Native.exe`，即可使用原有资料。在其他 Windows x64 电脑上运行 `ShirOS-Native-0.10.1-Setup.exe`。安装向导可以选择已有源码工作区，或为新安装初始化本机数据库。

侧栏「对话」用默认浏览器打开当前工作区的网页工作台，可进入任务、全站检索和 ShirCode。使用安装包内置的工作区时，请在使用网页期间保持客户端运行。模型文件和本机推理库需要[另行配置](../../docs/standalone-inference.md)。

客户端用 WPF 绘制窗口、目录、编辑器和阅读器，通过本机回环接口访问 ShirOS 的 Python 服务及 PostgreSQL。原生版和网页版打开同一工作区时，使用同一套资料、修订号与审核规则。安装向导所识别的已有工作区包含 `src/shiros`、`scripts/local_db.py` 和 `.venv`。

可在 PowerShell 指定工作区：

```powershell
& '.\dist\native\ShirOS.Native.exe' --workspace 'D:\Shir OS'
```

Alt 加左右方向键或鼠标侧键可前进、后退。F11 切换全屏。开启后台运行后，从系统托盘可以重新打开窗口或退出程序。文件库设置可开启 ShirOS GPT Sync 下载目录的自动导入。

## 从仓库构建

在项目根目录运行：

```powershell
python scripts/build_shircode.py --fetch-bun
.\desktop\native\build.ps1
.\desktop\native\Package.ps1
```

第一步编译并验证 [ShirCode 独立内核](../../engine/shircode/README.md)。第二步使用 Windows 自带的 .NET Framework C# 编译器和工作区的 Python 环境，将客户端写入 `dist/native`。最后一步用 Inno Setup 构建离线安装程序，内含 Python、PostgreSQL、ShirCode、许可文件和首次启动脚本。验收方法与测试范围见 [NativeParity.md](NativeParity.md)。
