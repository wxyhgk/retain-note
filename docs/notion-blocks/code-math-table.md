# 代码块、公式、简单表格

核对日期：2026-12-27

写法和可信度标记见 [README](README.md)。没有在真的 Notion 里试过，全部来自公开资料。【未证实】的按键，实现前先去 Notion 里按一遍。

常引的几页：[代码块帮助][h-code]、[公式帮助][h-math]、[简单表格帮助][h-table]（在「Format your page」里）、[简单表格指南][g-table]、[快捷键][h-keys]、[API 的块][api-block]。

目录：[代码块](#代码块) · [公式块](#公式块) · [行内公式](#行内公式) · [简单表格](#简单表格) · [最该先试的](#最该先去真的-notion-里试的)

## 代码块

### 1. 是什么、能放什么

- 单独一块，按语言上色。【官方】[代码块帮助][h-code]
- 没有下级块：API 列出的「能有下级块」的类型里没有它。【官方】[API][api-block]
- 图注是另一份富文本，不混在代码里。【官方】[API][api-block]
- 语言选 Mermaid 时可以画成图。【官方】[2021-12-23 更新][r-211223]

### 2. 怎么插入

| 方式 | 做法 | 来源 |
|---|---|---|
| 斜杠菜单 | `/code` 再 ↩ | 【官方】[代码块帮助][h-code] |
| ＋ 菜单 | 悬停空行，点 ＋，选 Code | 【官方】[代码块帮助][h-code] |
| 快捷键 | Mac ⌘⌥8；Windows / Linux Ctrl+Shift+8 | 【官方】[快捷键][h-keys] |
| 直接建 Mermaid | `/mermaid`，语言已经选好 | 【官方】[2022-08-11 更新][r-220811] |
| 打三个反引号 | 官方快捷键页没有写；第三方速查表写有 | 【第三方】[linuru][t-linuru] |
| 三个反引号＋语言名＋↩ | 只有一篇教程这样写，另一篇教程专门提醒官方没列 | 【第三方】[ONES][t-ones]、[Notion Solutions][t-code] |
| 粘贴带围栏的 Markdown | 会变成代码块 | 【第三方】[docs-md][t-docsmd] |

### 3. 按键

| 键 | 行为 | 来源 |
|---|---|---|
| ↩ | 换行，新行保持上一行的缩进 | 【官方】[2024-04-30 更新][r-240430] |
| ↩ 连按两次 | 有一篇教程说会离开代码块；没有别的来源支持，和「↩ 就是换行」也不好并存，别照着做 | 【第三方】[ONES][t-ones] |
| ⇧↩ | 官方只写了一般文字块里是块内换行，没说代码块 | 代码块里【未证实】 |
| Tab / ⇧Tab | 官方只写了一般的块是缩进 / 取消缩进，没说代码块 | 代码块里【未证实】 |
| ⌘A | 一般规则：按一次选中光标所在的块；没说在代码块里是先选全部代码还是选整块 | 一般规则【官方】[快捷键][h-keys]；代码块里【未证实】 |
| Esc | 一般规则：选中当前块；再按方向键选别的块，↩ 回到块里编辑 | 【官方】[快捷键][h-keys]（没有单说代码块） |
| ⌘/ | 打开块菜单，里面有 Set language，不用鼠标就能换语言 | 【官方】[2021-05-13 更新][r-210513] |
| ⌫（开头、空的时候） | 没查到 | 【未证实】 |
| ↑↓ 走出代码块、⌘↩ | 没查到 | 【未证实】 |

用键盘离开：有官方依据的只有「Esc 选中块，再用方向键」这一条通用路线。最后一行按 ↓ 会不会出去、后面没有块时会不会新建一段，都是【未证实】。

别的编辑器怎么做（**不等于 Notion**）：Tiptap 把「连按三次 ↩ 离开」「末尾按 ↓ 离开」「Tab 缩进」都做成开关。【第三方】[Tiptap 文档][t-tiptap] BlockNote 默认让 Tab 缩进代码。【第三方】[BlockNote 文档][t-blocknote]

### 4. 菜单和选项

**语言**

- 名字在左上角；点开能打字搜，↩ 选中。【官方】[代码块帮助][h-code]
- 也能从 ••• 或 ⋮⋮ 菜单里换。【第三方】[Simple.ink][t-simpleink]
- 新建时默认是 JavaScript。【第三方】[Super][t-super-code]、[Notion Tour][t-tour]
- 是否记住上次用的语言。【未证实】
- 自动识别：帮助页只写手动选，没提识别。【官方】[代码块帮助][h-code] Obsidian 论坛有人说 Notion「全自动」，但那是他的推测，不能当依据。【第三方】[论坛帖][t-obsidian]
- 能不能改默认语言。【未证实】

**悬停时右上角的按钮**

- Copy、Wrap code、Caption、•••。【官方】[代码块帮助][h-code]
- 只读的人看不到其中的按钮；帮助页的注写的是「This button」，紧跟在 ••• 后面，应指 •••。【官方】[代码块帮助][h-code]
- 公开页面上也有 Copy，复制整块。【官方】[2022-04-14 更新][r-220414]
- 按下 Copy 后的提示长什么样。【未证实】

**换行**

- Wrap code 点一下折行，再点关掉；••• 菜单、⋮⋮ 菜单、右键菜单里也有。【官方】[代码块帮助][h-code]
- 默认开还是关：帮助页说它用来「免去左右滚动」，像是默认关。默认值本身【未证实】。

**图注、整理格式**

- 图注从 Caption 按钮加。【官方】[代码块帮助][h-code] 2020-11 加的。【官方】[2020-11-19 更新][r-201119]
- ••• 菜单里有 Format code。【官方】[2023-09-22 更新][r-230922] 支持哪些语言没写。
- 没有写到行号设置；有的话是浏览器扩展加的。【第三方】[Notion Solutions][t-code]

**Mermaid 预览**

- 选了 Mermaid，左上角多出第二个下拉：Preview 只看图，Split 代码和图一起看。【官方】[2021-12-23 更新][r-211223]
- 代码是空的时候不报错。【官方】[2022-04-14 更新][r-220414]
- 边改边重画。【第三方】[dev.to][t-mermaid]
- 主题改不了：`%%{init}%%` 不起作用，暗色下图的配色也不变。【第三方】[dev.to][t-mermaid]
- 导出 PDF 时图变成位图，可能不够清楚。【第三方】[dev.to][t-mermaid]
- 语法写错时显示什么、只看代码那一项叫什么。【未证实】

### 5. 样子

- 浅灰底，自成一块。【第三方】[Saltfish][t-saltfish]（它把语言写在右上角，和官方的左上角不符，以官方为准）
- 仿制的渲染器 react-notion-x：等宽字体、字号 85%、内边距 1em、上下外边距 4px、制表宽 2，复制按钮悬停才出现。**这是它的取值，不是 Notion 的测量。**【第三方】[styles.css][t-rnx]
- Notion 真实的字号、行高、圆角、配色，空的时候写什么。【未证实】

### 6. 和 RetainNote 有关的

- Notion 导出 Markdown 用围栏代码块。【官方】[2020-05-13 更新][r-200513] 带语言名。【第三方】[docs-md][t-docsmd]
- API 字段：`code.rich_text`、`code.caption`、`code.language`。语言是固定的一组，含 `plain text`、`mermaid`、`latex`、`markdown`。【官方】[API][api-block]
- API 没列出「换行」「Mermaid 看图还是看代码」的字段。【官方】[API][api-block]
- API 单段文字上限 2000 字符，长代码要拆成几段富文本。【官方】[请求限制][api-limits]
- 给 AI 用的 Notion Markdown（v2）：语言写短名（`py`、`ts`、`txt`），`mermaid` 不变；也收全名。【官方】[v2 迁移][api-v2mig]
- RetainNote 现在：换行记在围栏的 `wrap`，Tab 跟着代码已有的缩进走，见 [editor.md](../features/editor.md)。Notion 的图注在标准 Markdown 里没有对应写法，导入时要另定。

### 7. 没查到的

- 代码块里的 ⇧↩、Tab / ⇧Tab、⌘A、⌫、⌦、⌘↩，以及用键盘走出去。
- 默认语言会不会跟着上次走，粘贴时认不认语言。
- 图注里按 ↩ 去哪；代码里能不能加粗、加评论。

---

## 公式块

### 1. 是什么、能放什么

- 菜单里叫 Block equation，用 KaTeX 画。【官方】[公式帮助][h-math]
- 没有下级块。【官方】[API][api-block]
- 没有自动编号。【第三方】[Super][t-super-math]
- `align` 不能用，换成 `aligned`。【官方】[公式帮助][h-math]
- 化学式 `\ce`、`\pu` 能用。【官方】[公式帮助][h-math]

### 2. 怎么插入

| 方式 | 做法 | 来源 |
|---|---|---|
| 斜杠菜单 | `/math` 再 ↩ | 【官方】[公式帮助][h-math] |
| 斜杠菜单 | `/latex` 也行 | 【官方】[快捷键][h-keys] |
| ＋ 菜单 | 往下翻，选 Block equation | 【官方】[公式帮助][h-math] |
| 转换成 | 含行内公式的块，用 Turn into 变成公式块 | 【官方】[公式帮助][h-math] |

- `$$` 出的是**行内**公式，不是公式块。【官方】[公式帮助][h-math] 有教程说 `$$` 是块、`$` 是行内，和官方不符。【第三方】[Spell][t-spell]
- `/equation` 出的也是行内公式。【官方】[快捷键][h-keys] 菜单会同时列出两种。【第三方】[Arclet][t-arclet]

### 3. 按键

| 键 | 行为 | 来源 |
|---|---|---|
| 点一下 | 打开输入，能打字或粘贴 | 【官方】[公式帮助][h-math] |
| ⌘↩（停在块上） | 也能打开输入 | 【官方】[公式帮助][h-math]（英文版含糊，[日文版][h-math-ja]写明是「编辑」） |
| ⌘↩（正在写） | 写完确认 | 【第三方】[ImageToLaTeX][t-i2l] |
| ⇧↩ | 在公式输入框里换行（桌面版、主要浏览器、接了键盘的 iPad） | 【官方】[2021-05-13 更新][r-210513] |
| ↩ | 公式块里是确认还是换行，官方没写；有专门的 ⇧↩ 换行，推测是确认 | 【未证实】 |
| Esc | 关掉时是保留还是丢弃 | 【未证实】 |
| ⌫、⌦、Tab、↑↓、⌘A | 没查到 | 【未证实】 |

### 4. 菜单和选项

- 弹出的输入框带 Done 按钮，点它关掉并画出公式。【第三方】[Arclet][t-arclet]、[Mathpix][t-mathpix]
- 输入框里只写公式本身，不带 `$$`。【第三方】[ImageToLaTeX][t-i2l]
- 没查到自己的专门设置（对齐、字号）。【未证实】

### 5. 样子

- 居中。【第三方】[Super][t-super-math]
- Done 是蓝色按钮。【第三方】[Super][t-super-math]
- 报错：Notion 用过「Invalid equation」这句话，出处是一条行内公式导出 PDF 的修复。【官方】[2020-09-29 更新][r-200929] 编辑时的颜色、位置、会不会说错在哪。【未证实】
- 空的公式块写什么字、太长时滚动还是缩小。【未证实】

### 6. 和 RetainNote 有关的

- API 字段只有 `equation.expression`，一个 KaTeX 能认的字符串。【官方】[API][api-block]
- API 上限 1000 字符。【官方】[请求限制][api-limits]
- Notion Markdown（v2）：`$$` 单独成行，公式夹在中间；不认同一行的 `$$…$$` 和 `\[…\]`。【官方】[格式说明][api-v2]
- 所以交换时统一写成三行的 `$$` 最稳。
- 普通的「导出 Markdown」把公式块写成什么样。【未证实】
- RetainNote 现在：空行打 `$$` ↩ 直接得到公式块。这是和 Notion 不同的地方，更贴近 Markdown 的习惯；要不要改由作者定。

### 7. 没查到的

- 公式块里 ↩、Esc、点外面，各自保留还是丢弃。
- 报错的完整样子；写的时候公式是不是一边写一边画（官方只说了行内的会）。
- 方向键经过公式块时，是选中还是打开。

---

## 行内公式

### 1. 是什么、能放什么

- 夹在文字里的一小段公式，不是块。API 里是富文本的一种，和文字、提及并列。【官方】[富文本][api-rt]
- 能带文字颜色这类样式字段。【官方】[富文本][api-rt]
- 表格的格子是富文本，所以按 API 能放行内公式。【官方】[API][api-block]、[富文本][api-rt]

### 2. 怎么插入

| 方式 | 做法 | 来源 |
|---|---|---|
| 打字 | `$$公式$$`，打完后面两个 `$` 就变 | 【官方】[公式帮助][h-math] |
| 快捷键 | ⌘⇧E（Ctrl+Shift+E）打开输入框 | 【官方】[公式帮助][h-math] |
| 选中文字 | 工具条上的 √x，或 ⌘⇧E，把选中的字变成公式 | 【官方】[公式帮助][h-math] |
| 斜杠菜单 | `/equation` | 【官方】[快捷键][h-keys] |

单个 `$…$` 边打边变：帮助页没有列。【未证实】

### 3. 按键

| 键 | 行为 | 来源 |
|---|---|---|
| 点公式 | 打开输入框，改动马上画在页面上 | 【官方】[公式帮助][h-math] |
| ← → | 光标走到公式就打开输入框；朝同一方向继续按，走出去就关上 | 【官方】[公式帮助][h-math] |
| → 走出去 | 改的内容保留（丢掉改动是个已修的问题） | 【官方】[2020-06-23 更新][r-200623] |
| ↩ | 完成 | 【官方】[公式帮助][h-math] |
| ⇧↩ | 公式输入框里换行；更新说明没分块和行内 | 【官方】[2021-05-13 更新][r-210513] |
| Esc、Tab | 没查到 | 【未证实】 |
| 紧跟公式后按 ⌫ | 删掉整个还是打开源码，没查到 | 【未证实】 |

### 4. 菜单和选项

- 复制行内公式，粘出来是 LaTeX 源码。【官方】[公式帮助][h-math]
- 锁定的页面上不能改。【官方】[2020-07-02 更新][r-200702]
- 输入框里也有 Done。【第三方】[Mathpix][t-mathpix]

### 5. 样子

- 用公式字体，和周围的字不同；官方提醒拿它当上下标时会看出来。【官方】[公式帮助][h-math]
- 写错时显示「Invalid equation」这类字，依据同公式块。编辑时的样子。【未证实】
- react-notion-x 里：圆角 3px，悬停有底色，点一下整个选中。**仿制的取值。**【第三方】[styles.css][t-rnx]

### 6. 和 RetainNote 有关的

- API：`{"type": "equation", "equation": {"expression": "…"}}`。【官方】[富文本][api-rt]
- Notion Markdown v2 写 `$…$`；旧的 v1 写成 `` $`…`$ ``。【官方】[v2 迁移][api-v2mig]
- 注意：**在编辑器里打的是两个 `$`，存成 Markdown 是一个 `$`**，不要混。
- RetainNote 现在：打 `$` 自带收尾，⌘⇧E 和 Notion 一样。可以照着核对的是「方向键走进打开、同方向走出关上、改动不丢」。

### 7. 没查到的

- Esc 丢不丢改动；公式后面按 ⌫。
- 选区跨过公式时怎么选；输入框的位置和大小。

---

## 简单表格

### 1. 是什么、能放什么

- 只有行和列，不是数据库：没有筛选、排序、字段类型，一行也不是一页。【官方】[简单表格指南][g-table]
- 表格是父块，下级只有行；格子是富文本。【官方】[API][api-block]
- 格子里能放：带格式的字、链接。【第三方】[Thomas Frank][t-tf] 行内评论、提到人。【官方】[简单表格指南][g-table]
- **无序列表**：2026-02 起，格子里打 `-` 或 `*` 加空格就行。【第三方】[Matthias Frank][t-mf-bullets] 官方更新日志里没找到这条；官方的格式说明仍写格子只能放行内内容。【官方】[格式说明][api-v2]
- 有序列表、待办、列表再缩进：第三方说更新里没提。【第三方】[Notion Solutions][t-bullets]
- 图片、文件不能放：官方在讲 PDF 导入时写到，简单表格不支持图片、附件和列表（列表这一点可能已经过时）。【官方】[导入帮助][h-import]
- 能和别的块并排。【官方】[简单表格指南][g-table]
- **合并单元格有了**：2026-05 加的。【官方】[2026-05-26 更新][r-260526] 以前的教程说没有，已过时。

### 2. 怎么插入

- `/table`，选第一项；或 ＋ 菜单里的 Table。【官方】[简单表格指南][g-table]、[简单表格帮助][h-table]
- 「Table view」是数据库，别选错。【官方】[写作基础][h-write]
- 新表格是 2×3，没有格式。【第三方】[Notion VIP][t-vip]（没说清哪个是行、哪个是列）
- 从数据库转：⋮⋮ → Turn into simple table，只能有一个视图；转完自动开标题行。【第三方】[Notion VIP][t-vip]
- 含某些字段、页面里有内容、几百行的数据库转不了。【第三方】[Thomas Frank][t-tf]
- 编辑器里打 `| a | b |` 不会变表格；粘贴整张 Markdown 表格可以。【第三方】[Markdown Guide][t-mdguide]

### 3. 按键

| 键 | 行为 | 来源 |
|---|---|---|
| Tab | 横着走到下一格 | 【官方】[简单表格指南][g-table] |
| 最后一格按 Tab | 会不会加一行 | 【未证实】 |
| ⇧Tab | 回到上一格 | 【未证实】 |
| ⇧↩ | 格子里换行 | 【第三方】[Notion VIP][t-vip]、[Notion Solutions][t-table] |
| ↩ | 去下一行，还是在格子里换行 | 【未证实】 |
| ↩（格子里的列表） | 教程让读者自己确认会不会接着出圆点 | 【未证实】 |
| 方向键 | 走到边上会不会跳格 | 【未证实】 |
| ⌘↩ | 一张速查表说「表格加一行」，没说是哪种表格 | 【第三方】[linuru][t-linuru]；简单表格里【未证实】 |
| ⌘R / ⌘D | 选中多格时，向右 / 向下填充；官方只写「在表格里」，没说是不是也管简单表格 | 【官方】[快捷键][h-keys] |
| ⌘B 等 | 选中整行或整列后，对每一格都生效 | 【第三方】[Notion VIP][t-vip] |
| ⌫、⌦（选中多格）、⌘A、Esc | 没查到 | 【未证实】 |

选中多格：能选一片矩形的格子，合并时就要这样选。【官方】[简单表格帮助][h-table] 是拖动选还是 ⇧ 点选，帮助页没写。【未证实】

### 4. 菜单和选项

**加行、加列**

- 悬停在表格底边点 ＋ 加行，右边点 ＋ 加列。【官方】[简单表格帮助][h-table]
- ＋ 条也能拖。【第三方】[Notion VIP][t-vip]
- 拖右下角：行和列一起加；往回拖是删。【官方】[简单表格帮助][h-table]
- 往回拖会不会删掉有字的行。【未证实】

**行、列的把手**

- 悬停在行或列上出现六个点的把手；拖它换位置。【第三方】[Notion VIP][t-vip] 能拖着换位置这一点【官方】[简单表格指南][g-table]
- 菜单里有：在上 / 下 / 左 / 右插入。【官方】[简单表格指南][g-table]
- 还有：复制一份、删除、清空。【第三方】[Notion VIP][t-vip]
- 颜色：把手菜单里的 Color，整行或整列上底色。【官方】[2021-12-23 更新][r-211223]
- 手机上也能拖着换行列。【官方】[2021-12-23 更新][r-211223]

**格子的菜单**

- 点进格子，右侧出现三个点：文字颜色、底色、清空内容。【官方】[简单表格帮助][h-table]
- 选中多格时有 Merge cells；选中合并过的格子时有 Unmerge cells。【官方】[简单表格帮助][h-table]
- 合并：只留左上角那格的内容，**其余的清掉**，不是拼在一起。【官方】[简单表格帮助][h-table]
- 拆开：字留在左上角，其余是空格子，清掉的回不来。【官方】[简单表格帮助][h-table]

**整张表**

- 标题行、标题列：表格的 Options 菜单里各有一个开关；行、列的把手菜单里也有。【官方】[2021-11-16 更新][r-211116]、[简单表格帮助][h-table]
- Options 在表格右上角。【第三方】[Notion VIP][t-vip]
- 适应页宽：⋮⋮ → Fit to page width；在分栏里就是适应那一栏。【官方】[简单表格帮助][h-table] 指南里写的是 ←→ 按钮。【官方】[简单表格指南][g-table]
- 适应页宽后各列等宽。【第三方】[Notion VIP][t-vip]
- 列宽：拖列边。【官方】[简单表格帮助][h-table] 双击列边，按最长的格子自动定宽。【官方】[2021-12-23 更新][r-211223]
- 行高跟着内容走，不能手动拉。【第三方】[Notion VIP][t-vip]
- 转成数据库：表格上方 ••• → Turn into database。【官方】[简单表格帮助][h-table]
- 标题行会变成字段名。【第三方】[ExcelToMarkdown][t-excel] 合并过的格子转过去怎样。【未证实】
- 没有写到文字对齐的设置。【第三方】[Notion Solutions][t-table]

**粘贴**

- 不能一次粘进好几个格子。【官方】[简单表格帮助][h-table]
- 整张 Markdown 表格粘到空块里，变成简单表格；要有分隔行，对齐标记不起作用。【第三方】[MarkdownMe][t-mdme]
- 从 Excel 直接粘：有时是简单表格，有时散成文字。【第三方】[ExcelToMarkdown][t-excel]
- 从 Google 表格粘：两篇教程说得到的是数据库。【第三方】[Notion VIP][t-vip]、[Notion Solutions][t-table]
- **导入** CSV 文件（`/csv`）得到的一定是数据库。【官方】[导入帮助][h-import] 粘贴一段 CSV 文字会怎样。【未证实】

### 5. 样子

- 标题行、标题列：底色更深，字加粗。【官方】[简单表格指南][g-table]
- 标题行也能再上颜色。【官方】[2022-04-14 更新][r-220414]
- 颜色叠在一起时：格子 > 行 > 列。【官方】[Markdown 格式 v1][api-v1]（v1 已弃用；这条规则只在这里写了）
- react-notion-x 里：14px 字、1px 边线、格子内边距 8px。**仿制的取值。**【第三方】[styles.css][t-rnx]
- Notion 真实的边线颜色、最小列宽、默认列宽、把手大小。【未证实】

### 6. 和 RetainNote 有关的

API 字段【官方】[API][api-block]：

| 字段 | 意思 |
|---|---|
| `table.table_width` | 列数；建好后 API 改不了 |
| `table.has_column_header` | 第一**行**是标题（名字容易看反） |
| `table.has_row_header` | 第一**列**是标题 |
| `table.merged_cells` | 合并的区域：`row_index`、`column_index`、`row_span`、`column_span`，从 0 数；只读 |
| `table_row.cells` | 一行的格子，每格是一组富文本；被合并盖住的格子是空的 |

- API 的表格对象没列出颜色、列宽、适应页宽。【官方】[API][api-block]
- 这些在 Notion Markdown 的 `<table>` 里有：`fit-page-width`、`header-row`、`header-column`、`<col width color>`，行和格子各有 `color`。【官方】[格式说明][api-v2]
- Notion 自己的分法值得参考：**普通表格用竖线写法；带标题列、颜色、列宽的才用 `<table>`**，两种不混。【官方】[v2 迁移][api-v2mig]、[格式说明][api-v2]
- 竖线写法里，格子内的 `|` 写成 `\|`；格子换行用 `<br />`。【官方】[格式说明][api-v2]
- 普通的导出 Markdown 是竖线表格。【第三方】[docs-md][t-docsmd] 行高、列宽、底色会带进导出，官方没说是哪种格式。【官方】[2022-04-14 更新][r-220414]
- 合并单元格在竖线表格里没有写法；RetainNote 真要做，得先定怎么存。
- RetainNote 现在：↩ 和 ⇧↩ 都是格子里换行，最后一格按 Tab 加一行，能一格格地粘贴。粘贴这一点已经比 Notion 强，不用往回改。

### 7. 没查到的

- 格子里的 ↩、⇧Tab、方向键，最后一格按 Tab。
- 怎么拖着选多格，选中后 ⌫ 是清空还是删行。
- 怎么用键盘离开表格；光标在表格下面一段开头按 ⌫ 会怎样。
- 合并过的格子遇到拖行列、加行列时怎样。

---

## 最该先去真的 Notion 里试的

资料里没有、又直接决定手感的：

1. 代码块：最后一行按 ↓、⇧↩、⌘↩，哪个能出去，后面没有块时会不会新建一段。
2. 代码块：Tab / ⇧Tab，单行和选中多行各一次。
3. 代码块：⌘A 按一次、两次、三次各选中什么。
4. 代码块：空的时候按 ⌫，是变回正文还是删掉。
5. 代码块：换成 Python 后再建一个，语言是什么；从 VS Code 粘贴一段，语言变不变。
6. 公式块：输入框里按 ↩、Esc、点外面，内容留不留。
7. 公式块：写错一半时，编辑中和关上后各显示什么。
8. 行内公式：紧跟其后按 ⌫。
9. 表格：↩、⇧Tab、↑↓←→、最后一格按 Tab。
10. 表格：选中一片格子后按 ⌫、⌘C，再粘到别处。

[h-code]: https://www.notion.com/help/code-blocks
[h-math]: https://www.notion.com/help/math-equations
[h-math-ja]: https://www.notion.com/ja/help/math-equations
[h-table]: https://www.notion.com/help/columns-headings-and-dividers
[h-keys]: https://www.notion.com/help/keyboard-shortcuts
[h-write]: https://www.notion.com/help/writing-and-editing-basics
[h-import]: https://www.notion.com/help/import-data-into-notion
[g-table]: https://www.notion.com/help/guides/simple-tables-vs-databases
[r-200513]: https://www.notion.com/releases/2020-05-13
[r-200623]: https://www.notion.com/releases/2020-06-23
[r-200702]: https://www.notion.com/releases/2020-07-02
[r-200929]: https://www.notion.com/releases/2020-09-29
[r-201119]: https://www.notion.com/releases/2020-11-19
[r-210513]: https://www.notion.com/releases/2021-05-13
[r-211116]: https://www.notion.com/releases/2021-11-16
[r-211223]: https://www.notion.com/releases/2021-12-23
[r-220414]: https://www.notion.com/releases/2022-04-14
[r-220811]: https://www.notion.com/releases/2022-08-11
[r-230922]: https://www.notion.com/releases/2023-09-22
[r-240430]: https://www.notion.com/releases/2024-04-30
[r-260526]: https://www.notion.com/releases/2026-05-26
[api-block]: https://developers.notion.com/reference/block
[api-rt]: https://developers.notion.com/reference/rich-text
[api-limits]: https://developers.notion.com/reference/request-limits
[api-v1]: https://developers.notion.com/guides/data-apis/enhanced-markdown
[api-v2]: https://developers.notion.com/guides/data-apis/notion-flavored-markdown
[api-v2mig]: https://developers.notion.com/guides/data-apis/migrate-to-notion-flavored-markdown
[t-arclet]: https://arclet.io/guides/notion/add-an-equation
[t-blocknote]: https://www.blocknotejs.org/docs/features/blocks/code-blocks
[t-bullets]: https://notionsolutions.net/notion-bullet-points-in-table/
[t-code]: https://notionsolutions.net/notion-code-block/
[t-docsmd]: https://docs-md.com/notion-markdown
[t-excel]: https://exceltomarkdown.com/guides/excel-to-notion-table/
[t-i2l]: https://imagetolatex.com/docs/latex-in-notion
[t-linuru]: https://linuru.com/pdfs/notion.pdf
[t-mathpix]: https://mathpix.com/docs/snip/snip-with-notion
[t-mdguide]: https://www.markdownguide.org/tools/notion/
[t-mdme]: https://markdownme.com/tools/markdown-to-notion/markdown-table-to-notion
[t-mermaid]: https://dev.to/levi_liu/embed-mermaid-in-notion-the-4-working-approaches-in-2026-257f
[t-mf-bullets]: https://matthiasfrank.de/en/notion-updates/bullets-in-simple-tables/
[t-obsidian]: https://forum.obsidian.md/t/syntax-highlighting-for-code-blocks-without-specifying-the-language/81143
[t-ones]: https://ones.com/blog/master-notions-code-block-shortcut-boost-productivity/
[t-rnx]: https://github.com/NotionX/react-notion-x/blob/master/packages/react-notion-x/src/styles.css
[t-saltfish]: https://saltfish.ai/tutorials/notion/how-to-add-code-block-in-notion
[t-simpleink]: https://www.simple.ink/guides/how-to-add-code-blocks-in-notion
[t-spell]: https://spellapp.com/resources/how-to-write-math-equations-in-notion
[t-super-code]: https://super.so/blog/notion-code-block-how-to-write-code-in-notion-in-4-simple-steps
[t-super-math]: https://super.so/blog/notion-math-equations-and-symbols-cheat-sheet-2024
[t-table]: https://notionsolutions.net/notion-table/
[t-tf]: https://thomasjfrank.com/notion-simple-tables/
[t-tiptap]: https://tiptap.dev/docs/editor/extensions/nodes/code-block
[t-tour]: https://notiontour.com/blog/write-code-in-notion-code-block
[t-vip]: https://www.notion.vip/insights/the-finer-points-of-simple-tables
