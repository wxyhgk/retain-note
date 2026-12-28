# 插件块和插件功能

`plugins/` 里每个文件夹是一个插件（内核 `packages/kernel`，写法见 [plugins/README.md](../../plugins/README.md)）。下面按插件列出现在用户能用到的功能；数据库和小程序不是插件，也放在这里。

`plugins/` 里的插件**默认全部打开**，没有默认关着的；作者可以在「设置 › 插件」里关掉任何一个。

## 插件的开关和自己写插件

### 设置 › 插件：开关每个插件
- **怎么用**：左栏底部菜单「设置 › 插件」列出每个插件：一句话说明、在哪些环境里（构建、博客页面、RetainNote、开发服务器）、现在怎样（运行中、没能启动的原因、在等服务），右边一个开关。关掉马上生效，不用刷新；块插件关掉后，那种代码块显示成普通代码。开关只管 RetainNote，博客构建照常用全部插件。
- **代码**：`src/retainnote/shell/dialogs/PluginSettings.tsx`（`PluginSettings`）、`src/retainnote/server/plugin-settings.mjs`（`PluginSettings`，存在 `.retainnote-settings.json` 的 `plugins.disabled`）、`src/retainnote/plugins.ts`（`setRetainNotePluginEnabled`、`retainnotePluginInfo`）
- **测试**：`tests/e2e/plugins-dialog.spec.ts`

### 插件块在剪贴板上（clipboard）
- **怎么用**：插件块可以说自己复制出去是什么（`clipboard.html`：给 Word、网页的图）、贴进表格格子是哪一行字（`text`）、`@file` 以外还用到哪些文章文件（`files`：复制到另一页时一起带过去）、贴进来时怎么变成自己的（`adopt`）。化学块、能量图复制出去是图加源码；计算块贴进来换新 id；本机视频的文件和封面跟着去另一页。见 `plugins/README.md`。
- **代码**：`packages/kernel/retainnote.ts`（`RetainNoteBlock.clipboard`）、`packages/editor-kit/clipboard/blocks.ts`（`BlockClipboard`、`pictureOf`）
- **测试**：`tests/e2e/block-clipboard.spec.ts`

### 插件热插拔：改了立刻生效
- **怎么用**：在 `plugins/` 里新建、修改、删除一个插件文件夹，RetainNote 不刷新就把它撤下再装上，右下角提示「已重新载入插件：…」；启动失败用红字说原因，改好后自动再试。块插件改了，正文用新块重画，没保存的输入不丢。
- **代码**：`src/retainnote/plugins.ts`（`reload`、`syncPlugins`）、`src/retainnote/plugin-modules.ts`（`pluginLoaders`）
- **测试**：`tests/e2e/hot-plugins.spec.ts`；`packages/kernel/test/kernel.test.ts`

### 插件加的页签、按钮、命令、快捷键
- **怎么用**：插件可以在右栏加页签、在左栏加按钮、在斜杠菜单的「插件」组和右上角 ⋯ 菜单里加命令、挂快捷键；⌘K 输入 `>` 也能找到这些命令。插件关掉，这些一起消失。
- **代码**：`src/retainnote/plugin-ui.ts`（`showPluginUi`、`runCommand`）、`packages/kernel/ui.ts`（`Panels`、`Commands`、`RESERVED_KEYS`）
- **测试**：`tests/e2e/plugin-ui.spec.ts`；`packages/kernel/test/ui.test.ts`

### 用插件改外观
- **怎么用**：自己写一个只有 `retainnote.ts` 的插件，用 `ctx.theme.set({ 'editor-width': '720px' })` 改设计变量（正文宽度、字号、颜色……），或用 `ctx.styles.add(css)` 加一段 CSS；关掉插件就恢复原样。变量名写错会直接报错并列出全部名字。
- **代码**：`packages/kernel/theme.ts`（`DESIGN_TOKENS`）
- **测试**：`packages/kernel/test/theme.test.ts`；`tests/e2e/hot-plugins.spec.ts`

### 改装：让 AI 改 RetainNote 自己
- **怎么用**：在 AI 面板里说「回答下面加一个『存进笔记』按钮」「把复制改叫拷贝」「藏掉另开对话」这类话，AI 先看屏幕上有哪些位置（UI 地图），写一个改装；写之前在对话里问你「允许 / 不要」（只问这一次：AI 自己对这几个工具要的权限 RetainNote 直接给了），写完马上生效（不刷新），对话里留一张「改了什么」的卡片（哪个改装、第几版、改了哪些文件），点「撤销」回到改之前。改装出错（画的时候抛错、编译不过）会被自动关掉，RetainNote 自己的按钮照常显示，错误回给 AI；地址加 `?safe` 一个改装都不载入。「设置 › 插件」里插件下面单独一块「改装」：每个的说明、第几版、状态、「撤销」（再点往前撤）、开关。改装存在代码旁边的 `.retainnote-mods/`（不进 git、不在笔记里），每次改动一个版本。
- **代码**：`src/retainnote/server/mods/mods.mjs`（`Mods`：文件、版本、esbuild 编译、页面报的状态）、`mods-capability.mjs`（AI 的 `mods.*` 能力和说明 `modsApi`）、`src/retainnote/server/routes/mods.mjs`、`bin/retainnote-mcp.mjs`（`mods_*` 工具）、`src/retainnote/mods.ts`（页面载入、热替换、出错关掉）、`src/retainnote/shell/dialogs/ModSettings.tsx`、`src/retainnote/ai/panel/ModChange.tsx`
- **测试**：`src/retainnote/server/mods/mods.test.mjs`；`tests/e2e/mods.spec.ts`、`tests/e2e/mods-webkit.spec.ts`

### 界面上的位置（ctx.ui）
- **怎么用**：插件和改装用 `ctx.ui.add(位置, 按钮或 draw)`、`replace(id, …)`、`hide(id)`、`text(原文, 换成)` 改 RetainNote 自己的界面；每个位置和 RetainNote 自己的每样东西有固定的名字（元素上的 `data-slot`、`data-ui-id`）。现在开放的是 AI 面板（单独的 AI 窗口里也一样）：回答下面的按钮、你说的话下面的按钮、输入框上面那一排、面板顶上那一栏、每一轮的头、⋯ 菜单、欢迎页上「怎么连上」的卡片、对话里的卡片（AI 问你的、出错、提示、倒计时；「要不要允许」那张锁着，改装不能换、藏、替你点，CSS 也藏不掉它）、每一步（按工具名换掉它的卡片，并成一组的也行）。位置表见 `plugins/README.md`「改装」。
- **代码**：`packages/kernel/slots.ts`（`Ui`）、`packages/kernel/slots-list.mjs`（位置和 id）、`src/retainnote/slots/Slot.tsx`（`SlotItems`、`SlotOne`，每个放进来的东西一个出错边界）、`src/retainnote/slots/slot-host.ts`（UI 地图、换字）、`src/retainnote/windows/window-mods.ts`（单独的 AI 窗口）
- **测试**：`packages/kernel/test/slots.test.ts`；`tests/e2e/mods.spec.ts`

### 安全模式：不载入插件也能打开
- **怎么用**：地址后面加 `?safe`，或连续两次没能正常启动时，RetainNote 不载入任何插件，顶上一条说明，文章照常能写能存；点「正常启动」把插件装回来。
- **代码**：`src/retainnote/safe-mode.ts`（`safeModeNow`）、`src/retainnote/plugins.ts`（`startRetainNotePlugins` 的 `safe`）
- **测试**：`tests/e2e/safe-start.spec.ts`

## 化学（chemistry）

