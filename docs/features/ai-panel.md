# AI 面板

写作范围、参考页、AI 小结、回答写回、多 AI 追问与今日跟进，见[笔记写作与 AI 协作](agent-collaboration.md)。

右边的 AI 面板、「AI 问答」整页、单独的 AI 窗口，以及文章、终端、资料库里通往 AI 的入口。接哪家 AI、账号和模型怎么设，见 [ai-setup.md](ai-setup.md)。

面板的代码主要在 `src/retainnote/ai/panel/`：`AiPanel.tsx`（顶栏）、`Composer.tsx`（输入框）、`Transcript.tsx`（对话）、`panel-state.ts`（状态和动作）。

## 打开和摆放

### 显示方式：侧栏、悬浮、全屏、新窗口
- **怎么用**：面板右上角「显示方式」按钮（「AI 问答」整页时在「···」里），选侧栏（右边的 AI 页签）、悬浮（浮在 RetainNote 上面，拖顶栏移动、拖边和角改大小，下次还在那里）、全屏（就是「AI 问答」），或新窗口（AI 变成单独的窗口，关掉后回到 RetainNote 里）。
- **代码**：`src/retainnote/common/layout-menu.ts`（`layoutItems`）、`src/retainnote/ai/ai-float.ts`（`aiFloatingBox`）、`src/retainnote/wiring/ai-chat.ts`、`src/retainnote/windows/window-main.ts`
- **测试**：`tests/e2e/chat-page.spec.ts`

### AI 问答里调对话那一栏的宽窄
- **怎么用**：AI 问答（整页）里对话和输入框是中间一栏（默认 820px 宽）。鼠标移到这一栏左右两边的空白处，边上浮出一根细竖条，拖它把这一栏拉宽或收窄，另一边对称跟着走（这一栏一直在正中）；最窄 480px，最宽到窗口放得下为止。双击竖条（或焦点在上面按 Home）回到 820px；焦点在上面按 ← → 一步 48px（⇧ 四步）。拖好的宽度记在这个浏览器里，每个对话一样。（照 Kettu 的 thread-width-grips，2026-12-07。）
- **代码**：`src/retainnote/ai/panel/ColumnGrips.tsx`、`column-width.ts`、`ai-panel.css`（`--ai-column`、`.ai-column-grip`）
- **测试**：`tests/e2e/ai-composer-bits.spec.ts`

### AI 问答（整页）
- **怎么用**　点左下角工作区名称，选择「AI 问答」。也可点左上角气泡图标只切换左侧列表，再选会话。左边是会话列表，中间沿用当前 AI 面板，右侧辅助面板按需打开。原来的文件等全局面板会临时收起，仍可从右上角展开。回到「页面」时恢复原来的布局。刷新时按地址中的 `?chat=…` 找回主对话。
- **代码**：`src/retainnote/shell/Sidebar.tsx`、`src/retainnote/wiring/ai-chat.ts`（`openWhole`、`place`）、`src/retainnote/ai/panel/panel-state.ts`（`toggleWhole`）；一行头：`src/retainnote/shell/TopBar.tsx`（`#chat-bar-title`、`#chat-bar-actions` 两个空位）、`src/retainnote/ai/panel/AiPanel.tsx`（`windowBar`：整页时把标题和按钮用 portal 放进这两个空位）
- **测试**：`tests/e2e/chat-page.spec.ts`

### 两个对话并排看
- 点顶栏「对话分屏」新建副对话或选最近的对话。也可以右键选「在右侧分屏打开」，或从列表把单个对话拖到问答区右半边。两边可独立输入、发送、查看回复。副栏的「在主栏打开」会切到该会话并结束分屏。「关闭分屏」只收起副栏。
- 分隔线可拖动，键盘左右键可微调，双击或按 Enter 平分。此浏览器记住比例。两栏各放不下 350px 时改用「主对话」「副对话」切换。分屏只在当前窗口保留，刷新后只打开主对话。
- 代码在 `src/retainnote/wiring/chat-split.ts` 和 `src/retainnote/windows/window-main.ts`，测试见 `tests/e2e/workbench-split.spec.ts`。

### 右侧的工具面板：更改、文件、笔记、终端
- AI 问答里，窗口右上角的按钮打开和收起工具面板。还没开东西时列出能开的：文件（这个对话的文件夹）、笔记、终端、侧面板（当前页的文件、资料库和插件；开着时同一个按钮收起它），下面是「更改」：这个对话改过、还没撤销的文件，最近改的在前，点一个看改动。没改过会说明。开了东西以后变成标签，标签后面的「＋」回到这张单子。
- 点笔记链接、文件引用也在这里开标签。可拖动分隔线、最大化，笔记可以直接改，也能「整页打开」。点笔记里的行号引用仍会标出对应行，地址中保留 `?note=…`。辅助面板随主对话保存。终端与页面共用，刷新后要手动恢复终端。
- 代码在 `src/retainnote/wiring/note-beside-chat.ts`、`WorkbenchTools.tsx`、`ToolsStart.tsx`（能开的）、`changed-files.ts`（改过的文件）和 `workbench-tools-state.ts`。
- 测试见 `tests/e2e/ai-note-beside.spec.ts` 和 `tests/e2e/workbench-tools.spec.ts`。

### 单独的 AI 窗口
- **怎么用**：「显示方式 › 新窗口」后，AI 在自己的窗口里接着这个对话；它改了 RetainNote 里开着的文章，改动先留着，这一轮做完再在 RetainNote 里让你过目。窗口里的「显示方式」能把它放回去。输入框第一行也有 RetainNote 里开着的那篇的标签，点一下附上，和侧栏一样。
- **代码**：`src/retainnote/windows/window-main.ts`、`src/retainnote/windows/retainnote-line.ts`
- **测试**：`tests/e2e/chat-page.spec.ts`

### 顶栏
- 对话标题旁能看到空闲、运行、等你批准或回答、失败、完成等状态。主动停止显示「已停止」。工作区左上角有待处理请求时显示带数量的收件箱，先列批准请求，再列提问，同类按最近活动时间从早到晚排。点击打开原会话，在原卡片核对和回答。
- **代码和测试** `src/retainnote/ai/panel/AiToolbar.tsx`、`src/retainnote/shell/Sidebar.tsx`、`tests/chat-status.test.ts`、`tests/e2e/workbench-chat.spec.ts`。
- 整页问答的顶栏左边是对话名，紧跟着「···」（对话记录、整理笔记、显示方式、设置）。正在做、等你、失败时名字后面写状态，空闲和做完不写。右边是新对话、分屏和工具面板。哪个 AI 在答看输入框下面那一行。侧栏和独立窗口的顶栏写对话名、AI 和状态，群聊显示轮次与当前发言者。
- **代码**：`src/retainnote/ai/panel/AiPanel.tsx`（`Toolbar`、`Title`、`Actions`、`Usage`）、`src/retainnote/ai/panel/composer.css`（照 OpenChamber 的 `layout/Header.tsx`、`HeaderContextUsage.tsx`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/chat-page.spec.ts`

### 新对话，空的不留
- **怎么用**：点「新对话」开一个新的；一句话都没说的对话不进列表，也不存下来，不会留下一堆空的「新对话」。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`newConversation`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 它在等你、做完了的提醒
- **怎么用**：面板不在眼前时，AI 要你批准、问你问题或做完了，AI 页签上出一个黑点，窗口标题前加「● 」，下面弹一句「AI 在等你：…」/「AI 做完了：…」，点「去看看」回到面板；RetainNote.app 在后台时还发到 Mac 的通知中心。面板里没开着的别的对话（左栏对话列表每几秒问一次它们怎么样了）做完、出错或开始等你，也这样说。几个对话差不多同时做完或等你时并成一条：「3 个 AI 对话做完了：」后面是它们的名字（最新的在前，最多三个，其余「其余 N 个…」打开对话管理），点名字去那个对话；正在眼前的对话不提醒。定时任务和 AI 自己设的定时跑的那一轮不说「做完了」「出错了」：没找到新东西的（回答以 `[quiet]` 开头）什么都不说，找到了或没做成的由定时任务自己发一条「定时任务：…」（进「消息」，底部弹一次），不再说第二遍；它跑着时要你批准、回答，照样说「在等你」。别的对话回答以 `[quiet]` 开头的也不说做完了。照 Kettu 的 `attention-notices.ts`。
- **代码**：`src/retainnote/wiring/ai-chat.ts`（`wanted`、`tell`、`goToChat`）、`src/retainnote/common/attention-notices.ts`（`attentionChanges`、`toldElsewhere`、`attentionContent`、`withNotice`、`clipMergedTitle`）、`src/retainnote/common/toast.ts`（`merge`、`links`）；对话列表里每个对话最后一轮的 `lastTurn.automated`（那一轮的话 `via: 'automation'`，`automation-dispatch.mjs` 发的）、`lastTurn.quiet`：`packages/agents/progress.mjs`；面板自己的对话：`src/retainnote/ai/panel/panel-state.ts`
- **测试**：`tests/e2e/ai-subagents.spec.ts`、`tests/e2e/shell-nav.spec.ts`、`tests/e2e/automations.spec.ts`（「a run in a conversation not on screen」）、`tests/attention-notices.test.ts`、`packages/agents/test/progress.test.mjs`

## 欢迎页

### 欢迎页和建议
- **整页问答**　新建对话后，在问候语下方直接输入。点输入框下的建议只会填入草稿，页面引用可点开。点换一批可刷新建议。下方「继续对话」可回到最近的四段对话，跳过当前对话、文件夹和归档项。侧栏保留紧凑的欢迎区。
- **建议怎么来**：按你自己的笔记生成，只用标题、不发正文：每天一批（最近改过的页面标题、最近对话的标题，各有上限），开着某一页时再按这页的标题和小标题生成两三条（页面的标题、小标题变了才重新生成）。存在对话旁边的 `chats/welcome-suggestions.json`（不进 git），当天再打开直接用。生成在后台进行：先显示存着的或从标题拼出来的，生成好了再换上。用哪个模型，按顺序：有便宜的模型时用它（「设置 › 自动帮你做 › 便宜的模型」选的，默认是有 DeepSeek key 时 DeepSeek 的快模型；选了面板里的 AI 时给它的时间和问面板的 AI 一样长）；没有就用面板当前选的 AI 一次性问一句（单独的只读会话，和编辑器里 ⌘J 一样，不进对话列表；设置里 `welcomeSuggestions.agent: false` 可以关掉）——但按页的那几条只在它不花钱时才问它（OpenCode 的免费模型），Claude Code、Codex 这类只生成每天那一批，按页的用标题拼，免得每开一页都花额度；都没有、出错或回答不是要的 JSON，就不调模型，用标题直接拼（「总结《当前页》」「继续写《最近改的页》」「接着聊「最近的对话」」……），永远不空着。出错后半小时内不再重试，↻ 随时强制重新生成。
- 选的 AI 还不能回答（pi 没填 key、DeepSeek 没登录）时，先给几种连法：「免费用 OpenCode」（排第一，点一下就换成它，不用登录；缺少程序时在面板内自动下载，失败可以原地重试）、「用 DeepSeek 账号登录」点一下就打开设置、指着 DeepSeek 卡片并开始登录（没装会先下载）；「我有 API key」在「设置 › AI」里选好 pi、指着它填 key 的地方；「用 ChatGPT 或 Claude 账号」选好 Claude Code（那里一点到 Codex）。
- **代码**：`src/retainnote/ai/panel/Welcome.tsx`；`src/retainnote/server/ai/welcome-suggestions.mjs`（`WelcomeSuggestions`）、`src/retainnote/server/routes/welcome.mjs`；面板的 AI 一次性问一句：`packages/agents/inline-ai.mjs`（`InlineAi.once`）
- **测试**：`tests/e2e/ai-welcome.spec.ts`；`src/retainnote/server/ai/welcome-suggestions.test.mjs`；`packages/agents/test/inline-ai.test.mjs`

### 还没连上 AI 时
- **怎么用**：选的 AI 还不能回答（比如没填 key、没登录）时，欢迎页先列出连上 AI 的几种办法，点一个直接打开对应的设置。
- **代码**：`src/retainnote/ai/panel/Welcome.tsx`
- **测试**：`tests/e2e/ai-welcome.spec.ts`

## 输入框

### 输入框和快捷操作
- 输入框里只有「＋」和发送。「＋」的菜单：附上文件或图片、提及页面或对话（@）、引用内容、固定参考页、插入分子、暂存草稿；加上的变成输入框上方的标签。输入框上方还区分当前笔记、选中内容、对话目标和排队消息。
- 框下面安静的一行：左边选 AI 和操作权限，右边选模型、思考强度，还有上下文用量。权限选择与模型菜单共用设置。面板变窄时这一行只留图标和模型名。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`Composer`：外卡 `.ai-composer-box` 里的 `.ai-composer-outer-top`、外层的状态/目标/排队行 `StatusStrip`、`GoalLine`、`QueueStrip`，内框 `.ai-composer-inner` 里的 `.ai-composer-top`、`PromptInput`、`.ai-composer-bar`、`SendButtons`，框下的 `.ai-composer-below`）、`ComposerAdd.tsx`（「＋」）、`ModelMenu.tsx`（`ModelMenu`、`EffortMenu`）、`AskAlso.tsx`（`AgentMenu`）、`src/retainnote/ai/panel/composer.css`（`.oc-action-disc`、`.oc-composer-row`，窄的时候靠 `@container ai-composer-below`）
- 测试见 `tests/e2e/workbench-chat.spec.ts`、`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-oc-composer.spec.ts`。

### 冬天的雪和霜（在输入框上，12 月；可以换装）
- **怎么用**：12 月和元旦当天，输入框上沿攒一层雪：上下文越满雪越厚、上方飘的雪越多，打字时雪面喷起小雪粒、清空输入喷一波、上下文骤降（比如 `/compact` 压完）雪塌下来重新攒；内框右上角和左下角结着霜花，空输入时最重、边打字边退（约 24 字退完）。鼠标移到卡片上方约 101px 内，右上角浮出「藏起雪景 ×」，右键点雪脊也一样，都关「设置 › 通用 › 外观 › 季节动效」（默认开）。关动效只是关这一层装饰，两层卡的结构还在；系统开了「减少动态效果」时只画静止的一帧。**换装**在「设置 › 外观 › 季节主题」：默认「跟日期」（12 月是雪，21–23 日冬至的汤圆热气与梅瓣梅枝、25 日圣诞的彩灯串与冬青），也可以选一套常年穿（不受日期限制，窗外也画）。
- **代码**：`src/retainnote/ai/panel/seasonal/SeasonalLayers.tsx`（`SnowLayer`、`FrostLayer`）、`seasonal-engines.ts`（雪脊/飘雪/喷雪和霜的公式与绘制、深浅两套配色、`autoThemeForDate`/`resolveSeasonalTheme`）、`seasonal-themes.ts`（冬至/圣诞在雪脊和霜角上的装饰）；开关与主题存在外观设置里（`common/appearance.ts`、`server/appearance-settings.mjs` 的 `seasonalTouch`、`seasonalTheme`），选择器在 `shell/dialogs/ThemeSettings.tsx`
- **测试**：`tests/seasonal-engines.test.ts`；`tests/e2e/ai-seasonal.spec.ts`（锁到 12 月：两层都画出来、设置里选的圣诞/冬至在窗外也常驻、悬停的「藏起雪景」关掉两层）

### 像文章一样写的输入框
- **怎么用**：输入框和文章编辑器一样认 Markdown：`$…$` 写的公式当场画出来，加粗、链接照常显示，发出去是原来写的样子。
- **代码**：`src/retainnote/ai/panel/prompt-editor.ts`（`createPromptEditor`）、`Composer.tsx`（`PromptInput`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 展开、收起输入框
- **怎么用**：输入框右上角的展开按钮把它放大到面板的大半，写长一点的内容；再点收起；发出去以后自动变回小的。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`PromptInput`）
- **测试**：`tests/e2e/input-experience.spec.ts`

### 拖输入框的上沿改高度
- **怎么用**：鼠标移到输入框的上沿，浮出一根细横条，上下拖它改写字那块的高度（最多窗口高度的七成；拖到比空着时还矮就是自动：随字变高）。双击横条（或焦点在上面按 Home）回到自动；焦点在上面按 ↑ ↓ 一步 24px（⇧ 四步）。高度记在这个浏览器里，每个对话一样。「展开」开着时盖过它，收起后回到拖的高度；展开时拖一下就从当时的高度接着拖、展开关掉。（照 Kettu 的 resize-grip，2026-12-07。）
- **代码**：`src/retainnote/ai/panel/ComposerGrip.tsx`、`composer-size.ts`、`Composer.tsx`（`PromptInput`）
- **测试**：`tests/e2e/ai-composer-bits.spec.ts`

### @ 提到页面
- **怎么用**：输入 `@`，输入框上方浮出一个半透明的列表（照 OpenChamber 的 @ 列表，最底下一行写着键怎么用），列出最近打开的页面，接着打字就搜；↑↓ 或鼠标选，Enter 或 Tab 定下，变成一个页面链接，跟着这句话告诉 AI；⌫ 一下删掉整个链接。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`naming`、`mention`）、`prompt-editor.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### @ 别的对话
- **怎么用**：`@` 的列表里，页面后面还有别的对话（标着「对话」）；选了以后输入框第一行多一个「对话：…」标签，发出去时那个对话说过的话作为文件交给 AI。也可以把左边列表里的对话直接拖到输入框上。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`chatsDragged`、对话标签）
- **测试**：`tests/e2e/chat-list-status.spec.ts`

