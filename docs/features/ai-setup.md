# 接 AI

AI 面板能用哪些 AI、怎么打开，账号和模型，AI 能做什么、要先问你什么，识别图片，给 AI 用的命令和 MCP，对话怎么存、怎么接着做。
AI 面板的输入框和对话显示在 [ai-panel.md](ai-panel.md)。

## 能用哪些 AI

### 设置 › AI：一页配好所有 AI
- **怎么用**：「设置 › AI」（AI 面板 ⋯ 菜单里的「设置 › AI」打开的也是它）分两栏。左边列出所有 AI：OpenCode、DeepSeek、pi、Claude Code、Codex，和从「接入更多 AI」接入的；每个一行：图标、名字、右边一个小标记（绿勾能用、虚线圈没打开、黄色感叹号要做点什么、转圈正在看），字在悬停时和读屏里说。说法只有这几种：能用、没打开、要登录；不是登录的事才写它是什么（要下载、正在下载、服务已删掉、没装好、要新的 Node.js）。接入的 AI 打开着就是「能用」（以前写「已打开」），pi 用自己的设置也是「能用」（以前写「用本机设置」）。AI 超过 6 个时上面有搜索框。点一个，右边：上面是它的图标、名字，下面一行灰字说它是什么（不是 ⓘ），右上角是它的情况和开关（在 AI 面板里用不用它；pi 没有开关，它一直在），开关只在这里，左边列表里没有；下面一张「用哪个模型来源」（见下面「每个 AI 用哪个模型来源：在它自己的页面加」）。每个 AI 的页面只说它自己，不提别的 AI（以前 Codex 页底下有「用 Claude 的订阅？去 Claude Code 登录」，去掉了）。AI 列表下面紧跟着「接入更多 AI」（ACP 官方目录，接进来的也是一个 AI）；一条线以下是「识别图片」「按意思搜」「用量」。所有 AI 都一样的设置（新对话默认用、便宜的模型、重启后接着做）在左栏最上面的「设置 › 通用」里（2026-12-03 起；以前这里还有一个「通用」，和左栏的「通用」重名），⌘K 搜到它们、旧链接（`openSettings('ai-models', 'agents-go-on')`）都到通用页。没有单独的「服务」一项（先选 AI，再给它加用哪家；以前指向「服务」的链接打开 pi 的那张卡片）。打开时默认选 OpenCode；从别处带着 AI 打开（欢迎页、出错卡片、`openSettings('ai-models', 卡片)`，旧名字照样认）就选那个 AI，并指一下它的卡片。窗口窄时两栏上下排（620 宽也不横向滚动）。整页最多一个黑色的主按钮（DeepSeek 页的「用 DeepSeek 账号登录」），列表里一个都没有。布局借鉴 Vibex 的配置中心（只借鉴设计，代码自己写）。
- **代码**：`src/retainnote/shell/dialogs/ModelsSettings.tsx`（`ModelsSettings`、`standingOf`、`PaneHead`）；`src/retainnote/shell/dialogs/SettingsDialog.tsx`；`src/retainnote/shell/dialogs/settings-registry.ts`（`CARD_PAGES`：搬到通用页的卡片）；`src/retainnote/shell/dialogs/ask.ts`（`openSettings`）；`src/retainnote/server/ai/agent-settings.mjs`（`AgentSettings.shown`：接入的 AI 带上它的说明和仓库）
- **测试**：`tests/e2e/ai-config-center.spec.ts`；`tests/e2e/settings.spec.ts`

### pi（默认）
- **怎么用**：AI 面板默认就是 pi。哪一家的 key 都能给 pi 用（三种接口都行），在 pi 的页面「用哪个模型来源」里加；也可以用 pi 在这台电脑上自己的设置（~/.pi）。没选过别的 AI 时，新对话都用 pi。
- **代码**：`src/retainnote/server/ai/agent-settings.mjs`（`AGENT_PRESETS`、`AgentSettings.config`）；`src/retainnote/server/ai/pi-agent.mjs`（`piInProcess`：pi 在 RetainNote 自己的进程里跑，不另开程序）
- **测试**：`src/retainnote/server/ai/agent-settings.test.mjs`；`src/retainnote/server/ai/pi-agent.test.mjs`

### DeepSeek（用 DeepSeek 账号）
- **怎么用**：在「设置 › AI」左边选 DeepSeek，点「用 DeepSeek 账号登录」，登录后 AI 面板里选「DeepSeek」就能用，不用填 key，费用从账号余额里扣。默认就是打开的。
- **代码**：`src/retainnote/server/ai/deepseek-account.mjs`（`DeepSeekAccount`）；`bin/retainnote-deepseek-harness-acp.mjs`（经 ACP 启动 DeepSeek Harness）；`src/retainnote/server/ai/deepseek-harness-acp.patch.yml`
- **测试**：`tests/e2e/deepseek-account.spec.ts`；`src/retainnote/server/ai/deepseek-account.test.mjs`

### Claude Code
- **怎么用**：在「设置 › AI」左边它那一行打开，面板里选 AI 的地方就有它。用 Claude 账号登录，或者在它的页面「用哪个模型来源」里给它加一家说 Anthropic Messages 接口的（Anthropic、DeepSeek、Kimi、智谱、通义、MiniMax、OpenRouter……）。
- **代码**：`src/retainnote/server/ai/agent-settings.mjs`（`claude` 预设）；`src/retainnote/server/ai/ai-services.mjs`（`envFor` 的 claude）
- **测试**：`tests/e2e/settings.spec.ts`；`tests/e2e/ai-services.spec.ts`

### Codex
- **怎么用**：在「设置 › AI」左边它那一行打开，用 ChatGPT 账号登录后就能在面板里用；也可以在它的页面给它加一家说 OpenAI Responses 接口的（OpenAI、火山方舟、xAI、OpenRouter……）。
- **代码**：`src/retainnote/server/ai/agent-settings.mjs`（`codex` 预设）；`src/retainnote/server/ai/panel-models.mjs`（`accountsLoggedIn`）；`src/retainnote/server/ai/ai-services.mjs`（`envFor` 的 codex）
- **测试**：`tests/e2e/settings.spec.ts`；`tests/e2e/ai-services.spec.ts`

### 还没连上 AI 时的引导
- **怎么用**：选的 AI 还不能回答（比如 pi 的新对话用的服务已经删掉了），面板欢迎页先列出几种连法：免费用 OpenCode、用 DeepSeek 账号登录、用 ChatGPT 或 Claude 账号、我有 API key，点了直接打开「设置 › AI」并在左边选好对应的那一项（ChatGPT 或 Claude 账号选 Claude Code，Codex 在左边列表里就在它下面；我有 API key 选欢迎页正在用的那个 AI（不是 Claude Code、Codex、OpenCode 时选 pi），直接打开它「用哪个模型来源」的图鉴）。
- **代码**：`src/retainnote/ai/panel/Welcome.tsx`
- **测试**：`tests/e2e/ai-welcome.spec.ts`

### 新对话默认用哪个 AI
- **怎么用**：「设置 › 通用 › AI › 新对话默认用」（2026-12-03 以前在「设置 › AI › 通用」）选 pi 或打开着的任何一个 AI，选了 AI 面板马上换过去，以后点「新对话」、第一次打开面板都用它。没选过时：OpenCode 打开着就用它（免费、不用登录），不然用 pi。面板会记住你上次选的那个；旧设置里 `agents.default`（Alt+Enter 那时的）不再认。
- **代码**：`src/retainnote/server/ai/agent-settings.mjs`（`config` 的 `default`、`panelDefault`）、`src/retainnote/shell/dialogs/AiGeneralSettings.tsx`（`useAgentsGeneral`、`AiGeneralCard`）
- **测试**：`src/retainnote/server/ai/agent-settings.test.mjs`；`tests/e2e/ai-config-center.spec.ts`

### OpenCode：免费模型，不用登录
- **怎么用**　OpenCode 是默认启用的内置 AI。启用时，RetainNote 在 AI 服务就绪后自动在后台准备 OpenCode。关掉它的用户不会因启动应用被重新打开。无需另装 Node、npm 或运行命令。下载完成前可以先输入问题，发送时会等同一次安装完成。欢迎页和「设置 › AI › OpenCode」显示下载进度，断网时可以点「再下载一次」。已有可用程序会复用，自动准备不会切换当前对话、模型或账号。
- **安装**　内置版本 2.0.16。Windows 下载约 92 MB，优先尝试国内镜像，失败时转向 npm。按平台使用随 RetainNote 发布的 SHA-512 校验值，检查下载内容和程序版本，再放进当前用户的缓存目录。程序与笔记、桌面包分开保存。同一版本和平台换包后不重下。兼容原来的项目缓存和手动安装的可执行文件。
- **模型**　可选模型取决于 OpenCode，免费模型的提供方可能使用发送的内容改进模型。自动准备只下载和验证程序。使用服务时仍按原有模型和密钥设置执行。
- **代码**：`src/retainnote/server/ai/opencode-program.mjs`（`OpenCodeProgram`、`opencodeTarget`、`opencodePackage`）、`bin/retainnote-opencode-acp.mjs`、`src/retainnote/server/ai/agent-settings.mjs`（`OPENCODE`）、`src/retainnote/shell/dialogs/OpenCodeSettings.tsx`
- **测试**：`tests/e2e/opencode.spec.ts`；`src/retainnote/server/ai/opencode-program.test.mjs`

### 从 AI 面板打开
- **怎么用**：AI 面板 ⋯ 菜单里的「设置 › AI」打开设置的 AI 这一页，列出所有 AI，没打开的也在（写着「没打开」）。关掉设置，对话还在原处。
- **代码**：`src/retainnote/shell/dialogs/ModelsSettings.tsx`（`ModelsSettings`）；`src/retainnote/shell/dialogs/SettingsDialog.tsx`；`src/retainnote/shell/dialogs/ServicesSettings.tsx`（右边一张「用哪个模型来源」）
- **测试**：`tests/e2e/ai-panel.spec.ts`（「⋯ › 设置 › AI opens 设置’s AI page」）

### DeepSeek 账号一键登录（自动下载）
- **怎么用**：第一次点「用 DeepSeek 账号登录」，会先下载 DeepSeek 的程序（约 1.2 GB，只下一次，显示进度，国内自动走镜像），下完自动打开浏览器里的登录页，登好自动回来，面板接着用 DeepSeek。装了 DeepSeek Harness.app 就不用下载，两边共用登录。Node.js 太旧会说要装新的。
- **代码**：`src/retainnote/shell/dialogs/DeepSeekAccountSettings.tsx`；`src/retainnote/server/ai/deepseek-account.mjs`（`install`、`signIn`、`cancelSignIn`）
- **测试**：`tests/e2e/deepseek-account.spec.ts`；`src/retainnote/server/ai/deepseek-account.test.mjs`

### DeepSeek 账号：用量、充值、退出
- **怎么用**：登录后卡片上有「查看用量」「充值」（打开 DeepSeek 的网页）和「退出登录」；浏览器没自动打开时有一个链接手动打开登录页。没登录就和 DeepSeek 说话，会告诉你去哪里登录。
- **代码**：`src/retainnote/shell/dialogs/DeepSeekAccountSettings.tsx`；`src/retainnote/server/ai/deepseek-account.mjs`（`signOut`）
- **测试**：`tests/e2e/deepseek-account.spec.ts`

