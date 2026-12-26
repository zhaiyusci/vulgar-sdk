# Windows 桌面示例

安装后从开始菜单打开 Vulgar Demo。使用免安装包时，请完整解压后双击 `VulgarDemo.exe`，保留旁边的 `app` 目录、DLL 和许可文件。程序适用于 Windows 10/11 x64，需要 .NET Framework 4.6.2 或更高版本及 Microsoft Edge WebView2 Runtime。运行示例无需安装 Node.js、npm 或 Office。

在内容块中选择 Noto Sans Math 和 10 pt，插入 `\sqrt{1+\sqrt{5}}\quad\sqrt{\dfrac{1}{\dfrac{2}{\dfrac{3}{\dfrac{4}{5}}}}}`。导出 HTML，在 Edge 中按原始大小打印为 PDF，检查根号内四条分数线的中点是否与数字对齐。

在内容块中选择 Noto Sans Math 和 10 pt，插入行内公式 `\frac{a}{b}`。在 100% 和 1500% 下观察分母与分数线的间距，再导出 SVG 检查轮廓。分母顶端到分数线下缘的距离应约等于一条分数线的厚度。

在内容块或长文档的右下角选择 1500%，检查 `\sqrt{a^2+b^2}` 的接头。再切换到 DINish 或 Lete，输入 `\left[\frac{a}{b}\right]\quad\left\lfloor\frac{a}{b}\right\rfloor\quad\left\lceil\frac{a}{b}\right\rceil` 对比三组括号的高度。缩放只影响编辑区，导出时保留原始尺寸。

选择 DINish 后，输入 `Il1`，对比大写 I、小写 l 和数字 1。也可以输入 `f'(x)`、`g''(x)` 和 `I_1'` 检查单撇、双撇与上下标的位置。

在内容块的同一行插入 `NP(2\pi\tau m)^{D/2} C_1'` 和 `C_1'` 两个行内公式，中间输入正文 “and”。导出 SVG 后，两处 `C` 应该等高，且与正文基线对齐。

将一段正文设为两端对齐，在两个行内公式之间输入 “so”，再调整内容块宽度，让这个词出现在段落的非末行。导出 SVG 后，对照编辑器检查 “so” 的字宽、两侧间距与整段换行。

在内容块的公式内按一次 `Ctrl+A` 选中当前公式编辑区域，再按一次选中全文。用工具栏统一修改文字颜色或背景色，按 `Ctrl+Z` 撤销。单击段末行内公式右侧的空白，可以接着输入正文。

选中一段带公式的正文，将文字颜色设为 `blue!75!black`，背景颜色设为 `blue!25`。鼠标悬停在色块上可以核对色值，分别是 `#0000BF` 和 `#BFBFFF`。切换到单公式模式后也可以用同一张色表。

在单公式模式中选择 DINish Math SemiCondensed、Lete Sans Math 或 Noto Sans Math，输入 `\mathcal{Algebra} \quad \mathscr{Algebra}` 对比两套花体。输入 `\mathbfcal{Graph} \quad \mathbfscr{Graph}` 可对比粗体。

窗口顶部可以切换「内容块」和「单公式」。单公式示例以 `E=mc^2` 打开，可以编辑并保存为 `.vulgar-math`，下次通过「打开」继续编辑。运行 `VulgarDemo.exe --formula` 可直接进入单公式模式。

首页可以编辑图文和多条公式，拖动右侧边缘改变宽度，高度自动适应内容。可以保存可继续编辑的 `.vblock`，也可以导出 HTML、带文字轮廓的完整 SVG 或矢量场景 JSON。写入成功后才清除修改状态。关闭时可选择保存、放弃或取消，取消文件对话框或写入失败会保留编辑器。正文字体候选来自本机，空白内容块沿用上次选择的正文和公式字体以及正文字号。点击“长文档示例”可体验另一种编辑模式。

长文档默认按 A4 纸张和 20 mm 页边距设置正文宽度。切换到 Letter 或自定义宽度可以直接看到换行变化。正文连续滚动，导出时分页。HTML 和打印包含全文，导出多页文档的 SVG 时可选择页码。

| 快捷键 | 用途 |
| --- | --- |
| Ctrl+O | 打开当前模式支持的文件 |
| Ctrl+S | 调用当前页面的保存按钮，选择文件名和目录 |
| Ctrl+P | 打印当前编辑内容或保存为 PDF |
| Alt+Home | 从长文档返回内容块首页 |

程序将本地 `app` 目录映射到 WebView2 的虚拟主机 `https://vulgar-demo.invalid`，不启动 HTTP 服务。编辑器和渲染器共用浏览器示例的页面与资源，外部导航、弹窗和网络请求会被拦截。长文档中的 LanguageTool 校对需要单独的服务，请在网页示例中试用。用户配置保存在 `%LOCALAPPDATA%\VulgarSDK\Demo`。

运行 `VulgarDemo.exe --no-equation-numbers` 可体验禁用公式编号的宿主。两个编辑模式和导出共用这项设置，窗口标题会显示「无公式编号」。

运行 `VulgarDemo.exe --default-math-font` 可仅使用 New Computer Modern。省略此参数可使用全部数学字体。

## 从源码构建

在 SDK 仓库根目录运行以下 PowerShell 命令。构建网页资源时需要 Node.js 和 npm。桌面壳使用 Windows 自带的 64 位 .NET Framework C# 编译器。

```powershell
npm ci
npm run build
.\examples\windows\build.ps1 -WebView2Root 'D:\packages\Microsoft.Web.WebView2.1.0.4370.26'
```

将示例路径换成已解压的 `Microsoft.Web.WebView2` NuGet 包根目录，其中应有 `lib\net462` 和 `runtimes\win-x64\native`。也可以设置 `WEBVIEW2_SDK_ROOT`，或省略参数使用本地 NuGet 缓存中的最新稳定版本。构建脚本不下载依赖。输出目录为 `build\demo`，其中包含 WebView2 的许可与声明。

如需制作正式版安装程序，请在完成上述构建后使用 Inno Setup 6.3 或更高版本。安装包会生成在 `build\release-v<版本号>` 目录中。

```powershell
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
& 'C:\Program Files (x86)\Inno Setup 6\ISCC.exe' "/DAppVersion=$version" .\examples\windows\setup.iss
```

## 隐藏启动自检

```powershell
$process = Start-Process -FilePath .\build\demo\VulgarDemo.exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
Get-Content -LiteralPath "$env:LOCALAPPDATA\VulgarSDK\Demo\self-test.log"
if ($process.ExitCode -ne 0) { throw "Demo self-test failed ($($process.ExitCode))" }
```

自检使用独立的 WebView2 配置目录，自动加载示例、修改宽度、验证内容块和单公式的切换、保存回执及内容块的 SVG 轮廓转换。自检无需手动选择文件。退出码 0 表示成功，1 表示启动或页面错误，2 表示 60 秒内未就绪。正常启动时不加 `--self-test`，窗口会最大化显示。
