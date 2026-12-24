# Vulgar SDK 中文快速开始

v0.7.8 修复了 Noto Sans Math 嵌套分式在 PDF 中左右错位的问题。Chromium 和 WebView2 打印时会分别取整每条分数线所在的 SVG 起点。内容块导出和文档打印现在都把横向的小数位移保留在 SVG 内部，让分数线与分子、分母保持对齐。

分数线的宽度、粗细和上下间距保持原样。旧文档可以直接打开。已经生成的 PDF 需要重新导出才能看到修复。

## 直接试用

- 使用 [Windows x64 安装包](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.8/VulgarDemo-0.7.8-win-x64-Setup.exe) 为当前用户安装，或完整解压[免安装包](https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.8/VulgarDemo-0.7.8-win-x64.zip)后双击 `VulgarDemo.exe`。系统要求见 [Windows 示例说明](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/examples/windows/README.md)。
- 选择“简谐运动”或“积分与级数”，在白色内容块里修改正文与公式。左右拖动右侧边缘可调整宽度。高度始终随内容与上下留白变化。缩放只作用于视图。
- 尺寸和缩放位于编辑区右下角，公式字号默认跟随正文。“保存内容块”下载可重新打开的 `.vblock` 文件。“导出 HTML”生成静态页面。“导出矢量数据”保存文字、矩形与公式 SVG 的排版数据，供宿主继续绘制。带图片的内容块请导出为 HTML，矢量场景不支持嵌入图片。
- [网页示例](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/examples/index.html)和 Windows 示例使用同一套编辑与渲染接口。[长文档示例](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/examples/document.html)适合带图片的文档。原生 C 接口说明见 [native](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/native/README.md)。


## 从 v0.5.x 至 v0.7.7 升级

请同步升级客户端和静态资源，并把资源部署到新的空目录。原有字体设置可以继续使用。使用 DINish、Lete Sans Math 和 Noto Sans Math 需要完整部署，仅部署默认数学字体时仍使用 New Computer Modern。

### 从 v0.4.0 升级的宿主

请移除宿主配置中的 `features.excalidraw`、`features.mermaid` 和 `features.citations`。旧开关在 JavaScript 中会被忽略，TypeScript 类型只保留公式编号和数学字体选项。升级客户端时请把资源部署到新的空目录。

旧绘图和附件会显示占位提示，按原生格式保存时保留原始数据。引文显示为源码，不再生成参考文献表。如需继续编辑这些对象，请保留 v0.4.0。旧版 AI 校对配置不会自动启用 LanguageTool。

## 在现有项目中安装

在应用目录执行以下命令，直接安装 GitHub Release 中的 SDK。

```sh
npm install https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.7.8/vulgar-sdk-0.7.8.tgz
npx vulgar-sdk-assets public/vulgar
```

第二条命令把编辑器和渲染器页面、脚本、样式、字体和许可文件复制到指定目录。请使用独立的空目录。升级时建议复制到新的空目录，避免保留旧版脚本和资源。假设你的应用把 `public` 作为静态资源根目录，就可以用 `/vulgar/` 访问这些文件。宿主页面和资源必须同源，请使用 HTTP 或 HTTPS。升级后重新复制资源，确保客户端和资源版本一致。

### 在宿主中关闭公式编号

创建编辑器和渲染器时，传入同一份宿主配置。省略 `features.equationNumbering` 时允许编号。

```js
const options = { baseUrl: '/vulgar/', features: { equationNumbering: false } }
const editor = await mountBlockEditor(container, options)
const renderer = await createBlockRenderer(options)
```

此设置也适用于 `mountFormulaEditor`、`mountDocumentEditor`、`createPrintRenderer` 和 `createSvgRenderer`。关闭后，公式菜单隐藏编号操作，排版、打印、矢量输出以及编号计数都遵守该设置。可编辑文件和作者输入的 LaTeX 源码可保留原有编号信息，以便在允许编号的宿主中再次编辑。

### 限制数学字体

`features.mathFonts` 有两种取值。完整部署中，省略该项或使用 `'all'` 可选全部数学字体。`'default'` 仅使用 New Computer Modern，适用于混排、单公式、打印及 SVG。打开使用其他数学字体的旧文件时，原始字体记录会保留。