### 每个 AI 用哪个模型来源：在它自己的页面加
- **怎么用**：先在「设置 › AI」左边选 AI（pi、Claude Code、Codex、OpenCode），它的页面里只有一张「用哪个模型来源」，一个框里一行一个（2026-12-03 整理：以前账号是另一张卡片，「Codex 自己的设置」那一行和「ChatGPT 账号」卡片说的是同一件事）。第一行是它自己的：Codex 是「ChatGPT 账号 已登录 换账号 ↻」，Claude Code 是「Claude 账号」（订阅写在后面，同样有登录或换账号和 ↻），pi 是「pi 自己的设置（~/.pi）」，OpenCode 是「OpenCode 免费模型」，下面是它的程序（装没装、下载）。再往下每行是给它加的一家：图标、名字、灰色的地址（只写主机名，悬停看全）；下一行一句情况：模型数（「目录 12 个模型」，有手填的写「目录 12 · 手填 2」；Codex 写「Codex 内置 · 11 个」这样的）、测过没有（没测过、没有 key、测过能用、模型用不了、出错）、别的 AI 也在用就写「pi 也在用」；接口小标签（Chat、Responses、Anthropic）只在 pi 和 OpenCode 上有（它们能选接口），Claude Code、Codex 只说一种，不写；也不再每行写「Codex ·」。每行开头一个圆点：实心的是新对话默认用的那个（框下面一行「◉ 新对话默认用它；每个对话用哪个，在 AI 面板的模型菜单里换」），点别的圆点就换成它（以前是每行一个「新对话用它」按钮，选中的那个是黑色的，看着像主按钮）。行尾「⋯」是菜单：改、刷新模型、测一下、删掉（别的 AI 也在用时写「Codex 不用它了」，key 留着）。点一行展开：目录（它列出的）和手填的分两组，每个模型一个开关（在模型菜单里显示不显示）；最下面「实测」，「测一下」用这个 AI 的接口问它新对话用的那个模型一句话，写能用还是为什么不行（测通了记下来；从「⋯」测的结果写在框下面）。加好一家、点「保存」后马上用它测一下新对话会用的那个模型，这一行直接写「测过能用」或为什么不行；测通了记在设置里（`checked`），下次打开也不再写「没测过」。加「其他地址」（中转）时先填接口地址，再填 key，名字可以不填（不填就用地址里的域名）；表单底部「取消」「保存」一直钉在下面，不用滚到底。「刷新模型」只问这个 AI 用的接口的目录；问不到时目录和手填的都不动，说为什么。框的最后一行是「＋ 加一家」；还一家都没加时，它下面一句「填一次 key……」和五家常用的（只列这个 AI 能用的），点了直接到填 key。
  - **加一家**：框里最后一行「＋ 加一家」，框换成「给 Claude Code 加一家：选一家」（左上角 ← 返回；下面的列表还在，只是收起来，OpenCode 正在下载也不断）：各家的图鉴，只列这个 AI 能用的（Claude Code 只列有 Anthropic 接口的，Codex 只列有 Responses 的，pi 全列，OpenCode 列 Chat 或 Anthropic 的；「其他地址」都有），按「国内」（DeepSeek、Kimi、Kimi Code 会员、智谱 GLM、GLM Coding 套餐、通义千问、千问 Token Plan、MiniMax、硅基流动、火山方舟/豆包、小米 MiMo、MiMo Token Plan）、「国外」（OpenAI、Anthropic、Google Gemini、xAI Grok）、「中转」（OpenRouter）、「本机和其他」（本机 Ollama、其他地址）分组，每格一样高：图标（lobe-icons，`ai/logos/logos.ts`，保留各家的颜色）、名字一行、网址一行，太长就截成「…」，不会伸出格子；格子按宽度排两到三列；上面能搜，名字、拼音（zhipu、qianwen）、英文（gemini、moonshot）都行。点一家是表单，三样分开写（用的是下面「服务设置的独立操作」）：
    1. **接口**：先是 API key（有「去哪里拿 key」），「其他地址」的名字和地址跟着；然后是这个 AI 用哪种接口跟它说话：只有一种就写出来（Claude Code 是 Anthropic Messages，Codex 是 Responses），有几种可选（pi、OpenCode）就是几个按钮。下面一行「这个接口 pi、OpenCode 也能用」：换了接口，能用它的 AI 也跟着变。
    2. **目录和手填的模型**：「列出模型」只问这一种接口的目录（Chat 和 Responses 共用 OpenAI 的），写「它列出了 12 个模型」或者没列出来的原因；「手填的模型」是目录里没有的，单独一格；「默认模型」可以从这两样里选，也可以自己打。
    3. **实测**：「测一下」用这种接口问默认模型（没填就是目录里第一个）一句话，写「deepseek-v4-pro 能用：回答了……」，或者为什么不行；这家没有这个模型（比如 gpt-5.5 回 404）写「gpt-5.5 用不了：这家没有这个模型」。测完再改了表单里的任何一样，结果划掉，写「设置改过了，再测一下」。Anthropic 接口测通时记下它认 key 的方式（Bearer 还是 x-api-key），保存时一起存。
  - 「更多」里是名字、接口地址（各家的已经填好）、Anthropic 接口地址、快速模型（Claude Code 的小事和子任务）。「保存」只存填的（`configure`，不去问那家），存好再按选的接口列一次目录进去；列不出来也存了，说为什么。这个 AI 说不了选的接口就不存。这一家的 key 已经给别的 AI 存过，表单最上面写「DeepSeek 的 key 已经存过（Claude Code 在用）」，点「用已存的 key」就行，不用再粘一遍（那家还没试过这个 AI 的接口时先试一下）。可以加好几家，同一家也可以加两个（比如两个 key）。
  - **底下是一份**：所有 AI 加的服务存在同一个列表里，每家记着加给了哪几个 AI（`kinds`）。同一个地址、同一个 key 给第二个 AI 加（用已存的 key，或者又粘了一遍）还是同一家，只是多了一个 AI（选的接口也记上）。从一个 AI 删掉，别的 AI 还留着（删之前问「不让 Claude Code 用「某某」了？pi 还在用它，key 留着」）；没有 AI 用了才连 key 一起删掉。2026-12-03 以前加的（没记 `kinds`）算所有能用它的 AI 的。
  - 以前的「服务」页（2026-12-01 起一页列所有服务）去掉了。那一页在 RetainNote.app 里图鉴每格的字伸出格子、压到下一行：`.ai-sheet button` 那条样式给表单里的按钮定了 28px 高，图鉴放在表单（`.ai-sheet`）里，格子按钮也被定成 28px。现在图鉴和列表不放在 `.ai-sheet` 里，只有表单在。图鉴的布局借鉴 Vibex 的「新建供应商」（只借鉴设计）。
- **存在哪**：本机的设置文件（`.retainnote-settings.json`，不进 git）的 `aiServices`：`services`（每家的地址、key、接口、模型……）和 `last`（每个 AI 的新对话用哪家）。页面只知道「已保存」，key 从不显示回来。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`AiServices`：`shown`、`check`、`save`、`addTo`、`update`、`refresh`、`remove`、`use`、`forAgent`、`start`；`takes`：这个 AI 用不用这家）；`src/retainnote/server/ai/model-presets.json`（`services`：各家的地址、接口、建议的模型、图鉴的分组和别名）；`src/retainnote/server/routes/conversations.mjs`（`/ai-services*`）；`src/retainnote/shell/dialogs/ServicesSettings.tsx`（`AgentServices`、`PresetGallery`、`ServiceForm`）；`src/retainnote/shell/dialogs/settings-registry.ts`（⌘K 搜得到「Claude Code 用哪个模型来源」这些；`cardNow`：旧的 `ai-services` 指到 pi 的）；`src/retainnote/shell/dialogs/ModelsSettings.tsx`（`accountRow`：账号是列表的第一行）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`（本机的假服务：`tests/e2e/fake-agents/fake-service.mjs`，三种接口都能装，`setListing(false)` 让目录中途问不到）；`tests/e2e/ai-services.spec.ts`（目录问不到时留着原来的、选的模型没有时说「用不了」、改了表单后实测作废）；`tests/e2e/ai-services-webkit.spec.ts`；`tests/e2e/ai-config-center.spec.ts`（「an AI’s services」：格子一样高、字在格子里）

### Codex 的模型列表来源：Codex 内置或从供应商获取
- **怎么用**：只在 Codex 的「用哪个模型来源」里有。表单的「目录」那一块最上面是「模型列表来源」，两个选项：**Codex 内置**（Codex 自带的官方模型，gpt-5.5 这些；适合转卖 OpenAI 模型的中转，这家没有的模型会用不了）和**从供应商获取**（问这家的 `/models`，整理成 Codex 认的列表）。OpenAI 默认 Codex 内置，别的家默认从供应商获取，默认的那个标「（默认）」。选 Codex 内置时目录那一行写「Codex 自带 3 个：gpt-5.5、……」，没有「列出模型」；从供应商获取时照旧「列出模型」，列出来后说「保存后整理成 Codex 的列表。」换来源不算改了实测问的东西，测过的结果不划掉。保存后按选的来源更新一次 Codex 的列表，成了写「已保存「乙」……模型列表：从供应商获取 · 2 个（OpenAI 列表）」，没成说为什么（「没能更新 Codex 的模型列表（不认这个 key）：……」）。
  - **那一行**：模型数换成 Codex 实际列出的：「Codex 内置 · 14 个」「从供应商获取 · 3 个（Codex 原生目录）」「从供应商获取 · 3 个（OpenAI 列表）」；上次更新失败时后面一句红字「列表没更新成：不认这个 key」。点开：最上面也是「模型列表来源」（就地换：先存，再更新列表），下面「从供应商获取 · 2 个（OpenAI 列表） · 刚刚更新」，失败时写原因和「Codex 还用上次的 3 个」；模型那一组叫「Codex 的列表」，每个后面写它是什么：「Codex 官方」「供应商的目录」「参数照 gpt-5.5」（OpenAI 列表里的 id 照最接近的官方模型的参数）；开关照旧是在模型菜单里显示不显示（`hidden`）。「刷新模型」对 Codex 是重新整理并发布它的列表，失败时原来的列表不动。（「刷新模型」「改」在行尾的「⋯」里。）
  - 失败的原因用目录查询的失败码说：`unauthorized` 不认这个 key、`unsupported` 这家没有模型列表接口、`network_error` 连不上、`http_error` 它回了错误、`invalid_response` 回的不是模型列表、`response_too_large` 列表太大，再加一个 `catalog_rejected`：Codex 用不了这份列表（检查后没有能用的模型）。
  - 别的 AI（pi、Claude Code、OpenCode）的页面上，同一家服务照旧是「目录 N 个模型」，没有这一项。
  - 为什么要有：Codex 只把它目录里的模型（`visibility: "list"`、`supported_in_api: true`）当正经模型，只靠 `model` 指定的模型拿到的是凑合的参数（工具、上下文长度、思考档位可能不对）。做法借鉴 codeg（`third_party/codeg`，Apache-2.0）的 Codex 供应商设置。
- **还没做完（2026-12-03）**：页面先做好了，服务器那边（问 `/models`、Codex 原生目录原样用、OpenAI 列表照最接近的官方模型补参数并去掉 Codex 不认的值、把列表写成 RetainNote 缓存目录里的 `model_catalog_json` 交给 `CODEX_CONFIG`、`forAgent('codex')` 的菜单就是这份列表）由后端另做。现在服务器还不回 `codexCatalog`、`codexBuiltin`，页面就照旧：表单里没有「模型列表来源」，那一行还是「目录 N 个模型」。
- **页面和服务器之间**：`AiService.codexCatalog`（Codex 能用的服务才有）：`source`（`builtin`、`provider`）、`defaultSource`、`format`（`native`、`openai`、`null`）、`models`（Codex 实际列出的，`{ slug, name, from: 'official' | 'native' | 'cloned', like? }`）、`publishedAt`、`error`（`{ code, why }`，上次更新失败的原因；`models` 还是之前那份）；`AiServicesShown.codexBuiltin`（Codex 自带的 `{ slug, name }`）；`configure` 带 `codexCatalog` 存来源；`/:id/refresh` 带 `kind: 'codex'` 重新整理并发布，失败回 `{ ok: false, code, why }`。
- **代码**：`src/retainnote/shell/dialogs/codex-catalog-parts.tsx`（`CodexSourceChoice`、`codexSummary`、`codexFailureReason`、`CodexCatalogError`、`codexDefaultSource`）；`src/retainnote/shell/dialogs/ServicesSettings.tsx`（`ServiceForm`、`ServiceDetails`、`AgentServices` 的 `switchSource`）；`src/retainnote/api/conversations.ts`（`CodexCatalog`、`refreshAiServiceCatalog` 的 `kind`）
- **测试**：`tests/e2e/codex-catalog.spec.ts`（Chromium）、`tests/e2e/codex-catalog-webkit.spec.ts`（WebKit）；服务器的回答暂时由 `tests/e2e/codex-catalog-mock.ts` 编出来，后端做好后删掉它。`CODEX_CATALOG_SHOTS=<文件夹>` 时把表单和那一行截图存进去。

### 服务说哪几种接口：自己查出来
- **怎么用**：设置页现在不再一次试三种接口（改成先选接口，再「列出模型」「测一下」，见上面）；旧的「检查」「保存」接口（`/check`、`POST /ai-services`）还在，「用已存的 key」给一个 AI 加时那家没试过它的接口也用它。它用三种接口各问一句很短的话：OpenAI 的 Chat Completions（`POST {地址}/chat/completions`）、OpenAI 的 Responses（`POST {地址}/responses`，像 Codex 那样 stream）、Anthropic 的 Messages（`POST {Anthropic 地址}/v1/messages`，key 先按 `x-api-key` 试，不认再按 Bearer 试，哪种认就记下哪种，Claude Code 就那样拿到 key）。很多国内的服务 Anthropic 接口在另一个地址（DeepSeek 的 `/anthropic`、智谱的 `/api/anthropic`……），各家的预设里写着；「其他地址」就试地址去掉 `/v1` 的那个。结果一行一个：「Chat Completions：能用（模型 回答了「好」）」「Responses：没有这个接口（POST /v1/responses 回答 404）」，再说「能用它的 AI：pi、OpenCode」。三种都不通就不保存，说清每种为什么；key 不对直说「不认这个 key」。查出来不对时，在「更多 › 它说哪几种接口」里手动改（存成作者定的，`protocolsBy: 'author'`）。
- **代码**：`src/retainnote/server/ai/service-probe.mjs`（`probeService`、`listModels`、`anthropicAt`）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`（「three services of three kinds」「none of the three works」）；`tests/e2e/ai-services.spec.ts`