### 化学块：SMILES、SDF、XYZ、GJF、Cube
- **怎么用**：斜杠菜单「化学」一组里选「化学 SMILES / SDF / XYZ / GJF / Cube」插入一块，或直接打 ```` ```smiles ```` 之类的代码块开头；块里画出分子：平面的（SMILES、2D 的 SDF/MOL）用 RDKit 画，三维的（XYZ、GJF、3D SDF）可以拖动旋转。博客上画得一样。
- **代码**：`plugins/chemistry/retainnote.ts`（`apply`）、`plugins/chemistry/crepe-science-block.ts`（`scienceBlockPlugins`）、`plugins/chemistry/science-block.ts`（`SCIENCE_BLOCK_KINDS`）、`packages/science/parsers/molecule-block.ts`（`MOLECULE_LANGUAGES`）、`packages/science/browser/science-renderer.ts`、`plugins/chemistry/page.ts`
- **测试**：`tests/e2e/chemistry.spec.ts`、`tests/e2e/slash-menu.spec.ts`；`plugins/chemistry/test/science-retainnote-block.test.ts`、`plugins/chemistry/test/science-slash-menu.test.ts`、`plugins/chemistry/test/build.test.ts`、`packages/science/test/parsers.test.ts`、`packages/science/test/rendering.test.ts`

### 结构的窗口：「结构」和「源码」两个页签
- **怎么用**：单击或用方向键走到化学块，整块选中（不打开东西），再按方向键接着走；双击、按回车或点块上的「编辑」打开它的窗口；斜杠菜单新建的块直接打开：「结构」页签里画或改结构，「源码」页签里直接写，旁边边写边预览。关窗口时块是空的就自动删掉（像 Notion）。
- **代码**：`plugins/chemistry/science-sheet.ts`（`openScienceSheet`）、`plugins/chemistry/crepe-science-block.ts`、`packages/editor-kit/blocks/block-edges.ts`（`intoCode`）
- **测试**：`tests/e2e/chemistry.spec.ts`、`tests/e2e/editor-caret.spec.ts`

### 平面结构编辑器（Structura）
- **怎么用**：SMILES 或 2D 的 SDF/MOL 块，打开窗口的「结构」页签就是结构式编辑器（chem-structura），画好的结构写回块里：SMILES 写回 SMILES，SMILES 写不下的（如通用基团）改成 SDF；SDF 块写回 MOL。编辑器的菜单、弹框都在窗口里正常能点。
- **代码**：`plugins/chemistry/structure-editor.ts`、`plugins/chemistry/structura-style.ts`（`adoptStructuraStyle`）、`plugins/chemistry/science-sheet.ts`（`structureDrawing`）
- **测试**：`tests/e2e/structure.spec.ts`；`plugins/chemistry/test/structura-style.test.ts`

### 平面结构变成三维（生成三维结构）
- **怎么用**：SMILES 块的窗口里点「生成三维结构」，交给 RetainMol 生成三维构象、补上氢，块变成三维 SDF。
- **代码**：`plugins/chemistry/science-sheet.ts`（`make3D`）、`plugins/retainmol/frame.ts`
- **测试**：`tests/e2e/structure.spec.ts`

### 三维结构用 RetainMol 改
- **怎么用**：XYZ、3D SDF 块双击打开窗口，「结构」页签里是 RetainMol，改动写回块里（XYZ 或 MOL）。在 RetainMol 里建了原子组（有名字、有颜色的一组原子）时，MOL 块改成 SDF，组存在 SDF 的数据字段 `> <RetainMol.atomGroups>` 里，下次打开组还在；XYZ 块存不下组，窗口底部会说。
- **代码**：`plugins/chemistry/science-sheet.ts`（`editableIn3D`、`sdfInfo`）、`plugins/retainmol/frame.ts`、`plugins/retainmol/retainnote.ts`
- **测试**：`tests/e2e/chemistry.spec.ts`

### 块菜单：换格式、编辑源码、复制、删除
- **怎么用**：化学块左边拖动手柄（或块上 ⋯）的菜单里有「编辑源码」（打开窗口停在「源码」）、换成 SMILES / SDF / XYZ / GJF / Cube、复制、删除；斜杠菜单「化学」组里还有「删除当前块」。
- **代码**：`plugins/chemistry/retainnote.ts`（`chemistryMenu`）、`plugins/chemistry/science-block-menu.ts`（`dispatchScienceAction`）、`plugins/chemistry/science-slash-menu.ts`（`scienceSlashEntries`）
- **测试**：`tests/e2e/chemistry.spec.ts`；`plugins/chemistry/test/science-retainnote-block.test.ts`

### 结构来自文章里的文件（@file）
- **怎么用**：块里写 `@file ./assets/水.xyz` 就画这个文件，编辑器里和博客上都和把内容写进块里一样（二维或三维、尺寸、存下的视角）；`sdf`、`mol` 看文件内容决定画二维还是三维，`.smi` 和二维的 `.sdf` 里有多个结构时画第一个并说明；把 `.xyz`、`.sdf`、`.mol`、`.smi`、`.gjf`、`.cube` 等文件拖进正文或从文件栏插入，自动变成这样的块，文件栏里用 ⬡ 标出。路径不对、文件不在、是空的、超过 8 MB、三维超过 4000 个原子或读不懂时文章照常打开，那一块说明原因。
- **代码**：`plugins/chemistry/retainnote.ts`（`files`）、`packages/science/browser/molecule-renderer.ts`（`hydrateMoleculePreview`）、`packages/science/parsers/resource-text.ts`、`packages/science/parsers/resource-reference.ts`、`packages/science/browser/resource-context.ts`（`fetchScienceResource`）
- **测试**：`tests/e2e/molecule-files.spec.ts`、`tests/e2e/editor-files.spec.ts`、`tests/e2e/chemistry.spec.ts`

### 播放多帧轨迹
- **怎么用**：xyz 里有多帧（优化、动力学、IRC 的轨迹，各帧原子一样），图下面多一行「播放」、拖动条和「第 3 / 120 帧」；文件里每帧第二行写了能量之类的，也跟着显示。拖动条能用方向键、Home、End。放到最后一帧停下，再点从头放；每帧 0.18 秒，帧数多时放快，全程最多约 20 秒，画不过来就跳帧。键按当前这一帧的距离算，断开、生成都看得见。不会自己播放；放到哪一帧不写进文章，重新打开从第一帧开始。博客上一样。
- **代码**：`packages/science/browser/frame-player.ts`（`createFramePlayer`：计时，计算结果的「路径」也用它；`mountFrameControls`：图下面那一行）
- **测试**：`tests/e2e/molecule-frames.spec.ts`、`tests/e2e/molecule-files.spec.ts`（博客）、`tests/e2e/qc-path.spec.ts`

### 三维视角存进文章
- **怎么用**：三维分子转到满意的角度，点「保存视角到页面」，下次打开（和博客上）还是这个角度；「重置视角」回到自动视角。视角存在文章的 `article.views.json`。
- **代码**：`packages/science/browser/molecule-renderer.ts`（`setMoleculeViewContext`）、`packages/science/view-state.mjs`、`packages/science/view-key.mjs`
- **测试**：`tests/e2e/molecule-views.spec.ts`；`packages/science/test/view-state.test.ts`、`tests/article-views-keys.test.ts`

### Cube 体数据（轨道、密度）
- **怎么用**：```` ```cube ```` 块（通常 `@file` 一个 `.cube` 文件，不超过 8 MB）画出等值面，下面的「Cube 显示」可以调等值面大小、透明度，只显示正相位或负相位，分子骨架换成球棍、空间填充或细棍；设好的显示和视角一起存进文章。
- **代码**：`packages/science/browser/cube-renderer.ts`、`packages/science/cube-display.mjs`、`packages/science/parsers/cube.ts`
- **测试**：`tests/e2e/molecule-views.spec.ts`；`packages/science/test/cube.test.ts`

