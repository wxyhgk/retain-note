# 编辑器

文章中间那块写字的地方：打字、块、公式、表格、代码、图片、复制粘贴、拖动、查找、阅读、长文章、保存。编辑器是 Milkdown / Crepe（`third_party/milkdown` 是它的 fork），RetainNote 自己的部件在 `src/retainnote/editor/`，不认识 RetainNote 的部件在 `packages/editor-kit/`（AI 面板的输入框也用这一份），公式怎么画在 `packages/math/`。

插件的块（化学、计算任务、数据库、小程序、视频、书签、能量图……）见 [plugins.md](plugins.md)；编辑器里的 AI（空行按空格让 AI 写、⌘J、选中文字的「AI 改写」）见 [ai-panel.md](ai-panel.md)。

## 打字和 Markdown 快捷输入

### Markdown 快捷输入
- **怎么用**：行首打 `# `、`## ` 是标题，`- `、`1. ` 是列表，`[] ` 是待办，`> ` 是引用，```` ``` ```` 加空格是代码块，单独一行 `---` 是分割线；空的一页写着「按空格让 AI 写，输入 / 插入块」。
- **代码**：`third_party/milkdown`（Crepe 自带的输入规则）、`packages/editor-kit/blocks/block-keys.ts`（`todoInputRule`）、`src/retainnote/editor/block-key-plugins.ts`
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/editor-input.spec.ts`

### 空的块写着自己是什么
- **怎么用**：空的标题一直淡淡地写着「标题 2」，空的待办写着「待办」，空的引用写着「引用」，光标走开也还在，一眼看出是忘了写的；空的列表项在光标停在上面时写着「列表」；提示块、折叠块、分栏里的空行写着「输入 / 插入块」（按空格让 AI 写只在页面自己的空行里有用，所以只写在那里）。都只是显示，不写进文件，只读的页面不显示。
- **代码**：`src/retainnote/editor/empty-words.ts`（`emptyWords`）；页面空行的那句是 Crepe 的 Placeholder
- **测试**：`tests/e2e/editor-notion.spec.ts`