### 模型从服务那里列出来，不用手填
- **怎么用**：设置页的「列出模型」「刷新模型」只问选的那种接口的目录（`listProtocolModels`）。旧的「检查」「保存」问它的模型列表：OpenAI 那样的 `GET {地址}/models`（Bearer），有 Anthropic 地址的再问 `GET {Anthropic 地址}/v1/models`（`x-api-key` 和 `anthropic-version`），合在一起，去掉向量、语音、画图、视频、重排这些不是用来聊天的（Gemini 的 `models/` 前缀去掉）。不列出模型的服务，在「手填的模型」里填几个（逗号隔开）。默认模型留空时用这家建议的（它列出了才用）或者列出的第一个。不想在菜单里看到的模型在服务那一行下面关掉。
- **代码**：`src/retainnote/server/ai/service-probe.mjs`（`modelsOf`、`NOT_CHAT`）；`src/retainnote/server/ai/ai-services.mjs`（`choicesOf`、`refresh`、`update` 的 `hidden`）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`（「its models listed again」）

### OpenCode 与 Pi 的模型参数

- 供应商目录、手填项和默认模型决定当前服务的模型名单。OpenCode 和 Pi 用 [models.dev](https://github.com/anomalyco/models.dev) 补模型名、上下文、输出上限、推理和输入类型等参数。匹配同时考虑服务地址和模型 ID。用预设添加的服务改到中转地址后，仅匹配该中转自己的目录。公开价格仅供估算，实际费用由供应商结算。
- 后台优先从 OpenCode 的目录镜像更新，失败后尝试 models.dev。成功的缓存一天内复用，失败后十五分钟内不重复下载。刷新期间继续使用本地缓存，无缓存时可使用 Pi 随包提供的匹配数据。
- OpenCode 通过 `OPENCODE_CONFIG_CONTENT` 读取参数。Pi 优先用自身的同供应商配置，共享目录补缺，子代理读取同一份磁盘缓存。代码和测试在 [model-metadata.mjs](../../src/retainnote/server/ai/model-metadata.mjs) 和 [model-metadata.test.mjs](../../src/retainnote/server/ai/model-metadata.test.mjs)。

### 服务设置的独立操作

服务设置可以分别保存配置、获取模型目录和测试指定模型。这组接口沿用 `/api/retainnote/ai-services` 前缀。设置页（每个 AI 的「用哪个模型来源」）用的就是这几个；旧的保存和检查调用仍可用。

| 操作 | POST 路径 | 请求与结果 |
|---|---|---|
| 保存配置 | `/configure` | 传服务表单。自定义服务首次保存时提交 `protocols`，预设服务可用预设协议。返回服务列表和 `saved`。保存过程只写本地设置。 |
| 获取草稿的模型目录 | `/models` | 传服务表单和 `protocol`，可带 `id` 复用已保存的 key。返回 `{ ok, protocol, models }` 或获取目录的失败原因。 |
| 刷新已保存的目录 | `/:id/refresh` | 传 `{ protocol }`。成功时更新服务目录，返回服务列表和 `listed`。失败时保留上次目录和手填模型。再带 `kind: 'codex'` 时同时重新整理并发布 Codex 的模型列表（见上面「Codex 的模型列表来源」，服务器还没做）。 |
| 测试指定模型 | `/test` | 传服务表单或 `id`，并指定 `protocol` 和 `model`。返回该模型的试调结果。Anthropic 测试成功时也返回实际使用的 `keyStyle`，表单保存时可以提交。 |

协议值为 `chat`、`responses` 或 `anthropic`。Chat Completions 和 Responses 共用 OpenAI 模型目录。目录查询和单模型试调的上游失败以 `{ ok: false, protocol, code, why, status? }` 返回，请检查 `ok`。例如 `unsupported` 表示接口不可用，`unauthorized` 表示鉴权被拒绝，`model_unavailable` 表示试调时指定模型不可用。配置校验失败仍走 HTTP 错误。

前端可以从 `usedBy` 显示协议上能连接的 Agent，用 `models` 统计目录模型，用 `extraModels` 显示手填模型。指定模型的可用状态来自 `/test`，表单改动后应重新测试。客户端封装在 [conversations.ts](../../src/retainnote/api/conversations.ts)。

### 让对话里的 Agent 配置模型

在本机对话里给 Agent 一份接口地址和 API key，就能为 Pi、OpenCode、Claude Code 和 Codex 批量配置。指定模型 ID 可以试指定模型，省略时选用供应商目录里的第一个有效模型。Pi 用 `/settings/configure-chat-model` 找到 `settings.configure_chat_model`，接了 RetainNote MCP 的 Agent 用 `configure_chat_model`。

确认一次后，RetainNote 在同一来源向候选协议发短试调，只给试调通过的 Harness 保存绑定。只有明确要求设为默认时，才一并更新对应 Harness 的新对话默认。结果列出成功绑定、协议失败以及还没有写入适配的 Agent。也可以同时指定目标 Harness、协议和模型，只保存这条已知配置。

地址相同的不同 key 可分别保存。密钥进本地私有设置文件，确认卡、工具结果和能力审计不带密钥。用户发过的对话消息和 Harness 自己的日志按原有机制保存。Pi 和 OpenCode 可指定 `contextWindow` 和 `maxOutputTokens`。只给上下文时沿用已有目录或运行时的缺省输出上限。

### 配置 ACP Agent 自己的模型

RetainNote 管理的四个 Harness 用 `configure_chat_model`。其他 ACP Agent 的模型配置由它们自己的设置文件管理。当前内置写入器支持 Qwen Code：Agent 可用 `agents.list` 查看不含密钥的供应商摘要，用 `agents.set_model` 传 API 地址、模型和可选协议。RetainNote 会先请求本机确认，再发短请求试调；通过后备份并原子更新 `~/.qwen/settings.json`。同一 API 地址会更新原供应商条目，保留其他供应商和 Qwen 的其他设置。密钥写进 Qwen 的 `env`，provider 通过 `envKey` 引用；工具结果不返回密钥。此操作不会改 RetainNote 内置 Harness 的模型默认值。

- **代码**：`src/retainnote/server/ai/agent-model-writers.json`；`src/retainnote/server/ai/agent-model-settings.mjs`；`src/retainnote/server/ai/chat-model-setup.mjs`
- **测试**：`src/retainnote/server/ai/agent-model-settings.test.mjs`；`src/retainnote/server/routes/agent-delegation.test.mjs`

### 哪个 AI 能用哪家服务
- **怎么用**：看服务说的接口：Claude Code 只说 Anthropic Messages；Codex 只说 Responses；pi 三种都行；OpenCode 要 Chat Completions 或 Anthropic Messages；DeepSeek（DeepSeek Harness）只用 DeepSeek 账号，不用这里的服务。一个 AI 只用给它加了的（而且说得通的）那几家；在它的「用哪个模型来源」里点那一行开头的圆点，就是它的新对话用的那家。
- **怎么交给各个 AI**：
  - Claude Code：`ANTHROPIC_BASE_URL`（Anthropic 地址）、`ANTHROPIC_API_KEY` 或 `ANTHROPIC_AUTH_TOKEN`（看检查时它认哪种）、`ANTHROPIC_MODEL` 和各档的模型（快速模型给 haiku 和子代理），不碰 Claude 的登录。
  - Codex：`CODEX_CONFIG` 里一个 RetainNote 自己的 model provider（`retainnote`：名字、`base_url`、`wire_api = "responses"`、`env_key`）和模型，`MODEL_PROVIDER=retainnote`，key 只在 `RETAINNOTE_CODEX_API_KEY` 里；不碰 `~/.codex`。
  - pi：pi 在 RetainNote 进程里跑，RetainNote 从设置里读出那家服务，注册成 pi 的一个 provider（`registerProvider`：地址、key、接口和模型）。上下文长度优先取同供应商的 Pi 或共享目录参数，缺省按 128k。环境里有服务的 id 和模型（`RETAINNOTE_PI_SERVICE`、`RETAINNOTE_PI_MODEL`），key 从本地设置读取。pi 的子代理（`pi-child.mjs`）用 `pi-services.mjs` 同样注册。
  - OpenCode：`OPENCODE_CONFIG_CONTENT` 里一个 `retainnote` provider（Chat Completions 用 `@ai-sdk/openai-compatible`，Anthropic 用 `@ai-sdk/anthropic`，这两个 OpenCode 2.0.16 自带，不用下载），key 写成 `{env:RETAINNOTE_OPENCODE_API_KEY}`，真正的 key 只在那个环境变量里。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`SPEAKS`、`protocolFor`、`envFor`、`piProviderOf`）；`src/retainnote/server/ai/pi-agent.mjs`（`servePi` 的 `services`）；`src/retainnote/server/ai/pi-services.mjs`；`src/retainnote/server/ai/panel-conversations.mjs`（`kindOf`、`serviceOf`）；`src/retainnote/shell/dialogs/ServicesSettings.tsx`（`AgentServices`）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`（「what each AI is started with on a service」「a service as pi’s provider」）；`src/retainnote/server/ai/pi-agent.test.mjs`（「pi on a service of 设置 › AI › 服务」：真的 pi 经注册的 provider 问假服务）；`tests/e2e/ai-services.spec.ts`