### 仅本次引用正文、选区和数据库
- 点输入框的「＋ › 引用内容」，当前页排在最前，也能按标题或页面标识查找别的笔记。在正文中选好文字后，选「仅引用选区」可以只带选中的部分。阅读预览会排出标题、任务和引文，数据库快照会显示成表格。点「查看发送原文」可以核对来源和实际内容。点「仅附在下一条提问」后，仍可从引用标签打开预览。读取当前页前会先保存编辑，读取失败时可返回重选。
- 正文不含页面头部的属性。摘录注明来源标题、页面标识，选区有行号时也显示范围。正文和选区各取前 6000 个字符，超出会提示截断。直接打开 AI 或切页不会自动摘录正文。
- 在数据库工具栏点星光按钮「用当前视图问 AI」，把当前视图按筛选、搜索和排序后的数据放到输入框。表格有勾选时只取仍在视图里的勾选行，没有符合条件的行就提示。快照带视图名和行数，最多 30 行，除标题外最多 12 个可见字段，每格最多 180 个字符，表格约 1 万字符。超出会提示截断。隐藏列和记录页面的正文都不随表发送。
- 点输入框里的引用标签可以核对原文，点 × 移除。摘录不改问题草稿，切换笔记后仍保留当时的内容。斜杠命令和待答卡片不带这些摘录。发送失败可以带着原文重试，发出后在那条消息中可展开查看。需要每次都提醒 AI 参考某些文件时，用「＋ › 固定参考页」。
- 代码见 `ai/panel/ContextPicker.tsx`、`ai/panel/context-snapshot.ts`、`editor/database/database-snapshot.ts`、`wiring/databases.ts`。测试见 `tests/context-snapshot.test.ts`、`tests/ai-panel-state.test.ts`、`tests/e2e/note-context.spec.ts`。

### 当前页面和选中内容的标签
- **怎么用**：输入框第一行的「当前文章」标签跟着你打开的文章变；文章里选中了内容，还多一个「选中的内容」标签，点它跳回那几行。标签有两种样子：
  - **没附上**（只是「你在看这篇」）：淡灰底、没有框线，字是灰的，前面一个 +。点一下附上（有选中的内容就连它一起）；它的 × 是先不显示这个标签，换一篇文章又出来。没附上也告诉 AI 你开着哪篇，只有标题和文件路径，不带正文和选中的内容：「作者正开着的页面：《标题》，文件 …（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）」。说「看看当前的」时 AI 自己去读这个文件，不用截屏去看。会话接得上的 AI 只在换了一篇时再说一次；pi 放在它的系统提示里。
  - **附上了**（下一句发出时会带上）：有框线，前面是回形针；鼠标停在标题上说「发出时会带上这篇」，点标题打开文章。× 或点回形针取消附上，回到没附上的样子。选中的内容没附上是虚线框，附上了是实线。AI 收到的是「当前打开的文章：…」、它的写作要求，选中的那几行原文；不再另说「正开着的页面」。
  - 附上的是 `state.note`（和「问这篇」是同一个）：发出去以后清掉，标签回到没附上的样子；发不出去时连附上的一起放回来。读屏和测试看回形针按钮「附上「标题」」的 `aria-pressed`、标签的 `data-attached`。
  - 文章已经附上、之后又选了内容：标签旁边多一个回形针按钮「附上选中的内容」。
  - 单独的 AI 窗口里一样：点标签附上 RetainNote 里开着的那篇（窗口不知道那边选中了什么，只附文章）。
  - AI 也能自己问：控制树的 `/pages/open`（`control_read`）是作者现在开着的那篇和选中的行，页面换文章、改选中时告诉服务器（别的设备上开的也算，最后说的为准）。
  - 群聊没有这一行：群聊只收文字，附上了才带上标题。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`ArticleChip`、`SelectionChip`）、`src/retainnote/ai/panel/panel-state.ts`（`attachCurrentContext`、`leaveOutArticle`；发出时的 `open`）、`src/retainnote/wiring/ai-chat.ts`（`askNote`、`reportOpen`）、`src/retainnote/windows/window-main.ts`（`attachCurrentContext`）、`src/retainnote/ai/ai-panel.css`（`.ai-article-chip`）；告诉 AI 的那一行在 `src/retainnote/server/ai/retainnote-agents.mjs`（`contextBlock`）、`packages/agents/telling.mjs`（`openSaid`），只说一次在 `packages/agents/agent-session.mjs`（`#openTold`）；`/pages/open` 在 `src/retainnote/server/articles/open-page.mjs`、`src/retainnote/server/capabilities/pages.mjs`
- **测试**：`tests/e2e/ai-attached-chip.spec.ts`、`tests/e2e/ai-open-page.spec.ts`、`tests/e2e/ai-panel.spec.ts`、`src/retainnote/server/ai/retainnote-agents.test.mjs`、`packages/agents/test/telling.test.mjs`、`src/retainnote/server/articles/open-page.test.mjs`

### 从文章边上把块拖给 AI
- **怎么用**：在文章里选中几块，从左边的把手拖到 AI 面板上，就作为选中的内容交给 AI。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`drop`）、`src/retainnote/wiring/ai-chat.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 粘贴图片
- **怎么用**：在输入框里粘贴截图或图片，或者点「＋ › 附上文件或图片」。可以直接发送图片，也可以配上说明。输入框第一行显示缩略图，点 × 去掉。工作区菜单中的「助手」也支持这样发图。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`pasted`、图片标签）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 粘贴或拖进文件
- **怎么用**：把任何文件粘贴或拖进输入框，或者点「＋ › 附上文件或图片」，它变成一个带回形针的标签；发出去时文件存进这个对话的文件夹，AI 被告知在哪里，自己去读。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`filesIn`、`addFiles`）、`ComposerAdd.tsx`、`src/retainnote/api/conversations.ts`（`keepConversationFile`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 长粘贴变成标签，能看能改
- **怎么用**：一下粘贴很多行（日志、输出）时，它不铺满输入框，而是一个「粘贴了 N 行」的标签；点开能看全部、直接改，「完成」留下改动，「放回输入框」变回普通文字。你说的话下面这段是折起来的，点开能看。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`PasteChip`）、`paste-label.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/input-experience.spec.ts`

### 插入分子
- **怎么用**：「＋ › 插入分子」里选一种（比如 SMILES），分子像文章里一样画在输入框里，发出去是它的代码块。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`insertables`）、`prompt-editor.ts`
- **测试**：`tests/e2e/input-experience.spec.ts`

### / 命令
- **怎么用**：在开头输入 `/`，输入框上方浮出命令列表（照 OpenChamber 的命令列表：名字、做什么、右边一个小标写是谁的命令——RetainNote 还是这个 AI），列出这个 AI 提供的命令（比如 `/compact`）和 RetainNote 自己的 `/goal`，选一个照原样发出去。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`RETAINNOTE_COMMANDS`、`command`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 对话的目标（/goal）
- 单独输入 `/goal` 回车可查看目标，设定目标后无需先发消息就能跨重启保留。设置失败时保留输入供修改，未设置时暂停或继续会提示原因。
- **怎么用**：写 `/goal 把推导写完整` 给这段对话定个目标，之后每一轮都提醒 AI；输入框的框顶多一行「目标：……」（照 OpenChamber 的目标行：靶子图标，进行中绿、暂停了黄），右边能暂停、继续、×清除。`/goal pause`、`/goal resume`、`/goal clear` 也行。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`GoalLine`）、`src/retainnote/api/conversations.ts`（`setConversationGoal`）
- **测试**：`tests/e2e/ai-goal-organize.spec.ts`

### ↑ 翻出说过的话
- **怎么用**：输入框空着时按 ↑，一句句翻出之前说过的话（最近的在先），↓ 往回，最后回到你正在写的；翻出来的改了就是你的新草稿。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`recall`、`keyDown`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 每个对话自己的草稿
- **暂存多条**　点「＋ › 暂存草稿」可保存、取回、删除和撤销删除。取回时会先把当前输入存好。每个会话在本机最多留 20 条纯文字，每条最多 2 万字符。带附件、引用或存储失败时保留输入。暂存内容不会自动发送。见 `DraftStash.tsx`、`draft-stash.ts`。
- **怎么用**：写了一半去看别的对话，回来还在；刷新后文字也还在。左边列表里有没发的话的对话标着「草稿」。
- **跟人走**：没发的字（只是文字；图片、文件、引用只留在这台设备这一次）也存在服务器上（笔记文件夹的 `chats/drafts.json`），换一台设备打开这个对话就在。停手约 1 秒、离开这个对话、关页面时送上去；发出去或清空马上送。别处改了：这台的输入框没在打字（没有焦点，或里面还是空的），而且这台从上次和服务器一致以来没改过，就跟着换；正在这台上打的字从不被盖掉，松开焦点后再对一遍。一处发出去，别处没改过的跟着清空。服务器最多留 100 个对话、每个 2 万字、30 天没动的丢掉。
- **代码**：`src/retainnote/ai/panel/panel-drafts.ts`、`src/retainnote/common/chat-drafts.ts`；服务器 `src/retainnote/server/author-prefs.mjs`、`routes/prefs.mjs`（`GET /api/retainnote/prefs/drafts`、`PUT /api/retainnote/prefs/drafts/:id`，事件 `chat-draft`）
- **测试**：`tests/e2e/chat-list-status.spec.ts`、`tests/e2e/author-prefs.spec.ts`（两台设备）、`src/retainnote/server/author-prefs.test.mjs`

### 随手打字进输入框
- **怎么用**：点了一下对话里的字（不是按钮、输入框）以后直接打字或粘贴，字进到输入框里，不用先点输入框。
- **代码**：`src/retainnote/ai/panel/type-to-input.ts`（`typeToInput`）
- **测试**：`tests/e2e/chat-list-status.spec.ts`

### 用了多少上下文
- **怎么用**：输入框下面那一行最右边一个小圆圈和百分比（面板太窄时只有圆圈），鼠标停上去看用了多少、这次对话花了多少钱；过六成圆圈变黄，快满时变红，点一下用 `/compact` 压缩（AI 有这个命令时）。AI 报告过用量才有。
- **代码**：`src/retainnote/ai/panel/ContextUsage.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

## 发送、停下、排队

### 发送和换行、中文输入法
- **断线重发**　在当前页面重新提交恢复的原稿，沿用原请求编号和已上传的附件。改稿或成功后再次发送同一句话会生成新编号。服务器分会话、操作保存成功回执，最多 7 天或每会话 1,000 条。接收后、写入回执前崩溃仍可能重复执行。见 `panel-state.ts`、`server/ai/send-receipts.mjs`。
- **怎么用**：Enter 发送，Shift+Enter 换行；中文输入法正在选字时按 Enter 不会发出去。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（`keyDown`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 停下和继续
- **怎么用**：AI 在做时发送键变成里面一个红方块的圆，点它或按 Esc 让它停下（打了字时圆是「插话 / 排队发送」，旁边另有一个红 ■ 停下）；停下以后「已停止」后面有「继续」，点了从停下的地方接着做。停下时有排着队的话，它们不自动发出去（停下就是想让它停），队列上方写「已停下：排队的话还没发」，点「发出」按顺序发、点「全部删掉」一句都不发；每句的「立刻发」只发这一句。一轮自己做完（不是你按的停）时，排着的照旧自动发。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`、`AiPanel.tsx`（Esc）、`Items.tsx`、`panel-state.ts`（`stopAsked`、`queueHeld`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-waiting.spec.ts`、`tests/ai-panel-state.test.ts`

### 插话
- **怎么用**：AI 在做时照样打字，能插话的 AI 按 Enter 就插话，它做完手头这一步就看到；你的话下面标着「插话」。输入框上方有卡片在等你回答（要不要允许、AI 问你的）时不插话，见「卡片在等时打字」。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`、`panel-state.ts`（`steerable`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`

### 排队要说的话
- **重开后继续**　主面板把普通文字队列按对话保存在本机。刷新后先暂停，核对再发出。显示「发送结果未知」时先检查对话是否已收到，原样重试沿用原请求编号。带图片、附件、引用、长粘贴或分工的排队消息仅在当前窗口保留。相关代码见 `ai/panel/panel-outbox.ts`。
- **怎么用**：不能插话的 AI，或者按 ⌘Enter，或者带着图片、文件、选中内容时，这句话排在输入框的框顶（照 OpenChamber 的排队条：一句是一行，前面一个钟；两句以上先是一行「排队要说的话 N」，点它收起、展开），这一轮做完再发；排着的可以点一下拿回输入框改、「插话」、「立刻发」（停下它先说这句）或 × 删掉。删掉后底下的提示条有「撤销」（8 秒），点它或在输入框外按 ⌘Z，这句放回原来的位置（它前面的发出去了就排到最前）；停着时放回来的等你点「发出」。你按停下（■、Esc）时排着的不自动发，见「停下和继续」。（撤销照 Kettu 的 queue-undo，2026-12-07；以前 × 是把它拿回空着的输入框，输入框里有字时就直接没了。）
- **代码**：`src/retainnote/ai/panel/Composer.tsx`（排队那一块）、`panel-state.ts`（`removeQueued`）、`queue-undo.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-waiting.spec.ts`、`tests/e2e/ai-composer-bits.spec.ts`

### 卡片在等时打字
- **怎么用**：输入框上方有卡片在等你回答时，输入框的占位字说先回答它。AI 问你的问题能自己写回答（有「或者自己写…」）时，在输入框里写的话按 Enter 就是这张表单的回答；要不要允许的卡片（和只能选、不能写的问题），按 Enter 不发出去，字留在输入框里，状态行说「AI 在等你点上面的「允许」或「拒绝」；你打的字留着，回答完再发」，卡片闪一下、滚到看得见。回答完以后 Enter 照常插话、排队或发送。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`waitingAsk`、`answerTyped`）、`Composer.tsx`（占位字、闪一下）、`asked-list.ts`（`ownWordsField`）
- **测试**：`tests/e2e/ai-waiting.spec.ts`、`tests/ai-panel-state.test.ts`

### 输入框下面的状态
- **怎么用**：连不上 RetainNote 服务器等情况在输入框的框顶用一行说明（照 OpenChamber 的状态行：前面一个图标，出错是红字；话长就折行），后面有「重试」或去设置的按钮；没发出去的话放回输入框，可以再发。
- **代码**：`src/retainnote/ai/panel/Composer.tsx`、`Items.tsx`（`SettingsFix`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

## 模型、思考强度、权限