### 给 AI 的话里放一个分子
- **怎么用**：AI 面板输入框左下角的六边形按钮「插入分子」，选 SMILES 等，就在要说的话里放一个和文章里一样的化学块（双击能画、能改），发出去时 AI 收到的是 ```` ```smiles ```` 代码块。AI 回答里的化学块也照文章里的样子画出来。
- **代码**：`src/retainnote/ai/panel/prompt-editor.ts`（`INPUT_BLOCKS`）、`src/retainnote/ai/panel/Composer.tsx`、`src/retainnote/ai/ai-streamdown.tsx`
- **测试**：`tests/e2e/input-experience.spec.ts`

### 外面改了化学块时的对比
- **怎么用**：AI 或别的程序在磁盘上改了一个化学块，审阅改动时它算作整块替换：显示旧的结构和新的源码，整块接受或拒绝。
- **代码**：`plugins/chemistry/retainnote.ts`（`drawnWhole`）
- **测试**：`tests/e2e/disk.spec.ts`

## RetainMol 分子编辑器（retainmol）

### RetainMol：搭三维结构的编辑器
- **怎么用**：化学块的「结构」页签、计算块的「搭建」页签里出现的三维分子编辑器就是它；第一次用时可能要等它准备好（「正在准备 RetainMol…」）。它从另一个仓库（RetainMol）构建，位置在 `.retainnote-settings.json` 的 `retainmolRoot`（默认在旁边的 `RetainMol` 文件夹）；找不到时窗口里会说明。
- **代码**：`plugins/retainmol/retainnote.ts`（`ctx.molecules.register`）、`plugins/retainmol/frame.ts`、`plugins/retainmol/server.mjs`、`plugins/retainmol/retainmol-host.mjs`（`RetainmolHost`）
- **测试**：`plugins/retainmol/test/retainmol-host.test.mjs`；`tests/e2e/chemistry.spec.ts`、`tests/e2e/structure.spec.ts`（用替身 `tests/e2e/fake-retainmol.mjs`）

## 计算块（job）

### 计算块：在笔记里跑计算
- **怎么用**：斜杠菜单「计算（xtb / CREST）」插入一个 ```` ```job ```` 块，显示成一张卡片：分子、程序、任务、这次运行的状态和结果摘要；卡片上有「运行」「问 AI」和 ⋯。双击打开它的窗口。
- **代码**：`plugins/job/retainnote.ts`、`plugins/job/retainnote/job-block.ts`（`jobBlockPlugins`、`insertJob`）、`packages/compute/browser/job-card.ts`、`packages/compute/job-fence.mjs`
- **测试**：`tests/e2e/jobs.spec.ts`；`plugins/job/test/build.test.ts`、`packages/compute/test/job-fence.test.ts`

### 计算窗口：搭建、设置、结果、输出、历史
- **怎么用**：新块从「搭建」页签开始：用 RetainMol 搭起始结构（或在「设置」里贴 XYZ、写 `@file ./assets/分子.xyz`）；「设置」里填名称、程序、机器、线程，选任务、方法、电荷、溶剂等，下面同步显示命令行；点「运行」（⌘↩）。「结果」看算出来的东西，「输出」看原文，「历史」列出每次运行，选哪次就让页面（和博客）显示哪次。
- **代码**：`plugins/job/retainnote/job-block.ts`（`drawBuild`、`drawResult`、`drawHistory`）、`packages/compute/job-options.mjs`、`packages/compute/programs.mjs`
- **测试**：`tests/e2e/jobs.spec.ts`；`packages/compute/test/programs.test.ts`

### 运行、跟踪、停止，每次运行都留着
- **怎么用**：运行时卡片和窗口里实时显示进度，卡片上的按钮变成「停止」；每次运行的文件存在文章的 `assets/jobs/<id>/`，不会被下一次覆盖。改了结构后，旧结果会标明「结构改过了，这是改之前的结果」。
- **代码**：`plugins/job/server/job-runs.mjs`、`plugins/job/server/job-shell.mjs`、`plugins/job/server.mjs`、`plugins/job/retainnote/api.ts`
- **测试**：`tests/e2e/jobs.spec.ts`；`plugins/job/test/job-runs.test.mjs`

### 计算机器：本机、SSH 服务器、Slurm
- **怎么用**：窗口「设置」里的「机器」选「管理计算机器…」：添加本机或用 SSH 连得上的服务器，选直接运行或交给 Slurm 排队（分区、时间上限），填工作目录、默认线程、各程序的路径和运行前的环境设置（如 `module load xtb`），「检测程序」看服务器上找不找得到。
- **代码**：`plugins/job/retainnote/hosts-dialog.ts`（`createComputeHostsDialog`）、`plugins/job/server/compute-hosts.mjs`
- **测试**：`tests/e2e/jobs.spec.ts`；`plugins/job/test/compute-hosts.test.mjs`

### 算完了告诉你
- **怎么用**：计算结束（完成、失败、停止）时，作者不在看它就提醒：RetainNote.app 在别的软件后面时发到 Mac 的通知中心；在前面但开着别的页面时右下角提示，点「去看看」打开那页、滚到那个块。几个一起结束只说一次（「3 个计算完成」）。不在电脑前时，服务器还会经设好的通知渠道说一次。
- **代码**：`plugins/job/retainnote/job-watch.ts`（`watchJobEnds`）、`plugins/job/retainnote/job-notices.ts`（`JobNotices`、`sayEnded`）、`plugins/job/server/run-notice.mjs`
- **测试**：`tests/e2e/jobs.spec.ts`；`plugins/job/test/job-notices.test.ts`

### 把这次运行交给 AI
- **怎么用**：卡片或窗口上的「问 AI」把这次运行的文件夹、输入、输出、状态和一个问题（失败的问「为什么没成功」，成功的问「读一下结果」）放进 AI 面板。
- **代码**：`plugins/job/retainnote/job-block.ts`（`ask`）
- **测试**：`tests/e2e/jobs.spec.ts`

## xtb（xtb）

### xtb 计算
- **怎么用**：计算块的程序选 xtb：任务选单点能、结构优化、频率或优化 + 频率，方法选 GFN2 / GFN1 / GFN0 / GFN-FF，优化可选精度，还有电荷、未成对电子、溶剂。结果里有能量等数值、优化曲线、红外光谱，点峰播放振动。
- **代码**：`plugins/xtb/program.mjs`、`plugins/xtb/view.ts`（`xtbView`）、`packages/compute/parsers/xtb.ts`、`packages/compute/browser/job-view.ts`
- **测试**：`plugins/xtb/test/program.test.ts`、`packages/compute/test/parsers.test.ts`；`tests/e2e/jobs.spec.ts`

## CREST（crest）

### CREST 构象搜索
- **怎么用**：计算块的程序选 CREST：选方法和能量窗口（默认 6 kcal/mol），以及电荷、溶剂等；结果是构象表，列出各构象的相对能量和玻尔兹曼占比。它会调用 xtb，所以机器上两个都要有。
- **代码**：`plugins/crest/program.mjs`、`plugins/crest/view.ts`（`crestView`）、`packages/compute/parsers/crest.ts`
- **测试**：`plugins/crest/test/program.test.ts`、`packages/compute/test/parsers.test.ts`

## 计算结果：Gaussian、ORCA（qc）

### 计算结果卡片
- **怎么用**：把 Gaussian 的 `.log` 或 ORCA 的 `.out` 拖进正文（放进 `assets/`），或斜杠菜单「化学」组的「计算结果」选文件，就变成一张卡片：能量 E、自由能 G、虚频、开壳层 ⟨S²⟩、激发态，方法/基组、任务、化学式、电荷和多重度，旁边一张结构小图；没收敛、出错结束的用红字说明。只有开头是这两个程序写的文件才变卡片，别的 `.log` 照旧。博客上是同一张卡片。
- **代码**：`plugins/qc/retainnote.ts`（`files.sniff`）、`plugins/qc/qc-block.ts`（`qcBlockPlugins`、`insertQc`）、`plugins/qc/qc-card.mjs`、`packages/compute/parsers/qc/`（`gaussian.mjs`、`orca.mjs`）
- **测试**：`tests/e2e/qc.spec.ts`；`plugins/qc/test/qc.test.ts`、`packages/compute/test/qc.test.ts`

### 计算结果的窗口：结果、输出、设置
- **怎么用**：双击卡片（或选中后回车）打开：「结果」里是能量、热力学量、轨道能级、优化曲线、最终结构、频率；「输出」是原文；「设置」改标题、换文件。
- **代码**：`plugins/qc/qc-sheet.ts`、`plugins/qc/qc-block.ts`（`settings`）
- **测试**：`tests/e2e/qc.spec.ts`

### 红外和 UV–Vis 谱
- **怎么用**：红外谱可以调半峰宽和频率校正因子，点峰播放对应的振动；有激发态的输出显示 UV–Vis 谱和激发态表，横轴在 nm 和 eV 之间切换，只有禁阻跃迁时也标出强度为零。博客卡片点开是同样能动的谱。
- **代码**：`plugins/qc/qc-spectrum.ts`、`packages/compute/browser/spectrum.ts`
- **测试**：`tests/e2e/qc-spectrum.spec.ts`；`packages/compute/test/spectrum.test.ts`

### 路径：优化、IRC、扫描逐帧播放
- **怎么用**：输出里有多帧结构时窗口多一个「路径」页签：拖动能量曲线或滑块、点「播放」，三维结构跟着换帧。支持 Gaussian 和 ORCA 的优化、IRC、松弛扫描；ORCA 的 IRC 要把 `<文件名>_IRC_Full_trj.xyz` 放在输出旁边。
- **代码**：`plugins/qc/qc-path.ts`、`plugins/qc/qc-path-data.mjs`、`packages/compute/parsers/qc/gaussian-path.mjs`、`packages/compute/parsers/qc/orca-path.mjs`
- **测试**：`tests/e2e/qc-path.spec.ts`；`packages/compute/test/qc.test.ts`