完整版提供 14 款数学字体。DINish Math SemiCondensed 的拉丁字母、数字和基础运算符采用 DINish，希腊字母采用 Lete。两套花体 `\mathcal` 和 `\mathscr` 分别沿用 Lete 的对应字形，横向缩至原宽的 89%。根号、积分号、可伸缩括号等其余符号采用 Noto Sans Math。在内容块编辑器里选择 DINish，或在单公式编辑器中调用 `formula.setMathFont('mathjax-dinish')`，输入 `\mathcal{F}(x)=\alpha x^2+\mathscr{F}(x)-1.25` 即可试排。

Noto Sans Math 的 `\mathscr`、`\mathbfscr` 和对应的 Unicode 花体字母采用 Playwrite CU。大写 A、M、N 换用装饰字形，其余字母沿用 CU 的默认字形。可输入 `\mathscr{M}_m \cap \mathscr{N}_n \subseteq \mathscr{A}` 试排。`\mathcal` 保留基于 Noto 设计的字形。

```js
const options = { baseUrl: '/vulgar/', features: { mathFonts: 'default' } }
```

如果整个应用只需默认字体，可运行 `npx vulgar-sdk-assets public/vulgar --math-fonts default`。这样部署的资源只包含默认数学字体及必要扩展；恢复完整资源时用 `--math-fonts all`。正文的字体配置独立于此选项。

## 在网页里使用内容块

内容块和长文档都支持混排全选。在正文中按一次 `Ctrl+A`（macOS 上为 `⌘A`）即可选中全文。在公式内，第一次按键选中当前公式编辑区域，再按一次选中全文。用工具栏的文字颜色或背景色可以同时设置选区内的正文、行内公式和独立公式。公式源码中显式指定的局部颜色会保留。

内容块、长文档和单公式共用一张 `xcolor` 色表。14 个彩色分为两组，每组从上到下依次为原色、加深色（`!75!black`，混入 25% 黑色）和浅色（`!25`，混入 75% 白色）。例如蓝色三档依次是 `#0000FF`、`#0000BF`、`#BFBFFF`。最后一行是从黑到白的五档灰阶。任意一格都可以用作文字色或背景色。

将鼠标悬停在色块上可查看色名和色值。也可以输入六位十六进制色值，按回车或点击“应用”。选色器用明确的 RGB 值保存和导出颜色。打开旧文档时，已保存的色值会保留。

在页面上放置 `<div id="editor" style="height:70vh"></div>` 和 `<iframe id="preview"></iframe>`。在前端模块中运行以下代码。

```js
import { mountBlockEditor, createBlockRenderer } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'zh-CN' }
const editor = await mountBlockEditor(document.getElementById('editor'), options)
editor.loadBlock({
  layoutWidthPt: 480, paddingPt: 20,
  fontSize: 18, mathFontSize: null,
  document: JSON.stringify({ version: 1, value: [
    { type: 'p', children: [
      { text: 'Energy ' },
      { type: 'inline_equation', texExpression: 'E=mc^2', children: [{ text: '' }] },
      { text: '.' }
    ] },
    { type: 'equation', texExpression: 'F=ma', children: [{ text: '' }] }
  ] })
})
await editor.settle()
const snapshot = editor.saveBlock()
const renderer = await createBlockRenderer(options)
try {
  const preview = await renderer.render(snapshot)
  document.getElementById('preview').srcdoc = preview.html
  const { vectorScene } = await renderer.renderVector(snapshot)
  console.log(vectorScene.items)
} finally {
  renderer.dispose()
}
```

`editor.save()` 返回整个内容块的 JSON 字符串，使用 `editor.load(json)` 恢复。`editor.saveBlock()` 返回对象，包含原生文档和整块样式。内容块高度由排版结果和上下留白共同决定，打开旧快照时忽略固定高度与垂直对齐。宿主通过 `setEquationNumberOffset` 提供跨块编号起点，改变编号起点不会标记文档为已修改。用完后调用 `editor.dispose()`。

自行绘制矢量场景时，请按每个文字项的 `x` 坐标定位。相邻文字项之间的空隙可以表示空格。要更新已有的 SVG，请打开原始内容块并重新导出。

