# 页面和工作区

编辑器以外、又不是 AI 和插件块的部分：页面树、左栏、⌘K、模板、导入导出、Notion、文件和资料库、终端、右栏和窗口、设置、Mac 应用、其他设备访问。编辑器里打字和块见 [editor.md](editor.md)，AI 见 [ai-panel.md](ai-panel.md)、[ai-setup.md](ai-setup.md)，插件块和小程序见 [plugins.md](plugins.md)。

## 桌面版安装

从 [GitHub Releases](https://github.com/wxyhgk/retain-note/releases/latest) 下载 Windows 安装向导（EXE）、macOS 安装包（PKG）或 Ubuntu / Debian x64 安装包（DEB）。安装包自带运行环境。Windows 安装后有桌面和开始菜单入口，可在系统「已安装的应用」中卸载。详见[安装说明](../../README.md#安装桌面版)。

### Windows 覆盖升级
- **怎么用**：运行新安装包，向导会请求旧版保存笔记并退出，窗口被隐藏时也有效。保存失败、独立窗口未关或 AI 正忙时，按提示处理后点「重试」。不支持自动退出的旧版会询问是否强制退出，默认选「否」。强制退出可能丢失未保存的修改。
- **代码**：`tools/desktop-build/windows.nsi`、`tools/desktop-build/WindowsUpgrade.cs`、`tools/retainnote-electron/src/windows-upgrade.ts`
- **测试**：`tools/desktop-build/windows-upgrade.test.mjs`、`tests/windows-upgrade.test.ts`

### 托盘图标（Windows、macOS）
- **怎么用**：桌面版开着时，Windows 通知区和 macOS 菜单栏里有 RetainNote 的图标。Windows 单击图标打开主窗口，右键出菜单。macOS 点图标出菜单，图标颜色随菜单栏变。菜单有「打开 RetainNote」「新建页面」「退出 RetainNote」。主窗口关掉（藏起来）、最小化时都能从这里叫回来。「新建页面」和左栏的一样，页面还没加载好时是灰的。「退出」和应用菜单的退出是同一个。Windows 可能把图标收进「^」里，拖出来就常驻。Linux 没有托盘图标。
- **代码**：`tools/retainnote-electron/src/tray.ts`、`tools/retainnote-electron/src/main.ts`（`setupTray`、`revealMainWindow`）、`src/retainnote/main.ts`（`connectTray`，菜单的字和新建页面）；图标由 `npm run icons` 生成
- **测试**：`tests/desktop-tray.test.ts`（系统托盘本身要在 Windows 和 macOS 上手动看）

### 退出前先保存（桌面版）
- **怎么用**：打完字马上退出也不会丢：有没存的内容时先存好再退。存不了就不退，打开窗口提示，可以「返回」处理，也可以「仍要退出」（没保存的会丢）。没有未保存的内容时立刻退出。
- **代码**：`tools/retainnote-electron/src/quit-save.ts`、`tools/retainnote-electron/src/main.ts`（`quitSave`、`askToSave`）、`src/retainnote/wiring/desktop-saving.ts`
- **测试**：`tests/desktop-quit-save.test.ts`

## 页面和页面树

### 新建页面
- **怎么用**：左栏顶上的「新建页面」或「页面」标题旁的 ＋ 新建一篇放在最上层（右键它们，或点「工作区」标题旁的 ⋯：从模板新建，见下面「用模板新建」）；鼠标放到某一页上点它右边的 ＋（或右键「在下面新建 › 在下面新建页面」）建在它下面。新页面马上打开，标题选中，直接打字；不起名就叫「无标题」。一篇页面都没有时，＋ 一直显示，点右边的「无标题」或空白处也会新建第一篇。
- 整理目录时想保留当前正文，可以按住 Shift 点普通页面的 ＋，在该行按 Insert，或点 ⋯ 里的「在下面新建 › 在侧栏新建子页面」。填入标题后按 Enter 或点勾，新页面会出现在上级下面。按 Esc、点叉或点到别处取消。数据库的 ＋ 仍然新建一行。
- **代码**：`src/retainnote/wiring/pages.ts`（`newPage`、`enterNewPage`、`createChildInTree`）、`src/retainnote/pages/tree/PageTree.tsx`（`page-add`、`NewChild`）
- **测试**：`tests/e2e/page-tree.spec.ts`、`tests/e2e/tree-inline.spec.ts`、`tests/e2e/page-title.spec.ts`、`tests/e2e/articles.spec.ts`（空工作区）

### 页面树
- **怎么用**：左栏「页面」下面是所有页面，子页面缩进在上级下面，点三角折叠或展开；折起来的显示下面有几页，草稿和已发布的看得出来，有没提交到 git 的改动会标一个小点。标题里的数字按数字排（「第2章」在「第10章」前面）。
- 照 Notion：鼠标停在一行上，或用键盘走到这一行，右边出现 ＋ 和 ⋯，图标换成展开箭头；没有子页面的也能点开，下面写「里面没有页面」（触屏上只有带子页面的行有箭头）；鼠标移开就收起，点开的那一页仍显示自己的图标和完整标题。改标题用 ⋯ 里的「重命名」或 F2（当前正文保持打开），也可以双击标题。按住 Alt 点三角可展开或收起整棵分支，多级页面的 ⋯ 里也有这两个选项。展开状态会保留到下次打开。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`、`src/retainnote/pages/tree/tree-state.ts`、`src/retainnote/pages/tree/page-tree.ts`
- **测试**：`tests/e2e/page-tree.spec.ts`、`tests/e2e/tree-inline.spec.ts`、`tests/page-tree.test.ts`、`tests/page-family.test.ts`

### 拖动移动和排序
- **怎么用**：把一页拖到另一页的上部、下部放在它上面或下面，拖到中间放进去成为子页面，拖到列表下方空白回到最上层；要落在两页之间时那里有一条蓝线，要放进某一页时那一页变成蓝底。拖着停在一个收起的页面上不到一秒，它会自动展开，可以接着放到它下面的某一页旁边（数据库不展开）。放进别的页面时，那页末尾会多一个指向它的页面块，原上级里的页面块去掉。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`（`zoneAt`、拖放）、`src/retainnote/wiring/pages.ts`（`movePages`）
- **测试**：`tests/e2e/page-tree.spec.ts`

### 把一页拖进正文
- **怎么用**：从页面树把一页（或 ⌘ 点选的几页）拖到正文里，松手处放下它的页面块，⌘Z 撤销；它在页面树里不动。拖到数据库上则成为数据库的一行。
- **代码**：`src/retainnote/editor/file-drop.ts`（`droppedPages`）
- **测试**：`tests/e2e/writing-pages.spec.ts`

### 把正文里的块拖到一页上
- **怎么用**：正文里的块（拖手柄，或选中的几块）拖到页面树的一页上，那一页变成蓝底，松手就挪到那一页末尾；和拖页面本身分开，拖页面照旧是排序、放进去。块所在的页、块里页面块的那些页和它们下面的页不接收。详见 [editor.md](editor.md)「把块移到另一页」。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`（`blockDropOn`）、`src/retainnote/common/block-drop.ts`、`src/retainnote/wiring/move-blocks.ts`
- **测试**：`tests/e2e/move-blocks.spec.ts`

### 移到…
- **怎么用**：右键一页 →「移到…」，搜索要放到哪个页面下面（每个结果带路径，第一行是「最上层」）；有上级的页面还有「移到最上层」。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`（`menu`）、`src/retainnote/shell/dialogs/QuickFindDialog.tsx`（`place` 模式）
- **测试**：`tests/e2e/page-tree.spec.ts`

### 多选页面
- **怎么用**：⌘ 点击逐个选、⇧ 点击选一段、Esc 取消；选中几篇后右键可以一起「移到…」「移到最上层」「移到回收站」，拖其中一篇几篇一起走，⌫ 一起删除。
- **代码**：`src/retainnote/pages/tree/tree-state.ts`、`src/retainnote/pages/tree/PageTree.tsx`
- **测试**：`tests/e2e/page-tree.spec.ts`

### 用键盘操作页面树
- **怎么用**：焦点在页面树上时，↑↓ 换页，→ 展开或进到第一个子页面，← 收起或回到上级，回车打开，F2 改标题，Insert 在普通页面下新建子页面，⌫ 删除，菜单键（或 ⇧F10）打开右键菜单。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`（`keyDown`）
- **测试**：`tests/e2e/page-tree.spec.ts`

### 复制一份
- **怎么用**：右键页面或页面的 ⋯ →「复制一份」，得到一篇标题带「副本」的草稿，马上打开。
- **代码**：`src/retainnote/pages/article-actions.ts`（`duplicate`）
- **测试**：`tests/e2e/articles.spec.ts`

### 删除页面和撤销
- **怎么用**：右键或 ⋯ →「移到回收站」。下面有子页面时问你连同它们一起删，还是只删这一篇、让子页面上移一级；有别的页面链到它时先列出来。删完点提示条里的「撤销」全部恢复。
- **代码**：`src/retainnote/pages/article-actions.ts`（`remove`、`removeMany`）
- **测试**：`tests/e2e/articles.spec.ts`、`tests/e2e/page-tree.spec.ts`

### 回收站
- **怎么用**：左上角工作区菜单 →「回收站」，列出删掉的页面和页面里的文件，顶上的框按名字找（拼音也行），每行右边两个图标是「恢复」和「彻底删除」，彻底删除先在小框里问一句；保留 30 天。读不到时可以「重试」。
- **代码**：`src/retainnote/shell/dialogs/TrashDialog.tsx`、`src/retainnote/shell/dialogs/Confirm.tsx`（问一句的小框）、`src/retainnote/server/files/file-manager.mjs`
- **测试**：`tests/e2e/navigation.spec.ts`；`src/retainnote/server/files/file-manager.test.mjs`

### 转成子页面
- **怎么用**：正文里一个标题的手柄菜单 →「转成子页面」：这个标题和它下面的内容变成当前页面下的新页面，用到的图片一起复制过去，原处留一条链接。
- **代码**：`src/retainnote/wiring/pages.ts`（`subPage`）
- **测试**：`tests/e2e/split-page.spec.ts`、`tests/split-section.test.ts`

### 并入上级页面
- **怎么用**：页面树里右键子页面 →「并入上级页面…」：它的内容作为一节回到上级，替换指向它的链接，图片和文件一起回去（重名的自动改名），它的子页面挂到上级下面，它自己进回收站；上级改之前的样子存进历史版本。
- **代码**：`src/retainnote/pages/article-actions.ts`（`merge`）
- **测试**：`tests/e2e/split-page.spec.ts`

### 在页面树里改标题
- **怎么用**：页面树里双击一页（或右键「重命名」、焦点在那一行时按 F2），标题变成输入框，选中原来的字；↩ 或点别处保存，Esc 不改。和在页头改标题一样：别的页面里文字和旧标题一样、指向它的链接跟着改，文件夹名（网址）不变。双击的第一下照常打开这一页（只打开一次），单击打开、拖动移动都不受影响。照 Ramet 的 `PageTree.tsx`。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`（`naming`、`NameInput`）、`src/retainnote/wiring/pages.ts`（`retitle`：开着的那页经页头 `setTitle` 保存，别的页用同一个 `updateRetainNoteFrontmatter` 写进文件，走 `PUT /articles/:slug`）
- **测试**：`tests/e2e/ramet-nav.spec.ts`

### 改标题和页面网址
- **怎么用**：直接改页面顶上的标题；别的页面里文字和旧标题一样、指向它的链接会跟着改。页面的文件夹名是自动起的，发布时按标题换成可读的网址（中文转拼音），已经发布的不再改。
- **代码**：`src/retainnote/pages/header/PageHeader.tsx`、`src/retainnote/wiring/pages.ts`（`publishAndName`）
- **测试**：`tests/e2e/page-title.spec.ts`、`tests/e2e/page-tree.spec.ts`、`tests/e2e/page-block.spec.ts`

### 顶栏：上级路径和编辑时间
- 顶栏显示「上级 / 本篇」，点上级跳过去，点 / 列出它下面的页面；右键其中一级（或 ⇧F10）是那一页的菜单，中键在新标签页打开。多级路径和窄窗口用路径前的 ··· 选择任意上级。右上角的 ··· 打开页面菜单，菜单最底下写着上次编辑是什么时候，窗口宽于 1440px 时顶栏上也直接写着。只在保存出错或有改动待审阅时说一声，平时不显示「正在保存」。资料库、全部页面、小程序时写这一页的名字；「AI 问答」时写对话标题，右边是对话记录、新对话、···（AI 面板放进来的，见 [AI 面板](ai-panel.md)「AI 问答（整页）」）。
- **代码**：`src/retainnote/shell/TopBar.tsx`、`src/retainnote/shell/PageBreadcrumb.tsx`
- **测试**：`tests/e2e/page-tree.spec.ts`、`tests/e2e/layout.spec.ts`、`tests/e2e/autosave.spec.ts`

### 页头：图标、封面、标签、简介
- **怎么用**：将鼠标移到页头或用 Tab 聚焦，可在标题上方添加图标和封面。普通笔记在同一行点「添加属性」，可添加简介或标签。简介直接在标题下编辑，输入标签后按回车或逗号确认。数据库和已发布页面仍按行显示属性，已发布的页面还有发布日期、类型（博客 / 维基）、状态和「撤回」。图标也显示在页面树、顶栏的上级路径、⌘K 和常用里。图标和封面怎么选见下面两条。
- **代码**：`src/retainnote/pages/header/PageHeader.tsx`、`src/retainnote/pages/header/tags.ts`
- **测试**：`tests/e2e/page-header.spec.ts`、`tests/e2e/properties.spec.ts`

### 选图标：搜 emoji
- **怎么用**：点「添加图标」（或已有的图标）弹出 emoji 选择器（emoji-mart）：分类、「最近使用」（记在这个浏览器里）、搜索，英文和中文都能搜（「箭」找到 🚀，「显微镜」「microscope」都找到 🔬），能选肤色；上面一行也能直接输入或粘贴一个 emoji 回车（只取第一个，👨‍👩‍👧 这样几个码点拼成的算一个），「移除」去掉图标。选择器和它的数据在第一次打开时才载入，不拖慢开页面；数据随 RetainNote 一起装好，没有网也能用。emoji 用系统自带的字体画，和页面树、顶栏、⌘K、博客里一样。写进属性的是 `icon: "🚀"`。从 Ramet 搬来（2026-12-05）。
- **代码**：`src/retainnote/pages/header/EmojiPicker.tsx`（按需载入）、`emoji-search.ts`（`addZhKeywords` 把 `emoji-zh.json` 的中文词并进去，`firstEmoji`）、`PageHeader.tsx`（`IconPicker`）
- **测试**：`tests/e2e/page-look.spec.ts`、`tests/page-look.test.ts`

### 选封面：图库、本页图片、链接，调整位置
- **怎么用**：「添加封面」或封面上的「更换封面」，三栏：**图库**是随 RetainNote 带的 12 张风景照（CC0），点一张就复制进页面的 `img/cover-<名字>.webp`（已经有就用那一份）；**本页图片**是上传，或用页面 `img/` 里已有的图；**链接**粘贴一个 http(s) 图片地址，下载进页面的 `img/` 再用。封面总是页面自己的文件：没有网也看得到，博客也找得到。封面上「调整位置」后上下拖图片选要显示的部分，「保存位置」记下（「取消」或 Esc 还原）；写在属性 `heroImage` 下面一行 `heroImagePosition: 30`（0 是图片顶端、100 是底端；正中 50 不写，以前的页面没有这一行就是正中）。换一张封面回到正中，移除封面时这一行一起去掉。从 Ramet 搬来（2026-12-05）。
- **代码**：`src/retainnote/pages/header/PageCover.tsx`（`PageCover`、`CoverPicker`）、`covers.ts`（图库，图在 `covers/`，出处 `covers/NOTICE.txt`）、`cover-position.ts`（`draggedY`）；属性读写 `packages/document/frontmatter.ts`（`coverY` ⇄ `heroImagePosition`）、`src/articles/schemas.mjs`；链接下载用 `POST /articles/:slug/web-picture`
- **测试**：`tests/e2e/page-look.spec.ts`、`tests/e2e/page-header.spec.ts`、`tests/page-look.test.ts`、`packages/document/test/retainnote-document.test.ts`

### 反向链接
- **怎么用**：页头下面一行「↗ N 个页面链接到这里」，点开看是哪几页和链接前后的字。AI 用 `backlinks` 传 `summary: true`（命令行 `retainnote backlinks --slug <页面> --summary true`）还能看到链接到这个页面的已发布页数、草稿页数和链接总次数。
- **代码**：`src/retainnote/pages/backlinks.ts`、`src/retainnote/ops/retainnote-ops.mjs`（`backlinks`）
- **测试**：`tests/e2e/database.spec.ts`、`tests/retainnote-ops.test.ts`

### 页面右边的目录
- **怎么用**：正文右边一列短线，一条一个标题；鼠标移上去出标题列表，点一个跳过去。
- **代码**：`src/retainnote/pages/outline.ts`、`src/retainnote/pages/OutlineTree.tsx`
- **测试**：`tests/e2e/layout.spec.ts`、`tests/e2e/outline-drag.spec.ts`

### 在旁边打开（并排对照）
- **怎么用**：页面树里右键一页、正文里右键一个页面链接、或 ⌘K 里选中一页按 ⌘↵ →「在旁边打开」：正文分成左右两栏，右边是那一页，排版和正文一样，能滚动、用它自己的目录跳转（书也一样，一段段放进来）、在它里面 ⌘F（最后点的是右栏时）。右栏只读：能选中、复制，不能打字，没有块把手、斜杠菜单。同一篇也能放到旁边，前后对照。中间的线拖动改宽度（双击两边一样宽，记在这台电脑上）；AI 等右侧面板照旧在最右边，窗口窄时可以收起右侧面板。右栏顶上：「只读」、标题、⇄「换成主编辑区」（这篇到左边去写，左边那篇换到右边接着看；不想要就按 ×）、× 关掉。地址里写着 `?beside=`，刷新后还在；磁盘上那篇改了（左边保存了同一篇、AI 改了）右栏跟着变，看到的位置不动。公式的自定义命令、图片尺寸、插件块都按各自的文章画。
- **代码**：`src/retainnote/wiring/side-article.ts`（`createSideArticle`）、`src/retainnote/page/side-article.css`；按编辑器取的文章：`packages/math/render.ts`（`useMacros(…, root)`、`macrosAt`）、`src/retainnote/editor/figure-block.ts`（`pictureSizes`）、`src/retainnote/editor/retainnote-editor.ts`（`readonly`、`drawing`）、插件的 `ctx.retainnote.shownAt`
- **测试**：`tests/e2e/side-article.spec.ts`、`tests/e2e/long-article-webkit.spec.ts`（右栏里的书）

### 页面菜单（⋯）
- **怎么用**：顶栏右边的 ⋯，照 Notion 的顺序分组：加入常用；这一页本身（复制链接、复制页面内容、复制一份、移到…、移到回收站）；怎么显示（全宽、标题编号是开关，拨了菜单不关；中英文之间加空格、把网络图片存到本页）；问这篇；「导入到这页下面」「导出」两个子菜单、存为模板、在 Finder 中显示；插件加的项；发布到博客、复制博客链接；历史版本；最底下灰字写着上次编辑是多久以前。
- **同一页的菜单到处一样**（2026-12-27 起）：页面树的一行、常用里的一行、标签、顶栏路径和这个 ⋯，共有的项（加入常用、复制链接、复制一份、重命名、移到…、移到回收站、在新标签页打开、在旁边打开）名字、图标、顺序都相同，出自 `src/retainnote/pages/page-menu.ts`。「复制链接」复制这一页在 RetainNote 里的地址，贴进别的页面变成写着标题的页面链接。
- 「复制页面内容」先保存刚打的字，再把这一页的 Markdown 复制到剪贴板（不带开头的属性）。没存成或剪贴板写不进时会提示，不会复制旧内容。「移到…」和页面树里的是同一个。
- 顶上的「搜索操作…」按名字、拼音或首字母找，↵ 执行第一个，↓ 进到列表。15 项以上的右键菜单都有这个框；触屏上点一下框才弹键盘。
- 菜单一行 28px（触屏 44px）。「移到回收站」这类会删东西的项平时和别的一样，选到它才变红；触屏上一直是红的。
- **代码**：`src/retainnote/wiring/pages.ts`（`showPageMenu`）、`src/retainnote/pages/page-menu.ts`、`src/retainnote/shell/ContextMenu.tsx`；文件的菜单同样只有一处：`src/retainnote/files/file-menu.ts`
- **测试**：`tests/page-menu.test.ts`、`tests/e2e/page-menus.spec.ts`、`tests/e2e/context-menu.spec.ts`
- **测试**：`tests/e2e/navigation.spec.ts`、`tests/e2e/menu-search.spec.ts`、`tests/e2e/layout.spec.ts`、`tests/e2e/web-pictures.spec.ts`、`tests/e2e/cjk-spacing.spec.ts`、`tests/e2e/heading-fold.spec.ts`

### 全宽
- **怎么用**：⋯ →「全宽」，这一页的正文铺满宽度，博客上也一样；再点一次还原。
- **代码**：`src/retainnote/wiring/pages.ts`（`showPageMenu`）
- **测试**：`tests/e2e/layout.spec.ts`

### 全部页面（表格和看板）
- **怎么用**：「更多」菜单或固定在左栏的「全部页面」：所有页面排成一张表，点列头排序；也能换成按状态或类型分组的看板，按状态、类型、标签和文字筛选。点一行打开那页。
- **代码**：`src/retainnote/pages/article-table.ts`
- **测试**：`tests/e2e/database.spec.ts`

### 自动保存和 ⌘S
- **怎么用**：停下打字就自动保存，⌘S（或 ⌘↩）立刻保存；切到别的页面、切走窗口、关页面时先存好。窄窗口里保存出错也会一直显示。
- **代码**：`src/retainnote/state/autosave.ts`、`src/retainnote/state/article-session.ts`、`src/retainnote/wiring/keys.ts`
- **测试**：`tests/e2e/autosave.spec.ts`、`tests/retainnote-autosave.test.ts`

### 页面的历史版本
- **怎么用**：⋯ →「历史版本…」打开一个大窗口：右边按天列出写作时每 10 分钟的自动存档、磁盘上被改动之前、恢复旧版本之前的样子，左边显示选中那份的标题和正文（公式、图片也画出来，插件块显示成代码），↑↓ 换一份；「对比并恢复」后逐处接受或拒绝。手机上版本列表在下面。只存在页面的 `ai/history/`，不发布。
- **代码**：`src/retainnote/shell/dialogs/HistoryDialog.tsx`、`src/retainnote/shell/dialogs/history.css`、`src/retainnote/server/articles/article-history.mjs`
- **测试**：`tests/e2e/history.spec.ts`；`src/retainnote/server/articles/article-history.test.mjs`

### 打开时先显示上次的样子
- **怎么用**：再打开 RetainNote 时，编辑器还没载完就先显示上次离开时这一页的样子，载完自动接上；页面在磁盘上改过就不显示旧样子。
- **代码**：`src/retainnote/pages/page-snapshot.ts`、`src/retainnote/server/articles/page-version.mjs`
- **测试**：`tests/e2e/page-snapshot.spec.ts`

### 提交到 git
- **怎么用**：页面有没提交的改动时，右键菜单里多一项「提交到 git…」，只提交这一篇（`ai/` 不进 git）；推送自己做。
- **代码**：`src/retainnote/pages/tree/PageTree.tsx`、`src/retainnote/server/articles/article-git.mjs`
- **测试**：`tests/e2e/articles.spec.ts`；`src/retainnote/server/articles/article-git.test.mjs`

### 发布到博客
- **怎么用**：⋯ →「发布到博客…」先做发布前检查：会让博客构建失败的问题拦下来，显示异常的可以照样发；也会提示错误上级页面、未引用的文献和代码插件注册的内容检查，再改成已发布。还有「复制博客链接」、顶栏的「在博客上打开」、工作区菜单的「博客首页」（笔记文件夹没有博客时会说没有）。
- **代码**：`src/retainnote/wiring/pages.ts`（`showPageMenu` 的 `publish`）、`src/retainnote/server/articles/article-check.mjs`
- **测试**：`tests/e2e/properties.spec.ts`、`tests/e2e/page-tree.spec.ts`、`tests/e2e/blog-preview.spec.ts`

### 在 Finder 中显示
- **怎么用**：页面 ⋯ →「在 Finder 中显示」打开这一页的文件夹（在别的系统上叫「在文件管理器中显示」）。
- **代码**：`src/retainnote/server/system/reveal.mjs`
- **测试**：`src/retainnote/server/system/reveal.test.mjs`

## 左栏

### 左栏的样子：页面和 AI 问答
- 收起、展开左栏的按钮固定在窗口左上角（Mac 上挨着红绿灯，后面是后退、前进），右侧面板的固定在右上角；栏开着还是收着，按钮都不动。测试：`tests/e2e/window-corners.spec.ts`。
- 左栏列表上方的房子和气泡按钮切换左栏的页面树和会话列表，也可用方向键或两指左右滑。打开某条会话或点「新建对话」才切换主区。下面是「新建页面」「搜索或提问」（⌘K 或 Ctrl+K）、固定的功能和「更多」，和列表同一种行。左下角的工作区名称打开完整菜单，可切换主区、打开助手、今日跟进、定时任务、导入和回收站。未读数显示在名称旁。
- 点列表旁的「＋」，输入名称建空白分组或选择「会议记录」。打开需要的页面后点「添加当前页面」保存快捷方式。分组保存在当前浏览器，移出页面不会删除笔记。移空后可以删除分组。
- 宽屏笔记上方是标签，最多 24 个。照 Notion：点页面在当前标签里打开，已经在别的标签里的就切过去。要另开标签：右键页面或正文里的页面链接 →「在新标签页打开」，⌘（Ctrl）点正文里的页面链接，鼠标中键点页面树里的一页，或点「＋」查找页面。固定的标签不会被换掉，从它点开的页面另开一个标签。标签平时宽 200px，多了一起变窄，最窄 36px 只剩图标；固定的标签一直只显示图标。切到 AI 问答再回来、刷新窗口或重新打开应用，标签都还在（记在本机）。整页数据库铺满书写区，嵌入的数据库仍跟随正文宽度。
- 标签的快捷键：⌘T 新标签，⌘W 关闭（只剩一个时关窗口），⇧⌘T 重新打开，⌃Tab 和 ⌃⇧Tab（或 ⇧⌘] ⇧⌘[）换到后一个、前一个，⌘1 到 ⌘8 是第几个，⌘9 是最后一个。别的系统用 Ctrl。用浏览器打开时，其中一些键归浏览器。
- 拖动标签可排序，蓝线是要落的位置，放下后打开拖的那一个，左右方向键移动焦点，按住 Shift 再按方向键调整顺序。右键或向下键打开标签菜单，可以固定、取消固定、加入常用、复制链接、在旁边打开、关闭其他、左侧或右侧标签、重新打开刚关闭的页面。固定标签靠左，批量关闭会保留它们。
- 点关闭按钮或用鼠标中键关闭标签，不会删除笔记。关闭当前标签会先打开右侧相邻页，右侧没有页面时回到左侧。保存或切页失败时停留原处。始终保留至少一个页面。
- 点「常用」或页面树上方的「工作区」可以收起该组，键盘聚焦时用 ← 收起、→ 展开。标题旁的 ⋯（或右键、⇧F10）还有新建页面、从模板新建、全部页面、自定义侧栏。这两项分别记在本机，切回页面或刷新窗口后保留。收起分组不会关闭正在写的页面。
- 鼠标移入分组、页面行或顶栏，或用 Tab 移到对应按钮时显示次要操作。只有图标的按钮，停一下或用 Tab 走到时旁边写出它做什么和快捷键（`src/retainnote/shell/Tips.tsx`）；菜单开着时，打开它的按钮一直亮着、不收起。触屏直接显示这些入口，窄栏从 ⋯ 打开。菜单、块操作和对话框跟随主题、触屏和系统减弱动态效果设置。
- **代码**：`src/retainnote/shell/Sidebar.tsx`（`Sidebar`、`useSwipe`）、`src/retainnote/shell/TopBar.tsx`
- **测试**：`tests/e2e/sidebar-layout.spec.ts`、`tests/e2e/workspace-appearance.spec.ts`、`tests/e2e/workspace-lists.spec.ts`（标签）、`tests/e2e/window-drag.spec.ts`（Mac 顶栏拖动区不盖住浮在上面的按钮）

### 左栏宽度、收起和从边上滑出
- **怎么用**：拖左栏右边缘改宽窄（180–480px，记在这台电脑的浏览器里，下次打开还是这么宽；双击边缘恢复默认，焦点在边缘上时 ← → 一次 24px）。⌘\（别的系统 Ctrl+\）或顶栏最左的按钮收起、展开左栏。收起后鼠标移到窗口最左边（顶栏下面），或移到顶栏的展开按钮上，左栏以浮层滑出来，能照常点页面、右键；这时点展开按钮，左栏就留在原地；鼠标离开就滑回去（右键菜单开着、正在改名时不回去）；用 ⌘\ 收起时鼠标正在左边缘，要先离开再回来才滑出。窗口窄于 720px 时左栏是抽屉，不能拖、不滑出。照 Ramet 的 `App.tsx`、`sidebar.css`。
- **代码**：`src/retainnote/shell/sidebar-edge.ts`（`sidebarEdge`、`toggleSidebar`）、`src/retainnote/shell/sidebar-sizes.ts`、`src/retainnote/page/retainnote-page.css`（`.sidebar-resizer`、`.sidebar-zone`、`.sidebar-peek`）、`src/retainnote/page/render.tsx`（打开前先按记下的宽度排好）、`src/retainnote/wiring/keys.ts`
- **测试**：`tests/e2e/ramet-nav.spec.ts`、`tests/recent-pages.test.ts`（宽度上下限）

### 常用
- **怎么用**：顶栏的 ☆（加入后变成金色的 ★）或页面菜单「加入常用」，这一页就出现在左栏「常用」下面，行的大小和页面树一样；拖动调整顺序，蓝线是要落的位置。鼠标停在一行上点右边的 ⋯，或右键、⇧F10，是这一页的菜单（和页面树里的一样）；F2 或「重命名」就地改标题；鼠标中键在新标签页打开。只记在这台电脑的浏览器里。
- **代码**：`src/retainnote/pages/favorites.ts`、`src/retainnote/shell/Sidebar.tsx`（`Favorites`）
- **测试**：`tests/e2e/favorites.spec.ts`、`tests/e2e/sidebar-layout.spec.ts`

### 自定义侧栏和「更多」菜单
- **怎么用**：「全部页面」「资料库」「小程序」「待看」和插件的命令都可以从左栏上方的「更多」找到，菜单最后一项是「自定义侧栏」，里面打开开关就把它固定成左栏的一行，↑↓ 排顺序，「恢复默认」全部收回。固定的行右键可以「从侧栏移除」。跟人走：存在服务器上，各台设备一样，一台改了别的马上跟着变。
- **代码**：`src/retainnote/shell/sidebar-layout.ts`、`src/retainnote/shell/dialogs/SidebarCustomDialog.tsx`、`src/retainnote/shell/Sidebar.tsx`（`MoreMenu`、`PinnedRows`）
- **测试**：`tests/e2e/sidebar-layout.spec.ts`、`tests/e2e/author-prefs.spec.ts`

### 工作区菜单
- **怎么用**：点左下角的工作区名字，菜单里有「导入」（子菜单：Markdown 文件 / 文件夹、从 Notion 导入、剪藏网页）、回收站、博客首页、设置。
- **代码**：`src/retainnote/shell/Sidebar.tsx`（`WorkspaceMenu`）
- **测试**：`tests/e2e/settings.spec.ts`、`tests/e2e/export-import.spec.ts`

### 助手（含消息）
- **怎么用**：左栏导航区的「助手」，右边的数字是没读的通知条数。点开是一个很长的对话（在 AI 问答里打开，不在 AI 问答的列表里）：你说的话（手机 QQ 上说的下面小字写「来自手机 QQ」，Telegram 上说的写「来自 Telegram」，在这里打的什么都不写）、AI 的回答、它主动发来的，还有 RetainNote 告诉你的每一件事（计算完成、AI 做完或在等你、定时任务的结果、简报、推荐、AI 发来的话、设置改动），按来的先后排在对话里。通知卡片写着是哪一类、发到了哪里（「已发到 QQ」「已发到 Telegram」「已发到 QQ、Telegram」「免打扰后发到 QQ」；2026-12-05 以前的只写 QQ），没读的有个小点，按钮「打开对话」「打开页面」，AI 改的设置可以「撤销设置修改」。打开助手就把通知都标成已读（只在这台 Mac 上），开着时新来的也一样。最下面的输入框直接和它说话，用默认的 AI；顶上写「助手」和每个渠道连没连上（「QQ 已连接」「QQ 未连接」「Telegram 已连接」，Telegram 只在填了 token 或开着时显示；没连上的点了打开它的设置）。⌘K 里 `>打开：助手`。新通知来时底部弹提示（助手开在前面时不弹），窗口在后面时还发 Mac 的通知。2026-12-04 以前是左栏顶上的铃铛「消息」，合进了助手。
- **代码**：`src/retainnote/shell/AssistantRow.tsx`、`src/retainnote/common/assistant.ts`、`src/retainnote/common/inbox.ts`、`src/retainnote/ai/panel/NotifiedCard.tsx`、`src/retainnote/ai/panel/AiPanel.tsx`（`AssistantTitle`）、`src/retainnote/server/notify/assistant.mjs`、`src/retainnote/server/routes/assistant.mjs`
- **测试**：`tests/e2e/assistant.spec.ts`、`tests/e2e/reach.spec.ts`、`tests/e2e/sidebar-layout.spec.ts`、`src/retainnote/server/notify/assistant.test.mjs`

### 待看
- **怎么用**：AI 新建或改过、你还没看的页面会列在「待看」里（只在有的时候出现，在「更多」菜单或 ⌘K 里），写着谁改的、改了哪些文件；点一页打开，或「看过了」放掉。
- **代码**：`src/retainnote/shell/ToReview.tsx`、`src/retainnote/common/to-review.ts`
- **测试**：`tests/e2e/to-review.spec.ts`

## ⌘K 搜索和命令

可直接点「命令」，也能在搜索框输入 `>`。再点一次回到文字搜索，保留关键词。点「按意思」或按 Tab 切换语义搜索。搜索期间先列本地标题，部分来源失败时已有结果仍能打开，点「重试」后焦点回到输入框。见 `tests/e2e/ui-system.spec.ts`。

### ⌘K 搜页面
- **怎么用**：⌘K（或 ⌘P，或点左栏的「搜索或提问」）打开搜索：什么都没打时，先按打开的日子列这台电脑上最近打开过的页面（今天、昨天、过去 7 天、过去 30 天、更早，最多 20 个，不含正开着的和已经删掉的；没记下时间的旧记录归在「最近打开」），再列「页面」；打字后先列标题对上的页面（拼音全拼、首字母、打一半都行），再列正文里有这些字的页面（带上那一行），AI 对话也在里面；回车打开，⌘↵ 在旁边打开，⌘ 点击（或中键）在新标签页打开。标题后面写上级页面，行尾是打开或编辑的日子，选中的那行换成 ↵。编辑器里选中文字时 ⌘K 是加链接。
- 输入框下面可以「只搜标题」（不搜正文和文件）、按编辑时间排序、只看今天 / 过去 7 天 / 过去 30 天编辑过的页面，「清除」全部放开；每次打开都从不筛开始。找命令和按意思搜时没有这一行。
- **代码**：`src/retainnote/shell/dialogs/QuickFindDialog.tsx`、`src/retainnote/shell/dialogs/FindFilters.tsx`（筛选和排序）、`src/retainnote/shell/dialogs/Finder.tsx`（`group`：分组的小标题）、`src/retainnote/common/days.ts`、`src/retainnote/state/recent-pages.ts`（`recentAmong`、`recentTimes`；页面换了文件夹名时 `renameRecent` 跟着改）、`src/retainnote/common/fuzzy-find.ts`、`src/retainnote/wiring/keys.ts`
- **测试**：`tests/e2e/find-filters.spec.ts`、`tests/e2e/navigation.spec.ts`、`tests/e2e/ramet-nav.spec.ts`、`tests/fuzzy-find.test.ts`、`tests/recent-pages.test.ts`、`tests/days.test.ts`

### ⌘K 搜附件和资料库里的文字
- **怎么用**：⌘K 里按文件里面的字找：页面 img/、assets/ 里的 Word、PowerPoint、Excel、PDF、文本文件，和资料库里的文件；选中就打开那一页或资料库里的那个文件。还没读完时会写「结果可能不全」。
- **代码**：`src/retainnote/shell/dialogs/QuickFindDialog.tsx`、`src/retainnote/server/articles/article-files-text.mjs`、`src/retainnote/server/drive/drive-text.mjs`
- **测试**：`tests/e2e/drive.spec.ts`；`src/retainnote/server/articles/article-files-text.test.mjs`、`src/retainnote/server/drive/drive-text.test.mjs`

### ⌘K 按意思搜
- **怎么用**：⌘K 里按 Tab 换成「按意思」，问一个问题或描述要找的内容，默认在笔记和资料库里找意思相近的段落，回车打开到那个标题。没设向量模型时提示去「设置 › AI › 按意思搜」。
- **代码**：`src/retainnote/shell/dialogs/QuickFindDialog.tsx`（`toggleMeaning`）
- **测试**：`tests/e2e/semantic-search.spec.ts`

### ⌘K 里的命令（>）
- **怎么用**：⌘K 里先打 `>`，按名字找命令：从模板新建…、用模板新建、新建数据库、打开全部页面 / 资料库 / 小程序 / 助手 / 待看、自定义侧栏、在全部页面里查找替换、快捷键、全部历史…、切换亮色 / 暗色、导入、剪藏网页、把网络图片存到本页、中英文之间加空格、书签和专注模式、插件和小程序的命令。
- **代码**：`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/templates.spec.ts`、`tests/e2e/theme.spec.ts`

### 全局快捷键
- **怎么用**：⌘K / ⌘P 搜索，⌘S 保存，⌘[ / ⌘] 后退前进，⌘F 在这篇里查找，⌘⇧F 在全部页面里查找替换，⌘\ 收起、展开左栏，⇧⌘/ 快捷键一览；Mac 应用里还有 ⌘= ⌘- ⌘0 缩放、⌘W 关窗、⌘Q 退出。快捷键不能自己改。
- **代码**：`src/retainnote/wiring/keys.ts`（`bindPageKeys`），键的名字在 `src/retainnote/common/shortcuts.ts`（`APP_KEYS`）

### 快捷键列表
- **怎么用**：设置 › 通用 › 快捷键（折着，点开；设置里搜「快捷键」也能找到）：全局、文字格式、块、编辑、AI、阅读、插件给命令挂的键、Mac 应用的键，一组一组列出来，Mac 上写 ⌘，别处写 Ctrl。只能看，不能改。
- **代码**：`src/retainnote/common/shortcuts.ts`（`shortcutGroups`、`APP_KEYS`、`EDITOR_KEYS`、`READING_KEYS`：绑定这些键的地方也从这里读名字；高亮、上标这些从 `inline-marks.ts` 的 `INLINE_MARKS`，块菜单的从 `block-actions.ts` 的 `BLOCK_KEYS`，插件的从 `ctx.commands`）、`src/retainnote/shell/dialogs/ShortcutSettings.tsx`；照 Ramet 的 `shortcuts.ts`
- **测试**：`tests/e2e/ramet-editor.spec.ts`

### 快捷键一览（⇧⌘/）
- **怎么用**：在哪儿都能按 ⇧⌘/（别处 Ctrl+Shift+/）弹出全部快捷键，一组一组排成几栏，上面的框打字按「做什么」或按键（⌘F、Shift）筛；再按一次或 Esc 关掉。⌘K 的 `>快捷键` 也能打开。和「设置 › 通用 › 快捷键」是同一张表。不用 Kettu 的 ⌘/：AI 面板里 ⌘/ 是换模型，代码块里 ⌘/ 是注释一行。照 Kettu 的 `shortcuts-dialog.tsx`。
- **代码**：`src/retainnote/shell/dialogs/ShortcutsDialog.tsx`、`src/retainnote/common/shortcuts.ts`（`APP_KEYS.shortcuts`、`filterShortcuts`）、`src/retainnote/wiring/keys.ts`、`src/retainnote/shell/dialogs/ask.ts`（`toggleShortcuts`）、`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/shell-nav.spec.ts`
- **测试**：`tests/e2e/navigation.spec.ts`、`tests/e2e/autosave.spec.ts`、`tests/e2e/find-replace.spec.ts`

## 模板、导入导出

### 用模板新建（从模板新建）
- **怎么用**：「工作区」标题旁的 ⋯ →「从模板新建…」，或右键（触屏长按）「新建页面」、「页面」旁的 ＋，或 ⌘K `>从模板新建…`，打开「从模板新建」：左边按名字（拼音、首字母也行）找，分「我的模板」「内置模板」两组，每个有名字和一句说明；右边（手机上在下面）是选中那个按现在填好的样子；回车、点一下就新建一页（手机上第一下看预览，再点一下新建）。⌘K 打 `>` 和模板名直接选「新建：计算记录」这样的一项也行。模板里的 `{{date}}`、`{{time}}`、`{{datetime}}`、`{{year}}`、`{{month}}`、`{{day}}`、`{{weekday}}`、`{{title}}` 在新建时填好，模板头上的 `tags:` 成了新页面的标签。AI 也可用 `list_templates` 查模板，再用 `create_page` 的 `template` 参数按模板建页，并显式覆盖标题、正文和标签。我的模板是笔记文件夹 `templates/` 里的 `.md`。
- **内置模板**：实验/计算记录、文献笔记、组会记录、周报、读书笔记、项目计划（写给做计算化学、物理的人：待办、提示块、公式、日期和标签），跟着 RetainNote 走、只读，不写进笔记文件夹；选中一个点「复制为我的模板」，原样（`{{…}}` 不填）复制成 `templates/<名字>.md`，在那里改。周报、读书笔记、项目计划和这个选择框照 Ramet 的 `templates-builtin.ts`、`TemplatePicker.tsx`。
- **代码**：`src/retainnote/shell/dialogs/TemplatePicker.tsx`、`template-preview.ts`（预览）、`src/retainnote/wiring/templates.ts`（`newFromTemplate`）、`src/retainnote/wiring/quick-commands.ts`、`src/retainnote/wiring/pages.ts`（`newFromTemplate`）、`src/retainnote/server/articles/templates.mjs`、`src/retainnote/server/articles/builtin-templates/`
- **测试**：`tests/e2e/template-picker.spec.ts`、`tests/e2e/templates.spec.ts`；`src/retainnote/server/articles/templates.test.mjs`

### 存为模板和插入模板
- **怎么用**：页面 ⋯ →「存为模板…」起个名字，这篇的正文存成模板（图片和文件不带）；正文里打 `/模板`，在「插入模板」里选一个（和「从模板新建」同一个框，`{{title}}` 是这一页的标题），内容放到光标处。
- **代码**：`src/retainnote/wiring/templates.ts`（`insertTemplate`）、`src/retainnote/wiring/pages.ts`（`keepAsTemplate`）
- **测试**：`tests/e2e/templates.spec.ts`、`tests/e2e/template-picker.spec.ts`

### 导入 Markdown
- **怎么用**：工作区菜单 →「导入」里的「导入 Markdown 文件…」或「…文件夹…」，或页面 ⋯ →「导入到这页下面」里的同样两项：可以选 `.md`（连同图片）、Notion 或 Obsidian 导出的 `.zip`、整个文件夹。每个 `.md` 变成一页，文件夹变成父页面，图片和文件复制进来、链接跟着改，互相之间的链接改成指向导入的页面。
- **代码**：`src/retainnote/pages/import-markdown.ts`、`src/retainnote/wiring/pages.ts`（`importMarkdown`）、`src/retainnote/server/articles/article-import.mjs`
- **测试**：`tests/e2e/export-import.spec.ts`；`src/retainnote/server/articles/article-import.test.mjs`

### 导出 Markdown
- **怎么用**：页面 ⋯ →「导出 › 导出 Markdown」，放进「下载」：没有文件的是一个 `.md`，有图片文件的是 `.zip`；有子页面时还有「导出 Markdown（连同子页面）」，每个子页面一个文件夹，互相的链接改成指向对方的 `.md`。
- **代码**：`src/retainnote/wiring/pages.ts`（`exportPage`）、`src/retainnote/server/articles/article-export.mjs`
- **测试**：`tests/e2e/export-import.spec.ts`；`src/retainnote/server/articles/article-export.test.mjs`

### 剪藏网页
- **怎么用**：工作区菜单 →「导入 › 剪藏网页…」，或页面 ⋯ →「导入到这页下面 › 剪藏网页…」，填网址，网页上的文章（公式、表格、图片）存成一个页面并打开。不读本机和内网的地址。
- **代码**：`src/retainnote/wiring/pages.ts`（`clipWeb`）、`src/retainnote/server/web/web-clip.mjs`
- **测试**：`tests/e2e/web-clip.spec.ts`；`src/retainnote/server/web/web.test.mjs`

### 把网络图片存到本页
- **怎么用**：页面里有网上的图片时 ⋯ 里多一项「把网络图片存到本页」（⌘K 也有），每张下载到这页的 img/，链接改成本地的；没下载到的留原网址并说一声，⌘Z 一步撤回。
- **代码**：`src/retainnote/wiring/pages.ts`（`keepWebPictures`）、`src/retainnote/server/files/web-picture.mjs`
- **测试**：`tests/e2e/web-pictures.spec.ts`；`src/retainnote/server/files/web-picture.test.mjs`

## Notion

### 连接 Notion
- **怎么用**：设置 › 连接 › Notion，填自己在 Notion 建的「内部」集成的密钥（`ntn_` 开头），保存后说连上了哪个工作区；密钥只存在这台电脑上，页面上看不到。在 Notion 里把页面「连接」给这个集成，RetainNote 才看得到。
- **代码**：`src/retainnote/shell/dialogs/NotionSettings.tsx`、`src/retainnote/server/notion/notion-connector.mjs`、`src/retainnote/server/routes/notion.mjs`
- **测试**：`tests/e2e/notion.spec.ts`；`src/retainnote/server/notion/notion.test.mjs`

### 从 Notion 导入
- **怎么用**：工作区菜单 →「导入 › 从 Notion 导入…」（⌘K 也有），或页面 ⋯ →「导入到这页下面 › 从 Notion 导入…」，按标题找，点一下导进来并打开。子页面、数据库（每行一页）、图片和附件一起带过来；导过的标着「已在 RetainNote」。
- **代码**：`src/retainnote/shell/dialogs/NotionDialog.tsx`、`src/retainnote/server/notion/notion-markdown.mjs`
- **测试**：`tests/e2e/notion.spec.ts`；`src/retainnote/server/notion/notion.test.mjs`

### 发送到 Notion
- **怎么用**：页面 ⋯ →「导出 › 发送到 Notion」：第一次选放到 Notion 哪一页下面，以后再发就是更新那一页；图片和文件一起传，提示里有「在 Notion 中打开」。Notion 那边在上次发送后被改过，会先问要不要盖掉。只发这一页，数据库还不能发。
- **代码**：`src/retainnote/wiring/pages.ts`（`sendNotion`）、`src/retainnote/server/notion/markdown-notion.mjs`
- **测试**：`tests/e2e/notion.spec.ts`；`src/retainnote/server/notion/notion.test.mjs`

## 页面的文件和资料库

### 文件面板
- **怎么用**：右栏「文件」标签列出这一页放进来的图片和文件（img/、assets/），正文没用到的显示成灰的；页面自己的 index.md、ai/ 不列。可以「上传文件…」「上传文件夹…」、直接把文件或整个文件夹拖进来、新建文件夹，按类型放进 img/ 或 assets/。
- **代码**：`src/retainnote/files/panel/FilePanel.tsx`、`src/retainnote/files/panel/file-panel-state.ts`、`src/retainnote/files/shared/use-drop-zone.ts`
- **测试**：`tests/e2e/files.spec.ts`、`tests/retainnote-file-tree.test.ts`

### 改名、移动、删除文件
- **怎么用**：文件面板右键（或 F2）改名、拖到文件夹上移动，正文里引用它的地方跟着改；删除前说正文里有几处引用，进回收站，提示条「撤销」放回。右键还有编辑或预览、用默认程序打开、在 Finder 中显示、历史版本、复制路径、复制 Markdown 引用、CSV 这类「插入为表格」。
- **代码**：`src/retainnote/files/panel/file-panel-state.ts`、`src/retainnote/server/files/file-manager.mjs`
- **测试**：`tests/e2e/files.spec.ts`；`src/retainnote/server/files/file-manager.test.mjs`

### 点文件链接打开
- **怎么用**：正文里指向文件的链接或文件卡片，单击在 RetainNote 里打开，⌘ 单击用默认程序打开，⌥ 单击在 Finder 中显示；每种点法换成哪种打开方式在「设置 › 通用 › 更多 › 打开文件」里选。文件面板里双击和单击链接一样。
- **代码**：`src/retainnote/files/file-open.ts`、`src/retainnote/shell/dialogs/FileOpenSettings.tsx`
- **测试**：`tests/e2e/file-editor.spec.ts`、`tests/e2e/file-cards.spec.ts`

### 在弹窗里改文本文件
- **外部编辑器**　在本机桌面端的「设置 → 打开文件」选择「用外部编辑器打开」，或在文本附件弹窗选择已检测到的编辑器并点「外部打开」。选择保存在本机。找不到上次的编辑器时会回退到可用选项。远程客户端不能枚举或启动本机编辑器。
- **磁盘改动**　保存前校验打开时的文件版本。文件已被其他程序改写或删除时，保留当前窗口的草稿，可比较磁盘版本、重新读取或另存副本。恢复历史版本也会检查当前版本。草稿保存在 sessionStorage，不可用时仅保留在本页内存中。
- **换行**　保留原有的 LF、CRLF、CR 和 UTF-8 BOM。新换行采用文件中最常见的格式，并列时用最早出现的格式。见 `files/file-line-breaks.ts` 和 `tests/file-line-breaks.test.ts`。
- **选中问 AI**　选中脚本中的几行，点「选中问 AI」，把相对路径、行号和选区放入 AI 草稿。未保存的改动会标明，超过 6,000 字符会保留首尾并提示省略。可继续编辑草稿后手动发送。见 `files/file-selection.ts`。
- **怎么用**：脚本、数据、文本（`.py`、`.json`、`.csv`……）在弹窗里看和改：行号、高亮、⌘F 搜索，⌘S 存回文件，有改动直接关掉也会保存；顶上有「用默认程序打开」。太大或不是文本的不在这里改。
- **代码**：`src/retainnote/files/file-editor.ts`
- **测试**：`tests/e2e/file-editor.spec.ts`

### 预览图片、PDF、表格、音视频、Office
- **Excel 内嵌图表**　AI 面板工作表预览按锚点显示普通纵向柱形图、折线图和饼图。使用同一工作表连续区域里已保存的数值，随缩放变化。每个工作簿最多 24 张，每图最多 8 个系列、500 个数据点。跨表引用、组合图或缺少数据时提示，并保留原表格。见 `packages/office/sheet-charts.ts`、`ai/panel/SheetView.tsx` 和 `tests/sheet-charts.test.ts`。
- **表格缩放**　AI 文件预览里的 Excel 和 CSV、TSV 表格可用按钮缩放到 70% 至 160%。聚焦表格后按 Ctrl 或 ⌘ 加滚轮可围绕鼠标指向的单元格缩放。各工作表分别保留位置和比例。见 `ai/panel/SheetView.tsx`、`packages/office/sheet-zoom.ts`。
- **怎么用**：图片（适应窗口、100%、放大缩小）、PDF、音频视频、CSV/TSV 表格（「编辑文本」改它的字）、Word / PowerPoint / Excel 在弹窗里预览；压缩包这类看不了的用默认程序打开。
- **代码**：`src/retainnote/files/file-preview.ts`、`src/retainnote/files/table-text.ts`
- **测试**：`tests/e2e/file-preview.spec.ts`、`tests/e2e/office.spec.ts`、`tests/table-text.test.ts`

### 文件的历史版本
- **怎么用**：页面里的文件被覆盖之前（替换上传、在弹窗里保存、恢复别的版本）先留一份旧的；文件弹窗的「历史版本」页签或文件面板右键「历史版本…」里看各个版本，「恢复这个版本」放回去。每个文件留最近 20 份，太大的不存。
- **代码**：`src/retainnote/files/file-history-view.ts`、`src/retainnote/server/files/file-history.mjs`
- **测试**：`tests/e2e/file-editor.spec.ts`、`tests/e2e/file-preview.spec.ts`；`src/retainnote/server/files/file-history.test.mjs`

### 资料库
- **怎么用**：选电脑上的一个文件夹（比如 iCloud 云盘、Dropbox 里的）当资料库，在 RetainNote 里浏览、预览、上传、新建文件夹、移动、删到资料库自己的回收站再放回；右键「插入到《当前页》」把文件复制进这一页，也能直接拖进正文；「问 AI」在资料库里开终端问它。左栏 「更多」菜单打开整页，右栏也有它的标签。
- **代码**：`src/retainnote/files/drive/DriveBrowser.tsx`、`src/retainnote/files/drive/drive-state.ts`、`src/retainnote/wiring/drive.ts`、`src/retainnote/server/drive/drive.mjs`
- **测试**：`tests/e2e/drive.spec.ts`；`src/retainnote/server/drive/drive.test.mjs`

### 文件检查
- **怎么用**：设置 › 诊断 › 文件检查（标签）：列出所有页面里没用到的图片和附件（一个个或勾几个「移到回收站」，先问一句），和页面引用了却找不到的文件（「去看」打开那一页停在引用处）。从来不自己删。
- **代码**：`src/retainnote/shell/dialogs/FilesCheckSettings.tsx`、`src/retainnote/server/files/files-check.mjs`
- **测试**：`tests/e2e/files.spec.ts`；`src/retainnote/server/files/files-check.test.mjs`

### 存储占用
- **怎么用**：设置 › 诊断 › 存储占用（标签）：页面正文、图片附件、历史版本、AI 对话、小程序、回收站、缓存各占多少，和最大的 15 个文件。只看，不删东西。
- **代码**：`src/retainnote/shell/dialogs/StorageSettings.tsx`、`src/retainnote/server/system/storage-use.mjs`
- **测试**：`tests/e2e/settings.spec.ts`；`src/retainnote/server/system/storage-use.test.mjs`

## 右栏、终端和窗口

### 右侧面板
- **怎么用**：顶栏最右的按钮打开右栏，标签是 AI、文件、终端、资料库（Mac 应用里还有浏览器）和插件加的，正显示的那个写出名字，其余只有图标；← → 在标签间换，拖左边缘改宽度，× 收起。默认收着，开没开、开在哪个标签、多宽都记得；窗口窄时浮在正文上面。
- **代码**：`src/retainnote/panels/side-panel.ts`（`createSidePanel`）、`src/retainnote/shell/SideTabs.tsx`
- **测试**：`tests/e2e/layout.spec.ts`

### 终端
- **按命令跳转**　Shell 发送 OSC 133 提示符标记后，工具栏会出现上下箭头。在终端中按 Ctrl+Shift+↑/↓ 或 ⌘↑/↓ 也能跳转。左边的短线用绿色、红色、灰色区分成功、失败和退出码未知，白色描边表示当前选中。最多保留 200 个标记。进入全屏程序的备用缓冲区时隐藏按钮，重开终端后清空。不会给 Shell 装脚本。见 `panels/terminal-commands.ts`。
- **长日志**　页面在 xterm 解析后按字节确认。未确认量到 128 KiB 后主机暂停发送，降到 32 KiB 或以下时恢复。暂停时仍能输入、调尺寸或关闭。见 `panels/terminal.ts`、`tools/retainnote-terminal/src/main.rs` 和 `tests/e2e/kettu-ports.spec.ts`。
- **查找**　点放大镜，或在终端聚焦时按 Ctrl+Shift+F、⌘F。支持中文宽字符与自动折行，按 Enter、Shift+Enter 前后跳转，Esc 回到终端。输出增加时会刷新匹配数。见 `panels/terminal-find.ts`。
- **怎么用**：右栏「终端」是一个真正的 shell，可以开在仓库根目录、当前页面的文件夹或资料库里；里面有 `retainnote` 命令和 `RETAINNOTE_ARTICLE` 这些环境变量。shell 退出后按任意键重开；桌面安装包自带终端程序，开发环境首次使用时由 Cargo 编译。Windows 未指定 SHELL 时使用系统命令解释器。中文照常打、照常显示：服务器从 launchd 起、没有 `LANG` 时，shell 也拿到 UTF-8 的区域（macOS 上 `en_US.UTF-8`），已经设好的不动。
- **代码**：`src/retainnote/panels/terminal.ts`、`src/retainnote/server/system/terminal-host.mjs`、`tools/retainnote-terminal/`
- **测试**：`tests/e2e/terminal.spec.ts`；`src/retainnote/server/system/terminal-host.test.mjs`；`npm run test:terminal`

### 终端里点路径打开
- **怎么用**：终端输出里的路径（可以带行号，如 `a.py:12:3`）和网址，鼠标移上去有下划线，点一下打开：网址在浏览器里开，笔记里的文件按「设置 › 通用 › 更多 › 打开文件」在 RetainNote 里开，资料库的文件在资料库里显示；笔记和资料库以外的不开。
- **代码**：`src/retainnote/panels/terminal-links.ts`
- **测试**：`tests/e2e/terminal-links.spec.ts`

### 终端选几行问 AI
- **怎么用**：在终端里选中几行，右下出「问 AI」，点了 AI 面板打开，输入框上方带着「终端 · 第 N–M 行」，和你下一句话一起发出去。
- **代码**：`src/retainnote/panels/terminal.ts`
- **测试**：`tests/e2e/terminal-links.spec.ts`

### 后台任务
- **怎么用**：PDF 识别这类后台任务显示在页面右下角：是什么、跑了多久，「日志」看输出，「取消」停掉；成功的过一会儿自己消失，出错的留着说为什么。
- **代码**：`src/retainnote/panels/task-tray.ts`
- **测试**：`tests/e2e/pdf-ocr.spec.ts`

### 显示方式和独立窗口
- **怎么用**：AI 面板、小程序的「显示方式」菜单可以选侧栏、悬浮、全屏或新窗口；新窗口是电脑自己的一个窗口，里面「放回 RetainNote」再放回来，主窗口改了笔记它会跟着知道。
- **代码**：`src/retainnote/common/layout-menu.ts`、`src/retainnote/windows/window-main.ts`、`src/retainnote/windows/retainnote-line.ts`、`src/retainnote/wiring/windows.ts`
- **测试**：`tests/layout-menu.test.ts`、`tests/e2e/mini-apps.spec.ts`、`tests/e2e/chat-page.spec.ts`

### 提示条和撤销
- **怎么用**：做完一件事底部弹一条提示（删了、移了、导入了），有的带「撤销」「打开」「查看」；出错的是红的。鼠标停在上面（或焦点在里面）时不消失，移开后重新计时。一次只显示一条：带按钮的那条不会被普通的提示挤掉（普通的排在它后面），被另一条带按钮的盖住时，等那条关了再出来（比如「整理好了」的「打开」被「已合并磁盘上的改动」的「查看」盖住）。AI 的提醒几条并成一条，里面的名字各自能点（见 ai-panel.md「它在等你、做完了的提醒」）。
- **代码**：`src/retainnote/common/toast.ts`、`src/retainnote/shell/Toast.tsx`
- **测试**：`tests/retainnote-toast.test.ts`、`tests/e2e/dialog-looks.spec.ts`

## 在页面之间走

### 后退和前进
- **怎么用**：顶栏的 ‹ › 在打开过的页面之间后退、前进，⌘[ / ⌘] 和鼠标侧键也行；删掉的页面跳过。鼠标停在上面说会去哪一页。
- **代码**：`src/retainnote/shell/TopBar.tsx`（`HistoryButton`）、`src/retainnote/pages/visits.ts`（`createVisits`）、`src/retainnote/wiring/pages.ts`（`visited`）、`src/retainnote/wiring/keys.ts`
- **测试**：`tests/e2e/navigation.spec.ts`、`tests/visits.test.ts`

### 后退、前进的页面列表和全部历史
- **怎么用**：按住 ‹ 或 ›（约半秒）、右键它、或它有焦点时按 ↓，列出这个方向能去的页面（最近的在前，最多 12 个，每个写多久前离开的），点一个直接跳过去，中间的不用一步步走；名字是页面现在的名字（改了名跟着变）。列表最后「全部历史…」打开一个能搜的框：› 能去的、现在这页、‹ 能去的，打字筛，↵ 跳过去。⌘K 的 `>全部历史…` 也能打开。照 Kettu 的 `back-forward.tsx`、`history-dialog.tsx`。
- **代码**：`src/retainnote/shell/TopBar.tsx`（`showPlaces`）、`src/retainnote/shell/dialogs/VisitsDialog.tsx`、`src/retainnote/pages/visits.ts`（`places`、`goTo`）、`src/retainnote/wiring/pages.ts`（`visited`：页面列表一变就重新起名）
- **测试**：`tests/e2e/shell-nav.spec.ts`、`tests/visits.test.ts`

### 回到上次看到的地方
- **怎么用**：回到一篇（点页面树、‹ ›、链接，或重开 RetainNote）时停在上次离开的位置，不是从头开始；记在这个浏览器里，最近 200 篇。
- **代码**：`src/retainnote/pages/reading-place.ts`、`src/retainnote/pages/scroll-anchor.ts`
- **测试**：`tests/e2e/navigation.spec.ts`

### 重开时打开上次那页
- **怎么用**：关掉 RetainNote 再打开，打开的是上次正在看的那一页。
- **代码**：`src/retainnote/state/article-session.ts`
- **测试**：`tests/e2e/page-title.spec.ts`

## 设置

### 设置窗口
- 工作区菜单 →「设置」打开通用、AI、自动帮你做、连接、插件和诊断。导航只显示图标和名称，诊断固定在底部。选中值直接在控件上看。用鼠标悬停、点击或键盘聚焦 ⓘ 可读详细说明，Esc 先收起说明。权限范围、使用限制、进度和失败提示保留在相关操作旁。低频操作在「高级」或「更多」里。
  - **通用**：语言（一行）、外观（三个缩略图：跟随系统、亮色、暗色；正文字号的每个数字用它自己的大小写）、编辑；「更多」里是打开文件。
  - **AI**：左边列出各个 AI，底下是通用（新对话默认用、便宜的模型现在用的是哪个和去「自动帮你做」选的箭头；「更多」里是重启后接着做）、识别图片、按意思搜、用量、接入更多 AI。
  - **自动帮你做**：顶上是「便宜的模型」：现在用的是哪个（还没有时「去填 key」）、「测试一下」，用哪个（自动：有 DeepSeek 的 API key 就用它；指定服务和模型；AI 面板里的 AI 和它的模型），下面是记忆的三个开关和「管理记忆…」、对话整理、简报和论文推荐。
  - **连接**：QQ、Telegram 和主动消息（几类提醒、离开多久、免打扰在「更多」里）、其他设备访问、Notion。
  - **插件**：插件开关；「高级」里是 AI 能力包、CSV 规则扩展、能力授权与审计。
  - **诊断**：文件检查、存储占用、出错记录三个标签。
- **搜索**：顶上的搜索找的是一张张卡片（「免打扰」「重启后接着做」「CSV」……，中英文关键词都行），↑↓ 选、回车跳过去：换到那一页，收着的打开，那张卡片外面亮一圈淡蓝，过一会儿淡掉。Esc 清空搜索。
- **别处打开设置**：出错卡片的「设置 › AI」、欢迎页的几种连法、⌘K 按意思搜、Notion 导入等，用的还是以前的名字（`ai-models`、`ai-search`、`notion`、`upkeep-errors`……），会落到新的那一页的那张卡片上（`src/retainnote/shell/dialogs/settings-registry.ts`）。
- **代码**：`src/retainnote/shell/dialogs/SettingsDialog.tsx`、`settings-registry.ts`（几页、每张卡片、旧名字落在哪；借了 Open Vetta 的做法，见 `THIRD_PARTY_NOTICES.md`）、`settings-parts.tsx`（卡片、一组设置项和一行设置项、ⓘ、状态图标、「高级」「更多」、标签；一行和一组照 Open Vetta 的 `SettingRow`、`SettingSection` 的样子重写）
- **测试**：`tests/e2e/settings.spec.ts`

### 记忆窗口
- **怎么用**：记忆自己一个窗口：⌘K `>记忆`、AI 面板里「记下了」卡片的「查看记忆」、夜里整理后的提示「看看」、设置 › 自动帮你做 › 记忆 ›「管理记忆…」都打开它。上面是上次整理怎么样和「现在整理」，再是整理的建议（同意、不要），然后一条条的记忆、改动记录、已归档。三个开关（让 AI 记东西、对话后问要不要记住偏好、每天夜里整理）在设置里，窗口右上角「记忆的开关」点过去。
- **代码**：`src/retainnote/shell/dialogs/MemorySettings.tsx`（`MemoryDialog`）、`MemorySwitches.tsx`、`ask.ts`（`openMemory`）
- **测试**：`tests/e2e/memory.spec.ts`、`tests/e2e/agent-memory.spec.ts`

### 外观：亮色、暗色、跟随系统
- 键盘操作时，用 Tab 进入外观、正文字号或季节主题选项组，方向键切换并立即预览，Home 和 End 选第一项和最后一项。关闭季节动效后会跳过季节主题。
- **怎么用**：设置 › 通用 › 外观选「亮色」「暗色」或「跟随系统」，马上生效，独立窗口、小程序和博客页面一起变；⌘K `>切换亮色 / 暗色` 一下切换。别的设备上只能看不能改。
- **代码**：`src/retainnote/shell/dialogs/ThemeSettings.tsx`、`src/retainnote/common/appearance.ts`、`src/retainnote/server/appearance-settings.mjs`
- **测试**：`tests/e2e/theme.spec.ts`、`tests/e2e/design-palette.spec.ts`、`src/retainnote/server/routes/settings-appearance.test.mjs`

### 正文字号
- **怎么用**：设置 › 通用 › 外观 › 正文字号，14 到 20（默认 16），只改页面正文的字，侧栏菜单不变；整个窗口放大缩小用 Mac 应用的 ⌘= ⌘-。
- **代码**：`src/retainnote/common/text-size.ts`、`src/retainnote/shell/dialogs/ThemeSettings.tsx`
- **测试**：`tests/e2e/theme.spec.ts`

### 编辑偏好
- **怎么用**：设置 › 通用 › 编辑：打字时自动配对括号和引号、中英文之间自动加空格，两个开关，马上生效。
- **代码**：`src/retainnote/shell/dialogs/EditingSettings.tsx`、`src/retainnote/common/typing-settings.ts`
- **测试**：`tests/e2e/editor-input.spec.ts`

### 语言
- **怎么用**：设置 › 通用 › 语言（最上面一行），选一种或「跟随系统」，选了就生效，存在本机；服务器说的话（比如出错原因）也按这个语言。
- **代码**：`src/retainnote/shell/dialogs/LocaleSettings.tsx`、`src/retainnote/server/locale-settings.mjs`、`src/retainnote/locale.ts`、`packages/i18n/`
- **测试**：`tests/e2e/locale.spec.ts`

### QQ、Telegram 和主动消息
- **怎么用**：在「设置 › 连接 › QQ、Telegram 和主动消息」扫码或填 AppID 绑定 QQ 机器人。在 QQ 主动发问会收到回复。「主动告诉你」里开启的计算、AI 回合结束和等待、定时任务、简报、推荐和 AI 留言都可以发到 QQ，遵循离开状态和免打扰设置。回合结束只发标题，电脑上发起的审批回 RetainNote 处理。「发一条测试」只发 QQ。
- **Telegram**：同一张卡片里的 Telegram 机器人：在 Telegram 里找 @BotFather 发 /newbot 建一个机器人，把它给的 token 填进「填机器人的 token」，保存就开始收消息（长轮询 `getUpdates`，不用公网地址）；点「拿绑定码」，打开显示的 `t.me/<机器人>?start=<码>` 按「开始」（或者发 `/start <码>`、「绑定 <码>」），这个私聊就是主人（10 分钟内有效；群里的消息不理）。命令 `/help` `/stop` `/status` `/new <话>`，和 QQ 的「帮助」「停」「状态」「新对话」一样；只认文字，图片、语音回一句收不了。发过去的是纯文字（Markdown 记号去掉），超过 4096 字分几条；Telegram 说 429 就按它说的等一次再发；明确拒绝（4xx，除了 408、429）算没发出去，「帮我留意」过一会儿再试。连不上 api.telegram.org 时，在「API 地址」填自己的反向代理（只能 https，本机的可以 http）。token 只存在笔记文件夹的设置里（`telegramBot`），页面上只显示「已设置」。「发测试消息」只发 Telegram。测试服务器只连本机的替身（`telegram-stand-in.mjs`），不连真的 Telegram。「主动告诉你」里开启「AI 做完了」时，AI 回合结束也会在 Telegram 发一条标题提醒，遵循离开状态和免打扰设置。[配置与部署](../interest-worker.md)
- **助手**：手机上说的话都进同一个对话「助手」（2026-12-04 以前叫「QQ 上的对话」，标记 `channel: 'qq'`；看到旧的就改标成 `assistant`，没改过名的改叫「助手」），由和平台无关的「助手」管：排队、交给 AI、答完发回原来那个平台；每句话记着从哪来（`via: 'qq'`，没有就是在 RetainNote 里打的，回合结束按通知设置发送标题）。在左下角工作区菜单选「助手」打开它（`POST /api/retainnote/assistant/open`，没有就新建；`GET /api/retainnote/assistant` 给对话和各渠道连没连上）。「消息」里记下的每条通知都放进这个对话（`notified`，带 `inbox`、`outcome`），关于它自己的（它自己这一轮做完）不放；还没有对话时先攒着，新建时放进去，并带上「消息」里最近的几条（不再告诉 AI）。每轮只告诉 AI 最近 10 条没告诉过的通知，更早的只标成告诉过。其他对话的「AI 做完了」等回合结束卡片只供查看，发消息时不会自动交给 AI。QQ 里「新对话」（Telegram 里 `/new`）：之前的改名「助手（12-04 之前）」，回到 AI 问答的列表里。QQ、Telegram 只负责收和发（`assistant.addChannel`，`via: 'qq'` / `'telegram'`），在哪个平台问的答完只发回那个平台；以后接微信再写一个收发的部分。连接测试、「帮我留意」的发现发到每个连好的平台；「消息」里记下发到了哪些（`channels`）。「帮我留意」的发现先交给开着的 RetainNote（`POST /api/retainnote/notify/found`，只收本机的，5 分钟一条、一天 12 条），进「消息」和助手对话再发到手机；RetainNote 没开或它的 QQ 没连上时才直接发 QQ。
- **代码**：`src/retainnote/shell/dialogs/ReachSettings.tsx`、`TelegramSettings.tsx`、`src/retainnote/wiring/presence.ts`、`src/retainnote/server/notify/`（`assistant.mjs` 助手，`assistant-messages.mjs` 发到手机的文字和命令，`qq-link.mjs` QQ 的收发，`telegram-link.mjs`、`telegram-bot.mjs` Telegram 的收发），`src/retainnote/server/routes/telegram.mjs`
- **测试**：`tests/e2e/reach.spec.ts`

### 出错记录
- **怎么用**：设置 › 诊断 › 出错记录（标签）：RetainNote 页面里没被处理的错误，最近的在前，点开看调用栈、在哪个页面、什么浏览器；「复制全部」贴给 AI 查，「清空」先问一句。
- **代码**：`src/retainnote/shell/dialogs/ErrorsSettings.tsx`、`src/retainnote/common/page-errors.ts`、`src/retainnote/server/system/page-errors.mjs`
- **测试**：`tests/e2e/safe-start.spec.ts`；`src/retainnote/server/system/page-errors.test.mjs`

## 启动、安全模式和磁盘上的改动

### 桌面版单独更新界面和服务
- **怎么用** 在构建时指定了发布公钥的 Electron 版中，已签名的本机更新或配置的 HTTPS 更新会在后台检查。页面树、侧栏标签、AI 回答和工具栏、部分设置和编辑器视图可以单独替换。正在操作的表单和忙碌的 AI 会暂缓切换。安全模式跳过当前页面的界面更新。22 个后端业务模块都能独立发布并在线切换兼容的处理逻辑，保留在途请求、协同连接和运行中的任务。这些模块也都能在资源兼容时在线交接服务实例，保留当前页、选区、AI 会话和事件订阅。采样器、文件监听和 AI 进程管理器等常驻资源也能在线替换。正在处理的写入或索引完成后自动重试。主服务的路由、请求分发和模块交接逻辑可通过 `server-kernel` 在线更新或回退，保留现有连接和业务模块版本。引导层、宿主接口或原生依赖变化时仍需更新桌面包。支持的 38 个入口和恢复步骤见[模块更新](../../tools/hot-update/README.md)。
- **代码** [界面](../../src/retainnote/updates/views.tsx)、[更新服务](../../src/retainnote/server/updates/runtime.mjs)、[后台模块](../../src/retainnote/server/updates/backend.mjs)。
- **测试** [生产包](../../tools/hot-update/production.test.mjs)、[视图回退](../../tests/e2e/hot-views.spec.ts)、[Agent 进程](../../src/retainnote/server/agent-process/agent-process.test.mjs)。

### 安全模式
- **怎么用**：地址后面加 `?safe`，或连着两次没启动完，RetainNote 就不载入插件启动，顶上一条「安全模式：这次没有载入插件」，页面照常能写能存；点「正常启动」回去。
- **代码**：`src/retainnote/safe-mode.ts`（`safeModeNow`、`showSafeModeBar`）
- **测试**：`tests/e2e/safe-start.spec.ts`

### 启动不了、一块界面出错时
- **怎么用**：页面代码没跑起来时，过几秒盖上一层「RetainNote 没能启动完」，可以「重新加载」或「最小启动」（安全模式），45 秒还没好也会出现、可以「继续等」；某一块界面画坏了只那一块写「这一块出错了」带「重新加载」，别的照常。代码在页面开着时更新了，页面自己重载一次。
- **代码**：`src/retainnote/page/early-watch.mjs`、`src/retainnote/common/page-errors.ts`、`src/retainnote/page/render.tsx`
- **测试**：`tests/e2e/safe-start.spec.ts`

### 磁盘上的改动
- **怎么用**：终端、Finder、别的编辑器或 AI 改了笔记，RetainNote 自己跟上：新加的文件出现在文件面板，新建的页面进页面树，正打开的那篇把改动合进来（光标和位置不动，⌘Z 一步撤回），提示「已合并磁盘上的改动」，「查看」逐处接受或拒绝。
- **代码**：`src/retainnote/wiring/disk-changes.ts`（`followDisk`）、`src/retainnote/common/disk-events.ts`、`src/retainnote/server/articles/blog-watcher.mjs`、`src/retainnote/pages/review-bar.ts`
- **测试**：`tests/e2e/disk.spec.ts`；`src/retainnote/server/articles/blog-watcher.test.mjs`、`tests/incremental-sync.test.ts`

### 你和磁盘改了同一块
- **怎么用**：你没保存的改动和磁盘上的改动碰在同一块时，正文上方列出这几块，「你的」「磁盘上的」并排、不同的字标出来，选「用你的」「用磁盘上的」或「两个都留」；选完之前不自动保存，两边的版本都先存进历史版本。
- **代码**：`src/retainnote/pages/merge-review.ts`、`src/retainnote/state/article-session.ts`
- **测试**：`tests/e2e/disk.spec.ts`

### 建立索引的进度
- **怎么用**：「按意思搜」在后台给笔记、资料库和 AI 对话建索引超过一会儿时，左栏「更多」下面出一条进度「建立索引 12/80」，建完就消失。对话只会在 Agent 明确指定搜索范围时出现在结果里。
- **代码**：`src/retainnote/wiring/indexing-progress.ts`（`showIndexingProgress`）、`src/retainnote/shell/Sidebar.tsx`
- **测试**：无

## Mac 应用

### 打开 Mac 应用
- **怎么用**：用 `tools/retainnote-app/build.sh` 装好 RetainNote.app，从启动台或程序坞打开，不用开终端：服务器已经在跑就用它，没有就自己起一个，退出应用（哪怕崩溃）时跟着停；服务器自己意外停了会再起。服务器用登录 shell 的环境，node、conda 里的程序都找得到。
- **代码**：`tools/retainnote-app/src/main.rs`（`find_or_start`、`start_in`、`login_env`、`watch_started`）
- **测试**：无

### 窗口：关掉是藏起来、缩放、记住位置
- **怎么用**：关掉窗口（红色按钮，或只剩一个标签时按 ⌘W）只是藏起来，点程序坞图标马上回来，⌘Q 才退出；⌘= ⌘- ⌘0 整个窗口放大缩小还原，下次还是这个大小；主窗口和 AI、小程序的独立窗口都记得上次的大小位置，那块屏幕不在了就用默认的。
- **代码**：`tools/retainnote-app/src/main.rs`（`menu`、`set_zoom`、`place_of`、`open_own_window`）
- **测试**：无

### 链接、下载、对话框和通知
- **怎么用**：新标签打开的链接、「打开博客」在默认浏览器里开，下载的文件放进「下载」；删除、合并这类要确认的事用 Mac 自己的对话框问；计算跑完、AI 做完或在等你，窗口不在前面时发到通知中心。
- **代码**：`tools/retainnote-app/src/main.rs`（`open_outside`、`downloads`）、`tools/retainnote-app/src/dialogs.rs`、`tools/retainnote-app/src/notice.rs`、`src/retainnote/common/system-notice.ts`
- **测试**：`tests/e2e/jobs.spec.ts`

### 启动失败时用上次能用的版本
- **怎么用**：代码改坏了、RetainNote 起不来时，应用的启动页写出最后的输出，提出「用上次能正常启动的版本」（以安全模式打开那一版，笔记还是你的），或「再等等」。
- **代码**：`tools/retainnote-app/src/main.rs`（`offer_rescue`、`rescue`、`prepare_rescue`）、`src/retainnote/server/system/last-good.mjs`
- **测试**：`src/retainnote/server/system/last-good.test.mjs`

## 其他设备访问

### 别的电脑和 iPad 用这台 Mac 上的 RetainNote
- **怎么用**：Mac 上设置 › 连接 › 其他设备访问，打开开关，下面列出局域网和 Tailscale 的地址；「配对一台设备」出二维码和配对码（几分钟内有效，只能用一次）。别的电脑浏览器打开地址、核对证书指纹、输配对码；iPad 用 RetainNote 的 App 扫码。配对过的设备列在下面，可以「移除」；开关、配对、移除只能在 Mac 上做。
- **对话同步接口**：各设备打开同一个对话 ID，`GET /api/retainnote/conversations/:id/events` 第一次连上时先发一份完整快照（`all`），再推后续消息；每条消息带编号（SSE 的 `id`）。断线回来（手机切到后台、网络断一下）时浏览器带上最后收到的编号（`Last-Event-ID`；页面自己重开时是 `?since=`），服务器只补发漏掉的，再发 `resumed`；补不上（服务器重启过、对话重新读入、断得太久，最近 2000 条以外）就照旧发完整快照。代码：`packages/agents/conversation-events.ts`。测试：`packages/agents/test/conversation-events.test.mjs`、`src/retainnote/server/ai/conversation-resume-route.test.mjs`、`tests/e2e/multi-device.spec.ts`。
  页面可以用 `?features=` 说它还能接什么（照 Kettu 的做法，`packages/agents/conversation-pages.ts`），不说的照旧：
  - `pages`：`all` 里只给最新一页（至少 60 条，往前补到那一轮开头，最多 500 条），`older` 是这页第一条的 id（没有更早的是 null）；往上翻用 `GET /conversations/:id/items?before=<id>` 拿前一页（`{ items, older }`）。
  - `digests`：已经结束的工具调用里，长的输出（超过 1 KB）、输入（超过 2 KB）、改动（新旧合起来超过 8 KB）留空，改在 `digest` 里说多长、几行、加减了几行；点开时用 `GET /conversations/:id/items/:item` 拿完整的一条。拿前一页时加 `&digests=1`。
  - `output`：命令每多打印一段，只推 `{ type: 'output', id, text }`（接在那个工具调用的 `output` 后面），不再把整个工具调用连同全部输出重推一遍；别的字段也变了（结束了、出了退出码）照旧推整条 `item`。
  测试：`packages/agents/test/conversation-pages.test.mjs`。页面共用的 `GET /api/retainnote/events` 在连接时及对话新增、改名、删除或重排时发 `conversation-list`，前端收到后可重新读取对话列表。主机保存和运行会话，配对设备需要连到这台主机。
- **两台设备同时开着**：对话的内容、一轮进行中的样子、等你批准的卡片在哪台上点都行（另一台上的卡片随之消失）；一台上新建、改名、删掉对话，另一台的列表跟着变（页面收到 `conversation-list` 就重读列表）；正开着的对话在别处删掉了，这台上说「这个对话在别处删掉了」并换到最近的对话（整页时）或新对话。笔记：一台保存后另一台马上合进来；这边正在写也照样合，不进「查看/审阅」，只轻轻提示「我的 iPad 上改了这一页，已合进来」（这台 Mac 上的另一个窗口写的说「另一个窗口里」）；两台改了同一处时让你选，选项写「用我的 iPad 上的」而不是「用磁盘上的」。打开「实时协同（试验）」后，同一页在两台上边打边同步、看得到对方的光标和名字，不用再选（见 [editor.md](editor.md)「实时协同（试验）」）。服务器记着每一页最后一版是哪个页面、哪台设备存的（`server/articles/last-writers.mjs`，只记在内存里；设备名由其他设备访问的入口带上 `x-retainnote-device`），AI、终端、Finder 改的照旧说「磁盘上的改动」。跟人走、存在服务器上的（`src/retainnote/server/author-prefs.mjs`：常用模型、自定义侧栏在设置文件的 `authorPrefs` 里，没发的字在 `chats/drafts.json`；页面共用的事件流发 `prefs`、`chat-draft`，`src/retainnote/common/shared-prefs.ts`、`chat-drafts.ts` 跟着改，本机浏览器里也留一份，第一次打开时浏览器里有、服务器上没有的送上去）：常用模型、自定义侧栏、输入框里没发的字（规则见 [ai-panel.md](ai-panel.md)「每个对话自己的草稿」）。各台自己存的（本机浏览器里）：面板布局和宽度、页面的常用（顶栏的 ☆）。测试：`tests/e2e/multi-device.spec.ts`、`tests/e2e/author-prefs.spec.ts`。
- **笔记断线重连**：同一主机上的页面事件流用 `Last-Event-ID` 补发断线期间的文件变化，页面树和打开的笔记自动跟上。主机重启或游标过期时，重新读取列表和正在看的笔记，编辑器按现有合并规则保留未保存的字。主机在内存里留最近 128 批文件变化。
- **其他设备在看什么、接力**：左栏底部（工作区名称上面）列出别的开着 RetainNote 的页面：别的设备写它配对时的名字（「我的 iPad」），在 iPad 上看这台 Mac 的写 Mac 的名字，这台电脑上的另一个窗口写「另一个窗口」；后面是它在看什么（「在看《某篇》」「在聊「某个对话」」），图标旁一个小圆点，绿的是正在用的那台。点一行，这里就打开它在看的那篇或那个对话。最多列 3 个，多的写「还有 N 个」；没有别的就不显示。每个页面换了看的东西 2 秒内说一声、平时每 25 秒说一声、关掉时说一声（`navigator.sendBeacon`），服务器 70 秒没听到就当它走了；只记在内存里（`server/devices-here.mjs`，事件流 `devices`）。代码：`src/retainnote/wiring/devices-here.ts`、`src/retainnote/shell/DevicesHere.tsx`。测试：`tests/e2e/devices-here.spec.ts`、`src/retainnote/server/devices-here.test.mjs`。
- **代码**：`src/retainnote/shell/dialogs/RemoteSettings.tsx`、`src/retainnote/server/remote/remote-access.mjs`、`src/retainnote/server/remote/pairing-page.mjs`
- **测试**：`tests/e2e/remote-access.spec.ts`；`src/retainnote/server/remote/remote-access.test.mjs`

### iPad 和手机上的界面
- **怎么用**：触屏上，鼠标悬停才出现的按钮一直显示（淡一些）：页面树每页的 ＋ ⋯ 和折叠三角（三角在图标前面）、页头的「添加图标」「添加封面」、封面的按钮、代码块的语言和复制、图片的工具、文件卡片的 ⋯、数据库的行把手、打开、计算、看板列的按钮、AI 面板里消息的按钮、回答块的把手、复制；按钮和菜单行至少 40px 高，输入框 16px 字（iOS 不会放大页面）。屏幕键盘弹出时页面高度减掉键盘（`--kb`），光标、AI 输入框、菜单留在键盘上面；电脑上不变。窄于 720px（手机）左栏是抽屉：顶栏按钮打开，点旁边的灰色区域、向左滑或打开一页就收起；设置窗口变成一列（分类在上面横着滑），选图标、选封面、⌘K 不超出屏幕，整页不会左右滚。
- **代码**：`src/retainnote/page/touch.css`、`src/retainnote/common/keyboard-inset.ts`（`trackKeyboardInset`）、`src/retainnote/shell/narrow-drawer.ts`、`src/retainnote/editor/database/database.css`（末尾）、`src/retainnote/shell/dialogs/SettingsDialog.tsx`；照 Ramet 的 `mobile.css`、`viewport.ts` 改写
- **测试**：`tests/e2e/touch.spec.ts`、`tests/touch.test.ts`

### 添加到主屏幕
- **怎么用**：iPad、手机的浏览器里「添加到主屏幕」，图标是 Mac 应用的图标，名字 RetainNote，打开后没有浏览器的地址栏。没有 service worker，什么都不缓存在设备上：每次都从这台 Mac 上的 RetainNote 取，不会用到旧代码；离线打不开。iOS 上主屏幕的网页和 Safari 不共用 cookie，第一次打开要再配对一次。
- **代码**：`public/retainnote.webmanifest`、`public/apple-touch-icon.png`、`public/retainnote-192.png`、`public/retainnote-512.png`、`src/retainnote/page/render.tsx`（`HOME_SCREEN`）
- **测试**：`tests/e2e/touch.spec.ts`（页面带着 manifest）

### iPad App
- **怎么用**：用 Xcode 把 `tools/retainnote-ipad/` 装到 iPad，扫 Mac 上的配对二维码，以后直接打开；只认二维码里那张证书，局域网里也不会被别人看到或改掉。
- **代码**：`tools/retainnote-ipad/RetainNote.swiftpm/App/`
- **测试**：无

## 半成品

### 别的语言
- **怎么用**：设置 › 通用 › 语言的开关、`t()` 和翻译表的路子都做好了，但现在只有中文一种（`packages/i18n/locales/index.mjs` 里没有登记别的语言），选单里只有「跟随系统」和「中文」。
- **代码**：`packages/i18n/locales/index.mjs`、`src/retainnote/shell/dialogs/LocaleSettings.tsx`
- **测试**：`tests/e2e/locale.spec.ts`

### 内置浏览器（已下线）
- **怎么用**：右栏「浏览器」标签先下线了（2026-12-14）：不注册标签，Electron 不启动标签宿主和桥接，服务器也不注册 AI 的浏览器工具；实现都保留（`registerNativeBrowser` 首行返回、主进程不再调 `attachBrowserServices`），恢复时删掉这两处守卫即可。Tauri 的 `sidebar_browser` 也随同一入口下线。
- **代码**：`src/retainnote/panels/native-browser.tsx`、`tools/retainnote-electron/src/browser-tabs.ts`、`tools/retainnote-electron/src/cdp-bridge.ts`、`src/retainnote/server/capabilities/electron-browser.mjs`
- **测试**：`tests/e2e/native-browser.spec.ts`（整文件跳过）；`tools/retainnote-electron/src/*.test.ts`、`tools/retainnote-electron/test/`（纯单元仍跑）

### Electron 版桌面应用
- **怎么用**：除了 Tauri 的 RetainNote.app，还有一个 Electron 的壳（`tools/retainnote-electron/build.sh`）：同样起或复用服务器、关窗藏起来、⌘= ⌘- ⌘0、记住窗口位置、启动失败用上次能用的版本。内置浏览器已下线（见上一条）。README 里没写怎么装，带账号的网页操作还要单独验收（`docs/plans/electron-browser.md`）。
- **代码**：`tools/retainnote-electron/src/main.ts`、`tools/retainnote-electron/src/browser-tabs.ts`、`tools/retainnote-electron/src/cdp-bridge.ts`
- **测试**：`tests/e2e/native-browser.spec.ts`；`tools/retainnote-electron/src/*.test.ts`、`tools/retainnote-electron/test/`