## 结构比较（compare）

### 叠加比较两个结构
- **怎么用**：斜杠菜单「化学」组的「结构比较」，块里写两行 `@file`（XYZ、Gaussian `.log` 或 ORCA `.out`，原子数和顺序要一样，第一份作参照）；点卡片上的「叠加比较结构」看对齐后的三维叠加、RMSD 和变化超过 0.1 Å 的键长，点一行在两个结构上标出这对原子的距离。
- **代码**：`plugins/compare/retainnote.ts`、`plugins/compare/compare-view.ts`（`openComparison`）、`plugins/compare/alignment.ts`、`plugins/compare/structures.ts`
- **测试**：`tests/e2e/compare.spec.ts`；`plugins/compare/test/compare.test.ts`

## 反应能量图（energy）

### 能量图
- **怎么用**：斜杠菜单「化学」组的「能量图」，一行写一个物种和能量（`TS1 12.3`），`#` 开头另起一条路径，`title:`、`y:` 写图标题和纵轴；边写边重画，写错的行在图下说明。博客上是同一张图。
- **代码**：`plugins/energy/retainnote.ts`（`energyPreview`）、`plugins/energy/energy.mjs`（`parseEnergy`、`energyFigure`）、`plugins/energy/build.mjs`
- **测试**：`tests/e2e/energy.spec.ts`；`plugins/energy/test/energy.test.ts`

### 能级连到计算输出
- **怎么用**：能量后面加 `@./assets/ts1.log`（Gaussian 或 ORCA 输出），图上这个能级就能点（或 Tab 选中后回车），弹出输出里的最终结构和虚频。RetainNote 和博客上都能点。
- **代码**：`plugins/energy/energy-structure.ts`（`bindEnergyStructures`）
- **测试**：`tests/e2e/energy.spec.ts`

## Mermaid 图（mermaid）

### 正文里的 Mermaid 图
- **怎么用**：斜杠菜单「Mermaid 图」放进一个两框的流程图，代码打开着，光标在末尾；代码块的语言改成 mermaid 也一样。边写边重画，上一张图一直留着，不闪；写错时图变淡，下面说「第 4 行读不懂：C -> D」，还没有图可看的就显示代码。块右上角三个按钮选只看图（默认）、代码和图、只看代码，记在围栏上：```` ```mermaid view=both ````、```` ```mermaid view=code ````，只看图不写；撤销一步回到上一种。刚插入、刚改成 mermaid、画不出来的，先把代码也露出来，不写进文件。图用 RetainNote 的颜色，明暗切换时重画；太宽时整张缩进正文，双击或点右下角按钮放大看，再点图看原大。只看图时光标不进代码，按 ⌫、↑↓ 走到它是选中整块。复制到别的软件是图加源码。第一张图靠近屏幕时才加载 Mermaid。
- **只读和共享页**：一样画图；换看法只改这一眼，不写回；点图就放大。共享页的 Mermaid 是单独一个文件，页面上有图才取。
- **博客**：构建时留着代码，页面上靠近屏幕时画（在构建时画要开浏览器，明暗还要各画一张）；没有脚本或画不出来时显示代码。
- **代码**：`plugins/mermaid/diagram.ts`（`createDiagram`：画、放大）、`plugins/mermaid/diagram-blocks.ts`（编辑器和共享页里的块）、`plugins/mermaid/mermaid.mjs`（`view=`、错在哪行）、`plugins/mermaid/build.mjs`、`plugins/mermaid/page.ts`；画图和 AI 回答共用 `packages/ui/mermaid-render.ts`；共享页 `src/retainnote/sharing/guest-preview.ts`、`src/retainnote/server/sharing/guest-build.mjs`
- **测试**：`tests/e2e/mermaid.spec.ts`、`tests/e2e/mermaid-published.spec.ts`、`tests/e2e/page-sharing.spec.ts`；`plugins/mermaid/test/mermaid.test.ts`

## 其他块和工具

### 网页书签（bookmark）
- **怎么用**：斜杠菜单「网页书签」，填一个网址或 DOI，RetainNote 读一次网页（DOI 问 doi.org；本机和内网的地址不读），显示成带标题、简介、图片的卡片，读到的写进文章；「改网址」换一个。也可以把网址单独贴在一行，在弹出的小菜单里选「网页书签」。
- **代码**：`plugins/bookmark/retainnote.ts`、`plugins/bookmark/bookmark-block.ts`、`plugins/bookmark/bookmark.mjs`、`plugins/bookmark/server.mjs`、`plugins/bookmark/preview.mjs`
- **测试**：`tests/e2e/bookmark.spec.ts`、`tests/e2e/link-embeds.spec.ts`；`plugins/bookmark/test/bookmark.test.ts`、`plugins/bookmark/test/preview.test.mjs`

### 提及：句子里的网页（bookmark）
- **怎么用**：把网址单独贴在一行，弹出的小菜单里选「提及」（在「网页书签」后面），变成行内的一小块：网站的图标加网页标题，光标停在它后面接着写；只有一个链接的一行，块菜单「转换成」里也有「提及」。点它在浏览器里打开。文件里是普通的 Markdown 链接，链接的 title 写着 `mention`：`[网页标题](https://… "mention")`，别的软件里就是一个链接；博客上也是普通链接（去掉了这个 title）。标题在做成提及时读一次、写进链接的字；图标每次显示时问 RetainNote 的服务器（读网页的 `<link rel="icon">`，转成 `data:` 地址，存一天，读不到的十分钟内不再问），浏览器不直接连那个网站。本机和内网的地址（localhost、127.0.0.1、192.168.x、10.x、Tailscale……，名字解析到这些的、跳转过去的也算）不读。没网时字是网站的域名，图标是一个地球。
- **代码**：`plugins/bookmark/link-mention.ts`（`mentionSchema`、`MentionView`、`mentionMarkdown`）、`plugins/bookmark/preview.mjs`（`createLinkMeta`、`pageIcon`）、`plugins/bookmark/server.mjs`（`GET /bookmark/meta`）、`packages/markdown/plugins/remark-link-mentions.mjs`（博客）、`src/retainnote/editor/link-embeds.ts`；照 Ramet 的 `link-mention.ts`、`link-meta.ts`、`link-paste.ts`、`server/src/link-preview.ts`
- **测试**：`tests/e2e/link-mention.spec.ts`、`tests/e2e/link-embeds.spec.ts`；`plugins/bookmark/test/link-mention.test.ts`、`plugins/bookmark/test/preview.test.mjs`

### 视频：B 站、YouTube（video）
- **怎么用**：斜杠菜单「视频」贴一个 B 站或 YouTube 链接（b23.tv 短链接也行），显示成它们的播放器；把视频链接单独贴在一行，弹出的小菜单第一项就是视频，回车即可。一行只有链接时，块菜单「转换成」也能在链接、视频、书签之间换。
- **代码**：`plugins/video/retainnote.ts`（`links`）、`plugins/video/video-block.ts`、`plugins/video/video.mjs`、`plugins/video/server.mjs`（短链接）
- **测试**：`tests/e2e/video.spec.ts`、`tests/e2e/link-embeds.spec.ts`；`plugins/video/test/video.test.ts`、`plugins/video/test/server.test.mjs`

### 视频：本机的视频文件
- **怎么用**：视频块里点「选本地视频…」，或直接把 mp4、mov、webm 拖进正文，视频放进文章的 `assets/`（不进 git，不发布），RetainNote 里能放；自动截一帧做封面放进 `img/`，「做封面」把当前画面换成封面，博客上只显示封面。文件不在这台电脑上时块里会说。
- **代码**：`plugins/video/video-block.ts`（`makeCover`）、`plugins/video/retainnote.ts`（`files`）
- **测试**：`tests/e2e/video.spec.ts`

