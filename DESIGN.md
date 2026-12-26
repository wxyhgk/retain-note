# RetainNote 界面约定

打开一篇笔记时，先看到标题和正文。导航、辅助操作和 AI 的进度安静地留在周围。重要的状态变化有短文字，也有形状或位置提示。

## 复用现有组件

- 外壳用 React、Tailwind、仓库内的 shadcn/ui 和 Radix。优先从 `src/retainnote/ui/` 找按钮、输入、菜单、弹窗和键帽。弹层挂在带 `data-ui` 的容器里。不要把预设重置扩展到编辑器、文章或插件。
- `src/retainnote/design.css` 是视觉变量的来源。访客页只打包样式和需要的组件，不加载工作区或 AI。所有者跟随应用设置，独立访客跟随自己的系统，切换不重建编辑器。
- `tokens.css` 继续用于插件可调的页面尺寸和排版。避免写死编辑栏宽度。跨主题的颜色和排版应在变量源定义，界面中只表达用途。

## 图标

图标的数据在 `src/retainnote/icons/` 的 `actions.ts`、`objects.ts`、`blocks.ts`，React 组件由 `index.ts` 给出，编辑器里要字符串的用 `draw.ts` 的 `markup()`。画在 24 的格子上，主体在 3–21 之间，圆头圆角，矩形圆角 2.5–3，14px 时还看得清。可以参考别的软件的观感，不要拷贝它们的图标文件或路径数据：仓库是公开的。画完用 `node --experimental-strip-types tools/icon-sheet.mjs <出.html>` 看明暗两面的样张。

## 尺度

| 用途 | 选择 |
| --- | --- |
| 颜色 | 页面 `--surface`，弹层 `--surface-raised`，正文 `rgb(var(--gray-dark))`，辅助 `--retainnote-muted`。主操作用 `--accent` 和 `--on-accent`，危险用 `--danger`，焦点用 `--retainnote-focus` |
| 层次 | 边界用 `--retainnote-line`，输入框用 `-line-strong`。浮层按高度选 `-shadow-sm/pop/modal`。列表靠底色区分，避免每行加阴影 |
| 文字 | 使用 `--font-text` 和 `--font-mono`。界面字号用 `--retainnote-fs-caption/ui/body/title/heading`，分别为 12、13、14、16、20px。中文不压字距，字重 400、500、600 |
| 间距 | 优先 `--retainnote-sp-4/8/12/16/24/32` 或对应的 Tailwind 刻度。细边线和光学校正可独立处理 |
| 形状 | 列表、控件和浮层依次选 `--retainnote-radius-sm/md/lg`。内联键帽用 xs，对话框用 xl。图标一律从 `src/retainnote/icons/` 取，14 或 16px，线宽 1.75：自己画的一套（安静、圆角大、细节少），还没画的用同名的 Lucide |
| 反馈 | 悬停、选中、按下分别用 `--retainnote-hover/selected/pressed`，禁用不可触发。短反馈用 `--retainnote-dur-fast`，位置过渡用 `--retainnote-dur`。遵守 `prefers-reduced-motion` |

## 交互验收

1. 先画本地可用的结果。等待时预留空间，空结果与失败分开，失败给出恢复动作。异步结果不可覆盖新查询或抢走已选行。共享、权限和保存等操作以实际回执为准。
2. 用鼠标悬停、Tab、方向键、回车和 Esc 检查。焦点可见，操作有名称，层关闭后焦点可恢复。中文输入法组合期间不要抢回车。菜单、快捷操作和状态徽标不能改变行高或把正文推走。
3. AI 会话区分空闲、运行、需用户操作、失败和完成。工具过程默认可折叠。待处理请求只导航到原始问题或权限卡，必须能查看上下文。费用和进度只显示服务实际提供的数据。
4. 测亮色和暗色、窄栏、长标题、触控、减少动态效果；检查 320–340px 宽度下的按钮和横向溢出。动效优先 transform、opacity，勿改变消息测量或滚动锚点。
5. 跑 `npm run lint:ui`、`npm run typecheck` 和对应的隔离浏览器测试。视觉检查可从 `tests/e2e/ui-system.spec.ts` 开始。

## 自动检查的边界

`tests/design.test.ts` 扫描 RetainNote 的 CSS、TSX 和 `ui`、`sharing`、`panels` 目录下的 TS，识别常见十六进制、数字颜色函数和 Tailwind 调色板写法。颜色集中在 `design.css`，没有按文件放行的例外。图表按系列取色，语法高亮和终端保留各自的语义色。主题预览同时使用亮暗两套变量，配对二维码保持白底黑码。

工作区样式另查裸 RGB 通道、固定像素字号和圆角、非零动画时长及延迟。独立托管的小程序模板有自己的排版。字号和中文字距另有 `tests/typography.test.ts`。用 `tests/e2e/design-palette.spec.ts` 核对主题切换、键盘焦点和窄屏，再看截图确认对比度和布局。
