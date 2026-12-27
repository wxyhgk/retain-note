# Notion 所有块共有的操作

核对日期：2026-12-27

标记的意思见 [README](README.md)。【官方】【第三方】都是打开原文读过的；【未证实】是常识或印象，做之前要在真的 Notion 里试。没有用 Notion 账号实测过。

⌘ ⌥ ⇧ 是 Mac 的写法；没另外说明时，Windows / Linux 把 ⌘ 换成 Ctrl。完整对照见[快捷键总表](#快捷键总表)。

## 先记住这几条

1. 缩进是**改父子关系**，不是加左边距。【官方】[数据模型][dm]
2. 换类型**只改类型**，内容和属性都留着，换回来还在。【官方】[数据模型][dm]
3. 选中父块，下级一起选中。【官方】[快捷键][ks]
4. Esc 在「编辑文字」和「选中整块」之间切换，↩ 从选中回到编辑。【官方】[快捷键][ks]
5. 斜杠菜单除了插入，也能对当前块做动作、改颜色。【官方】[写作基础][we]

## 手柄 ⋮⋮ 和 ＋

鼠标移到一行上，左边空白处出现这两个按钮。【官方】[写作基础][we]

| 操作 | ＋ | ⋮⋮ |
|---|---|---|
| 点 | 打开可插入的内容菜单【官方】[写作基础][we] | 打开块菜单【官方】[写作基础][we] |
| 按住 ⌥ / Alt 点 | 说法不一，见下 | 【未证实】没查到特别作用 |
| 拖 | 【未证实】没查到能拖 | 移动这个块【官方】[写作基础][we] |
| 按住 ⌥ / Alt 拖 | — | 放下的是一份复制品【官方】[快捷键][ks] |
| 有多个块被选中时 | — | 点开后对整组操作（如给每块复制链接）【官方】[2022-02-15][r220215]；可以整组一起拖【第三方】[Thomas Frank][tfcol] |

**⌥ 点 ＋ 有两种说法**：

- 在右边加一栏。【官方】[2022-07-20][r220720]
- 在上面加一块。【第三方】[Notioneers][neers]
- 现在是哪种，要实测。

其他：

- 打字时手柄会淡出（更新日志修过「不淡出」的问题）。【官方】[2021-11-02][r211102]
- 图片、嵌入、子页面、书签的右上角还有 •••，里面也有删除。【官方】[删除与恢复][dup]
- 右键也能打开块菜单（官方举的例子是目录块）。【官方】[页面排版][fmt]
- 点 ＋ 默认在下面加块；当前行是空的就直接用这一行。【未证实】

## 块菜单

### 有哪些条目

**没查到官方写明现在的顺序。** 下表按官方帮助页的列举次序，不等于界面里的次序。

| 条目 | 做什么 | 来源 |
|---|---|---|
| Turn into 转换成 | 换成另一种块，或变成页面；当前类型旁有对勾 | 【官方】[写作基础][we]、[2022-02-08][r220208] |
| Color 颜色 | 文字色或背景色；只有部分块有 | 【官方】[写作基础][we] |
| Copy link to block 复制块链接 | 复制指向这一块的网址 | 【官方】[写作基础][we] |
| Duplicate 复制一份 | 原样再来一块 | 【官方】[写作基础][we] |
| Move to 移动到 | 移到别的页面 | 【官方】[写作基础][we] |
| Delete 删除 | 删掉这块 | 【官方】[写作基础][we] |
| Comment 评论 | 给这块加评论 | 【官方】[写作基础][we] |
| Suggest edits 建议修改 | 对这块提修改建议 | 【官方】[写作基础][we] |
| Edit with AI / Ask AI | 让 AI 改，或提问 | 【官方】[写作基础][we] |
| 字数和字符数 | 显示选中内容有多长 | 【官方】[写作基础][we] |

有些块多出几项：

- 书签、链接预览多一项「复制原始链接」。【官方】[2022-01-19][r220119]
- 子页面多一项「在新标签页打开」。【官方】[2021-12-23][r211223]
- 嵌入有「查看原文」「替换」。【官方】[嵌入与书签][emb]
- 代码块能在菜单里选语言。【官方】[2021-05-13][r210513]

### ⌘/ 打开的菜单

- 对一个或多个选中的块：换类型、改颜色、编辑、复制一份、移动。【官方】[快捷键][ks]
- 顶上有输入框，打动作、块类型或颜色的名字来找。【官方】[快捷键][ks]
- 只有光标、没选中块时也能用，比如打颜色名再按 ↩。【官方】[样式][sty]

## 选中块

| 操作 | 结果 | 来源 |
|---|---|---|
| Esc（在编辑） | 选中当前块 | 【官方】[快捷键][ks] |
| Esc（已选中） | 取消选中 | 【官方】[快捷键][ks] |
| ↑ ↓（已选中块） | 换成选中另一块 | 【官方】[快捷键][ks] |
| ⇧↑ ⇧↓ | 向上、向下扩大选区 | 【官方】[快捷键][ks] |
| ⇧ 点 | 选中另一块和中间所有块 | 【官方】[快捷键][ks] |
| ⌘⇧ 点（Win / Linux：Alt+⇧ 点） | 单独加选或去掉一块 | 【官方】[快捷键][ks] |
| 从页面左右空白处拖 | 框选一块或多块 | 【官方】[写作基础][we] |
| 从块里的文字开始拖 | 跨块选**部分文字**，不选整块 | 【官方】[写作基础][we] |
| 选中父块 | 下级都算选中 | 【官方】[快捷键][ks] |

- 跨块选部分文字，帮助页写着 Firefox 不支持。【官方】[写作基础][we]
- 选中后出现的菜单会显示字数。【官方】[快捷键][ks]

### ⌘A 按几次

| 次数 | 结果 | 来源 |
|---|---|---|
| 1 | 官方：选中光标所在的块 | 【官方】[快捷键][ks] |
| 1 | 第三方：选中这块里的全部文字 | 【第三方】[Spell][spell] |
| 2 | 选中页面上所有块 | 【第三方】[Spell][spell]、[Peter Duffy][pduffy] |
| 3 | 没查到；有嵌套时中间会不会先选中父块，也没查到 | 【未证实】 |

官方现在只写了第一次。第一次是「全选文字」还是「选中整块」，做之前要实测。

## 选中块之后的按键

| 按键 | 结果 | 来源 |
|---|---|---|
| ↩ | 进入这块编辑文字；是页面就打开 | 【官方】[快捷键][ks] |
| ⌫ / ⌦ | 删除选中的块 | 【官方】[快捷键][ks] |
| ⌘D | 复制一份 | 【官方】[快捷键][ks] |
| ⌘⇧ 加方向键 | 移动选中的块 | 【官方】[快捷键][ks] |
| ⌘/ | 打开可搜索的动作菜单 | 【官方】[快捷键][ks] |
| ⌘⇧H | 用上次用过的文字色或背景色 | 【官方】[快捷键][ks] |
| ⌘↩ | 打开页面、勾选待办、开合折叠、全屏看图片或嵌入 | 【官方】[快捷键][ks] |
| 空格 | 全屏看选中的图片，再按退出 | 【官方】[快捷键][ks] |
| ⌘C ⌘X ⌘V | 复制、剪切、粘贴整块，类型和内容都带着 | 【第三方】[CreateDigitalTools][cdt] |
| Tab / ⇧Tab | 选中的块整组缩进、取消缩进 | 【第三方】[Trupeer][tru]（只写了 Tab）；官方没说选中多块时怎样；⇧Tab【未证实】 |
| 直接打字 | 替换选中的块 | 【未证实】 |
| ⌘⇧↑↓ 到了父块边上 | 会不会移出父块、移进邻块 | 【未证实】 |

## 拖动和落点

| 落点 | 提示 | 结果 | 来源 |
|---|---|---|---|
| 两块之间 | 蓝色横线 | 移到那里 | 【官方】[写作基础][we]（蓝线）、【第三方】[Lilach Bullock][lil]（横线表示放在上面或下面） |
| 一块的左边或右边 | 蓝色竖线 | 成为分栏 | 【第三方】[Thomas Frank][tfcol] |
| 块下面、稍偏右 | 蓝线 | 成为那块的下级 | 【官方】[写作基础][we] 说这是嵌套列表和待办的好办法；「稍偏右」是【第三方】[Trupeer][tru] |
| 已有分栏里、某块的上下 | 蓝色横线 | 放进这一栏 | 【第三方】[Thomas Frank][tfcol] |
| 侧栏的废纸篓 | — | 删除 | 【官方】[删除与恢复][dup] |

分栏：

- 一行能分几栏，官方说不限。【官方】[页面排版][fmt]
- 去掉分栏：把右栏的内容拖回左栏上面或下面，蓝线横贯整页时放下。空栏用 ⋮⋮ → Delete。【官方】[页面排版][fmt]
- 拖两栏之间的灰色竖线调宽窄。【官方】[页面排版][fmt]
- 不拖也行：`/col2`、`/col3`；一块转换成 2–5 栏；连着选 2–5 块再转换，每块各占一栏。【官方】[2022-07-20][r220720]
- 斜杠建的分栏能放在折叠块里。【官方】[2022-07-20][r220720]
- 栏里直接拖不出分栏，要绕道（先在页面里排好，再把页面转成别的块）。【第三方】[Thomas Frank][tfnest]，文章较早，要实测。
- 内嵌数据库不能直接拖到别的块旁边成栏。【第三方】[Thomas Frank][tfcol]，文章较早，要实测。

没查到：判定左右、缩进的像素范围；拖的时候原块什么样；拖到收起的折叠块上会不会自动展开；自动滚动的速度。

## 嵌套

### 规则

- 缩进时，当前块移进**上面紧邻的同级块**，成为它的下级。【官方】[数据模型][dm]；缩进的键是 Tab。【官方】[快捷键][ks]
- 上面没有块，或上面那块不是列表类（官方把正文、无序列表、待办算作这一类），缩进**没有反应**。【官方】[数据模型][dm] 折叠、引用、提示块在不在这一类里，原文没说；在折叠标题下面按 Tab 能不能进去也没说。
- 官方把**普通段落**和无序列表、待办归成一类：下级缩进显示在下面。所以段落也能收下级。【官方】[数据模型][dm]
- ⇧Tab 移出一层。【官方】[快捷键][ks]
- ⇧Tab 时，当前块离开父块，它下面的块按新的层级重新归位。官方说的是无序和有序列表。【官方】[2021-05-13][r210513]
  - 最可能的意思：原来排在它后面的同级块变成它的下级，看上去位置不动。【未证实】
- 移动父块，下级一起走。【第三方】[Thomas Frank][tfpc]
- 所以缩进时，自己的下级也跟着走。【未证实】由「缩进就是移动这一块」推出来的，官方没有单独写。
- 折叠块、页面也是同一套父子关系，只是下级的画法不同。【官方】[数据模型][dm] 提示块在 API 里也有下级。【官方】[API 块][api]
- 列表的层数没有上限。【第三方】[Thomas Frank][tfbasic]
- 普通标题不收下级，折叠标题收。【官方】[增强 Markdown][emd]、[API 块][api]

**有争议的两点**：

| 问题 | 说法 |
|---|---|
| 只能嵌进同类块吗 | Thomas Frank 说要同类【第三方】[文章][tfpc]；官方 API 写的下级是一组块，没提要同类【官方】[API 块][api] |
| 标题能缩进到别的块下面吗 | Thomas Frank 说不能【第三方】[文章][tfpc]；官方提到「缩进的标题不进目录」，说明标题可以是下级【官方】[页面排版][fmt] |

两处先按官方的理解，但 Tab 键的实际表现还要实测。

### API 里哪些块能有下级

来自 [API 块][api]，栏里另有说明的除外。API 不等于界面，但能看出数据上允不允许。全表【官方】。

| 块 | 能有下级 | 备注 |
|---|---|---|
| 段落 paragraph | 能 | |
| 无序、有序列表项 | 能 | |
| 待办 to_do | 能 | |
| 折叠 toggle | 能 | |
| 引用 quote | 能 | |
| 提示块 callout | 能 | |
| 标题 1–4 | 只有折叠标题能 | `is_toggleable` 为 `true` |
| 分栏 column_list | 能 | 新建时至少两个 `column`；总表没列，单独一节里有 |
| 栏 column | 能 | 新建时每栏至少一块 |
| 同步块 synced_block | 能 | |
| 表格 table | 能 | 下级是 `table_row` |
| 标签页 tab | 能 | 直接下级只能是段落，每个段落是一个标签，内容放在段落下面；总表里漏了它，单独一节里有 |
| 模板 template | 能 | |
| 子页面、子数据库 | 能 | 内容在另一页 |
| 会议记录 | 能 | |
| 代码、公式、分割线、图片、视频、音频、文件、PDF、书签、嵌入、目录、面包屑 | 不在支持名单里 | |

- 一次请求最多写两层嵌套、100 个下级。【官方】[追加下级][apic]

## 编辑文字时的通用按键

各种块自己的例外看各自的文件。这一节官方写得很少。

| 按键 | 位置 | 结果 | 来源 |
|---|---|---|---|
| ↩ | 一般情况 | 新起一块 | 【官方】[快捷键][ks] |
| ↩ | 标题末尾 | 下一块是普通段落 | 【第三方】[Thomas Frank][tfwe] |
| ↩ | 列表项末尾 | 下一块还是同类列表项 | 【第三方】[Thomas Frank][tfbasic] |
| ↩ | 中间 | 从光标处分成两块；下级归哪块没查到 | 【未证实】 |
| ↩ | 开头 | 上面多一个空块，光标留在原文 | 【未证实】 |
| ↩ | 空的列表项 | 先退一层；最外层变成段落 | 退一层【官方】[Notion 的帖子][li]（说的是 bullet）；变成段落【第三方】[AltPlusCtrl][apc] |
| ⇧↩ | 任意 | 块内换行，不分块 | 【官方】[快捷键][ks] |
| ⌫ | 空的列表项 | 变回普通段落 | 【第三方】[Thomas Frank][tfbasic] |
| ⌫ | 空段落 | 删掉空块，光标到上一块末尾 | 【第三方】[CreateDigitalTools][cdt] |
| ⌫ | 有类型的块开头 | 先变成段落，再按才并进上一块 | 【未证实】 |
| ⌫ | 有缩进的块开头 | 先退一层还是先变段落 | 【未证实】 |
| ⌦ | 末尾 | 把下一块并上来 | 【未证实】 |
| ↑ ↓ | 首行、末行 | 到上、下一块，尽量保持横向位置 | 【未证实】 |
| ← → | 开头、末尾 | 到上一块末尾、下一块开头 | 【未证实】 |
| 空格 | 空行开头 | 叫出 AI | 【官方】[2023-02-22][r230222] |

- 方向键能跨不同缩进层级走，更新日志说改得更自然了，没写细则。【官方】[2020-01-14][r200114]
- 方向键走到链接上会打开链接菜单，↩ 打开链接。【官方】[2020-11-19][r201119]

## 转换成（Turn into）

### 怎么触发

| 方式 | 来源 |
|---|---|
| ⋮⋮ → Turn into | 【官方】[写作基础][we] |
| ⌘/ 再打类型名 | 【官方】[快捷键][ks] |
| 块的开头或末尾打 `/turn`，出现可选类型 | 【官方】[快捷键][ks] |
| 连着写：`/turnbullet`、`/turncallout`、`/turnintotoggleh1` | 【官方】[转换教程][turn]、[2021-12-23][r211223] |
| 选中文字，浮动工具条上换类型 | 【官方】[转换教程][turn] |
| ⌘⌥0–9（Win / Linux：Ctrl+⇧+0–9） | 【官方】[快捷键][ks] |
| 已有内容的块，开头打 Markdown 记号 | 【官方】[快捷键][ks] |

### 能转成什么

没查到完整、按顺序排好的官方名单。官方概念页说任何块都能转成别的块，【官方】[什么是块][what]；下面是能单独找到出处的：

| 目标 | ⌘⌥ + 数字 | 来源 |
|---|---|---|
| 正文 | 0 | 【官方】[快捷键][ks] |
| 标题 1 / 2 / 3 | 1 / 2 / 3 | 【官方】[快捷键][ks] |
| 待办 | 4 | 【官方】[快捷键][ks] |
| 无序列表 | 5 | 【官方】[快捷键][ks] |
| 有序列表 | 6 | 【官方】[快捷键][ks] |
| 折叠列表 | 7 | 【官方】[快捷键][ks] |
| 代码 | 8 | 【官方】[快捷键][ks] |
| 页面 | 9 | 【官方】[快捷键][ks] |
| 标题 4 | 没列 | 块本身【官方】[2026-03-26][r260326]；能从转换菜单选【第三方】[MarkdownFormatting][mdf] |
| 折叠标题 1–3 | — | 【官方】[页面排版][fmt] |
| 提示块 | — | 【官方】[转换教程][turn] |
| 同步块 | — | 【官方】[同步块][sync] |
| 2–5 栏 | — | 【官方】[2022-07-20][r220720] |
| 引用 | — | 【第三方】[NoteForms][nf] |
| 公式块 | — | 含行内公式的块能转【官方】[公式][math]；别的块【未证实】 |

- 「转成页面」可以选放在当前页下，还是别处。【第三方】[Thomas Frank][tfblk]

### 内容、下级、颜色怎么办

- 只改类型。新类型用不到的属性留着不显示：勾过的待办转成标题再转回来，还是勾着的。【官方】[数据模型][dm]
- 转成页面，下级变成页面里的内容。【第三方】[Thomas Frank][tfblk]
- 页面转成**普通标题**，里面的内容摊到标题下面，不再是它的下级。【第三方】[Thomas Frank][tfnest]
- 页面转成正文、折叠、同步块，内容仍是下级。【第三方】[Thomas Frank][tfnest]
- 颜色按「只改类型」应当保留。【未证实】
- 带格式的文字转成代码块会不会丢格式。【未证实】

## 颜色

9 种文字色、9 种背景色，另加默认：

| 中文 | 文字色 | 背景色 |
|---|---|---|
| 灰 | `gray` | `gray_background` |
| 棕 | `brown` | `brown_background` |
| 橙 | `orange` | `orange_background` |
| 黄 | `yellow` | `yellow_background` |
| 绿 | `green` | `green_background` |
| 蓝 | `blue` | `blue_background` |
| 紫 | `purple` | `purple_background` |
| 粉 | `pink` | `pink_background` |
| 红 | `red` | `red_background` |

API 名字【官方】[富文本][apirt]，次序取自【官方】[增强 Markdown][emd]。

- API 里每个块、每段文字的颜色都只有**一个值**，文字色和背景色二选一。【官方】[API 块][api] 界面里两种能不能同时用，没查到。
- 整块上色：`/red`；背景：`/blue background`；去掉：`/default`；看全部：`/color`。【官方】[快捷键][ks]
- 整块上色也可以用 ⌘/ 打颜色名，或 ⋮⋮ → Color。【官方】[样式][sty]、[写作基础][we]
- 给几个字上色：选中文字，点工具条的 **A**。【官方】[样式][sty]
- ⌘⇧H 用上次的颜色。【官方】[快捷键][ks]
- 明暗主题下色值略有不同，不能自定义。【第三方】[Thomas Frank][tfwe]
- 父块上背景色，下级会不会一起铺上。【未证实】

## 斜杠菜单

### 分组

| 组 | 内容 |
|---|---|
| 顶部 | 最常用和最近用过的混在一起 |
| 基础 | 正文、页面、待办、标题 1–3、表格、无序、有序、折叠、引用、分割线、页面链接、提示块 |
| 数据库 | 表格、看板、画廊、列表、日历视图 |
| 媒体 | 图片、视频、音频、文件、代码、网页书签 |
| 嵌入 | Google Drive、推文、Gist、地图、Figma、PDF 等 |
| 高级 | 公式、按钮、面包屑、目录 |
| 行内 | 提到人、提到页面、日期或提醒、表情 |

上表【官方】[写作基础][we]。官方说分类和菜单一致，但名单明显旧了（没有标题 4、标签页、折叠标题），组的先后也没说明。另一篇 2026 年的教程写的次序是：基础、行内、媒体、嵌入、数据库、高级。【第三方】[Lazur][laz]

### 行为

- 打 `/` 出现，接着打字筛选。【官方】[快捷键][ks]
- 也能搜动作（`/delete`、`/duplicate`、`/moveto`、`/comment`）和颜色。【官方】[快捷键][ks]；`/comment` 是【第三方】[Thomas Frank][tfblk]
- Esc 关掉菜单，`/` 可以照常当字用。【官方】[快捷键][ks]
- 这个菜单关不掉（没有设置项）。【官方】[写作基础][we]
- 自动收起：打了 4 个对不上的字；或打了空格（在块开头除外）。【官方】[2022-04-14][r220414]
- 在数字中间（如 12/09/1968）不弹。【官方】[2022-04-14][r220414]
- 界面不是英文时，英文命令也认（官方说的是韩文版）。【官方】[2020-08-18][r200818]
- 标题里打 `/` 没有反应。【第三方】[Lazur][laz]
- 在有内容的块里选了一种块：放到下面，还是把当前块转过去。【未证实】
- 在一段话中间打 `/` 再选块，后半段会不会被拆开。【未证实】
- ↑↓ 选、↩ 确认、鼠标悬停也算选中。【未证实】

### 常用命令

全表【官方】，未注明的来自[快捷键][ks]。

| 命令 | 结果 | 命令 | 结果 |
|---|---|---|---|
| `/text` `/plain` | 正文 | `/image` | 图片 |
| `/page` | 新页面 | `/pdf` | PDF |
| `/bullet` | 无序列表 | `/book` | 书签 |
| `/num` | 有序列表 | `/video` `/audio` | 视频、音频 |
| `/todo` | 待办 | `/code` | 代码 |
| `/toggle` | 折叠 | `/file` | 文件 |
| `/quote` | 引用 | `/embed` | 嵌入 |
| `/div` | 分割线 | `/toc` | 目录 |
| `/h1`–`/h3`，`/#`–`/###` | 标题 1–3 | `/bread` | 面包屑 |
| `/link` | 页面链接 | `/button` | 按钮 |
| `/mention` | 提到人或页面 | `/math` `/latex` | 公式块 |
| `/date` `/reminder` | 日期、提醒 | `/equation` | 行内公式 |
| `/emoji` | 表情 | `/tabs` | 标签页（[2026-03-30][r260330]） |
| `/callout` | 提示块（[样式][sty]） | `/col2` `/col3` | 分栏（[2022-07-20][r220720]） |

## 选中文字的浮动工具条

一份第三方课程写的次序，从左到右【第三方】[Thomas Frank][tfwe]：

1. 评论
2. 建议修改
3. 块类型（点了换类型）
4. 粗体、斜体、下划线、删除线
5. 行内代码
6. 公式
7. 链接
8. 文字色和背景色

- 官方能对上的：评论【官方】[评论][com]；颜色在 **A** 里【官方】[样式][sty]；换类型【官方】[转换教程][turn]。
- 后来加的：表情回应 🙂【官方】[评论][com]；AI【官方】[2023-02-22][r230222]；AI 技能【官方】[2026-03-20][r260320]。
- 选中带链接的字，菜单里有「复制链接」。【官方】[2021-01-27][r210127]
- 2026 年底的确切次序没查到。

## 粘贴

### 按剪贴板内容

| 粘贴 | 结果 | 来源 |
|---|---|---|
| Markdown 纯文本 | 变成块：标题、列表、`- [ ]` 待办、`>` **引用**、`---`、链接 | 【第三方】[MarkdownFormatting][mdf] |
| Markdown 删除线 | 粘贴认 `~~字~~`，打字只认 `~字~` | 【第三方】[Markdown Guide][mdg] |
| Markdown 表格 | 说法不一：变成简单表格，或变成带竖线的普通文字 | 前者【第三方】[MarkdownMe][mdme]；后者【第三方】[RichPaste][rich]、[MarkdownFormatting][mdf] |
| Markdown 图片 | 能用 | 【第三方】[Markdown Guide][mdg] |
| Markdown 嵌套列表 | 常被压平 | 【第三方】[RichPaste][rich] |
| 网页、富文本 | 按 HTML 转成块；`<table>` 变成表格，嵌套列表保留 | 【第三方】[RichPaste][rich] |
| Word、邮件、PDF | 常见问题：每行变成一块、列表层级乱 | 【第三方】[JustTextTool][jtt] |
| 图片 | 能直接粘贴 | 【官方】[嵌入与书签][emb] |
| Notion 自己的分栏 | 能复制粘贴 | 【官方】[2021-09-21][r210921] |

- `>` 有两个意思：**打字**是折叠，**粘贴**是引用。【第三方】[MarkdownFormatting][mdf]
- 官方没有写粘贴怎么转换。整篇 Word 官方给的办法是导入 `.docx`，批注、修订、文本框这些带不过来。【官方】[导入][imp]

### 纯文本粘贴 ⌘⇧V

- 去掉格式再粘贴。【第三方】[JustTextTool][jtt]
- Markdown 记号这时会不会转成块，没有可靠来源。【未证实】

### 粘贴网址

| 选项 | 结果 | 来源 |
|---|---|---|
| Paste as mention 提及 | 行内：图标、来源、标题 | 【官方】[链接与反向链接][lnk] |
| Paste as bookmark 书签 | 单独一块：标题、描述、网址 | 【官方】[嵌入与书签][emb] |
| Paste as preview 预览 | 支持的应用才有，整行一块 | 【官方】[嵌入与书签][emb] |
| Create embed 嵌入 | 嵌入网页内容 | 【官方】[2023-03-23][r230323] |
| 普通网址 / Dismiss | 留着网址 | 【第三方】[Thomas Frank][tflink]、[Carly][carly] |

- 菜单文字各来源不一致，应该改过几次。现在的次序没查到。
- 先选中文字再粘贴网址：给这些字加链接，不弹菜单里的块。【官方】[快捷键][ks]（官方只说会变成链接）
- 粘贴 Notion 页面网址：Mention page（行内）或 Link to page（整行）。【官方】[2020-11-19][r201119]
- 复制 Notion 内容再粘贴：可以选 Paste & sync，变成同步块。【官方】[2021-06-29][r210629]
- 粘贴**一块的链接**也能选 Paste and sync。【第三方】[Notion VIP][vip]
- 提及和书签之间，右键可以互换。【第三方】[Thomas Frank][tflink]
- 粘贴 Google 文档的链接，可以选导入。【官方】[导入][imp]

## 撤销和重做

- ⌘Z 撤销，⌘⇧Z 重做；新建、删除、改格式都能撤销。【第三方】[CreateDigitalTools][cdt]
- Windows 上 Ctrl+Y 也能重做。【第三方】[KeyShortcuts][keys]
- 删到废纸篓、用「移动到」之后，底部有小条可以撤销。【官方】[2022-04-14][r220414]、[2022-05-03][r220503]
- 例外：同步块的副本超过 10 份时，删掉原件再撤销，别处的副本不会回来。【官方】[同步块][sync]
- 没查到：连续打字怎么合并成一步；Markdown 自动转换后按一次 ⌘Z 是不是回到原字符；多人编辑时会不会撤掉别人的；关页面后还能不能撤。

## @、[[ 和 +

全表【官方】[快捷键][ks]。

| 打 | 先列出 | 能做什么 |
|---|---|---|
| `@` | 人、页面、日期 | 提到人（会通知）、行内页面链接、日期 |
| `@remind` 加日期 | 提醒 | 到时间通知 |
| `[[` | 已有页面 | 链接页面、建子页面、在别处建页面 |
| `+` | 新建页面 | 同上，次序相反 |
| `:` 加名字 | 表情 | 插入表情 |

- Esc 关掉 @ 菜单，留下 `@`。【官方】[快捷键][ks]
- 页面改名，链接的字跟着改。【官方】[快捷键][ks]
- @ 页面会自动产生反向链接。【官方】[链接与反向链接][lnk]
- 「今天」「明天」过后会变成具体日期。【官方】[评论][com]
- `/link` 是整行一块，被链接的页面会出现在侧栏当前页下面；`@` 不会。【官方】[链接与反向链接][lnk]

## 评论、块链接、移动到

**评论**

- 四个入口：选中文字 → 评论；⋮⋮ → 评论；悬停时的 💬；⌘⇧M（对选中内容或光标处）。【官方】[评论][com]
- 不能一次评论多个块，但可以跨块选文字再评论。【官方】[评论][com]
- 默认显示在右边，也能只显示图标。【官方】[评论][com]

**块链接**

- ⋮⋮ → Copy link to block，或 ⌥⇧L。【官方】[链接与反向链接][lnk]、[2022-10-12][r221012]
- 选中多块时是给每块各复制一个链接。【官方】[2022-02-15][r220215]
- 打开链接会到那一页并高亮那块。【第三方】[Thomas Frank][tfblk]
- ⌘L 复制的是**页面**链接，不是块。【官方】[快捷键][ks]

**移动到**

- ⋮⋮ → Move to、`/moveto` 或 ⌘/。【官方】[写作基础][we]、[快捷键][ks]
- 移完底部提示可以撤销，或去那一页。【官方】[2022-05-03][r220503]
- ⌘⇧P 打开「移动到」。【第三方】[KeyCombiner][kc]，官方现在的快捷键页没有。

## 移动端

| 方面 | 手机上 | 来源 |
|---|---|---|
| 悬停按钮 | 没有，••• 和 ＋ 直接显示 | 【官方】[手机版][mob] |
| 插入 | 键盘上方工具条的 ＋ | 【官方】[写作基础][we] |
| 斜杠 | 官方说没有；有第三方说能打出菜单 | 【官方】[写作基础][we]、【第三方】[CreateDigitalTools][cdt] |
| 工具条 | @、评论、图片、删除、缩进、取消缩进、颜色、复制一份；块链接在 ••• 里 | 【官方】[写作基础][we] |
| 选中多块 | 不行；但能双击选字，再拖着跨块选 | 【官方】[手机版][mob]、[写作基础][we] |
| 分栏 | 手机上并成一栏，左栏在上；平板可以有分栏 | 【官方】[页面排版][fmt] |
| 撤销、重做 | 在右上角 ••• 里 | 【官方】[写作基础][we] |
| Markdown 快捷输入 | 支持 | 【官方】[样式][sty] |
| 平板接键盘 | 转换类型的快捷键能用 | 【官方】[2021-12-23][r211223] |

官方两页对分栏的说法不完全一致：同一页的问答说手机和平板都没有分栏，正文说平板有。【官方】[页面排版][fmt]

## 快捷键总表

没注明的都是【官方】[快捷键][ks]。官方说这些以英文键盘为准。

### 文字

| 作用 | Mac | Windows / Linux |
|---|---|---|
| 粗体 | ⌘B | Ctrl+B |
| 斜体 | ⌘I | Ctrl+I |
| 下划线 | ⌘U | Ctrl+U |
| 删除线 | ⌘⇧S | Ctrl+⇧+S |
| 删除线（另一组，【官方】[2022-09-13][r220913]） | ⌘⇧X | Ctrl+⇧+X |
| 行内代码 | ⌘E | Ctrl+E |
| 行内公式（【官方】[公式][math]） | ⌘⇧E | Ctrl+⇧+E |
| 链接 | ⌘K | Ctrl+K |
| 上次的颜色 | ⌘⇧H | Ctrl+⇧+H |
| 评论 | ⌘⇧M | Ctrl+⇧+M |
| 块内换行 | ⇧↩ | ⇧+Enter |
| 纯文本粘贴（【第三方】[JustTextTool][jtt]） | ⌘⇧V | Ctrl+⇧+V |
| 撤销（【第三方】[KeyShortcuts][keys]、[CreateDigitalTools][cdt]） | ⌘Z | Ctrl+Z |
| 重做（【第三方】同上） | ⌘⇧Z | Ctrl+⇧+Z、Ctrl+Y |

### 块

| 作用 | Mac | Windows / Linux |
|---|---|---|
| 选中当前块 / 取消 | Esc | Esc |
| 选中光标所在的块 | ⌘A | Ctrl+A |
| 扩大选区 | ⇧↑ ⇧↓ | ⇧+↑ ⇧+↓ |
| 选到这一块 | ⇧ 点 | ⇧ 点 |
| 加选、去掉一块 | ⌘⇧ 点 | Alt+⇧ 点 |
| 编辑选中的块 | ↩ | Enter |
| 删除 | ⌫ / ⌦ | Backspace / Delete |
| 复制一份 | ⌘D | Ctrl+D |
| 移动 | ⌘⇧ 方向键 | Ctrl+⇧+方向键 |
| 拖着复制 | ⌥ 拖 | Alt 拖 |
| 动作菜单 | ⌘/ | Ctrl+/ |
| 缩进 / 取消 | Tab / ⇧Tab | Tab / ⇧+Tab |
| 打开、勾选、开合、全屏 | ⌘↩ | Ctrl+Enter |
| 开合所有折叠 | ⌘⌥T | Ctrl+Alt+T |
| 复制块链接（【官方】[2022-10-12][r221012]） | ⌥⇧L | Alt+⇧+L |
| 正文 | ⌘⌥0 | Ctrl+⇧+0 |
| 标题 1 / 2 / 3 | ⌘⌥1 / 2 / 3 | Ctrl+⇧+1 / 2 / 3 |
| 待办 | ⌘⌥4 | Ctrl+⇧+4 |
| 无序列表 | ⌘⌥5 | Ctrl+⇧+5 |
| 有序列表 | ⌘⌥6 | Ctrl+⇧+6 |
| 折叠 | ⌘⌥7 | Ctrl+⇧+7 |
| 代码 | ⌘⌥8 | Ctrl+⇧+8 |
| 页面 | ⌘⌥9 | Ctrl+⇧+9 |

### 页面和窗口

| 作用 | Mac | Windows / Linux |
|---|---|---|
| 页内查找 | ⌘F | Ctrl+F |
| 搜索、跳转（没选中文字时） | ⌘P / ⌘K | Ctrl+P / Ctrl+K |
| 复制页面链接 | ⌘L | Ctrl+L |
| 后退 / 前进 | ⌘[ / ⌘] | Ctrl+[ / Ctrl+] |
| 上一层页面 | ⌘⇧U | Ctrl+⇧+U |
| 新页面 | ⌘N | Ctrl+N |
| 新窗口 | ⌘⇧N | Ctrl+⇧+N |
| 新标签页 / 恢复关掉的 | ⌘T / ⌘⇧T | Ctrl+T / Ctrl+⇧+T |
| 在新标签页打开链接 | ⌘ 点 | Ctrl 点 |
| 在新窗口打开页面 | ⌥⇧ 点 | Alt+⇧ 点 |
| 明暗主题 | ⌘⇧L | Ctrl+⇧+L |
| 放大 / 缩小 | ⌘+ / ⌘- | Ctrl++ / Ctrl+- |
| 缩放回 100%（【官方】[2020-01-14][r200114]） | ⌘0 | Ctrl+0 |
| 开合侧栏（【官方】[2020-04-07][r200407]） | ⌘\ | Ctrl+\ |
| 演示（【官方】[2026-03-26][r260326]，测试中） | ⌘⌥P | Ctrl+Alt+P |

网上有些清单写着 ⇧Esc 选中父块、⌘⌥C 转提示块、⌘\ 清除格式。官方页没有，最后一个还和开合侧栏撞键，这里不收。

## Markdown 快捷输入总表

Mac 和 Windows 一样。没注明的都是【官方】[快捷键][ks]。

**行内**（打完后一个记号就生效）

| 打 | 得到 |
|---|---|
| `**字**` | 粗体 |
| `*字*` | 斜体 |
| `` `字` `` | 行内代码 |
| `~字~` | 删除线（只要一个波浪号） |
| `$$式$$` | 行内公式（【官方】[公式][math]） |

**行首**（新行或已有内容的块开头都行）

| 打 | 得到 |
|---|---|
| `*`、`-`、`+` 加空格 | 无序列表 |
| `1.`、`a.`、`i.` 加空格 | 有序列表 |
| `[]` 加空格 | 待办（两处官方说法不一，另一处没提空格，见[写作基础][we]） |
| `#`、`##`、`###` 加空格 | 标题 1、2、3 |
| `>` 加空格 | **折叠列表**，不是引用 |
| `"` 加空格 | 引用 |
| `｜`（半角竖线）加空格 | 引用（【官方】[2020-09-02][r200902]，现在的快捷键页没列） |
| `---` | 分割线 |
| ```` ``` ```` | 代码块（【第三方】[MarkdownFormatting][mdf]） |
| `####` 加空格 | 标题 4？没查到（【未证实】） |

- 打不出来的：链接 `[字](网址)`、图片、表格；粘贴时链接能转。【第三方】[MarkdownFormatting][mdf]
- 全角记号也认（为中日韩输入做的）。【官方】[2022-10-12][r221012]，没写具体哪些。

## 没查到的

**做之前最该实测的**

1. ↩ 在中间分块时，下级跟哪一半；块有展开的下级时，在末尾按 ↩，新块是下级还是同级。
2. ⌫ 在开头的完整次序：变段落、退一层、并进上一块，谁先谁后；并的时候下级去哪。
3. ⌘A 第一次选文字还是选块；有嵌套时一共几步。
4. ⌥ 点 ＋：上面加块，还是右边加栏。
5. 普通段落、标题、图片按 Tab，各自能不能缩进到上一块下面。
6. 有下级的块转成不收下级的类型（标题、代码），下级怎么办。
7. ⌘⇧↑↓ 能不能穿过父块的边界。
8. ⌘⇧V 时 Markdown 还转不转。
9. 撤销怎么分步。

**界面细节**

- 块菜单、浮动工具条、斜杠菜单现在的确切次序和图标。
- 拖动的判定范围、预览样子、动画时长。
- 颜色的确切色值。
- ↑↓ 跨块时怎样保持横向位置。

**没用上的来源**

- 有几个 GitHub 讨论记录了别的编辑器模仿 Notion 按键的细节，这次抓取被拒绝（403），没有采用。
- 没有实测，也没有读用户的 Notion 内容。

[ks]: https://www.notion.com/help/keyboard-shortcuts
[we]: https://www.notion.com/help/writing-and-editing-basics
[sty]: https://www.notion.com/help/customize-and-style-your-content
[fmt]: https://www.notion.com/help/columns-headings-and-dividers
[emb]: https://www.notion.com/help/embed-and-connect-other-apps
[lnk]: https://www.notion.com/help/create-links-and-backlinks
[com]: https://www.notion.com/help/comments-mentions-and-reminders
[what]: https://www.notion.com/help/what-is-a-block
[imp]: https://www.notion.com/help/import-data-into-notion
[mob]: https://www.notion.com/help/notion-for-mobile
[dup]: https://www.notion.com/help/duplicate-delete-and-restore-content
[sync]: https://www.notion.com/help/synced-blocks
[turn]: https://www.notion.com/help/guides/transforming-content-blocks-in-notion
[math]: https://www.notion.com/help/math-equations
[li]: https://fi.linkedin.com/posts/notionhq_give-shift-tab-a-rest-pressing-return-activity-6976581972617809920-z7en
[dm]: https://www.notion.com/blog/data-model-behind-notion
[api]: https://developers.notion.com/reference/block
[apic]: https://developers.notion.com/reference/patch-block-children
[apirt]: https://developers.notion.com/reference/rich-text
[emd]: https://developers.notion.com/guides/data-apis/enhanced-markdown
[r200114]: https://www.notion.com/releases/2020-01-14
[r200407]: https://www.notion.com/releases/2020-04-07
[r200818]: https://www.notion.com/releases/2020-08-18
[r200902]: https://www.notion.com/releases/2020-09-02
[r201119]: https://www.notion.com/releases/2020-11-19
[r210127]: https://www.notion.com/releases/2021-01-27
[r210513]: https://www.notion.com/releases/2021-05-13
[r210629]: https://www.notion.com/releases/2021-06-29
[r210921]: https://www.notion.com/releases/2021-09-21
[r211102]: https://www.notion.com/releases/2021-11-02
[r211223]: https://www.notion.com/releases/2021-12-23
[r220119]: https://www.notion.com/releases/2022-01-19
[r220208]: https://www.notion.com/releases/2022-02-08
[r220215]: https://www.notion.com/releases/2022-02-15
[r220414]: https://www.notion.com/releases/2022-04-14
[r220503]: https://www.notion.com/releases/2022-05-03
[r220720]: https://www.notion.com/releases/2022-07-20
[r220913]: https://www.notion.com/releases/2022-09-13
[r221012]: https://www.notion.com/releases/2022-10-12
[r230222]: https://www.notion.com/releases/2023-02-22
[r230323]: https://www.notion.com/releases/2023-03-23
[r260320]: https://www.notion.com/releases/2026-03-20
[r260326]: https://www.notion.com/releases/2026-03-26
[r260330]: https://www.notion.com/releases/2026-03-30
[tfpc]: https://thomasjfrank.com/learn-notion/parent-and-child-blocks/
[tfwe]: https://thomasjfrank.com/learn-notion/writing-and-editing-basics/
[tfbasic]: https://thomasjfrank.com/learn-notion/basic-writing-blocks-text-headings-quotes-lists/
[tfblk]: https://thomasjfrank.com/notion-blocks-guide/
[tfcol]: https://thomasjfrank.com/how-to-create-multi-column-layouts-in-notion/
[tfnest]: https://thomasjfrank.com/notion-nested-columns/
[tflink]: https://thomasjfrank.com/learn-notion/external-links-mentions-bookmarks-embeds/
[neers]: https://notioneers.eu/en/insights/how-to-easily-add-a-block-on-top
[spell]: https://spellapp.com/resources/how-to-select-all-in-notion
[pduffy]: https://peterduffy.ie/a45f8d865cb14046baa0ef64b95b142c
[cdt]: https://notionmarkethub.com/notion-keyboard-shortcuts-hidden-features/
[lil]: https://www.lilachbullock.com/how-to-make-columns-in-notion/
[tru]: https://www.trupeer.ai/tutorials/how-to-indent-in-notion
[mdf]: https://markdownformatting.com/notion
[mdg]: https://www.markdownguide.org/tools/notion/
[rich]: https://richtext.app/blog/markdown-to-notion
[jtt]: https://justtexttool.com/blog/fix-copy-paste-formatting-in-notion/
[laz]: https://www.lazur.app/how-to/use-slash-commands-in-notion
[carly]: https://www.usecarly.com/blog/how-to-embed-in-notion/
[vip]: https://www.notion.vip/insights/notion-explained-synced-blocks
[keys]: https://keyshortcuts.net/notion-shortcuts
[apc]: https://altplusctrl.com/shortcuts/notion/convert-to-bullet
[nf]: https://noteforms.com/notion-glossary/quote-block
[mdme]: https://markdownme.com/tools/markdown-to-notion/markdown-table-to-notion
[kc]: https://keycombiner.com/collections/notion/