### 选 AI
- **怎么用**：输入框下面那一行最左边是现在用的 AI（logo 和名字，窄面板只有 logo），点开选别的 AI（Claude Code、Codex、pi……），接着这个对话说；AI 在做事时不能换（菜单照样能开，能勾「也问」）。原来在模型菜单底部的「程序」挪到了这里。同一个菜单里每个别的 AI 右边能勾「也问」，见「同时问几个 AI」。
- **代码**：`src/retainnote/ai/panel/AskAlso.tsx`（`AgentMenu`）、`panel-state.ts`（`chooseAgent`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-ask-several.spec.ts`

### 模型菜单
- **换完马上发送**　模型、思考强度或权限还没改完就发送，会等它改完再发，状态行有提示。没改成就不发，话回到输入框，可以重试。见 `model-choice.ts`（`settled`）和 `panel-state.ts`（`send`）。
- **下轮换模型**　回答过程中可在同一 AI、同一服务内预约下一轮模型，选回当前模型可取消。当前回答照常完成，切换成功后再发送排队消息。切换失败会暂停队列。见 `model-choice.ts` 和 `packages/agents/agent-session.mjs`。
- **怎么用**：输入框第三行、AI 右边点模型名（或按 ⌘/），打字搜，Enter 选定；换模型、换同一个 AI 的另一家服务都是接着这个对话说。点 ☆ 设为常用，常用的排在前面，⌥⌘↓/⌥⌘↑ 在常用模型之间换；常用模型存在服务器上，各台设备一样，一台改了别的马上跟着变（`common/shared-prefs.ts`）。菜单底部是「权限」（pi 还有命令沙盒的开关）；选 AI 不在这里，见「选 AI」。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`（`ModelMenu`）、`model-choice.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/author-prefs.spec.ts`

### 换了 AI 或模型的那条线
- **怎么用**：换了 AI 或模型以后说的第一句话上面，有一条细线「换成了 某某」。
- **代码**：`src/retainnote/ai/panel/TurnChrome.tsx`（`SwitchRow`）、`turn-layout.ts`
- **测试**：`tests/e2e/ai-panel-turns.spec.ts`

### 思考强度
- **怎么用**：输入框底栏、模型右边的「思考」菜单（照 OpenChamber：大脑图标 / 现在的档位，最高一档红字、次高一档黄字）选低、中、高；Shift+Tab 在几档之间换，换了会提示一下。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`（`EffortMenu`）、`Composer.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 什么要问你
- **怎么用**：输入框下面那一行（或模型菜单里的「权限」一栏）选 AI 做事前要不要问你：每步都问、自动改文件（命令要问）、自动（只问危险的）、全部允许、只做计划；Codex 是只读到完全访问四档。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

## 对话怎么显示

### 回答边来边显示
- **怎么用**：AI 的回答一边生成一边显示，最后有个小点、新字淡入；模型一次送来一大段（或整段才送来）时也一小段一小段放出来，不一下子跳出整屏。打开以前的对话（哪怕几秒前才结束）时，最后一段回答一下子全显示，不再放一遍（放的时候对话停在离底部差几十像素的地方）。
- **代码**：`src/retainnote/ai/panel/paced-text.ts`、`Items.tsx`（`Message`）、`src/retainnote/ai/ai-streamdown.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-panel-turns.spec.ts`（打开长对话）

### 回答里的表格
- **公式**　Markdown 表格中的绝对值、集合和条件概率公式可以包含竖线。流式显示和服务器生成的 HTML 共用 `packages/answer-text/table-math.ts`。
- **展开表格**　在表格旁点「展开表格」，横向滚动仍可看首列。输入多个词筛选同时包含这些词的行。关闭后原表格的滚动位置和内容不变。见 `ai/panel/TableExpand.tsx`、`tests/e2e/ai-annotations.spec.ts`。

### 回答里的链接停在中文前面
- **怎么用**：AI 直接写的网址（没用 `[字](地址)`）到中文标点就结束：「见https://a.com/x。然后…」里链接只到 `x`，句号和后面的字不算进去；两个网址中间夹一个汉字（`https://a.com/x和https://b.com/y`）是两个链接；`**https://a.com**打开` 的链接不带 `**`。路径里的汉字照旧算（`https://zh.wikipedia.org/wiki/首页`）。只用于 AI 的回答（面板画的和服务器画的一样）；笔记、博客不变，因为编辑器读 Markdown 不按这条（以后编辑器也这样时再一起改 `@blog/markdown/syntax.mjs`）。单个 `~` 不算删除线、中文旁的加粗照旧。
- **代码**：`packages/answer-text/cjk-links.ts`（`remarkCjkLinks`、`answerLinkSyntax`）、`packages/answer-text/cjk-autolink.ts`（改 remark-gfm 认网址的规则，照 Kettu）；用在 `src/retainnote/ai/ai-streamdown.tsx`（`REMARK_PLUGINS`）和 `src/retainnote/server/ai/answer-html.mjs`（`parseAnswer`）
- **测试**：`packages/answer-text/test/cjk-links.test.ts`、`tests/e2e/ai-drawings.spec.ts`

### 回答里的 SVG 和 Mermaid 画成图
- **怎么用**：AI 回答里的 ```` ```svg ```` 代码块（和它直接写的一段 `<svg>…</svg>`）显示成图，```` ```mermaid ```` 显示成流程图这类图。图是一张 `<img>`（SVG 里的脚本不会跑、不会去载别的东西），点它和回答里别的图片一样放大看；鼠标移上去右上角有「看源码」「复制」，源码那边「看图」回来。暗色下，黑线画在透明底上的 SVG 自动垫一张白纸（按钮「浅色底」开关）。Mermaid 图用 RetainNote 的颜色（亮色、暗色各一套，切换时重画），框是平的；第一次遇到 Mermaid 图才加载 Mermaid（不拖慢启动），画好的图记着，再打开对话直接显示；离屏幕远的等滚近了再画。还在写的图先占一个虚线框「正在写图…」，可以「看源码」；画不出来的 Mermaid 显示「这张图画不出来：原因」和它的源码。太宽的图（横着的流程图）在面板里缩小，但不小于原来的七成，再宽就左右滚。有插件画同一种代码块时用插件的（正文的 Mermaid 插件写了 `answers: false`，回答里还是这一种）。
- **代码**：`src/retainnote/ai/drawings/Drawings.tsx`（`SvgBlock`、`MermaidBlock`）、`svg-picture.ts`（读成图、要不要白纸）、`packages/ui/mermaid-render.ts`（和正文的图共用；按需加载、`securityLevel: 'strict'`、颜色、一张一张画、缓存）；`src/retainnote/ai/ai-streamdown.tsx`（`Code` 交给它）、`src/retainnote/ai/panel/ServerAnswer.tsx`（服务器画的回答里接手：`drawingPlaces`）；直接写的 `<svg>` 变代码块：`packages/answer-text/inline-svg.ts`；样式 `src/retainnote/ai/ai-prose.css`（`.ai-drawing`）。照 Kettu（AGPL-3.0，见 THIRD_PARTY_NOTICES.md）
- **测试**：`tests/ai-drawings.test.ts`、`packages/answer-text/test/inline-svg.test.ts`、`tests/e2e/ai-drawings.spec.ts`

### 思考
- **怎么用**：AI 的思考是执行过程里的一行（照 OpenChamber 的 reasoning 行，2026-12-08）：脑袋图标、灰字「思考」、它在想什么（第一个标题或第一句，一行放不下就 …），点开看全文（在一块左边有细竖线的地方，最高是对话高度的五分之二，自己滚；点那条竖线也收起）。正在思考时写「正在思考」（光扫过；还没有标题时后面跳着 OpenChamber 的三个点），下面一个三行高的小窗滚动显示最新的几行、上下渐隐。后面来了别的东西（下一步、你的插话）它就想完了，不再写「正在思考」。连着说了两遍的同一段（Codex 有时给两段一样的小标题）只显示一遍，存下的原文不变。
- **代码**：`src/retainnote/ai/panel/activity/rows.tsx`（`ThoughtRow`，照 codeg 的 thought-row）、`activity/model.ts`（`thoughtTitle`、`thoughtShown`）、`ThinkingWindow.tsx`（照 Open Vetta 的 LiveThinkingView）；样子照 OpenChamber 的 `message/parts/ReasoningPart.tsx`；想了多久由服务器记在思考上（`packages/agents/transcript.mjs` 的 `thoughtEnds`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-thinking-steady.spec.ts`；`tests/ai-activity.test.ts`

### 每一轮的执行过程
- **怎么用**：AI 一轮里干的活收成一行灰字，没有图标，后面跟着 ›（展开时是 ⌄），说做了什么而不是走了几步：「编辑了 1 个文件，运行了 2 条命令 · 1 次失败 · 1 分钟 4 秒」（2026-12-27 起，照 Claude 桌面版；最多说三类，还有别的加「等」；没用工具的写「执行过程」；失败的红字，点它展开到第一个失败的步骤；后来重做成功的写灰色「N 次失败，已恢复」；有中断的写「N 次中断」；你拒绝的步骤不算失败，灰字「已拒绝」）；还在做时写「进行中 N 步」（光扫过）。这一行数的是整轮：中间插了话，插话后面的步骤也算；用时是它一共做了多久，重启、「继续」前做的也算（`TurnRecord.worked`），停着的那段不算。展开后下面是一步一行（见「每一步一行」），还在做时最后一行是 OpenChamber 的转圈（loader），做完后八行以上的（或中间插过话的）末尾有「⌃ 收起 12 步 · 1 分钟 4 秒」，短的点顶上那一行收起。中间插了话时步骤断成几段，插话上面那段已经过去了：里面不写「正在」、末尾不转圈，转圈只在正在写的最后一段末尾。你看着它做的那一轮做的时候开着，做完就收成一行、只露出回答（作者：思考完就该折叠；codeg 是等你再说一句才收）；你点开的几轮，再说一句话时又都收起；重新打开的对话各轮都收着；点这一行再展开。步骤后面没有回答的一轮（停在一步上）不能收。2026-11-25 以前的对话也一样，只是不写用时。收起时这一行后面带它看过的小图。还没有步骤时，对话最后是 OpenChamber 的状态胶囊「（AI 的 logo）正在做 · 12秒」。展开着往下滚时，这一行钉在对话顶上，随时能点它收起；钉住时它所在那一横条（对话整个宽度，从顶上到它下面一点、再淡出）是实心的底，滚过去的步骤不从它上下左右透出来，点这一条不会收起；没钉住时周围什么都不盖。
- **代码**：`src/retainnote/ai/panel/activity/ActivityTimeline.tsx`（`ReplyView`；`useStuck` 看这一行是不是钉住了，`.activity-capsule-bar`）、`activity/work-words.ts`（做了什么）、`activity/activity-header.tsx`（照 OpenChamber 的 `engine/native/rows/turnFold.ts`、`foldLine.ts`）、`activity/timeline-foot.tsx`、`turn-layout.ts`、`Transcript.tsx`（做完就收起，说话时收起以前打开的）、`TurnChrome.tsx`（`RunningClock`：照 OpenChamber 的 `StatusRow.tsx`、`WorkingPlaceholder.tsx`）
- **测试**：`tests/e2e/ai-panel-turns.spec.ts`、`tests/e2e/ai-thought-folds.spec.ts`、`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-subagents.spec.ts`、`tests/e2e/ai-capsule-sticky.spec.ts`、`tests/e2e/ai-turn-display.spec.ts`（插话、重启后接着做、说两遍的思考、还在跑的命令；WebKit：`ai-turn-display-webkit.spec.ts`）；`tests/ai-turns.test.ts`、`tests/ai-activity.test.ts`

### 谁答的、用了多少
- **缓存提醒**　同一 AI 和模型连续两轮都成功且报告了缓存读数，输入都达到 2 万 token，才检查命中率。上轮至少 50%，本轮下降至少 25 个百分点、按本轮输入折算少命中至少 1 万 token，且实际缓存读取变少时，用量旁显示下降标记。点开可看前后百分比。见 `turn-words.ts`、`TurnChrome.tsx`。
- **怎么用**：回答上面不再署名（群聊除外）。一轮最后一个回答下面那一行（照 OpenChamber 回答下面的 facts：先说谁答的，再是按钮）写着 AI 的 logo、哪个 AI、哪个模型、用了多久、用了多少（「Codex · gpt-6.2-sol · 30分41秒 · 11.6M」）；「11.6M」点开是这一轮的 token、缓存命中、花费。这一行放不下时它先让：截短成「…」，全部写在鼠标停上去的提示里，不换行。
- **代码**：`src/retainnote/ai/panel/TurnChrome.tsx`（`AnswerDetails`、`UsagePill`）
- **测试**：`tests/e2e/ai-panel-turns.spec.ts`、`tests/e2e/ai-chat-tidy.spec.ts`

### 很长的一句话折起来
- **怎么用**：你说的很长的话只显示前几行，下面「展开」；展开后「收起」。
- **代码**：`src/retainnote/ai/panel/fold.ts`、`Items.tsx`（`UserText`）
- **测试**：`tests/e2e/ai-panel-details.spec.ts`

### 回答折叠（照 TextFold）
- **怎么用**：每条够长的回答下面那一行里写着它现在的层级（「全文 ⌄」「关键句 ⌄」，折着时是蓝的；AI 概括的带一个小星），点开一个小面板：分段层级条（全文 / 关键句 / 简述 / 要点 / 一句话，五个图标，当前级有凸起的滑块，点哪级这条回答就到哪级，也能按住拖着走，← → 一级一级走）、这一级是什么、「335 / 524 字」、「AI 折得更准」；Esc 或点别处关上（2026-12-03 以前这一条单独占回答下面一行）。折掉了内容的那一段，末尾是一个灰色的「⋯」小胶囊（不是「…」：以前读起来像 AI 话没说完），鼠标在这一段上时变蓝，点它和点这一段一样原地展开；它不算字，复制和 ⌘F 都不带它。折着时点回答里任何一段（段落、列表项、「⋯ 代码 3 行」这种占位行）只这一段原地展开成原文，左边一条淡蓝细线、很淡的底色，再点收回；点标题是这一节展开 / 收起；一句话那级点一下回到简述。拖着选字、双击选词、点链接、公式、文件路径、代码块和表格都照旧，不会展开。鼠标在某条回答上按住 ⌘（Ctrl）滚滚轮、或触控板双指捏合，这条回答在层级之间连续缩放，鼠标所在的那段留在屏幕上原来的位置（下面没有内容可滚时做不到），停下后吸附到近的一级。在面板里按 ⌥1–⌥5 作用于鼠标所在（或最近指过）的那条，没有就最新一条。换级时留下的段落从原位置滑到新位置，新出现的淡入，没了的原地淡出，回答的高度跟着变（照 TextFold「词会移动」，按段落做）；系统设了减少动画时直接换。⋯ 菜单里「新回答默认层级」决定还没手动调过的回答在哪一级（记在本机，默认全文）。⌘F 也搜折掉的原文，跳到那一处时那一段原地展开（一次一段，跳到别处收回）。开头的「好的！下面是……：」、结尾的「希望对你有帮助」这类客套话在全文以下不显示。正在写的回答不折（写完才折），短的不折。复制按钮、插入到页面拿的是全文；拖块的把手、把手菜单的「复制」「插入到页面」拿的是这一块的原文（不带「…」）；选中一部分复制的是看到的那部分。
- **规则和模型**：先一律按规则折，看到的都是 AI 的原话（照 TextFold 的 `fold.ts` 和 `ladder.py` 的 `local`：中文挑「最像结论的一句」、按标点在字数预算内截、主题去掉开头的虚词和序数）。点某条回答下面的「AI 折得更准」，才把这一条送给便宜的模型（「设置 › 自动帮你做」里选的）问一次（照 `ladder.py` 的 `prompt_for`）：关键句是模型挑的原句，简述、要点、一句话是模型写的，那行小字标「AI 概括」；问不成按规则折，按钮变「再让 AI 折」。结果存在对话的 `chats/<对话>/ai/answer-folds.json`，以后打开直接用、不再问。没有便宜的模型时点它打开「设置 › 自动帮你做」的「便宜的模型」卡；设置里 `answerFold.model: false` 时不显示这个按钮。
- **句子怎么切**：中文句号后面紧跟着的 `**`（`~~`、`_`）只有在这一句前面有没合上的加粗、或者后面不是字时才算这一句的收尾；是下一句开头的加粗就留给下一句（以前被这一句拿走，关键句里显示成「仍在跑。****」，下一句的数字也不粗了）。代码里的 `**` 不算加粗。
- **代码**：`packages/answer-text/fold.ts`（规则；`FOLDED_MARK`：面板里折掉内容的地方放的记号）、`sentences.ts`（切句：`closedBy`、`balance`）、`fold-model.ts`（问模型的提示词、读回答）、`rules.ts`（客套话）、`src/retainnote/ai/panel/AnswerFold.tsx`（`useAnswerFold`、`FoldedAnswer`、`FoldPicker`）、`src/retainnote/ai/ai-streamdown.tsx`（`foldMarks`：记号画成「⋯」胶囊）、`panel/answer-fold-state.ts`、`panel/chat-find.ts`（`foldedPartOf`）、`panel/FindBar.tsx`、`panel/stick-to-end.ts`（`LEAVE_END`）、`server/ai/answer-folds.mjs`、`server/routes/answer-folds.mjs`
- **测试**：`packages/answer-text/test/fold.test.ts`、`fold-model.test.ts`、`src/retainnote/server/ai/answer-folds.test.mjs`、`tests/e2e/ai-answer-fold.spec.ts`、`tests/e2e/ai-chat-tidy.spec.ts`

### 只想了没说
- **怎么用**：一轮结束 AI 只想了、什么都没说时，对话里说一声，「接着说」让它把想出来的结论说出来。
- **代码**：`src/retainnote/ai/panel/Items.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 压缩上下文
- **上下文已满**　识别到上下文超限后暂停队列。「取回原问题」或「另开对话」把文字放回输入框，供你检查已完成的操作。支持压缩的 AI 还会提供「压缩」。检查附件、图片和选区后手动发送，避免重复执行。pi 已有的自动压缩仍按原流程工作。
- **怎么用**：AI 压缩之前的内容时，对话里一行（照 OpenChamber 的提示行：剪刀图标、灰字）「正在压缩上下文…」，压完是「上下文已压缩」，点开看它留下的摘要。停下、提示也是这样一行（图标、灰字）。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Compaction`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 长对话不卡
- **怎么用**：几百轮的对话打开、滚动、拖面板宽度都和短对话一样快；打开时直接在最后。
- **代码**：`src/retainnote/ai/panel/Transcript.tsx`（`Virtuoso`）、`stick-to-end.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-turns.spec.ts`

### 回答用服务器画好的
- **怎么用**：打开以前的对话，回答先照旧在页面里画（不等服务器）；服务器画好的 HTML 到了就悄悄换上，看起来一模一样，所有操作照旧（拖块、块菜单、复制代码 / 表格 / 公式、文章和引用、文件、分子等插件的块、选中后的工具条、回答折叠）。最近 8 条先要，往上翻到更早的回答时再按需要（一次最多 16 条）；正在写的回答不要。换到别的对话再回来，直接用存着的，不再请求。服务器没有、版本对不上、请求失败时，还是页面自己画。只用于「全文」，折叠到别的层级时页面自己画。
- **代码**：`src/retainnote/ai/panel/rendered-answers.ts`（要哪些、存着、核对版本）、`ServerAnswer.tsx`（换上、接手把手 / 表格 / 代码 / 插件 / 引用）、`Transcript.tsx`（`useRenderedAnswers`）、`src/retainnote/api/conversations.ts`（`renderedAnswers`）；服务器那边和约定见 [backend-render.md](../backend-render.md)
- **测试**：`tests/ai-rendered-answers.test.ts`、`tests/e2e/ai-rendered-answers.spec.ts`、`tests/e2e/ai-rendered-answers-webkit.spec.ts`

### 跟到最新、↓ 回到最新
- **怎么用**：AI 说话时对话一直停在最后；你往上翻了就不再拽回来，对话这一栏底部正中出现 OpenChamber 的 ↓ 胶囊（AI 在做事时胶囊里还写着「正在做…」），有新内容时带一个点，点它回到最后。
- **代码**：`src/retainnote/ai/panel/Transcript.tsx`、`stick-to-end.ts`、`PromptNavigator.tsx`（`ScrollToBottomButton`，照 OpenChamber 的 `components/ScrollToBottomButton.tsx`）、`follow-end.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-turns.spec.ts`

### 再打开停在读到的地方
- **宽度改变**　离开底部阅读时，记录段落位置和相邻段落的数字摘要。重开时如果宽度变化，优先找回原段落，找不到才退回原来的行和偏移量。贴底时仍跟到最新。见 `reading-place.ts`。
- **怎么用**：往上翻着看的对话，换到别的再回来，还在原来那一行；期间有了新内容就到最后。放回原来那一行后你还没滚动或点过，就说了新的话，也跟到最后。
- **代码**：`src/retainnote/ai/panel/reading-place.ts`
- **测试**：`tests/e2e/chat-list-status.spec.ts`、`tests/e2e/ai-panel-turns.spec.ts`

### 右上角的跳转（照 OpenChamber 的 prompt navigator）
- **怎么用**：说过三句以上的对话，右上角（AI 问答整页时在对话那一栏的右边）几道短横（最多五道，再长也是五道），深的那道是现在读到的位置；鼠标停上去一下（或点一下）展开你说过的每句话的列表，现在这句标出来、在列表中间；点一句跳过去；列表里 ↑↓ Home End 移动、回车跳过去、Esc 关上；鼠标离开一会儿就收起。⌘⌥[ 和 ⌘⌥] 跳到上一句、下一句。（2026-12-08 以前是右边每句一道线、悬停看字。）
- **代码**：`src/retainnote/ai/panel/PromptNavigator.tsx`（`PromptNavigatorRail`，照 OpenChamber 的 `components/PromptNavigatorRail.tsx`）、`Transcript.tsx`（`marks`、⌘⌥[ ⌘⌥]）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-oc-transcript.spec.ts`