### 嵌入：任何网页、音频、视频（embed）
- **怎么用**：斜杠菜单「嵌入」贴一个链接：网页（Figma、CodePen、Vimeo、Loom、地图……）放进页面里的沙盒框，音频、视频文件（mp3、m4a、wav、mp4、webm……）用浏览器自己的播放器放；B 站、YouTube 也行（同视频块的播放器）。右上角「全屏」、「打开」、「改链接」，拖底边和两角改大小（见下面「点击操作和拖动调大小」），下面可写说明。音视频文件、Figma 这类的链接单独贴在一行时，弹出的小菜单第一项是「嵌入」。本机和内网的地址（localhost、127.0.0.1、192.168.x、Tailscale……）和 RetainNote 自己的页面不嵌入。文件里是 ```` ```embed ```` 代码块（第一行链接，后面 `height:`、`width:`、`caption:`），别的 Markdown 软件里就是一个写着链接的代码块；博客上也画成同样的框和播放器。
- **代码**：`plugins/embed/`（`embed.mjs` 的 `embedTarget`、`privateHost`、`EMBED_SANDBOX`；`embed-block.ts`、`retainnote.ts`、`build.mjs`）；照 Ramet 的 `embed.ts`、`embed-url.ts`
- **测试**：`tests/e2e/ramet-editor.spec.ts`、`plugins/embed/test/embed.test.ts`

### 点击操作和拖动调大小
- **怎么用**：能在里面操作的块（交互模块、嵌入的网页、三维分子和 Cube、小程序）平时挡着一层：滚轮照常滚页面，点一下是选中块，右键是块菜单，不会误动里面的东西。鼠标指上去中间出现「点击操作」，点它（或双击块；分子双击仍是打开编辑）才能在里面操作，边上有一圈框。点别处或按 Esc 退出；别的网站的页面自己收着按键，Esc 不一定管用，点别处就行。键盘：选中块按 Tab 到「点击操作」，回车。没有脚本的交互模块、平面结构式、B 站和 YouTube 这类播放器不挡。
- **大小**：拖底边中间的横条改高度，拖左下、右下角连宽度一起改，双击还原，拖的时候按 Esc 不改。焦点在横条上 ↑ ↓ 改高度，在右下角 ← → 改宽度，按住 ⇧ 一次改得多。里面的页面不会重新加载，博客上也是这个大小；窄屏上一律和正文一样宽。写在文件里：交互模块 `fixed-height=480 width=60%`（`height=` 还是画好之前的占位），分子和小程序 `height=360 width=60%`，嵌入是 `height:`、`width:` 两行。
- **代码**：`packages/editor-kit/blocks/block-stage.ts`（`stageBlock`、`stageViews`）、`packages/markdown/widgets/fence-size.mjs`，样式在 `blocks.css` 的 `.block-stage`
- **测试**：`tests/e2e/block-stage.spec.ts`；`plugins/widget/test/widgets.test.ts`、`plugins/embed/test/embed.test.ts`

### 交互模块（widget）
- **怎么用**：斜杠菜单「交互模块」插入一段 HTML（滑块、画布、脚本），有脚本的在沙盒框里运行，没有脚本的直接画在页面里（见下面），高度自动适应，右上角能放大；大的可以写成 `@file ./assets/….html`，还能读文章发布的文件，文件一改就重新开始。把 `.html` 文件拖进正文，直接显示成网页；已经是文件卡片的，块菜单「转换成 → 显示网页」，反过来是「文件链接」。出错时块下面写出哪一行出了什么错。博客上一样能用。
- **代码**：`plugins/widget/retainnote.ts`、`plugins/widget/widget-block.ts`、`plugins/widget/widget-host.ts`、`plugins/widget/build.mjs`
- **测试**：`tests/e2e/widgets.spec.ts`；`plugins/widget/test/widgets.test.ts`

### 没有脚本的交互模块直接画在页面里
- **怎么用**：交互模块里没有能跑的东西时，不用沙盒框，直接画在页面里（Shadow DOM）：表格、卡片、排版、`<details>` 这类。「没有能跑的东西」是：没有 `<script>`；标签里没有 `on…=`；标签里没有 `javascript:`（`j&#97;vascript&colon;` 这类写法也算）；也没有 `<iframe>`、`<frame>`、`<object>`、`<embed>`、`<base>`、`<meta http-equiv>`。字和正文一样（正文的字体、颜色，能选中复制），样式是模块自己的：整页写法取 `<head>` 里的样式和 `<body>` 的内容；`html`、`:root` 的规则作用在模块本身（`html.x` 成了 `:host(.x)`），`body` 的规则作用在代替它的那一层（`body` 的 class、style 也留着）；`var(--ink)` 这些和框里一样，跟着亮暗切换，`html[data-theme="dark"]` 写的暗色规则也认；自己设的背景保留。高度就是内容的高度（`height=` 只在画好之前占位）。链接和框里一样处理（`#` 不改页面的地址，`#某一节` 在模块里滚过去，外面的网页在新标签页打开），表单不提交。相对地址和在框里一样按页面的地址读。文章（编辑、只读）、AI 回答（放大也是）、博客（`<template shadowrootmode>` 写在页面里）、页面快照都这样画。「检查交互模块」（`widget-check.mjs`）仍然都在框里跑：它查的是脚本出错和画出来的样子。
- **有脚本的**还在框里，但看起来像页面的一部分：框透明、无边框；字体用页面正文的（页面自己带的字体文件交给框，框没有来源，自己取不到）；亮暗和页面一样（框的 color-scheme 跟着主题，不会画成不透明的一块）；高度跟着内容变，框里不出滚动条。
- **代码**：`packages/markdown/widgets/widgets.mjs`（`widgetIsStatic`、`scopeWidgetSelector`、`scopeWidgetCss`、`staticWidgetShadow`）、`plugins/widget/widget-host.ts`（`staticView`、`guardStatic`、`present`、`tellFonts`）、`plugins/widget/build.mjs`
- **测试**：`tests/e2e/widget-native.spec.ts`；`plugins/widget/test/widgets.test.ts`

### 交互模块里的链接和表单
- **怎么用**：交互模块（文章里、AI 回答里、博客上）里的链接和表单不会让框跳走：`#某一节` 滚到那一节，`#`、`?x=1`、`page.html` 这类相对地址什么也不做（以前会在框里打开 RetainNote 自己），`https://`、`mailto:` 在新标签页（App 里是系统浏览器）打开；`<form onsubmit>` 交给模块自己的脚本，不提交到哪里。模块的脚本自己用 `location.href = …` 跳走的，框重新显示这个模块（一直跳就停下）。
- **代码**：`packages/markdown/widgets/widgets.mjs`（`widgetLinkAction`、框里的 `BRIDGE`、`WIDGET_SANDBOX`）、`plugins/widget/widget-host.ts`（`openLink`、`leftPage`）
- **测试**：`tests/e2e/widget-links.spec.ts`；`plugins/widget/test/widgets.test.ts`

### 交互模块问 AI
- **怎么用**：交互模块里的脚本可以用 `note.ask` 向 AI 提问：在文章里，问题放进 AI 面板的输入框等作者发送；在 AI 的回答里，它还能把自己的值告诉 AI，并放大显示。AI 改文章里的交互模块时，它马上重画。
- **代码**：`plugins/widget/widget-host.ts`（`asked`）
- **测试**：`tests/e2e/ai-widgets.spec.ts`、`tests/e2e/widgets.spec.ts`

### 能运行的代码块（run-blocks）
- **怎么用**：python、sh、js、R、julia 的代码块，在块里按 ⌘⇧↵，或块菜单「运行（结果写在下面）」，或 ⌘K 输入 `> 运行`，就在这篇文章的文件夹里跑（经登录 shell，最多 10 分钟），输出写在下面的「运行结果」块里，再跑就换掉；出错时写出退出码。
- **代码**：`plugins/run-blocks/retainnote.ts`、`plugins/run-blocks/server.mjs`、`plugins/run-blocks/run-blocks.mjs`（`runnerOf`）
- **测试**：`tests/e2e/run-blocks.spec.ts`；`plugins/run-blocks/test/run-blocks.test.mjs`

### 字数统计（word-count）
- **怎么用**：左栏按钮「字数统计」打开右栏的「字数」页签，随打字实时数中文字、英文词、阅读时间，以及标题、行间公式、图片、代码块（其中计算块几个）；⌘⌥W、斜杠菜单或 ⋯ 菜单的「插入字数统计」把统计写成一行插到光标处。
- **代码**：`plugins/word-count/retainnote.ts`、`plugins/word-count/count.ts`
- **测试**：`tests/e2e/word-count.spec.ts`；`plugins/word-count/test/count.test.ts`

