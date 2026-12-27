# 列表：无序、有序、待办、折叠列表

核对日期：2026-12-27

标记的意思见 [README](README.md)。【官方】【第三方】都是打开原文读过的；【未证实】实现前要在真的 Notion 里试。没有在 Notion 里实测过任何一条。

- 仿制编辑器 BlockNote 单独写成「仿制品」，它的行为**不等于** Notion。
- 有几条第三方是 2019–2021 年的，写了年份，可能已经变了。
- AltPlusCtrl、Trupeer、Saltfish 是没写实测过程的教程站，只当线索。

## 先看这里：四种共有的规则

四种块的按键大多一样，写在这里；后面各块只写不同的。

### 按键一览

| 按键 | 在哪 | 做什么 | 可信度 |
|---|---|---|---|
| ↩ | 有字的一项末尾 | 下面加一个同类的新项 | 【第三方】无序、有序、待办：[note.com 教程][kk]；折叠列表见它自己那节 |
| ↩ | 有下级的一项末尾 | 新项成为**第一个下级**，不是同级 | 【第三方】2021 年用户对比，说的是无序列表：[Fibery 社区][fibery] |
| ↩ | 空的嵌套项 | 退一级 | 【官方】Notion 的 LinkedIn 账号，说的是 bullet：[帖子][li] |
| ↩ | 空的顶层项 | 结束列表，变成正文 | 【第三方】[AltPlusCtrl][apc] |
| ↩ | 一项的开头（有字） | 在上面加一个同类空项，光标留在原来的字上 | 【未证实】官方只说在列表开头、末尾插入一项「更顺」了：[2022-09-13][r220913] |
| ↩ | 一项的中间 | 从光标处拆成两项 | 【未证实】 |
| ⇧↩ | 任何位置 | 在同一块里换行，不加新项 | 【官方】[快捷键][keys] |
| ⌫ | 空的顶层项 | 变成正文，不并进上一项 | 【第三方】[Thomas Frank][tf-lists]、[ProseMirror 论坛 2021][pm] |
| ⌫ | 有字的一项开头 | 先变成正文（层级不变），再按才退一级或并进上一块 | 【未证实】 |
| ⌫ | 列表后面那段正文的开头 | 字直接并进最后一项，不会先变成列表项 | 【第三方】2021 年：[ProseMirror 论坛][pm] |
| ⌦ | 删一个有下级的项 | 下级留在合适的层级，一步到位；用 ⌫ 删则会跑到顶层 | 【第三方】2021 年，说的是无序列表：[Fibery 社区][fibery] |
| Tab | 一项里 | 缩进，成为上面那一块的下级 | 【官方】[快捷键][keys] |
| ⇧Tab | 一项里 | 退一级，下面的块重新归位（见下） | 【官方】[2021-05-13][r210513] |
| ↑↓ | 不同缩进的块之间 | 可以直接走过去；官方只说 2020 年改得更自然，没说光标落在哪一列 | 【官方】[2020-01-14][r200114] |
| ⌘/Ctrl ↩ | 待办、折叠列表 | 勾选 / 取消；展开 / 收起 | 【官方】[快捷键][keys] |
| ⌘/Ctrl A | 任何一项 | 按一次选中光标所在的块 | 【官方】[快捷键][keys] |
| Esc | 任何一项 | 选中当前块；再按清掉选择 | 【官方】[快捷键][keys] |
| ⌘/Ctrl ⇧ 方向键 | 选中的块 | 移动这一块 | 【官方】[快捷键][keys] |

### Tab / ⇧Tab 的细节

- 缩进就是放进**上面那一块**里面；选中上级时，它下面的都一起选中。【官方】[快捷键][keys]
- 移动或转换上级，下级跟着走。【第三方】[Thomas Frank][tf-parent]
- ⇧Tab：这一项离开原来的上级，**它下面的块按新的层级重新归位**。电脑的 ⇧Tab 和手机工具栏的退格缩进按钮一样。【官方】[2021-05-13][r210513]
  - 原文没说得更细。最可能的意思：原来排在后面的同级，变成这一项的下级，画面上位置不动。【未证实】
- 层级没有上限。【第三方】[Thomas Frank][tf-lists]
- 上面没有块，或上面那块不是列表类（正文也算这一类），缩进没反应。【官方】[数据模型][dm]
- 一次 Tab 只能比上面那块深一级。【未证实】
- 选中几块再按 Tab，一起缩进。【第三方】[Trupeer][trupeer]

