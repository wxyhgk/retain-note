# 开发和测试

## 目录

```text
AGENTS.md             给 AI 的总说明（改代码的规矩）
apps/                 RetainNote 自带的小程序（代码库、图片库、能量单位换算、Gaussian 输入生成）：每个一个文件夹（app.json + app.html）；
                      作者自己的在笔记文件夹的 apps/，同名的用作者的（见 .agents/skills/retainnote-mini-apps）
.agents/skills/retainnote-mini-apps/   小程序怎么写（给 AI 的技能；笔记文件夹里也放一份，AI 在那里干活时读）
.agents/skills/     改代码时用的技能，动手前先读对应的那份：
                      retainnote-perf-method（怎么量快慢、证明变快）、retainnote-streaming-ui（AI 回答和长对话不卡）、
                      retainnote-backend-speed（存盘、搜索、推送、内存）、retainnote-package-size（安装包、依赖、启动）
src/
  articles/           文章的属性规则、页面树（parent、order）等
  retainnote/             RetainNote 的前端；main.ts 造出各部分，plugins.ts、plugin-ui.ts 接插件
    wiring/           各项功能怎么用这些部分：页面操作、编辑器里的 AI、AI 问答、资料库、文献库、插件、全局快捷键、
                      页面的文件（打开、预览、历史版本）、模板、独立窗口、⌘K 的 `>` 命令、磁盘上的改动、按意思搜的索引进度；
                      main.ts 只造出各部分、把它们交给这里，新功能的做法写在这里，不写进 main.ts
    shell/            外壳（左栏、顶栏、右栏的标签），React 画的（见下面「RetainNote 的外壳」）
      dialogs/        弹窗和 ⌘K 搜索框；ask.ts 是别处打开它们用的
    ui/ lib/          shadcn/ui 的组件和 cn()，外壳用
    windows/          独立窗口（显示方式 › 新窗口）：页面 /retainnote/window 和它与 RetainNote 主窗口之间的 BroadcastChannel
    editor/           编辑器（Milkdown）和它的块
    pages/            页面：页面树、页面操作、全部文章、页头属性、反链、目录、审阅条、合并冲突（磁盘上改了同一块时选哪一版）、页面快照
    ai/               AI 面板、AI 回答的显示、模型选择、编辑器里的 AI
    files/            文章的文件、资料库、文件面板（panel/、drive/，两者共用的改名框、拖放、状态行在 shared/）
    panels/           右栏、终端、后台任务、小程序
    common/           提示条、右键菜单、时间、磁盘上的改动；存在浏览器里的设置（kept.ts）、跟人走（各台设备一样、存在服务器上）的设置（shared-prefs.ts，对话的草稿 chat-drafts.ts）、悬浮框的拖动和缩放（floating-box.ts）、「显示方式」菜单（layout-menu.ts）
    state/            打开的文章：保存、自动保存、审阅、和磁盘上的改动合并（三方合并在 packages/document/three-way-merge.ts）
    collab/           实时协同（试验）：一页和服务器上共用的文档连着（live-page.ts），见下面「实时协同」
    api/              和后端说话：按领域分（http.ts 是请求和出错，events.ts 跟随服务器的事件，其余的和 server/routes/ 大致一一对应）；client.ts 把它们全部转出，给还没改引用的代码
    server/           本机后端，开发版和生产版共用
      core/           dependencies.mjs 校验依赖与排序，modules.mjs 持有服务和监听器，kernel.mjs 负责请求分发与模块交接
      modules/        index.mjs 汇总模块，每个模块声明安装输入、公开服务和路由依赖
      routes/         HTTP 接口按业务分组，index.mjs 定义接口使用的服务类型，router.mjs 统一检查请求
      articles/       文章：读写、文件、发布前检查（markdown-pipeline.mjs：和博客一样的 Markdown 插件）、git、历史版本、文献库、磁盘监视、全文索引（text-index.mjs）和按词找段落（passage-search.mjs）
      files/ drive/   文章的文件（含回收站）；资料库和它的全文
      ai/             RetainNote 里的 pi（pi-agent.mjs，交给 @blog/agents 的对话用）、交给 @blog/agents 的 RetainNote 约定（retainnote-agents.mjs：告诉 AI 的话、对话页面的格式、推送 helper）、面板里有哪些 AI（agent-settings.mjs）和 AI 设置、识图、定时任务（automations.mjs：到时间把一段话发给 AI，存在 chats/automations.json）；对话本身在 packages/agents；ai/assemble.mjs 组装这些
      notify/         消息、主动通知、助手、QQ、Telegram、每天简报、论文推荐；notify/assemble.mjs 组装，modules/ai.mjs 把它交给 ai/assemble.mjs 的 `notices`（形状 `Notices` 由 ai 定）：notify 可以用 ai 的模块，ai 不 import notify
      tasks/ apps/    后台任务和 PDF 识别；小程序
      web/            读网页：剪藏网页（文章转成 Markdown）、给 AI 的 web_fetch / web_search、AI 面板里单独发一个链接时先读好；不读本机和内网的地址
      semantic/       按意思搜：笔记、资料库的文字和 AI 对话按标题切段（chunker.mjs）、交给向量模型（OpenAI 兼容的 /embeddings）、存进笔记文件夹的 .retainnote-cache/semantic-index.sqlite（node:sqlite），改了只重算变了的段；普通搜索默认只查笔记和资料库，Agent 明确指定 chat 才查对话；测试用 fake-embeddings.mjs，不调真的服务
      system/         终端、在 Finder 中显示、选文件夹
      collab/         实时协同：每页一份 Yjs 文档（Hocuspocus），先追加 .updates 增量日志，再压成 .yjs 快照；都存在笔记文件夹的 .retainnote-cache/collab/
    ops/              给大模型用的页面操作（见 docs/ai-tools.md）
  retainnote/serve.mjs         RetainNote 自己的服务器（Vite）：页面在 retainnote/page/（render.tsx 画出 /retainnote、/retainnote/window）
  plugins/retainnote-dev.mjs   Vite 适配器，连接开发服务器与后端模块
  retainnote/production-serve.mjs  桌面版的 HTTP 服务，直接加载同一套后端模块
packages/             博客和 RetainNote 共用的包（各有 README）
  markdown/           一篇笔记怎么写：构建、发布前检查、编辑器共用的规则
  science/            化学结构
  math/               公式：KaTeX 选项、编号、长公式断行、宏、博客画公式的插件
  compute/            ```job 计算块（xtb、CREST）
  office/             在网页里看 Word、PowerPoint、Excel
  kernel/             插件内核
  i18n/               RetainNote 的多语言：t('中文原文')，各语言的翻译表在 locales/
  ui/                 共用的页面部件
  icons/              图标：全部自己画，React 组件、字符串、SVG 文件；npm run icons:pack 打成图标包
  agent-protocol/     AI 面板里一段对话的数据类型（服务器和页面共用，只有类型）
  answer-text/        AI 回答的文字：改字的规则表（带版本）、边收边切块、面板画的块、回答折叠、认路径和文章（服务器和页面共用，不碰 DOM）
  agents/             服务器上的 AI 对话：AI 面板的会话（ACP）、对话存进 chats/、每一轮的快照、交接、编辑器里的 AI、问问