### 每个对话用哪家服务：在模型菜单里选
- **怎么用**：AI 面板的模型菜单里，Claude Code、Codex、pi、OpenCode 的搜索框下面一排标签，一个来源一个：它自己的设置（「Claude 账号」「Codex 自带」「pi 自带」「OpenCode 免费」）在最前，后面是给它加的各家（中转、厂商），顺序和设置里一样，最后一个「＋」。下面只列选中那个标签的模型；打开时选中的是这个对话正在用的那家。点别的标签，这个对话马上换到那家（2026-12-04，作者嫌「切换中转不顺」：以前是各家的模型摊成一长串，同一个模型每家一份）：那家也有现在这个模型就接着用它，没有就用它列表里的第一个；菜单不关，接着能在那家里挑模型。AI 在做事时点标签只看，不换。一搜就不分标签，列出各家里名字对得上的。选别家的模型，同一个对话换到那家接着说（AI 重新启动，接着原来的会话）；在同一家里换模型，Claude Code 和 Codex 重新启动（它们只认自己的模型），pi 和 OpenCode 直接换。用哪家、哪个模型跟着对话存（对话记录的 `serviceId`、`serviceModel`），重新打开、RetainNote 重启后还是那家；两个对话可以同时用两家（每个对话各有自己的 AI 程序）；新对话用这个 AI 上次选的那家和模型（`aiServices.last`）。对话标题旁边写着它用的是哪家（自己的设置不写）。「＋」直接打开这个 AI 的「用哪个模型来源」，停在「选一家」（以前要再点一次「加一家」）。
  - 「同时问」等地方的计费标签看新对话用的那家：用服务就是「按量」。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`（按服务分组）；`src/retainnote/ai/panel/model-choice.ts`（`OWN_SETTING`、`services`、`switchTo`）；`src/retainnote/server/ai/panel-conversations.mjs`（`awake`、`chooseModel`、`billingOf`）；`src/retainnote/server/routes/conversations.mjs`（`/switch` 的 `provider`、`model`）；`packages/agents/agent-session.mjs`（`models.choices`、`current`，记录里的 `serviceId`、`serviceModel`）
- **测试**：`tests/e2e/ai-services.spec.ts`（四个对话同时用三家）；`tests/e2e/ai-panel.spec.ts`（「the model menu」「pi: a service of 服务 chosen in the model menu」）；`packages/agents/test/agent-sessions.test.mjs`（「a conversation on a service of 设置 › AI › 服务」）

### 各个 AI 自己的设置
- **怎么用**：每个 AI 除了给它加的那几家，还有它自己的设置，在「用哪个模型来源」的第一行：Claude Code 是 Claude 账号（订阅，就在那一行登录）；Codex 是 ChatGPT 账号（就在那一行登录；`~/.codex` 里设的也算它，RetainNote 什么都不改；模型菜单里叫「Codex 自己的设置」）；pi 是 pi 自己的设置（这台电脑上 `~/.pi` 的登录和模型）；OpenCode 是它的免费模型。选它就是什么都不给那个 AI。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`OWN`、`ownNames`）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`；`tests/e2e/ai-config-center.spec.ts`

### 以前的设置自动搬过来
- **怎么用**：2026-12 以前 Claude Code、pi、Codex 各有各的服务设置（`panelModels`：Claude Code 选的一家和它的 key、pi 每家的 key、Codex 的几家服务）。第一次读设置时自动合成一份服务列表：同一个地址、同一个 key 的只留一家；key 都留着；Codex 的服务 id 不变（它的对话认得）；以前的对话、便宜的模型的选择用旧名字（`claude:deepseek`、`pi:openai`）也还找得到（`legacy`）；各 AI 以前选的那家成了它新对话用的那家。合好写成新的样子，旧的 `panelModels` 不再留。改写之前先把原来的设置文件整个复制一份，放在它旁边的 `.retainnote-before-services-settings.json`：**里面有以前的 key**，和设置文件一样只有作者能读（权限照设置文件），名字是 `.*-settings.json`，不进 git、AI 的命令也碰不到；只写一次，以后再搬也不覆盖。复制不成就不搬。改写是整个文件一次换掉（先写临时文件再替换），中途断了也不会留下半个文件；新旧两样都在时（比如改写后旧的又被放回来），按新的算，旧的直接去掉，不会再合一遍。确认 key 都在了，这份可以自己删掉。搬过来的服务写着「还没检查」，接口按那家已知的算，点「改」再「保存」就重新查一遍。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`migrateSettings`、`fromBefore`、`findService`、`backUpBefore`、`backupFileOf`）；`packages/kernel/settings-file.mjs`（`updateSettings`：整个文件一次换掉）
- **测试**：`src/retainnote/server/ai/ai-services.test.mjs`（「settings of before taken in once」「the settings of before copied once beside them」）；`tests/e2e/ai-services.spec.ts`（「settings of before taken in」）；`src/retainnote/server/capabilities/settings.test.mjs`

### 服务删掉以后
- **怎么用**：在一个 AI 的页面删掉一家（先问）：只是这个 AI 不用了，别的 AI 加过的还留着；没有 AI 用了才连 key 一起删。新对话原来用它的 AI 改回自己的设置。正在用它的对话不会悄悄换到别家：再启动时说「这个对话用的服务「某某」已经删掉了：在模型菜单里换一个」。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`remove`、`start`）
- **测试**：`tests/e2e/ai-services.spec.ts`（「a service deleted」）；`src/retainnote/server/ai/ai-services.test.mjs`；`src/retainnote/server/ai/pi-agent.test.mjs`

### Claude、ChatGPT 账号登录
- **怎么用**：Claude Code、Codex 的「用哪个模型来源」第一行就是账号：「Claude 账号 已登录（Pro 订阅）」「ChatGPT 账号 已登录」，后面「登录」或「换账号」会在右边「终端」里开始登录（会打开浏览器），登好点 ↻ 再看。每个 AI 的页面只说它自己的账号（以前两边底下互相指，去掉了）。
- **代码**：`src/retainnote/shell/dialogs/ModelsSettings.tsx`；`src/retainnote/shell/dialogs/models-parts.tsx`（`Account`）；`src/retainnote/server/ai/panel-models.mjs`（`accountsLoggedIn`）
- **测试**：无

### key 只存在这台电脑上
- **怎么用**：填的 key 存在本机的设置文件里，不进 git；页面只知道「已保存」，从不显示回来。改一家服务时 key 不改就留空。交给 AI 时 key 只在它的环境变量里（pi 的连环境变量也不进，从设置里读），不写进任何文件。
- **代码**：`src/retainnote/server/ai/ai-services.mjs`（`shown`）；`src/retainnote/server/ai/ai-settings.mjs`
- **测试**：`tests/e2e/ai-panel.spec.ts`（「its key never comes back」）；`tests/e2e/ai-services.spec.ts`；`src/retainnote/server/ai/ai-services.test.mjs`；`src/retainnote/server/ai/ai-vision.test.mjs`（「the page sees no key」）

## 打开、关掉、接入更多 AI

以前在「设置 › AI › 高级」；2026-11-30 起都在「设置 › AI」里，「高级」这一页去掉了。

### 打开或关掉别的 AI
- **怎么用**：「设置 › AI」里每个 AI（OpenCode、DeepSeek、Claude Code、Codex、接入的）页面右上角一个开关（左边列表里没有开关，一行只有图标、名字和情况）；打开后面板里选 AI 的地方就有它。关掉后，已经和它说过的对话还用它，新对话用 pi。
- **代码**：`src/retainnote/shell/dialogs/ModelsSettings.tsx`（`turn`）；`src/retainnote/server/ai/agent-settings.mjs`（`AgentSettings.set`）
- **测试**：`tests/e2e/settings.spec.ts`（「设置 › AI: the AIs beside pi」）；`tests/e2e/ai-config-center.spec.ts`；`src/retainnote/server/ai/agent-settings.test.mjs`

### 重启后接着做
- **怎么用**：默认打开，在「设置 › 通用 › 更多」里（2026-12-03 以前在「设置 › AI › 通用 › 更多」）。RetainNote 重启时 AI 正做到一半，重新打开后让它接着做，并叮嘱它先确认做过的步骤（写文件、提交计算），不要重复做。超过一天的、在等你回答的不接着做。
- **代码**：`src/retainnote/shell/dialogs/ModelsSettings.tsx`（`goOn`）；`src/retainnote/server/ai/agent-settings.mjs`（`goOnAfterRestart`）；`packages/agents/agent-sessions.mjs`（`goOnAfterRestart`）；`packages/agents/going-on.mjs`
- **测试**：`tests/e2e/ai-panel-keep-work.spec.ts`；`src/retainnote/server/ai/agent-settings.test.mjs`；`packages/agents/test/agent-sessions.test.mjs`

### 接入更多 AI（ACP 官方目录）
- **怎么用**：「设置 › AI」左栏底下点「接入更多 AI」，右边列出 ACP 官方目录里的编程 AI（有图标的在前，其余收在「其他」里；选了它才去读目录）。点「接入」，确认它会下载并运行什么（npm、uv 的包，或这台电脑用的程序），之后它就在左边的列表里、是打开的；点它，右边是它的说明和仓库地址。只能在这台电脑上接入，不能从别的设备。
- **代码**：`src/retainnote/shell/dialogs/AgentCatalog.tsx`；`src/retainnote/server/ai/acp-agent-catalog.mjs`（`createAcpAgentCatalogCapability`）；`src/retainnote/server/ai/acp-agent-installer.mjs`（下载的程序核对 SHA-256，放进缓存）
- **测试**：`tests/e2e/agent-catalog.spec.ts`；`src/retainnote/server/ai/acp-agent-catalog.test.mjs`；`src/retainnote/server/ai/acp-agent-installer.test.mjs`

ACP 进程启动阶段计时默认关闭。临时诊断时以 `RETAINNOTE_ACP_STARTUP_TIMING=1` 启动 RetainNote，服务 stderr 会输出 `[retainnote.acp.startup]` JSON 事件，可区分委派排队、运行时预检、进程启动、`initialize`、会话创建或恢复、配置、启动总时长，以及首个 ACP 更新和首段文字。事件不含 prompt、密钥或环境变量值。

### 切换 Agent 与委派启动

- **怎么用**：新建对话后，RetainNote 短期准备同配置的下一次会话，最多准备两个不同 Agent。空闲时优先保留最近用过的不同 Agent 的会话。委派任务排队时可取消，进入运行的任务可以继续并行。
  - **谁能委派**：每个 AI 都能，派给任何一个打开的 AI（也可以派给和自己同一种的，比如两个 Claude 并行）：pi 在 RetainNote 里直接有 `delegate_to_agent`、`get_delegation_status`（可带 `waitMs`）、`cancel_delegation`；Claude Code、Codex、OpenCode、DeepSeek 和接入的 ACP Agent 经 RetainNote 的 MCP（`bin/retainnote-mcp.mjs`）拿到同样的三个工具（同一份实现：`delegation-tools.mjs`），MCP 里其余的工具仍只读。工具说明里列出能派给的 AI：id、名字、擅长什么、是不是按量计费、能不能再往下派，以及什么时候值得派（能并行的独立子任务、要另一种 AI 的长处、交叉核对）、什么时候别派（简单问题、要改同一批文件）。没打开或不认识的 AI 返回错误，写着能派给哪些。作者自己也能派（`POST /api/retainnote/conversations/:id/delegations`，只能在这台电脑上，「同时问几个 AI」用它）。
  - **MCP 怎么认出是哪个对话**：RetainNote 启动对话的 AI 时，给它的 MCP 的环境里放 `RETAINNOTE_CONVERSATION`（对话 id）和 `RETAINNOTE_DELEGATION_TOKEN`（这个对话专属的令牌：对话 id 的 HMAC，密钥每次启动服务器新生成，`delegation-access.mjs`）。MCP 调 `POST /api/retainnote/agent-delegation/tools`、`/agent-delegation/call`（令牌放在 `x-retainnote-delegation-token` 头里），服务器核对令牌是不是这个对话的、这个对话是不是正在做事、这一轮能不能委派：作者在桌面上发的（QQ、定时任务发起的不行），或者是子 AI 正在做派给它的任务。别的对话的令牌、不在做事的对话一律拒绝。
  - **互相指派的防护**：最多 2 层，第 2 层的子 AI 在给它的话里就被告知不能再派，真派了返回「已经是第 2 层」；子 AI 不能派回它上面那条链上的任何 AI（包括和它自己同一种的；照 open-vetta ADR-0141 的思路，切断会闭合成来回的那条边），也不能把派给它的任务原样转派；同一个 AI 还在做的任务，几乎一样的再派一次也拒绝（换一个 AI 交叉核对可以）。只读的发起者（「同时问」的子 AI、只读对话）派出去的一律只读；命令沙盒照旧继承。
  - **子 AI 拿到什么**：任务、作者或 AI 指定的父对话几条（不是全文）；在哪个文件夹、命令沙盒和父对话一样。要写文件只写自己的 `ai/delegations/<任务 id>/`（写在给它的话里）；只读的（作者「同时问」的一律只读）用 `RETAINNOTE_READ_ONLY=1` 跑、切到它的只读模式，要权限一律拒绝。
  - **上限**：每个对话同时 4 个、全部对话加起来 6 个、最多嵌套 2 层；每个子任务的 tokens（几轮用的，或者它现在的上下文）超过 40 万自动停下，说明原因。用付费 API 的 AI（Claude Code、pi 用的是填了 key 的服务）被 AI 委派时，每次先等作者在卡片上点「同意」。
  - 子 AI 用了多少（tokens、花费）随它的对话写回委派记录（`chats/delegations.json`），面板跟着 `/conversations/:id/delegations/events` 的事件更新。记录里还有 `parentAgentId`（派它的 AI）。
  - **出错和重试**：子 AI 的程序起得慢（第一次用 npx、uvx 下载编译的）时，任务还是「排队」、带 `phase: 'starting'`（启动中），最多等 10 分钟才算没起来（主对话启动不限时，委派不比它短太多）；子对话和主对话用一样的服务设置，没有另设更短的请求超时。失败的记录里 `errorKind` 说是哪一类：`start`（子对话没起来：程序不在、没登录或没 key、启动超时）、`model`（对话中模型服务出错：超时、太频繁、服务忙、额度用完，和 AI 面板 `troubles.ts` 用同一份判断 `packages/agents/trouble-kinds.mjs`）、`cancelled`、`limit`（token 上限）、`other`；`error` 是原话。失败、中断、取消的可以重试：`POST /api/retainnote/conversations/:id/delegations/:taskId/retry`（只在这台电脑上），同样的任务、AI、模型、只读开关、上下文，归在原来那一轮，新记录带 `retryOf`、旧记录带 `retriedBy`；重试同一个两次给回第一次的；并发、层数、付费先问、环的检查照常。`get_delegation_status` 的结果里也有 `errorKind`、`retryOf`、`retriedBy`。
