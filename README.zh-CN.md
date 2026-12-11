# Vulgar SDK 中文快速开始

这个仓库提供文档编辑器、公式编辑器、打印排版器和公式 SVG 渲染器。四个入口可以单独使用。浏览器端使用 JavaScript 和 TypeScript，原生应用可以使用 [C 接口](native/README.md)。

## 在现有项目中安装

```sh
npm install https://github.com/zhaiyusci/vulgar-sdk/releases/download/v0.1.0/vulgar-sdk-0.1.0.tgz
npx vulgar-sdk-assets public/vulgar
```

第二条命令把四个页面、脚本、样式、字体和许可文件复制到指定目录。首次使用时请指定空目录。假设你的应用把 `public` 作为静态资源根目录，就可以用 `/vulgar/` 访问这些文件。宿主页面和资源必须同源，请使用 HTTP 或 HTTPS。升级后重新复制资源，确保客户端和资源版本一致。

在页面上放置 `<div id="editor" style="height:70vh"></div>` 和 `<iframe id="preview"></iframe>`。在前端模块中运行以下代码。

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

## 按需要选择接口

| 需求 | 接口 | 返回内容 |
| --- | --- | --- |
| 编辑图文、多段落和多公式 | `mountDocumentEditor` | 可保存、载入、导出 LaTeX 和排版的文档会话 |
| 读取当前编辑器的布局 | `editor.captureLayout(callback)` | 真实文档根节点、公式元素与元数据映射、编号数、原生 JSON 和 LaTeX |
| 指定宽度后重新排版 | `createPrintRenderer` → `captureDocument` | 排版后的整页 DOM、公式列表、页面宽高 |
| 获取打印预览 | `print.document(json, layout)` | 可用于 `iframe.srcdoc` 的 HTML |
| 独立编辑公式 | `mountFormulaEditor` | 公式源码、结构化快照和打印接口 |
| 生成单公式矢量图 | `createSvgRenderer` → `formula` | SVG 字符串、宽高和基线下方的深度 |

嵌入 Office 或批注时，可以在回调中读取文字行、图片和公式的位置。DOM 矩形以 CSS 像素计，页面宽高以 pt 计。回调结束前完成测量，返回普通数据。`heightPt` 省略时按内容高度适配单页。完整示例见[英文文档](README.md)、[可运行示例](examples/index.html)和[类型定义](client/index.d.ts)。

## 从源码运行

使用 Node.js 24 或更新版本。

```sh
git clone https://github.com/zhaiyusci/vulgar-sdk.git
cd vulgar-sdk
npm ci
npm run build
npm run demo
```

打开 <http://127.0.0.1:4173/>，修改图文文档和打印宽度，查看排版结果并下载原生文档或打印 HTML。`npm test` 会重新构建并执行单元测试。安装 Playwright 的 Chromium 后可用 `npm run test:browser` 验证四个入口。

原生 SDK 使用 Qt，支持整份文档的 PDF 和 SVG 导出，其中 SVG 转换需要 Poppler。独立仓库保留引文和参考文献排版，未包含单独的文献库管理应用。

原始代码按 [GPL-3.0-or-later](LICENSE) 提供，所含 citeproc-js 使用 AGPL-3.0-or-later。集成和分发前请阅读[第三方许可说明](THIRD_PARTY_NOTICES.md)，其中包括通过网络向用户提供相应源码的要求。