宿主可以调用 `editor.setPreviewFrame({heightPt: 96, verticalAlign: 'middle'})`，按当前缩放预览 96 pt 高的固定外框，并在留白内裁切。传入 `null` 可恢复自动高度。快照与矢量场景仍记录完整内容。最终 SVG 如需相同裁切，可调用 [`BlockSvg.Export`](windows/README.md) 的固定外框重载。

## 宿主集成与保存

`loadBlock()` 和导出结果保留 `blockId`、`objectKind`、`host` 和 `metadata`。把应用自己的 JSON 放入 `metadata`。保存时先取得 `const json = editor.save()`，文件成功写入后再调用 `editor.markSaved(json)`。写入期间发生的新修改仍会使 `editor.isDirty()` 返回真。用户取消或磁盘写入失败时保留原来的修改状态。无效公式可保存为草稿，导出 HTML 和矢量场景前需先修正。

宿主可以通过 `editor.setFontCatalog(fontNames)` 传入系统字体，通过 `const unsubscribe = editor.onStyleChange(style => …)` 记录用户选择，结束时调用 `unsubscribe()`。界面排版宽度范围为 30–2000 pt，程序化排版支持 1–14400 pt。原有独立字号会在载入后提示，点击“恢复随正文”即可取消。

```js
// 各块按宿主提供的顺序排列。只计数时无须生成 HTML 或 SVG。
editor.loadBlock({ ...block, equationNumberPending: true })
let offset = 0
for (const prior of precedingBlocks) {
  offset += await renderer.measureEquationNumberCount(prior)
}
editor.setEquationNumberOffset(offset)
const result = await editor.exportVectorBlock()
```

`editor.measureEquationNumberCount()` 可单独读取当前块的计数。等待偏移时仍能编辑，保存和导出暂时不可用。计算失败后可通过 `editor.setEquationNumberPending(true, message)` 显示原因，重试成功后传入新偏移。异步计算需对应当前会话，切块后丢弃旧回复。

- Windows 示例如需放到幻灯片中，使用“导出 SVG”。[Windows 库](windows/README.md)的 `VulgarSdk.BlockSvg.Export(vectorBlockJson)` 把文字、公式、背景、边框和留白合成单个 SVG，文字转为轮廓。保留 `.vblock` 供下次编辑。
- [Qt 与 C API](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/native/README.md) 通过 `VN_BLOCK` 挂载编辑器，使用 `vn_measure_equation_count`、`vn_export_vector_block` 和 `vn_export_block_html` 取结果。
- 单公式编辑器可调用 `setMathFont('mathjax-lete')` 后等待 `settle()`。单公式 SVG 请求也接受 `mathFont`，例如 `svg.formula({ latex: 'x_g', fontSizePt: 18, mathFont: 'mathjax-fira' })`。
- 单公式色板支持设置和清除选区背景色。需要可移植 SVG 轮廓时，调用 `svg.formula()` 并传入 `outlineOnly: true`。此模式校验 SVG、去掉链接并拒绝依赖系统字体的文本或图像。遇到需要字体回退的字符时，错误信息会指出其 Unicode 码位。颜色使用六位十六进制值，默认为黑色。
- 本地 Tormulaext 的 PowerPoint 项目可传入 MSBuild 属性 `/p:VulgarSdkRoot=SDK根目录`，指向含有 `dist/powerpoint` 和 `dist/assets` 的目录。前者提供专用会话入口，后者提供共享运行文件。插件继续负责全篇顺序、幻灯片形状和写回。普通网页使用上面的同源挂载接口。

## 使用长文档模式

长文档支持标题、作者与单位、目录、图表题注、标签、交叉引用和尾注。打开带外链图片的文档时，浏览器会向图片所在的服务器取图。需要离线使用时，请插入本地图片。

拼写检查使用 LanguageTool，默认关闭。在“首选项”中启用校对，填写服务地址并选择正文语言。只有点击“检查当前段落”或“检查全文”才会按段发送相应的正文。默认地址为 `http://127.0.0.1:8081/v2`，服务需要自行运行。Windows 离线示例会拦截对服务的请求。

以下代码使用相同的容器和预览框。