- **代码**：`packages/agents/agent-sessions.mjs`；`packages/agents/delegation-manager.mjs`（链、只读继承、`errorKind`、`retry`）、`delegation-store.mjs`、`trouble-kinds.mjs`；`src/retainnote/server/ai/delegation-tools.mjs`（三个工具、给 AI 的说明 `DELEGATION_RULE`）、`delegation-access.mjs`（令牌）；`src/retainnote/server/ai/assemble.mjs`（`askFirst`、`allDone`、`delegationToolsFor`、`canDelegate`、MCP 的环境）；`src/retainnote/server/routes/conversations.mjs`、`agent-delegation.mjs`（重试、MCP 的委派工具）；`bin/retainnote-mcp.mjs`
- **测试**：`packages/agents/test/agent-sessions.test.mjs`；`packages/agents/test/delegation-manager.test.mjs`；`src/retainnote/server/ai/delegation-tools.test.mjs`；`src/retainnote/server/routes/agent-delegation.test.mjs`（真的 MCP 程序：令牌、错对话、不在做事、不能委派的一轮）；`src/retainnote/server/ai/assemble.test.mjs`；`tests/e2e/ai-delegations.spec.ts`（Claude 替身经 MCP 派给 pi 替身）

### 让 AI 帮你接入别的 AI
- **怎么用**：在桌面上的 AI 对话里让 pi 去目录里找、去接一个 AI（也可以是指定版本的 npm / uv 包）；它会在对话里请你批准，写明包名、版本、校验值、会不会把 RetainNote 的工具转给它。
- **代码**：`src/retainnote/server/ai/acp-agent-catalog.mjs`（`connect`）；`src/retainnote/server/ai/assemble.mjs`（`approve`）；`src/retainnote/server/ai/agent-settings.mjs`（`customAgentDistribution`）
- **测试**：`src/retainnote/server/ai/acp-agent-catalog.test.mjs`；`src/retainnote/server/ai/agent-settings.test.mjs`

## 选模型和思考强度

### 模型菜单
- **怎么用**：输入框下面显示当前模型（厂商图标和名字），点开（或 ⌘/）是模型列表，能搜索，标着用账号还是 key 付费。AI 自己的模型按厂商分组；加的服务按服务分组（见「每个对话用哪家服务」）。
  - 厂商按**模型的制造商**认，不按转发它的网关：`cloudflare-ai-gateway/Muse Spark` 是 Meta 的，`openrouter/meta-llama/…` 是 Meta 的，`opencode/…-free` 看后面的模型名（mimo 是小米、nemotron 是 NVIDIA）；模型名认不出时才看前面的网关（`cloudflare-ai-gateway/Beam` 归 Cloudflare），都认不出（Big Pickle、Ember 1）归「其他」，显示方块。图标是 lobe-icons 的（`ai/logos/logos.ts`，五十多家）。
  - 名字里带网关的（OpenCode 的 `cloudflare-ai-gateway/Muse Spark`），菜单里只写模型名，网关写在后面、灰一点、太长时先截它；网关就是它所在的那组时不写。服务里的模型后面灰字写着是哪家服务。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`；认厂商、模型名 `src/retainnote/ai/panel/model-vendors.ts`（`VENDORS`、`vendorOf`、`modelName`）；`src/retainnote/ai/panel/model-choice.ts`（`createModelChoice`）
- **测试**：`tests/ai-model-vendor.test.ts`；`tests/e2e/ai-panel.spec.ts`（「the model menu」「keys: Shift+Tab…⌘/ the model picker」）；`tests/e2e/opencode.spec.ts`（「its models in the menu by their makers」）；`tests/e2e/ai-services.spec.ts`

### 常用模型
- **怎么用**：模型旁边的星标设为常用，常用的排在菜单最前面；⌥⌘↑↓ 在常用的之间换。
- **代码**：`src/retainnote/ai/panel/model-choice.ts`（`FAVORITES_KEY`、`readFavorites`）；`src/retainnote/ai/panel/ModelMenu.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`（「a starred model is first in it」）

### 换模型或换 AI，接着同一个对话
- **怎么用**：在模型菜单里选另一家服务或另一个 AI，同一个对话由它接着说；新 AI 会拿到之前对话的要点。菜单底下「程序」也能换 AI。换的服务只算这个对话的（别的对话不变），也成了这个 AI 新对话默认用的那家；换到另一个 AI 时用那个 AI 上次用的那家。
- **代码**：`src/retainnote/server/routes/conversations.mjs`（`/conversations/:id/switch`）；`packages/agents/handoff.mjs`（`handoffOf`）
- **测试**：`tests/e2e/ai-panel.spec.ts`（「another service or AI goes on with the same conversation」）；`packages/agents/test/handoff.test.mjs`

### 思考强度
- **怎么用**：输入框下的几道横条表示 AI 想得多深，点开选「低、中、高……」，或按 Shift+Tab 轮换；只有 AI 提供这个选项时才有。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`（思考强度菜单）；`src/retainnote/ai/panel/model-choice.ts`（`levelName`）；`src/retainnote/server/ai/pi-agent.mjs`（pi 的 `thought_level`）
- **测试**：`tests/e2e/ai-panel.spec.ts`（「how hard it thinks, from the bars」「keys: Shift+Tab」）

### 权限模式
- **怎么用**：模型菜单底下「权限」选 AI 不问你就能做什么：每步都问、自动改文件（命令要问）、只做计划、自动（只问危险的）、全部允许等，名字随 AI 不同。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`（`OPTION_NAMES`、`FootMenu`）；`packages/agents/agent-session.mjs`（`configure`）
- **测试**：`tests/e2e/ai-panel.spec.ts`

### 记住上次的选择
- **怎么用**：上次用的 AI、给每个 AI 选的模型、思考强度、权限模式都记着，下一个和这个 AI 开的对话照样用；什么都没选过时用 pi 和它的默认。
- **代码**：`src/retainnote/ai/panel/panel-state.ts`（`chosenAgain`、`setOption`）；`src/retainnote/ai/panel/model-choice.ts`（`AGENT_KEY`、`OPTIONS_KEY`）
- **测试**：`tests/ai-panel-state.test.ts`（「another AI: … the choice kept」）

### RetainNote 自己的小活用便宜的模型
- **怎么用**：起标题、整理对话、要点、记忆建议、整理记忆、每天简报、论文推荐、AI 面板欢迎页的建议、数据库的 AI 列（见 [plugins.md](plugins.md)「AI 列」）这些 RetainNote 自己的小事，问「便宜的模型」。在「设置 › 自动帮你做」顶上的「便宜的模型」里选（「设置 › 通用 › AI」里也写着现在用的是哪个，点 → 过去）：
  - **自动**（默认）：给哪个 AI 加过 DeepSeek（有 key）就用 DeepSeek 的快模型（那家设了快速模型就用它），问它的 Anthropic 接口；没有就不做（从不用 Kimi）。
  - **指定服务和模型**：从加过的服务里说 Chat Completions 或 Anthropic 接口的那几家（和识别图片用的服务）里选一个，模型从建议里选或者自己填。说 Chat Completions 的问 `/chat/completions`（OpenAI 自己的用 `max_completion_tokens`、不传 temperature），只说 Anthropic 的问 `/v1/messages`。以前选的「Claude Code 的某家」「pi 的某家」还认得（它们搬进了「服务」）。
  - **AI 面板里的 AI**：DeepSeek（用 DeepSeek 账号，不用 key）、OpenCode（免费模型）、pi 或别的打开着的 AI，模型可选（点 ↻ 列出它的模型，要先启动它）。每次问都单独开一个一次性的 ACP 会话：只读（`RETAINNOTE_READ_ONLY`，有只读模式的切到 plan / read-only），不给 RetainNote 的 MCP 工具，客户端不给读写文件和终端，它要权限一律拒绝，在一个空的临时文件夹里（不读笔记的 AGENTS.md），不进对话列表、不写 chats/（用量照样记进「用量」）；问完就关，并为同一个 AI 再准备一个，90 秒内的下一次直接用它，省掉启动。超时照问的那件事给的时间，另加 60 秒启动。
  - 选了别家服务或面板里的 AI，选项下面写着「这些后台小活会把对话片段、笔记标题发给它」。「测试一下」问它一句很短的话，显示回答和用时。没有便宜的模型时这些事照旧不做。
- **代码**：`src/retainnote/server/ai/cheap-model.mjs`（`askCheap(settings, { system, content, maxTokens, timeout, json })`、`cheapReady`、`cheapServices`、`jsonOf`、`askModel`）；`src/retainnote/server/routes/cheap-model.mjs`（`/api/retainnote/cheap-model`、`/test`、`/agent-models`）；`packages/agents/inline-ai.mjs`（`once` 的 `model`、`cwd`、`keepWarm`，`models`）；`src/retainnote/shell/dialogs/CheapModelSettings.tsx`；`src/retainnote/server/ai/model-presets.json`（pi 各家的 `cheap`）
- **测试**：`src/retainnote/server/ai/cheap-model.test.mjs`；`tests/e2e/cheap-model.spec.ts`；`tests/e2e/settings.spec.ts`

## AI 能做什么、要先问你

### 做之前问你
- **怎么用**：AI 要运行命令、改文件时（看权限模式），对话里出现请求，选允许、总是允许、拒绝（有哪些选项由那个 AI 给）；不在电脑前时也能在 QQ 或 Telegram 里回「允许」「总是允许」「不要」。
- **代码**：`packages/agents/agent-session.mjs`（`#askLeave`、`answer`）；`src/retainnote/server/notify/assistant-messages.mjs`；`src/retainnote/ai/panel/AskingItems.tsx`
- **测试**：`tests/e2e/ai-panel.spec.ts`（「asks leave to run a command, runs it once allowed」「leave to change a file shows the change」）；`src/retainnote/server/notify/session-notices.test.mjs`

### pi 的 OS 命令沙盒
- **怎么用**：用 pi 时模型菜单底下有「新对话使用 OS 命令沙盒」开关（默认关）。打开后新的 pi 对话：命令只能在笔记文件夹里跑、不能联网、碰不到 RetainNote 的设置和程序文件；删文件夹、丢掉改动、kill、再开开发服务器这类命令先问你；文章的属性和整篇覆盖被挡住。关着时 pi 的命令和文件工具不受这些限制。
- **代码**：`src/retainnote/ai/panel/ModelMenu.tsx`；`src/retainnote/server/ai/bash-sandbox.mjs`（`sandboxedBash`）；`src/retainnote/server/ai/protected-files.mjs`；`src/retainnote/server/ai/pi-agent.mjs`（`tool_call`）；`packages/agents/risky-commands.mjs`（`riskOf`）
- **测试**：`src/retainnote/server/ai/bash-sandbox.test.mjs`；`src/retainnote/server/ai/pi-agent.test.mjs`（「unrestricted unless the OS sandbox was selected」）；`tests/ai-panel-state.test.ts`（「the OS shell sandbox choice is remembered」）；`packages/agents/test/risky-commands.test.mjs`