### 识别图片（recognize）
- **怎么用**：图片菜单里的「识别…」，选「公式 → LaTeX」「文字 → 段落」「表格 → Markdown 表格」「分子结构 → SMILES」，用「设置 › AI › 识别图片」里的大模型读图，结果放在图下面，逐处接受或拒绝；没设 AI 时先请你去设，服务出错时说明、文章不动。
- **代码**：`plugins/recognize/retainnote.ts`（`ctx.recognizers.register`）、`packages/kernel/ui.ts`（`Recognizers`）
- **测试**：`tests/e2e/recognize.spec.ts`

## 数据库（像 Notion）

### 新建数据库
- **怎么用**：正文里打 `/数据库`，在这一页下面建一个数据库页面，并在这里显示它；也可以在页面树某一页的菜单里「在下面新建数据库」，或 ⌘K「新建数据库」建一个整页的。数据库本身是一页，每一行是它下面的一个页面。
- **代码**：`src/retainnote/editor/block-slash-menu.ts`、`src/retainnote/editor/database/database-block.ts`（`insertDatabase`）、`src/retainnote/server/articles/databases.mjs`、`src/retainnote/pages/tree/PageTree.tsx`、`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/database-block.spec.ts`；`src/retainnote/server/articles/databases.test.mjs`

### 列：八种类型
- **怎么用**：表头最右边的 `+` 加一列：文字、数字、单选、多选、日期、勾选、网址、AI（见下面「AI 列」）；点列名可以改名、换类型、筛选、排序（正在用的那个打着勾，再点一下去掉）、隐藏、插入、复制（连同每一行的值）、删除，列菜单里还有「按它分组」（单选、勾选）和「计算」。单选/多选的选项各有颜色（默认按选项的名字定，到处一样，不存进文件），选项旁的 ⋯ 能改名、换颜色（九种，存在列的 `colors` 里，改名后跟着走）、删除（先问一句，每一行跟着改），看板的列头、表格分组的组头上也有这个 ⋯，拖 ⋮⋮ 排顺序。拖右边缘改列宽（最窄 100，勾选列、按住 ⌥ 时 60），「换行显示」让长内容显示全。
- **代码**：`packages/database/config.ts`（`COLUMN_TYPES`、`coerceValue`）、`src/retainnote/editor/database/DatabaseTable.tsx`、`src/retainnote/editor/database/database-parts.tsx`（颜色：`toneOf`）
- **测试**：`tests/e2e/database-block.spec.ts`、`tests/e2e/database-notion.spec.ts`；`packages/database/test/config.test.ts`

### 表格当电子表格用
- **怎么用**：点格子选中，方向键、Tab 移动，回车或直接打字改，勾选按空格，⌫ 清空；⌘C 复制成表格文字（贴进 Excel 一格一格），⌘V 把 Excel 复制来的一块填进去，多的行自动新建、没有的选项自动加上。
- **代码**：`src/retainnote/editor/database/DatabaseTable.tsx`、`packages/database/clipboard.ts`（`copiedText`、`pastedValue`）
- **测试**：`tests/e2e/database-block.spec.ts`；`packages/database/test/clipboard.test.ts`

### 筛选、排序、搜索、分组、底部计算
- **怎么用**：右上角按钮筛选（按列的类型：含、=、早于、是其中之一……）、排序（可以好几条，拖 ⋮⋮ 换先后）、搜索，用着的显示成蓝色小标签；右上角的「新建」把新的一行放在最前，行下面的「+ 新建」放在最后，看板里列头的「+」和列底的「新建」同理（排着序时按排序）；筛选着新建一行，会带上筛选要的值（选项、勾选、「是」什么）；日期能按「今天、本周、过去 7 天……」筛，存的是这个词，按打开那天算；要「或」用「高级筛选」（筛选菜单的最下面，或在一个筛选标签里「转成高级筛选」）：每行以「当」「且」「或」开头，能复制、删除，能加条件组；视图设置的「分组」按单选或勾选列分组、可折叠；每列底下选一种计算（计数、求和、平均、最早……），按筛选后的行算。
- **代码**：`src/retainnote/editor/database/database-filters.tsx`、`src/retainnote/editor/database/database-advanced-filter.tsx`（高级筛选）、`src/retainnote/editor/database/database-filter-value.tsx`、`packages/database/filters.ts`（条件组、相对日期）、`packages/database/config.ts`（`filterOps`、`passes`、`calculate`）
- **测试**：`tests/e2e/database-filters.spec.ts`、`tests/e2e/database-block.spec.ts`；`packages/database/test/filters.test.ts`、`packages/database/test/config.test.ts`

### 行：拖动排序、多选批量改、删除
- **怎么用**：行左边的 ⋮⋮ 拖动排顺序；点它，或右键这一行：在侧边预览、整页、新标签页打开，复制链接（粘到笔记里就指向这一页）、复制一份、移到别的页面或另一个数据库，在上面、下面插入一行，删除。看板和画廊的卡片右上角的 ⋯ 或右键是同一份菜单；键盘选中卡片后方向键换卡片，↩ 打开，⇧F10 出菜单。行左边的小方框选几行（⇧ 选一串），表头上浮出操作条：「编辑属性」给这几行一起改（多选是加上或去掉一个，文字、数字、日期直接写），复制，移到…，删除。
- **移到另一个数据库**：「移到…」或直接拖过去（也能拖到看板的一列、页面树、正文）；同名的列带着值，没有的列值留在页面里；提示条能撤销。各种情况见[数据库](../writing/database.md)。
- **代码**：`src/retainnote/common/row-drag.ts`、`src/retainnote/server/articles/databases.mjs`（`movePage`）、`src/retainnote/editor/database/DatabaseTable.tsx`（`RowMenu`）、`src/retainnote/editor/database/DatabaseChosen.tsx`、`packages/database/config.ts`（`askedFor`、`withMade`）
- **测试**：`tests/e2e/database-move.spec.ts`、`tests/e2e/database-block.spec.ts`、`tests/e2e/database-notion.spec.ts`

### 视图：表格、看板、画廊、日历、时间线、列表、图表
- **怎么用**：表头上面一排标签，一个数据库可以有好几个视图（各自的布局、筛选、排序、隐藏的列），拖着排顺序，右键（或再点一下开着的）改名、打开视图设置、换布局、复制、删除。右上角的滑杆图标是「视图设置」：布局（全部换行、打开方式、画廊的图和卡片大小）、显示的属性（眼睛显示或隐藏，拖 ⋮⋮ 排顺序）、筛选、排序、分组、新页面用的模板，每项一页，↑↓ 能走。看板按单选或勾选列分成几列，列的底色跟着选项的颜色，卡片拖到另一列就改了值，拖列头排列的顺序；画廊每行一张卡片，图取自页面里的图或某个网址列，卡片大小可选。日历按一个日期列把行放到月历上（周几开头跟界面语言走），拖到别的日子就改日期，提示条「撤销」或 ⌘Z 退回，格子里的「+」新建当天的一行，一天超过 4 条时显示「还有 N 条」，没填日期的在右上角「没有日期 N」里；窄的地方按天列出。选了结束日期列，跨几天的行在每一天都出现。时间线每行一条，从开始到结束：拖整条平移，拖两头改开始或结束，键盘用 ← → 和 ⇧← ⇧→，没有日期的行点一下或拖出一段就填上；刻度有周、月、季、年，左边的标题栏能收起，能按列分组，日期不对的行在右上角数着。列表一行一篇：图标、标题，右边是显示的属性，拖着排顺序。图表把当前的行画成竖柱、横条、折线、环形或散点：按一列分组，数行数或算某个数字列的求和、平均、中位数、最小、最大，还能再按一列分成系列、用对数轴；点一根柱子或一个点，下面列出那几行；还不能导出成图片。逐条见[数据库](../writing/database.md)。
- **代码**：`src/retainnote/editor/database/DatabaseView.tsx`、`src/retainnote/editor/database/DatabaseSettings.tsx`、`src/retainnote/editor/database/DatabaseBoard.tsx`、`src/retainnote/editor/database/DatabaseGallery.tsx`、`src/retainnote/editor/database/DatabaseCalendar.tsx`、`src/retainnote/editor/database/DatabaseTimeline.tsx`、`src/retainnote/editor/database/DatabaseList.tsx`、`src/retainnote/editor/database/DatabaseChart.tsx`（画法在 `database-chart-draw.tsx`，设置在 `DatabaseChartSettings.tsx`）、`packages/database/config.ts`（`cover`、`cardSize`、`calendarBy`、`endBy`、`chart`）、`packages/database/calendar.ts`、`packages/database/chart.ts`、`packages/database/chart-settings.ts`、`packages/database/timeline.ts`
- **测试**：`tests/e2e/database-views.spec.ts`、`tests/e2e/database-chart.spec.ts`、`tests/e2e/database-timeline.spec.ts`、`packages/database/test/timeline.test.ts`、`packages/database/test/calendar.test.ts`、`packages/database/test/chart.test.ts`、`tests/e2e/database-block.spec.ts`、`tests/e2e/database-notion.spec.ts`