### 这段对话里的提问
- **筛选我的提问**　有至少三条提问时，从对话右侧打开大纲。空格分开的词须全部出现在同一条提问或同一条回答中，忽略英文大小写。每轮最多显示一次，优先显示匹配的提问。仅回答匹配时显示摘要，回车跳到回答。上下键选条目，Esc 收起，「复制提问」始终复制那一轮的完整原问题。见 `ai/panel/PromptNavigator.tsx`。
- **怎么用**：右下角一个按钮，打开是这段对话里「我问的」「问问」「AI 问我的」三栏，点一条跳到那里。
- **代码**：`src/retainnote/ai/panel/Transcript.tsx`、`asked-list.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 要点
- **怎么用**：说过一阵的对话，最开头有一张「要点」卡片：结论、关键数字、用过的命令、踩过的坑、还没解决的；前四条，「展开」看全部；点一条跳到说它的地方，能「更新要点」「复制」。卡片是对话的一部分，跟着对话滚走，不钉在顶上（2026-12-03 起；以前钉着，盖住下面的表格）；对话里钉住的只有展开的执行过程胶囊。滚过它以后，对话标题那一行（侧栏面板的顶栏、「AI 问答」整页窗口那一行，标题和服务名后面）出现一个小的「要点 7 ⌄」，点开是同样的卡片（全部几条，自己滚）：点一条跳过去并关上，「更新要点」「复制」照旧；Esc 或点别处关上。要点由便宜的模型整理（「设置 › 自动帮你做 › 便宜的模型」）；还没整理时开头一行「对话停下半小时后会自动整理要点 · 现在整理」。没有便宜的模型时什么都不写；「··· › 整理要点」会说还没有便宜的模型，「去选」直接打开那张卡片。卡片到了、变高了，停在最后的对话还在最后；点它的「现在整理」「更新」「复制」不算往上翻（`data-keeps-end`）。
- **代码**：`src/retainnote/ai/panel/DigestCard.tsx`（`useDigest`、`DigestCard`、`DigestChip`）、`Transcript.tsx`（卡片放在列表的头 `.ai-items-start`；`lookPast` 看滚没滚过；小标签用 portal 放进标题旁的 `.ai-digest-host`）、`AiPanel.tsx`（`.ai-digest-host`）、`stick-to-end.ts`（`over`：列表头变高时停在最后）、`src/retainnote/api/digest.ts`、`src/retainnote/ai/panel/panel-state.ts`（`digestNow`）
- **测试**：`tests/e2e/chat-digest.spec.ts`、`tests/e2e/ai-chat-tidy.spec.ts`（侧栏 340px 和整页）

## AI 做事的过程

### 每一步一行（照 OpenChamber）
- **怎么用**：每一步一行（照 OpenChamber 的工具行，2026-12-08；以前是 codeg 的竖线和圆环）：最左边 14px 的类型图标（脑袋思考、文件读取、放大镜搜索、地球抓取网页、>_ 命令、笔改文件、扳手其他工具、清单计划、机器人子代理），鼠标移上去换成 ›、展开时是 ⌄；后面是灰字的动作和它对着什么（深一点的字）：「读取 src/a.ts」「抓取 linux.do/t/…」、「命令 跑一下测试」（AI 自己的说明，没有就是命令本身，等宽）、「编辑 src/panel.ts」；其他工具是深一点的名字加参数。紧跟在后面的小字：+3 −1（绿红）、跑久了的用时、「已批准一次」、没顺利做完的一个词（红「失败」、红「命令不存在」、灰「无匹配」「已中断」、黄「等你处理」）。图标：失败红、等你黄、中断变淡；在做的那一步动作的字上有光扫过。AI 在步骤之间说的话夹在步骤中间，和回答一样的字。
- **代码**：`src/retainnote/ai/panel/activity/`（`rows.tsx`、`activity-row.tsx`、`rail-icon.tsx`、`step-visuals.tsx`、`model.ts`）、`ai-panel.css` 的 `.activity-*`；照 OpenChamber 的 `message/parts/toolRow/ToolPartContent.tsx`、`toolRowStyles.ts`、`toolPresentation.tsx`（图标）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-oc-transcript.spec.ts`；`tests/ai-activity.test.ts`