### 文章不会被 AI 改坏
- **怎么用**：沙盒里的 pi 用文件工具改文章时，正文照常改（改动给你接受或拒绝），但改属性、整篇覆盖、手写新页面会被拒绝并告诉它用 `update_page` / `create_page`；改坏了属性就放回原样。
- **代码**：`src/retainnote/server/ai/article-guard.mjs`（`articleGuard`）
- **测试**：`src/retainnote/server/ai/article-guard.test.mjs`

### AI 不推送 git
- **怎么用**：RetainNote 里的任何 AI 可以提交，推送一律推不出去，并说明「推送由作者自己做」。
- **代码**：`packages/agents/risky-commands.mjs`（`noPushEnv`）；`bin/git-remote-retainnote-ai-may-not-push`；`src/retainnote/server/ai/panel-conversations.mjs`
- **测试**：`packages/agents/test/risky-commands.test.mjs`

### pi 的子代理
- **怎么用**：pi 可以开子代理分头做事；子代理没人可问，所以沙盒对话里主 pi 要先问你的命令，子代理直接不做，并说明原因。
- **代码**：`src/retainnote/server/ai/pi-child.mjs`；`src/retainnote/server/ai/pi-child-guard.mjs`
- **测试**：`src/retainnote/server/ai/pi-child.test.mjs`；`tests/e2e/ai-subagents.spec.ts`

### 能力调用只在这台 Mac 上批准
- **怎么用**：AI 要用会改东西的 RetainNote 能力（接入 AI、把文件发到 QQ……）时，请求只能在这台 Mac 的 RetainNote 里批准，从别的设备不行。
- **代码**：`packages/agents/agent-session.mjs`（`retainnoteDesktopApproval`）；`src/retainnote/server/ai/assemble.mjs`（`approve`）；`src/retainnote/server/ai/capability-tools.mjs`
- **测试**：`src/retainnote/server/ai/pi-agent.test.mjs`（「binds approval and execution to its RetainNote session」）

### AI 改设置，能撤销
- **怎么用**：可以让 pi 改界面语言、外观、通知开关；改了会在「助手」里告诉你，能撤销，key 和服务地址它读不到。
- **代码**：`src/retainnote/server/capabilities/settings.mjs`（`createSettingsCapability`）
- **测试**：`src/retainnote/server/capabilities/settings.test.mjs`；`tests/e2e/ai-capability-settings.spec.ts`（要单独的 pi 测试环境才跑）

### 工具结果有大小限制
- **怎么用**：pi 的工具返回太长的文字（超过约 6 万字）只给它开头一段并说明不完整；图片要是真的 PNG/JPEG/GIF/WebP 且不超过 4 MB，否则不给。AI 不会被一个巨大的结果卡住。
- **代码**：`src/retainnote/server/ai/tool-result-policy.mjs`（`toolResult`、`toolTextResult`）
- **测试**：`src/retainnote/server/ai/tool-result-policy.test.mjs`

### AI 程序的运行环境检查
- **怎么用**：开对话前先看那个 AI 的程序在不在、要的 Node.js / uv 版本够不够；不够会在对话里出一条「Agent 运行环境检查」的提醒（仍会试着启动）。程序根本没装时，回答的位置会说明。
- **代码**：`packages/agents/acp-preflight.mjs`（`preflightAgent`）；`packages/agents/agent-session.mjs`
- **测试**：`packages/agents/test/acp-preflight.test.mjs`；`tests/e2e/ai-panel.spec.ts`（「an agent whose adapter is missing says so」）

### 能力授权与审计
- **怎么用**：「设置 › 插件 › 高级」里的「能力授权与审计」能看 AI 调用 RetainNote 能力的记录，按请求 ID 查；授权和撤销要在 RetainNote.app 主窗口里做。
- **代码**：`src/retainnote/shell/dialogs/CapabilityGovernance.tsx`；`src/retainnote/server/capabilities/registry.mjs`；`src/retainnote/server/capabilities/audit.mjs`；`src/retainnote/server/routes/capability-governance.mjs`
- **测试**：`src/retainnote/server/capabilities/governance.test.mjs`；`src/retainnote/server/capabilities/registry.test.mjs`

## 识别图片

### 设置 › AI › 识别图片
- **怎么用**：「设置 › AI」左栏底下的「识别图片」，选识别图片用的大模型：Claude，或 OpenAI 兼容接口（通义千问、DeepSeek、智谱、OpenRouter……），填模型、接口地址、key（Claude 还可填工作区 ID）。key 不填就用环境变量；要删掉保存的 key，填一个空格再保存。
- **代码**：`src/retainnote/shell/dialogs/AiSettings.tsx`；`src/retainnote/server/ai/ai-settings.mjs`；`src/retainnote/server/ai/model-presets.json`（`aiSettings`）
- **测试**：`tests/e2e/recognize.spec.ts`；`src/retainnote/server/ai/ai-vision.test.mjs`

### 图片的「识别…」
- **怎么用**：图片块菜单里「识别…」，选识别成公式、文字、表格等，大模型读出的东西放在图下面，你接受或拒绝。还没设好模型时，先打开「设置 › AI › 识别图片」，存好设置自己关掉，接着识别。
- **代码**：`src/retainnote/wiring/editor-ai.ts`（`recognizePicture`）；`src/retainnote/server/ai/ai-vision.mjs`（`askAboutImage`）；`src/retainnote/server/routes/ai.mjs`（`/recognize`、`/below-image`）
- **测试**：`tests/e2e/recognize.spec.ts`；`src/retainnote/server/ai/ai-vision.test.mjs`

## 给 AI 用的命令和 MCP

### 技能和虚拟文件树

- **设置 → 插件 → 技能 · Skills**　可新建，也可选择本地 `SKILL.md` 预览后保存。名称用小写字母开头，可含数字和短横线，最长 64 个字符，`catalog` 留给目录。导入会保留 Markdown 原文，尝试从简单的 `name` 和 `description` 填写表单。请核对内容，按需打开开关。仅保存文档，不导入脚本或伴随文件。
- **使用**　复制启用项的路径，在对话里请 AI 按该路径读取技能，例如「请按 `/skills/review-note` 检查当前笔记」。先列 `/skills` 或读 `/skills/catalog` 可发现已启用的技能。停用或删除后该路径立即下线。「高级」里还可以关闭整个 `skills` 能力包。技能文档不授予任何工具权限。
- **设置 → 插件 → MCP · 虚拟文件树**　可为每个兼容的外部 AI 开关 RetainNote 自带的 MCP 转发，新建连接时生效。现有会话不中断。pi 沿用内置工具。目录浏览器沿用控制树的只读视图，仅列名称和类型，可复制路径，不会自动取值或执行动作。此处不配置任意外部 MCP 服务，也不改写其他 AI 的配置。
- **本机存储**　设置文件旁的 `.retainnote-skills.json` 保存技能和修订号，`agents.mcpDisabled` 记录关闭转发的 AI。远程请求不能读写这些设置。带桌面审核的宿主需要主窗口令牌才能修改。
- **验证**　`tests/e2e/agent-tools.spec.ts`、`src/retainnote/server/capabilities/skills.test.mjs`、`src/retainnote/server/ai/assemble.test.mjs`。

### `retainnote` 命令
- **怎么用**：RetainNote 的终端里（AI 运行的命令里也是）直接有 `retainnote` 命令：看页面树、读、搜、新建、改、移动、拆分、合并、删除页面，发布前检查、发布、提交（不推送），读网页、网上搜索、剪藏，结果是 JSON。`retainnote help` 列出全部。
- **代码**：`bin/retainnote`；`bin/retainnote.mjs`；`src/retainnote/ops/operations.mjs`（`OPERATIONS`）；`src/retainnote/ops/retainnote-ops.mjs`；说明在 `docs/ai-tools.md`
- **测试**：`tests/retainnote-ops.test.ts`

### AI 查块的写法，预览说清画没画出来
- **怎么用**：让 AI 做分子、视频、提示块、能量图这类内容时，它先用 `block_guide`（`retainnote block-guide 分子`）查格式、参数和例子，不再翻 RetainNote 的源码，也不会放着自带的分子块不用、自己写查看器。写完用 `preview_page` 核对：分子几个原子、能不能画、错在第几行，哪个参数写错了，HTML 哪些在编辑器里显示成源码、哪些在博客上会去掉。要在浏览器里才能知道的，它会写明「要在页面里看」。自己装的插件带了说明也查得到。
- **代码**：`src/retainnote/server/articles/block-guide.mjs`（`blockGuide`、`optionProblems`）、`core-block-guides.mjs`、`html-shown.mjs`、`article-preview.mjs`；各插件的 `plugins/<名字>/guide.mjs`；`packages/science/parsers/molecule-check.ts`；怎样给块写说明见 `docs/ai-tools.md`
- **测试**：`src/retainnote/server/articles/block-guide.test.mjs`、`article-preview.test.mjs`

### AI 按块改正文、改表格一格
- **怎么用**：AI 不用重写整篇，也不用照抄原文去匹配：在某一节末尾加一段、换掉一块、改块里几个字、删一块，或者只改表格的一格，其余部分一个字节都不变。你同时在别处改了页面，也能找对地方；认不准就不改，让 AI 重新挑。会去掉子页面的块时，AI 要写明页面留着还是进回收站。改之前的版本照旧存进历史。
- **代码**：`packages/document/block-edits.ts`、`block-ids.ts`、`block-tree.ts`；`src/retainnote/ops/retainnote-ops.mjs`（`editBlocks`、`setCell`、`readBlocks`）；写法见 `docs/ai-tools.md`
- **测试**：`packages/document/test/block-edits.test.ts`、`tests/block-operations.test.ts`

### AI 把几块或一节移到另一页
- **怎么用**：让 AI 把一节、几块移到另一篇（`move_blocks`）：用到的脚注、图片和附件一起带走，重名的自动改名，子页面的块移过去时页面也挂过去。两页一起改好或都不改，中途断电下次打开接着做完。指向原页标题的链接（`#标题`）不会跟着改。
- **代码**：`packages/document/block-moves.ts`、`src/retainnote/server/articles/article-repository.mjs`（`moveBlocks`）
- **测试**：`tests/block-operations.test.ts`、`src/retainnote/server/articles/page-operations.test.mjs`

### AI 找附件、读附件
- **怎么用**：对 AI 说「帮我把里面的分子可视化」就行。它一开始就知道打开的页面（和 @ 提到的页面）有哪些附件，能直接读 Excel、CSV、PDF、Word、日志和分子文件，不用在硬盘上搜，也不用你点允许。也能按文件名或内容在所有页面的附件里找。附件只读，不改。
- **限制**：表格文件最大 25 MB；读 PDF 要本机有 `pdftotext`；图片只告诉 AI 尺寸和位置。
- **代码**：`src/retainnote/server/articles/page-files.mjs`（`PageFiles`）、`attached-names.mjs`（`filesSaid`）；`src/retainnote/server/articles/article-files-text.mjs`（`lines`）；`packages/office/sheet-values.ts`；`src/retainnote/ops/operations.mjs`（`list_files`、`search_files`、`read_page_file`）；写法见 `docs/ai-tools.md`
- **测试**：`tests/page-files.test.ts`；`src/retainnote/server/ai/conversation-workspace-routes.test.mjs`；`src/retainnote/server/ai/retainnote-agents.test.mjs`

