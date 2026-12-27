# 段落、标题、折叠标题、引用、提示块、分割线

核对日期：2026-12-27

写法和可信度标记见 [README.md](README.md)。每条事实后面跟标记和来源；方括号里的编号就是链接，点了打开那一页，全部列在[文末来源表](#来源)。【未证实】的都要先在真的 Notion 里试，再照着做。

## 先看这几条

- `>` 加空格是**折叠列表**，`"` 加空格才是**引用**。【官方】[K]
- 引用默认和正文一样大（2021-07 起），大号要在块菜单的 Quote size 里选，选了以后新建的引用都用大号。【官方】[R1]
- 帮助页有几处没跟上产品：还写着引用是「更大的字」、标题「三级」【官方】[B] [H]，而标题 4 已在 2026-03-26 的更新里发布。【官方】[R3]
- 普通标题没有下级块，折叠标题才有。【官方】[A]
- 公开资料几乎不写 ↩、⌫ 在块开头、中间、空块时做什么。下面标【未证实】的按键不能直接当规格。

## 几种块都一样的

后面各节不再重复。

**插入和转换**

- 行左边的 ＋、行内打 `/`，都能打开块的菜单。【官方】[B]
- 快捷输入在新的一行或**已有内容的行首**都能用。【官方】[K]
- 已有的块：在开头或末尾打 `/turn` 选类型；或 ⌘/（Ctrl+/）后输入类型名；或 ⋮⋮ → Turn into。【官方】[K] [B]
- 也可以直接打类型，如 `/turncallout`、`/turnintotoggleh1`。【官方】[G] [R2]
- 转换只改类型，内容和属性都留着，可以转回来。【官方】[DM]、【第三方】[F2]
- 转换父块时，下级块一起被转换或移动。【第三方】[F3] 原文说得笼统，没有逐种块说明。
- 有下级块的块转成折叠列表，原来的下级内容放进折叠里。【第三方】[MG]

**按键**

- ↩ 新起一行（一个新块）；⇧↩ 在同一块里换行。【官方】[K]
- Tab 把这一块放进上面那一块里，⇧Tab 移出来。选中父块，下级块也一起选中。【官方】[K]
- ⌘A 按一次选中光标所在的块；Esc 也是选中这一块，再按取消。【官方】[K]
- 选中块以后：↑↓ 换一块，⇧↑↓ 扩大选择，↩ 进去改字，⌫ 或 ⌦ 删掉，⌘D 复制一份，⌘⇧方向键移动。【官方】[K]
- ⌘↩ 对当前块做它的「主要动作」：开页面、勾待办、开合折叠列表项、全屏看图。段落、普通标题、引用、提示块、分割线不在这张单子里。【官方】[K]

**块菜单**（点 ⋮⋮）

- 有：Turn into、Color（只有部分块有）、Copy link to block、Duplicate、Move to、Delete、Comment、Suggest edits、Edit with AI、Ask AI，还显示字数。【官方】[B]
- 颜色也可以打 `/red`、`/blue background`，`/default` 去掉；⌘⇧H 用上一次的颜色。【官方】[K]
- 颜色有 9 种，各有文字色和背景色两种，加上默认。【官方】[A]

**配色**：别人在 2026-12-18 对照 Notion 的样式表量的。【第三方】[C]

| 颜色 | 亮色：文字 | 亮色：块背景 | 暗色：块背景 |
|---|---|---|---|
| 默认 | `#2C2C2B` | `#FFFFFF` | `#191919` |
| 灰 | `#7D7A75` | `#F0EFED`（提示块 `#F9F8F7`） | `#383836` |
| 棕 | `#9F765A` | `#F5EDE9` | `#45362D` |
| 橙 | `#D27B2D` | `#FBEBDE` | `#53361F` |
| 黄 | `#CB9434` | `#F9F3DC` | `#504425` |
| 绿 | `#50946E` | `#E8F1EC` | `#263D30` |
| 蓝 | `#387DC9` | `#E5F2FC` | `#233850` |
| 紫 | `#9A6BB4` | `#F3EBF9` | `#3C2D47` |
| 粉 | `#C14C8A` | `#FAE9F1` | `#4E2B3C` |
| 红 | `#CF5148` | `#FCE9E7` | `#502C29` |

- 暗色下默认文字是 `#F0EFED`，其余九种文字色和亮色相同。【第三方】[C]
- 亮色下只有灰色的提示块和普通块背景不同；暗色下两者都相同。【第三方】[C]

**字号间距的来源**，下面「样子」都用这两份：

- **实测 2023**：有人 2023-05-05 用开发者工具看 Notion 网页记下的值。【第三方】[Z] 时间较早，用之前重新量。
- **仿制品**：react-notion-x 的样式表，**不是 Notion 自己的 CSS**。【第三方】[X] 只能参考。

## 段落（Text）

### 1. 是什么、能放什么

- 普通文字。【官方】[B]
- 能有下级块：API 里 `paragraph` 有 `children`。【官方】[A]
- 标签页块的直接下级只能是段落，段落的文字当标签名；段落的 `icon` 也只在这时能设。【官方】[A]

### 2. 怎么插入

- 斜杠：`/text` 或 `/plain`。【官方】[K]
- 快捷键：⌘⌥0（Windows、Linux 是 Ctrl+Shift+0）。【官方】[K]
- Markdown 快捷输入：没有列出，直接打字就是。【官方】[K]

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ↩ | 末尾 | 离开这一块，下面新起一块【第三方】[F1] |
| ↩ | 中间 | 从光标处拆成两段【未证实】 |
| ↩ | 开头 | 上面多一个空段落【未证实】 |
| ↩ | 空的 | 再多一个空段落【未证实】；嵌套的空段落是否先往外移一层，没查到 |
| ⇧↩ | 任意 | 同一段里换行【官方】[K] |
| ⌫ | 开头 | 并进上一块【未证实】；嵌套时是否先往外移，没查到 |
| ⌫ | 空的 | 删掉这一块，光标到上一块末尾【第三方】[CD] |
| ⌦ | 末尾 | 把下一块并上来【未证实】 |
| Tab / ⇧Tab | 任意 | 嵌进上面那块 / 移出来【官方】[K] |

### 4. 菜单和选项

- 只有共有的几项，没查到段落专有的设置。
- 整页可选三种字体（Default、Serif、Mono）和 Small text；都是页面的设置，不是块的。【官方】[S]

### 5. 样子

- 内边距上下 3px、左右 2px；外边距上 1px、下 0。【第三方】实测 2023 [Z]
- 正文 16px、行高 1.5。【第三方】仿制品 [X]
- 下级块缩进 1.5em。【第三方】仿制品 [X]
- 空的时候写什么：没查到可靠来源。

### 6. 和 RetainNote 有关的

- Notion 自己的 Markdown（v2）：段落就是普通文字；要带颜色或下级块时写成 `<p>…</p>`；空段落写 `<p />`；块内换行是行末的 `\`。【官方】[M]
- 普通 Markdown 存不下「段落的下级块」。要支持段落嵌套，得先定怎么存。
- 换行、空段落要能原样写回，否则来回几次会丢。

### 7. 没查到的

- 拆开带下级块的段落时，下级块跟前一半还是后一半。
- 开头 ⌫ 时，下级块去哪。
- 光标上下移动时怎么保持列的位置。

## 标题 1 / 2 / 3 / 4

### 1. 是什么、能放什么

- 四级。标题 4 比标题 3 小、比正文大。【官方】[R3]
- 普通标题**不能有下级块**：API 只在 `is_toggleable` 为 `true` 时允许。【官方】[A]
- 在 Notion 的 Markdown 里给普通标题写下级内容，会变成同级的块。【官方】[M]
- 能放进提示块，放进去照样出现在目录里。【官方】[S]
- 缩进的标题**不进**目录块。【官方】[H] 和上一条放在一起看：提示块里的算，缩进的不算。

### 2. 怎么插入

| | 标题 1 | 标题 2 | 标题 3 | 标题 4 |
|---|---|---|---|---|
| 斜杠 | `/h1` `/#` | `/h2` `/##` | `/h3` `/###` | 菜单里有 Heading 4【第三方】[SF]；`/h4` 未证实 |
| 快捷输入（加空格） | `#` | `##` | `###` | `####`【未证实】 |
| 快捷键 | ⌘⌥1 | ⌘⌥2 | ⌘⌥3 | 没有列出 |

- 标题 1–3 的三行都是【官方】[K]。Windows、Linux 用 Ctrl+Shift+数字。
- ⌘⌥4 已经是**待办**，不是标题 4。【官方】[K]
- `####` 在 Notion 的 Markdown 接口里是标题 4【官方】[MW]；这不等于在编辑器里打字也行。

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ↩ | 末尾 | 下面新起一个正文段落【第三方】[FW] |
| ↩ | 中间 | 拆成两块；后一半是标题还是正文，没查到 |
| ↩ | 开头 | 上面多一个空块，标题往下移【未证实】 |
| ↩ | 空的 | 没查到 |
| ⇧↩ | 任意 | 块内换行【官方】[K]（通用规则，没有单独提标题） |
| ⌫ | 开头 | 先变成正文，再按才并进上一块【未证实】 |
| ⌫ | 空的 | 变成正文【未证实】 |
| Tab | 任意 | 通用规则是嵌进上面那块【官方】[K]；有教程说普通标题不能被嵌套【第三方】[F3]，两处不一致，要试 |

### 4. 菜单和选项

- Turn into 里有另外几级标题和 Toggle heading 1 / 2 / 3。【官方】[H] 有没有 Toggle heading 4，帮助页没写。
- 可以整块上色；目录块不跟着变，它只有自己的一种颜色。【官方】[H]
- 页面有两个以上标题时，右侧自动出现目录，鼠标移上去展开；可以在页面设置里关。【官方】[H]
- 标题本来就是粗的，不能再加粗。【第三方】[F1]

### 5. 样子

| | 字号 | 字重 / 行高 | 上边距 | 下边距 | 来源 |
|---|---|---|---|---|---|
| 页面标题 | 40px | 700 / 1.2 | 没记 | 没记 | 实测 2023 [Z] |
| 标题 1 | 1.875em | 600 / 1.3 | 2em | 4px | 实测 2023 [Z] |
| 标题 2 | 1.5em | 600 / 1.3 | 1.4em | 1px | 实测 2023 [Z] |
| 标题 3 | 1.25em | 没记 | 1em | 1px | 实测 2023 [Z] |
| 标题 4 | 1.15em | 600 / 1.3 | 1em | 1px | 仿制品 [X] |

- 整张表【第三方】。正文按 16px 算，标题 1–3 约 30、24、20px（换算得来）。
- 标题 4 的数来自仿制品，**没有找到对 Notion 本身的测量**。
- 内边距和段落一样，上下 3px、左右 2px。【第三方】实测 2023 [Z]
- 空的时候写什么：没查到可靠来源。

### 6. 和 RetainNote 有关的

- 存成 `#` 到 `####`，和 Notion 的 Markdown 接口一致。【官方】[MW]
- 接口的旧版（v1，已弃用）把五、六级标题变成四级。【官方】[E] 我们的 Markdown 有六级，别照着压掉。
- [`docs/features/editor.md`](../features/editor.md) 现在写的是标题 1–3；要对齐可以加标题 4，但 ⌘⌥4 留给待办。

### 7. 没查到的

- 标题中间按 ↩ 后半段的类型；空标题按 ↩ 的结果。
- 编辑器里 `####` 加空格和 `/h4` 能不能用。
- 标题 4 的真实字号、边距；目录里怎么缩进。

## 折叠标题（Toggle heading）

### 1. 是什么、能放什么

- 看着像标题，能像折叠列表一样收起下面的内容，也出现在目录里。【第三方】[F4]
- 能有下级块。API 里它不是单独的类型，就是 `heading_1`–`heading_4` 加 `is_toggleable: true`。【官方】[A]
- 收起的只是它的**下级块**，不是「到下一个同级标题为止」。【未证实】从上一条推出来的。
- 收起时，里面的字不算进页面字数。【第三方】[F4]

### 2. 怎么插入

- 斜杠菜单或 ＋：Toggle heading 1 / 2 / 3。【官方】[R2]
- 空的标题里打 `>`，或空的折叠块里打 `#` / `##` / `###`。【官方】[R2]
- 所以连着打 `> ` 再打 `# ` 就是折叠标题 1。【第三方】[U]
- 转换：⋮⋮ → Turn into，或 `/turnintotoggleh1`。普通文字也能直接转。【官方】[R2] [H]
- 折叠标题 4：接口支持【官方】[A]，界面怎么插入没查到。

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ⌘↩ | 任意 | 官方只写了开合「折叠列表项」【官方】[K]；折叠标题也一样【未证实】 |
| ⌘⌥T | 任意 | 展开或收起全部折叠【官方】[K] |
| ↩ | 末尾，展开着 | 进到里面，成为第一个下级块【未证实】 |
| ↩ | 末尾，收着 | 在下面新起一块，里面的内容不动【未证实】 |
| ↩ | 中间、开头、空的 | 没查到 |
| ⌫ | 开头 | 没查到（可能先变普通标题或正文） |
| Tab | 在下面一块按 | 嵌进折叠标题里（通用规则）【官方】[K] |

- ⌘⌥T 有矛盾：快捷键页说能一次开合全部【官方】[K]，标题那页说「没有办法一次全开或全关」【官方】[H]。第三方也说这个快捷键能用【第三方】[MG]，多半是标题那页旧了。
- 对照：开源编辑器 BlockNote 是展开时 ↩ 进里面，收着时 ↩ 拆开、藏着的下级块留在原处，开头 ⌫ 先变普通标题、再变正文。【第三方】[N1] **这是 BlockNote 的做法，不等于 Notion。**

### 4. 菜单和选项

- 共有的几项。没有「默认展开 / 默认收起」的设置。【官方】[H]

### 5. 样子

- 和普通标题看着几乎一样，多了能开合的部分。【第三方】[F4]
- 三角的大小、下级块的缩进、空的时候里面写什么：没查到对 Notion 的测量。

### 6. 和 RetainNote 有关的

- Notion 的 Markdown（v2）写成 `<toggle heading="h2">标题…</toggle>`，下级内容空一行接着写。【官方】[M]
- 我们现在的「折叠标题下面的一节」是另一回事：任何标题都能折，折到下一个同级标题，不写进文件（见 [`editor.md`](../features/editor.md)）。
- 这种做法在 Markdown 里更自然，不必改成 Notion 的结构；能借的是插入方式和 ⌘↩、⌘⌥T。
- 如果要导入 Notion 的折叠标题，得决定：下级内容摊平放在标题下面，还是用 `<details>`。

### 7. 没查到的

- 折叠标题转回普通标题时，下级块去哪。普通标题不能有下级块，所以必须有个去处；多半留在原处变成同级，但没有来源。
- 新建时是开着还是收着；开合状态按人、按设备还是按页面记。

## 引用（Quote）

### 1. 是什么、能放什么

- 左边一条竖线的文字块。【第三方】[F1]
- 能有下级块：API 里 `quote` 有 `children`。【官方】[A]
- 官方的 Markdown 示例里，引用中放了列表和提示块。【官方】[M]

### 2. 怎么插入

- 斜杠：`/quote`。【官方】[K]
- 快捷输入：`"` 加空格。**不是 `>`**，`>` 是折叠列表。【官方】[K]
- 快捷键：没有列出。【官方】[K]
- 转换：⋮⋮ → Turn into → Quote。【第三方】[Q]

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ↩ | 任意 | **没查到，而且说法不一**：通用规则是另起一块【官方】[K]；也有印象是在引用里换行【未证实】。必须试 |
| ⇧↩ | 任意 | 块内换行【官方】[K]（通用规则，没有单独提引用） |
| ↩ | 空的 | 没查到 |
| ⌫ | 开头 | 变回正文【未证实】 |
| ⌫ | 空的 | 变回正文【未证实】 |
| Tab | 在下面一块按 | 嵌进引用里（通用规则）【官方】[K] |

- 对照：BlockNote 里 `>` 和各种引号加空格**都**是引用，另有快捷键 Mod+Alt+Q。【第三方】[N2] 不等于 Notion。

### 4. 菜单和选项

- 专有的一项：**Quote size**（默认 / 大号）。【官方】[R1]
- 选过以后，以后新建的引用都用这个大小。【官方】[R1]
- 大号时把引用套在引用里，每深一层字更大；默认大小没有这个效果。【第三方】[QB]
- 可以整块上色，API 有 `color`。【官方】[A]

### 5. 样子

- 外边距上下各 4px。【第三方】实测 2023 [Z]
- 默认字号和正文一样。【官方】[R1]
- 仿制品：左边线 3px、用文字的颜色，内边距 0.2em 0.9em，字号 1.2em。【第三方】[X] 1.2em 像是照旧的大号做的，**不能当成大号的准确值**。
- 大号的准确字号、行高：没查到。

### 6. 和 RetainNote 有关的

- 存成 `> `。Notion 的 Markdown（v2）也是；带颜色或下级块时写成 `<quote>`。【官方】[MI]
- v2 里两个引用之间要空一行，否则并成一个；紧跟在引用后面的普通行也会被并进去。【官方】[MI]
- 我们的 `> ` 是引用，和 Markdown 一致，和 Notion 不同。从 Notion 来的人会打 `"`，可以考虑也认，但要和引号自动配对协调。
- 大号引用在 API 里读不出来，导入时只能当普通引用。【第三方】[SV]
- 普通 Markdown 也没有地方存大号；要做就得自己定写法。

### 7. 没查到的

- ↩ 在引用里到底怎么走，连按两次能不能出来。**这是最要紧的一条。**
- 带下级块的引用转成正文、标题时，下级块去哪。
- 竖线的宽度和颜色在 Notion 里的实际值。

## 提示块（Callout）

官方中文界面叫「标注」。【官方】[ZH]

### 1. 是什么、能放什么

- 带图标的框，用来写提示、警告。【官方】[B]
- 能放别的块，如列表、标题，可以在里面拖着排。【官方】[S]
- 教程说几乎什么块都能放：列表、折叠、图片。【第三方】[F5]
- 能放进分栏。【官方】[S]
- API：在「能有下级块」的名单里；它自己有 `rich_text`、`icon`、`color`。【官方】[A] 由此推断：第一段文字是块自己的，其余是下级块。

### 2. 怎么插入

- ＋ → Callout，或 `/callout` 加 ↩。【官方】[S]
- 转换：`/turncallout`。【官方】[G]
- 快捷输入、快捷键：快捷键页都没有列。【官方】[K]

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ↩ | 第一行末尾 | **两篇教程说法相反**，见下 |
| ⇧↩ | 任意 | 同一块里换行，不是新块，所以两行之间插不进分割线【第三方】[F6] |
| Tab | 紧跟在提示块下面的一块 | 进到提示块里，成为新的一行【第三方】[F6] |
| ↩ | 里面的空行 | 没查到（是否跳出来） |
| ⌫ | 开头 | 没查到 |
| ⌫ | 里面第一个下级块的开头 | 没查到 |

- 说法一：↩ 后光标到了提示块**外面**，按 Tab 再回来。【第三方】[F6]，2024-05 首发。
- 说法二：↩ **不会**离开提示块，可以一直往下写。【第三方】[F5]，页面标的日期是 2026-02。
- 两篇在同一个网站上。可能是 Notion 中间改过，也可能是说的情形不同；要试。

### 4. 菜单和选项

- 点图标：换一个、随机换、上传图片（建议 280×280 像素）、贴图片链接、Remove 去掉。【官方】[S]
- API 里图标可以是表情、自定义表情、Notion 自带图标、文件。【官方】[A]
- 颜色在 ⋮⋮ → Color。选 Default 是**白底加浅灰细边**。【官方】[S]
- 给整块选了非黑的**文字颜色**，也会变成白底加浅灰细边，背景色就没了。【官方】[S]
- 没查到标题栏、种类、折叠这类设置。

### 5. 样子

- 默认颜色：没有底色，一圈浅灰细边。【第三方】[C] 官方也这么说。【官方】[S]
- 灰底是 `#F9F8F7`，比普通块的灰底浅。【第三方】[C]
- 新建时的默认图标：很多人印象是 💡，**没有找到明说的来源**【未证实】。开发者文档的示例里用过 💡【官方】[CL] 和 ⭐【官方】[A]，示例不代表默认值。
- 新建时的默认颜色（灰底还是细边）：【未证实】。
- 仿制品：内边距 16px（左 12px），圆角 8px，边框 1px，外边距上下 4px，图标 24px 见方，图标和文字隔 8px。【第三方】[X] 不是对 Notion 的测量。

### 6. 和 RetainNote 有关的

- Notion 导出 Markdown 时，提示块变成 **HTML**，因为 Markdown 没有对应写法。【官方】[EX]
- Notion 的 Markdown 接口写成 `<callout icon="💡" color="yellow_bg">…</callout>`。【官方】[M]
- 我们存成 `> [!TIP]`，有种类、标题、折叠，比 Notion 多；Notion 是任意图标加任意颜色，比我们自由。
- 导入时要定：图标和颜色怎么对到种类，对不上的怎么留。

### 7. 没查到的

- ↩ 怎么走，空行 ↩ 能不能出来（见上）。
- 转成正文、引用时，下级块留在原处还是一起变。
- 去掉图标以后，文字是不是往左靠。
- Notion 自己的内边距、圆角。

## 分割线（Divider）

### 1. 是什么、能放什么

- 一条细灰线，没有文字。【官方】[B]
- 不能有下级块：API 里 `divider` 是空对象，也不在「能有下级块」的名单里。【官方】[A]
- 能放进提示块。【第三方】[F6]
- 有教程说分割线除了折叠列表和折叠标题，别处都不能嵌套【第三方】[F3]，和上一条不一致，可能旧了。

### 2. 怎么插入

- 打 `---`，连打三个横杠就自动出现；帮助页没有要求再按空格或 ↩。【官方】[H]
- 斜杠：`/div`。＋ 菜单里也有。【官方】[K] [H]
- 快捷键：没有列出。【官方】[K]

### 3. 按键

| 按键 | 位置 | 做什么 |
|---|---|---|
| ⌫ / ⌦ | 选中时 | 删掉【官方】[K]（对所有选中的块） |
| ⌫ | 在下面一块的开头 | 没查到（先选中分割线，还是直接删） |
| ⌦ | 在上面一块的末尾 | 没查到 |
| ↩ | 选中时 | 没查到 |
| ↑↓ | 从上下的块经过 | 跳过还是选中，没查到 |

- 打完 `---` 以后光标在下面新的一行。【未证实】

### 4. 菜单和选项

- 能像别的块一样拖。【官方】[H]
- 没查到粗细、样式的设置；教程说改不了粗细。【第三方】[D]（2024-02 更新）
- 颜色：同一篇教程说改不了【第三方】[D]；Super 的教程说能从 ⋮⋮ → Color 改线的颜色【第三方】[SU]，2026-12 更新的一篇也照这么说【第三方】[NS]。API 没有 `color` 字段。【官方】[A] 以实际为准。

### 5. 样子

- 细、浅灰。【官方】[K] [B]
- 仿制品：1px，外边距上下 6px。【第三方】[X] 不是对 Notion 的测量。

### 6. 和 RetainNote 有关的

- 存成 `---`，和 Notion 的 Markdown 接口一致。【官方】[MW]
- 紧跟在一行字下面的 `---` 在 Markdown 里是二级标题，写回时前面要空一行。
- 我们是「单独一行 `---`」，可以对照 Notion「打完第三个就变」。

### 7. 没查到的

- 在有字的行首打 `---` 会怎样（文字是否移到下面）。
- 刚变完按 ⌫ 或 ⌘Z，是否还原成 `---`。
- Notion 里线的实际颜色、上下留白、能点的高度。

## 要在真的 Notion 里试的

按对编辑体验的影响排：

1. 引用里按 ↩：换行、另起引用，还是出来；连按两次呢。
2. 提示块第一行末尾按 ↩：在里面还是外面；里面的空行再按 ↩ 呢。
3. 标题、引用、提示块开头按 ⌫：先变正文，还是直接并进上一块。
4. 标题中间按 ↩：后一半是标题还是正文。
5. 折叠标题展开、收着时在末尾按 ↩。
6. 有下级块的折叠标题、引用、提示块转成普通标题和正文：下级块去哪。
7. 分割线下面一块开头按 ⌫。
8. `####` 加空格、`/h4`、折叠标题 4。
9. 新建提示块的默认图标和颜色；是否记住上一次的。
10. 标题 4、大号引用、提示块的真实字号和间距。

## 来源

2026-12-27 都打开读过。GitHub 上的源码读的是 raw 文件。

| 编号 | 页面 | 性质 |
|---|---|---|
| K | [快捷键](https://www.notion.com/help/keyboard-shortcuts) | 官方 |
| B | [写作和编辑入门](https://www.notion.com/help/writing-and-editing-basics) | 官方 |
| H | [分栏、标题和分割线](https://www.notion.com/help/columns-headings-and-dividers) | 官方 |
| S | [页面样式和提示块](https://www.notion.com/help/customize-and-style-your-content) | 官方 |
| ZH | [同一页的中文版](https://www.notion.com/zh-cn/help/customize-and-style-your-content) | 官方 |
| G | [转换内容块](https://www.notion.com/help/guides/transforming-content-blocks-in-notion) | 官方 |
| EX | [导出](https://www.notion.com/help/export-your-content) | 官方 |
| R1 | [更新日志 2021-07-14](https://www.notion.com/releases/2021-07-14)：引用大小 | 官方 |
| R2 | [更新日志 2021-12-23](https://www.notion.com/releases/2021-12-23)：折叠标题 | 官方 |
| R3 | [更新日志 2026-03-26](https://www.notion.com/releases/2026-03-26)：标题 4 | 官方 |
| DM | [Notion 的数据模型](https://www.notion.com/blog/data-model-behind-notion) | 官方 |
| A | [API：块](https://developers.notion.com/reference/block) | 官方 |
| CL | [API：块的颜色](https://developers.notion.com/changelog/block-colors-are-now-supported-in-the-api) | 官方 |
| M | [Notion 的 Markdown（v2）](https://developers.notion.com/guides/data-apis/notion-flavored-markdown) | 官方 |
| MI | [从 v1 迁到 v2](https://developers.notion.com/guides/data-apis/migrate-to-notion-flavored-markdown) | 官方 |
| MW | [用 Markdown 读写页面](https://developers.notion.com/guides/data-apis/working-with-markdown-content) | 官方 |
| E | [旧的 v1 写法](https://developers.notion.com/guides/data-apis/enhanced-markdown)（已弃用） | 官方 |
| F1 | [Thomas Frank：基本文字块](https://thomasjfrank.com/learn-notion/basic-writing-blocks-text-headings-quotes-lists/) | 教程 |
| F2 | [Thomas Frank：转换块](https://thomasjfrank.com/learn-notion/turning-blocks-into-other-blocks/) | 教程 |
| F3 | [Thomas Frank：父块和下级块](https://thomasjfrank.com/learn-notion/parent-and-child-blocks/) | 教程 |
| F4 | [Thomas Frank：折叠](https://thomasjfrank.com/learn-notion/toggles/) | 教程 |
| F5 | [Thomas Frank：提示块](https://thomasjfrank.com/learn-notion/callouts-my-favorite-block/) | 教程 |
| F6 | [Thomas Frank：17 条美化技巧](https://thomasjfrank.com/17-tips-for-building-your-perfect-notion-aesthetic/) | 教程 |
| FW | [Thomas Frank：写作和编辑](https://thomasjfrank.com/learn-notion/writing-and-editing-basics/) | 教程 |
| CD | [Notion Market Hub：快捷键](https://notionmarkethub.com/notion-keyboard-shortcuts-hidden-features/) | 教程 |
| U | [Notion VIP：折叠标题](https://uno.notion.vip/unwrapping-notions-newest-features) | 教程 |
| MG | [McGill 大学：折叠](https://classroom-physicists.physics.mcgill.ca/documentation/notes/quick-guide-to-using-notion/toggles) | 教程 |
| Q | [NoteForms：引用](https://noteforms.com/notion-glossary/quote-block) | 教程 |
| QB | [Templates for Notion：放大引用](https://templatesfornotion.com/newsletters/how-to-make-notion-quotes-bigger) | 教程 |
| D | [Gridfiti：分割线](https://gridfiti.com/notion-dividers/) | 教程 |
| NS | [Notion Solutions：背景色](https://notionsolutions.net/notion-background-color/) | 教程 |
| SF | [SaaSFrame：斜杠菜单](https://www.saasframe.io/examples/notion-slash-command-menu) | 界面说明 |
| SU | [Super：背景色](https://super.so/blog/how-to-change-the-background-color-in-notion-2023) | 教程 |
| C | [Matthias Frank：颜色值](https://matthiasfrank.de/en/notion-colors) | 测量 |
| Z | [Zenn：Notion 的排版](https://zenn.dev/ikenohi/scraps/f0d8482d1362d5) | 测量，2023-05 |
| X | [react-notion-x 样式表](https://raw.githubusercontent.com/NotionX/react-notion-x/master/packages/react-notion-x/src/styles.css) | 仿制品 |
| SV | [Svelte Notion Blocks：引用](https://svelte-notion-blocks.opensource.beat.no/blocks/quote) | 仿制品 |
| N1 | [BlockNote：标题的源码](https://raw.githubusercontent.com/TypeCellOS/BlockNote/main/packages/core/src/blocks/Heading/block.ts) | 别的编辑器 |
| N2 | [BlockNote：引用的源码](https://raw.githubusercontent.com/TypeCellOS/BlockNote/main/packages/core/src/blocks/Quote/block.ts) | 别的编辑器 |

[K]: https://www.notion.com/help/keyboard-shortcuts
[B]: https://www.notion.com/help/writing-and-editing-basics
[H]: https://www.notion.com/help/columns-headings-and-dividers
[S]: https://www.notion.com/help/customize-and-style-your-content
[ZH]: https://www.notion.com/zh-cn/help/customize-and-style-your-content
[G]: https://www.notion.com/help/guides/transforming-content-blocks-in-notion
[EX]: https://www.notion.com/help/export-your-content
[R1]: https://www.notion.com/releases/2021-07-14
[R2]: https://www.notion.com/releases/2021-12-23
[R3]: https://www.notion.com/releases/2026-03-26
[DM]: https://www.notion.com/blog/data-model-behind-notion
[A]: https://developers.notion.com/reference/block
[CL]: https://developers.notion.com/changelog/block-colors-are-now-supported-in-the-api
[M]: https://developers.notion.com/guides/data-apis/notion-flavored-markdown
[MI]: https://developers.notion.com/guides/data-apis/migrate-to-notion-flavored-markdown
[MW]: https://developers.notion.com/guides/data-apis/working-with-markdown-content
[E]: https://developers.notion.com/guides/data-apis/enhanced-markdown
[F1]: https://thomasjfrank.com/learn-notion/basic-writing-blocks-text-headings-quotes-lists/
[F2]: https://thomasjfrank.com/learn-notion/turning-blocks-into-other-blocks/
[F3]: https://thomasjfrank.com/learn-notion/parent-and-child-blocks/
[F4]: https://thomasjfrank.com/learn-notion/toggles/
[F5]: https://thomasjfrank.com/learn-notion/callouts-my-favorite-block/
[F6]: https://thomasjfrank.com/17-tips-for-building-your-perfect-notion-aesthetic/
[FW]: https://thomasjfrank.com/learn-notion/writing-and-editing-basics/
[CD]: https://notionmarkethub.com/notion-keyboard-shortcuts-hidden-features/
[U]: https://uno.notion.vip/unwrapping-notions-newest-features
[MG]: https://classroom-physicists.physics.mcgill.ca/documentation/notes/quick-guide-to-using-notion/toggles
[Q]: https://noteforms.com/notion-glossary/quote-block
[QB]: https://templatesfornotion.com/newsletters/how-to-make-notion-quotes-bigger
[D]: https://gridfiti.com/notion-dividers/
[NS]: https://notionsolutions.net/notion-background-color/
[SF]: https://www.saasframe.io/examples/notion-slash-command-menu
[SU]: https://super.so/blog/how-to-change-the-background-color-in-notion-2023
[C]: https://matthiasfrank.de/en/notion-colors
[Z]: https://zenn.dev/ikenohi/scraps/f0d8482d1362d5
[X]: https://raw.githubusercontent.com/NotionX/react-notion-x/master/packages/react-notion-x/src/styles.css
[SV]: https://svelte-notion-blocks.opensource.beat.no/blocks/quote
[N1]: https://raw.githubusercontent.com/TypeCellOS/BlockNote/main/packages/core/src/blocks/Heading/block.ts
[N2]: https://raw.githubusercontent.com/TypeCellOS/BlockNote/main/packages/core/src/blocks/Quote/block.ts