### 能放什么、能放进哪里

- 四种块在 API 里都能有下级块。【官方】[Block][api-block]
- 官方示例里，无序、待办、折叠的下级都直接放了一个段落，所以下级不必是列表项。【官方】[Block][api-block]
- 一项自己的那一行只放行内文字；别的块是它的下级。【官方】[旧版 Markdown 格式][md-v1]
- 种类可以混着嵌：外层折叠、里面待办。【第三方】[Thomas Frank][tf-toggle]
- 能放进提示块（2021 年起）。【官方】[2021-07-27][r210727]
- 能拖进引用块。【官方】[2021-09-08][r210908]
- 简单表格的格子：导入 PDF 时不支持无序、有序列表。【官方】[导入][import]。第三方说 2026 年初起格子里能打 `-` 加空格出项目符号，只提到无序。【第三方】[Notion Solutions][ns-table]

### 块菜单（⋮⋮ 或 ⌘/Ctrl /）

- 转换成、颜色、创建副本、移到、删除、评论、AI 等是所有块共有的，见 [common.md](common.md)。
- ⌘/Ctrl / 打开后直接打块的名字、颜色或动作。【官方】[快捷键][keys]
- 无序、有序多一项「List format」（列表格式）。【第三方】[Notion VIP][uno]、[Templates for Notion][tfn]
- 颜色在 API 里是整块的 `color`：9 种文字色和对应的背景色，加默认。【官方】[Block][api-block]
- 折叠列表的颜色会传给里面的折叠列表。【官方】[2020-04-07][r200407]

## 无序列表（Bulleted list）

### 1. 是什么、能放什么

- 每一项是单独一块，没有「整个列表」这个块。【第三方】[Thomas Frank][tf-lists]；API 也只有 `bulleted_list_item`。【官方】[Block][api-block]
- 能放什么见「共有」。

### 2. 怎么插入

- 快捷输入：`-`、`*` 或 `+`，再按空格。【官方】[快捷键][keys]
- 斜杠：`/bullet`。【官方】[快捷键][keys]
- 快捷键：Mac ⌘⌥5，Windows / Linux Ctrl+Shift+5。【官方】[快捷键][keys]
- 转换：在块的开头或末尾打 `/turn`。【官方】[快捷键][keys]；`/turnbullet` 直接变成无序列表。【官方】[转换块][g-transform]
- 已经有字的一行，光标放到行首打 `- ` 也会变；在句子中间打不变。【第三方】[AltPlusCtrl][apc]

### 3. 按键

见「按键一览」。↩ 在空的嵌套项退一级、在有下级的项末尾加第一个下级，这两条的来源说的就是无序列表。

### 4. 菜单和选项

- ⋮⋮ → List format：实心圆、空心圆、方块三选一。【第三方】[Templates for Notion][tfn]
- 只有**每一级的第一项**才有这个菜单；同一级共用一种，不能混。【第三方】2023 年：[Northsand][ks]
  - 有出入：Notion VIP 在 2021 年说任何一项的菜单里都有（说的是有序列表）。【第三方】[Notion VIP][uno]

### 5. 样子

- 默认按层轮换：实心圆 → 空心圆 → 方块。【官方】[2021-10-12][r211012]
- 第 4 层起重新轮。【第三方】[Northsand][ks]
- 空项里的灰字写什么：没查到。
- 字号、行距、缩进多少像素：没查到官方数字。

### 6. 和 RetainNote 有关的

- API：`bulleted_list_item`，字段 `rich_text`、`color`、`children`。没有记录符号样式的字段，所以手选的样式从 API 拿不到。【官方】[Block][api-block]
- API 的 Markdown：`- 项`。【官方】[Markdown 内容][md-work]
- 新版（v2）下级缩进 2 个空格，Tab 也认；旧版（v1）用 Tab。【官方】[迁移说明][md-mig]、[旧版格式][md-v1]
- 带颜色时改写成 `<ul><li color="blue">`。【官方】[迁移说明][md-mig]
- 建议：符号按层自动轮换就够，不用写进文件；手选样式 Markdown 没地方存。

### 7. 没查到的

