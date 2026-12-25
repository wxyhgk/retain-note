# RetainNote 界面约定

打开一篇笔记时，先看到标题和正文。导航、辅助操作和 AI 的进度安静地留在周围。重要的状态变化有短文字，也有形状或位置提示。

## 复用现有组件

- 外壳用 React、Tailwind、仓库内的 shadcn/ui 和 Radix。优先从 `src/retainnote/ui/` 找按钮、输入、菜单、弹窗和键帽。弹层挂在带 `data-ui` 的容器里。不要把预设重置扩展到编辑器、文章或插件。
- `src/retainnote/design.css` 是视觉变量的来源。访客页只打包样式和需要的组件，不加载工作区或 AI。所有者跟随应用设置，独立访客跟随自己的系统，切换不重建编辑器。
- `tokens.css` 继续用于插件可调的页面尺寸和排版。避免写死编辑栏宽度。跨主题的颜色和排版应在变量源定义，界面中只表达用途。

## 尺度

| 用途 | 选择 |
| --- | --- |
| 颜色 | 页面 `--surface`，弹层 `--surface-raised`，正文 `rgb(var(--gray-dark))`，辅助 `--retainnote-muted`。主操作用 `--accent` 和 `--on-accent`，危险用 `--danger`，焦点用 `--retainnote-focus` |
| 层次 | 边界用 `--retainnote-line`，输入框用 `-line-strong`。浮层按高度选 `-shadow-sm/pop/modal`。列表靠底色区分，避免每行加阴影 |
| 文字 | 使用 `--font-text` 和 `--font-mono`。界面字号用 `--retainnote-fs-caption/ui/body/title/heading`，分别为 12、13、14、16、20px。中文不压字距，字重 400、500、600 |
| 间距 | 优先 `--retainnote-sp-4/8/12/16/24/32` 或对应的 Tailwind 刻度。细边线和光学校正可独立处理 |
| 形状 | 列表、控件和浮层依次选 `--retainnote-radius-sm/md/lg`。内联键帽用 xs，对话框用 xl。图标优先 Lucide，14 或 16px，线宽 1.75 |
| 反馈 | 悬停、选中、按下分别用 `--retainnote-hover/selected/pressed`，禁用不可触发。短反馈用 `--retainnote-dur-fast`，位置过渡用 `--retainnote-dur`。遵守 `prefers-reduced-motion` |

## 交互验收

1. 先画本地可用的结果。等待时预留空间，空结果与失败分开，失败给出恢复动作。异步结果不可覆盖新查询或抢走已选行。共享、权限和保存等操作以实际回执为准。
2. 用鼠标悬停、Tab、方向键、回车和 Esc 检查。焦点可见，操作有名称，层关闭后焦点可恢复。中文输入法组合期间不要抢回车。菜单、快捷操作和状态徽标不能改变行高或把正文推走。
3. AI 会话区分空闲、运行、需用户操作、失败和完成。工具过程默认可折叠。待处理请求只导航到原始问题或权限卡，必须能查看上下文。费用和进度只显示服务实际提供的数据。
4. 测亮色和暗色、窄栏、长标题、触控、减少动态效果；检查 320–340px 宽度下的按钮和横向溢出。动效优先 transform、opacity，勿改变消息测量或滚动锚点。
5. 跑 `npm run lint:ui`、`npm run typecheck` 和对应的隔离浏览器测试。视觉检查可从 `tests/e2e/ui-system.spec.ts` 开始。

## 自动检查的边界

`tests/design.test.ts` 扫描 RetainNote 的 CSS、TSX 和 ui、sharing 目录下的 TS，识别常见十六进制、数字颜色函数和 Tailwind 调色板写法。存量颜色在 `tests/fixtures/ui-colors.json` 按文件、字面值和次数登记，包括语法高亮、主题预览和二维码。迁移后删除对应项，不为新组件扩表。工作区导航、查找、AI 会话顶栏和共享页另查固定字号、圆角和动画时长。字号和中文字距另有 `tests/typography.test.ts`。源码检查无法判断实际对比度、遮挡和布局稳定性，仍需看运行截图。