### 打开一行：侧边预览和整页
- **怎么用**：点行上的「打开」或看板/画廊的卡片，这一行从右边滑出（也可以改成居中、整页或新标签）：改标题和各列的值，点属性名出它的菜单（改名、换类型……），「添加属性」加一列，视图里隐藏的属性点开也能看，下面直接写正文（公式、图片都能用），↑↓ 换行；占窗口的一半，拖它的左边缘（或在上面按 ← →）改宽窄，这台电脑上记着，双击恢复；窄屏时占满整个窗口；整页打开时，标题下面列出数据库的各列，在那里改也一样。
- **代码**：`src/retainnote/editor/database/DatabasePeek.tsx`、`src/retainnote/editor/database/PeekEdge.tsx`（宽窄）、`src/retainnote/pages/header/RowProperties.tsx`
- **测试**：`tests/e2e/database-block.spec.ts`、`tests/e2e/database-notion.spec.ts`

### 设置写坏了、值和列对不上
- **怎么用**：数据库块里的设置读不出来时，说明原因并给出原文，改到能读就用它；在别的页面里显示时给一个去那一页的按钮。写坏期间不会被空设置盖掉。值和列的类型对不上时照写的样子显示，逐条见[写文章的操作表](../writing/database.md)。
- **代码**：`src/retainnote/editor/database/DatabaseBroken.tsx`、`packages/database/blocks.mjs`（`settingsProblem`）、`packages/database/config.ts`（`shown`、`choicesOf`）
- **测试**：`tests/e2e/database-notion.spec.ts`、`packages/database/test/config.test.ts`

### 把页面拖进数据库
- **怎么用**：正文里一行页面链接按住把手拖到表格或看板上，或从页面树拖页面上来（⌘ 点选几篇一起拖），松手处成了新行，那行链接去掉（⌘Z 能找回）。
- **代码**：`src/retainnote/editor/database/database-drop.ts`、`src/retainnote/wiring/databases.ts`
- **测试**：`tests/e2e/database-block.spec.ts`；`tests/database-drop.test.ts`

### AI 读、改数据库
- **怎么用**：AI 能读一个数据库的列、视图和各行（`read_database`，可按视图或条件筛），改各行的值（`set_row_props`，按列的类型检查），加、改、删列和视图，加、删行（`edit_database`），把行移到另一个数据库（`move_page`），和你在表格里改一样存历史；开着的数据库跟着重读。详见 [ai-setup.md](ai-setup.md)「AI 读、改数据库」。
- **代码**：`src/retainnote/server/articles/database-tools.mjs`；`src/retainnote/ops/retainnote-ops.mjs`（`readDatabase`、`setRowProps`、`editDatabase`）
- **测试**：`src/retainnote/server/articles/database-tools.test.mjs`；`tests/e2e/database-block.spec.ts`

### AI 列
- **怎么用**：加一列「AI」，点列名，在「要 AI 填什么」里写要求（比如「用一句话总结这篇文献的结论」）。「填空白行」让 AI 只填空着的格子，「全部重新生成」先问一下再把每一行重写（手改过的也会）；格子上悬停有 ↻，只重新生成这一格。AI 读这一行的标题、其他属性（别的 AI 列不读）和页面正文（正文只读前 4000 字），只把这些发给模型，写回一句话。正在填的格子转圈、带一层微光，失败的格子用红字写出原因；菜单里显示正在填几行，可以「停止」。打开「自动更新」：新加一行、或一行的标题和其他属性改了，停手几秒后重新生成这一格；AI 自己写的、手改这一格、改正文都不会触发。格子照样能手改。值和文字列一样存在各行页面的 `props:` 里（改之前存历史版本，别的窗口跟着变），没有 AI 时数据库照常打开、值都在。用「设置 › 自动帮你做 › 便宜的模型」（比如「设置 › AI › 服务」里 DeepSeek 的 key）；没有时菜单里和点按钮时都提示「去填 key」。服务器上同时最多问 3 行，一次最多填 200 行。借鉴 Ramet 的 AI 属性（`ai-prop.ts`、`ai-prop-settings.tsx`）。
- **代码**：`src/retainnote/server/articles/ai-columns.mjs`（`AiColumns`：`fill`、`cancel`、`status`、`watch` 自动更新）、`src/retainnote/server/routes/articles.mjs`（`/databases/:slug/ai-columns…`，事件 `ai-column`）、`src/retainnote/server/ai/cheap-model.mjs`（`askCheap` 的 `signal`）、`src/retainnote/editor/database/database-ai.tsx`（`AiColumnSettings`、`AiCell`）、`src/retainnote/editor/database/DatabaseView.tsx`（`fillAi`、`aiCell`）、`src/retainnote/wiring/databases.ts`、`packages/database/config.ts`（`ai` 列的 `prompt`、`auto`，`ownColumn`）
- **测试**：`src/retainnote/server/articles/ai-columns.test.mjs`；`packages/database/test/config.test.ts`；`tests/e2e/database-ai-column.spec.ts`