- 手选样式后，里面更深的层是否跟着重新轮换。
- `-` 和空格之后按 ⌫，是变回正文还是变回 `- `。
- 空项的灰字。

## 有序列表（Numbered list）

### 1. 是什么、能放什么

- 每一项是单独一块，API 里叫 `numbered_list_item`。【官方】[Block][api-block]
- 编号自动生成。【官方】[写作基础][basics]；拖动换位后自动重排。【第三方】[Thomas Frank][tf-lists]

### 2. 怎么插入

- 快捷输入：`1.`、`a.` 或 `i.`，再按空格。【官方】[快捷键][keys]
- 斜杠：`/num`。【官方】[快捷键][keys]
- 快捷键：Mac ⌘⌥6，Windows / Linux Ctrl+Shift+6。【官方】[快捷键][keys]
- 从别的数开始：官方说 2021 年起可以不从 1 开始，没写怎么操作。【官方】[2021-07-27][r210727]
  - 打 `5.` 加空格就从 5 开始。【第三方】作者自己也说要先试：[パソコンライフ][pas]
- `1)` 能不能用：没查到。

### 3. 按键

见「按键一览」。

- ↩ 后下一个编号自动加上。【第三方】[note.com 教程][kk]
- 编号不能直接改字，只能重新输入。【第三方】[パソコンライフ][pas]

### 4. 菜单和选项

- ⋮⋮ → List format：数字、字母、罗马数字。【第三方】[Notion VIP][uno]；API 的取值也正好这三种。【官方】[Block][api-block]
- 改一项，同级和下级都跟着变；下级可以再单独改。【第三方】2021 年：[Notion VIP][uno]
- 菜单只在每一级的第一项出现。【第三方】2023 年：[Northsand][ks]
- 编号接着上面的列表时，菜单里有「重置编号」，变回 1。【第三方】2026-09，只有这一处：[note.com][oji]

### 5. 样子

- 默认按层轮换：数字 → 字母 → 罗马数字。【官方】[2021-07-14][r210714]
- 具体是 `1.` → `a.` → `i.`（小写）。【官方】[新版 Markdown 格式][md-v2]
- 第 4 层起重新轮。【第三方】[Northsand][ks]
- 中间隔了别的块：**来源互相矛盾**。
  - 隔了空行、段落或标题，可能从 1 重来，要接着就打 `4. `。【第三方】[パソコンライフ][pas]
  - 新的列表会接着上面的编号，要手动重置。【第三方】[note.com][oji]
  - 一种解释：用快捷输入打的数字决定从几开始，打 `1.` 时也可能自动接上。【未证实】
- 想不断号：把图片、段落缩进成上一项的下级，两项仍然相邻。【未证实】

### 6. 和 RetainNote 有关的

- API 比无序多两个可选字段，**都只出现在列表的第一项上**。【官方】[Block][api-block]
  - `list_start_index`：整数，不从 1 开始时才有；最小是 1。【官方】[Block][api-block]、[追加下级块（响应结构）][api-append]
  - `list_format`：`numbers`、`letters`、`roman`。
- 旧资料说 API 拿不到起始编号，已经过时。【第三方】[svelte-notion-blocks][beat]
- API 的 Markdown：`1. 项`；v2 下级缩进 3 个空格。【官方】[迁移说明][md-mig]
- 指定样式时写成 `<ol type="a">` 或 `<ol type="i">`；普通的 `1.` 按层自动轮换。【官方】[新版格式][md-v2]
- 对应关系：标准 Markdown 用第一项的数字当起点，和 `list_start_index` 一样；字母、罗马数字没有标准写法，建议只当显示样式。

### 7. 没查到的

- 隔了别的块后到底接不接（上面两说不一）。
- 打 `b.` 会不会从 b 开始；`i.` 算罗马数字 1 还是字母 i。
- 把第一项删掉或拖走后，起始编号归谁。

## 待办（To-do list）

### 1. 是什么、能放什么

- 前面带勾选框的一行，每项一块，API 里叫 `to_do`。【官方】[Block][api-block]
- 它是页面里的一行，不是数据库的一条记录；勾完留在原地，不会沉到底下。【第三方】[Notion Solutions][ns-check]

### 2. 怎么插入

