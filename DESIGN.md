# RetainNote 界面约定

打开一篇笔记时，先看到标题和正文。导航、辅助操作和 AI 的进度安静地留在周围。重要的状态变化有短文字，也有形状或位置提示。

## 复用现有组件

- 外壳用 React、Tailwind、仓库内的 shadcn/ui 和 Radix。优先从 `src/retainnote/ui/` 找按钮、输入、菜单、弹窗和键帽。弹层挂在带 `data-ui` 的容器里。不要把预设重置扩展到编辑器、文章或插件。
- `src/retainnote/design.css` 是视觉变量的来源。访客页只打包样式和需要的组件，不加载工作区或 AI。所有者跟随应用设置，独立访客跟随自己的系统，切换不重建编辑器。
- `tokens.css` 继续用于插件可调的页面尺寸和排版。避免写死编辑栏宽度。跨主题的颜色和排版应在变量源定义，界面中只表达用途。

## 两种料

界面和 logo 是同一件东西：一块料，里面嵌着一张纸。

- **外壳**是软件自己：左栏、标签条、设置的目录，以及所有菜单和工具条（从同一块料上推出来的一片，离光近一点）。亮色主题里是白的，暗色主题里是 logo 的碳黑。
- **纸**是读和写的内容：正文、对话、弹窗、悬停卡片、表单。平，不加渐变。亮色里和外壳同白，暗色里比外壳更深。
- 两种料靠做工分开，不靠明暗差：`--retainnote-shell` 的 160° 斜向明暗（几乎察觉不到，`fixed`，左栏和标签条是连续的一块）、上沿亮边、交界处的刻线 `--retainnote-seam`、刻线内侧一条亮边、纸边上一条很轻的内影 `--retainnote-sheet-fall`。开着的标签切掉一角，沿切角描一条 `--retainnote-tab-edge`。
- 亮色里不要出现深色大面。碳黑只给小而实的东西：主按钮、勾选框、开着的开关的槽、页面树里当前那页的图标。
- 新的菜单加进 `design.css` 里外壳的名单（两处：给料的一处，推导的一处），自己的列加 `data-material="shell"`，里面照常用 `--gray-dark`、`--retainnote-hover` 等变量，不用另配颜色。

## 怎么换一套样子

样子只有一处：`design.css` 最前面的 `--look-…` 源变量，亮、暗各一块，每块 39 个，都要给全。改这两块的值，左栏、标签、菜单、按钮、开关、选中行、焦点框和设置里的外观预览一起变，不用动组件。

| 源变量 `--look-…` | 管什么 |
| --- | --- |
| `paper` `soft` `raised` | 纸：页面底色，纸上再深一点的底（代码块、表头），浮起来的纸（弹窗、卡片） |
| `ink` `text` `quiet` `line` | 纸上的墨色：标题，正文，次要文字和图标，实线。写成 `r, g, b` |
| `shell-from` `shell-to` | 外壳斜向明暗的两端。菜单和工具条由它们推出来，离光近一点 |
| `shell-ink` `shell-text` `shell-quiet` `shell-danger` | 外壳上的墨色三级，和外壳上的红字 |
| `wash` `outline` | 悬停行上多少墨（选中、按下按比例加深），控件边线多浓 |
| `lit` `seam` `here` | 亮边，外壳和纸交界的刻线，开着或选中的东西的描边 |
| `slant` `cast` `depth` | 光的角度，影子的颜色，影子多重（白底约 1，碳黑约 3） |
| `key-from` `key-to` `key-ink` `accent` `cap` | 主按钮的两端和字，它的平色（勾、实心标记），其他按键的底色 |
| `lamp-from` `lamp-to` `lamp-seat` | 指示灯的两端和灯座，灯座也是开关打开后的槽 |
| `focus` `select` | 焦点框，选中的块和文字（也是拖放落点） |
| `danger` `success` `warning` | 出错和删除、做完、等待 |
| `radius` `cut` | 圆角基数（其余圆角按比例），标签切角的大小 |
| `icon-rest` `icon-hover` `icon-on` | 图标静止、指着、选中时多实 |