plugins/              插件：计算任务、分子、书签……（见 plugins/README.md）
bin/                  retainnote 命令和 MCP 服务
tools/retainnote-terminal/    RetainNote 终端的后台程序（Rust）
tools/retainnote-app/         RetainNote 的 Mac 应用（Rust、Tauri）：起服务器、开窗口；网页里的 alert/confirm/prompt 由它显示成系统对话框
tools/retainnote-ipad/        RetainNote 的 iPad App（SwiftUI，Xcode 打开 RetainNote.swiftpm）：扫码配对，打开 Mac 上的 RetainNote（见它的 README）
third_party/milkdown/     编辑器 Milkdown 的 fork（git submodule）
third_party/kettu/        Kettu 桌面 Agent 源码，仅供对照，按需拉取（见 docs/plans/kettu-reuse.md）
tests/                单元测试（tests/fixtures/articles 是它们用的示例文章）；tests/e2e/ 浏览器测试
```

## 代码和笔记分开

这个仓库只有代码。笔记（文章 `blog/`、作者的小程序 `apps/`、`chats/`、`repos/`、页面模板 `templates/`、回收站、`.retainnote-settings.json`、`.retainnote-jobs.json`、给 AI 的写作约定和技能）在笔记文件夹里，位置由 `src/retainnote/server/notes-root.mjs` 决定：环境变量 `RETAINNOTE_NOTES_DIR`，否则代码根目录的 `.retainnote-local.json`（`{ "notes": "../my-notes" }`，只在本机），都没有就是代码根目录自己。

- 服务器里分两个根：`projectRoot` 是代码（`node_modules`、`bin`、`tools`、`plugins`、`.retainnote-cache`，还有 AI 改 RetainNote 自己留下的改装 `.retainnote-mods/`（安装版的代码目录可能只读，Mac 和 Linux 上放到 `RETAINNOTE_RUNTIME_ROOT`），见 [plugins/README.md](../plugins/README.md)「改装」），`notesRoot` 是笔记。新功能要放作者的东西，放在 `notesRoot` 下面。
- 一次要改几页的功能用 `ArticleRepository.changeTogether`，不要逐页保存：它先把要做的事写进笔记文件夹的 `.retainnote-ops/`，程序中途退出后，下一个打开的程序接着做完（[记录](dev/2026-12-28-拆页改名移动中途断电只做了一半.md)）。
- RetainNote 启动的终端和 AI 面板 Agent 可通过 `RETAINNOTE_NOTES_DIR` 定位笔记，PATH 里有仓库的 `bin/`（`retainnote` 命令）。普通 AI 对话在笔记目录 `.retainnote-cache/conversation-workspaces/` 下使用各自的空工作目录；显式选择文章或已登记代码仓库时，才使用对应目录。对话记录仍在 `chats/`。文章上下文随消息传递，笔记读写通过 RetainNote 工具完成。按文章启动的程序会收到 `RETAINNOTE_ARTICLE`、`RETAINNOTE_ARTICLE_DIR`、`RETAINNOTE_ARTICLE_FILE`。选了资料库时环境里有 `RETAINNOTE_DRIVE_DIR`、`RETAINNOTE_DRIVE_TEXT`。终端的「仓库」和没开文章时跑的小程序，都在笔记文件夹里。
- 「博客首页」「在博客上打开」：笔记文件夹自己有 Astro 博客（`astro.config.mjs`）时在那里起它的 `astro dev`，没有就说没有。

## 从旧版本升级

- 终端脚本改用 `retainnote` 和 `RETAINNOTE_*`，MCP 客户端改用 `bin/retainnote-mcp.mjs`。
- 网页入口是 `/retainnote`，独立窗口是 `/retainnote/window`。Mac 和 iPad 客户端用新路径重新构建。
- 当前版本读写 `retainnote` 命名。仍有旧名的本地配置、设置、缓存、任务状态、回收站或浏览器数据时，升级前先核对并备份并存的新旧文件，再用过渡版本 `961757e` 在原地址打开一次。
- 小程序使用 `window.retainnote`，写死的接口地址统一到 `/api/retainnote/`。自写插件的浏览器入口改为 `retainnote.ts`，宿主对象改用 `ctx.retainnote`。

## 编辑器

RetainNote 的编辑器用 `third_party/milkdown`。它是来自 fork `wxyhgk/milkdown` 的 git submodule，固定在本仓库记录的提交。dev 时直接用它的源码，改了保存就生效，不用构建。第一次要拉取：

```sh
npm run milkdown:setup
```

RetainNote 用到了只有 fork 里才有的扩展，`src/retainnote/editor/milkdown-fork.d.ts` 列出了它们。发布的博客不含编辑器。

改编辑器时注意别让长文章变慢：几十万字的文章是分段显示的，公式到屏幕附近才画，要在 WebKit 里测。见 [超长文章：开发记录](long-articles.md)。

## RetainNote 的外壳

动手前读 [界面约定](../DESIGN.md)。`npm run lint:ui` 检查组件颜色、工作区样式的字号、圆角、动效和中文排版，也在 `test:unit` 中运行。设计变量见 `src/retainnote/design.css`。用独立的测试服务器跑 `design-palette.spec.ts`、`ui-system.spec.ts`、`workspace-appearance.spec.ts`、`workbench-chat.spec.ts` 和 `page-sharing.spec.ts`。

左栏、顶栏和右栏的标签是 React 19 画的，用 Tailwind 4 和 [shadcn/ui](https://ui.shadcn.com) 的组件，代码在 `src/retainnote/shell/`；弹窗、右键菜单、AI 面板、页头、页面树、文件面板和资料库也是。编辑器和终端还是原来的写法，直接操作 DOM。这三样只在 RetainNote 的服务器里加载（`src/retainnote/serve.mjs`），构建的博客里没有。

- **两边怎么说话**：外壳显示什么，看 `shell/shell-state.ts` 里的状态，别的部分用 `shell.set({...})` 改它（比如 `shell/top-bar.ts` 设保存状态）。外壳上的按钮调用 `main.ts` 交给 `mountShell` 的那些函数。
- **外壳里的「宿主」元素**：React 画出元素，内容由原来的代码填，比如页面树 `#article-list`、插件命令 `#plugin-commands`。这种元素要加 `data-host`，React 从不往里面画。元素的 id 不变，原来的代码和测试照样能找到。
- **样式只管外壳**：Tailwind 的工具类和重置样式只作用在 `[data-ui]` 里面，`[data-host]` 里面除外（`shell/shell.css` 用 `@scope`）；编辑器和文章的 CSS 不受影响。颜色用 `global.css` 的黑白灰，暗色跟着 `html[data-theme='dark']` 切换。
- **加 shadcn 组件**：`npx shadcn@latest add dialog`，组件放进 `src/retainnote/ui/`。CLI 认不出 `@retainnote/lib/utils` 这个别名，会去装一个叫 `cn` 的 npm 包：装完卸掉这个包，再把组件里的 `from "cn"` 改成 `from "@retainnote/lib/utils"`。弹出层（Dialog、菜单）要放进带 `data-ui` 的容器里，否则没有样式。