- 快捷输入：`[]` 再按空格，两个括号**之间没有空格**。【官方】[快捷键][keys]
- 斜杠：`/todo`。【官方】[快捷键][keys]
- 快捷键：Mac ⌘⌥4，Windows / Linux Ctrl+Shift+4。【官方】[快捷键][keys]
- 手机：键盘上方工具栏的 ＋ 里选 To-do list。【第三方】[Notion Solutions][ns-check]
- 打 `[x]` 直接得到勾好的：没查到。

### 3. 按键

见「按键一览」。另外：

- ⌘/Ctrl ↩：勾上或取消。【官方】[快捷键][keys]
- ↩ 在末尾：加一个新的待办，即使这一项下面挂着一个空的下级块。【官方】是修好的问题：[2022-04-14][r220414]
- 在勾好的一项末尾按 ↩，新项是没勾的。【未证实】
- 在勾好的一项中间按 ↩，后半截勾没勾。【未证实】
- 勾上级**不会**勾下级。【第三方】[Thomas Frank][tf-lists]；勾下级也不会勾上级。【第三方】[Notion Solutions][ns-check]

### 4. 菜单和选项

- 点方框勾选。【第三方】[Paso-Kuma][pk]
- 没查到待办自己的设置，比如关掉删除线、把勾完的移到底下。

### 5. 样子

- 勾上后：文字加删除线，颜色变淡。【第三方】[Thomas Frank][tf-lists]
- 2021 年改过一次：勾好的方框对比更高，删除线更浅。【官方】[2021-06-29][r210629]
- 旧数字，只作参考：2019 年的用户脚本认的是「删除线 + 不透明度 0.375」。在上面那次改动之前，**不要照抄**。【第三方】[Greasy Fork][gf]
- 各层的方框大小、形状一样，不像项目符号那样轮换。【第三方】[Thomas Frank][tf-lists]
- 勾上级后，下级的字会不会一起变淡：没查到。
- 方框大小、圆角、颜色，空项的灰字：没查到。

### 6. 和 RetainNote 有关的

- API：`to_do`，字段 `rich_text`、`checked`（可选）、`color`、`children`。【官方】[Block][api-block]
- API 的 Markdown：`- [ ]` 和 `- [x]`。【官方】[Markdown 内容][md-work]
- 带颜色时写成 `<todo checked="false" color="green">`。【官方】[迁移说明][md-mig]
- 和 GFM 任务列表能一对一互转。差别：Notion 打 `[]`，文件里是 `- [ ]`。

### 7. 没查到的

- 新项是否继承勾选状态（没有直接来源）。
- 勾选时有没有动画。
- 选中几个待办按 ⌘↩ 会不会一起勾。

## 折叠列表（Toggle list）

### 1. 是什么、能放什么

- 一行标题加一个三角，里面能放别的内容，可以展开、收起。【官方】[写作基础][basics]
- 里面能放任何块，包括图片、嵌入、行内数据库。【第三方】[McGill 的 Notion 指南][mcgill]
- 不能设成默认展开或默认收起。【官方】[写作基础][basics]
- 和「折叠标题」是两种块，那个见 [text.md](text.md)。

### 2. 怎么插入

- 快捷输入：`>` 再按空格。**不是引用**；引用是 `"` 加空格。【官方】[快捷键][keys]
- 斜杠：`/toggle`。【官方】[快捷键][keys]
- 快捷键：Mac ⌘⌥7，Windows / Linux Ctrl+Shift+7。【官方】[快捷键][keys]
- 把有下级的项目符号转成折叠列表，下级都进到折叠里。【第三方】[McGill][mcgill]
- 空的折叠列表里打 `#`、`##`、`###` 变成折叠标题；空的标题里打 `>` 也一样。【官方】[2021-12-23][r211223]

### 3. 按键

见「按键一览」。↩ 是重点：

| 状态 | 在标题末尾按 ↩ | 可信度 |
|---|---|---|
| 收起 | 下面加一个新的折叠列表 | 【未证实】有来源说 ↩ 出来的是另一个折叠列表，但没说是哪种状态：【第三方】[McGill][mcgill] |
| 展开 | 光标进到里面，加一个下级块 | 【未证实】有来源说 ↩ 后光标到标题下缩进的一行，也没说状态：【第三方】[Saltfish][salt] |