```js
import { mountDocumentEditor, createPrintRenderer } from 'vulgar-sdk'

const options = { baseUrl: '/vulgar/', locale: 'zh-CN' }
const editor = await mountDocumentEditor(document.querySelector('#editor'), options)
editor.load(JSON.stringify({
  version: 1,
  value: [
    { type: 'p', children: [
      { text: '能量与质量的关系为 ' },
      { type: 'inline_equation', texExpression: 'E=mc^2', children: [{ text: '' }] },
      { text: '。' }
    ] },
    { type: 'equation', texExpression: 'F=ma', children: [{ text: '' }] }
  ]
}))

const json = editor.save()
const print = await createPrintRenderer(options)
try {
  document.querySelector('#preview').srcdoc = await print.document(json, { widthPt: 300 })
} finally {
  print.dispose()
}
// 宿主页面卸载时调用 editor.dispose()
```

宿主负责保存 `editor.save()` 返回的原生 JSON。写入成功后用同一个快照调用 `editor.markSaved(json)`，这样写入期间的新编辑仍会标为未保存。再次打开时调用 `editor.load(json)`。

通过程序替换文档 JSON 中的公式时，更新公式节点的 `texExpression`，同时移除该节点原来的 `snapshot`。编辑器依靠结构化快照编辑公式，打印时使用源码。打开仅有快照的旧文件时，SDK 会从快照补回缺失的源码。原样保存文档时应保留这两个字段。

同一文档的后续公式可以使用前文定义的 TeX 宏、环境和颜色。新文档和每次独立的 `svg.formula()` 调用各自隔离这些定义。调用 `dispose()` 后，该实例尚未完成的异步调用会返回错误。

## 按需要选择接口

| 需求 | 接口 | 返回内容 |
| --- | --- | --- |
| 创建自动高度内容块 | `mountBlockEditor` 和 `createBlockRenderer` | 可编辑快照、HTML、矢量场景及编号计数 |
| 编辑图文、多段落和多公式 | `mountDocumentEditor` | 可保存、载入、导出 LaTeX 和排版的文档会话 |
| 读取当前编辑器的布局 | `editor.captureLayout(callback)` | 真实文档根节点、公式元素与元数据映射、编号数、原生 JSON 和 LaTeX |
| 指定宽度后重新排版 | `createPrintRenderer` → `captureDocument` | 排版后的整页 DOM、公式列表、页面宽高 |
| 获取打印预览 | `print.document(json, layout)` | 可用于 `iframe.srcdoc` 的 HTML |
| 独立编辑公式 | `mountFormulaEditor` | 公式源码、结构化快照和打印接口 |
| 生成单公式矢量图 | `createSvgRenderer` → `formula` | SVG 字符串、宽高和基线下方的深度 |

嵌入 Office 或批注时，可以在回调中读取文字行、图片和公式的位置。DOM 矩形以 CSS 像素计，页面宽高以 pt 计。回调结束前完成测量，返回普通数据。`heightPt` 省略时按内容高度适配单页。完整示例见[英文文档](README.md)、[可运行示例](https://github.com/zhaiyusci/vulgar-sdk/blob/v0.7.8/examples/index.html)和[类型定义](client/index.d.ts)。

## PowerPoint 接入自检

准备好本机 Tormulaext 开发构建后，在 SDK 根目录执行 `npm run build`，再运行 `.\scripts\test-powerpoint.ps1 -TormulaextRoot ..\Tormulaext`。脚本在 `build/powerpoint-tests` 单独编译 PowerPoint 加载项，通过隐藏的 WebView2 验证保存、关闭、重开、会话复用和延迟编号。它不会注册插件或启动 Office。默认使用 Visual Studio 18 Community，也可传入 `-MSBuild` 指定工具路径。

## 从源码运行

使用 Node.js 24 或更新版本。

```sh
npm ci
npm run build
npm run demo
```

打开 <http://127.0.0.1:4173/>，可直接编辑内容块，或点击右下方“长文档示例”查看独立的文档排版。`npm test` 会重新构建并执行单元测试。安装 Playwright 的 Chromium 后可用 `npm run test:browser` 验证浏览器入口和示例。

原生 SDK 使用 Qt，支持整份文档的 PDF 和 SVG 导出，其中 SVG 转换需要 Poppler。

原始代码按 [GPL-3.0-or-later](LICENSE) 提供。第三方组件的许可和来源见[第三方许可说明](THIRD_PARTY_NOTICES.md)。