## 多语言

RetainNote 的界面、提示和服务器返回给界面的话，都已经交给 `t()`，可以换成别的语言。语言在左栏底部菜单的「设置 › 通用 › 语言」里选，默认跟随系统，存在本机的 `.retainnote-settings.json`。现在只有中文一种。

- **写法**：代码里直接写中文，交给 `t()`：`t('已移动到 {path}', { path })`（`@blog/i18n/index.mjs`）。参数用 `{名字}`，不要用模板字符串拼。中文就是原文，不需要翻译表；别的语言是 `packages/i18n/locales/<语言>.json`，从中文原文对到译文，在 `locales/index.mjs` 里登记。表里没有的句子照样显示中文。
- **不要翻译的中文**：写进文章的内容（标题、图注、参考文献）、匹配用的正则、给 AI 的提示词。在这一行加注释 `i18n-ignore`。
- **页面**：服务器按设置（或浏览器的语言）定下语言，写在 `<html lang data-retainnote-locale>` 上；`main.ts` 第一个导入 `locale.ts` 设好语言，后面模块里的文字才会用这个语言。页面每个请求都带一个 `retainnote-locale` cookie。
- **服务器**：`router.mjs` 在请求自己的语言里处理它（`@blog/i18n/server.mjs`，AsyncLocalStorage），所以 `t()` 要在处理请求时调用，不要在模块顶层先算好。
- **检查**：`packages/i18n/test/i18n.test.ts` 检查 RetainNote 的代码（`src/retainnote`、`src/plugins`、`plugins`、`packages`）里没有漏掉的中文：要么交给 `t()`，要么标 `i18n-ignore`。

## 命令

桌面版可在打包时固定更新公钥。支持单模块构建、签名、后台接收和回退的入口见[生产模块更新](../tools/hot-update/README.md)。首次部署需更新桌面包和配套 AI 进程。

| 命令 | 作用 |
|---|---|
| `npm run icons` | 修改图标源文件 `public/favicon.svg` 后，重新生成网页、桌面（含托盘）和 iPhone/iPad 图标。桌面应用图标在打包时写入，无法单独热更新 |
| `npm run icons:pack` | 改了 `packages/icons/` 里的图标后：重写 `svg/`，在 `dist/`（不进 git）生成预览页和图标包 zip |
| `npm run retainnote:serve` | RetainNote 的服务器，<http://localhost:4321/retainnote>（被占着就用下一个端口） |
| `npm run typecheck` | 根目录安装依赖后检查工作区源码、桌面桥和测试，跳过构建产物 |
| `npm ls --all` 和 `npm ls --omit=dev --all` | 核对完整依赖树和运行时依赖树。桌面打包前也在 `tools/retainnote-electron` 安装依赖并运行 `npm ls --all` 和 `npm run build` |
| `npm test` | 单元测试和后端测试。整套（含浏览器测试）开 PR 由 GitHub 跑：`.github/workflows/test.yml` |
| `npm run test:unit` | 单元测试（`tests/`、`packages/*/test/`、`plugins/*/test/`） |
| `npm run test:server` | RetainNote 后端的测试 |
| `npm run test:ai-capabilities` | AI 能力基线回归，含后端、Chromium 和 WebKit，输出机器可读报告 |
| `npm run test:ai-notes` | [AI 操作笔记验收](testing-ai-notes.md)。运行接口和浏览器回归，加 `-- full` 验证真实 OpenCode 通过本地模拟模型调用笔记命令 |
| `npm run test:terminal` | 终端后台程序的测试（Rust） |
| `npm run test:hot` | 模块更新回归。设置 `E2E_ISOLATED=1` 同时跑生产页面和 Agent 的交接测试 |
| `npm run retainnote -- <命令>` | 页面操作的命令行（见 docs/ai-tools.md） |
| `npm run i18n:strings` | 列出要翻译的文字；`-- --left` 列出还没交给 `t()` 的中文，`-- --locale en` 更新英文的翻译表 |

## 浏览器测试

浏览器测试会自己起一个 RetainNote 服务器（端口 4400），用的是测试文章的副本和一个临时的项目根目录，不碰 `blog/`，也不碰你在 4321 上开着的服务器：

```sh
E2E_ISOLATED=1 npx playwright test -c tests/e2e/playwright.config.ts
```

- 在 GitHub 上（`.github/workflows/test.yml`）：16 台 Linux 跑打包版，`source` 一台跑要读页面源码的，`mac` 一台跑 Mac 特有的；哪个文件归哪台由 `tools/ci/plan.mjs` 按 `tests/e2e/timings.json` 里的用时分。某台明显比别的慢时，下载一轮的 `results-browser-*`，运行 `node tools/ci/plan.mjs timings <文件夹>` 更新用时。测试里按行首、行尾等键用 `retainnote.ts` 的 `LINE_START`、`LINE_END`，不要只写 Mac 的按法。
- 只跑一个文件：在后面加文件名，比如 `tests/e2e/page-tree.spec.ts`；只跑名字里有某些字的测试：加 `-g "关键字"`。
- 默认同时开几个测试服务器（核数的六成，最多 6 个：端口 4400、4420、4440……），各用各的文件夹，测试文件分给它们跑。这台 10 核的机器开 6 个，全部跑一遍大约 4 分半钟。`E2E_WORKERS=n` 自己定几个。改代码时只跑相关的文件，提交前再全部跑一遍。
- 浏览器是 Playwright 自带的无头 Chromium，不是系统里的 Chrome：Google Chrome 启动时会带起自动更新和崩溃上报程序，它们在浏览器关掉后还占着它的输出好几分钟，测试进程要等它们，三个并行时一轮多等了十几分钟。缓存里没有这个 Playwright 要的那一版时，用缓存里最接近的一版（`~/Library/Caches/ms-playwright`），不会去下载。`E2E_CHROME_CHANNEL=chrome` 换回系统的 Chrome。
- WebKit（Mac 应用用的浏览器）：`E2E_CHROME_CHANNEL= … --browser=webkit`。
- 失败的测试默认只留截图。要 trace（能逐步回看的记录）加 `E2E_TRACE=1`：它存下页面加载的每个模块，每次失败要多写一分钟左右。
- 测试服务器和你自己的有两处不同：编辑器（Milkdown 的 fork）预先打成包（`RETAINNOTE_MILKDOWN_BUNDLED=1`，见 `src/plugins/milkdown-source.mjs`），一页从一千多个请求降到四百个；终端的 zsh 不读你的 `~/.zshrc` 这些（`ZDOTDIR` 指向空文件夹），启动快，各台机器一样。
- 「导入其他 AI 的对话」在测试服务器上只找 `packages/agents/test/fixtures/session-home` 里编出来的会话（`RETAINNOTE_SESSIONS_HOME`），不读你的 `~/.claude`、`~/.codex`、`~/.pi` 这些。
- 测试和开发用的环境变量都叫 `RETAINNOTE_*`（`RETAINNOTE_BLOG_DIR`、`RETAINNOTE_CLIENT`、`RETAINNOTE_TEST_HOST`……）。
- 同一组端口上同时只能跑一轮：第二轮会直接报错，不会去清空第一轮正在用的文件夹。要同时跑，用 `E2E_PORT` 换一组端口。