### 在别的页面显示一个数据库
- **怎么用**：一个 ```` ```database ```` 块写 `{"source": "<数据库的文件夹名>"}`，就在这一页显示那个数据库（像 Notion 的链接数据库），上面是它的名字和图标，点了打开它；它被删了时块里会说。以前写在普通页面里的旧式数据库块，打开时自动变成一个数据库页面。
- **代码**：`src/retainnote/editor/database/DatabaseLinked.tsx`、`packages/database/blocks.mjs`（`sourceOf`、`relinkDatabases`）
- **测试**：`tests/e2e/database-block.spec.ts`

## 小程序

### 小程序页面
- **怎么用**：左栏「小程序」（或「更多」菜单里）打开一整页：每个小程序一张卡片（图标、名字、说明、网页还是项目、给文章的块、开着没有），上面能搜。点卡片就整页使用，离开再回来还停在原处；卡片上的 ⧉ 在浮动窗口里打开。小程序在仓库的 `apps/` 里。
- **代码**：`src/retainnote/panels/mini-apps.ts`、`src/retainnote/server/apps/mini-apps.mjs`、`src/retainnote/shell/Sidebar.tsx`
- **测试**：`tests/e2e/mini-apps.spec.ts`

### 小程序窗口：侧栏、悬浮、全屏、新窗口
- **怎么用**：小程序顶上的「显示方式」在侧栏（右栏一个页签）、悬浮、全屏、新窗口（电脑上单独一个窗口，能拖到别的屏幕；「放回 RetainNote」回来）之间换，换的时候停在原来那一页。悬浮窗拖标题栏移动、拖边角改大小、双击放大，下次打开还是原样。
- **代码**：`src/retainnote/panels/mini-apps.ts`、`src/retainnote/common/floating-box.ts`、`src/retainnote/windows/retainnote-line.ts`、`src/retainnote/windows/window-main.ts`
- **测试**：`tests/e2e/mini-apps.spec.ts`；`tests/floating-box.test.ts`

### 能量单位换算
- **怎么用**：Hartree、eV、kcal/mol、kJ/mol、cm⁻¹ 互换，点一个结果插到文章光标处（`\pu` 写法）。
- **代码**：`apps/energy-units/`
- **测试**：`tests/e2e/mini-apps.spec.ts`

### Gaussian 输入生成
- **怎么用**：选任务、方法、基组、溶剂等，结构取自文章里的 XYZ 块或直接粘贴；插进正文，或存成 `assets/` 里的 `.gjf`。
- **代码**：`apps/gaussian-input/`
- **测试**：`tests/e2e/mini-apps.spec.ts`

### 算例对比看板
- **怎么用**：导入当前文章附件里的或本机的 Gaussian / ORCA 输出，记下完成状态，按比较组看相对电子能量（kcal/mol），能筛出有问题的算例；关掉窗口后 AI 也能读到看板。
- **代码**：`apps/calculation-workbench/`
- **测试**：`tests/e2e/calculation-workbench.spec.ts`

### 代码仓库和代码片段
- **怎么用**：像 GitHub 那样看本机的代码仓库：列表、README、文件树、代码；能新建仓库或添加本机已有的（只在本机，不推送）。「片段」页签收着所有笔记里的代码块和脚本，能搜、按语言筛，同一段只算一条，点了跳回笔记里那一处。
- **代码**：`apps/code-library/`、`src/retainnote/server/repos/repositories.mjs`、`src/retainnote/server/articles/notes-index.mjs`
- **测试**：`tests/e2e/notes-library.spec.ts`；`src/retainnote/server/repos/repositories.test.mjs`、`src/retainnote/server/articles/notes-index.test.mjs`

### 图片库
- **怎么用**：所有笔记里的图片收成一面墙（文章里用的、只放在文件夹里没用上的会标出来，同一张只算一次），能搜、按笔记筛，看大图和出处，点了跳回笔记。
- **代码**：`apps/image-library/`、`src/retainnote/server/articles/notes-index.mjs`
- **测试**：`tests/e2e/notes-library.spec.ts`；`src/retainnote/server/articles/notes-index.test.mjs`

### 科研 CSV 预检
- **怎么用**：导入计算结果的 CSV，检查必填列、数值格式和重复编号；关掉窗口后，同一个 AI 对话还能读到这批记录和问题。
- **代码**：`apps/research-csv/`、`src/retainnote/server/apps/app-capabilities.mjs`
- **测试**：`tests/e2e/app-capabilities.spec.ts`；`src/retainnote/server/apps/app-capabilities.test.mjs`

### 新建小程序
- **怎么用**：小程序页面的「新建小程序」或 ⌘K `> 新建小程序…`：起名、选模板（一页网页，或 Vite + React + TS 项目），建好马上打开，并把「做小程序……我想要：」放进 AI 面板，说出想要什么让 AI 写。
- **代码**：`src/retainnote/panels/mini-apps.ts`、`src/retainnote/server/apps/templates/`、`src/retainnote/server/apps/mini-apps.mjs`
- **测试**：`tests/e2e/mini-apps.spec.ts`；`src/retainnote/server/apps/mini-apps.test.mjs`

### ⌘K 里的小程序命令
- **怎么用**：⌘K 输入 `>` 列出所有命令：每个小程序的「打开」、小程序在 `app.json` 里给的命令（打开停在某一页，如「打开图片库」）、「新建小程序…」，还有插件的命令。
- **代码**：`src/retainnote/wiring/quick-commands.ts`
- **测试**：`tests/e2e/mini-apps.spec.ts`

### 改了自动重新加载，出错交给 AI 修
- **怎么用**：小程序的文件一保存，窗口自己重新加载（也可以点 ↻）；窗口里出错时标题栏出现红点和次数，点开看错误，「让 AI 修」把小程序名、文件夹、错误和最近日志放进 AI 面板。
- **代码**：`src/retainnote/panels/mini-apps.ts`（`askToMend`）、`src/retainnote/panels/app-bridge.ts`
- **测试**：`tests/e2e/mini-apps.spec.ts`

### ⋯ 菜单：看源码、让 AI 改、检查点
- **怎么用**：小程序窗口的 ⋯：看源码（在访达里显示文件夹）、让 AI 改这个、存一个检查点、回到检查点（回去之前先把现在的存一份），还有多页小程序的「打开页面：…」和「桥接调用」调试信息。让 AI 改之前会自动存检查点。
- **代码**：`src/retainnote/panels/mini-apps.ts`（`showCheckpoints`、`showBridgeCalls`）、`src/retainnote/server/apps/app-checkpoints.mjs`
- **测试**：`tests/e2e/mini-apps.spec.ts`；`src/retainnote/server/apps/app-checkpoints.test.mjs`

### 项目型小程序（自己的开发服务器和后端）
- **怎么用**：`app.json` 里写了 `dev` 的小程序（React、npm 包、自己的后端），打开窗口时 RetainNote 用它自己的开发服务器跑它，改了热更新；标题栏显示运行状态，日志按钮看输出，能「重启」或单独「重启后端」。
- **代码**：`src/retainnote/server/apps/project-apps.mjs`、`src/retainnote/server/apps/app-proxy.mjs`、`src/retainnote/server/apps/react-dev.mjs`
- **测试**：`tests/e2e/mini-apps.spec.ts`；`src/retainnote/server/apps/project-apps.test.mjs`

### 小程序自己的数据
- **怎么用**：小程序存的数据（JSON 和文件）放在笔记文件夹的 `app-data/<id>/`，刷新、换窗口、重启后还在；两个窗口同时改时会报冲突而不是互相覆盖。
- **代码**：`src/retainnote/server/apps/app-data.mjs`、`src/retainnote/panels/app-bridge.ts`
- **测试**：`tests/e2e/mini-apps.spec.ts`；`src/retainnote/server/apps/app-data.test.mjs`

### 导入、导出小程序包
- **怎么用**：小程序页面的「导入小程序」选一个 `.retainnoteapp` 包；小程序窗口 ⋯ 里「导出小程序包」。导入的包在隔离的框里运行，读写文章、联网、跑命令都要每次在电脑上确认，不能带后端。
- **代码**：`src/retainnote/server/apps/app-packages.mjs`、`src/retainnote/panels/mini-apps.ts`
- **测试**：`src/retainnote/server/apps/app-packages.test.mjs`、`src/retainnote/server/apps/app-permissions.test.mjs`

### 把小程序放进页面
- **怎么用**：斜杠菜单「小程序」，从列出的小程序里选一个，它就整个显示在页面里，点「点击操作」后使用，拖边改大小，上面一条有名字、全屏、↗ 窗口、AI。文件里是 ```` ```app height=480 ````，正文一行是小程序的文件夹名；写了别的内容的照原样当代码显示。项目型的没启动时是「启动」按钮。第三方包只能在自己的窗口里开，不列出来。博客上是一行说明（小程序不发布）。
- **代码**：`plugins/app-blocks/retainnote.ts`（`registerAppPage`、`stageApp`）、`plugins/app-blocks/build.mjs`（`appPage`）、`src/retainnote/panels/mini-apps.ts`
- **测试**：`tests/e2e/block-stage.spec.ts`

### 小程序给文章的块（app-blocks）
- **怎么用**：小程序在 `app.json` 里写了 `blocks`（比如 ```` ```structura ````），斜杠菜单里按块的名字就能插入；块由小程序的页面画、改，改动直接写回正文，块上面一条可以全屏、↗ 在窗口里打开或让 AI 改；博客上显示它存下的图。项目型小程序没启动时块上是「启动」按钮。
- **代码**：`plugins/app-blocks/retainnote.ts`、`plugins/app-blocks/app-blocks.mjs`（`picturePath`、`stateHash`）、`src/retainnote/panels/mini-apps.ts`（块的框）
- **测试**：`tests/e2e/mini-apps.spec.ts`；`plugins/app-blocks/test/app-blocks.test.mjs`

## 半成品

- **小程序的块，仓库里没有自带的**：`apps/` 里现有的小程序都没写 `blocks`，app-blocks 只在作者自己的小程序（如仓库外的 structura）上用得到；而且只在 RetainNote 启动时读一次，小程序后来加的块要重新打开 RetainNote 才认。测试用的是测试夹具里的小程序。
- **计算块只能跑 xtb 和 CREST**：Gaussian、ORCA 没有计算程序插件，只能看结果（`qc/`）或用「Gaussian 输入生成」写输入文件，不能从计算块提交。
- **`ctx.sheetTabs`（给别的块的窗口加页签）**：接口在 `job/` 里有（`plugins/job/retainnote.ts` 的 `extraTabs`），现在没有插件用它。
- **RetainMol 要另一个仓库**：三维编辑依赖本机另有的 RetainMol 代码（`retainmolRoot`）；没有时化学块和计算块的三维编辑用不了，只能写源码。
- **小程序包的第四阶段后续**：从 Git 地址安装、依赖安装、包自带后端、第三方包跑本机命令都还没做（`docs/apps-design.md`「以后几步」）；同源小程序和宿主页的权限还没真正隔开。