### AI 恢复历史版本、复制页面
- **怎么用**：让 AI「把这页恢复成昨天的样子」或「照这页再做一份」。恢复只换正文，标题、位置、草稿状态和数据库里的值不变；恢复前的版本先存进历史，随时能退回来。复制和菜单里的「复制一份」一样：文件一起复制，新页是草稿，不带子页面；可以指定标题和放在哪页下面。
- **代码**：`src/retainnote/ops/retainnote-ops.mjs`（`restoreHistory`、`duplicatePage`）；`src/retainnote/server/articles/article-repository.mjs`（`duplicate`）；`src/retainnote/server/articles/article-history.mjs`
- **测试**：`tests/restore-duplicate.test.ts`

### Windows 命令输出、搜索和控制树

- Windows 启动器使用 UTF-8，中文和表情在 JSON 中直接显示。只能读 ASCII 的旧管道可设 `RETAINNOTE_CLI_ASCII=1`。PowerShell 默认简短报错，脚本用 `retainnote --json-errors <命令>` 读取结构化错误。直接调用 Node 并重定向时仍默认返回 JSON，`--text-errors` 可以改用文字。
- `search-pages` 的 `matchedIn` 列出命中位置，含 `title`、`slug` 或 `body`。仅标题命中时 `matches` 为空，因为它只列正文行。
- 控制树目录先用 `control_list` 列出子项。状态用 `control_read` 读路径，动作按返回的 ID 调用 `control_invoke`。把目录当作状态或操作会收到 `control-directory`。
- 助手检查已保存的对话。确认对话不存在时解绑旧引用，打开助手时再创建。读取失败保留原关联。
- 笔记目录未启用 Git 时，`git-status` 提示可用 `list-history`。软件不会自行初始化仓库。

### MCP 服务
- **怎么用**：同一套操作也是一个 MCP 服务，Claude Code 等支持 MCP 的工具在外面也能登记它来改笔记；另有 `notes.create/search/get/update` 和 `note://` 资源。每个工具标明只读还是会改东西；`add_file` 放附件，`page_changes` 看一页改了什么，`search_pages` 能按上级、标签、时间筛选。和 Notion MCP 的逐项对照见 [notion-gaps.md](../notion-gaps.md)。
- **代码**：`bin/retainnote-mcp.mjs`；`src/retainnote/ops/operations.mjs`（`hintsOf`）
- **测试**：`tests/mcp-notion.test.ts`
- **测试**：`tests/retainnote-ops.test.ts`

### AI 浏览页面树
- **怎么用**：`page_tree` 或 `retainnote page-tree` 显示修改时间、子页数、上级和区分同名页的显示标题。无标题数据库显示日期标签。可在同级按修改时间或反链页面数排序，也可只展开指定层数和省略空分支。
- **代码**：`src/retainnote/ops/page-tree.mjs`；`src/retainnote/server/articles/article-repository.mjs`（`referenceCounts`）
- **测试**：`tests/retainnote-ops.test.ts`

### 面板里的 Claude Code、Codex 自动拿到 RetainNote 的工具
- PowerShell 中可通过管道传入正文，用 `--body "@正文.md"` 或 `--edits "@改动.json"` 读取 UTF-8 文件。更新已有笔记时空白管道会被拒绝，明确清空用 `--body=`。
- **怎么用**：支持 MCP 的 ACP 会话新建或恢复时自动拿到笔记搜索、列表、读取、读数据库（`read_database`）、待看列表（`list_pending_review`：哪些页 AI 改过、作者还没看过）和只读控制树工具，以及凭这个对话的令牌用的委派工具和定时工具（`set_timer`、`watch_page`、`list_timers`、`cancel_timer`）。也能直接写笔记、改数据库：按对话的权限模式，该问的先弹「允许 / 不要」，点「总是允许」后这个对话里不再问；删除、换掉整篇这类每次都问（「全部允许」除外）。发布和提交仍用 `retainnote` 命令。`read_page` 加 `lines: true` 带行号，注明出处不用自己数。`check_widgets` 按代码块写的 `height`、`fixed-height`、`width` 开框，和文章里一样大。随消息附上的文章会提供标题、slug 和文件路径。
- **代码**：`src/retainnote/server/ai/assemble.mjs`（`mcpServersOf`）；`bin/retainnote-mcp.mjs`（`RETAINNOTE_MCP_PANEL_READ_ONLY`）；`src/retainnote/server/ai/note-tools.mjs`、`src/retainnote/server/routes/note-tools.mjs`（写笔记前问不问）；`src/retainnote/server/routes/control-tree.mjs`
- **测试**：`src/retainnote/server/ai/assemble.test.mjs`；`src/retainnote/server/ai/note-tools.test.mjs`；`tests/retainnote-ops.test.ts`

### pi 直接用 RetainNote 的操作
- **怎么用**：pi 不用跑命令，页面操作就是它自己的工具，还能用 `show_picture` 把图片放进对话、用 RetainNote 的能力（读设置、查后台任务进度等）。它也知道你正打开哪篇、选中了哪几行。
- **代码**：`src/retainnote/server/ai/pi-agent.mjs`（`retainnoteTools`、`RETAINNOTE_TOOLS_SAID`）；`src/retainnote/server/ai/capability-tools.mjs`；`src/retainnote/server/capabilities/runtime-status.mjs`
- **测试**：`src/retainnote/server/ai/pi-agent.test.mjs`

### 笔记 API 的重试安全和审计
- **怎么用**：`notes.create`、`notes.update` 要带幂等 key，重试同一请求不会建出两篇；每次成功、失败记进笔记缓存里的审计日志（不记正文和标题）。
- **代码**：`src/retainnote/ops/idempotency-ledger.mjs`；`src/retainnote/ops/mcp-audit.mjs`；`bin/retainnote-mcp.mjs`
- **测试**：`src/retainnote/ops/idempotency-ledger.test.mjs`；`src/retainnote/ops/mcp-audit.test.mjs`

### AI 预览页面里的文献和公式
- **怎么用**：用 `preview_page`、`retainnote preview-page` 或控制树的 `/pages/preview-page` 逐块看页面。能看到文献实际显示的编号，以及每个块的 KaTeX 和公式标签诊断。长文继续按行查看时，编号、公式标签和宏按整篇文章处理。
- **代码**：`src/retainnote/server/articles/article-preview.mjs`；`packages/markdown/plugins/remark-citations.mjs`
- **测试**：`src/retainnote/server/articles/article-preview.test.mjs`

### AI 读、改数据库
- **怎么用**：AI 用 `read_database` 读一个数据库：列（名字、类型、选项）、视图、各行的值；可以按视图读，也可以临时给条件（`where`，要「或」写条件组）、排序、找字，大的一次读一部分。`set_row_props` 改一行或几行（同一个数据库，最多 100 行）的值，也能改一行的标题：每个值先按列的类型检查（数字、日期 YYYY-MM-DD、勾选……），有一个不对就一行都不改并说原因；单选、多选写了还没有的选项，就加成那一列的选项。`edit_database` 按顺序做几步：加列、改列名（视图里的筛选、排序、分组和各行的值跟着改）、删列、改类型、加选项、加视图、改视图、删视图、改数据库的名字、加一行、删一行（进回收站）；有一步不行就全部不改，说是第几步、为什么。视图能设名字、类型（表格、看板、画廊、日历、列表）、筛选、排序、分组、显示哪些列、换行、列宽、底部的计算、打开方式和画廊的卡片；筛选的值也先检查（数字、日期、已有的选项），最后一个视图不能删，设置里不认识的字段原样保留。把一行或几行移到另一个数据库用 `move_page`，和在界面里移一样：同名的列带着值，没有的列值留在页面里并告诉 AI 是哪几列。写法和作者在表格里改一样（`Databases` 的 `setValues`、`setConfig`、`changeColumns`、`addRow`），改之前的版本存进历史；RetainNote 里开着的数据库跟着重读。pi 直接有这三个工具；面板里的 Claude Code、Codex 经 MCP 有 `read_database`，改用 `retainnote set-row-props`、`retainnote edit-database`、`retainnote move-page`。借鉴 Ramet 的 `read_collection`、`set_props`、`edit_collection`。
- **代码**：`src/retainnote/server/articles/database-tools.mjs`（`pickedRows`、`checkedValue`、`plannedEdits`、`viewWith`）；`src/retainnote/server/articles/databases.mjs`（`movePage`、`movePages`）；`packages/database/config.ts`（`unknownIn`）；`src/retainnote/ops/retainnote-ops.mjs`（`readDatabase`、`setRowProps`、`editDatabase`、`movePage`）；`src/retainnote/ops/operations.mjs`；`src/retainnote/editor/database/database-changes.ts`、`src/retainnote/wiring/disk-changes.ts`、`src/retainnote/editor/database/DatabaseLinked.tsx`（开着的数据库重读）
- **测试**：`src/retainnote/server/articles/database-tools.test.mjs`；`packages/database/test/config.test.ts`；`tests/database-changes.test.ts`；`tests/e2e/database-block.spec.ts`（「an AI’s set_row_props and edit_database」）；`src/retainnote/server/routes/agent-delegation.test.mjs`

### AI 给自己设定时、盯着页面
- **怎么用**：对话里的 AI 用 `set_timer` 给自己设一个定时：过多少分钟、某个时间一次，或每天、每周、每隔几小时；到点时 RetainNote 在设它的那个对话里发一条「[定时提醒] …」叫它接着做（对话正忙就等它做完，最多半小时）。`watch_page` 盯着一页（默认连下面的页面，比如数据库的各行）：有改动、停手几分钟后在对话里发「[页面有改动] …」，写着哪些页面改了；这个对话自己做事时改的不算。`list_timers` 列出、`cancel_timer` 取消（只能动自己对话的）。它们都在「对话记录 › 定时任务」里，标着「AI 自己设的」，能立即运行、暂停、删除、打开那个对话；结果和别的定时任务一样告诉你（没新东西的 `[quiet]` 不打扰）。防止停不下来：一个对话同时最多 5 个没到点的定时、盯 5 处，所有对话加起来 40 个，一个对话一天最多设 20 个；最早 1 分钟后、最远 90 天，重复的最多每小时一次；只读的对话、委派出去的子 AI 不能设；设它的对话删了，定时停用。pi 直接有这些工具，面板里的 Claude Code、Codex 经 RetainNote 的 MCP（和委派工具一样凭这个对话的令牌，只在它做事时能用）。借鉴 Ramet 的 `set_timer`、`watch_page`。
- **代码**：`src/retainnote/server/ai/timer-tools.mjs`（`createTimerTools`、`timerRule`、`TIMER_LIMITS`）；`src/retainnote/server/ai/automations.mjs`（`create` 的 `timer`、`noted`）；`src/retainnote/server/ai/schedule.mjs`（`once`、`watch`）；`src/retainnote/server/ai/automation-dispatch.mjs`（`timerDispatch`、`timerPrompt`）；`src/retainnote/server/ai/assemble.mjs`（`timerToolsFor`、`pagesChanged`）；`src/plugins/retainnote-dev.mjs`（页面改动告诉盯着的）；`src/retainnote/shell/dialogs/AutomationsDialog.tsx`
- **测试**：`src/retainnote/server/ai/timer-tools.test.mjs`；`src/retainnote/server/routes/agent-delegation.test.mjs`（「an AI’s own timers by the MCP」）；`src/retainnote/server/ai/assemble.test.mjs`；`tests/e2e/automations.spec.ts`（「an AI’s own timer and watched page」）

### AI 主动告诉你、读别的对话
- **怎么用**：AI 用 `retainnote tell`（`tell_author`）把一件事放进 RetainNote 的「助手」，你不在电脑前时发到 QQ 或 Telegram；用 `read_conversation` 读另一个 AI 对话最近几轮。
- **代码**：`src/retainnote/ops/operations.mjs`（`tell_author`、`read_conversation`）
- **测试**：`tests/e2e/reach.spec.ts`（「an AI tells the author」）；`tests/retainnote-ops.test.ts`

### 按词找笔记段落
- **怎么用**：AI 用 `search_passages` 搜笔记段落，可限定在一个页面及其子树。查询「一次性找全」时会滤掉只包含「一次性」的段落。面板里的 AI 也能通过只读 MCP 使用 `search_passages` 和 `backlinks`。
- **代码**：`src/retainnote/server/articles/passage-search.mjs`（`searchPassages`）
- **测试**：`src/retainnote/server/articles/passage-search.test.mjs`、`tests/retainnote-ops.test.ts`