测试服务器和 RetainNote.app 用的是同一个服务器（`startRetainNote`）。

**博客的 `astro dev` 同一个根目录上只开一个**：两个会同时写 `.astro/data-store.json`，互相弄坏。RetainNote 的服务器不碰 `.astro/`，和一个 `astro dev` 可以同时开（RetainNote 要看博客时自己就会开一个，见下面）。

## RetainNote 的服务器

`src/retainnote/serve.mjs`：一个 Vite 开发服务器，只有 RetainNote 的东西。

- 页面：`/retainnote` 和 `/retainnote/window` 由 `src/retainnote/page/render.tsx` 在服务器上画（外壳先画一遍，页面的脚本接着画）；样式按它列的顺序放进页面，每个都是 `<style data-vite-dev-id>` 加它的模块（和 Astro 开发时一样）：脚本里再引入同一个样式表（编辑器引入 Crepe 的）时改的是原来那个，顺序不乱，改了样式马上生效。
- 后端清单在 `src/retainnote/server/modules/index.mjs`。Vite 适配器和桌面版都调用 `createBackend()`。
- 依赖：启动时从 `src/retainnote/**/*.tsx` 找出来预先打包（和 Astro 一样），样式表不算依赖。
- 它在跑时把进程号和地址写进 `.retainnote-cache/server.json`；RetainNote.app 和 `retainnote` 命令从这里找到它。RetainNote.app 起的服务器，输出在 `.retainnote-cache/server.log`（上一次的在 `server.previous.log`），每次意外退出记进 `.retainnote-cache/server-exits.log`。
- 默认端口 4321，被占着就用下一个空着的。只听本机。
- 其他设备访问（`src/retainnote/server/remote/remote-access.mjs`）：一个单独的 HTTPS 入口（默认 4343，默认关着），在 `0.0.0.0` 上听；只放配对过的设备（cookie 里的钥匙，设置里存哈希），把请求原样转给只听本机的 RetainNote（`Host`、`Origin` 改成 RetainNote 自己的，WebSocket 也转），并加上 `x-retainnote-remote: 1`：`/api/retainnote/remote*`见到它就拒绝。没配对的浏览器要页面时给它输配对码的页面（`pairing-page.mjs`，脚本只按 nonce 跑、不许别的网站嵌），别的请求一律 401。证书用Node 和 node-forge（`server/remote/certificate.mjs`） 生成一次，App 按二维码里的指纹认它，浏览器靠作者核对设置里显示的指纹。测试服务器上它只听本机、端口由系统给。它把 RetainNote 发出去的脚本、样式、页面压缩了再传（`compressionFor`：有长度的才压，一边来一边发的照旧）。
- RetainNote 是打包好的（`src/retainnote/client-build.mjs`）：给别的设备，也给这台 Mac（RetainNote.app、`node src/retainnote/serve.mjs` 起的服务器；2026-11-07 起，React、Vue 用正式版，Mac 应用里换一篇文章快很多）。按源码发的那一份（几百个模块、React 的调试版、整个图标库，四十多 MB）只在 `RETAINNOTE_CLIENT=dev` 起的服务器、页面地址带 `?dev`、浏览器测试的服务器（`tests/e2e/server.mjs`）上给，和打包版还没跟上代码的时候。服务器一起来就在后台另起一个进程 `vite build` 进 `.retainnote-cache/client/`（几秒），每个页面（`page/page-styles.mjs` 的 `PAGES`）单独打包：先是页面的样式表、按原来的顺序，再是它的脚本；脚本里又 import 了页面已有的样式表，当作已经有了（和这台 Mac 上一样，不挪到后面去）。打包好、和现在的代码对得上（`sourceStamp`：src/、packages/、plugins/、编辑器源码的文件数、大小、最后修改时间）时，页面换成打包好的文件（`/retainnote-client/…`，按内容起名，浏览器一直缓存）；对不上就照旧给源码版，同时重新打包，代码一改（Vite 的 watcher）三秒后再打包。没有 Vite 的热更新：RetainNote 的代码改了，已经打开的页面不会自己变，过几秒刷新（⌘R）就是新的；小程序文件改了靠 `/api/retainnote/events` 的 `app-changed` 事件让它的窗口重新载入。
  - 用打包版跑浏览器测试：先 `node src/retainnote/client-build.mjs --out /tmp/retainnote-client`，再 `RETAINNOTE_CLIENT=built RETAINNOTE_CLIENT_DIR=/tmp/retainnote-client E2E_ISOLATED=1 npx playwright test -c tests/e2e/playwright.config.ts`（本机的页面也给打包版）。插件热插拔、出错插件的那几个测试在打包版里不成立（测试中途加的插件不在事先打好的包里）。
- 博客的页面（`/blog/…`、`/wiki/…`、`/about`……）不归它：交给笔记文件夹里博客自己的 `astro dev`，开着就用（`.astro/dev.json`），没开就在下一个端口替你开一个、跟着 RetainNote 的服务器停（`blogPreview`，输出在笔记文件夹的 `.retainnote-cache/blog.log`），请求等它起来后跳过去；笔记文件夹里没有博客就说没有。

## RetainNote 的接口