### 点开一步看细节
- **怎么用**：点一行（鼠标移上去图标换成 ›）在它下面展开，往里缩一点、左边一条细竖线（照 OpenChamber 的 BlockBody、BlockLine；点竖线也收起）：命令先写 `$ 命令`（命令短的直接是输出），再是输出（网址能点；命令自己的颜色留着：红、绿、黄、蓝、紫、青，粗体，暗的灰色，换成浅色、深色主题里都看得清的颜色，黑白和底色不留；复制出来是纯文字），底下「N 行」和「复制命令」「复制输出」；改文件看加了和删了的行（一行改成另一行时，里面改了的词标出来：删掉的淡红底、加上的淡绿底；中文按词分，一段话改一个词只标那个词，不是整段；行前的 − + 照旧；很长的行、太多的行不逐词比）；其他工具看参数和结果；读的图。失败的步骤自己展开，错误原文在一个浅红框里（OpenChamber 出错的颜色）（后来重做成功的不自己展开）；等你允许过的那一步也一直开着。正在运行的命令折着时下面露出最后三行，跑过 10 秒右边一个走着的钟。
- **代码**：`src/retainnote/ai/panel/activity/rows.tsx`（`Printed`：命令输出的颜色）、`activity/detail-box.tsx`、`activity/activity-row.tsx`（`BlockBody`）、`activity/disclosure-store.ts`（开着关着记在外面，滚走再回来不变）、`tool-output.ts`（`ansiRuns`）、`item-base.tsx`（`Diff`）、`word-diff.ts`（改了的词）、`tool-words.ts`；借鉴 Kettu（AGPL，作者允许）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-diff-ansi.spec.ts`；`tests/ai-diff-words.test.ts`

### 连着的同类步骤并成一行（照 codeg）
- **怎么用**：连着的读取、搜索、抓取并成一行「查看 4 个文件，1 次搜索」，连着的命令并成「运行了 3 条命令 · 全部通过」（有失败的写红字「N 条失败」；还有在跑的、在等你的，或者它还是正在写的那段的最后一行、可能还有命令接上来时，不写「全部通过」，`commandsVerdict`）；点开是每一步，挂在一条虚线上，最后「收起」。正在做的那一组折着时，下面露出正在做的那一步。
- **代码**：`src/retainnote/ai/panel/activity/model.ts`（`groupActivitySteps`）、`activity/rows.tsx`（`ExploreGroupRow`、`CommandGroupRow`）
- **测试**：`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-panel-turns.spec.ts`、`tests/e2e/ai-panel.spec.ts`

### 点对话里的文件看它（照 codeg、Open Vetta）
- **旧编码预览**　只读文本和 CSV、TSV 先识别 UTF 字节序标记，再尝试 UTF-8 和 GB18030。未标记的文件可手选 UTF-8、GB18030 / GBK、Big5 或 Windows-1252。切换只影响预览。见 `packages/office/preview-text.mjs`、`FileView.tsx`。
- **怎么用**：对话里出现的文件都能点开看：步骤里「读取 / 编辑 / 新建 xxx」的路径、「查看 N 个文件」展开后的每一项、命令输出里的路径（`a.py:12:3` 这样带行号的也认）、回答里写成代码的路径（`src/a.ts:12`、`ai/delegations/t1/`）和指向文件的链接、「改了 N 个文件」每个文件后面的放大镜、你随话发的文件。在 340px 的侧栏里盖在对话上（← 回到上一层，Esc 或 × 回到对话）；面板宽（AI 问答）时开在对话右边一栏，对话照样能看能点。文本带语言的颜色和行号，从「读取 xxx L10–40」点进来的把那几行标成黄底、滚到眼前；改过的文件先看这次的改动，能切到「完整文件」；Markdown 能切「渲染」；图片、PDF 直接看；Word（`.docx`）一页页地画出来，适应栏宽，⌘ 加滚轮缩放（文档的样式关在 shadow root 里，影响不到 RetainNote）；Excel（`.xlsx`、`.xls`、`.xlsm`、`.ods`）按工作表分页签画成表格，保留合并单元格、列宽行高，隐藏的表不显示；CSV、TSV 默认也画成表格（能切回「源码」）；表格在 worker 里读、只画看得见的行列，几万行也不卡；文件超过 25 MB、有密码、读不懂时退回下面那张卡片并说明原因（照 Kettu 的 sheet-viewer、word-viewer）；文件夹列出里面的文件，点了进去；这里看不了的（PowerPoint、旧的 `.doc`、Keynote、Pages、Numbers、压缩包和别的二进制文件）是一张卡片：图标、文件名、大小、修改时间，下面「用默认应用打开」（在这台 Mac 上用它的默认应用打开，像在 Finder 里双击）和「在 Finder 中显示」。子 AI 的地方（交给别的 AI 的那一步、也问的页签、并排比较的每一栏）点的路径算子 AI 自己对话的：相对路径从它干活的文件夹算。顶上一行：路径（相对 AI 干活的文件夹，不在里面就相对笔记文件夹，再不然 `~/…`；太长先省略前面的文件夹，悬停看全路径）、行号、复制路径、在编辑器打开（笔记里的页面、页面的文件）、在 Finder 中显示；笔记文件夹外的文件标着黄色的「笔记文件夹外」。时间线上的路径也一律这样相对着写，不再显示本机的绝对路径。
- **能看什么**：笔记文件夹（含 blog/、chats/）里的都能看；笔记文件夹外的，在这台电脑上都能看、能用默认应用打开（2026-12-02 起不再要求「这段对话里提到过」：子 AI 的步骤、群聊里的路径常常不在点的那段对话里，挡住的只是作者自己），其他设备访问（手机、iPad）时一律不给，也没有「用默认应用打开」（会开在 Mac 上）；存着密钥的（`.env`、RetainNote 的设置文件、`~/.ssh`、`.pem`、私钥 `.key` 这类）一律不给，Keynote 的 `.key` 按内容认出来照样能开；文本只读前 512 KB，二进制不当文本发；图片、PDF、Word、Excel、CSV 按原样发给页面画（`/file/raw`，同样的判断，只是整个文件）；`..` 和链接先算出真实位置再判断。这些接口和别的接口一样只认 RetainNote 自己的页面（`api.mjs`：只听本机，`Origin` 不是自己、或浏览器说是别的网站发来的 `Sec-Fetch-Site`，GET 也拒绝；Vite 还挡着别的主机名），别的网站读不到本机的文件。
- **代码**：`src/retainnote/ai/panel/FileView.tsx`（`Unshown`：看不了的文件那张卡片；`Office`、`TableText`；`data-file-of`：子 AI 的路径）、`WordView.tsx`、`SheetView.tsx`、`packages/office/`（`word.ts`、`sheets.ts` 起 worker `sheet-worker.ts`、`sheet-parse.ts`、`sheet-layout.ts`、`bytes.ts`）、`file-view-state.ts`、`TeamCard.tsx`、`activity/delegate-rows.tsx`、`AlsoTabs.tsx`、`TeamCompare.tsx`、`activity/rows.tsx`（`PathLabel`）、`ToolItems.tsx`（`Linked`）、`ai-streamdown.tsx`（回答里的路径；认路径的 `looksLikePath`、`parseFileRef` 在 `packages/answer-text/paths.ts`）、`code-highlight.ts`（`useFileLines`）、`src/retainnote/api/chat-files.ts`；服务器 `src/retainnote/server/ai/chat-file-view.mjs`、`server/routes/chat-files.mjs`（`/file/open` 用默认应用打开、`/file/reveal`，都经 `system/reveal.mjs`）
- **测试**：`tests/e2e/chat-file-view.spec.ts`、`tests/e2e/chat-file-office.spec.ts`（Word、表格、几万行的 CSV）、`tests/e2e/ai-delegations.spec.ts`（子 AI 的输出文件夹）；`tests/chat-file-view.test.ts`、`packages/office/test/sheets.test.ts`、`src/retainnote/server/ai/chat-file-view.test.mjs`、`src/retainnote/server/retainnote-api.test.mjs`（别的网站读不到）

### 计划
- **怎么用**：AI 列的计划在时间线上是一行「更新了计划 · 正在做的那一项 … 1/3」，点开看全部（正在定的时候自己开着）：做一项勾一项（做完绿勾、正在做实心圈），更新时写着「+2 新增 · 1 更新」；输入框上方一行「2/5 · 正在做的那一步」，点开看整个计划，右上角「存成页面」把它存成一页待办清单。
- **代码**：`src/retainnote/ai/panel/activity/rows.tsx`（`PlanRow`）、`ToolItems.tsx`（`Plan`）、`plan-pill.ts`、`Docks.tsx`、`panel-state.ts`（`planToPage`）
- **测试**：`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/chat-list-status.spec.ts`

### 子 AI 和委派
- **待核对**　子任务输出目录外有文件变化，或只读任务期间检测到变化时，展开任务可查看清单。并发编辑也会产生变化，需自行确认来源，系统不会自动回滚。见 `server/ai/delegation-steps.mjs`。
- **怎么用**：
  - **pi 自己的子代理**（pi 的 subagent 扩展）是时间线上的一张卡片（竖线上一个机器人圆环），每个一行，前面的图标说它怎样（转圈、做完绿勾、失败红叉）：在做什么、用了多久、调用了几次工具、用了多少；点开看它的每一步（各带图标）和最后说的话。
  - **AI 交给别的 AI 的任务**（任何一个 AI 用 `delegate_to_agent` 交出去的：pi 直接有这个工具，Claude Code、Codex 等经 RetainNote 的 MCP 有）：2026-12-03 起不再是这一轮末尾的一张大卡片，而是交出它的那一步本身：执行过程时间线上一行「→ 交给 <logo> Claude Code：<任务>」，行尾是怎么样了、改了几个文件（+12 −3）、用时、用量（tokens 和花费合成一个小灰字，悬停看输入、输出、缓存、花费的明细；面板窄时只留状态和用时）；跟着任务实时变，不是发起时的快照。它的圆环和别的步骤一样：在跑转着，等你时黄色，失败红色，失败也算进胶囊上的「N 次失败」（点了打开到这一步）。哪一步交的哪个任务：先看调用的回答里的 `task_id`，再看同一个 AI、同样的任务，都对不上就按顺序；找不到调用的（比如旧数据）放在这一轮时间线的最后。连着交出去的几个并成一组，像连着的命令一样：「交给 3 个 AI」，叠着它们的 logo，行尾「2 个完成 · 1 个在跑」和一共用了多少；组头下面一行按钮：有在跑的「全部停止」，有失败的「重试失败的」（全失败了是「全部重试」），都结束了「并排比较」「让主 AI 汇总」；组在有任务在跑、等你或失败时自己展开。有任务在跑或等你的那一轮不会自己折起来，都结束了才和别的轮一样折成胶囊。
  - 一个任务的那一行下面，有东西要看或要做时多一行：在跑写它**正在做哪一步**（它最新一步的图标和几个字，和时间线一个说法：「>_ 运行 xtb input.xyz --opt」「读取 input.xyz」「思考 · …」「在写回答」；它的程序在启动时写「它的程序在启动…」；服务器跟着子对话，把最新一步、做了几步、改了哪些文件随父对话的事件一起发来：`delegation-step`），右边「打开它的对话」「停下它」；在它自己的对话里等你批准时变黄，「它在等你允许或回答 · 去批准」，点了到那个对话去批准；它自己又派出去的子 AI 在等你时写「下面有 N 个在等你」；按量计费的 AI 被 AI 委派时先黄着，名字旁标「按量」，「同意 / 不用」就在这一行。**出错**：行尾只给一个词上色（「超时」「没启动」「失败」）——红色是要你去改的（没 key、钥匙不对、没钱、没登录、程序不在），黄色是会自己好的（模型那边超时、请求太频繁、服务忙、连不上、被打断）；下面一行灰字说出了什么事、怎么办（「没能启动 Qwen Code」「模型那边超时了」……；分类在 `team.ts`，用 `troubles.ts` 那几类，再加上「没启动起来」和「模型服务超时」，服务器给了 `errorKind` 就照它分），旁边「重试」（同样的任务、同样的 AI 和模型再派一次，启动失败的也能），要去设置的有「去设置」（跳到那个 AI 在「设置 › AI」里的卡片），「原话」点开是服务的原话（浅红框、灰色等宽字）。重试之后这一步换成新的那次，标「第 2 次」。
  - 点开这一步看「发给它的内容」（任务和给它的上下文）、只读的标「只读」、做了几步、它最后说的话、它改了的文件（和一轮末尾的「改了 N 个文件」同一个组件：看改动、撤销）；底下「打开它的对话」，能写文件的子 AI 做完或失败后「打开它的输出文件夹」（在旁边的「看文件」里列出 `ai/delegations/<id>/`，还没写就说「还没写任何文件」；并排比较的每一栏顶上也有），单独一个时还有「让主 AI 汇总」。这一轮回答下面的用量后面加「子 AI 另花 …」。
  - 都结束了，对话里一行「N 个子 AI 都做完了」，点「看结果」打开那一轮、到那一组（轮折起来以后，这是唯一说它们做完了的地方，所以留着）；主 AI 不会自己接着说。「并排比较」把各个 AI 最后说的话并排放（整页「AI 问答」时一栏一个，右边的窄面板里用页签一个个看，Esc 或 × 关上），每一栏顶上「接着聊」把这一栏的回答作为引用放进主对话的输入框（要到那个子 AI 自己的对话里接着聊，点旁边的对话图标），顶栏「再问一次」把每个任务再派一次；失败的那一栏写出了什么事和「重试」。「让主 AI 汇总」把各子 AI 最后的结论（只有结论，不带过程）作为引用发给这个对话的 AI，让它说哪里一致、哪里不同、哪个更可信。AI 用 `get_delegation_status` 查时可以给 `waitMs` 挂着等（最多 60 秒，有一个结束或在等你处理就回来）。子 AI 也能再派（最多两层，不能派回给链上的 AI），它派出去的出现在它自己对话的时间线上。失败的记录分得出是没起来（`errorKind: start`）还是模型服务出错（`model`），可以重试（见 [AI 设置 › 切换 Agent 与委派启动](ai-setup.md)）。
  - 改装：这一步是 `ai.step:delegate_to_agent`（不管哪个 AI 交的；pi 的调用标题是「委派给 codex」也一样），和别的工具步骤一样能 `replace`、`hide`；一组里有被换掉或藏起的，这一组拆成一步一行。
  - 子 AI 的对话在左边列表和对话管理里不单独列：发起它的对话那一行末尾叠着它们的 AI 的 logo（最多三个，再多写「+N」；有在等你的有黄点），从那一步的「打开它的对话」进去；在等你、在做、失败的也在「要你处理」里。打开子 AI 的对话时，列表亮出发起它的那一行；它顶上一行「委派自「…」 · 回到原对话」。要插话就进它的对话里说。
- **代码**：`src/retainnote/ai/panel/ToolItems.tsx`（pi 的子代理）；`src/retainnote/ai/panel/activity/delegate-rows.tsx`（`DelegateRow` 一步、`DelegateGroupRow` 一组）、`activity/model.ts`（`activitySteps` 把交任务的调用换成任务，`delegate` 一类并成组）、`activity/ActivityTimeline.tsx`（`slotToolOf`）、`activity/activity-context.ts`（`DelegationPlacesContext`）；`team.ts`（`delegationPlaces` 哪一步交的哪个任务、`delegationStepStatus`、最新的一次、计数、出错分类 `delegationTrouble`）、`TeamCard.tsx`（几处共用的：`stepShown` 一步怎么说、`TroubleSaid` 出错那一行、`OutputFolder`、用量）、`TeamCompare.tsx`（并排比较）、`Changes.tsx`（`of`：子 AI 的对话里改的文件）、`turn-layout.ts`（`TurnTeams.delegated`：没有别的步骤也有时间线；`rowOfItem` 的 `team:`）、`Transcript.tsx`（有任务在跑的那轮不折；「委派自 …」）、`panel-state.ts`（`summarizeTeam`、`retryDelegation`、`stopTeam`、`goOnWith`、`askAgain`、`followDelegations`、`stopDelegation`、`approveDelegation`、`showTeam`）；`src/retainnote/server/ai/delegation-steps.mjs`（跟着子对话：最新一步、做了几步、改的文件、它的子 AI 有几个在等你）；`src/retainnote/shell/chat-shelf.ts`（`nestDelegated`）、`chat-ui.tsx`（`TeamLogos`）；`packages/agents/delegation-manager.mjs`（每次变化发事件、把用量写回任务、token 上限、按量计费的先问）；`src/retainnote/server/routes/conversations.mjs`（`/conversations/:id/delegations/events`）
- **测试**：`tests/e2e/ai-delegations.spec.ts`、`tests/e2e/ai-subagents.spec.ts`；`packages/agents/test/delegation-manager.test.mjs`；`src/retainnote/server/ai/delegation-steps.test.mjs`；`tests/ai-team.test.ts`、`tests/ai-turns.test.ts`

### 同时问几个 AI
- **分工**　在每个「也问」模型旁可填写 500 字以内的要求，例如逐条核对引用。每位收到共同问题和自己的分工。留空即可沿用共同问题。分工不改变只读权限。
- **交叉复核**　等同轮结论齐了，在「并排比较」选择复核模型，点「交叉复核」才会发起一次只读任务。只取最新成功结果，已被重试替代的回答不参与。同一组结果重复点击不会多开任务。见 `TeamCompare.tsx`、`ai/team-review.ts`。
- **怎么用**：输入框第三行最左边的 AI 菜单（「Claude ⌄」）里，每个别的 AI 右边一个「也问」勾（2026-12-03 起；原来输入框右上角的「＋AI」去掉了）：名字后面一个小标说它怎么付费（「免费」：OpenCode 的免费模型；「按量」：用 API key 的；「账号」：用订阅或它自己登录的），勾右边一个小下拉选它用哪个模型（默认是它自己的默认模型；列出收藏的模型和它最近一个对话里列出的模型，还没和它聊过的只有默认）；下面是这个对话自己的 AI 的其他收藏模型，也能勾；底部「上次：pi + Codex」（上次一起问的几个，记在本机，点一下就勾上）和「不同时问了」；勾 1–3 个。勾了之后按钮写「Claude + Codex ⌄」，logo 叠在一起（窄面板只有叠着的 logo）。下一句话照常发给这个对话的 AI，同时以作者的身份交给勾的那几个，它们一律只读（不改文件、不跑会改动东西的命令、要权限一律拒绝），各自带上这一句之前的几条对话作为上下文；只对这一句有效，发出去就清掉（AI 在做事时排队的那句，等它发出去时一起问）。不用另外再问作者同意（作者自己点的）。把勾着的 AI 选成这个对话自己的 AI，它就不再算「也问」。
- **回答在同一轮里，是页签**：这一轮的回答上面一排页签「● Claude  ● pi  ◌ Codex 还在写」，主 AI 的在第一个、默认选中；每个页签前一个点说它怎样（绿：答完了；转圈：还在写；红：没答出来；黄：等你处理；灰：停了），没答完的名字后面写一个词（窄面板只在选中的那个上写）；← → 在页签之间换。选别的 AI 的页签，下面换成它的回答（和回答一样画，主 AI 的回答这时不画），底下「接着和它聊」「让 Claude 汇总」和它的模型、用时、用量；还在写的写它正在做哪一步；没答出来的写出了什么事、「重试」（同样的问题、同样的 AI 和模型再问一次，还在这个页签里）、「去设置」、「原话」。主 AI 的页签下面，有别的 AI 答完了就有「让 Claude 汇总」。右边「并排」：整页「AI 问答」时把几个 AI 的回答并排放（主 AI 的在第一栏）；右边的窄面板里没有这个按钮，只用页签一个个看。「⋯」里：「再问一次」（这句话连同同样的几个 AI 和模型再发一次，成为新的一轮）、「引用 X 的回答到输入框」（引用进这个对话，接着跟主 AI 聊）、「打开 X 的对话」、「停下 X」。以前的对话里的「也问了 N 个 AI」卡片（存下的数据没变）也画成这样的页签；服务器那行「N 个子 AI 都做完了」在这一轮里不画（页签上的点已经说了）。
- **「接着和它聊」去它自己的对话**：按钮说的是「和它」，它自己的对话里有这个问题和它的回答，接着说它都记得；要拿它的回答接着跟主 AI 聊，用「⋯」里的「引用到输入框」（原来并排比较里的「接着聊」，那里也还在）。
- **代码**：`src/retainnote/ai/panel/AskAlso.tsx`（`AgentMenu`：也问的勾、模型、上次）、`AlsoTabs.tsx`（`AlsoTabs` 页签和选中的回答、`AlsoFoot` 主 AI 回答下面的汇总）、`turn-layout.ts`（`TurnTeams.also`、`tabOf`：页签在回答上面，别的页签选中时主 AI 的回答不画）、`Transcript.tsx`（每一轮选中哪个页签）、`TeamCompare.tsx`（并排）、`panel-state.ts`（`toggleAlso`、`alsoModel`、`alsoAgain`、`modelsByAgent`、`send` 里的 `delegateTo`、`chooseAgent`）；`src/retainnote/server/routes/conversations.mjs`（`POST /conversations/:id/delegations`；`GET /conversations` 的每个 AI 带 `billing`）、`src/retainnote/server/ai/panel-conversations.mjs`（`billingOf`）
- **测试**：`tests/ai-panel-state.test.ts`、`tests/ai-turns.test.ts`；`tests/e2e/ai-ask-several.spec.ts`

### 没做完的步骤标「已中断」
- **怎么用**：一轮结束时还没做完的步骤（停下了、出错了）后面写灰色的「已中断」，图标变淡；胶囊上写「N 次中断」；停下的那一轮最后一行是「⊙ 已停止 · 继续」。
- **代码**：`src/retainnote/ai/panel/activity/model.ts`（`toolStatus`）、`activity/step-visuals.tsx`
- **测试**：`tests/e2e/ai-subagents.spec.ts`

## AI 问你的

### 要不要允许
- **怎么用**：AI 要做需要你同意的事时，输入框正上方出一张半透明的卡片（照 OpenChamber 的权限卡：顶上一行「要允许它这么做吗？」，点这一行能收起成一行、再点展开；几张同时等时写「1/2」），写着要运行的命令（改文件的先显示改动），下面左边「拒绝」、右边「总是允许」「允许」；对话的时间线上那一步圆环变黄、写「等你处理」，不再另写一行。回答过后那一步右边写「已批准一次」「总是允许」或「已拒绝」。焦点在卡片上时，回车允许、Esc 拒绝；在输入框里打字按 Enter 不会越过它发出去，见「卡片在等时打字」。
- **代码**：`src/retainnote/ai/panel/AskingItems.tsx`、`Docks.tsx`、`question-keys.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`

### 批准计划
- **怎么用**：AI 写好计划、问你要不要照着做时（Claude Code 的 plan 模式），输入框上方是一张计划卡片（放在和权限卡一样的半透明卡片里，顶上一行写「计划」「等你批准」，能收起）：「计划」（这段对话里第二份起写「计划（第 2 版）」）、计划本身（太长在卡片里滚动）、右上角「复制」（复制计划的 Markdown）。之前有过计划时先显示「改了什么」：删掉的行红底划线、加的行绿底，没改的折成「⋯ 没改的 2 行」；点「整个计划」看全文。下面是 AI 给的几条路，用中文写（鼠标停上去看它原来的英文）：「清空上下文后开始做（自动模式）」「开始做（自动接受修改）」「开始做（修改逐个确认）」「继续计划」；别的 AI 的选项照它的原话。焦点在卡片上时回车选第一个、Esc 继续计划。对话的时间线上这一步是「计划（第 2 版） 等你批准」，答完写「已批准 · 开始做（…）」或「没批准，继续计划」，点开看那份计划（或改了什么）。（逻辑照 Kettu 的 plan-card、plan-diff，2026-12-07；样子是自己画的。）
- **代码**：`src/retainnote/ai/panel/PlanCard.tsx`（`PlanApproval`、`PlanToolRow`）、`plan-diff.ts`（`planDiff`、`planHistory`、`planOptionWords`）、`AskingItems.tsx`（`Permission`）、`activity/ActivityTimeline.tsx`
- **测试**：`tests/e2e/ai-composer-bits.spec.ts`、`tests/ai-composer-bits.test.ts`

### AI 问你选哪个
- **怎么用**：AI 问你问题时，输入框上方是一张半透明的表单（照 OpenChamber 的问题卡：顶上一行「AI 问你」、几个问题，能收起；选项是一行一行的单选圈或多选框，选中的有底色；左边「跳过」、右边「回答」），也能「自己写…」；能用键盘答：数字选第几个、↑↓ 移动、回车确定、⌘↩ 回答、Esc 跳过。AI 推荐的选项带「推荐」小标签。什么都没选、也没写字时「回答」按不了，旁边写着「先选一个，或者自己写一句」（空的回答 AI 收到的是 undefined）；不想答就「跳过」。也能直接在输入框里写回答，见「卡片在等时打字」。
- **代码**：`src/retainnote/ai/panel/AskingItems.tsx`、`question-keys.ts`、`asked-list.ts`（`formAnswer`、`answerWords`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-waiting.spec.ts`