### 读网页和搜索
- **怎么用**：AI 能读一个网页（转成 Markdown，分段给）、网上搜索（开源项目先搜 GitHub，其余 DuckDuckGo）、把网页剪藏成草稿页；不读本机和内网地址。
- **代码**：`src/retainnote/ops/operations.mjs`（`web_fetch`、`web_search`、`clip_url`）；`src/retainnote/server/capabilities/browser.mjs`
- **测试**：`tests/retainnote-ops.test.ts`；`tests/e2e/web-clip.spec.ts`；`src/retainnote/server/capabilities/browser.test.mjs`

## 对话怎么存、怎么接着做

### 对话存在 chats/ 里
- **怎么用**：AI 面板的每段对话存在笔记文件夹旁边的 `chats/<id>/`：全部记录一份，再写一份能当页面打开的 `index.md`；重开 RetainNote 还在，从列表删掉时文件夹也删。
- **代码**：`packages/agents/chat-store.mjs`（`ChatStore`）；`packages/agents/session-record.mjs`；`src/retainnote/server/ai/retainnote-agents.mjs`（`retainnoteChatPage`）
- **测试**：`tests/e2e/ai-panel.spec.ts`（「a conversation is kept in chats/ as a page」）；`packages/agents/test/chat-store.test.mjs`

### 以前的对话接着说
- **怎么用**：打开一段以前的对话直接接着说，它的 AI 自动重新启动；pi 接回它自己的会话，接不上就把要点交给新的会话。
- **代码**：`packages/agents/agent-sessions.mjs`（`wake`、`find`）；`src/retainnote/server/ai/pi-agent.mjs`
- **测试**：`packages/agents/test/agent-sessions.test.mjs`；`src/retainnote/server/ai/pi-agent.test.mjs`（「gone on with after a restart」）

### 额度用完，到点接着做
- **怎么用**：AI 的额度用完了，输入框上面说什么时候恢复；勾着「到点自动接着做」就在恢复时接着做，不勾就不做；也可以「换个模型」。
- **代码**：`src/retainnote/ai/panel/Docks.tsx`；`packages/agents/usage-limits.mjs`（`usageLimitOf`、`dueToGoOn`）；`packages/agents/agent-sessions.mjs`（`#limitChanged`）
- **测试**：`tests/e2e/ai-panel-keep-work.spec.ts`；`packages/agents/test/agent-sessions.test.mjs`

### 闲着的 AI 程序自动停掉
- **怎么用**：一段对话一阵子没说话，它的 AI 程序会停掉省内存，再说话时自动重新启动；还有后台程序在跑的留着（最多 4 小时）。
- **代码**：`packages/agents/agent-sessions.mjs`（`IDLE_SLEEP`、`BACKGROUND_KEEP`）；`packages/agents/background-work.mjs`（`leftRunning`）
- **测试**：`packages/agents/test/agent-sessions.test.mjs`

### 导入其他 AI 的对话
- **怎么用**：AI 面板菜单里「导入其他 AI 的对话」，列出这台电脑上 Claude Code、Codex、pi、OpenCode 的会话，按项目分组；勾上的导进来，能看也能接着说，再导不会重复。
- **代码**：`src/retainnote/shell/dialogs/ImportChatsDialog.tsx`；`packages/agents/session-import.mjs`；`packages/agents/session-importers.mjs`
- **测试**：`tests/e2e/import-chats.spec.ts`；`packages/agents/test/session-import.test.mjs`；`src/retainnote/server/ai/session-import.test.mjs`

## 设置 › AI 底下的其他几项，和「自动帮你做」

### 用量
- **按对话文件夹**　在「设置 → AI → 用量」按文件夹查看对话数、轮次、用量和费用。每条记录只计入一个文件夹。子文件夹显示完整路径，独立统计。移动对话后，历史记录随对话归入新文件夹。找不到归属的记录计入「未分类」。不同币种分开显示。
- **怎么用**：「设置 › AI」左栏底下的「用量」看所有对话一共用了多少：轮数、tokens、花费，按模型、按 AI 分；只算 AI 自己报的。范围 7 天、30 天、90 天、全部，都是整天、今天算最后一天（2026-12-07 起；以前 7 天是到现在为止的 7×24 小时）。右上角选图里算什么（Tokens、轮、花费；花费按用得最多的那种货币算，一般是美元），旁边「导出」。
  - **趋势**（2026-12-07 起，照 Kettu 的用量页搬来）：按 AI 或按模型叠起来的柱子，每根一小时、一天、一周或一个月（7 天内能按小时，按小时时有「现在」那条线、还没到的小时空着；默认 92 天内按天、两年内按周）。图例写每个 AI / 模型这段时间一共多少，点一下藏起它（至少留一个）；虚线是有用量的那些柱子的平均；按天时周末底色浅一点。悬停或聚焦后用方向键看每根柱子：每个 AI / 模型多少、合计。颜色跟着 AI / 模型走（按它们有史以来的 tokens 排，换范围、换算法颜色不变），8 种以上的并成「其他」（灰色）。手写的 SVG，没用图表库。
  - **一天里什么时候用**：这段时间按一天里的小时分的柱子，最多的那个小时是蓝色，最多的连续 9 小时底下一块浅灰，下面写最多、最少的小时。替代了以前「周几 × 几点」的格子（周几在下面「这一年」里看）。
  - **这一年**：近 53 周每天一格（GitHub 那样），颜色按有用量的那些天的四分位分深浅；所选范围以外的日子是灰色的同一档；今天框起来。下面：用过的天、平均每天（按用过的天）、连着用了几天（今天还没用不算断）、最长连续、用得最多的星期几。
  - **导出**：CSV（表格：合计、每个模型、每个 AI、每个时段一行，每种货币一列花费；防公式注入）或 JSON（再加一天 24 小时的分布），浏览器下载到「下载」文件夹。
- **代码**：`src/retainnote/shell/dialogs/UsageSettings.tsx`；`src/retainnote/shell/dialogs/usage/`（`model.ts` 分桶、连续天数等纯计算，`Trend.tsx`、`Activity.tsx`、`TimeOfDay.tsx`、`chart.tsx` 悬停框，`export.ts`，`usage.css`）；颜色在 `src/retainnote/design.css`（`--retainnote-series-*`、`--retainnote-heat-*`）；`src/retainnote/server/ai/ai-usage.mjs`（`query` 一段时间的合计，`series` 按服务器本地的小时、AI、模型分好的全部用量：`/api/retainnote/ai/usage/series`）；`packages/agents/usage-meter.mjs`
- **测试**：`tests/e2e/ai-usage-charts.spec.ts`（写进测试服务器自己的 `.retainnote-cache/ai-usage.jsonl`）；`tests/e2e/ai-panel.spec.ts`（「设置 › AI › 用量」）；`tests/usage-charts.test.ts`；`src/retainnote/server/ai/ai-usage.test.mjs`；`packages/agents/test/usage-meter.test.mjs`

### 按意思搜
- **怎么用**：「设置 › AI」左栏底下的「按意思搜」：向量模型和索引。普通语义搜索默认查笔记和资料库；AI 对话仍建立索引，但 Agent 需要明确指定 `chat` 才会检索。
- **代码**：`src/retainnote/shell/dialogs/SemanticSettings.tsx`
- **测试**：`tests/e2e/semantic-search.spec.ts`

### 自动帮你做：记忆、对话整理、每天简报、论文推荐
- **怎么用**：「设置 › 自动帮你做」：RetainNote 用便宜的模型替你做的事。顶上是「便宜的模型」（见上面「RetainNote 自己的小活用便宜的模型」）：现在用的是哪个、「测试一下」、用哪个（自动、指定服务和模型、AI 面板里的 AI）；自动又没有 DeepSeek key 时给「去填 key」。下面是记忆的三个开关（让 AI 记东西、对话后问要不要记住偏好、每天夜里整理）和「管理记忆…」（打开单独的记忆窗口：看、改、撤销、整理的建议）、对话整理（自动起标题、归文件夹、归档）、每天简报和论文推荐（arXiv）。
- **代码**：`src/retainnote/shell/dialogs/MemorySwitches.tsx`；`src/retainnote/shell/dialogs/MemorySettings.tsx`（记忆窗口）；`src/retainnote/shell/dialogs/BriefSettings.tsx`；`src/retainnote/shell/dialogs/ChatTidySettings.tsx`；`src/retainnote/shell/dialogs/SettingsDialog.tsx`（`AutoPage`）；`src/retainnote/shell/dialogs/CheapModelSettings.tsx`
- **测试**：`tests/e2e/memory.spec.ts`；`tests/e2e/brief.spec.ts`；`tests/e2e/chat-tidy.spec.ts`；`tests/e2e/settings.spec.ts`；`tests/e2e/cheap-model.spec.ts`

### AI 每天试用
- **怎么用**：「设置 › 自动帮你做 › AI 每天试用」，默认关。打开后每天到点（默认 03:30，电脑睡着就等醒来后补一次）让 AI 做 3 件常见的事（整理文献、画反应路径、改数据库、读 Excel 附件、显示分子、移动一节……共 8 件轮着来），也可以点「现在试用一次」。有问题的那件再做一遍，两遍都出现的才写进报告，同类的合并，一天最多 3 条，以前报过的只提一句。报告在这里看。
  - **不碰你的笔记**：每件事在系统临时文件夹里新建一个编好的笔记本，做完就删；AI 不能运行命令、不能读写笔记本以外的文件，也用不了发布、联网、代码仓库和「告诉作者」。它试过的会记成「绕路」。
  - **不上传**：报告和原始记录只存在本机 `.retainnote-cache/ai-trial/`（`<日期>.md`、`<日期>.json`），留最近 60 份。题目内容会发给你选的模型服务。
  - **用量**：用「便宜的模型」，要是一个填了 key 的服务（面板里的 AI 不行）。每件事最多 30 次调用、5 分钟、50 万 tokens；一天超过 150 万 tokens 就不再开始新的（含重复读的缓存）。
  - 报告里的问题不一定是软件的错，也可能是模型弱；报告写着用的是哪个模型。
- **代码**：`src/retainnote/server/ai/trial/`（`trial-tasks.mjs` 题目和检查，`trial-child.mjs` 单独进程里做一件（入口 `bin/retainnote-trial.mjs`），`trial-run.mjs` 启动它，`trial-report.mjs` 判断和报告）；`src/retainnote/server/notify/daily-trial.mjs`（每天一次、存报告）；`src/retainnote/server/routes/reach.mjs`（`/api/retainnote/trial`）；`src/retainnote/shell/dialogs/TrialSettings.tsx`
- **测试**：`src/retainnote/server/ai/trial/trial-run.test.mjs`；`src/retainnote/server/notify/daily-trial.test.mjs`；`tests/e2e/ai-trial.spec.ts`

### 独立运行「帮我留意」

- **怎么用**：配置希望持续关注的主题，运行独立进程。发现值得看的新资料时，连同可尝试的下一步发到 QQ 私聊。[配置与部署](../interest-worker.md)
- **代码**：`bin/retainnote-interest-worker.mjs`、`src/retainnote/server/notify/interest-worker.mjs`
- **测试**：`src/retainnote/server/notify/interest-worker.test.mjs`

## 半成品

- **OpenCode Provider 状态**：服务器能读 OpenCode 已连的服务（`src/retainnote/server/ai/opencode-credentials.mjs`、`/opencode/providers`，测试 `src/retainnote/server/ai/opencode-credentials.test.mjs`），但界面里还没有地方显示它。
- **限时授权**：「能力授权与审计」里能给能力限时授权、撤销（`CapabilityRegistry.grant`），但现在没有哪项能力要这种授权，列表是「暂无支持限时授权的能力」。
- **自定义 ACP 包**：指定版本的 npm / uv 包只能让 AI 去登记（要你批准），「接入更多 AI」里没有手填的入口。
- **AI 改设置的浏览器测试**：`tests/e2e/ai-capability-settings.spec.ts` 默认跳过，要单独的 pi 测试环境（`E2E_RUNTIME_CONTROLS=1`）才跑。