- 外壳和纸的深浅互不相干，深外壳配浅纸也行。`focus` 要在两种料上都有 3:1，灯座要始终是深色。
- 换完算一遍对比：文字 4.5:1，控件边线和焦点框 3:1。
- 往下一层是用途变量（`--retainnote-…`，以及插件也在用的 `--surface`、`--gray`、`--accent` 等旧名字），由源变量推出来，明暗同一份算法。组件只用这一层：渐变写 `--retainnote-key-main`、`-wash-hover` 等，边线和影子写 `box-shadow: var(--retainnote-ring)`、`-rim`、`-drop`、`-focus-ring`、`-shadow-pop` 等，几个叠起来用逗号。没有合适的就在这一层加，不在组件里写，也不直接用 `--look-…`。
- 按主题分开写的只剩内容自己的颜色（代码高亮、数据库选项、图表、成员、终端），单独一段，换样子时不用动。
- `npm run lint:ui` 守着两条：组件不自己写渐变和影子（遮罩除外），两个主题的源变量一个不多一个不少。

## 按键、凹槽和指示灯

能按的才有厚度，其余一律是平的，靠底色区分。

- **按键**：主按钮 `--retainnote-key-main`，描边按钮、下拉框、单选里选中的那个 `--retainnote-key`。斜向明暗，上沿亮、下沿暗（`-edge`），按下换成 `-down` 并下沉 `--retainnote-key-travel`（1px）。键帽用 `--retainnote-cap-edge`。
- **凹槽**：输入框、勾选框、成组的单选、开关，`--retainnote-well` 加 `-well-edge`，边用 `--retainnote-line-strong`。开关是方槽里一个实心滑块，打开后槽变黑（`-slot-on`），露出一格绿灯。
- **选中**的行和标签是平的一块 `--retainnote-selected`，在外壳上再加 `--retainnote-chosen`：亮色里微微压进去，暗色里上沿一条亮边。
- **青柠绿**只说两件事：「现在这里」（页面树里开着的那页，图标像 logo，绿在右下那一脚：`fileCurrent`、`tableCurrent`）和「开着、正在做」（开关、AI 正在运行、另一个窗口正开着：`--retainnote-lamp`，类名 `rn-lamp`）。做完了、未读、选中都不用它。它总贴着碳黑色，因为在白底上只有约 1.2:1；不当底色、线条和文字，旁边要另有形状或文字说明。

## 图标

图标全部自己画，数据在 `src/retainnote/icons/`：`actions.ts`（动作）、`objects.ts`（东西和状态）、`blocks.ts`（编辑器）、`properties.ts`（数据库）、`plugins.ts`（插件）。React 组件由 `index.ts` 给出，编辑器里要字符串的用 `draw.ts` 的 `markup()`。

- **整套的样子只在 `draw.ts` 顶部改**：粗细 `WEIGHT`（线、块上的记号、最细的字行和缝、字母的笔画、点）、端头和转角 `CORNER`、角度 `ANGLE`、各族的底形 `body`（纸页、文件夹、气泡、六边形、盾、窗口……）。别的文件只引用，不写死粗细；改了 `WEIGHT.line`，把 `design.css` 的 `--retainnote-icon-stroke` 改成同一个数。图标里不写颜色，只用 `currentColor` 和 `design.css` 的变量。
- **一个图形只画一次、一个名字**：同一个东西直接引用，不起别名再画一份。
- **`packages/`、`plugins/` 和样式里的 mask** 不能引用 `src/`，里面写的是副本，登记在 `tools/icon-copies.mjs`。改了图标跑一次 `node --experimental-strip-types tools/icon-copies.mjs` 写过去；忘了的话 `npm run lint:ui` 会报。