## 改了哪些文件、回退、另开

### 这一轮改了哪些文件，撤销
- **怎么用**：一轮做完，如果笔记里或者这个对话自己的文件夹里有文件变了，它最后那个回答下面那一行的末尾写着「✎ 改了 3 个文件 +12 −3 ›」（没有回答的一轮，单独一行）；点开在那一行下面是每个文件，点文件名看改了什么（改了的词也标出来，见「点开一步看细节」），点后面的放大镜在旁边打开它（这一轮的改动和完整文件，见「点对话里的文件看它」），「撤销」放回这一轮之前的样子，不止一个时有「全部撤销」（两处的一起）。图片、大文件放不回去（按钮是灰的），这一轮新建的照样能撤销（删掉）。
  - **对话文件夹**（2026-12-07 起）：普通对话在自己的空文件夹里干活（4ee4fd75 起；子 AI 在交给它的那个对话的文件夹里），AI 在那里写的文件也列出来，放在「对话文件夹」下面，路径从那个文件夹算起；笔记里的照旧按笔记里的路径列（两处都有时上面加一行「笔记」）。看改动、放大镜、撤销、回到这里都和笔记里的一样；笔记里的文件点放大镜在笔记里找（路径从笔记算起），不会去对话文件夹里找。只记对话自己的文件夹，选了文章、代码仓库干活的不记（文章的文件夹在笔记里，本来就记）。这个文件夹可能放着算出来的大文件，所以比笔记多几条限制：存着密钥的文件（`.env`、密钥、凭据，和「点对话里的文件看它」不显示的一样）从不读，只记大小和时间；`.venv`、`venv` 这些环境和工具的缓存不看；一轮新存下的内容最多 32 MB，超出的只记大小和时间（改了放不回去，新建的照样能删）；文件夹里超过 2 万个文件就不记，这一轮只列笔记里的。快照放在笔记文件夹的 `.retainnote-cache/conversation-checkpoints/`，删对话时和对话的文件夹一起删；还有别的对话在这个文件夹里干活（从它另开的对话、它的子 AI、它是从哪个对话另开的）就都不删，最后一个删掉时才删。撤销、退回不会顺着符号链接写到文件夹外面。
- **代码**：`src/retainnote/ai/panel/Changes.tsx`（`ChangesHead`、`ChangesFiles`、`ChangedList`）、`turn-layout.ts`（`placeAttachments`）、`src/retainnote/api/conversations.ts`（`undoConversationChanges`）；记下每一轮：`packages/agents/turn-checkpoints.mjs`（`TurnCheckpoints`，限制见 `Limits`）、`packages/agents/agent-session.mjs`（`undo`、`changeOf`、`rewind`）、`src/retainnote/server/ai/workspace-checkpoints.mjs`（`WORKSPACE_LIMITS`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-workspace-changes.spec.ts`；`packages/agents/test/turn-checkpoints.test.mjs`、`packages/agents/test/agent-sessions.test.mjs`、`src/retainnote/server/ai/chat-workspaces.test.mjs`

### 改了开着的文章，做完一起过目
- **怎么用**：AI 改了你正打开的文章时不打扰你，这一轮做完再把它改的地方逐处标出来，让你接受或拒绝。
- **代码**：`src/retainnote/wiring/ai-chat.ts`（`heldChanges`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/chat-page.spec.ts`

### 回到这里，改一改再问
- **只退对话**　先在输入框预览原问题与会替换的轮数，点「撤销回退」恢复原有草稿。发送时检查原对话版本，如果其他窗口已改动，就保留原对话并提示复核。需要的文件、图片或选区需重新附上。选择把文件一起退回时仍按确认立即执行。
- **怎么用**：你说过的话下面有「回到这里，改一改再问」：先问你这句之后的几轮要不要连同 AI 改过的文件（笔记里的，和对话文件夹里的，后者写成「对话文件夹/…」）一起退回，退回以后这句话放回输入框，改了再发。插话只有「改一改再问」（放回输入框，不退）。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`User`）、`panel-state.ts`（`rewind`）、`src/retainnote/shell/dialogs/ask.ts`（`askRewind`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 从这里另开对话
- **怎么用**：AI 的回答下面「从这里另开对话」：复制到这一轮为止的对话另开一个，原来的不动；新对话顶上有「查看另开对话的原消息」回到原来那个。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Message`）、`src/retainnote/api/conversations.ts`（`forkConversation`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 对话在两台 RetainNote 之间接力
- **怎么用**：在终端用 `retainnote export-conversation --id <ID> --output <文件>` 导出便携对话包，再把文件带到另一台电脑，用 `retainnote import-conversation --input <文件>` 导入。导入后产生一个新对话，首次继续时按已有记录交接给所选 Agent；源机器的 ACP 会话、权限和本机路径不会跟过去。单个包上限 4 MiB，附件上限 3 MiB。
- **代码**：`packages/agents/conversation-clone.mjs`、`bin/retainnote.mjs`、`src/retainnote/server/routes/conversations.mjs`
- **测试**：`packages/agents/test/conversation-clone.test.mjs`、`src/retainnote/server/ai/conversation-clone-routes.test.mjs`、`tests/retainnote-session-clone-cli.test.ts`

## 每条消息的按钮

### 回答下面的按钮
- **怎么用**：回答下面只有一行（照 OpenChamber 的 AssistantTurnFooter：先说谁答的，再是 26px 的图标按钮）：谁答的和用了多少（见「谁答的、用了多少」），「复制」「插入到页面」「从这里另开对话」「让另一个 AI 看看」四个按钮（插件、改装加的按钮跟在后面），然后是折叠层级（「关键句 ⌄」，见「回答折叠」）、这一轮改了哪些文件（「✎ 改了 12 个文件 +18868 ›」，点开在这一行下面列出文件，见「这一轮改了哪些文件」）。最新的回答一直显示，之前的回答鼠标移上去（或键盘焦点在里面、它的面板开着）才显示。侧栏 340px 也是一行：先截短谁答的，再省掉改了几行的数字、层级的图标，最窄时省掉「改了」两个字。复制好了按钮变成一个勾。（2026-12-03 以前是三行：层级条一行、按钮和谁答的一行、改了哪些文件一行。）
- **说话的时间**：鼠标移到回答上，「复制」右边出现它什么时候答的（「刚刚」「12 分钟前」、今天的写「14:05」、更早的「10月3日 14:05」，去年以前带年份），停在上面看完整的日期和时间。没有单独存每句话的时间，用这一轮的：一轮最后的回答是这一轮结束的时间，中间的回答是开始的时间；还在写的回答不显示。你说的话也一样（在「复制」左边），是这一轮开始的时间。（照 Kettu 的 message-actions，2026-12-07。）
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Message`：`ai.answer.actions` 这个位置，`.ai-answer-row`；`SaidAt`）、`message-time.ts`、`copy-button.tsx`、`turn-layout.ts`（`placeAttachments`：一轮改的文件挂到它最后的回答上）、`ai-panel.css`（`.ai-answer-row`、`@container ai-row`）
- **测试**：`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-chat-tidy.spec.ts`

### 让 AI 改面板自己（改装）
- **怎么用**：让 AI 改 RetainNote 的界面（「回答下面加个按钮」「这个工具的步骤换个样子显示」），它用 `mods_*` 工具写一个改装：先问你允许，写完马上生效，对话里一张「改了什么」的卡片带「撤销」。回答和你说的话下面的按钮、输入框上面那一排、面板顶上那一栏、每一轮的头、⋯ 菜单、欢迎页的卡片、对话里的卡片（提问、出错、提示；「要不要允许」那张锁着，改装动不了）、每一步的卡片都是位置（slot），RetainNote 自己的每个按钮有固定的 id，改装能加、换、藏、改字。见 [插件 › 改装](plugins.md)。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`ai.answer.actions`、`ai.user.actions`、`CardSlot`：`ai.card`）、`Docks.tsx`、`Composer.tsx`（`ai.composer.buttons`）、`AiPanel.tsx`（`ai.panel.menu`、`ai.panel.header`）、`Welcome.tsx`（`ai.welcome.cards`）、`activity/ActivityTimeline.tsx`（`ai.turn.header`、`ai.step`）、`ModChange.tsx`
- **测试**：`tests/e2e/mods.spec.ts`、`tests/e2e/mods-webkit.spec.ts`

### 你说的话下面的按钮
- **怎么用**：你说的话是右边的气泡（照 OpenChamber：最宽 85%，右下角不那么圆），鼠标移上去下面出现说的时间（前面一个钟）、「回到这里，改一改再问」、「复制」（照 OpenChamber 的顺序：时间、回退、复制）；还写着这句话带上了哪些页面、选中内容、文件。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`User`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 回答按块拖进文章、复制
- **直接复制**　指向回答的顶层块或用 Tab 移入，点右侧「复制此块」。嵌套列表跟随父块，代码保留围栏和语言。触屏直接显示入口。选中文字后按 Ctrl+C 或 ⌘C 仍只复制选区。无法写入剪贴板时会提示失败。
- **怎么用**：回答是一块一块的（段落、公式、列表项、代码、表格），鼠标移上去左边有「⋮⋮」：拖到文章里就放在那里；点一下这一块被选中（淡蓝底，和文章里选中的块一样），下面弹出菜单「复制」「插入到页面」（放在光标处）。选中时按 ⌘C 也复制这一块。复制的是它的 Markdown，带着 RetainNote 自己的剪贴板格式：贴进文章还是原来的块（代码带语言、公式是公式）。
- **代码**：`src/retainnote/ai/ai-streamdown.tsx`（`AnswerBlock`）、`src/retainnote/ai/panel/ServerAnswer.tsx`（服务器画的回答）、`src/retainnote/ai/panel/selection-copy.ts`（`copyAs`）
- **测试**：`tests/e2e/ai-answer-copy.spec.ts`、`tests/e2e/ai-answer-copy-webkit.spec.ts`、`tests/e2e/ai-panel.spec.ts`

### 复制回答里的公式
- **怎么用**：鼠标移到回答里的公式上（独立的、行内的都行），公式右上方出一个小复制按钮；点了复制它的 TeX：纯文本是 `$…$`、`$$…$$`，贴进 Word 是能编辑的公式，贴回文章是公式（贴进公式块的源码里只有 TeX）。按钮变成勾、写「已复制」一会儿，不弹提示。
- **代码**：`src/retainnote/ai/panel/FormulaCopy.tsx`、`src/retainnote/ai/panel/selection-copy.ts`（`formulaCopy`）
- **测试**：`tests/e2e/ai-answer-copy.spec.ts`、`tests/e2e/ai-answer-copy-webkit.spec.ts`

### 复制选中的一段回答
- **怎么用**：在回答里选中一段，点上面工具条最前面的「复制」或按 ⌘C，贴到纯文本处是原来的 Markdown（公式是 `$…$`），贴到 Word 公式能编辑，贴进文章还原成块；只选表格里几格，贴进 Excel 是一张表。三击选一段（选区会跑到这一段后面）、从你问的话一直选到回答里，也一样（你问的话是原样的字）。「复制」点了变「已复制」一会儿。
- **代码**：`src/retainnote/ai/panel/selection-copy.ts`（`saidPart`、`copyPayload`）、`src/retainnote/ai/panel/Transcript.tsx`（`SelectionCopy`）
- **测试**：`tests/e2e/ai-answer-copy.spec.ts`、`tests/e2e/ai-panel-find.spec.ts`、`tests/e2e/ai-panel-details.spec.ts`、`tests/e2e/ai-panel.spec.ts`

### 多处批注合并提问
- 选中回答、笔记正文或文本附件中的一段添加批注，逐条写下问题。在输入框上方的「批注」列表点原句跳回出处。正文选区移动后可重新定位，附件改名或行号变化时需复核。
- 点「合并到草稿」将出处、原文和问题加入输入框，检查后发送。未发的批注按对话保存在本机，发送成功只清理此次发送且内容没变的批注。见 `ai/panel/AnnotationList.tsx`、`ai/panel/annotations.ts`、`tests/e2e/ai-annotations.spec.ts`。

### 引用回答里的一段
- **怎么用**：在回答里选中几个字，上面出「复制」「引用」和「问问」；点「引用」，它放在输入框里、写字的地方上面（照 OpenChamber 的附带行：左边一根短竖条，只显示一行，点一下展开看全部、再点收起），和你下一句话一起发，× 去掉。
- **代码**：`src/retainnote/ai/panel/Transcript.tsx`（`offerQuote`）、`Composer.tsx`（`QuoteRow`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

## 回答里的内容