- 两个来源看着矛盾，按「收起 / 展开」分开就都说得通。这是推断。
- 仿制品 BlockNote 0.56.0 正是这样做的：展开时 ↩ 进到里面；收起时拆出新的一项，藏着的内容留给原来那项；空标题按 ↩ 变成正文；展开时在空的下级里按 ↩ 继续加下级，不跳出去。【第三方】[BlockNote 源码][bn]
- ⌘/Ctrl ↩：展开或收起光标所在的这一个。【官方】[快捷键][keys]
- ⌘/Ctrl ⌥/Alt T：全部展开或收起。【官方】[快捷键][keys]
  - 只要有一个收着，先全部展开；全展开了再按才全部收起。【第三方】[いきなり答える備忘録][off]
  - 也管数据库的分组。【官方】[2022-08-11][r220811]
  - 帮助页另一处还写着「不能一次全部开关」，那是没更新的旧话，两页矛盾。【官方】[写作基础][basics]
- 选中几个折叠列表按 ↩，一起展开。【第三方】旧指南：[McGill][mcgill]。现在的快捷键页写的是 ↩ 编辑选中块里的字，可能已经变了。【官方】[快捷键][keys]
- 在下一行按 Tab，就进到上面的折叠列表里。【第三方】[McGill][mcgill]

### 4. 菜单和选项

- 点三角展开、收起；拖块进去时，收着也能放。【第三方】[McGill][mcgill]
- 没查到折叠列表自己的设置。

### 5. 样子

- 三角朝右是收起，朝下是展开。【第三方】2019 年：[tektektech][tek]
- 展开而里面是空的，写着「Empty toggle. Click or drop blocks inside」，点它就加一块。【第三方】[tektektech][tek]、[Tech Latest][tl]
- 不展开也看得出里面是不是空的（2020 年起）。【官方】[2020-02-13][r200213]。具体怎么区分，文字没写；可能是空的三角颜色更浅。【未证实】
- 三角的大小、颜色、转动动画，标题空着时的灰字：没查到。

### 6. 和 RetainNote 有关的

- API：`toggle`，字段 `rich_text`、`color`、`children`。没有展开或收起的字段。【官方】[Block][api-block]
- API 的 Markdown：
  - v2 是 `<toggle>`，标题在下一行，空一行后写内容。【官方】[迁移说明][md-mig]
  - v1 是 `<details><summary>`，已经停用。【官方】[旧版格式][md-v1]
  - v2 里写 `<details>` 会当成普通文字。【官方】[新版格式][md-v2]
- 页面菜单的「Markdown & CSV」导出：折叠没了，内容变成标题下缩进的块。【第三方】[Docs MD][dm]。官方只写了提示块会导出成 HTML，没提折叠列表。【官方】[导出][export]
- 全文搜索（⌘/Ctrl F）能找到收着的内容。【官方】[2024-06-25][r240625]
- 差别：RetainNote 打 `> ` 是引用（见 [editor.md](../features/editor.md)），Notion 是折叠列表。Markdown 里 `>` 本来就是引用，要不要学由作者定。
- RetainNote 存成 `<details>`（同上），展开状态要不要记，Notion 的公开资料没有答案。

### 7. 没查到的

- 标题中间、开头按 ↩，在展开和收起时各做什么。
- 收起时标题开头按 ⌫，藏着的内容去哪。
- 展开状态是每个人各记各的，还是大家共用；刷新后还在不在。
- 里面最后一个空行按 ↩ 或 ⌫ 怎么出去。
- 收起时标题末尾按 ⌦、→ 会怎样。

## 实现前要在真的 Notion 里试的

按影响大小排：

1. 折叠列表：收起、展开两种状态下，标题末尾、中间、开头各按一次 ↩。
2. 有字的嵌套项开头按 ⌫：变正文、退一级，还是并进上一项；下级怎么办。
3. ⇧Tab：后面有同级、自己有下级时各试一次。
4. 勾好的待办，末尾和中间按 ↩，新项勾没勾。
5. 有序列表中间插一段正文，后面接着编还是从 1 开始；再打 `1. `、`5. `、`b. `。
6. 有下级的项末尾按 ↩：待办、有序、折叠是否也加成第一个下级。
7. 样子的数字（缩进、行距、方框大小、勾后的颜色）：都要自己量。

## 没用上的来源

