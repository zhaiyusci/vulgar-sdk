# Windows 桌面示例

解压整个示例目录，双击 `VulgarDemo.exe`。请保留旁边的 `app` 目录、DLL 和许可文件。程序适用于 Windows 10/11 x64，需要 .NET Framework 4.6.2 或更高版本及 Microsoft Edge WebView2 Runtime。运行示例无需安装 Node.js、npm 或 Office。

窗口顶部可以切换「内容块」和「单公式」。单公式示例以 `E=mc^2` 打开，可以编辑并保存为 `.vulgar-math`，下次通过「打开」继续编辑。运行 `VulgarDemo.exe --formula` 可直接进入单公式模式。

首页可以编辑图文和多条公式，拖动右侧边缘改变宽度，高度自动适应内容。可以保存可继续编辑的 `.vblock`，也可以导出 HTML、带文字轮廓的完整 SVG 或矢量场景 JSON。写入成功后才清除修改状态。关闭时可选择保存、放弃或取消，取消文件对话框或写入失败会保留编辑器。正文字体候选来自本机，空白内容块沿用上次选择的正文和公式字体以及正文字号。点击“长文档示例”可体验另一种编辑模式。

| 快捷键 | 用途 |
| --- | --- |
| Ctrl+O | 打开当前模式支持的文件 |
| Ctrl+S | 调用当前页面的保存按钮，选择文件名和目录 |
| Alt+Home | 从长文档返回内容块首页 |

程序将本地 `app` 目录映射到 WebView2 的虚拟主机 `https://vulgar-demo.invalid`，不启动 HTTP 服务。编辑器和渲染器共用浏览器示例的页面与资源，外部导航和弹窗会被拦截。用户配置保存在 `%LOCALAPPDATA%\VulgarSDK\Demo`。

运行 `VulgarDemo.exe --no-equation-numbers` 可体验禁用公式编号的宿主。两个编辑模式和导出共用这项设置，窗口标题会显示「无公式编号」。

v0.4.0 示例还接受 `--excalidraw`、`--mermaid` 和 `--citations`，可组合使用。例如，运行 `VulgarDemo.exe --citations` 后打开「长文档示例」，即可试用仅启用引文的宿主。

运行 `VulgarDemo.exe --default-math-font` 可仅使用 New Computer Modern。省略此参数可使用全部数学字体。

## 从源码构建

在 SDK 仓库根目录运行以下 PowerShell 命令。构建网页资源时需要 Node.js 和 npm。桌面壳使用 Windows 自带的 64 位 .NET Framework C# 编译器。

```powershell
npm ci
npm run build
.\examples\windows\build.ps1 -WebView2Root 'D:\packages\Microsoft.Web.WebView2.1.0.4370.26'
```

将示例路径换成已解压的 `Microsoft.Web.WebView2` NuGet 包根目录，其中应有 `lib\net462` 和 `runtimes\win-x64\native`。也可以设置 `WEBVIEW2_SDK_ROOT`，或省略参数使用本地 NuGet 缓存中的最新稳定版本。构建脚本不下载依赖。输出目录为 `build\demo`，其中包含 WebView2 的许可与声明。

## 隐藏启动自检

```powershell
$process = Start-Process -FilePath .\build\demo\VulgarDemo.exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
Get-Content -LiteralPath "$env:LOCALAPPDATA\VulgarSDK\Demo\self-test.log"
if ($process.ExitCode -ne 0) { throw "Demo self-test failed ($($process.ExitCode))" }
```

自检使用独立的 WebView2 配置目录，自动加载示例、修改宽度、验证内容块和单公式的切换、保存回执及内容块的 SVG 轮廓转换。自检无需手动选择文件。退出码 0 表示成功，1 表示启动或页面错误，2 表示 60 秒内未就绪。正常启动时不加 `--self-test`，窗口会最大化显示。