- 东西画成实心块，细节是挖穿的洞（`block(外形, ...洞)`，evenodd），底色从洞里透出来，不用白色去盖。只有箭头、加号、叉、勾这类动作画线：平头、尖角。
- 画在 24 的格子上，主体在 3–21 之间。角度只用 0、30、45、90 度，直角不倒圆，点是方的。洞和缝至少 2 个单位，14px 时还看得清；一个图标最多两三个洞。
- 平时灰（`--retainnote-icon-rest`），指着、选中、按下或在按键上时才变实，这样实心不显重，菜单里也不抢文字。
- 开关成对的（星、书签）：没开挖空，开了填实，由 `plug()` 处理。
- 可以参考别的软件的观感，不要拷贝它们的图标文件或路径数据：仓库是公开的。画完用 `node --experimental-strip-types tools/icon-sheet.mjs <出.html>` 看明暗两面的样张。

## 尺度

| 用途 | 选择 |
| --- | --- |
| 颜色 | 页面 `--surface`，弹层 `--surface-raised`，正文 `rgb(var(--gray-dark))`，辅助 `--retainnote-muted`。主操作用 `--accent` 和 `--on-accent`，危险用 `--danger`，焦点用 `--retainnote-focus` |
| 层次 | 边界用 `--retainnote-line`，输入框用 `-line-strong`（两种料上都有 3:1）。浮层按高度选 `-shadow-sm/pop/modal`。列表靠底色区分，避免每行加阴影 |
| 文字 | 使用 `--font-text` 和 `--font-mono`。界面字号用 `--retainnote-fs-caption/ui/body/title/heading`，分别为 12、13、14、16、20px。中文不压字距，字重 400、500、600 |
| 间距 | 优先 `--retainnote-sp-4/8/12/16/24/32` 或对应的 Tailwind 刻度。细边线和光学校正可独立处理 |
| 形状 | 列表、控件和浮层依次选 `--retainnote-radius-sm/md/lg`。内联键帽用 xs，对话框用 xl（3、4、6、8、10px）。小标签也是小方块，不用胶囊形。图标一律从 `src/retainnote/icons/` 取，14 或 16px，没有的先画 |
| 反馈 | 悬停、选中、按下分别用 `--retainnote-hover/selected/pressed`，禁用不可触发。短反馈用 `--retainnote-dur-fast`，位置过渡用 `--retainnote-dur`。遵守 `prefers-reduced-motion` |

## 交互验收

1. 先画本地可用的结果。等待时预留空间，空结果与失败分开，失败给出恢复动作。异步结果不可覆盖新查询或抢走已选行。共享、权限和保存等操作以实际回执为准。
2. 用鼠标悬停、Tab、方向键、回车和 Esc 检查。焦点可见，操作有名称，层关闭后焦点可恢复。中文输入法组合期间不要抢回车。菜单、快捷操作和状态徽标不能改变行高或把正文推走。
3. AI 会话区分空闲、运行、需用户操作、失败和完成。工具过程默认可折叠。待处理请求只导航到原始问题或权限卡，必须能查看上下文。费用和进度只显示服务实际提供的数据。
4. 测亮色和暗色、窄栏、长标题、触控、减少动态效果；检查 320–340px 宽度下的按钮和横向溢出。动效优先 transform、opacity，勿改变消息测量或滚动锚点。
5. 跑 `npm run lint:ui`、`npm run typecheck` 和对应的隔离浏览器测试。视觉检查可从 `tests/e2e/ui-system.spec.ts` 开始。

## 自动检查的边界

`tests/design.test.ts` 还有「怎么换一套样子」里说的两条。它扫描 RetainNote 的 CSS、TSX 和 `ui`、`sharing`、`panels` 目录下的 TS，识别常见十六进制、数字颜色函数和 Tailwind 调色板写法。颜色集中在 `design.css`，没有按文件放行的例外。图表按系列取色，语法高亮和终端保留各自的语义色。主题预览同时使用亮暗两套变量，配对二维码保持白底黑码。

工作区样式另查裸 RGB 通道、固定像素字号和圆角、非零动画时长及延迟。独立托管的小程序模板有自己的排版。字号和中文字距另有 `tests/typography.test.ts`。用 `tests/e2e/design-palette.spec.ts` 核对主题切换、键盘焦点和窄屏，再看截图确认对比度和布局。