RetainNote 的前端通过 `/api/retainnote/*` 和后端说话，这些接口只接受本机的请求，也只接受本机页面发来的请求。它们是给 RetainNote 自己用的，没有承诺稳定；程序和 AI 要操作页面，请用 [retainnote 命令或 MCP 服务](ai-tools.md)，它们直接调用同样的后端模块。

接口按领域分在 `src/retainnote/server/routes/` 里（文章、文章的文件、资料库、AI、后台任务和小程序、插件），每个文件用 `api.get('/articles/:slug', …)` 这样登记。安全检查都在 `src/retainnote/server/router.mjs` 里统一做，登记的接口不用自己管：
- 只接受本机的请求；
- 只接受 RetainNote 自己页面发来的请求；
- POST、PUT 必须声明请求类型：默认是 JSON，上传文件的接口登记时写 `{ body: 'application/octet-stream' }`。

### 接入后端模块

桌面版按[独立后端包](../tools/hot-update/README.md#22-个独立后端包)构建和升级。新增模块时同步登记[发布清单](../src/retainnote/updates/backend-catalog.mjs)、[入口](../src/retainnote/server/modules/index.mjs)及[私有实现范围](../tools/hot-update/backend.mjs)。

单独更新处理函数时不会重新执行 `install`。跨版本保留的监听器、连接和任务队列由宿主管理。把可替换的业务处理函数声明在模块的 `live` 对象中，放入随本模块构建的 `*.live.mjs` 文件。通过 `life.live` 在每次收到新事件时选择处理函数。中间件用 `life.use` 回调的第四个参数，私有路由用 `life.onRoutes` 回调的第二个参数，保证同一请求沿用同一版本。需要原子重新注册时，`life.onReplace` 的回调必须同步且失败不改变原状态。构建器把路由和指定处理文件排除在安装指纹之外，新增文件后应验证发布包包含它、指纹符合预期、旧连接不丢失以及恢复内置版可用。

[主服务内核](../tools/hot-update/README.md#主服务内核)用 `server-kernel` 单独发布。内核绑定只同步重建调度和路由。注册路由时不得启动后台任务或修改服务。跨内核保留的服务对象、未完成调用计数和资源放在引导层持有的槽位中。`api.mjs` 导出公共 API，`api-shared.mjs` 保证各代路由和业务包使用同一个响应标记。

全部 22 个后端模块均支持[在线交接服务实例](../tools/hot-update/README.md#实例交接)，参考 `modules/settings.mjs`、`modules/databases.mjs` 和 `core/handoff.test.mjs`。

- 模块在 `handoff.methods` 中逐个列出对外服务方法，在 `fields` 中声明只读属性，独立函数列入 `functions`。由资源工厂返回、需转发方法和属性的对象列入 `forward`。宿主保留这些服务的入口，替换内部实例。其余导出必须保持原引用。
- `handoff.version` 是内存状态版本，独立于发布号。`snapshot(exports)` 返回可用 `structuredClone` 复制的数据。升级用目标版本的 `migrate(state, from, to)`，降级用当前版本的 `downgrade(state, from, to)`。不支持的转换应抛出异常。即使版本相同也要校验状态。不要把凭据写入日志或落盘。
- 安装函数必须同步。通过 `life.state` 读取快照。用 `life.keep(key, create, close)` 为整个宿主生命周期保留数据、订阅集合和独占句柄。长期回调通过 `life.services` 调用当前实例。模块的 `life.onStart` 仅在首次启动运行。
- 用 `life.resource(key, (owner, previous) => value, close)` 声明可在线重建的资源。仅安装指纹变化时复用资源，资源指纹变化时重新调用工厂。资源键必须一致。首次安装时 `previous` 为空。通过旧实例的方法读取需要转交的数据，避免跨包访问私有字段。不要在准备阶段清空旧队列、关闭旧连接或启动第二个写入进程。
- 异步准备放在 `handoff.acquire(inputs, owner, previous)`，结果通过 `life.acquired` 使用。准备在版本事务之外运行，候选被取代时会清理。需要阻止资源交接时用 `owner.track(promise)` 或抛出带 `UPDATE_BUSY` 的错误。参考 AI 进程管理器和磁盘事件分发。
- `owner.onClose` 清理每一版独占的对象，候选失败和旧版退出都要执行。独占句柄由新实例接管时，用 `owner.onShutdown` 登记仅在最终关服时执行的清理。用 `owner.onActive` 接入已提交的新版本，用 `owner.onStart` 在 HTTP 就绪后启动该版后台工作。这两个回调在提交后运行，异常会记录到日志。必须成功的校验放在提交前。
- `life.onRequest`、`life.use`、`life.onRoutes` 和 `life.onUpgrade` 注册到候选版本中。数量和路由签名须与原版本兼容。交接模块的 `life.onReplace` 在首次安装和每次切换时各调用一次。不要在准备阶段另行注册同一批能力或监听器。
- 业务方法返回的 Promise 自动计入忙碌状态。后台工作可在初次装配时交给 `life.track`，也可以在快照阶段抛出带 `UPDATE_BUSY` 的错误以等待重试。`life.onClose` 只释放这一版独占的对象，候选失败、旧版退休或最终关闭时调用。准备阶段不可改写共享资源、执行磁盘迁移或对外发布副作用。

先运行 `npm run backend:deps` 查看各模块的安装依赖和路由依赖。用 `npm run backend:deps -- articles` 查看文章模块所需服务的来源、每组路由的输入和每个服务的使用方。命令只读取声明，不安装模块。示例见[架构与模块边界](system-map/architecture.md#后端依赖)。

1. 在 `server/modules/` 中声明模块，参考[文件模块](../src/retainnote/server/modules/files.mjs)。`name` 同文件名，`requires` 写安装函数和可选的 `acquire` 在第一个参数中解构的服务并集，`provides` 写返回对象的全部键。把模块加入[清单](../src/retainnote/server/modules/index.mjs)。[依赖检查](../src/retainnote/server/core/dependencies.mjs)会在安装前核对名称、提供方、缺失服务与安装环，再按依赖排序。清单顺序只影响互不依赖的模块。安装和路由各自拿到只含所声明键的冻结对象，服务实例仍由提供方管理。
2. 在 `server/routes/` 写接口，在模块的 `routes` 里逐组列出 `register` 和 `requires`。所有模块安装完成后才绑定路由。仅在路由使用的服务放进该组的 `requires`，避免制造启动循环。只使用模块内部状态的回调可用 `life.onRoutes(api => …)`，例如同进程 AI 的私有会话。普通业务接口通过统一的 API 检查。AI 转发、小程序代理、文章静态资源等特殊路径使用 `life.use`，处理完返回 true，其余请求继续传递。
3. 用 `life.onStart` 在 HTTP 开始监听时启动后台工作，用 `life.onUpgrade` 接 WebSocket。拿到资源时就通过 `life.onClose` 登记释放操作。关闭和安装失败都会按登记的逆序调用清理函数，异步收尾可以返回 Promise。关闭时还没完成的扫描在订阅或发布前检查 `life.stopped`。
4. 运行 `node --test src/retainnote/server/core/*.test.mjs src/retainnote/server/retainnote-api.test.mjs` 以及改动涉及的领域测试。[依赖测试](../src/retainnote/server/core/dependencies.test.mjs)核对声明与函数参数、未用服务、跨业务目录导入和循环引用。业务模块通过服务传递运行状态，提取共用规则前检查是否已有公共实现。进程分工由 `ai-boundary.test.mjs` 和 `routes/ai-index.test.mjs` 检查。

**AI 一侧和主进程一侧**（默认让 AI 在独立进程运行：[docs/plans/agent-process.md](plans/agent-process.md)）：
- AI 一侧是 `server/ai/`、`server/notify/`、`packages/agents/`、`routes/ai-index.mjs` 登记的那些路由（地址前缀写在 `AI_PREFIXES`，主进程的路由不能用这些前缀）。
- AI 用主进程的东西只经 `MainSide`（`ai/assemble.mjs` 末尾）：能力注册表、只读的页面、待看等；主进程碰 AI 只经 `assembleAi` 返回的东西（`aiSide`、`aiEvents`、`approveCapability`、`notify`……）。
- 主进程的能力和路由碰对话只经对话句柄（`ai/conversation-handle.mjs`，能力的上下文里是 `context.conversation`）。
- `server/ai-boundary.test.mjs` 和 `routes/ai-index.test.mjs` 守着这些：两边互相 import 了什么（例外写在里面，带理由），路由用了谁的部件。加新模块时，它们报错就按报的改。

**AI 进程**：AI 这一侧默认跑在单独的进程里（`src/retainnote/agent-host.mjs`），由服务器起（`server/agent-process/launcher.mjs`）：
- 重启服务器（4321）不打断 AI 对话：新起的服务器找到还在跑的 AI 进程（笔记文件夹的 `.retainnote-cache/agent-host.json`），接着用。
- 改了 AI 一侧的代码（`server/ai/`、`server/notify/`、`packages/agents/`、AI 的路由……），要重启 AI 进程才生效：`npm run retainnote:restart-ai`。没答完的照旧由「重启后接着做」补上。服务器发现 AI 进程跑的是旧代码，会在日志里说。
- RetainNote.app 退出时 AI 进程跟着退：服务器的标准输入（App 接过来的管道）一关，它写下 `.retainnote-cache/agent-host.quit`，AI 进程看到就退。别的方式停掉服务器（`kill`、Ctrl-C，都会经 Vite 正常退出、删掉 `server.json`），都当是重启：AI 进程等新的服务器，最多 10 分钟（有对话在答就一直等）。
- 一份笔记同时只有一个 AI 进程。它归另一个还开着的 RetainNote 时，这边的 AI 接口答 503 `ai-taken`，界面说明是谁占着；那一个关掉后，这边几秒内自己接上，不用重启。
- 浏览器测试的服务器带着自己的 AI 进程，跟着它起、跟着它停。
- 两边怎么互相调用：`server/rpc.mjs`（本机 HTTP，带令牌，不设超时）。AI 的地址（`AI_PREFIXES`）由服务器原样转给 AI 进程；能力注册表在服务器，AI 自己的三项能力以「远程包」注册进去（`capabilities/remote-package.mjs`）。
- 设 `RETAINNOTE_AI_PROCESS=0`：AI 跟以前一样跑在服务器里（查问题时用）。
- AI 进程的输出在笔记文件夹的 `.retainnote-cache/agent-host.log`。

**卡不卡**（`server/loop-delay.mjs`）：服务器和 AI 进程各自量自己的事件循环被卡住多久。
- 每分钟一行（延迟的 p50/p99/最长、循环忙的比例、GC），每次卡住 ≥100 ms 一行（多久、当时在处理哪些请求、几个对话在答、几个后台任务），写在笔记文件夹的 `.retainnote-cache/loop-delay-main.jsonl`、`loop-delay-ai.jsonl`。
- 看：`npm run retainnote:loop-delay`（最近 24 小时；`-- --hours 3` 看最近 3 小时）。AI 也能读：控制树的 `/runtime/event-loop`。
- 计时器晚了但循环闲着（机器忙，或 macOS 推迟后台程序的计时器）不算卡顿，只记个数（`lateIdle`）。
- 起服务器时带 `RETAINNOTE_LOOP_PROFILE=1`：再采样 CPU，每次卡顿记下花在哪些函数、哪些依赖包里（每分钟写一次）。它本身让循环多忙 10% 左右，只在找卡顿出在哪时开。

## 单页共享编辑

操作说明见[单页共享](features/page-sharing.md)。`src/retainnote/sharing/` 包含顶栏按需打开的所有者窗口和独立的访客入口。`client-build.mjs` 用 esbuild 生成自包含的 guest.js、guest.css。开发环境首次创建邀请时按需生成。访客服务没有挂载工作区中间件。

- `src/retainnote/server/sharing/hub.mjs` 只允许同源本机连接通过 `/api/retainnote/page-share` 管理邀请，拒绝设备配对代理。访客只通过独立 HTTPS 入口的 `/socket` 连接。邀请凭据放在 URL 片段里，由客户端在加入时发送。服务端从有效凭据决定页面和权限，每次请求复核。
- `network.mjs` 在首次创建邀请或启动时还存在匹配的有效邀请时启动对应监听。局域网用 4344，公网默认用 4345，独立校验入口和凭据，各自在最后一个邀请失效后关闭。`public-endpoint.mjs` 解析公网 IP、域名、外部端口及服务配置，见[部署指南](public-sharing.md)。公网直连使用独立证书，反向代理只接收来自 127.0.0.1 的转发。测试库忽略部署环境变量，只监听本机随机端口。
- `room.mjs` 按页串行处理 CodeMirror 协同变更，重连按 epoch 和版本补发，最多保留 1500 个增量。通过 ArticleRepository 按修订号保存 Markdown 正文，保留前置属性并接入 ArticleHistory。磁盘编辑通过原文件监听器重新读取。邀请、讨论和正文快照位于笔记目录的 `.retainnote-cache/page-sharing/`，含访问凭据，勿共享、勿提交。
- 回归用 `node --experimental-strip-types --test src/retainnote/server/sharing/sharing.test.mjs`，以及下文的隔离浏览器测试流程运行 `tests/e2e/page-sharing.spec.ts` 和 `tests/e2e/collab.spec.ts`。

## 实时协同（试验）

设置里打开后（`liveCollab`，跟人走），同一页开在几个窗口、设备上时共用一份 Yjs 文档。Markdown 文件还是唯一的正文，Y.Doc 只在页面开着时用。借鉴（AGPL，作者允许照抄）Ramet 的 `packages/server/src/collab.ts`、`packages/server/src/index.ts`（升级）、`packages/web/src/editor/editor-session.ts`、`collab-url.ts`（abdad24），照抄的文件开头写着出处。

- **服务器**：`src/retainnote/server/collab/live-articles.mjs`（`LiveArticles`），`@hocuspocus/server` 挂在 RetainNote 自己的端口上，WebSocket 的路径 `/api/retainnote/collab`（`server/modules/collaboration.mjs` 的 `life.onUpgrade`；Vite 的 HMR、小程序的转发各认各的）。WebSocket 不受 CORS 管，所以和接口一样查：只听本机、`Origin` 是自己、`Sec-Fetch-Site` 不是别的网站，`Host` 也要是本机的名字（Vite 的 host 检查看不到升级请求）；其他设备从 `remote-access.mjs` 的入口进来（它先认设备、把请求改成本机页面的，带上 `x-retainnote-device`），光标上写设备名（`writerOf`）。文档名 `article:<slug>`，只有正文（`prosemirror` 片段），属性照旧走文件。
- **Markdown ⇄ Y 在页面里转**（插件的块、忠实的序列化只在浏览器里有）：服务器上没有存着的，让第一个连上的页面填（`seed`：把编辑器按文件显示的正文 `prosemirrorToYXmlFragment` 进去），别的等 `ready`；填好马上存，不然下次加载会再长一份。编辑器的绑定在 `editor/collab-binding.ts`（y-prosemirror 的三个插件加到 view 上、换文章前拿掉），`retainnote-editor.ts` 的 `mount` 在 `mounting` 里先连上再显示（连的时候什么都不报给 session）。
- **写回**：服务器挑一页当 scribe（作者最后用的那页，`active`；它走了换一页），Hocuspocus 的 `onStoreDocument`（停手 2 秒，最多 10 秒）叫它 `store`：它等自己的改动到了服务器，再按原来的 `PUT /articles/:slug` 存（`expectedRevision` 照旧，加 `x-retainnote-collab`）；`last-writers.mjs` 记成 `collab`，路由把新的 revision 告诉 `LiveArticles.written()`。别的页不自动保存正文（`ArticleSession` 的 `#collab`），只存自己改的属性；它们收到磁盘的改动时只把磁盘上的当成已保存的那版，不合并。终端、AI 改的由 scribe 照旧三方合并，合进编辑器也就进了共用的文档。
- **存着的**：笔记文件夹的 `.retainnote-cache/collab/<slug>.yjs`（整份状态）、`<slug>.updates`（长度前缀的 Yjs 增量日志）和 `<slug>.json`（`{ revision, body, epoch }`：写回或填的时候文件的 revision 和正文），不进 git（`.retainnote-cache/.gitignore`）、不发布（不在 `blog/` 里）。每次增量先追加到日志，再由快照定时压缩；重启时从快照重放剩余日志，末尾不完整的记录会忽略。打开时文件的 revision 和存的不一样（关着时被改过），丢掉重填（第二阶段再合并）。`epoch` 是这份文档的「代」：重新填过的文档拒绝拿着旧 epoch 回来的页面（`stale`，不然旧状态并进来正文会重一遍），那一页按磁盘上的重新打开。服务器只在有文档开着时跟着磁盘（`BlogWatcher`），scribe 自己写的（revision 对得上）不算外面的改动。
- **撤销**：Crepe 不再自带撤销（fork 的 `history: false`），RetainNote 自己装（`editor/undo.ts`）：平时 ProseMirror 的，共用的页面换成 y-prosemirror 的 `yUndoPlugin`（只撤自己的）。要「这一步单独撤销」的地方用 `undoBoundary(state, tr)`（`packages/editor-kit/undo-boundary.ts`），两种都认。
- **不在共用页面上做的**：Milkdown 的逐处审阅（plugin-diff）开着时挡住一切改文档的事务（别人的改动也挡），「查看」还会先把改动从正文里拿掉，所以 AI 的改动、恢复历史版本、磁盘上的改动在共用页面上直接改好、不审阅；书（`isBook`）不用；每篇自己的撤销（`KEPT_STATES`）不留。
- **测试**：`src/retainnote/server/collab/collab-server.test.mjs`（Node 里的 provider）、`tests/e2e/collab.spec.ts`。

## 最小启动：怎么改都能打开

不管插件、小程序、设置、甚至 RetainNote 自己的代码被改成什么样，RetainNote 都要能打开、能写文章。

- **插件**：每个插件的 `retainnote.ts` 单独载入（`src/retainnote/plugins.ts`）：有语法错误、一载入就出错、8 秒没载入完的，只算它自己没启动，说明原因，RetainNote 和别的插件照常。服务器和构建这边（`packages/kernel`）同样：`server.mjs`、`build.mjs` 载入或 `apply` 超过 10 秒算失败；某个块在构建时出错，只把那个块留成代码，并在发布前检查里说出来。
- **安全模式**：地址加 `?safe`，一个插件都不载入，顶上一条说明，按「正常启动」回去。前两次都没启动完（5 分钟内），下次自动进安全模式（`src/retainnote/safe-mode.ts`）。
- **RetainNote 自己的代码改坏了**：RetainNote 每次启动完（文章显示出来）告诉服务器（`POST /api/retainnote/started`），服务器在代码都已提交时把当前提交记成「上次能正常启动的版本」（`.retainnote-cache/last-good.json`，`src/retainnote/server/system/last-good.mjs`）。RetainNote.app 打开 RetainNote 后等它说启动完，两分半没等到、或者服务器起不来，就在起始页给出「用上次能正常启动的版本打开」：把那个提交里的 RetainNote 文件夹取出到 `.retainnote-cache/rescue`（`git archive`，只取 RetainNote 这一个文件夹），`blog`、`apps`、`chats`、设置、回收站、`node_modules` 链到真的，在那里以安全模式启动（`RETAINNOTE_RESCUE=1`，`?safe=rescue`）。在里面写的文章就是真的文章；改坏的代码原样留着，修好后关掉 RetainNote 再打开。
- 所以改 RetainNote 的代码时：改完跑测试再提交；没提交的改动不会被记成能用的版本。

## RetainNote.app 里才有的问题

浏览器测试（Chrome、Playwright 的 WebKit）里好好的，到 RetainNote.app（Tauri 外壳，WebKit 的 WKWebView）里不行的事，下面三件都是真碰到过的。

**先查记录，不要猜。** 真机上的窗口看不到，猜了改、改了再猜，往返好几轮也找不到原因；有记录就一次找到：

- 服务器为什么停：RetainNote.app 把每次退出写进 `.retainnote-cache/server-exits.log`（时间、退出码或信号、服务器最后几行输出、当时在跑的程序），上一次的完整输出在 `.retainnote-cache/server.previous.log`。（旧版本用 `astro dev` 时记在 `.astro/dev-exits.log`、`.astro/dev.previous.log`。）
- 页面里发生了什么：页面可以把要查的每一步用 `keepNote`（`src/retainnote/api/settings.ts`）记进 `.retainnote-cache/retainnote-notes.log`。文章区被撑宽（底部出横向滚动条）时，`src/retainnote/pages/overflow-watch.ts` 会自己记下是谁伸出去了。
- 再拿时间去对 AI 的会话记录（`~/.pi/agent/sessions/`、`~/.claude/projects/`），常常能精确到秒。

**1. 服务器隔一会儿就断（2026-10-28，`467ed4a`）**

- 现象：用着用着服务器停了，退出记录（当时是 `.astro/dev-exits.log`）记的是被 SIGTERM 停掉。
- 原因：RetainNote.app 用 `node --import <看守>` 启动服务器，看守在 RetainNote.app 退出（标准输入关上）时停掉服务器。`--import` 在**每个 worker 线程**里也会跑一遍；worker 线程没有标准输入，一开始就关着，看守就以为 RetainNote.app 走了。pi 跑在服务器进程里，看图片时开 worker 线程缩放图片，所以每次看图就断（两次断开都和 pi 读图片在同一秒）。
- 修法：看守只在主线程里做事（`isMainThread`）。**用 `--import`、`--require` 注入的代码都要先判断是不是主线程。** Rust 测试 `a_worker_thread_does_not_stop_the_server` 管着。

**2. 拖右栏宽度非常卡（2026-10-28，`00f3691`）**

- 现象：有公式的长文章里，拖一步要半秒。
- 原因：拖动时每一步都改最外层 `.retainnote-shell` 上的 CSS 变量 `--panel-width`。CSS 变量会被继承，改它要把页面上每个元素的样式重算；一个公式由几十个小块组成，一篇文章几千个元素。不是 ResizeObserver，也不主要是排版（逐个隐藏代码块、表格、公式量出来的）。
- 修法：拖动时改不会被继承的 `grid-template-columns`，松手再改一次变量；中间文章拖动时固定宽度、单独排版（`contain: strict`），松手排一次；公式等宽度停下 150 毫秒再适配。**拖动、动画的每一帧都不要改大祖先元素上的 CSS 变量。**
- 量法：WebKit 里用 requestAnimationFrame 记每帧间隔，按下、拖动、松开分开看。

**3. 独立窗口放回 RetainNote 后关不掉（2026-10-28，`c89b279`）**

- 现象：AI 或小程序用「显示方式 › 新窗口」拿出去后，在那个窗口里选侧栏、悬浮、全屏，主窗口里已经放回去了，那个窗口却还在。
- 原因：网页只能关掉它自己用脚本打开的窗口，独立窗口是 RetainNote.app 开的。更坑的是，在 Tauri 开的窗口里调 `window.close()`，WebKit 当作已经关了（`window.closed` 变成 true），窗口其实还在（wry 没处理 WebKit 的关窗回调）；代码看到「已关」，后面的办法就都没走。记录里一眼看出：「RetainNote 已经放回 side」之后只有「先 window.close()」，再没有下文。
- 修法：在 RetainNote.app 的窗口里（`'__TAURI_INTERNALS__' in window`）不调 `window.close()`，把标题改成 `retainnote:close`，RetainNote.app 的 `on_document_title_changed` 看到就关（`tools/retainnote-app/src/main.rs`）；跳到 `retainnote-action://close` 作后备。浏览器里的弹出窗口照常 `window.close()`。**在 RetainNote.app 里别信 `window.close()` 和 `window.closed`。**

## 插件

计算任务、分子查看器、书签、字数统计等都是插件，放在 `plugins/` 下面。怎么写插件、插件能用哪些服务，见 [plugins/README.md](../plugins/README.md)。

### AI 能力包

能力注册表在 `src/retainnote/server/capabilities/registry.mjs`。注册时声明包的 `id`、整数 `version` 和 `operations`。每项操作声明 `description`、`access`、JSON Schema 格式的 `inputSchema` 和处理函数 `execute(args, context)`。需要单次确认时使用 `permission: 'confirm'`，由宿主提供确认。只读操作默认允许，写操作默认确认。Pi 每轮读取当前已启用的操作，执行前再次校验。

Pi 的控制面使用固定的 `list_capabilities`、`read_control`、`write_control` 和 `invoke_capability`。比如先列出 `/settings`，再读写 `/settings/theme` 或 `/settings/text-size`。路径写入和按 ID 调用走同一权限检查。注册表记录请求 ID、操作 ID、版本和结果状态。常规外观操作从本机「助手」里那条通知撤销，按字段修订号保护后续编辑。

可信服务端插件可在 `server.mjs` 导出 `capabilityPackages`。包的 `nodes` 把绝对路径映射到包内操作。状态节点用 `read`、`schema` 和 `select` 公开类型与值，增加 `write` 和 `input` 可接受写入。动作节点用 `action` 指向操作名，例如 `{ '/example/status': { action: 'status' } }`。

更新 `server.mjs` 时递增包版本。新版本成功启动且全部声明通过校验后才切换注册，旧实例等待已进入的调用结束再释放。待确认调用绑定到原注册。需要启动资源时，可从同一入口导出 `apply(ctx)`，把资源清理登记到插件作用域。原有的 `ctx.capabilities.register(packageDefinition)` 仍按插件原有生命周期注册和移除。升级排空适用于 `capabilityPackages` 的声明式接入。 [验收标准](plans/ai-capability-acceptance.md)

### 命令隔离

Pi 的 OS 命令沙箱由 AI 面板模型菜单里的「新对话使用 OS 命令沙盒」开关逐对话选择。默认关闭；开着时，只对该对话及其恢复出的 Pi 会话启用 OS 文件与网络限制，并启用受保护文章和危险命令拦截。关闭时 Pi 的 shell 和文件工具以 RetainNote 当前用户权限运行。其他 ACP AI 由各自 ACP 权限模式控制。

沙箱使用 `@anthropic-ai/sandbox-runtime`，明确限制读写目录和网络。开启沙箱的对话需要安装该运行库的系统依赖。回归测试在临时目录里验证允许写入、受保护文件读写拒绝及 loopback 网络拒绝。Pi 仍运行在 RetainNote 服务进程中，直接文件工具不经过 shell 沙箱。