- X（推特）上 Notion 的同一条提示：网站返回 402，没读到，改用 LinkedIn 的那条。
- GitHub 上几个仿 Notion 编辑器的讨论（比如 BlockNote 关于折叠列表 ↩ 的 issue）：本次环境没开放，没读，没有引用。

[keys]: https://www.notion.com/help/keyboard-shortcuts
[basics]: https://www.notion.com/help/writing-and-editing-basics
[import]: https://www.notion.com/help/import-data-into-notion
[export]: https://www.notion.com/help/export-your-content
[g-transform]: https://www.notion.com/help/guides/transforming-content-blocks-in-notion
[li]: https://fi.linkedin.com/posts/notionhq_give-shift-tab-a-rest-pressing-return-activity-6976581972617809920-z7en
[dm]: https://www.notion.com/blog/data-model-behind-notion
[r200114]: https://www.notion.com/releases/2020-01-14
[r200213]: https://www.notion.com/releases/2020-02-13
[r200407]: https://www.notion.com/releases/2020-04-07
[r210513]: https://www.notion.com/releases/2021-05-13
[r210629]: https://www.notion.com/releases/2021-06-29
[r210714]: https://www.notion.com/releases/2021-07-14
[r210727]: https://www.notion.com/releases/2021-07-27
[r210908]: https://www.notion.com/releases/2021-09-08
[r211012]: https://www.notion.com/releases/2021-10-12
[r211223]: https://www.notion.com/releases/2021-12-23
[r220414]: https://www.notion.com/releases/2022-04-14
[r220811]: https://www.notion.com/releases/2022-08-11
[r220913]: https://www.notion.com/releases/2022-09-13
[r240625]: https://www.notion.com/releases/2024-06-25
[api-block]: https://developers.notion.com/reference/block
[api-append]: https://developers.notion.com/reference/patch-block-children
[md-work]: https://developers.notion.com/guides/data-apis/working-with-markdown-content
[md-v2]: https://developers.notion.com/guides/data-apis/notion-flavored-markdown
[md-v1]: https://developers.notion.com/guides/data-apis/enhanced-markdown
[md-mig]: https://developers.notion.com/guides/data-apis/migrate-to-notion-flavored-markdown
[tf-lists]: https://thomasjfrank.com/learn-notion/basic-writing-blocks-text-headings-quotes-lists/
[tf-parent]: https://thomasjfrank.com/learn-notion/parent-and-child-blocks/
[tf-toggle]: https://thomasjfrank.com/learn-notion/toggles/
[fibery]: https://community.fibery.io/t/bullet-behavior-in-rich-text/1808
[pm]: https://discuss.prosemirror.net/t/list-editing-ux-considerations/3812
[apc]: https://altplusctrl.com/shortcuts/notion/convert-to-bullet
[trupeer]: https://www.trupeer.ai/tutorials/how-to-indent-in-notion
[uno]: https://uno.notion.vip/?p=59007
[tfn]: https://templatesfornotion.com/newsletters/notion-bulleted-list-style
[ks]: https://kb.biz-notion.northsand.co.jp/article/156-change-bullet-number-list
[pas]: https://pasokonpc.com/?p=2590
[oji]: https://note.com/oji_notion/n/n5e5678292b0c
[kk]: https://note.com/biz_hayo8484/n/n06c282f955ce
[pk]: https://paso-kuma.com/hazimetenotion_basic/
[ns-check]: https://notionsolutions.net/notion-checklist/
[ns-table]: https://notionsolutions.net/notion-bullet-points-in-table/
[gf]: https://greasyfork.org/en/scripts/379011-notion-so-clean-todo-lists-no-strikethrough-or-fading/code
[mcgill]: https://classroom-physicists.physics.mcgill.ca/documentation/notes/quick-guide-to-using-notion/toggles
[salt]: https://saltfish.ai/tutorials/notion/how-to-add-a-toggle-list-block-in-notion
[off]: https://www.officeisyours.com/entry/2023/01/23/180000
[tek]: https://tektektech.com/notion-toggle/
[tl]: https://tech-latest.com/create-an-activity-tracker-in-notion/
[dm]: https://docs-md.com/notion-markdown
[beat]: https://svelte-notion-blocks.opensource.beat.no/blocks/numbered_list_item
[bn]: https://cdn.jsdelivr.net/npm/@blocknote/core@0.56.0/src/blocks/ListItem/ToggleListItem/block.ts