### 回答的排版（照 ChatGPT）
- **怎么用**：回答像 ChatGPT 网页版那样排：侧栏里 13px、行高 1.71，「AI 问答」整页 15px、行高 1.75（比 ChatGPT 的 16px 小一号）；段落、列表项之间有固定的空，标题 600 粗、上面空得多下面空得少，列表的序号和圆点是灰的，嵌套列表缩进；行内代码淡底小圆角；链接带下划线。代码块是一张圆角卡片：顶上一条写着语言（没写是「代码」）、右边「复制」（复制好了变「已复制」），往下滚时这条停在顶上；代码按语言上色（浅色、深色各一套，和博客的一样），长的一行横着滚。表格是一张圆角卡片：表头淡底加粗、行之间细线，短的格子不折行、长的折成一段，比面板宽就在卡片里横着滚（右上角照旧能复制成 Markdown、CSV、TSV）。引用左边一条竖线、灰字；分割线一条细线。
- **代码**：`src/retainnote/ai/ai-prose.css`（数值照 Tailwind Typography 的 `prose-sm` / `prose`，代码块和表格的卡片照 codeg）、`src/retainnote/ai/ai-streamdown.tsx`（`Code`、`rehypeAnswer` 标出长格子、`splitBlocks` 标出标题和分割线的块，切块在 `packages/answer-text/display-blocks.ts`）、`src/retainnote/ai/code-highlight.ts`（按语言上色，用编辑器的 CodeMirror 语言）
- **测试**：`tests/e2e/ai-panel.spec.ts`（an answer laid out to be read，假 AI 的「排版样张」）

### 页面链接和悬停卡片
- **怎么用**：回答和你的话里提到的页面是链接，鼠标停上去出一张卡片（标题、上级页面），点一下打开那一页。
- **代码**：`src/retainnote/ai/panel/PagePeek.tsx`、`Items.tsx`（`PageChip`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 文件路径的悬停卡片（照 Kettu）
- **怎么用**：回答里写成代码的路径、步骤里的文件、命令输出里的路径（能点开看的那些，按钮除外），鼠标停 0.4 秒出一张卡片：文本显示一段（带行号和语言的颜色，提到的行标黄、滚到中间；长文件只取提到的行附近最多 400 行，太长的行截断，底下「看完整文件」）、图片、文件夹里的前 40 个文件；PDF、Word、表格和别的文件说是什么、多大。移进卡片能滚动，移开就收；卡片右上角「打开」和点路径一样打开文件视图。没有这个文件、存着密钥的照样说原因。读法和文件视图完全一样（同一个接口，能看什么不变），读过的留 15 秒，AI 有新动作就重读。
- **代码**：`src/retainnote/ai/panel/FilePeek.tsx`、`file-peek-model.ts`（取哪一段、滚到哪里、读过的留一会儿）、`FileView.tsx`（`requestFor`：路径和子 AI 的对话）
- **测试**：`tests/e2e/chat-file-office.spec.ts`、`tests/file-peek.test.ts`

### 引用笔记的几行
- **怎么用**：回答里引用笔记的几行显示成小标签，鼠标停上去看那几行的内容，点一下打开文章跳到那里、标出来。
- **代码**：`src/retainnote/ai/panel/CitePeek.tsx`、`src/retainnote/ai/cited-lines.ts`
- **测试**：`tests/e2e/ai-cite.spec.ts`

### 插件的块
- **怎么用**：回答里的分子、能量图、书签等和编辑器里画得一样，拖进文章就是那种块。
- **代码**：`src/retainnote/ai/ai-markdown.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 回答里的交互模块
- **怎么用**：AI 可以在回答里写一个带滑块、按钮的小模块；点里面的按钮会替你对 AI 说一句话，调的值下次说话时告诉 AI；右上角能放大操作；没写完时只显示「正在写交互模块…」。
- **代码**：`src/retainnote/ai/ai-markdown.ts`、`src/retainnote/ai/panel/panel-state.ts`（`widgetAsked`、`widgetTold`）
- **测试**：`tests/e2e/ai-widgets.spec.ts`

### 图片和看大图
- **怎么用**：回答里本机的图、AI 发来的图、它读过的图都显示出来；点一下看大图，← → 换下一张，捏合、⌘滚轮、+ − 0 放大缩小，Esc 关掉。
- **代码**：`src/retainnote/ai/panel/PictureViewer.tsx`、`picture-gallery.ts`
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/ai-panel-find.spec.ts`