### 中文输入法下的快捷输入
- **怎么用**：不用切英文：行首打 `》` 是引用，`【】` 是待办，`···`（反引号那个键）加空格是代码块，`、` 打开斜杠菜单，`【【` 是链接到页面。
- **代码**：`src/retainnote/editor/typing-rules.ts`（`fullWidthRules`）、`src/retainnote/editor/slash-search.ts`（`SLASH_TRIGGERS`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/typing-cn.spec.ts`

### 边打边变：粗体、斜体、删除线、代码、破折号、省略号
- **怎么用**：`**粗**`、`*斜*`、`***都***`、`~~删~~`、`` `码` `` 打完收尾的符号就变成样式，后面接着打的字是普通字；`--` 变 —（`C--H`、`--gfn` 这类不变），`...` 变 …；一个 `~` 照样是字。
- **代码**：`packages/editor-kit/typing/smart-typing.ts`、`packages/editor-kit/typing/smart-input.ts`、`src/retainnote/editor/smart-typing.ts`
- **测试**：`tests/e2e/editor-input.spec.ts`、`tests/e2e/syntax.spec.ts`、`packages/editor-kit/test/smart-typing.test.ts`

### 括号和引号自动配对
- **怎么用**：打 `(`、`[`、`{`、`"` 和中文的「『（【《，自动补上另一半，光标在中间；光标所在的一对画成浅色胶囊、右上角有 ⇥，按 Tab 跳出；选中文字再打括号是把它括起来；空的一对里 ⌫ 两个一起删。公式、代码里和输入法正在拼字时不配对。可以在「设置 › 通用 › 编辑」关掉。
- **代码**：`packages/editor-kit/typing/smart-typing.ts`（`autoPairsPlugin`）、`src/retainnote/common/typing-settings.ts`、`src/retainnote/shell/dialogs/EditingSettings.tsx`
- **测试**：`tests/e2e/editor-input.spec.ts`

### 刚变完按 ⌫ 变回原来打的字
- **怎么用**：上面这些自动变化（还有 `# `、`- `、`[] `、`[文字](地址)`、`| 表头 |` 变表格）刚发生时按一下 ⌫，就还原成你打的字，光标在原处。
- **代码**：`packages/editor-kit/typing/smart-typing.ts`（`smartBackspacePlugin`）
- **测试**：`tests/e2e/editor-input.spec.ts`、`packages/editor-kit/test/smart-typing.test.ts`

### 打字时中英文之间自动加空格
- **怎么用**：「设置 › 通用 › 编辑」打开后，汉字和英文字母、数字挨着时自动在中间加一个空格（`用B3LYP算` → `用 B3LYP 算`），⌫ 去掉刚加的空格。默认关着。
- **代码**：`packages/editor-kit/typing/smart-typing.ts`（`autoSpace`）、`src/retainnote/common/typing-settings.ts`
- **测试**：`tests/e2e/editor-input.spec.ts`

### 整页或选中的一段中英文之间加空格
- **怎么用**：页面 ⋯ →「中英文之间加空格」，或 ⌘K `>空格`；选中了一段就只改那一段，否则整页；代码、公式、链接地址不动，⌘Z 一步撤回。
- **代码**：`packages/editor-kit/blocks/cjk-spacing.ts`（`spaceOutCjk`）、`src/retainnote/wiring/pages.ts`、`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/cjk-spacing.spec.ts`、`packages/editor-kit/test/cjk-spacing.test.ts`

### 撤销一步一步来
- **怎么用**：⌘Z 先撤回刚打的字，再撤回自动变成的标题、列表，再撤回 `#` 本身，不会一下全没；斜杠菜单选了一项后 ⌘Z 还原成打的 `/…`。
- **代码**：`src/retainnote/editor/typing-rules.ts`（`ruleStepApart`）
- **测试**：`tests/e2e/typing-cn.spec.ts`、`tests/e2e/formula.spec.ts`

### 链接、行内代码后面接着打是普通字
- **怎么用**：在链接或 `行内代码` 的末尾接着打字（含输入法打的、粘贴的），字落在它外面，不会被并进链接或代码里。
- **代码**：`src/retainnote/editor/block-key-plugins.ts`（`inlineCodeEnds`）
- **测试**：`tests/e2e/link-ends.spec.ts`、`tests/e2e/typing.spec.ts`、`tests/e2e/input-experience.spec.ts`

## 选中文字的工具条和行内样式

### 选中文字的工具条
- **怎么用**：选中一段字，上面弹出一横条（像 Notion）：「AI 改写」、这一块现在是什么（「正文 ⌄」，点开就是能换成的类型）；粗体、斜体、下划线、删除线（⌘⇧S）、行内代码、公式、链接；高亮、颜色、手绘标注；上标、下标、按键；复制（和 ⌘C 一样，点了变「已复制」一会儿）、清除格式。用鼠标拖着选时等松手才出来。
- **代码**：`src/retainnote/editor/retainnote-editor.ts`（Crepe 的 Toolbar 配置）、`src/retainnote/editor/toolbar-order.ts`（按钮的顺序和图标）、`src/retainnote/editor/block-menu.ts`（`buildToolbarTurn`、`buildToolbarCopy`、`buildToolbarClear`、`buildToolbarAsk`）
- **测试**：`tests/e2e/block-menu.spec.ts`、`tests/e2e/editor-notion.spec.ts`、`tests/e2e/typing-cn.spec.ts`、`tests/e2e/ai-answer-copy.spec.ts`

### 下划线、高亮、上标、下标、按键
- **怎么用**：⌘U 下划线、⇧⌘H 高亮（选过颜色以后是再上一次刚用过的那种文字或背景颜色，已经是了就去掉，和 Notion 一样；重新打开页面后又是普通高亮）、⇧⌘. 上标、⇧⌘, 下标，或点工具条；文件里写成 `<u>`、`<mark>`、`<sup>`、`<sub>`、`<kbd>`，打开时照样显示，没改的段落原样写回。按键画成小键帽。Obsidian 的 `==重点==` 也读成高亮，打完 `==重点==` 马上变高亮（刚变完按 ⌫ 变回去），存回去还是 `==重点==`。
- **代码**：`packages/editor-kit/inline-marks.ts`（`buildToolbarMarks`）、`packages/editor-kit/syntax.ts`、`packages/markdown/plugins/remark-inline-marks.mjs`（`pairEquals`）、`packages/editor-kit/typing/smart-input.ts`（`planInlineMarkdown` 的 `==`）
- **测试**：`tests/e2e/inline-marks.spec.ts`、`tests/e2e/editor-touches.spec.ts`、`tests/e2e/ramet-editor.spec.ts`、`packages/markdown/test/inline-marks.test.ts`

### 文字颜色、背景颜色
- **怎么用**：选中文字，工具条上「颜色」（高亮旁边）打开一个面板：文字颜色（默认和九种：灰、棕、橙、黄、绿、蓝、紫、粉、红）、背景颜色（无和同样九种），点一种就上色，再点「默认颜色」「无背景」去掉；清除格式也去掉。整块一起上色：块菜单的「颜色 ›」，旁边展开同样的颜色；或在这一行打 `/红`、`/red`、`/蓝色背景`、`/默认颜色`，空行里选了就是接着打的字的颜色。Markdown 里颜色写在字上，所以空块和整行的底色没有，代码、图片这些块没有这一项。颜色跟着亮色、暗色主题变（照 Notion 的色值，它比原来更淡的几种字色保留原来的，好读）。整块上色也是给块里的每段字包上下面这样的标签，别的字不动，去掉颜色后文件和原来一样。文件里写成 `<span data-color="red" style="color: #d44c47">红字</span>`、`<mark data-color="blue" style="background: #e7f3f8">蓝底</mark>`：GitHub、Typora、Obsidian、博客不认名字也按 `style` 显示浅色主题的颜色。
- **代码**：`packages/editor-kit/color-marks.ts`（`colorToolbarItem`、`setColor`、`colorLine`、`applyLastColor`）、`packages/editor-kit/inline-marks.ts`（`text_color`，高亮的 `color`）、`packages/markdown/plugins/note-colors.mjs`、`packages/ui/global.css`（`--note-<颜色>`、`--note-<颜色>-wash`）；照 Ramet 的 `color-marks.ts`
- **测试**：`tests/e2e/ramet-editor.spec.ts`、`packages/markdown/test/inline-marks.test.ts`、`tests/e2e/editor-notion.spec.ts`

### 清除格式
- **怎么用**：选中后点工具条最后的「清除格式」，去掉粗体、斜体、删除线、代码这些样式，链接留着。
- **代码**：`src/retainnote/editor/block-menu.ts`（`buildToolbarClear`）
- **测试**：`tests/e2e/block-menu.spec.ts`、`tests/e2e/inline-marks.spec.ts`

### 中文旁边的粗体
- **怎么用**：`**公制单位（毫米 mm）**微观` 这种紧挨中文标点、汉字的 `**` 也认成粗体（标准 Markdown 不认，星号会露出来），保存时原样写回；斜体只斜英文字母，汉字不硬斜。
- **代码**：`packages/editor-kit/syntax.ts`（`syntaxPlugins`）
- **测试**：`tests/e2e/syntax.spec.ts`

### 手绘标注
- **怎么用**：选中文字，工具条上的标注按钮打开一个面板：十二种手绘样子（圈出、波浪线、荧光笔、方框、打叉……）和几种颜色，点一种就画在字上，再点同一种去掉；跨粗体和普通字也是一处标注，重新打开页面还在。
- **代码**：`src/retainnote/reading/annotations/`（`annotation-menu.ts`、`annotation-mark.ts`、`annotation-layer.ts`、`remark-annotations.ts`）
- **测试**：`tests/e2e/reading.spec.ts`

## 斜杠菜单

### 打开斜杠菜单、按拼音和英文找
- **怎么用**：行首打 `/`、`、` 或 `／` 打开菜单（句子中间空格或汉字后面打 `/` 也行）；接着打名字、英文（`/code`、`/h2`、`/todo`）、拼音全拼或首字母（`/daima`、`/dm`）筛选；↑↓ 选、↩ 插入，Esc 关掉；每一项占一行：图标、名字、它是做什么的、Markdown 里怎么写。在列表项里用也行。搜不到时菜单不消失，显示「没有找到「…」」（不能选），删字回到搜得到时列表回来；接着打空格、↩ 照常写字，菜单关掉。菜单开着时（包括「没有找到」）Esc 只关菜单，打的 `/…` 和光标都不动，不会变成整块选中。
- **代码**：`src/retainnote/editor/slash-search.ts`、`src/retainnote/editor/retainnote-editor.ts`（Crepe 的 BlockEdit 配置，`slashMenu.emptyText`）；菜单本身在 fork 里：`third_party/milkdown/packages/crepe/src/feature/block-edit/menu/`（`component.tsx`、`index.ts`）
- **测试**：`tests/e2e/slash-menu.spec.ts`、`tests/e2e/slash-menu-empty.spec.ts`、`tests/e2e/editor-notion.spec.ts`、`tests/slash-search.test.ts`、`tests/e2e/block-later.spec.ts`

### 斜杠菜单里能插的块
- **怎么用**：按 Notion 的顺序分组。基本：正文、标题 1–4、无序 / 有序列表、待办、折叠块、页面（新建子页面）、提示块、引用、表格、分割线、链接到页面；AI 写作；媒体：图片、文件（从电脑选任何文件，放进这篇的文件夹）、视频、网页书签、代码、嵌入；数据库；高级：折叠标题 1–4、目录、公式、两栏到五栏、模板，以及没有自己分组的插件块；行内公式。后面是插件自己的分组（化学……见 [plugins.md](plugins.md)）和插件命令，最后是对这一行做的：「创建副本」和各种颜色。
- **代码**：`src/retainnote/editor/block-slash-menu.ts`（`buildBlockSlashMenu`、`buildLineSlashMenu`、`addInlineFormulaItem`、`buildCommandSlashMenu`、`arrangeSlashMenu`）
- **测试**：`tests/e2e/slash-menu.spec.ts`、`tests/e2e/blocks.spec.ts`、`tests/e2e/page-block.spec.ts`、`tests/e2e/templates.spec.ts`

## 块：手柄、菜单、选中、移动

### 块的手柄
- **怎么用**：鼠标放到一块上，左边出现手柄（触屏上点一下块，见「用手指操作块」）；引用里的块、提示块的第一行也有自己的手柄。点手柄（或右键）打开块菜单，按住拖动移动这一块；正在用鼠标选字时不出手柄。手柄左边的 ＋ 在下面加一行并打开斜杠菜单，按住 ⌥（Windows 是 Alt）点加在上面；这一行本来是空的就用这一行，不再多加。鼠标停在两个按钮上会写着它们做什么。
- **代码**：`third_party/milkdown`（Crepe 的 BlockEdit）、`src/retainnote/editor/block-menu.ts`（`blockFeelPlugins`）、`src/retainnote/editor/add-button.ts`（＋ 加在哪、提示文字）、`packages/editor-kit/blocks/block-range.ts`（`selectBlockForHandle`）
- **测试**：`tests/e2e/block-handle.spec.ts`、`tests/e2e/editor-notion.spec.ts`、`tests/e2e/block-drop-more.spec.ts`、`tests/e2e/block-click.spec.ts`

### 块菜单
- **怎么用**　点手柄，或在块上点右键（见「在块上点右键」）。最上面写着这一块是什么（选了几块就写几个块），然后是「转换成 ›」「颜色 ›」：鼠标移上去、点一下，或按 → / ↩，在旁边展开，← 或 Esc 收起来。再往下是这种块自己的：标题有「折叠这一节」「只看这一节」「转成子页面」，表格有「标题列」「行列互换」「按内容定宽」「列宽平均分」，图片有「换一张图」「写图注」「看大图」「下载图片」「恢复原来的宽度」「识别…」，代码块有「运行」「另存为文件」；都有的：复制块（⌘C）、创建副本（⌘D）、移到…（另一页，见「把块移到另一页」）、上移、下移、删除；最后是「AI 改写…」。「转换成」只列这一块真的能变成的，单独一行的链接能转成视频或书签。每项有图标，写着快捷键，键盘也能操作。打开时整块选中，光标本来就在这一块里也一样。
- **代码**：`src/retainnote/editor/block-menu.ts`（`buildBlockMenu`、`selectMenuBlock`）、`src/retainnote/editor/block-submenus.ts`（旁边展开的两张单子）、`packages/editor-kit/blocks/block-actions.ts`（`blockActionItems`）
- **测试**：`tests/e2e/block-menu.spec.ts`、`tests/e2e/editor-notion.spec.ts`

### 在块上点右键
- **怎么用**：在一块上点右键，指针旁边打开它的块菜单，和点手柄一样；选中了几块时是这几块的。光标在哪一块，按 ⇧F10 打开那一块的。这些地方还是系统自己的菜单（拷贝、查询这类）：选中的文字、网址链接、图片、图注这类输入框；指向别的页面的链接是「打开、在旁边打开」那张菜单，数据库、分子画面照它们自己的。别处要系统菜单（比如改拼写），按住 ⇧ 再点右键。触屏上长按照旧是选字。 桌面版的系统菜单（拷贝、粘贴、拼写建议、复制图片、打开链接）在 `tools/retainnote-electron/src/text-menu.ts`，测试 `text-menu.test.ts`。
- **代码**：`src/retainnote/editor/block-context-menu.ts`、`packages/editor-kit/blocks/block-range-drag.ts`（选中几块时的右键）
- **测试**：`tests/e2e/block-context-menu.spec.ts`、`tests/e2e/block-copy-menu.spec.ts`

### 复制块到剪贴板
- **怎么用**　打开块菜单，点「复制块」或按 Ctrl+C（Mac 用 ⌘C）。多选时一起复制。复制嵌套列表项会带上它的子项，省略父项和同级的其他项。化学、代码、组件等块也能从菜单复制源码。粘贴到纯文本框得到 Markdown，粘贴回笔记时保留结构和附件来源。只需几个字时直接选中文字再复制。想在原处多放一份，用「创建副本」。
- **代码**　`src/retainnote/editor/block-menu.ts`、`src/retainnote/editor/paste-files.ts`、`src/retainnote/editor/move-blocks.ts`
- **测试**　`tests/e2e/block-copy-menu.spec.ts`、`tests/e2e/block-clipboard.spec.ts`

### 转换成别的块
- **怎么用**：直接按 ⌥⌘0 到 ⌥⌘8（Windows 是 Ctrl+Shift+0 到 8，和 Notion 一样）：正文、标题 1–3、待办、无序列表、有序列表、折叠块、代码，光标留在原来的字上，提示块、折叠块、分栏里只转光标所在的那一行；块菜单或工具条的「转换成」：正文、标题 1–4、无序 / 有序列表、待办、引用、代码、提示块、折叠块、分栏；选中几块一起转（比如变成一个列表，或每块一栏），列表里只转那一项。
- **代码**：`packages/editor-kit/blocks/block-actions.ts`（`planTurn`、`turnKey`）、`src/retainnote/editor/turn-keys.ts`、`packages/editor-kit/blocks/containers.ts`
- **测试**：`tests/e2e/editor-notion.spec.ts`、`tests/e2e/block-menu.spec.ts`、`packages/editor-kit/test/block-actions.test.ts`

### 整块选中
- **怎么用**：Esc 选中光标所在的块；从页面左边留白拖出框选几块；⇧↑ / ⇧↓ 先选到行首行尾、再扩成整块、继续多选；⇧点另一块选到那里；在一块里拖进另一块也变成整块选中；拖着贴到底边自动滚动。Esc 或 ↩ 回到写字。
- **代码**：`packages/editor-kit/blocks/block-range.ts`、`packages/editor-kit/blocks/block-range-drag.ts`（`blockRangePlugin`）、`packages/editor-kit/blocks/block-keys.ts`（`growIntoBlocks`）
- **测试**：`tests/e2e/block-keys.spec.ts`、`tests/e2e/block-click.spec.ts`、`tests/e2e/block-drag-inside.spec.ts`、`tests/e2e/block-select-inside.spec.ts`、`packages/editor-kit/test/block-range.test.ts`

### 对选中的块：删除、复制、接着打字
- **怎么用**：选中的块按 ⌫ 删除，右键菜单一起复制、删除、转换；不小心打了一个字，它写在选中的块后面，块不丢；按 Tab、⇧Tab 焦点留在编辑器里。
- **代码**：`packages/editor-kit/blocks/block-range.ts`（`blockRangeKey`）、`src/retainnote/editor/block-key-plugins.ts`（`keepTab`）
- **测试**：`tests/e2e/block-selected.spec.ts`

### ⌘A 先选这一块，再选全部
- **怎么用**：⌘A 第一下选中这一块的文字，第二下把全部块选中（在分栏里先选这一栏的块，再选整个分栏，然后才是全部；之后 ⌫ 清空整篇）。
- **代码**：`packages/editor-kit/blocks/block-keys.ts`（`selectTextblock`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/block-edges.spec.ts`

### 上下移动、创建副本、复制整块
- **怎么用**：⌘⇧↑ / ⌘⇧↓ 把块（或选中的几块）上移下移，到了列表、折叠块、提示块的边上就移到外面；⌘D 在下面放一份副本；列表项挨着同一种列表时并成一个；什么都没选时 ⌘C / ⌘X 复制或剪切光标所在的整块。
- **代码**：`packages/editor-kit/blocks/block-keys.ts`（`moveBlocks`、`duplicateBlocks`）、`packages/editor-kit/blocks/join-lists.ts`（`joinListsPlugin`）、`src/retainnote/editor/block-key-plugins.ts`（`wholeBlockIfNothing`）
- **测试**：`tests/e2e/writing-blocks.spec.ts`（每种块逐项试，结果见[写文章的操作表](../writing/README.md)）、`packages/editor-kit/test/join-lists.test.ts`、`tests/e2e/block-keys.spec.ts`、`tests/e2e/block-later.spec.ts`、`packages/editor-kit/test/block-keys.test.ts`

### 拖动块
- **怎么用**：拖手柄移动，选中的几块按住其中任何一块一起拖走；中间一条线显示放在哪；拖到另一块的左右边缘就并排成分栏，按住 ⌥ 是复制；贴近底边自动滚动；放下后光标在它末尾，不留高亮。有序列表的项拖出去还带着编号，段落不会被放进表格的行之间。
- **代码**：`packages/editor-kit/blocks/block-range-drag.ts`、`packages/editor-kit/blocks/columns-block.ts`、`src/retainnote/editor/block-key-plugins.ts`（`dropCaret`）
- **测试**：`tests/e2e/block-drag.spec.ts`、`tests/e2e/block-drop.spec.ts`、`tests/e2e/block-drop-more.spec.ts`

### 拖到列表项上：前面、后面、下一级
- **怎么用**：拖块（手柄、选中的几块、触屏长按都一样）经过列表项那一行时，那一行分三份：上三分之一放在这一项前面，下三分之一放在它后面（连同它下面的子项），中间三分之一放进它下面一级，那条线往里缩进一格、左头有个圆点。段落、列表项、整个列表进来都成为列表项（放进下一级时排在它子列表的最前面，没有子列表就按这个列表的种类新建一个）；图片、代码、标题这类块只能放进中间，成为这一项自己的块（文件里是 `- 说明\n\n  ![](…)`），拖到前后三分之一照旧由编辑器自己的线决定（放在列表外面）。⌥ 是复制；一次放下一步撤销；拖到页面块、页面树还是移到那一页。
- **代码**：`packages/editor-kit/blocks/list-drop.ts`（`listDropPlugin`、`listDropAt`、`listDropStep`）；照 Ramet 的 `list-drag.ts`
- **测试**：`tests/e2e/list-drag.spec.ts`、`tests/e2e/touch.spec.ts`、`packages/editor-kit/test/list-drop.test.ts`

### 把块移到另一页
- **怎么用**：拖手柄（或选中的几块）到本页的页面块中间，或拖到左栏页面树里的一页上，这些块就挪到那一页的末尾；落点的页面块、那一行会框起来。块菜单的「移到…」用搜索框选页面，不用拖。提示条「已移到《某页》」上点「撤销」两边都回到原样。块里的公式、代码、表格、提示块、嵌套列表原样带过去；它们用到的图片和文件（`img/`、`assets/`）复制到那一页的文件夹，重名但内容不同的另起名字，链接跟着改，原页的文件留着。页面块不能移进它自己那一页或那一页下面的页；移走的是本页的子页面块时，那个子页面在页面树里跟着挪到新的页面下面。数据库页面不接收块。那一页开在另一个窗口里（实时协同开着也一样）会跟着变。拖到页面块的上下边缘还是普通的移动。
- **代码**：`src/retainnote/editor/move-blocks.ts`（`holdBlocks`、`takeOut`、`putBack`、`pageBlockDropPlugins`）、`src/retainnote/wiring/move-blocks.ts`（`createBlockMoves`）、`src/retainnote/common/block-drop.ts`、`src/retainnote/pages/tree/PageTree.tsx`；照 Ramet 的 `page-drop.ts` 改写
- **测试**：`tests/e2e/move-blocks.spec.ts`、`tests/move-blocks.test.ts`

### 用手指操作块（iPad、手机）
- **怎么用**：触屏上（没有悬停、手指点）点一下块，手柄出现在它左边，比鼠标用的大（至少 40px），手机上只有拖动的那一格（＋ 用 `/` 代替）。点手柄打开块菜单；按住手柄约半秒、块浮起来后拖动，和鼠标拖一样：中间一条线显示放在哪，拖到本页的页面块或左栏页面树的一页上就移到那一页（「把块移到另一页」），贴近上下边自动滚动；按住前手指先动了算滚动，不算拖。表格点一个格子，行、列的把手就出来。标题左边的折叠箭头在触屏上让给手柄（折起来的还显示），用块菜单的「折叠这一节」。iPad 接了鼠标、触控板时照旧用浏览器自己的拖动。
- **代码**：`src/retainnote/editor/touch-handles.ts`（`touchHandlePlugins`：长按后用手指的 pointer 事件造出 dragstart / dragover / drop / dragend，交给原来的拖放；`tableTaps`）、`src/retainnote/common/touch-gestures.ts`、`src/retainnote/page/touch.css`；照 Ramet 的 `block-touch.ts` 改写
- **测试**：`tests/e2e/touch.spec.ts`、`tests/touch.test.ts`

### 块边上的 ⌫ ↩ ↑↓
- **怎么用**：每种块逐键的结果见[块边上的按键](../writing/keys.md)。代码、公式、子页面、文件后面按 ⌫ 不会把字并进去；标题开头 ⌫ 一下变正文；引用开头 ⌫ 把第一行移出来；引用中间的空行 ↩ 不拆成两个引用；↑↓ 经过公式、图片、折叠块、代码块时一步步走（进代码块停在差不多的列；化学块、计算块这类整块画出来的只整块选中，不打开）；第一行按 ↑ 到标题；点最后一块下面接着写一行（最后是图片、代码块、公式、数据库、嵌入这些块时也行；最后已经是空行就进那一行，不再加；不写就不改文件，和 Ramet 的 `blank-click.ts` 一样）；写到底部时光标下面留着空。
- **代码**：`packages/editor-kit/blocks/block-edges.ts`（`blockEdgePlugin`）、`packages/editor-kit/blocks/line-nesting.ts`（Tab、⇧Tab、待办的 ↩ 和 ⌘↩）、`packages/editor-kit/blocks/toggle-block.ts`、`packages/editor-kit/blocks/block-keys.ts`、`src/retainnote/editor/retainnote-editor.ts`（`scrollMargin`）
- **测试**：`tests/e2e/writing-keys.spec.ts`、`tests/e2e/block-edges.spec.ts`、`tests/e2e/block-later.spec.ts`、`tests/e2e/block-keys.spec.ts`、`tests/e2e/editor-caret.spec.ts`、`tests/e2e/ramet-nav.spec.ts`（最后是各种块）

## 标题、列表、引用、提示块、折叠块、分栏

### 块之间的距离
- **怎么用**：不用设置。上一段最后一行到下一段第一行 16px，标题下面也是 16px，一、二、三级标题上面 40、36、32px；列表一项一步 30px（嵌套的、紧接着的另一种列表也一样），列表后面的段落隔 16px；列表、待办、折叠块的文字都从同一条竖线（缩进 30px）开始；引用的竖线和字一样高，离字 22px；一行的提示块高 66px；提示块、代码块、表格、分割线上下一样宽。提示块、折叠块、分栏里面用同一套距离。五、六级标题不比四级大。只是样子，不写进文件。
- **代码**：`src/retainnote/page/retainnote-page.css`（`.crepe-host .milkdown .ProseMirror` 开头的那几条）
- **依据**：2026-12 在一个公开的 notion.site 页面上量过（段落 24px 行高、块高 40px，标题 30 / 24 / 20px），再照 Notion 桌面版核对了数值；分享给访客的页面用同一份样式
- **测试**：`tests/e2e/editor-notion.spec.ts`

### 标题
- **怎么用**：`#` 到 `####` 或斜杠菜单，标题行首再打 `# ` 就换成那一级；标题里 ⇧↩ 和 ↩ 一样开下一行（标题里不换行）；开头 ⌫ 变回正文。标题有和博客一样的 id，链接能跳到它。
- **代码**：`src/retainnote/editor/block-key-plugins.ts`、`packages/editor-kit/blocks/block-edges.ts`、`src/retainnote/editor/retainnote-editor.ts`（`withHeadingIds`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/block-edges.spec.ts`

### 折叠标题下面的一节
- **怎么用**：鼠标放到标题上，左边出现三角，点它折起标题下面到下一个同级标题为止的内容，再点展开；块菜单里也有。折叠只是看的方式，不写进文章，重新打开还折着（记在这个浏览器里）；⌘F 找到折起来的内容会自动展开。
- **代码**：`packages/editor-kit/blocks/heading-fold.ts`、`src/retainnote/pages/heading-folds.ts`
- **测试**：`tests/e2e/heading-fold.spec.ts`

### 折叠标题
- **怎么用**：斜杠菜单（高级）或「转换成」里的「折叠标题 1–4」：三角一直在标题那一行，点它或在标题里按 ⌘↩ 收起、展开下面这一节；提示块、分栏、折叠块里也行。手柄、⌘D、⌘⇧↑↓、剪切、删除、移到… 都带着整节走，⌘⇧↑↓ 越过旁边的整节，不会把别人的正文收进来；颜色和转成别的标题只管标题这一行。转成「标题」就变回普通标题，和折叠块可以互转；⌥⌘T 连它一起全部收起、展开。展开还是收起只记在本机，不改文件。
- **文件里**：普通标题上面紧挨着一行 `<!-- toggle -->`，管到下一个同级或更高的标题（或所在那一块的末尾）。目录、链接、搜索、标题编号和别的 Markdown 软件看到的还是普通标题。博客上是 `<details class="toggle-heading">`，一开始收着，不用脚本。
- **代码**：`packages/markdown/plugins/remark-toggle-headings.mjs`（读写）、`rehype-toggle-headings.mjs`（博客）、`packages/editor-kit/blocks/toggle-heading.ts`、`heading-fold.ts`、`heading-sections.ts`（`endWithSections`、`besideSection`）
- **测试**：`tests/e2e/toggle-headings.spec.ts`、`packages/markdown/test/toggle-headings.test.ts`、`packages/editor-kit/test/toggle-heading.test.ts`、`packages/document/test/toggle-headings.test.ts`

### 只看这一节
- **怎么用**：标题的块菜单「只看这一节」，页面只显示这个标题和它下面的内容，上面一条横栏或 Esc 回到整篇。
- **代码**：`packages/editor-kit/blocks/heading-fold.ts`、`src/retainnote/editor/block-menu.ts`
- **测试**：`tests/e2e/heading-fold.spec.ts`

### 标题编号
- **怎么用**：页面 ⋯ →「标题编号」，标题前面显示 1、1.1 这样的编号，从用到的最高一级开始数；文章里只记一个 `numbered: true`，标题文字不变。
- **代码**：`packages/editor-kit/blocks/heading-numbers.ts`（`showHeadingNumbers`）、`src/retainnote/wiring/pages.ts`
- **测试**：`tests/e2e/heading-fold.spec.ts`

### 把一节转成子页面
- **怎么用**：标题的块菜单「转成子页面」，这一节变成这篇下面的一个新页面，原处留一行指向它的链接；页面树里右键「并入上级页面…」能把它放回来。
- **代码**：`src/retainnote/editor/split-section.ts`（`headingSection`）、`src/retainnote/wiring/pages.ts`
- **测试**：`tests/e2e/split-page.spec.ts`、`tests/split-section.test.ts`

### 列表和待办
- **怎么用**：符号按层换（实心圆、空心圆、方块；1. a. i.），文件里仍是 `-` 和数字。Tab / ⇧Tab 缩进、取消缩进（⌘[ ⌘] 在列表里也是）；空的一项按 ↩ 结束列表，嵌套的退一级；有下级的一项末尾 ↩ 加第一个下级；待办 ⌘↩ 勾上或取消，勾好的末尾 ↩ 新项没勾；行首打 `1. `、`- `、`# ` 只把这一项转过去；行首 ⌫ 变回普通一行（嵌套的退一级）；⇧↩ 在一项里换行。`[] `、`[x] `、`【】` 变待办，勾上时框弹一下、勾从左画出来（系统设了「减少动态效果」就不动）。新加的列表项写得紧凑，博客上不会变松。
- **代码**：`packages/editor-kit/blocks/block-keys.ts`（`unlistAtStart`、`todoInputRule`）、`src/retainnote/editor/list-marks.ts`、`packages/editor-kit/blocks/touches.ts`（`taskCheckSpring`）、`src/retainnote/editor/block-key-plugins.ts`（`tightListItems`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/block-marks.spec.ts`、`tests/e2e/editor-touches.spec.ts`

### 引用
- **怎么用**：`> ` 或 `》` 开始；开头 ⌫ 把这一行移出引用；中间的空行 ↩ 是引用里新的一行。
- **代码**：`src/retainnote/editor/typing-rules.ts`、`packages/editor-kit/blocks/block-edges.ts`
- **测试**：`tests/e2e/block-edges.spec.ts`

### 提示块
- **怎么用**：斜杠菜单「提示块」或「转换成」，一个按种类上色、带图标的框。点图标打开菜单：换种类（GitHub 的说明、提示、重要、警告、小心，和 Obsidian 的摘要、信息、待办、成功、问题、失败、危险、缺陷、示例、引述）、「添加标题」、折叠（不折叠 / 默认展开 / 默认收起，写进文件）。标题在框顶上直接改，↩ 进正文；标题只到标记那一行为止，下一行起是正文。有标题、正文还空着的只显示标题那一条，点它（标题、图标、箭头以外的地方）或在标题里按 ↩ 就进正文写。能折叠的右边有箭头，点了收起、展开：只记在这台设备的浏览器里（按文章、提示块的种类和标题），不改文件；文件里只写「能不能折、一开始收着还是开着」。文件里写成 `> [!TIP]`、`> [!faq]- 标题`（Obsidian 的写法：`+` 默认展开、`-` 默认收起），GitHub 的写法原样不动；Obsidian 的别名（hint、attention、summary、tldr、check、done、help、faq、fail、missing、error、cite）和不认识的词也认（不认识的画成说明），写回时词照原样。博客上一样：标题在第一行，能折叠的是 `<details>`，`-` 的一开始收着。
- **自选图标和底色**：同一个菜单里「换图标…」（和页面图标是同一个表情选择器）、「去掉图标」、「用类型的图标」，底色从九种里选，虚线那格是跟着类型；选底色时菜单不关，可以一个个试。没有图标的，指着或写着它时右上角出一个小笑脸，点它开菜单。换类型就换成那种类型的样子，自选的不留。只用键盘：光标在提示块里按 ⇧F10，选「提示块的图标和底色…」，方向键在菜单里走。共享页的访客能选底色、去掉图标，不能从表情里选。
- **自选的写在文件里**：标记下面一行注释，`> <!-- callout: icon 🧪, color blue -->`，两项可以只有一项，不要图标是 `icon none`；没自选的不写，旧文章一字不变。注释在引用里面，移动、复制、AI 按块改都跟着走；别的软件不显示它，照样是那个种类的提示块。AI 整块重写同一种类的提示块时没带这行，会自动留下。
- **代码**：`packages/editor-kit/blocks/callout-block.ts`（`CalloutView`、`openCalloutMenu`、`calloutFolds`、`foldCallouts`、`wrapInCallout`）、`packages/markdown/callouts/callouts.mjs`（`takeCallout`、`readCalloutLook`、`groupCallouts`、`writeCallout`）、`src/retainnote/pages/header/IconPicker.tsx`（`pickIcon`）、`packages/markdown/plugins/remark-callouts.mjs`（博客）、`src/retainnote/pages/heading-folds.ts`（记住折叠）；照 Ramet 的 `callout.ts`、`fold-state.ts`
- **测试**：`tests/e2e/callouts.spec.ts`、`tests/e2e/blocks.spec.ts`、`tests/e2e/block-menu.spec.ts`、`packages/markdown/test/callouts.test.ts`

### 折叠块
- **怎么用**：斜杠菜单「折叠块」。标题是一行正文，照样用快捷键、工具栏、打字规则：加粗、斜体、删除线、代码、链接、行内公式、高亮、颜色、上下标；`# `、`- `、`> ` 这些在标题里只是字，不变成别的块。图片、文献引用放不进标题，粘贴来的块放到标题下面。点左边的实心三角或在标题里按 ⌘↩ 收起、展开，⌥⌘T 全部展开或收起；标题里 ↩ 进到里面写，收着时在下面加一个新的；标题开头 ⌫ 变回正文，格式留着；转换成别的块时标题是第一行。
- **记住展开还是收起**：只记在这台设备的浏览器里（按文章、标题的字和第几个，和折叠标题、提示块一起），重开页面还是上次的样子；点三角不改文件，也不影响博客。文件里的 `open` 只说博客上一开始是不是展开。标题改了字，记着的就对不上，下次是展开的。
- **文件里**：`<details>` 加 `<summary>`。`<summary>` 那一行是 HTML，里面的 Markdown 多数软件不认，所以格式写成 `<strong>`、`<em>`、`<del>`、`<code>`、`<a href>`、`<br>`、`<mark>`、`<u>`、`<sup>`、`<sub>`、`<kbd>`；公式写成 `<code class="language-math math-inline">E=mc^2</code>`：博客画成公式，别的软件显示成代码样子的 TeX。没改过的标题一个字不动（`<b>` 还是 `<b>`）；标题里有别的标签或属性（`<h3>`、`<img>`、`class=…`）的，整块仍是 HTML，原样保留；没有标题的也原样写回。
- **代码**：`packages/editor-kit/blocks/toggle-block.ts`（`toggle_title`、`shapeToggles`、`foldedToggles`、`foldToggles`、`wrapInToggle`）、`packages/document/toggle-title.ts`（标题的 HTML 读和写）、`packages/document/html-blocks.ts`（`groupToggles`）、`src/retainnote/pages/heading-folds.ts`（记住折叠）
- **测试**：`tests/e2e/toggles.spec.ts`、`tests/e2e/blocks.spec.ts`、`tests/e2e/block-later.spec.ts`、`tests/e2e/collab.spec.ts`、`packages/document/test/toggle-title.test.ts`、`packages/editor-kit/test/toggle-block.test.ts`

### 分栏
- **怎么用**：斜杠菜单「两栏」到「五栏」（`/col4` 也行），或把一块拖到另一块的左右边缘，或选中几块「转换成 › 分栏」，每块一栏（列表的每一项算一块；超过五块时分成五栏，按原来的顺序尽量平均；只选一块时它在左边，右边空一栏接着写；栏里的块不再转分栏）；拖中缝改宽度，接近一半一半时吸过去并显示 `50% · 50%`；鼠标移上去，右上角有「⋮⋮」和「＋」：「＋」加一栏；「⋮⋮」是整个分栏的手柄，拖它移动，点它打开菜单（副本、上移、下移、删除，「取消分栏」把里面的块按顺序放回正文）。整个分栏拖到别的分栏上时放在它上面或下面，不放进栏里。空的一栏按 ⌫ 去掉，选中一栏的全部块删除或剪切也去掉这一栏，只剩一栏时内容回到正文。手机宽度（640px 以下）一栏接一栏往下排，和博客一样。文件里是 `<div class="columns">` 包着 Markdown。
- **代码**：`packages/editor-kit/blocks/columns-block.ts`（`insertColumns`、`columnsAround`、`columnBlocks`）、`packages/editor-kit/blocks/touches.ts`（`snapSplit`）
- **测试**：`tests/e2e/columns.spec.ts`、`tests/e2e/editor-touches.spec.ts`、`packages/editor-kit/test/columns.test.ts`

## 公式

### 行内公式
- **怎么用**：打 `$` 自带收尾的 `$`，公式照样画在行里，源码在下面浮着的一条里写，那一行不动；打收尾的 `$`、Tab 或回车离开，点公式再打开；想打美元符号按 Esc 去掉收尾的那个（`$5`）；公式后面按 ⌫ 是打开它的源码，不是删掉。⌘⇧E 或斜杠菜单「行内公式」在光标处新建一个（选中了字就把字变成公式）。
- **代码**：`packages/editor-kit/math/inline-math.ts`、`packages/editor-kit/math/inline/`（`keys.ts`、`capsule.ts`、`typing.ts`）
- **测试**：`tests/e2e/math-capsule.spec.ts`、`tests/e2e/formula.spec.ts`、`tests/e2e/slash-menu.spec.ts`、`packages/editor-kit/test/inline-math.test.ts`、`packages/editor-kit/test/math-capsule.test.ts`

### 独立公式（公式块）
- **怎么用**：空行打 `$$` 回车得到空的公式块；一行打完 `$$ x $$` 变成公式，回车到下面新的一段；刚变完按 ⌫ 或 Esc 还原成那一行字。写的时候公式在上、源码在下连成一张卡片，在源码末尾回车两次、Tab 或打 `$$` 离开；方向键经过公式时停在它上面，↩ 打开。
- **代码**：`packages/editor-kit/math/display-math.ts`、`packages/editor-kit/math/display-fence.ts`、`packages/editor-kit/math/source-popup.ts`、`packages/editor-kit/math/formula-block.ts`
- **测试**：`tests/e2e/math-capsule.spec.ts`、`tests/e2e/formula.spec.ts`、`tests/e2e/block-edges.spec.ts`

### 边写边画、写错了怎么显示
- **怎么用**：公式写到哪画到哪；写错时留着上一次画好的样子，源码条的边变红，停手一秒才说哪里错。正在写的公式像 MathLive：光标画在公式里，光标所在的一层有浅底，空位是虚线方框。
- **代码**：`packages/editor-kit/math/formula-typing.ts`、`packages/editor-kit/math/formula-marks.ts`
- **测试**：`tests/e2e/formula.spec.ts`、`tests/e2e/math-capsule.spec.ts`、`packages/editor-kit/test/formula-typing.test.ts`

### LaTeX 命令补全和括号配对
- **怎么用**：在公式源码里打 `\fr` 弹出补全，选 `\frac{}{}`，光标在第一个空里，Tab 跳到下一个 `{}`、没有了就离开；`{` 自带 `}`，空的 `{}` 里 ⌫ 一起删；Esc 只关补全列表。文章自己的宏也在补全里。
- **代码**：`packages/editor-kit/math/latex-assist.ts`、`packages/editor-kit/math/latex-completion-menu.ts`
- **测试**：`tests/e2e/formula.spec.ts`、`tests/e2e/math-capsule.spec.ts`、`packages/editor-kit/test/latex-assist.test.ts`

### 公式编号和引用
- **怎么用**：只给自己写了 `\tag{…}` 的公式编号，不自动编；`\label{…}` 起名，`\eqref{…}`、`\ref{…}` 显示那个编号，和博客上一样。
- **代码**：`packages/editor-kit/math/equation-numbers.ts`、`packages/math/equations.mjs`
- **测试**：`tests/e2e/formula.spec.ts`、`packages/math/test/equations.test.ts`

### 宏、化学式、`\text{}` 里的中文
- **怎么用**：网站自带的宏（`\dd`、`\expval`……）和页面属性 `macros:` 里自定义的命令都能用；`\ce{H2O}` 画化学式（mhchem）；`\text{}` 里可以写中文。
- **代码**：`packages/math/macros.mjs`、`packages/math/render.ts`（`renderMathHtml`、`useMacros`）、`packages/math/katex-options.mjs`
- **测试**：`tests/e2e/formula.spec.ts`、`packages/math/test/macros.test.ts`、`packages/math/test/render.test.ts`

### `\( \)` 和 `\[ \]` 写法
- **怎么用**：`\(…\)`、`\[…\]` 也当公式显示（AI 常这样写）；没改过的段落保存时原样保留这种写法，`$$` 紧贴公式写的也能认出来。
- **代码**：`packages/editor-kit/math/math-brackets.ts`、`packages/math/plugins/remark-math-brackets.mjs`
- **测试**：`tests/e2e/formula.spec.ts`、`packages/math/test/math-brackets.test.ts`

### 太长的公式自动断行
- **怎么用**：比版面宽的独立公式不左右滑动：一串等式在关系符号处换行、等号对齐，长加减式在 `+`、`−` 处换行；还放不下就缩小，最多到 60%，再长才滑动。文章里的 LaTeX 不变。
- **代码**：`packages/math/line-breaks.mjs`（`breakIntoLines`）、`packages/math/browser/fit-formulas.ts`（`keepFormulasFitted`）
- **测试**：`tests/e2e/long-formulas.spec.ts`、`tests/e2e/formula-layers.spec.ts`、`packages/math/test/line-breaks.test.ts`

## 表格

### 新建表格
- **怎么用**：斜杠菜单「表格」；或者一行打 `| 表头 | 表头 |` 按 ↩，变成表格，光标在第一个空格子里（刚变完 ⌫ 还原）。
- **代码**：`packages/editor-kit/typing/pipe-table.ts`、`third_party/milkdown`（Crepe 的 Table）
- **测试**：`tests/e2e/editor-input.spec.ts`

### 在格子里写
- **怎么用**：点格子光标就在点的地方，不会把原来的字整格替换；↩ 或 ⇧↩ 在格子里换行（存成 `<br>`），Tab / ⇧Tab 换格（最后一格按 Tab 加一行，光标在新行第一格），⌘↩ 离开表格在下面接着写。↑↓ 走到上下的格子、走进走出表格都停在差不多的横坐标（`packages/editor-kit/blocks/table-arrows.ts`）。
- **代码**：`packages/editor-kit/blocks/table-breaks.ts`（`tableCellBreaks`）、`src/retainnote/editor/retainnote-editor.ts`（`tableKeymap`）、`packages/editor-kit/blocks/table-grow.ts`（`tabAtLastCell`）
- **测试**：`tests/e2e/table-lines.spec.ts`

### 行、列的把手和整张表的操作
- **怎么用**：鼠标放到格子上，行左边、列上边各有小把手，点一下选中这一行 / 列并打开一张带字的菜单：上方 / 下方插入行、左侧 / 右侧插入列、左中右对齐、底色、删除；按住拖动换位置（列宽、底色跟着走，在表格左边的空白里松手也算）；两行两列之间的「+」也能插。整张表的块菜单有「行列互换」「按内容定宽」，定过列宽的表还有「列宽平均分」（回到和正文一样宽、各列平分）。
- **代码**：`third_party/milkdown`（Crepe 的 Table）、`src/retainnote/editor/note-crepe.ts`（按钮的文字和图标）、`src/retainnote/editor/table-menus.ts`（菜单留在窗口里、底色、拖到空白也能放下）、`packages/editor-kit/blocks/table-actions.ts`、`packages/editor-kit/blocks/table-widths.ts`（`columnsKept`：列宽跟着列走）
- **测试**：`tests/e2e/table-lines.spec.ts`、`tests/e2e/links-tables.spec.ts`、`tests/e2e/table-shape.spec.ts`

### 行、列的底色
- **怎么用**：点行或列的把手，菜单里「底色」一排：无、浅灰、中灰、深灰。行的盖过列的；挪行挪列、行列互换都跟着走，插进来的格子随所在的行列。记在表格前一行看不见的注释里（`<!-- tableshades: row 3 dark, column 1 light -->`，从 1 数，表头是第 1 行），表格本身还是普通的竖线表格，别的软件里只是没有底色；手写表头那一行（`row 1`）也认，菜单里没有它。
- **代码**：`packages/editor-kit/blocks/table-shades.ts`（`tableShadesSyntax` 读写，`tableShadesShown` 显示）、`src/retainnote/editor/table-menus.ts`、`src/retainnote/design.css`（`--retainnote-shade-…`）
- **测试**：`tests/e2e/table-shape.spec.ts`、`packages/editor-kit/test/table-shades.test.ts`

### 标题列
- **怎么用**：表格的块菜单「标题列」，第一列加粗、和标题行同一个底色，再点一次取消。跟着表格走：换到最前面的那一列就是标题列。
- **文件里**：表格前面一行 `<!-- tablehead: column -->`（在底色、列宽的注释之前），表格还是普通 Markdown 表格；博客上每行第一格是 `<th scope="row">`。
- **代码**：`packages/markdown/plugins/remark-table-head-column.mjs`、`packages/editor-kit/blocks/table-head-column.ts`、`table-shades.ts`（画出来）
- **测试**：`packages/markdown/test/table-head-column.test.ts`、`tests/e2e/table-shape.spec.ts`

### 从表格边上加行、加列
- **怎么用**：表格底边、右边各有一条细的「+」条（鼠标在表格上时淡淡地出现，触屏上一直在、手指够得着）。点一下加一行 / 一列；按住往外拖加好几行 / 列，拖的时候虚线格子画出要加的、指针旁写着「5 行 × 3 列」，松手才改，一步撤销；往回拖收掉末尾的空行 / 空列，有字的不收（表头、第一行、第一列总留着）。右下角的小「+」两样一起：点一下加一行一列，斜着拖加减多行多列，也是一步撤销。新列和旁边那列一样对齐；加到每列不到 120px 时表格改成定宽（写进 `<!-- colwidths -->`），伸出正文横着滑，并滑到新加的列。
- **代码**：`packages/editor-kit/blocks/table-grow.ts`（`tableGrowBars`、`growRows`、`growCols`、`growTable`、`shrinkableRows`、`shrinkableCols`）、`packages/editor-kit/blocks/table-edges.ts`（`tableEdgePlugins`）；照 Ramet 的 `table-grow.ts`、`table-ops.ts`、`table-nav.ts`
- **测试**：`tests/e2e/tables-code.spec.ts`、`tests/e2e/table-shape.spec.ts`、`packages/editor-kit/test/table-grow.test.ts`

### 宽表格伸出正文
- **怎么用**：比正文宽的表格（拖过列宽、列加多了），左右滑动的那一层伸到编辑区两边，表格左边还和正文对齐；滑动时格子滑进两边的空白，不在正文边上截断，滑到头表格右边和正文右边对齐。窄的表格不变。左栏、右栏开着关着、窗口变宽变窄、手机上都跟着编辑区。只有文章最外层的表格这样，列表、引用、提示块里的在自己的宽度里滑。
- **代码**：`packages/editor-kit/blocks/table-edges.ts`（`TableEdges`：量出 `--bleed-l`、`--bleed-r`）、`packages/editor-kit/blocks/blocks.css`（`.is-bleeding`）；照 Ramet 的 `bleed.ts`、`table-scroll.ts`
- **测试**：`tests/e2e/tables-code.spec.ts`

### 拖动列宽
- **怎么用**：鼠标移到两列之间的竖线上拖，改左边那列的宽；接近下一列的宽度时吸过去并显示 `50% · 50%`；双击竖线，左边那列按最长的格子定宽（最多和正文一样宽，再长就折行），别的列不动；宽度记在表格前一行看不见的注释里（`<!-- colwidths: … -->`），删掉注释就回到平分。
- **代码**：`third_party/milkdown`（preset-gfm 的 table）、`packages/editor-kit/blocks/touches.ts`（`tableColumnSnap`）、`packages/editor-kit/blocks/table-widths.ts`（`fitColumns`）
- **测试**：`tests/e2e/links-tables.spec.ts`、`tests/e2e/table-shape.spec.ts`、`tests/e2e/editor-touches.spec.ts`

### 往表格里粘贴几格
- **怎么用**：从表格、电子表格或几列文字复制一块，贴进表格的某一格，从这一格起一格格替换，表格不会被拆开或变大。从自己的表格里复制的格子连粗体、链接、公式一起贴；带图片或文件的格子、从别处来的，只贴文字。
- **代码**：`src/retainnote/editor/smart-paste.ts`（`clipboardCells`、`ownCells`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/e2e/table-shape.spec.ts`

## 代码块

### 代码块
- **怎么用**：代码 14px，亮色和暗色各有一套配色（和 AI 面板里的代码一样，对比度都够读）；```` ``` ````、`···` 或斜杠菜单「代码」；左上角选语言（可搜），右上角复制（按钮会弹一下）；点代码块的任何地方（顶栏、行号、两边）光标都进到代码里。↑↓ 进出代码块停在差不多的列。
- **代码**：`third_party/milkdown`（Crepe 的 CodeMirror）、`src/retainnote/editor/code-theme.ts`、`src/retainnote/editor/code-block-clicks.ts`、`src/retainnote/editor/editor-touches.ts`（`popCopyButtons`）
- **测试**：`tests/e2e/editor-notion.spec.ts`、`tests/e2e/code-block-box.spec.ts`、`tests/e2e/block-later.spec.ts`、`tests/e2e/editor-touches.spec.ts`

### 长行换行
- **怎么用**：代码块右上角「复制」左边的「换行」：打开后长行折到下一行，不再左右滑动，再点关掉（只读的页面上只改这一眼，不写回）。存在 Markdown 里是围栏那一行语言后面的 `wrap`（```` ```python wrap ````，和 `title=`、`open` 一样），别的 Markdown 软件只把第一个词当语言，照常显示；没写语言的代码块记成 `text wrap`。博客上也折行。
- **代码**：`src/retainnote/editor/code-wrap.ts`（`codeWrapPlugin`、`codeWrapToggle`、`wrapAttrs`）、`packages/markdown/code-files/highlight.mjs`（`parseFenceMeta` 的 `wrap`、`withFenceFlag`）、`packages/markdown/plugins/remark-code-files.mjs`；照 Ramet 的 `code-view.ts`
- **测试**：`tests/e2e/tables-code.spec.ts`、`packages/markdown/test/code-wrap.test.ts`

### 缩进跟着代码走
- **怎么用**：代码块里 Tab / ⇧Tab 按这段代码已经用的缩进来（四个空格写的 Python 就是四个），还没有缩进时按语言定。
- **代码**：`src/retainnote/editor/code-indent.ts`（`codeIndentByContent`）
- **测试**：`tests/e2e/typing.spec.ts`、`tests/code-indent.test.ts`

### 代码块和 Mermaid 图的图注
- **怎么用**：块菜单里点「写图注」，块下面出来一行，直接打字；回车、Esc 或 ↓ 到下面接着写，↑ 选中这一块；清空就没有了。分子、能量图这些有自己标题的块不带图注
- **文件里**：写在围栏那一行，```` ```python caption="收敛曲线" ````；别的软件只认第一个词是语言，照样显示代码。没写语言的块会补上 `text`。博客上也显示在块下面
- **代码**：`src/retainnote/editor/code-captions.ts`（`codeCaptions`、`writeCaption`）、`packages/markdown/code-files/captions.mjs`、`packages/markdown/plugins/remark-code-captions.mjs`
- **测试**：`packages/markdown/test/code-captions.test.ts`、`tests/e2e/code-captions.spec.ts`

### 代码块显示文章里的文件、另存为文件
- **怎么用**：代码块里只写一行 `@file ./assets/opt.py`，就显示那个文件的内容（行号、可折叠，`lines=`、`title=` 选显示哪几行和标题，VASP 的 INCAR 这类按博客的方式上色），「编辑」打开文件改。普通代码块的块菜单「另存为文件」把内容存进 `assets/`，原处换成 `@file`。
- **代码**：`src/retainnote/editor/code-files.ts`（`codeFilePreview`、`saveCodeBlockAsFile`）
- **测试**：`tests/e2e/code-files.spec.ts`

## 图片和文件

### 插入图片
- **怎么用**：斜杠菜单「图片」选文件，或把图片粘贴、拖进文章；图片存进这一页的 `img/`，放在段落后面（不会把一句话拆开）；拖进来时先占好位置、弹进来，图注接着就能打。
- **代码**：`src/retainnote/editor/file-drop.ts`（`articleFileDrop`、`replaceSlashImageItem`）、`src/retainnote/editor/figure-block.ts`
- **测试**：`tests/e2e/editor-files.spec.ts`、`tests/e2e/editor-touches.spec.ts`

### 图片的工具：对齐、图注、宽度、换图、看大图
- **怎么用**：单独一行的图片是一张图：鼠标移上去右上角有靠左、居中、靠右、裁剪、写图注、看大图（Esc 关；选中图片按空格、双击图片也行）、下载，⋯ 打开块菜单（换一张图、替代文字、恢复原来的宽度、复制、删除……）；手机上只留对齐和 ⋯；两边竖条拖着改宽度（拖着时 Esc 不改），写成 `{width=60% align=left}`，博客上也按这个宽度和左右放；有图注的按「图 1、图 2」编号；SVG 也能显示。没碰过的图原样保存。
- **代码**：`src/retainnote/editor/figure-block.ts`（`figurePlugins`）、`packages/markdown/figures/figures.mjs`
- **测试**：`tests/e2e/figures.spec.ts`、`tests/e2e/figure-tools.spec.ts`、`tests/e2e/files.spec.ts`

### 裁剪图片
- **怎么用**：图片工具条（手机上在 ⋯ 里）的「裁剪」，在原位拖四边四角、拖框挪位置；按 Tab 走到每条边，方向键 1 像素、⇧ 方向键 10 像素；↩ 或「完成」确认，Esc 或「取消」不改。再点「裁剪」从原图接着调，「还原」加「完成」、或 ⋯ 里的「恢复原图」回到整张。裁过的图，原图和以前裁的几版只留在本机：RetainNote 的「提交」不带它们（裁之前已经提交过的，git 历史里还有）。
- **怎么存**：裁好的另存成 `img/<原名>-crop.png`（格式跟原图），原图不动；正文写成 `![图注](./img/a-crop.png){original="./img/a.png" crop=x,y,宽,高}`（原图的像素），所以博客和别的软件看到的就是裁好的。原图算作用到的文件：文件检查不列成没用到，改名、复制到别的页时跟着走。
- **不能裁的不显示按钮**：SVG、GIF、网上的图（先「把网络图片存到本页」）、找不到的图；会动的 PNG、WebP 点了会说明。重新裁过几次，前几次的图留在 `img/`（给 ⌘Z 用），文件检查里能清。
- **代码**：`src/retainnote/editor/figure-crop.ts`、`crop-box.ts`、`figure-block.ts`（`crop`）
- **测试**：`tests/e2e/figure-crop.spec.ts`、`tests/crop-box.test.ts`、`packages/markdown/test/figures.test.ts`

### 图片的替代文字
- **怎么用**：⋯ 里的「替代文字」，写图里是什么，↩ 或点别处保存，Esc 不改，清空就去掉。没写时用图注。
- **怎么存**：方括号里仍是图注，替代文字写在后面：`![图注](./img/a.png){alt="一条先升后降的曲线"}`（和 Pandoc 一样）；博客上图片的 `alt` 用它。
- **代码**：`figure-block.ts`（`editAlt`）、`packages/markdown/plugins/remark-figures.mjs`
- **测试**：`tests/e2e/figure-crop.spec.ts`、`packages/markdown/test/figures.test.ts`

### 把文件拖进文章
- **怎么用**：从 Finder、右栏「文件」或资料库把文件拖进来，拖的时候显示一条虚线说放在哪、旁边一张小卡片；脚本、数据、PDF 成为链接，Word / PPT / Excel 成为卡片，CSV、Excel 的第一张表变成表格，结构文件成为化学块（见 [plugins.md](plugins.md)）；从「文件」栏拖来的不重新上传。
- **代码**：`src/retainnote/editor/file-drop.ts`、`src/retainnote/editor/editor-touches.ts`、`src/retainnote/files/dropped-files.ts`
- **测试**：`tests/e2e/editor-files.spec.ts`、`tests/e2e/office.spec.ts`、`tests/e2e/editor-touches.spec.ts`

### 文件卡片和句子里的文件链接
- **怎么用**：单独一行的文件链接显示成卡片：类型图标、名字（太长用 … 收尾，悬停看全名）、是什么、多大，⋯ 里有打开、用默认程序打开、在 Finder 中显示、历史版本、复制路径；写在句子里的前面带一个类型小图标。Word、PowerPoint、Excel 的卡片还显示文件开头。Markdown 里都是普通链接。
- **代码**：`src/retainnote/editor/article-links.ts`（文件卡片的装饰）、`src/retainnote/editor/office-card-block.ts`（`officeCardPlugins`）
- **测试**：`tests/e2e/file-cards.spec.ts`、`tests/e2e/figure-tools.spec.ts`、`tests/e2e/office.spec.ts`

### PDF 直接在页面里看
- **怎么用**：贴入、拖入、上传的 PDF 先是文件卡片；指着它点右上角的眼睛，或在块菜单里选「直接看 PDF」，就在名字下面打开，再点「只显示文件名」收回，⌘Z 一步撤销。平时滚轮滚的是正文，点「点击操作」才能在里面翻页、跳页、缩放、搜索，点别处退出；拖底边和两角改大小，右上角有全屏，用默认程序打开在 ⋯ 里。滚到附近才读文件。
- **怎么存**：仍是一行普通链接，标题里记怎么显示：`[论文](./assets/paper.pdf "view=inline height=640 width=80%")`；别的软件里照样点得开。没有这个标题的链接（旧文章）还是卡片，一个字不改。
- **博客**：卡片下面嵌出 PDF；手机、平板和打印时只有卡片。共享页的访客看到的是链接。
- **限制**：用浏览器自带的 PDF 查看器，样子由浏览器定。手机、平板、没有查看器的浏览器，以及找不到、空的、不是 PDF、超过 100 MB 的文件，会说明原因，链接还在。别的网站的 PDF（`.pdf` 结尾，或 arXiv）要那个网站允许别的页面读才显示，博客上只给链接。
- **代码**：`src/retainnote/editor/pdf-view.ts`、`packages/markdown/files/pdf-view.mjs`、`packages/markdown/plugins/remark-office-cards.mjs`
- **测试**：`tests/e2e/pdf-view.spec.ts`、`packages/markdown/test/pdf-view.test.ts`

### 点文件链接打开
- **怎么用**：单击在 RetainNote 里打开（脚本、文本能改，⌘S 存回文件；PDF、图片、表格、Office 预览），⌘ 单击用默认程序打开，⌥ 单击在 Finder 中显示；每种点法打开成什么在「设置 › 通用 › 更多 › 打开文件」里改。⇧ 单击照旧是选字。
- **代码**：`src/retainnote/editor/file-links.ts`（`openFileLinks`）、`src/retainnote/files/file-open.ts`
- **测试**：`tests/e2e/file-editor.spec.ts`

### 把网络图片存到本页
- **怎么用**：页面里有网上的图片时，页面 ⋯（或 ⌘K `>网络图片`）里有「把网络图片存到本页」：每张下载到 `img/`、链接改成本地的；下载不到的保留原网址，⌘Z 一步撤回。
- **代码**：`src/retainnote/editor/web-pictures.ts`、`src/retainnote/wiring/pages.ts`
- **测试**：`tests/e2e/web-pictures.spec.ts`

## 链接、引用文献、@

### `[[` 链接到另一页
- **怎么用**：打 `[[` 或 `【【`（或斜杠菜单「链接到页面」）弹出找页面的框（什么都没打时先列「最近打开」），选一篇插入它的链接；打一个还没有的标题就新建一个子页面；`页面名#` 列出那页的标题，链到某个标题，只打 `#` 是这一页的标题；不选了两个括号照样留着。
- **代码**：`src/retainnote/editor/article-links.ts`（`linkArticleAt`）
- **测试**：`tests/e2e/blocks.spec.ts`、`tests/e2e/link-glance.spec.ts`、`tests/e2e/split-page.spec.ts`

### 页面链接显示成页面
- **怎么用**：一行只有一个指向别的页面的链接时，显示成一个页面（图标、标题跟着那页改名），点它打开；句子里的页面链接前面带页面图标。斜杠菜单「页面」新建子页面并放这样一行。
- **代码**：`src/retainnote/editor/article-links.ts`（`insertPage`、`articleLinkPlugins`）、`src/retainnote/editor/page-line.ts`
- **测试**：`tests/e2e/page-block.spec.ts`、`tests/e2e/blocks.spec.ts`

### 点链接、链接的小卡片
- **怎么用**：点一下链接就打开：网址在浏览器里，文章链接在这里，链到标题的滚到那个标题并闪一下。鼠标停在链接上，下面出现它的地址，点地址也是打开；旁边有复制、「编辑」（改地址）、取消链接（只去掉链接，字留着）。
- **代码**：`src/retainnote/editor/article-links.ts`、`src/retainnote/editor/retainnote-editor.ts`（Crepe 的 LinkTooltip 配置）、`src/retainnote/editor/link-card.ts`
- **测试**：`tests/e2e/links-tables.spec.ts`、`tests/e2e/link-glance.spec.ts`

### 页面链接的预览
- **怎么用**：鼠标指着指向别的页面的链接停一下，上面出来一张小卡片：那页的标题和开头几行（公式照样画），链到标题的是那个标题下面的字；鼠标离开就没了。
- **代码**：`src/retainnote/editor/link-preview.ts`
- **测试**：`tests/e2e/link-glance.spec.ts`

### 加链接：⌘K 和 `[文字](地址)`
- **怎么用**：选中文字按 ⌘K 给它加链接（没选中时 ⌘K 是找页面）；直接打 `[文字](地址)` 也变成链接。
- **代码**：`src/retainnote/editor/block-key-plugins.ts`、`packages/editor-kit/blocks/block-keys.ts`（`linkInputRule`）
- **测试**：`tests/e2e/block-keys.spec.ts`、`tests/e2e/typing.spec.ts`

### 粘贴网址
- **怎么用**：网址粘在选中的文字上，文字变成链接；单独粘贴是一个链接；博客文章的地址变成以文章标题为字的链接。空的一行里单独粘一个网址，下面弹出小菜单（视频播放器、嵌入、网页书签、提及、保持链接，见 [plugins.md](plugins.md)），↩ 选、Esc 或接着打字保持链接；单独一行的链接在块菜单「转换成」里也能变。
- **代码**：`src/retainnote/editor/smart-paste.ts`（`ownArticlePath`）、`src/retainnote/editor/link-embeds.ts`
- **测试**：`tests/e2e/paste.spec.ts`、`tests/e2e/link-embeds.spec.ts`

### 引用文献 `[@…]`
- **怎么用**：打 `[@` 选一篇文献，插入 `[@becke1993]`；显示成博客上的编号 `[1]`、`[2,3]`，悬停看是哪篇；整段打完或粘贴的引用也认。文献来自这一页的文献库（`assets/refs.bib`）。
- **代码**：`src/retainnote/editor/citations.ts`（`citationPlugins`）
- **测试**：`tests/e2e/citations.spec.ts`

### `@` 插入文件、页面、日期
- **怎么用**：句子里打 `@`，什么都没打时先列「最近打开」的页面，再列这篇的文件，再列页面，打字筛选，也能找资料库里的文件（复制进这篇再链接）；打 `今天`、`mt`、`yesterday` 这类还给出日期，插入成 `2026-11-22`。Esc 不插，`@` 照样留着；邮箱里的 `@` 不弹。
- **代码**：`src/retainnote/editor/article-links.ts`（`mentionAt`）、`src/retainnote/editor/mention-dates.ts`、`src/retainnote/shell/dialogs/QuickFindDialog.tsx`
- **测试**：`tests/e2e/mention.spec.ts`、`tests/e2e/editor-input.spec.ts`、`tests/mention-dates.test.ts`

## 复制和粘贴

### 复制到 Word：公式是能编辑的公式
- **怎么用**：选中一段 ⌘C，贴到 Word 里公式是 Word 自己的公式（MathML），行内的还在句子里，公式块单独一段；贴到纯文本的地方还是 `$…$`；用到 `macros:` 的已经展开；贴回 RetainNote 还是原来的公式。
- **代码**：`packages/editor-kit/math/formula-copy.ts`（`formulaCopyPlugins`）、`packages/editor-kit/clipboard/serializer.ts`、`packages/math/mathml.ts`（`formulaMathml`）
- **测试**：`tests/e2e/formula-copy.spec.ts`、`packages/math/test/mathml.test.ts`

### 粘贴网页、AI 回答里的公式
- **怎么用**：从 ChatGPT 这类 AI 回答、维基百科、用 KaTeX / MathJax 画公式的网页复制，公式还原成 `$…$`、`$$…$$` 和公式块；贴进来的公式块不自动打开，光标在它后面接着写。
- **代码**：`packages/editor-kit/math/formula-paste.ts`（`formulasAsText`）、`packages/editor-kit/math/inline/paste.ts`、`packages/editor-kit/blocks/caret-past-pasted.ts`
- **测试**：`tests/e2e/paste.spec.ts`、`tests/e2e/typing-cn.spec.ts`、`tests/e2e/block-paste.spec.ts`

### 粘贴 Markdown、VS Code 里的代码
- **怎么用**：聊天软件当网页格式复制出来、其实是 Markdown 的内容，和纯文本的 Markdown，都按 Markdown 变成块；从 VS Code 复制的 Markdown 按 Markdown 读，复制的代码变成一个带语言的代码块；网页上复制的代码保留语言。贴在空行上就替换那一行。
- **代码**：`packages/editor-kit/text-paste.ts`、`src/retainnote/editor/smart-paste.ts`、`third_party/milkdown/packages/plugins/plugin-clipboard/src/index.ts`
- **测试**：`tests/e2e/paste.spec.ts`、`tests/e2e/block-paste.spec.ts`、`tests/e2e/typing-cn.spec.ts`

### 粘贴 Word 的列表
- **怎么用**：从 Word 复制的编号、项目符号列表贴进来还是列表，层级也在，编号不变成字。
- **代码**：`packages/editor-kit/word-paste.ts`（`wordListsAsLists`）
- **测试**：`tests/e2e/block-paste.spec.ts`

### 几列文字粘成表格
- **怎么用**：从终端或表格软件复制、用 Tab 隔开的几列文字，贴进来变成表格，第一行是表头。贴进来的最后一块是表格（几列文字、网页或 Excel 的表格）或代码块时，光标在它下面单独的一行里（后面紧跟着空行就用它，否则新起一行，像 Google Docs、Notion 那样；不会接到下一段前面），接着打字不会打进最后一格，再贴一张表也不会盖掉它；文章和 AI 输入框一样。往已有表格的格子里贴照旧（见「往表格里粘贴几格」）。
- **代码**：`packages/editor-kit/text-paste.ts`、`src/retainnote/editor/smart-paste.ts`、`packages/editor-kit/blocks/caret-past-pasted.ts`（`caretPastPastedBlocks`）
- **测试**：`tests/e2e/paste.spec.ts`、`tests/e2e/block-paste.spec.ts`、`tests/e2e/editor-caret.spec.ts`

### 在页面之间复制块，文件跟着走
- **怎么用**：从一页复制的块（PDF 卡片、图片、结构块的 `@file`、能量图连着的 `@./assets/` 输出、本机视频和封面）贴到另一页，用到的文件一起复制到那一页的 `img/`、`assets/`；那边有同名不同内容的就另起名（`paper-1.pdf`）、链接跟着改，内容一样的就用那一个。右栏只读文章里复制的也一样；AI 回答里显示的本机图片贴进文章，图片放进这一页的 `img/`。
- **代码**：`src/retainnote/editor/paste-files.ts`（`pasteFilesPlugin`、`filesInSlice`）、`packages/editor-kit/clipboard/copied.ts`
- **测试**：`tests/e2e/paste-files.spec.ts`、`tests/e2e/block-clipboard.spec.ts`

### 块复制、贴回来原样（RetainNote 自己的剪贴板格式）
- **怎么用**：在文章、右栏只读文章、AI 回答里复制，剪贴板上除了纯文本（Markdown）和网页格式，还有 RetainNote 自己的一份（从哪一页来、Markdown、编辑器里原样的块、用到的文件），同一份也藏在网页格式里，RetainNote.app（WebKit）只留标准格式时也读得到。贴回文章是原样的块（计算块换一个新 id，不和原来那个共用结果）；贴进 AI 输入框按 Markdown 读，代码带着语言。用手柄、Esc、⇧↓ 选中的块（能量图、计算块、交互模块这类画出来的也一样）⌘C 复制的就是它们。整块复制到纯文本的地方是它的 Markdown（标题带 `##`、分子带 ```` ```smiles ```` 围栏、文件卡片带地址），块里选几个字还是字；表格选几格是 TSV。
- **代码**：`packages/editor-kit/clipboard/copied.ts`（`writeCopied`、`readCopied`）、`src/retainnote/editor/paste-files.ts`、`src/retainnote/ai/panel/Transcript.tsx`（`copied`）、`src/retainnote/ai/panel/prompt-editor.ts`（`pasteCopied`）、`packages/editor-kit/blocks/block-range-drag.ts`（`copyPastEditor`）、`third_party/milkdown`（plugin-clipboard 的 `clipboardTextSerializer`）
- **测试**：`tests/e2e/block-clipboard.spec.ts`、`tests/e2e/block-clipboard-webkit.spec.ts`、`packages/editor-kit/test/clipboard.test.ts`

### 复制到别的软件：分子、能量图是图片加源码
- **怎么用**：化学块、能量图复制到 Word、网页、邮件，是画出来的图，后面跟着源码；书签、在线视频是链接；图片给能取到的地址；公式是 MathML（见上）。纯文本那份是 Markdown（```` ```smiles ```` 这类围栏）。贴回 RetainNote 不会多出一张图。
- **代码**：`packages/editor-kit/clipboard/serializer.ts`（`clipboardSerializer`）、`packages/editor-kit/clipboard/blocks.ts`（`pictureOf`，插件的 `clipboard.html`）
- **测试**：`tests/e2e/block-clipboard.spec.ts`

### 粘贴到哪里变成什么
- **怎么用**：
  | 贴到 | 变成 |
  |---|---|
  | 空行 | 这一行换成贴进来的块；最后是画出来的块（分子）时光标在它下面一行 |
  | 段落中间 | 只有段落接进这一行；开头、末尾的标题、代码、公式、画出来的块保持是块，这一行在它们前后断开，后半句不会跑进公式 |
  | 列表项、引用、提示块、折叠块里 | 块放在里面，容器不拆 |
  | 列表的空项里，贴标题、代码、公式这类块 | 空项换成它，列表从这里分成两段 |
  | 另一页，贴的是剪切来的子页面块 | 那个子页面在页面树里也挪到这一页下面；复制来的不挪 |
  | 表格格子 | 压成一行字放进这一格，表格不拆：分子是行内代码（插件给的那一行字，能量图是标题）、公式块是 `$…$`、图片（截图也是）是行内图片、几段用换行连；格子或表格复制来的照旧一格格替换 |
  | 标题里 | 一段字插进标题；几块就放到标题下面，标题保持完整 |
  | 代码块里 | 贴进源码；整块代码复制来的只要它的代码，不带围栏 |
  | 公式块的源码里 | 贴进 TeX；整块公式复制来的只要 TeX，不带 `$$` |
  | AI 输入框 | 按 Markdown 读：分子画出来，别的插件块是它的围栏；长的变成附件 |
- **代码**：`packages/editor-kit/clipboard/fit.ts`（`placePasted`、`blocksAsLine`、`closeWholeEnds`、`unwrapLoneColumn`）、`packages/editor-kit/clipboard/plugins.ts`（`pasteFitPlugins`、代码和公式源码里的粘贴）、`packages/editor-kit/text-paste.ts`（`blocksInPlace`）
- **测试**：`tests/e2e/block-clipboard.spec.ts`（「the rules of where a paste goes」一条规则一个）、`tests/e2e/writing-blocks.spec.ts`、`tests/e2e/writing-pages.spec.ts`、`packages/editor-kit/test/clipboard.test.ts`

## 查找和目录

### ⌘F 在这一篇里查找替换
- **怎么用**：右上角出查找栏，找到的标灰、当前一处深一点，↩ / ⇧↩ 下一处上一处，「Aa」区分大小写；下面「替换」「全部替换」（⌘Z 能撤销）；代码、公式里能找到但不能替换；折叠起来的内容找到时自动展开；Esc 关掉。长文章还没画出来的部分画出来后也能找到。
- **代码**：`src/retainnote/editor/find-in-article.ts`（`findPlugins`）、`src/retainnote/wiring/keys.ts`
- **测试**：`tests/e2e/find-replace.spec.ts`、`tests/e2e/editor-find-safety.spec.ts`、`tests/e2e/heading-fold.spec.ts`、`tests/find-in-article.test.ts`

### ⌘⇧F 在全部页面里查找替换
- **怎么用**：⌘⇧F、⌘K `>查找替换` 或查找栏的「⋯」：先列出每篇里的每一处（第几行、前后的字、换成什么），取消勾选不想换的，再「替换勾选的 N 处」；每篇改之前存一份历史版本；默认不碰代码、公式、链接地址和页面属性。
- **代码**：`src/retainnote/shell/dialogs/ReplaceDialog.tsx`、`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/find-replace.spec.ts`

### 右边的目录
- **怎么用**：编辑器右边一列小横线，每条是一个标题，当前的深一点，鼠标放上去显示标题，点一下跳过去；跟着编辑更新；书签也列在这里。
- **代码**：`src/retainnote/pages/outline.ts`、`src/retainnote/pages/OutlineTree.tsx`
- **测试**：`tests/e2e/outline-drag.spec.ts`、`tests/e2e/long-article-webkit.spec.ts`

### 页面里的目录（`[TOC]`）
- **怎么用**：斜杠菜单「目录」（`/toc`、`/mulu`），或在文件里单独一行写 `[TOC]`：在那里列出这一页的标题（折叠块、分栏里的也算），按级缩进，跟着编辑更新；点一条跳到那个标题（折起来的一节先打开）。存成 `[TOC]`，Typora、GitLab 这些也认；不认的地方就是 `[TOC]` 几个字。和右边的目录不同，它在正文里，放在作者想放的地方。特别长的「书」只列出编辑器里已经放进来的那一段的标题。
- **代码**：`packages/editor-kit/blocks/toc-block.ts`（`tocPlugins`、`insertToc`、`remarkToc`）、`src/retainnote/editor/block-slash-menu.ts`；照 Ramet 的 `toc.ts`
- **测试**：`tests/e2e/ramet-editor.spec.ts`、`packages/editor-kit/test/toc.test.ts`

### 在目录里拖标题
- **怎么用**：在目录里拖一个标题，它下面的一节跟着搬走；拖到两个标题之间放在那一级，拖到一个标题上变成它下面一级；目录里的菜单能把标题升一级、降一级。每次一步就能 ⌘Z 撤回。
- **代码**：`src/retainnote/pages/OutlineTree.tsx`、`packages/editor-kit/blocks/heading-sections.ts`（`moveSection`、`planOutlineDrop`）
- **测试**：`tests/e2e/outline-drag.spec.ts`、`packages/editor-kit/test/heading-sections.test.ts`

## 阅读

### 书签
- **怎么用**：鼠标放到一块上，右边空白里有个空心书签，点它（或 ⇧⌘D）给这一块加书签，再点去掉；⌃⌘↑ / ⌃⌘↓ 跳到上一个、下一个；书签列在目录里，点了滑过去并闪一下；⌘K「搜索书签…」列出所有页面的书签。书签不写进文章，前面改了字也跟着这一块。
- **代码**：`src/retainnote/reading/bookmarks.ts`、`src/retainnote/reading/bookmark-list.ts`、`src/retainnote/reading/bookmark-model.ts`、`src/retainnote/wiring/reading.ts`
- **测试**：`tests/e2e/reading.spec.ts`、`tests/reading.test.ts`

### 专注模式
- **怎么用**：⌥⌘F 或 ⌘K「专注模式」，除了光标所在的那一块，别的都变淡，跟着光标走；Esc 或再按一次离开。
- **代码**：`src/retainnote/reading/focus-mode.ts`（`createFocusMode`）
- **测试**：`tests/e2e/reading.spec.ts`

### 打字机模式
- **怎么用**：⌘K「打字机模式」，光标所在的行一直停在页面中间，最后一行后面留出半页空。
- **代码**：`src/retainnote/reading/focus-mode.ts`、`src/retainnote/reading/glide.ts`
- **测试**：`tests/e2e/reading.spec.ts`

### 平滑光标
- **怎么用**：⌘K「平滑光标」打开（默认关）：光标滑到新的位置，打字时不滑；输入法拼字、代码块、选中文字时用系统的光标。
- **代码**：`src/retainnote/reading/gliding-caret.ts`
- **测试**：`tests/e2e/reading.spec.ts`

## 很长的文章

### 长文章分段打开
- **怎么用**：几十万字的文章先显示开头一段，其余的在后台接着放进来；这期间打的字照样保存，切到别的文章也不会混进去。
- **代码**：`src/retainnote/editor/retainnote-editor.ts`（`mountShown`、`bodyParts`）
- **测试**：`tests/e2e/long-article-parts.spec.ts`、`tests/e2e/long-article.spec.ts`

### 屏幕附近才画公式、图片
- **怎么用**：长文章里的公式、引用、图片、小程序到屏幕附近才画或才载入，没载入的图片先占好位置，滚动时不跳。
- **代码**：`packages/editor-kit/near-screen.ts`、`src/retainnote/editor/figure-block.ts`
- **测试**：`tests/e2e/near-screen-loading.spec.ts`、`tests/e2e/blockwise-markdown.spec.ts`、`tests/e2e/formula.spec.ts`

### 特别长的「书」一次只放一段
- **怎么用**：特别长或公式特别多的文章，编辑器里只放几屏，滚到哪儿接着放进来，另一头放走；目录列出全部标题，点远处的标题先打开那里。在很远处改的字保存在原位。
- **代码**：`src/retainnote/editor/book-window.ts`（`BookText`、`isBook`）
- **测试**：`tests/e2e/book-window.spec.ts`、`tests/book-window.test.ts`

### 只保存改了的块
- **怎么用**：保存时只重写改动碰到的那一两块，别的块原样不动：没改的段落、列表、HTML、表格写法都保留，长文章保存也快。
- **代码**：`src/retainnote/editor/blockwise-markdown.ts`（`blockwiseMarkdown`）、`packages/editor-kit/changed-range.ts`
- **测试**：`tests/e2e/blockwise-markdown.spec.ts`、`tests/e2e/syntax.spec.ts`、`tests/incremental-sync.test.ts`

### 滚动不跳，回到上次看到的地方
- **怎么用**：上面的块变高变矮（比如公式画出来）时，或屏幕外的代码块休眠时，眼前的字不动；整块选中公式、图片也不滚动。回到一篇文章（页面树、‹ ›、链接、重开）停在上次离开的地方（记在这个浏览器里）。
- **代码**：`src/retainnote/pages/scroll-anchor.ts`、`src/retainnote/pages/reading-place.ts`
- **测试**：`tests/e2e/scroll-steady.spec.ts`、`tests/e2e/navigation.spec.ts`、`tests/e2e/long-article-webkit.spec.ts`

## 保存和磁盘上的改动

### 自动保存
- **怎么用**：停手一会儿自动保存，⌘S（或 ⌘↩）立刻保存；切到别的文章、切到后台、关窗口前先存；保存途中打的字下一次存。顶栏平时不显示「正在保存」，只在保存出错时说一声（窄窗口里也看得见）。
- **代码**：`src/retainnote/state/autosave.ts`（`Autosave`）、`src/retainnote/state/article-session.ts`、`src/retainnote/wiring/keys.ts`（`bindPageKeys`）
- **测试**：`tests/e2e/autosave.spec.ts`、`tests/retainnote-autosave.test.ts`

### 快速切回笔记
- 在同一窗口来回切换普通笔记，会先核对文件版本。没变时复用正文和编辑器文档，保留选区、阅读位置和撤销记录。若页面被同名替换，旧草稿不会自动写到新页面。
- 最近 12 页的响应保存在窗口内存中，按大小提前淘汰。刷新后重新加载。分段长文和协同编辑页沿用各自的编辑器加载方式。
- 入口见 `src/retainnote/state/recent-articles.ts`、`src/retainnote/state/article-session.ts`、`src/retainnote/server/articles/article-repository.mjs` 和 `tests/e2e/fast-pages.spec.ts`。

### 每篇自己的撤销
- **怎么用**：切到别的页面再回来，⌘Z 还能撤回离开前的改动（最近 12 篇）；离开期间文件在别处被改过，就按新文件重读、之前的撤销不再有；分段打开的长文章、实时协同的页面不留。撤销是 RetainNote 自己装的（`editor/undo.ts`：ProseMirror 的撤销，实时协同的页面换成 Yjs 的；Crepe 自带的用 fork 的 `history: false` 关掉）。
- **代码**：`src/retainnote/editor/retainnote-editor.ts`（`keepShown`、`showKept`、`KEPT_STATES`）、`src/retainnote/editor/undo.ts`、`packages/editor-kit/undo-boundary.ts`（`undoBoundary`：「这一步单独撤销」两种撤销都认）
- **测试**：`tests/e2e/article-undo.spec.ts`、`tests/e2e/switch-articles.spec.ts`

### 磁盘上的改动自动合进来
- **怎么用**：终端、Finder、AI 改了打开着的文章，改动自动出现在原处；你正在改另一段时两边自动合并，光标不动，⌘Z 能一步撤回进来的改动；顶部一条「查看」逐处标出来，可以一处处或全部接受、拒绝（拒绝就写回原样）。RetainNote 自己的保存不算外面的改动；AI 边做边改时等它这一轮做完再一起合进来。
- **代码**：`src/retainnote/wiring/disk-changes.ts`（`followDisk`）、`src/retainnote/pages/review-bar.ts`、`src/retainnote/state/article-session.ts`、`src/retainnote/state/writes.ts`
- **测试**：`tests/e2e/disk.spec.ts`

### 实时协同（试验）
- **怎么用**：「设置 › 通用 › 编辑」打开「实时协同（试验）」（默认关着；跟人走，各台设备一样，打开马上生效）。同一页在这台电脑的几个窗口、或配对过的设备（其他设备访问）上同时开着时，边打边同步：看得到对方的光标、选中的字和名字（这台电脑上的另一个窗口写「另一个窗口」，别的设备写它配对时的名字，在 iPad 上看这台 Mac 写 Mac 的名字）；同一段一起写也不用选哪一版；⌘Z 只撤回自己打的。改动先在 RetainNote 的服务器上合在一起，停手约 2 秒（一直在打最多 10 秒）后由其中一页（作者最后用的那页）写回文件，文件还是唯一的正文；页头的属性（标题、标签……）照旧各自保存。Yjs 增量先写进本机日志，再压成快照；重启后会恢复尚未写回 Markdown 文件的协同编辑。终端、AI 改了文件：写回的那页像以前一样合进来（碰到同一块照样让它选），再传给别的窗口。实时协同的页面上 AI 在编辑器里的改动、恢复历史版本不逐处审阅，直接改好（⌘Z 撤回）。书（特别长、一次只放一段的文章）不用它；4 秒内没连上服务器，这一页照常保存。
- **代码**：`src/retainnote/wiring/live-collab.ts`、`src/retainnote/collab/live-page.ts`、`src/retainnote/editor/collab-binding.ts`、`src/retainnote/server/collab/live-articles.mjs`、`src/retainnote/state/article-session.ts`（`setCollab`、`collabStore`）、`src/retainnote/common/live-collab-setting.ts`；做法见 [development.md](../development.md)「实时协同」
- **测试**：`tests/e2e/collab.spec.ts`、`src/retainnote/server/collab/collab-server.test.mjs`

### 两边改了同一块时选哪一版
- **怎么用**：你没保存的改动和磁盘上的改动碰到同一块时，正文上方列出这些块的「你的」和「磁盘上的」两版，逐字标出不同，选一版或两版都留；选完之前不保存，选错了「历史版本」能找回。
- **代码**：`src/retainnote/pages/merge-review.ts`、`packages/document/three-way-merge.ts`
- **测试**：`tests/e2e/disk.spec.ts`

## 半成品

### RetainPDF 摘录段落的出处标志
- **怎么用**：以前从 RetainPDF 摘进来的段落，右上角显示 RetainPDF 标志和「书名 · 第几页」，存的时候原样写回；更早的 ```` ```retainpdf ```` 块打开时读成这种段落。只是认得，点它不再打开书（2026-11-06 起书库不在 RetainNote 里）。
- **代码**：`src/retainnote/editor/retainpdf-source.ts`、`src/retainnote/editor/retainpdf-quote.ts`
- **测试**：`tests/retainpdf-quote.test.ts`

### 「书」里的限制
- **怎么用**：特别长、一次只放一段的文章里，目录不能拖标题，也不留每篇自己的撤销；书签只在整篇放进来时找回。
- **代码**：`src/retainnote/pages/OutlineTree.tsx`、`src/retainnote/wiring/reading.ts`、`src/retainnote/editor/book-window.ts`
- **测试**：无

### Crepe 自带的 AI 和顶栏关着
- **怎么用**：用户看不到：Crepe 自带的 AI 功能和顶部工具栏（`CrepeFeature.AI`、`CrepeFeature.TopBar`）都关掉了，编辑器里的 AI 用 RetainNote 自己的（见 [ai-panel.md](ai-panel.md)）。
- **代码**：`src/retainnote/editor/retainnote-editor.ts`
- **测试**：无
