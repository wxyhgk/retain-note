# 结构块：页面、页面链接、目录、面包屑、分栏、同步块、标签页、按钮、数据库、AI、会议记录

核对日期：2026-12-27

标记的意思见 [README](README.md)。来源链接是打开读过的页面；没有在真的 Notion 里动手试过。第三方教程多半没写日期，旧文章和 Notion 现在的样子可能不同，有出入的地方集中在[来源之间对不上的](#来源之间对不上的)。

目录：[这些块共有的](#这些块共有的) · [页面](#页面) · [页面链接](#页面链接) · [目录块](#目录块) · [面包屑](#面包屑) · [分栏](#分栏) · [同步块](#同步块) · [标签页](#标签页) · [按钮](#按钮) · [数据库块](#数据库块) · [AI 块](#ai-块) · [会议记录块](#会议记录块) · [来源之间对不上的](#来源之间对不上的)

---

## 这些块共有的

后面各块只写自己不同的。

**按键**（选中整块之后）：

| 键 | 做什么 |
|---|---|
| Esc | 选中光标所在的块；已经选中时取消 |
| ⌘A 按一次 | 选中光标所在的块 |
| ↑ ↓ ← → | 选中换到别的块 |
| ⇧↑ / ⇧↓ | 选区往上、往下扩 |
| ⌫ / ⌦ | 删掉选中的块 |
| ⌘D | 创建副本 |
| ⌘⇧ 加方向键 | 移动选中的块 |
| ⌘/ | 打开菜单：换类型、颜色、副本、移动 |

- 上表：【官方】[快捷键页][help-keys]
- 按住 ⌥（Windows 是 Alt）拖动是复制。【官方】[快捷键页][help-keys]

**菜单**：⋮⋮ 里有 Turn into、Color（只有部分块）、Copy link to block、Duplicate、Move to、Delete、Comment 等。【官方】[写作基础页][help-write]

**API 里一次能写多少**（对后面所有「下级块」都算）：

- 一次最多加 100 个下级块，一次请求里最多嵌套两层。【官方】[加下级块][api-append]
- 整个请求最多 1000 个块、500 KB。【官方】[请求限制][api-limits]
- 加进去之后，这个接口不能再把块挪到别处。【官方】[加下级块][api-append]

---

## 页面

### 1. 是什么、能放什么

- 页面本身也是块，放在别的页面里就是子页面，层数不限。【官方】[子页面页][help-subpage]、[写作基础页][help-write]
- API 里叫 `child_page`，只带 `title`；在「能有下级块」的名单里，下级就是页面正文。【官方】[API 块][api-block]
- 可以放进分栏：把页面块放进一栏。【第三方】[Thomas Frank：嵌套分栏][tf-nested]
- 可以放进同步块。【第三方】[Thomas Frank：同步块指南][tf-sync]

### 2. 怎么插入

- `/page`，回车后直接打开新页面。【官方】[快捷键页][help-keys]
- ⌘⌥9（Windows Ctrl+Shift+9）：新建页面，或把这一行变成页面。【官方】[快捷键页][help-keys]
- `[[` 或 `+` 加名字，在弹出的菜单里选「Add new sub-page」；「Add new page in…」可以建到别处。`[[` 先列已有页面，`+` 先列新建。【官方】[快捷键页][help-keys]
- 左栏里点父页面旁边的 ＋；回到父页面能看到这个子页面块。【官方】[子页面页][help-subpage]

**把块转成页面**：

- ⋮⋮ → Turn into 里有页面。【官方】[写作基础页][help-write]
- 可以选放到工作区的哪里；一次可以把几块转成页面。【官方】[转换块的指南][guide-turn]
- 原来嵌在这块下面的内容，变成新页面的正文。【第三方】[Thomas Frank：块][tf-blocks]
- `/turninto page` 也行。【第三方】[Thomas Frank：转换][tf-turn]
- 转到别处时（Turn into › Page in），原处留一个指向新页面的链接；还可以选数据库模板。【第三方】[Matthias Frank：转进数据库][mf-turn]

**把页面转回文字**：

- 能转。⋮⋮ → Turn into → Text，页面里的内容（包括分栏）回到外面这一页。【第三方】[Gridfiti][gridfiti]
- 转成文字、折叠块、同步块：内容留在这个块里面，能一起移动、复制。【第三方】[Thomas Frank：嵌套分栏][tf-nested]
- 转成普通标题：内容出来，但不在标题里面。【第三方】[Thomas Frank：嵌套分栏][tf-nested]

### 3. 按键

- 选中页面块按 ↩：打开这个页面。【官方】[快捷键页][help-keys]
- ⌘↩：打开页面。【官方】[快捷键页][help-keys]
- 选中页面块按 ⌫ 或 ⌦：**页面进回收站**。【官方】[删除与恢复页][help-delete]
- 光标在下一行开头按 ⌫ 会不会选中上面的页面块：【未证实】
- Tab / ⇧Tab、↑↓ 走到页面块上时：【未证实】

### 4. 菜单和选项

- **删块就是删页面**。子页面的 ⋮⋮ 或右键菜单里写的是「Move to Trash」。【官方】[删除与恢复页][help-delete]
- 悬停时右上角还有 •••，里面也有删除。【官方】[删除与恢复页][help-delete]
- 回收站默认留 30 天，能打开看、能恢复，不能编辑；之后算「已删除」，再留 30 天。【官方】[删除与恢复页][help-delete]
- API 删块也一样：整块进回收站，页面块也算。【官方】[API 删块][api-delete]
- ⌘Z 能不能把刚删的页面连内容一起拿回来：【未证实】

**移动**：

- 左栏里把一页拖到另一页上，就成了它的子页面；拖出来就不是了。【官方】[子页面页][help-subpage]
- 拖到目标页上时，目标变成蓝底。【第三方】[Thomas Frank：移动页面][tf-move]
- 「Move to」在 ⋮⋮ 里，也在页面右上角 ••• 里；能一次移几块。页面上的快捷键是 ⌘⇧P。【第三方】[Thomas Frank：移动页面][tf-move]
- 正文里把块拖到页面块上，会不会放进那个页面：【未证实】（帮助页只写了左栏里这样拖）
- API 移动页面只收普通页面，不收数据库和别的块。【官方】[API 移动页面][api-move]

### 5. 样子

- 页面改名，块上的字跟着变（API 文档的说法：改页面标题就更新这个块的文字）。【官方】[API 改块][api-update]
- Notion 自己的 Markdown 格式里，页面块可以带颜色。【官方】[Notion 的 Markdown（新）][nfm]
- 图标和标题的字号、间距、下划线，没有标题时写什么：【未证实】

### 6. 和 RetainNote 有关的

- Notion 导出 Markdown：打开「Include subpages」时，每个子页面是单独的文件。【官方】[导出页][help-export]
- Notion 的 API Markdown 写 `<page url="…">标题</page>`。改全文时漏写这一行，子页面会被删掉；没有明说允许删，请求就报错。【官方】[Notion 的 Markdown（新）][nfm]
- RetainNote：一行只有一个指向别的页面的链接，就显示成页面，见[编辑器功能](../features/editor.md)的「页面链接显示成页面」。**这里和 Notion 根本不同**：我们的是链接，Notion 的「页面」块就是页面本身。
- 拖到页面块中间移进那一页，RetainNote 已经有（「把块移到另一页」）。

### 7. 没查到的

- ⌘Z 撤销删除页面；转回文字后，原来的页面去哪了、评论和属性怎样。
- 键盘走到页面块前后时的动作。
- 创建副本时，子页面里面的子页面怎样。

---

## 页面链接

菜单名 Link to page。

### 1. 是什么、能放什么

- 单独一块，内容只有一个指向已有页面的链接。【官方】[链接页][help-links]
- API 里叫 `link_to_page`，指向 `page_id`、`database_id` 或 `comment_id` 三种之一。块参考页的正文没有单列这一种，只在接口定义里有。【官方】[加下级块][api-append]
- 不在「能有下级块」的名单里。【官方】[API 块][api-block]

### 2. 怎么插入

- `/link`，或左边的 ＋ 里选「Link to page」，再打名字找页面。【官方】[链接页][help-links]
- 句子里的链接是另一种东西：`@`、`[[`、`+`。【官方】[链接页][help-links]
- 粘贴页面网址会不会给出「页面链接块」这个选项：【未证实】

### 3. 按键

- 用[共有的](#这些块共有的)。专门写这种块的没查到：【未证实】

### 4. 菜单和选项

- 拖 ⋮⋮ 换位置。【官方】[链接页][help-links]
- 被链接的页面会出现在左栏里、插入它的那一页下面，和子页面一样。`@` 提到的页面不会。【官方】[链接页][help-links]
- 删掉这个块会不会影响原页面：【未证实】（按常识不会）

### 5. 样子

- 和真正的子页面块怎么区分（有没有小箭头）：【未证实】

### 6. 和 RetainNote 有关的

- 就是一行 Markdown 链接，RetainNote 已经这样存，和「页面」块写法一样，见[编辑器功能](../features/editor.md)。
- 想让人分得清「子页面」和「链接到别处的页面」，得靠页面树算，文件里没有区别。

### 7. 没查到的

- 样子上的区别；指向的页面被删后显示什么；怎样换成指向另一页。

---

## 目录块

菜单名 Table of contents。

### 1. 是什么、能放什么

- 列出这一页的标题，点一条跳过去。【官方】[排版页][help-format]
- 整个是一块：只能整块移动、删除、复制、改颜色。改字要去改标题。【官方】[排版页][help-format]
- 不在「能有下级块」的名单里。【官方】[API 块][api-block]
- 能放进折叠块。【第三方】[Bullet][bullet]
- 另有一个页面右边的浮动目录，是页面设置，不是块：有两个以上标题就默认出现。【官方】[排版页][help-format]

**收哪些标题**：

| 标题 | 收不收 | 来源 |
|---|---|---|
| 一、二、三级 | 收 | 【官方】[排版页][help-format]（写了 H2、H3 会缩进） |
| 四级 | 不清楚 | 【未证实】（四级标题 2026-03 才有【官方】[3.4 更新][rel-34]，帮助页没跟着改） |
| 折叠标题自己 | 收 | 【第三方】[Thomas Frank：折叠][tf-toggles] |
| 缩进在别的块下面的标题 | **不收** | 【官方】[排版页][help-format] |
| 分栏里的标题 | 不清楚 | 【未证实】 |
| 正文里数据库的名字 | 不收 | 【官方】[排版页][help-format] |

- 提示块里的标题**收**。【官方】[样式页][help-style]
- 按「缩进的不收」推，折叠标题、折叠块**里面**的标题都不收。这是推断，要试：【未证实】

### 2. 怎么插入

- `/toc`。【官方】[快捷键页][help-keys]
- 打 `/table of contents`，或从 ＋ 里选。【官方】[排版页][help-format]

### 3. 按键

- 用[共有的](#这些块共有的)。光标进不进得去、↑↓ 怎么经过：【未证实】

### 4. 菜单和选项

- 颜色：⋮⋮、右键或 ⌘/ → Color，文字色或背景色。整块一种颜色；给标题上的颜色不会带进来。【官方】[排版页][help-format]
- API 字段只有 `color`，默认 `default`。【官方】[API 块][api-block]
- 帮助页没有写别的设置（只列到几级、编号）：【未证实】有没有

### 5. 样子

- 二、三级往里缩，反映层级。【官方】[排版页][help-format]
- 一级不缩，二级缩一格，三级缩两格。【第三方】[Bullet][bullet]
- 改标题后自己更新。【第三方】[Bullet][bullet]
- 只有三级、没有一级时从哪里开始缩；没有标题时写什么；下划线、字号：【未证实】

### 6. 和 RetainNote 有关的

- Notion 的 API Markdown 写 `<table-of-contents />`。【官方】[Notion 的 Markdown（新）][nfm]
- Notion 自己导出 Markdown 时写成什么：【未证实】
- RetainNote 存 `[TOC]`，见[编辑器功能](../features/editor.md)的「页面里的目录」。我们把折叠块、分栏里的标题**也算**，和 Notion 的「缩进的不收」不同；长文里我们的更有用，不必改。

### 7. 没查到的

- 四级标题、分栏里的标题收不收；空目录的提示；点了之后折起来的一节会不会打开。

---

## 面包屑

菜单名 Breadcrumb。

### 1. 是什么、能放什么

- 自动生成，显示这一页在工作区里的位置。【官方】[写作基础页][help-write]
- 和页面左上角那条一样，只是放在正文里。【第三方】[Thomas Frank：进阶块][tf-adv]
- API 里 `breadcrumb` 是空对象，没有设置；不在「能有下级块」的名单里。【官方】[API 块][api-block]

### 2. 怎么插入

- `/bread`。【官方】[快捷键页][help-keys]
- ＋ 或 `/` 菜单里的进阶块一组。【官方】[写作基础页][help-write]

### 3. 按键

- 用[共有的](#这些块共有的)。专门写它的没查到：【未证实】

### 4. 菜单和选项

- 没有查到任何自己的设置。API 里也没有字段，连颜色都没有。【官方】[API 块][api-block]
- 鼠标放在一段上，会列出同级的页面（包括数据库里的）。更新日志说的是面包屑，没说正文里的块是不是也这样。【官方】[2026-04-24 更新][rel-0424]

### 5. 样子

- 正文比顶栏宽，所以可能多显示几级。【第三方】[Thomas Frank：进阶块][tf-adv]
- 太长时怎么省略、分隔符、字号：【未证实】

### 6. 和 RetainNote 有关的

- RetainNote 没有这种块。真要做，可以学目录：文件里只留一个标记，显示时按页面树算。
- 价值低：顶上已经有位置，导出成 Markdown 也没有意义。

### 7. 没查到的

- 顶层页面里放一个显示什么；分享出去的页面里，看不到的上级怎么显示。

---

## 分栏

菜单名 Columns。

### 1. 是什么、能放什么

- 两层：外面 `column_list`，里面几个 `column`，栏里才是内容。【官方】[API 块][api-block]
- 栏里能放任何块，**除了直接放另一个 `column`**。【官方】[API 块][api-block]
- `column` 只能放在 `column_list` 里。【官方】[API 块][api-block]
- API 新建时至少两栏，每栏至少一个块。【官方】[API 块][api-block]
- 图片、文字、列表、提示块都可以并排。【官方】[2022-07-20 更新][rel-2022]、[样式页][help-style]
- 折叠块里能建分栏（用斜杠命令）。【官方】[2022-07-20 更新][rel-2022]

**最多几栏**：

- 拖出来的没有上限。【官方】[排版页][help-format]
- 菜单只给 2 到 5 栏。【官方】[2022-07-20 更新][rel-2022]
- 教程建议不超过 5 栏。【第三方】[Thomas Frank：版面][tf-layout]

**栏里再分栏**：

- 直接拖，做不出来。【第三方】[Thomas Frank：多栏][tf-multi]
- 绕的办法：在一个子页面里排好分栏，放进一栏，再把页面转成文字或标题。【第三方】[Thomas Frank：嵌套分栏][tf-nested]、[Gridfiti][gridfiti]
- 也就是说数据上允许，只是拖放不给做。现在还拦不拦：【未证实】

### 2. 怎么插入

| 办法 | 结果 | 来源 |
|---|---|---|
| 拖 ⋮⋮ 到另一块的左边或右边，出现蓝色竖线时放手 | 新的一栏 | 【官方】[排版页][help-format]；竖线见【第三方】[Thomas Frank：多栏][tf-multi] |
| `/col2`、`/col3` | 对应栏数 | 【官方】[2022-07-20 更新][rel-2022] |
| `/columns` | 列出 2、3、4、5 栏四个选项 | 【第三方】[DevelopersIO][classmethod]、[Super][super-col] |
| 一块的 ⋮⋮ → Turn into | 2 到 5 栏 | 【官方】[2022-07-20 更新][rel-2022] |
| 选中相连的 2 到 5 块 → Turn into | **每块各成一栏** | 【官方】[2022-07-20 更新][rel-2022] |
| 按住 ⌥ / Alt 点块左边的 ＋ | 右边加一栏（有第三方说是在上面加一块，见 [common.md](common.md)） | 【官方】[2022-07-20 更新][rel-2022] |

- 拖到上面、下面时是蓝色横线，拖到旁边是竖线。【第三方】[Thomas Frank：版面][tf-layout]
- 已经有分栏时，再拖到旁边就多一栏。【第三方】[Thomas Frank：多栏][tf-multi]
- 正文里的数据库不能直接拖到别的块旁边。办法：先用标题建出栏，再把数据库拖到标题下面；或者先把它变成页面块，拖好再变回来。旧文章的说法，现在是否还这样要试。【第三方】[Thomas Frank：多栏][tf-multi]

### 3. 按键

- 往下写不会离开这一栏：光标一直留在栏里，要把最后一块拖到分栏下面（横线占满整页宽时放手）才出来。【第三方】[Thomas Frank：版面][tf-layout]
- 栏里第一块开头按 ⌫、空栏里按 ⌫、↑↓ 走到栏的头尾、Tab：【未证实】
- ⌘A 按几次才从一块扩到整栏、整个分栏：【未证实】（帮助页只写了按一次选中当前块）

**怎么选中整个分栏**：

- 没有查到官方写法，也没有查到分栏自己的 ⋮⋮：【未证实】
- 能确定的是：从页面左右空白处拖着框选，可以选中几块。【官方】[写作基础页][help-write]

### 4. 菜单和选项

**调宽**：

- 鼠标放在两栏之间，出现灰色竖线，左右拖。【官方】[排版页][help-format]
- 新建时各栏一样宽。【第三方】[Alphr][alphr]
- 有最窄的限制，再拖也不会更窄。具体多少没写。【第三方】[Super][super-col]
- 双击竖线会不会恢复一样宽、拖动时有没有吸附：【未证实】

**把栏里的块移出来、取消分栏**：

- 把右栏的内容拖回左栏内容的上面或下面，蓝线占满整页宽时放手，分栏就没了。【官方】[排版页][help-format]
- 有时会剩一个空栏：点它的 ⋮⋮ → Delete，分栏也跟着取消。【官方】[排版页][help-format]
- 选中一栏里的全部块按 ⌦：这一栏消失，旁边的栏变宽补上。【第三方】[Super][super-col]

### 5. 样子

- 手机上不分栏，右栏的内容接在左栏下面。【官方】[排版页][help-format]、[手机页][help-mobile]
- 平板上有分栏。【官方】[排版页][help-format]（同一页的常见问题说法不同，见[来源之间对不上的](#来源之间对不上的)）
- 更多栏时按从左到右的顺序往下排。【第三方】[Thomas Frank：多栏][tf-multi]
- 栏距、上下间距、窄窗口里到多窄才叠起来：【未证实】

### 6. 和 RetainNote 有关的

- API 的宽度字段是 `width_ratio`：0 到 1 的数，一组加起来应当是 1，不写就是平分。【官方】[API 块][api-block]
- Notion 的 API Markdown 写 `<columns><column ratio="50">…`，`ratio` 是百分比，可以不写。【官方】[Notion 的 Markdown（新）][nfm]
- Notion 自己导出 Markdown 时分栏变成什么：【未证实】
- RetainNote 存 `<div class="columns">` 包着 Markdown，宽度写 `style="flex: 1.5"`（份数，不是百分比），一样宽就不写，见 `packages/editor-kit/blocks/columns-block.ts`。
- 已经有的：拖到左右边缘、拖中缝、一半一半时吸住、＋ 加一栏、空栏按 ⌫ 去掉、剩一栏时回到正文，见[编辑器功能](../features/editor.md)的「分栏」。
- 可以借来的：四栏、五栏；选中几块「转换成」分栏时每块一栏；⌥ 点 ＋ 在右边加一栏（注意我们的 ⌥ 点 ＋ 现在是加在上面，有冲突）。

### 7. 没查到的

- 键盘怎么进出栏；怎么选中整个分栏；最窄多少；栏内拖放时竖线和横线的分界；手机上能不能改栏里的顺序。

---

## 同步块

菜单名 Synced block。

### 1. 是什么、能放什么

- 一个容器，同样的内容出现在几处，改一处处处变。【官方】[同步块页][help-sync]
- 能跨页面、同一页里放几处、跨工作区。【官方】[同步块页][help-sync]
- 里面能放别的任何块。【第三方】[Thomas Frank：同步块课][tf-sync-learn]
- 有「原件」和「副本」之分：API 里原件的 `synced_from` 是 `null`，副本的 `synced_from.block_id` 指向原件。【官方】[API 块][api-block]
- API 不能改同步块的内容。【官方】[API 块][api-block]
- 整个页面不能当同步块。【官方】[Notion 的 Markdown（新）][nfm]
- 同步块里再放同步块：说法不一，见[来源之间对不上的](#来源之间对不上的)。

### 2. 怎么插入

- **复制几块，到另一处粘贴，弹出的菜单里选「Paste & sync」。**【官方】[2021-06-29 更新][rel-2021]
- 这是 Notion 有意设计的主要入口：借用大家都会的复制粘贴，让人自己碰到这个功能。【官方】[设计同步块][blog-sync]
- 选中几块，⋮⋮ → Turn into → Synced block，再点复制图标，到别处粘贴。【官方】[同步块页][help-sync]
- `/synced` 建一个空的。【第三方】[Thomas Frank：同步块课][tf-sync-learn]
- 转换时是在选中的块外面包一层。【第三方】[Thomas Frank：同步块指南][tf-sync]
- 已有的块能拖进同步块里。【第三方】[Thomas Frank：同步块课][tf-sync-learn]

### 3. 按键

- 用[共有的](#这些块共有的)。在末尾怎么用 ↩ 出来、开头 ⌫ 做什么：【未证实】

### 4. 菜单和选项

编辑时块的顶上有：

- 「Editing in # other pages」：点开看还在哪几页，能跳过去；原件那一页标着 ORIGINAL。【官方】[同步块页][help-sync]
- 复制图标：复制这个同步块，去别处粘贴。【官方】[同步块页][help-sync]
- •••：取消同步。【官方】[同步块页][help-sync]

**取消同步**：

| 在哪里点 | 选项 | 结果 |
|---|---|---|
| 副本 | Unsync | 只有这一处独立，内容留下 |
| 原件 | Unsync all | 所有地方一起断开 |

- 上表：【官方】[同步块页][help-sync]；内容留下见【第三方】[Thomas Frank：同步块指南][tf-sync]
- 断开后每处各自独立，里面的页面链接照样能用。【官方】[同步块页][help-sync]
- **坑**：副本超过 10 个时，点 Unsync all 或删掉原件，**所有副本会被删掉**；删原件后点撤销也不会全回来。【官方】[同步块页][help-sync]
- 副本不超过 10 个时删掉原件，副本变成什么：【未证实】

**权限**：

- 看不到原件所在页的人，看不到副本的内容，只能申请权限。【官方】[同步块页][help-sync]
- 要改副本，得有原件的编辑权限。【官方】[同步块页][help-sync]

**放进模板**：原件在模板里，每次用模板得到一个新的、互不相连的原件；放的是副本，用出来的还连着原来那个。【第三方】[Thomas Frank：同步块指南][tf-sync]

### 5. 样子

- 编辑时外面有一圈边框，说明这是同步的。【官方】[同步块页][help-sync]
- 鼠标悬停或点进去时，边框是红色的。【第三方】[Thomas Frank：同步块课][tf-sync-learn]
- 设计者的说法：鼠标靠近时亮起一圈光晕，改动会影响别的页面时更亮；平时看着就是正文的一部分。【官方】[设计同步块][blog-sync]
- 他们试过在块里加内边距和按钮，放弃了：窄栏里挤，进出编辑时文字会跳。【官方】[设计同步块][blog-sync]
- 边框粗细、圆角、空的时候写什么：【未证实】

### 6. 和 RetainNote 有关的

- Notion 的 API Markdown 分两种标签：`<synced-block url>` 是原件，`<synced-block-reference url>` 是副本。【官方】[Notion 的 Markdown（新）][nfm]
- 导出 Markdown 时同步块怎样，第三方说法不一（有说丢掉，有说写成普通内容）。只读了说丢掉的这一篇。【第三方】[Unmarkdown][unmarkdown]
- RetainNote 没有，也决定不做双向的，理由见[和 Notion 的差距](../notion-gaps.md)：Markdown 没有「同一块在两处」的写法。
- 那里列的替代是「嵌入另一篇里的一节」。做的话可以借这里的三点：平时不显框、靠近才亮；写明内容来自哪一页，能跳过去；提供「变成普通内容」。

### 7. 没查到的

- 粘贴菜单的完整选项和顺序、默认选中哪个；同一页内粘贴出不出菜单；创建副本（⌘D）得到的是同步的还是独立的。

---

## 标签页

菜单名 Tabs。有这种块：2026 年 3 月公开。【官方】[3.4 更新][rel-34]、[2026-03-30 更新][rel-0330]

不要和桌面版窗口顶上的标签页（⌘T）混。帮助中心没找到讲这种块的页面，细节主要来自 API。

### 1. 是什么、能放什么

- 把一页分成几段，点标签切换，不用往下滚，也不用拆子页面。【官方】[2026-03-30 更新][rel-0330]、[3.4 更新][rel-34]
- API 里：外面是 `tab`（空对象），直接的下级**只能是段落**；每个段落是一个标签：它的文字是标签名，`icon` 是图标，下级块是这一页的内容。【官方】[API 块][api-block]
- 标签里能放图片、嵌入、数据库等。【第三方】[Super：标签页][super-tabs]（这篇讲的是用 Super 把 Notion 页面做成网站）
- 标签里再放标签、放在分栏里：【未证实】

### 2. 怎么插入

- `/tabs`。【官方】[2026-03-30 更新][rel-0330]
- 把已有的几块转成标签页、把几个标题各变成一个标签：【未证实】

### 3. 按键

- 左右键切换标签、标签名里按 ↩、最后一个标签名空着按 ⌫：全部【未证实】

### 4. 菜单和选项

- 在标签上右键或点 ⋮⋮ → Display as：图标加文字、只有文字、只有图标。【第三方】[Matthias Frank：只显示图标][mf-tabs]
- 加标签、改名、拖动排序、删除、最多几个：【未证实】
- 参考（**不是 Notion**）：NocoDB 的文档编辑器照这个思路做的标签页，新建给三个，末尾 ＋ 加，拖动排序，删掉最后一个就去掉整块，最多 10 个，不能放进标签页或分栏。【第三方】[NocoDocs][nocodb]

### 5. 样子

- 当前标签的样子、标签太多时换行还是滚动、手机上怎样、打印时出不出其他标签：【未证实】

### 6. 和 RetainNote 有关的

- Notion 的 API Markdown 写 `<tabs>` 里放 `<tab icon="…">`，标签名是标签里的第一行字。【官方】[Notion 的 Markdown（新）][nfm]
- RetainNote 没有。真要做，可以和分栏一样用 HTML 包 Markdown：不认的地方几段接着排，内容不丢。
- 查找、目录、打印要能看到没打开的标签里的字，这是主要的麻烦。

### 7. 没查到的

- 除了「能插入、能选显示方式、数据怎么存」以外的几乎所有交互。实现前必须在真的 Notion 里试。

---

## 按钮

菜单名 Button。

### 1. 是什么、能放什么

- 点一下执行一串动作。【官方】[按钮页][help-button]
- 前身是 template button：API 里的 `template` 块，2023-03-27 起不能再新建。【官方】[API 块][api-block]
- 现在的按钮 API 不支持，读出来是 `unsupported`，`block_type` 是 `button`。【官方】[API 块][api-block]

### 2. 怎么插入

- `/button` 或 `/template`。【官方】[快捷键页][help-keys]
- 插入后填名字和 emoji，选「New action」加动作，点 Done。【官方】[按钮页][help-button]

### 3. 按键

- ⌘↩ 或 ↩ 能不能按下按钮：【未证实】

### 4. 菜单和选项

- 悬停出现 ⚙️，点了改样式、名字、动作；⋮⋮ → Delete 删除。【官方】[按钮页][help-button]
- 动作：插入块、往数据库加页面、改数据库里的页面、发通知、发邮件、Webhook、先弹确认、打开页面或网址、Slack、定义变量。邮件、Webhook 和 Slack 要付费版。【官方】[按钮页][help-button]
- 「插入块」能选放哪：按钮上面、按钮下面、页首、页尾。【官方】[按钮页][help-button]
- 模板里的 `@today` 能选：固定日期，还是点按钮那天。【官方】[按钮页][help-button]
- 动作设错时不能保存，并写明错在哪。【官方】[按钮页][help-button]
- 能点按钮的人要有编辑权限。【官方】[按钮页][help-button]
- 有「撒花」的点击效果。【第三方】[Matthias Frank：撒花][mf-confetti]

### 5. 样子

- 按钮样式可以改。【官方】[按钮页][help-button]有哪几种、尺寸、点了之后的提示：【未证实】

### 6. 和 RetainNote 有关的

- 会发邮件、改数据库的按钮和本机 Markdown 不搭。有用的只有「插入一段准备好的内容」，斜杠菜单的「模板」已经能做，见[编辑器功能](../features/editor.md)。

### 7. 没查到的

- 按钮执行后一次 ⌘Z 能不能全撤销；导出成什么；按钮和按钮能不能并排不分栏。

---

## 数据库块

只讲它在正文里作为一块的行为；视图、筛选、属性不在这里。

### 1. 是什么、能放什么

三种样子：

| 种类 | 在正文里 | 数据在哪 |
|---|---|---|
| Inline | 直接显示表格、看板…… | 就在这里 |
| Full page | 一页；在父页面里是一个页面块 | 那一页 |
| Linked view | 直接显示，内容来自别处 | 原来的数据库 |

- Inline 数据库在左栏里是这一页的子页面。【官方】[数据库页][help-db]
- 一个数据库现在可以有几个数据源，自己的叫 Sources，引来的叫 Linked。【官方】[数据源页][help-ds]
- API 里是 `child_database`，块上只有 `title`；是否直接显示在正文里，看数据库的 `is_inline`。【官方】[API 块][api-block]、[API 新建数据库][api-db]
- 能放进分栏，但直接拖到别的块旁边可能不行，见[分栏](#分栏)。【第三方】[Thomas Frank：多栏][tf-multi]

### 2. 怎么插入

- `/database`：再选新的空数据库，或 Link to existing data source。【官方】[数据源页][help-ds]
- `/linked`：找数据库，再选照搬它的一个视图，或新建视图。【官方】[链接数据库指南][guide-linked]
- 菜单里也有 Table view、Board view、Gallery view、List view、Calendar view，直接在正文里加。【官方】[写作基础页][help-write]
- 简单表格 → ••• → Turn into database。【官方】[排版页][help-format]
- 往数据库里拖别的内容（列表项、待办），会自动变成页面。【官方】[数据库页][help-db]
- 粘贴数据库或视图的链接出什么选项：【未证实】

### 3. 按键

- 用[共有的](#这些块共有的)。光标从上一段按 ↓ 进不进表格、⌫ 怎么选中整块：【未证实】

### 4. 菜单和选项

**换种类**：

- Inline → 整页：点 ⤡ 打开成整页看；或拖 ⋮⋮ 到左栏，成为顶层页面。【官方】[数据库页][help-db]
- 整页 → Inline：在左栏拖进另一页，成为子页面，再到那一页里点 ⋮⋮ → Turn into inline。【官方】[数据库页][help-db]
- 留在原处变成页面块：菜单里的 Turn into page。【第三方】[Thomas Frank：多栏][tf-multi]

**复制、移动、删除**：

- Inline 的 ⋮⋮ 里有 Delete、Duplicate、移动、复制链接。【官方】[数据库页][help-db]
- Duplicate 要选：连内容一起，或只要空的结构。【官方】[数据库页][help-db]
- API 不能移动数据库。【官方】[API 移动页面][api-move]
- 删掉正文里的数据库块，里面的页面是不是一起进回收站：【未证实】（它算子页面，推断会）

**链接视图**：

- 视图、筛选、排序、分组只影响这一处。【官方】[数据源页][help-ds]
- 改标题、属性、里面的页面，原来的也变。【官方】[数据源页][help-ds]
- 权限跟着原来的数据库；对方没有原数据库的权限，就看不到。【官方】[数据源页][help-ds]
- 删掉链接视图不影响原来的数据：【未证实】（按上面几条推断是这样）

### 5. 样子

- Inline 的工具和菜单平时藏着，鼠标放上去才出现。【官方】[数据库页][help-db]
- 宽度能不能超出正文、标题字号、链接视图的标记：【未证实】

### 6. 和 RetainNote 有关的

- Notion 导出 Markdown：整页的数据库是 CSV，每个子页面另有一个 Markdown 文件。只导出当前视图或默认视图。【官方】[导出页][help-export]
- API Markdown 写 `<database url="…" inline="true">名字</database>`。【官方】[Notion 的 Markdown（新）][nfm]
- RetainNote 已经有：正文里 `/数据库` 新建并显示；别的页面用 `source` 显示它，像链接视图，见[插件块功能](../features/plugins.md)。
- 可以借来的：创建副本时问「连内容」还是「只要结构」；工具悬停才出现。

### 7. 没查到的

- 键盘进出；粘贴链接时的选项；删除后撤销怎样；链接视图能不能转成独立的数据库。

---

## AI 块

菜单名 AI Block。只简单记。

1. **是什么**：一块里存着提示词和它写出来的内容，可以反复生成。【官方】[AI 常见问题][help-ai]
2. **怎么插入**：打 `/AI Block`。空行按空格叫出 AI、选中文字让 AI 改，是另外的入口，不留下 AI 块。【官方】[AI 常见问题][help-ai]（「不留下」是推断：【未证实】）
3. **按键**：【未证实】
4. **菜单和选项**：
   - 三种产出：自定义、这一页的摘要、这一页的要点。【官方】[AI 常见问题][help-ai]
   - Specified context 选主要参考哪些内容，Search 选还能搜哪里。【官方】[AI 常见问题][help-ai]
   - Done → Generate 生成；以后点 Generate 重新生成；块里的滑杆图标改设置。【官方】[AI 常见问题][help-ai]
   - 2025-08 之前只能参考当前页，之后能用整个工作区、网页和 Slack。【第三方】[Matthias Frank：AI 块][mf-ai]
5. **样子**：【未证实】
6. **和 RetainNote 有关的**：我们的 AI 写出来就是普通 Markdown，不留提示词，见 [AI 面板功能](../features/ai-panel.md)。「能重新生成的一块」要在文件里存提示词，且重新生成会盖掉手改的字。
7. **没查到的**：重新生成时手改的内容怎样；能不能把结果变成普通块；API 里读出来是什么。

---

## 会议记录块

以前叫 AI Meeting Notes，现在叫 Notion Notetaker。只简单记。

1. **是什么**：一块里有三部分：摘要、自己写的笔记、转录。API 里是 `meeting_notes`（`2026-03-11` 之前叫 `transcription`），三部分各有一个下级块的编号。【官方】[API 块][api-block]
2. **怎么插入**：`/meet`；也能从左栏的会议页新建成单独一页。【官方】[会议记录页][help-meet]
3. **按键**：【未证实】
4. **菜单和选项**：
   - 先写议程，点 Start transcribing；点 Stop 后自动写摘要，至少要录 1 分钟。【官方】[会议记录页][help-meet]
   - 顶上的滑杆图标：继续录、上传录音、征求同意的话。底部 Instructions 换摘要的写法。【官方】[会议记录页][help-meet]
   - Open as page：嵌在正文里的可以展开成一整页，单独分享。【官方】[会议记录页][help-meet]
   - 摘要里有指向转录的引用，点了跳到那一行。【官方】[会议记录页][help-meet]
   - 不能用普通的块接口新建或修改，有专门的接口。【官方】[API 块][api-block]
5. **样子**：状态有六种：没开始、暂停、录音中、失败、写摘要中、完成。【官方】[API 块][api-block]界面怎么画：【未证实】
6. **和 RetainNote 有关的**：没有，也不在「写笔记的手感」范围里。引用点回原文这一点可以借给 AI 整理的内容。
7. **没查到的**：复制、移动这个块时录音和转录跟不跟着走；导出成什么。

---

## 来源之间对不上的

| 事情 | 一种说法 | 另一种说法 | 怎么看 |
|---|---|---|---|
| 平板上有没有分栏 | 有，手机没有：【官方】[排版页][help-format]正文 | 手机应用还不支持多栏：【官方】同一页的常见问题 | 问题本身写着「手机或平板」，像是旧文字没改。以正文为准，要试 |
| 折叠块里能不能分栏 | 能，用斜杠命令：【官方】[2022-07-20 更新][rel-2022] | 不能，只能绕：【第三方】[Super][super-col]、[Thomas Frank：嵌套分栏][tf-nested] | 后者说的是拖放，也可能更旧。以官方为准 |
| 栏里能不能再分栏 | 能，直接加 2 栏块：【第三方】[NotionApps][notionapps] | 拖放做不出，要绕：【第三方】[Thomas Frank：多栏][tf-multi] | 可能是命令能、拖放不能。要试 |
| 同步块里能不能放同步块 | 不能：【第三方】[Thomas Frank：同步块课][tf-sync-learn] | 拖不进，但能粘贴进去，而且之后拿不掉：【第三方】[Thomas Frank：同步块指南][tf-sync] | 同一个作者两种说法。要试 |
| 目录收不收折叠标题 | 收：【第三方】[Thomas Frank：折叠][tf-toggles] | 缩进的标题不收：【官方】[排版页][help-format] | 不矛盾：折叠标题自己收，里面的不收（推断） |
| 有没有四级标题 | 有，2026-03 起：【官方】[3.4 更新][rel-34] | 三级：【官方】[排版页][help-format] | 帮助页没更新；所以目录收不收四级也别信帮助页 |

## 实现前先在真的 Notion 里试

1. 删页面块后 ⌘Z；页面转回文字后原来的页面在哪。
2. 分栏里的 ⌫、↑↓、⌘A 连按；怎么选中整个分栏。
3. 目录收不收四级标题、分栏里的、折叠标题里面的。
4. 粘贴同步块时菜单有哪几项；⌘D 得到的同不同步；副本少于 10 个时删原件。
5. 标签页的全部交互。
6. 导出 Markdown：分栏、同步块、标签页、目录、面包屑各变成什么。

[help-keys]: https://www.notion.com/help/keyboard-shortcuts
[help-write]: https://www.notion.com/help/writing-and-editing-basics
[help-subpage]: https://www.notion.com/help/create-a-subpage
[help-delete]: https://www.notion.com/help/duplicate-delete-and-restore-content
[help-links]: https://www.notion.com/help/create-links-and-backlinks
[help-format]: https://www.notion.com/help/columns-headings-and-dividers
[help-style]: https://www.notion.com/help/customize-and-style-your-content
[help-mobile]: https://www.notion.com/help/notion-for-mobile
[help-sync]: https://www.notion.com/help/synced-blocks
[help-button]: https://www.notion.com/help/buttons
[help-db]: https://www.notion.com/help/intro-to-databases
[help-ds]: https://www.notion.com/help/data-sources-and-linked-databases
[help-export]: https://www.notion.com/help/export-your-content
[help-ai]: https://www.notion.com/help/notion-ai-faqs
[help-meet]: https://www.notion.com/help/ai-meeting-notes
[guide-turn]: https://www.notion.com/help/guides/transforming-content-blocks-in-notion
[guide-linked]: https://www.notion.com/help/guides/using-linked-databases
[blog-sync]: https://www.notion.com/blog/designing-synced-blocks
[rel-2021]: https://www.notion.com/releases/2021-06-29
[rel-2022]: https://www.notion.com/releases/2022-07-20
[rel-34]: https://www.notion.com/releases/2026-03-26
[rel-0330]: https://www.notion.com/releases/2026-03-30
[rel-0424]: https://www.notion.com/releases/2026-04-24
[api-block]: https://developers.notion.com/reference/block
[api-append]: https://developers.notion.com/reference/patch-block-children
[api-limits]: https://developers.notion.com/reference/request-limits
[api-update]: https://developers.notion.com/reference/update-a-block
[api-delete]: https://developers.notion.com/reference/delete-a-block
[api-move]: https://developers.notion.com/reference/move-page
[api-db]: https://developers.notion.com/reference/create-a-database
[nfm]: https://developers.notion.com/guides/data-apis/notion-flavored-markdown
[tf-nested]: https://thomasjfrank.com/notion-nested-columns/
[tf-multi]: https://thomasjfrank.com/how-to-create-multi-column-layouts-in-notion/
[tf-layout]: https://thomasjfrank.com/learn-notion/page-layout-rows-and-columns/
[tf-sync]: https://thomasjfrank.com/notion-synced-blocks-guide/
[tf-sync-learn]: https://thomasjfrank.com/learn-notion/synced-blocks/
[tf-blocks]: https://thomasjfrank.com/notion-blocks/
[tf-turn]: https://thomasjfrank.com/learn-notion/turning-blocks-into-other-blocks/
[tf-move]: https://thomasjfrank.com/learn-notion/moving-pages/
[tf-toggles]: https://thomasjfrank.com/learn-notion/toggles/
[tf-adv]: https://thomasjfrank.com/learn-notion/advanced-blocks/
[mf-turn]: https://matthiasfrank.de/en/notion-updates/move-blocks-into-databases-and-apply-a-template/
[mf-tabs]: https://matthiasfrank.de/en/notion-updates/icon-only-display-for-tabs/
[mf-confetti]: https://matthiasfrank.de/en/notion-updates/confetti-effects-for-buttons/
[mf-ai]: https://matthiasfrank.de/en/notion-updates/refreshed-ai-block/
[gridfiti]: https://gridfiti.com/notion-tips-and-tricks
[bullet]: https://bullet.so/blog/how-to-add-a-table-of-contents-in-notion/
[classmethod]: https://dev.classmethod.jp/articles/notion-slash-command-columns-is-available/
[super-col]: https://super.so/blog/how-to-create-columns-in-notion
[super-tabs]: https://docs.super.so/notion-tabs
[alphr]: https://www.alphr.com/create-columns-notion/
[notionapps]: https://www.notionapps.com/blog/create-6-columns-notion/
[unmarkdown]: https://unmarkdown.com/blog/notion-export-broken
[nocodb]: https://nocodb.com/docs/noco-docs/document-content/tabs