### 本轮产物
- **怎么用**：AI 这一轮生成的文件列在回答下面，能点开预览，也能下载。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Attachment`）、`Transcript.tsx`
- **测试**：`tests/e2e/chat-attachment.spec.ts`

## 问问和让另一个 AI 看看

### 问问（选中回答里的字单独追问）
- **怎么用**：选中回答里的一个概念或一句话，点「问问」，旁边弹出小窗，默认问「解释一下这个」，回车或改成自己的问题；可以接着追问。小窗里的问答不进主对话，主对话的 AI 不知道。
- **代码**：`src/retainnote/ai/panel/Aside.tsx`、`src/retainnote/api/conversations.ts`（`askAside`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 问问的小窗
- **怎么用**：拖标题栏移动，拖边和角改大小（记住大小），双击标题栏收起或展开；底下「放进对话」把这段问答带到输入框上方，「插入到页面」「复制」照常；Esc 在回答时停下，否则关掉。
- **代码**：`src/retainnote/ai/panel/Aside.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 问过的问问留在回答下面
- **怎么用**：问过的回答下面有小标签「问问「质量」2」，点一下重新打开那个小窗，之前问的都在，可以接着问；重启后也在。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Message`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 让另一个 AI 看看
- **怎么用**：回答下面的眼睛按钮，选一个模型，它只看不改地检查这条回答，结果在问问那样的小窗里；看完的意见留在回答下面，你下一句话会自动带给主 AI（标着「带上了 某某 的意见」）。
- **代码**：`src/retainnote/ai/panel/Aside.tsx`、`Items.tsx`（`Opinion`）、`ModelMenu.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`

## 出错、重试、额度

### 出错的卡片
- **怎么用**：没做完时显示一张卡片（照 OpenChamber 的 SessionErrorNotice：出错的浅红底和边框，会过去的错浅黄，额度用完是灰的；标题前一个图标说是哪类错，服务原话是灰字）。常见的错先说成大白话和该怎么办：没填钥匙、钥匙不对、账户没钱了、请求太频繁、服务那边出错、连不上网、模型用不了；服务原来的报错收在「查看原始报错」里。下面「重试」（从断的地方接着做，不重发你的话）、「换个模型重试」、「设置 › AI」（打开设置、在左边选好这家 AI 并指着它的卡片；钥匙、没钱这类要去设置的，这个按钮排第一）。被服务的内容审核拦下时，提供「回退到「…」之前」。
- **代码**：`src/retainnote/ai/panel/Items.tsx`（`Failed`、`SettingsFix`）、`src/retainnote/ai/panel/troubles.ts`（`troubleOf`）、`src/retainnote/shell/dialogs/SettingsDialog.tsx`（`usePointedCard`）
- **测试**：`tests/e2e/ai-troubles.spec.ts`、`tests/e2e/ai-panel.spec.ts`；`tests/ai-troubles.test.ts`

### 没发出去的话不丢
- **怎么用**：AI 没能启动（比如没填钥匙）或者发送失败时，输入框下面那行说清原因，刚才那段话回到输入框里；等的时候又打了字，两段都留着，没发出去的在前。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`putBack`）、`src/retainnote/ai/panel/Composer.tsx`（状态行）
- **测试**：`tests/ai-panel-state.test.ts`、`tests/e2e/ai-troubles.spec.ts`

### 等待重试
- **怎么用**：模型没回应、自动重试时显示一个小圆角条（照 OpenChamber 的工作状态条）：黄色沙漏和「等待重试（2/5）· 8 秒」，一秒一秒往下数，点开看要等多久和为什么；它回应了这一行就不见了。
- **代码**：`src/retainnote/ai/panel/RetryNotice.tsx`
- **测试**：`tests/e2e/ai-panel-docks.spec.ts`、`tests/e2e/ai-panel.spec.ts`

### 额度用完
- **怎么用**：订阅或服务额度用完时，输入框上方一张半透明的卡片（和权限卡一个样子）「额度用完了 · 14:00 恢复」，「到点自动接着做」默认勾着，到点自己接着做；「换个模型」马上换一个接着做。
- **代码**：`src/retainnote/ai/panel/Docks.tsx`、`src/retainnote/api/conversations.ts`（`setLimitAuto`）
- **测试**：`tests/e2e/ai-panel-keep-work.spec.ts`

### 重启后接着做
- **怎么用**：AI 做到一半 RetainNote 重启了，重新打开后它接着做被打断的那一轮，对话里写一行说明（设置 › 通用 › 更多里可以关）。这一轮的用时接着算：重启前做了多久（到它最后一步）加上重启后的，停着的那段不算。
- **代码**：`src/retainnote/ai/panel/Items.tsx`、`src/retainnote/api/conversations.ts`（`saveGoOnAfterRestart`）；用时：`packages/agents/going-on.mjs`（`workedBefore`）、`agent-session.mjs`（`again`）
- **测试**：`tests/e2e/ai-panel-keep-work.spec.ts`、`tests/e2e/ai-turn-display.spec.ts`；`packages/agents/test/keep-work.test.mjs`、`packages/agents/test/going-on.test.mjs`

## 在对话里找

### ⌘F 在这段对话里找
- **流式回答**　停输 120 毫秒后查找，回答持续生成时最多每秒刷新一次。用消息和消息内序号记住选中的位置，清空或关闭会取消刷新。见 `find-refresh.ts`、`FindBar.tsx`。
- **怎么用**：焦点在 AI 面板里按 ⌘F，上方出查找框，写着第几处/一共几处；↩/↓ 下一处，⇧↩/↑ 上一处，收起的轮次、过程、思考会自己打开；Esc 关掉。
- **代码**：`src/retainnote/ai/panel/FindBar.tsx`、`chat-find.ts`
- **测试**：`tests/e2e/ai-panel-find.spec.ts`

## 对话记录和列表

### 对话记录菜单
- **怎么用**：顶栏的「对话记录」列出别的对话（AI、时间、在不在做），点一个接着聊；上面还有「搜索对话…」「定时任务…」「导入其他 AI 的对话…」，最下面「删除这个对话」（先问你）。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`history`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 换到另一个对话
- **怎么用**：从左边的列表、「对话记录」或别处换到以前的对话，直接出来那个对话（一般 0.1 秒内）；内容还没画好时那里是几条灰条（像一段对话的样子，久了再写一行灰的「正在打开对话…」），不空白，顶栏也不写「新对话」，不会先闪一下欢迎页。最近看过的 8 个对话记在页面里，点回去马上画出来，再按服务器的对齐；鼠标在左边列表的一个对话上停 0.15 秒就先读好它。点「新对话」照旧是欢迎页。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`open`：列表里有的直接用它的条目，没有的问 `GET /conversations/:id/summary`，不读全部对话；`recent`、`prefetch`；`opening`：读到这个对话的 `all` 才算打开）、`Transcript.tsx`（`OpeningLines`；在末尾打开时先画再滚到底，不用 react-virtuoso 的 `initialTopMostItemIndex`：它要等 4 帧、全部摆好才显示）、`src/retainnote/shell/chat-look-ahead.ts`
- **测试**：`tests/e2e/chat-switch.spec.ts`、`tests/ai-panel-state.test.ts`；量时间：`tests/e2e/chat-open-timing.spec.ts`（`PERF_OUT=文件`）

### 搜索对话
- **怎么用**：在所有对话的标题、你说的话和 AI 的回答里找，空格隔开的词都要有；每个对话下面列出找到的句子，词加粗，↑↓ 选，Enter 打开。
- **代码**：`src/retainnote/shell/dialogs/ChatSearchDialog.tsx`、`src/retainnote/api/conversations.ts`（`searchConversations`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 对话存成页面、重启后还在
- **怎么用**：说过话的对话存在笔记文件夹的 `chats/` 里，一个对话一个文件夹，有一页能读的 `index.md`；重启后打开还是原来的样子，接着说 AI 还记得。
- **代码**：`src/retainnote/api/conversations.ts`（`pageConversation`、`followConversation`）
- **测试**：`tests/e2e/ai-panel.spec.ts`、`tests/e2e/chat-page.spec.ts`

### 左边的对话列表
- 桌面左边的图标栏用来切换页面、AI 问答、资料库、定时任务和小程序。定时任务可在第一次打开 AI 前查看，不会因此创建空对话。窄屏沿用可收起的抽屉。
- 在图标栏进入「AI 问答」后，旁边显示会话列表。用「新建课题文件夹」按课题组织对话，在列表里直接展开各层文件夹。「对话管理」保留批量整理和归档功能。
  - 「新建对话」那一行的末尾是「搜索对话」和「按状态筛选」两个图标。点放大镜（或在列表里按 /）出来搜索框，空着离开或再点一次就收起。点「新建对话」开始会话，点「⋯」展开、折叠或全部标为已读。
  - **分区**：标题是一个灰的词，点它折起或展开（记在这台电脑的浏览器里），展开时鼠标停上去才显示箭头；折起来时标题后面是藏起来的那些里最要紧的标记。
    - **要你处理**：等你批准或回答、在做、失败、做完了没看的（子 AI 的对话也算），写着几个，最要紧的在上；没有就不显示；超过 20 个最后一行「全部 N 个」进「对话管理」。
    - **置顶**　置顶的文件夹和对话优先显示。点文件夹旁的箭头可在原地展开，按 ← → 也能操作。点名称可到「对话管理」整理。
    - **课题**　直接展开未置顶的课题文件夹，最多四层。可在课题里新建子文件夹。在「⋯」里选择按更新时间或名称排序。折叠方式和排序偏好保存在当前浏览器。AI 流式输出时不会因为每个新片段把目录移到顶部。
    - **最近**　其余最近说过话的对话按日期分组，点「显示更多」继续查看。展开的课题里已经显示的会话不重复列出。
  - **一行**：AI 的小图标、标题、行尾。标题有三档：要你处理的（等你、做完了没看）粗、全黑，在做的全黑，平常的灰一档。行尾：AI 放的、草稿、子 AI 的图标、图钉、状态（见下面「每个对话现在怎样」）和做了多久，都没有时是几分钟、几小时、几天前说过话。鼠标停上去，行尾换成「归档」按钮（按住 ⇧ 变成红的「删除」，都能在下面「撤销」）；等你批准、回答的标记不被盖住，按钮让在它左边。整行停上去还有一个提示：标题、AI、在哪、什么时候。
  - **最下面**：「对话管理」，后面是一共几个对话（⌘⇧O 也能打开、关上）。
  - 搜索框里按标题（也认拼音）或文件夹的路径在所有对话里找，结果是一个平的列表（不分区），写着各自在哪；点找到的文件夹在「对话管理」里打开；最多列 30 个，多了「全部 N 个结果」在「对话管理」里接着看；最后一行「在对话内容里搜「…」」打开「搜索对话」。打字停一下才找（输入法打字中不找），Enter 马上找并打开第一个，Esc 清空，空着再按 Esc 收起框。什么都没找到时写「没有找到」。一个对话都没有时写「还没有对话」。
  - **选好几个**（2026-12-02 起）：像 Finder，⌘ 点加减一个，⇧ 点选一段（按列表里看到的顺序，从上次点的、或正在看的那个起），选中的亮着、描一圈边；正在看的那个算已经选中，第一次 ⌘ 点时它也在里面。平常的点还是打开对话（同时放开选中的）。选中的一起拖到置顶的文件夹、对话管理里的文件夹就一起移过去；右键选中的：置顶、移到…、归档、删除，对全部；⌫ 或 Delete 删除（下面有「撤销」）；⌘A 全选；Esc 或点空白处放开。只有点选，不能框选（框选在对话管理里）。
  - 搜索框里按 ↓ 进入列表。用 ↑ ↓ 移动，Enter 或空格打开，F2 改名，文件夹上用 → 展开、← 收起，⇧F10 或菜单键打开右键菜单。
  - 每个对话前面一个小图标是它的 AI（14px、它自己的颜色；鼠标停上去显示 AI 的名字；没有 logo 的 AI 是名字的第一个字），借鉴 Vibex 的会话列表。
  - 鼠标在一个对话上停一会儿就先读好它，点了马上画出来（`chat-look-ahead.ts`）。
  - OpenChamber 有、这里没有的：项目、工作树、GitHub、空间、定时任务的对话框和「在做 / 做完」（Track / Done），RetainNote 没有这些；切换会话的下拉框（⌘K 和「对话记录」已经能做）；虚拟滚动（列表本来就短）。
- **代码**：`src/retainnote/shell/ChatList.tsx`、`chat-row-parts.tsx`（照 OpenChamber 的标记、做了多久、快速归档、分区标题、日期标题、显示更多、搜索框）、`chat-days.ts`（日期标题、几天前、做了多久的说法）、`chat-timing.ts`（这个页面看到它开始做的时间）、`chat-shelf.ts`（`sidebarSections`：分区、置顶文件夹展开、显示更多；`rangeOf`）、`chat-ui.tsx`（两边共用：子 AI 的 logo、就地改名、拖动、右键菜单）、`chat-list.ts`；`shell.css` 的 `oc-actions-mask`、`oc-title-rest`、`oc-group-label`；AI 的图标 `src/retainnote/ai/logos/AgentLogo.tsx`（列表里的大小在 `ai/ai-panel.css` 的 `.chat-row-agent`）
- **测试**：`tests/e2e/chat-folders.spec.ts`、`tests/e2e/chat-sidebar.spec.ts`（OpenChamber 的样子：分区折叠、日期标题、显示更多、置顶文件夹展开、悬停归档和 ⇧ 删除、显示方式菜单、标为未读）、`tests/e2e/chat-multiselect.spec.ts`（WebKit 里也跑：`chat-multiselect-webkit.spec.ts`）、`tests/chat-shelf.test.ts`、`tests/chat-days.test.ts`

### 对话管理
- **怎么用**：像 Finder 的窗口，开在「AI 问答」中间对话的位置（2026-12-02 起）。左栏底部「对话管理」、⌘⇧O、左栏里置顶的文件夹、对话右键「在对话管理中显示」都能打开；Esc（先放开选中的）或打开一个对话就回到对话。地址里记着（`?chats=manage&folder=<id>`，或 `&list=recent|attention|archived`），刷新后还在原处。
  - **左边**：「最近」（最近的 100 个）、「要你处理」（写着几个，没有就不显示）、「已归档」，一条线，然后是「对话」（不在文件夹里的）和文件夹的树：三角展开、收起（记在浏览器里），后面是一共几个对话和最要紧的那个的小点。点一个就在右边列出它；把东西拖到树上的文件夹、「对话」、「已归档」就放到那里，拖着停在没展开的文件夹上它会展开；文件夹也能拖进别的文件夹（最多四层）。
  - **右边上面**：← →（⌘[ ⌘]）、路径（每一段能点、能拖上去，太长中间折成「…」）、选中东西时的置顶、移到…、归档、删除四个图标、「搜索全部对话」（按标题和拼音在所有文件夹里找，结果写着在哪；清空回到原来的文件夹）、列表 / 图标、新建文件夹、＋（都在现在这个文件夹里；新对话建好就打开它）。
  - **列表**：名称（AI 的 logo 和标题，子 AI 叠在后面，置顶的有图钉）、AI、修改时间、状态（等你批准、在做、失败、做完了没看）；点列名排序，再点反过来；文件夹总在前面。没有「条数」一列：列表的数据里没有每个对话说了几轮，要数就得读每个对话的文件。**图标**：文件夹或 AI 的 logo、两行标题、时间；排序在工具栏的按钮里。几千、一万个也不卡：只画看得见的那一段（每行、每格高度固定）。
  - **选**：像 Finder：点选中，⌘ 点加减，⇧ 点选一段，⌘A 全选（「对话」、文件夹、最近、要你处理、已归档、搜索结果里都一样）；**框选**（2026-12-02 起）：在空白处按下拖动，拉出一个半透明的框，碰到的随拖随选；⌘ 按着是把碰到的加减（选中的放开），⇧ 按着是加上；列表里从一行名字和 logo 以外的空白处（或最后一行下面）按下就是框选，按在名字、logo 上还是拖动移走；图标从格子之间的空隙按下；拖到上下边缘附近列表自己滚。碰到哪些按每行、每格的位置算，不看画出来的，所以几千个时滚出去的也选上；框选时不会选中文字。双击或 Enter 打开（文件夹进去，对话打开）；↑↓（图标时 ←→ 也走）、⌘↑ 回上一层（刚出来的文件夹被选中）、← 回上一层、→ 进文件夹、Home、End；F2 改名；⌫ 或 Delete 删除。选中的拖到树上的文件夹、路径、列表里的文件夹就移过去，拖到对话框里就当作提到它们。右键（或工具栏）：打开、在这里新建对话、重命名、置顶、移到…、归档、删除；空白处右键：新建对话、新建文件夹。删除、归档后最下面一行有「撤销」。
  - 空的文件夹写「空文件夹：把对话拖进来」；最下面一行「N 项」，选了东西时「已选 M 项」。
- **代码**：`src/retainnote/shell/ChatManager.tsx`、`chat-shelf.ts`（`placeRows`、`sortRows`、`treeRows`、`dropPlan`、`windowOf`、`gridWindow`、`rangeOf`；框选：`listHits`、`gridHits`、`lassoChoose`、`edgeScroll`）、`chat-ui.tsx`；打开、关上和地址在 `src/retainnote/wiring/ai-chat.ts`（`manageChats`）；顶栏的「对话管理」在 `shell/TopBar.tsx`
- **测试**：`tests/e2e/chat-manager.spec.ts`、`tests/e2e/chat-multiselect.spec.ts`（多选、框选，WebKit 里也跑：`chat-multiselect-webkit.spec.ts`）、`tests/chat-shelf.test.ts`

### 每个对话现在怎样
- **怎么用**：左边列表的每个对话，行尾用 OpenChamber 的标记说它怎样（2026-12-08 起；以前写成字）：等你批准是一个盾牌、等你回答是一个问号（黄）；在做是一个转着的圈（蓝），后面是做了多久（从这个页面看到它开始做时算）；失败是一个感叹号（红）；做完了没看是一个勾（绿），这个页面看着它做完的还写着用了多久。鼠标停在标记上有字：「等你批准」「等你回答」「在做」「失败」「做完了没看」。做完了没看、等你的对话标题是粗的。别的时候写多久前说过话（找到的结果写它在哪个文件夹）。对话管理里还是写成字。定时任务没找到新东西的那一轮（回答以 `[quiet]` 开头）不算「做完了没看」，找到了的照样算，直到你打开它；右键「标为未读」把做完了的又标成没看，「标为已读」反过来，「⋯ › 全部标为已读」一次全部；文件夹、折起来的分区、「显示更多」后面是里面最要紧的那个标记（等你批准、等你回答、在做、失败、做完了没看，依次）；这些对话都在「要你处理」里，最要紧的在上。
- **代码**：`src/retainnote/shell/chat-status.ts`（`activityOf`；`lastTurn.quiet`：`packages/agents/progress.mjs`）、`chat-seen.ts`（`markUnseen`）、`chat-row-parts.tsx`（`StatusMark`、`ActivityDuration`）、`chat-timing.ts`、`chat-ui.tsx`（对话管理的 `StatusWords`、`Dot`）
- **测试**：`tests/e2e/chat-list-status.spec.ts`、`tests/e2e/chat-sidebar.spec.ts`、`tests/chat-status.test.ts`、`tests/chat-days.test.ts`

### 改名、置顶、归档、删除
- **怎么用**：左边列表里右键（或 ⇧F10）：置顶、复制链接、重命名（也可以 F2、双击）、移到…、标为已读 / 标为未读、归档、删除、在右侧分屏打开、在对话管理中显示（文件夹还有在这里新建对话、新建子文件夹、打开），底下写着上次说话的时间；右键分区的名字（置顶、课题、最近）有新建、排序、全部标为已读、收起展开；鼠标停在一行上点「归档」（按住 ⇧ 点是删除）；左边列表和对话管理里都能一次对选中的好几个做（见上）。删除和归档后下面有「撤销」，过一会儿才真删（一起删的几个一起撤销）。置顶的在左边「置顶」里；归档的只在对话管理的「已归档」里（归档的文件夹点进去看里面的）。
- **代码**：`src/retainnote/shell/chat-ui.tsx`（`selectionMenu`）、`ChatList.tsx`、`ChatManager.tsx`、`chat-list.ts`
- **测试**：`tests/e2e/chat-folders.spec.ts`、`tests/e2e/chat-manager.spec.ts`、`tests/e2e/chat-list-status.spec.ts`、`tests/e2e/chat-page.spec.ts`

### 对话文件夹
- **怎么用**：在对话管理里新建文件夹（建在现在这个文件夹，可以套子文件夹）把对话分组；「移到…」按路径找文件夹或直接新建（文件夹也能移）；也可以拖：从左边列表或对话管理拖到文件夹（左边置顶的、树上的、路径上的、列表里的）就放进去，拖到「对话」就移出文件夹，拖到「已归档」就归档；删除文件夹不删对话，里面的移到上一层。
- **代码**：`src/retainnote/shell/ChatManager.tsx`、`ChatFolderPicker.tsx`、`chat-shelf.ts`（`dropPlan`）、`src/retainnote/api/library.ts`
- **测试**：`tests/e2e/chat-folders.spec.ts`、`tests/e2e/chat-manager.spec.ts`

### AI 自动起标题和归类
- **怎么用**：新对话收到第一条有效回答后，AI 会根据提问、关联文章和回答起一个短标题。手动修改过的标题会保留。对话停下一阵后再整理文件夹。选「先问我」时，可在对话下接受或忽略归类建议。
- **代码**：`src/retainnote/api/chat-tidy.ts`、`src/retainnote/shell/ChatList.tsx`（对话下面的「放进 …？」）
- **测试**：`tests/e2e/chat-tidy.spec.ts`、`tests/e2e/chat-folders.spec.ts`

### 导入其他 AI 的对话
- **怎么用**：「对话记录 › 导入其他 AI 的对话…」列出这台电脑上 Claude Code、Codex、pi、OpenCode 的会话（按项目文件夹分），勾上导入，导进来的能接着说，再导不会重复。
- **代码**：`src/retainnote/shell/dialogs/ImportChatsDialog.tsx`
- **测试**：`tests/e2e/import-chats.spec.ts`

## 整理、记住、定时

### 整理成笔记
- **怎么用**：顶栏「··· › 整理成笔记」，选怎么整理（摘要、详细、问答）和放在哪个页面下面，「开始整理」后 AI 在一个新对话里把这段对话写成一篇笔记，写完提示你打开。
- **代码**：`src/retainnote/shell/dialogs/OrganizeDialog.tsx`、`src/retainnote/ai/panel/conversation-words.ts`、`panel-state.ts`（`organize`）
- **测试**：`tests/e2e/ai-goal-organize.spec.ts`

### 记住这条？
- **怎么用**：你在对话里说了「以后都……」这类偏好，这一轮之后出一张灰色小卡片「记住这条？」，下面是你的原话，点「记住」写进偏好文件，「不用」收起；AI 自己记下的显示「记下了」，可以撤销。
- **代码**：`src/retainnote/ai/panel/MemoryItems.tsx`
- **测试**：`tests/e2e/memory-suggest.spec.ts`

### 定时任务
- **预览运行时间**　新建或编辑时，表单按执行任务的服务器时区列出接下来三次运行时间。改频率或日期就会更新，例如每月 31 日遇到短月会在当月最后一天运行。预览只提交时间规则，不会保存或执行任务。计算与正式调度共用 `server/ai/schedule.mjs`。
- **怎么用**：「对话记录 › 定时任务…」新建一个到点就发给 AI 的话（比如每天早上看新论文），能立即运行、暂停、看运行记录；没找到新东西的回答只留一行灰字「查过了，没有新东西」，也不提醒你；找到了或没做成的发一条「定时任务：…」，不再另说「AI 做完了」（见「它在等你、做完了的提醒」）。AI 在对话里给自己设的定时、盯着的页面（`set_timer`、`watch_page`，见 [ai-setup.md](ai-setup.md)）也列在这里，标着「AI 自己设的」，「打开对话」到设它的那个对话，不能在表单里改。
- **代码**：`src/retainnote/shell/dialogs/AutomationsDialog.tsx`、`src/retainnote/ai/automations/schedule-rules.ts`、`src/retainnote/ai/panel/Items.tsx`（`QuietAnswer`）
- **测试**：`tests/e2e/automations.spec.ts`；`src/retainnote/server/ai/automations.test.mjs`；`src/retainnote/server/ai/timer-tools.test.mjs`

## 别处的「问 AI」

### 页面菜单：问这篇、问选中内容
- **怎么用**：文章右上角的页面菜单里「问这篇」把这页附给 AI 面板（输入框上方的标签变成实线、带回形针，见「当前页面和选中内容的标签」）；选中了内容时还有「问选中内容」，连那几行一起附上。AI 在单独的窗口里时附到那个窗口。
- **代码**：`src/retainnote/wiring/pages.ts`、`src/retainnote/wiring/ai-chat.ts`（`askNote`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 正文里的 AI 改写（⌘J）
- **怎么用**：选中一段（或光标在某段里）按 ⌘J，或点选中工具栏、块菜单里的「AI 改写」，在小框里写要求或选现成的（更通顺、更简洁、扩写、改错字、翻译、改成要点）；结果在原处逐处标出来，接受或拒绝，不满意「重试」，写的时候 Esc 停下。
- **代码**：`src/retainnote/ai/inline-ai.ts`、`src/retainnote/wiring/editor-ai.ts`（`askAI`）、`src/retainnote/editor/block-menu.ts`
- **测试**：`tests/e2e/inline-ai.spec.ts`、`tests/e2e/block-menu.spec.ts`

### 正文里的 AI 续写（空行按空格）
- **怎么用**：在空行上按空格，弹出同样的小框（接着写下一段、写小结、列要点、举个例子，或自己写），AI 写的内容放在这一行，照样逐处过目。
- **代码**：`src/retainnote/ai/inline-ai.ts`
- **测试**：`tests/e2e/inline-ai.spec.ts`

### 在终端里问 AI
- **怎么用**：⌘J 小框最后一项「在终端里问 AI…」：把选中块所在的行和一句问题写进终端，交给终端里的 AI，你补完再发。
- **代码**：`src/retainnote/ai/inline-ai.ts`（`askInTerminal`）、`src/retainnote/wiring/editor-ai.ts`
- **测试**：`tests/e2e/terminal.spec.ts`

### 终端里选几行问 AI
- **怎么用**：在终端里选中几行，右下出「问 AI」，点了 AI 面板打开，输入框上方多一个「终端 · 第 120–180 行」，跟着你下一句话一起发。
- **代码**：`src/retainnote/panels/terminal.ts`、`src/retainnote/panels/terminal-links.ts`（`terminalPaste`）
- **测试**：`tests/e2e/terminal-links.spec.ts`

### 资料库里的文件问 AI
- **怎么用**：资料库里文件的菜单「问 AI」（标着「终端」）：打开终端，把这个文件和它的文字在哪里写进去，交给终端里的 AI。
- **代码**：`src/retainnote/files/drive/drive-state.ts`、`src/retainnote/wiring/drive.ts`（`askAI`）
- **测试**：`tests/e2e/drive.spec.ts`

### 计算块问 AI
- **怎么用**：计算块卡片上和打开后的「问 AI」：把这次运行的程序、结果、文件在哪写进 AI 面板的输入框，后面跟一句按结果问的话，你改一改再发。
- **代码**：`plugins/job/retainnote/job-block.ts`、`src/retainnote/main.ts`
- **测试**：`tests/e2e/jobs.spec.ts`

### 文章里的交互模块问 AI
- **怎么用**：文章里的交互模块点了「问 AI」这类按钮，话放进 AI 面板的输入框，由你决定发不发。
- **代码**：`src/retainnote/main.ts`、`src/retainnote/ai/panel/panel-state.ts`
- **测试**：`tests/e2e/ai-widgets.spec.ts`

## 半成品

- **问问只在 AI 回答里**：文章正文里选中文字直接「问问」还没有；文章里的内容现在只能附给 AI 面板（「选中的内容」标签、「问选中内容」）或用 ⌘J。
- **子代理卡片、插话只对部分 AI**：pi 自己的子代理单独的卡片只有 RetainNote 里跑的 pi 有（委派给别的 AI 的「子 AI」卡片对谁都有），Claude Code、Codex 的子代理还收在过程那一行里；不能插话的 AI，在它做事时说的话只能排队。
