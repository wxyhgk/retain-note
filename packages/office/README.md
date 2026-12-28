# @blog/office

在网页里看 Word、PowerPoint、Excel：博客和 RetainNote 都用这一份。文件只在浏览器里读，不上传到别处。

| 文件 | 内容 |
|---|---|
| `kinds.mjs` | 按扩展名认文件（`officeKind`）；哪些能当表格读（`tableSource`）。文件大小的写法用 `@blog/ui/file-size.mjs` |
| `render.ts` | 画文件：docx-preview 画 Word，pptx-preview 画幻灯片，SheetJS 画表格；`firstSheetRows` 取第一张表 |
| `viewer.ts` | `openOfficeFile(url, name)`：在页面上的大窗口里看整个文件 |
| `card.ts` | 卡片：首页缩略图、名称、页数、大小，「预览」「下载」；`connectOfficeCards()` |
| `word.ts` | Word 画进 shadow root（文档的样式出不来）：AI 面板的文件视图用（照 Kettu） |
| `sheets.ts`、`sheet-worker.ts`、`sheet-parse.ts`、`sheet-data.ts`、`sheet-layout.ts` | 表格在 worker 里读（页面不卡），每张表打包成数组交回；画表格时只画看得见的行列（`sheet-layout.ts`）。AI 面板的文件视图用（照 Kettu） |
| `sheet-values.ts` | 表格里存的值（不是显示的字），给 AI 读附件用；在服务器和命令行里跑 |
| `bytes.ts` | 从开头几个字节认出有密码的、旧的 OLE2 文件；页面里最多画多大的文件 |
| `office.css` | 卡片和窗口的样式，用网站的颜色变量（`--gray`、`--surface`…） |

查看组件只在真的打开文件时才加载。

测试：`node --experimental-strip-types --test packages/office/test/*.test.ts`（仓库根目录的 `npm test` 会一起跑）。
