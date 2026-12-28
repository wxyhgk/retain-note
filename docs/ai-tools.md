# 给大模型用的接口

AI 可以通过 MCP 和命令行使用同一套笔记操作（`src/retainnote/ops/`）。

- **MCP 服务**：Claude Code 等支持 MCP 的工具直接调用，每个工具的参数都有说明。
- **`retainnote` 命令**：在终端里运行，结果是 JSON。你自己也能用。

两者都直接操作 `blog/` 里的文件，RetainNote 开不开都能用。RetainNote 开着时会照常发现改动；改的是正打开的那篇时，会把改动逐处标出来让你接受或拒绝。

和手工改文件相比，用这些工具会顺带做好几件容易忘的事：改名时改好别的页面里的链接，改动前把原版本存进历史，拆分时复制图片，发布前做检查。

## MCP 服务

AI 面板启动或恢复支持 MCP 的 ACP 会话时，会登记 `retainnote` 服务。可用 `search_pages` 找笔记，用 `list_pages` 或 `page_tree` 浏览，再用 `read_page` 读正文，用 `list_files`、`search_files`、`read_page_file` 找和读附件，`read_database` 读数据库，`list_pending_review` 看哪些页 AI 改过、作者还没看过（编辑器里逐处接受/拒绝与否报不出来，这里只有待看在不在）。写笔记的工具也在（新建、改正文和属性、块、表格、数据库、附件、移动、拆并、删除和恢复），见下面「面板里的 AI 写笔记」。正文为空（只有属性）的页面改不了局部编辑（`edit_page` 的 `old` 无可匹配），用 `update_page` 给 `body` 整篇替换。它还带着这个对话自己的委派工具和定时工具（`set_timer`、`watch_page`、`list_timers`、`cancel_timer`，见下面）。随消息附上的文章会带上标题、slug 和相对于 `blog/` 的文件路径；没附上时也告诉 AI 作者开着哪篇（只有标题和路径）。

**面板里的 AI 写笔记**：每次写之前，MCP 先拿对话的令牌问 RetainNote（`/api/retainnote/note-tools/allow`，规则在 `src/retainnote/server/ai/note-tools.mjs`），按这个对话的权限模式决定：

| 权限 | 普通改动 | 会去掉或盖掉东西的 |
|---|---|---|
| 全部允许、完全访问 | 直接写 | 直接写 |
| 自动改文件、自动、可改文件夹 | 直接写 | 先问 |
| 每步都问、只读（改动都要问）、AI 没有权限模式 | 先问，点「总是允许」后这个对话里不再问 | 先问 |
| 只做计划 | 不写 | 不写 |

「会去掉或盖掉东西的」是删除、并入上级、改文件夹名、恢复历史版本、换掉整个正文、替换已有附件、把子页面移到回收站，以及数据库的删列、删行、删视图、改列类型。AI 自己为这些工具发的询问由 RetainNote 代答，同一件事只问一次。只读的对话、委派出去的子 AI 都不能写。手机上或定时任务开始的一轮没法弹卡片，要问的一律拒绝。连不上 RetainNote 时也不写。发布、提交 git 和仓库操作不在这里，作者要求时用 `retainnote` 命令。

控制树通过 `control_list`、`control_read` 和 `control_invoke` 访问。从根路径 `/` 查看当前能力。作者现在开着哪篇、选中了哪几行，读 `/pages/open`（标题、slug、相对于 `blog/` 的路径、选中的行；没开就是 `{ open: false }`），由页面在换文章、改选中时告诉服务器。MCP 与进程内 Pi 查询同一个宿主注册表，MCP 控制面使用只读权限。外部 MCP 客户端可用 `RETAINNOTE_URL` 指向指定的本机实例。

外部 Claude Code 等客户端需要在自己的 MCP 配置中登记 `bin/retainnote-mcp.mjs`（stdio，JSON-RPC 2.0）。使用完整路径可以从任意目录启动。登记后可在 Claude Code 里用 `/mcp` 查看。

```json
{
  "mcpServers": {
    "retainnote": { "type": "stdio", "command": "node", "args": ["<项目根目录>/bin/retainnote-mcp.mjs"] }
  }
}
```

AI 面板里的 Agent 还可用 `configure_chat_model` 配置 RetainNote 管理的 Pi、OpenCode、Claude Code 和 Codex。ACP Agent 用 `agents.list` 查看不含密钥的原生配置摘要，用 `agents.set_model` 配置已声明的适配器（目前支持 Qwen Code）。写配置前会先请求本机批准，再用短请求验证；Qwen 配置会备份并原子更新。

每个页面工具都带 MCP 的 `annotations`：只读（`readOnlyHint`）、会去掉或盖掉东西（`destructiveHint`）、重复做一样（`idempotentHint`）、会连外网（`openWorldHint`）。客户端可以据此少问或多问。写在 `src/retainnote/ops/operations.mjs` 的 `hintsOf`，新操作没登记就按会改东西算。

### Agent 笔记 API

MCP 初始化返回 RetainNote 的语义版本和 capabilities。默认服务保留既有工具，并额外提供 `notes.create`、`notes.search`、`notes.get`、`notes.update` 四个输入/输出均带 JSON Schema 的工具，以及 `note://{id}` resources。搜索使用 query 绑定的 cursor。资源列表也支持 MCP cursor 分页。

`notes.create` 和 `notes.update` 需要 `idempotencyKey`。stdio 没有 HTTP header，因此这个字段是 `Idempotency-Key` 的等价形式。相同 key 和相同请求会重放原结果；相同 key 搭配不同请求会返回 `IDEMPOTENCY_KEY_REUSED`。结果 ledger 存在笔记的 `.retainnote-cache/mcp-idempotency.json`，保留最近 7 天、最多 1000 条记录。创建请求还会用 key 派生稳定的笔记 UUID，因此即使进程在创建后、写入 ledger 前退出，重试也会找到同一篇笔记。

`notes.create` 和 `notes.update` 的成功、失败事件追加到 `.retainnote-cache/mcp-audit.jsonl`，包含时间、操作、结果码、request id、笔记 URI/slug 和幂等 key 的 SHA-256 摘要。日志不保存正文、标题或完整参数；失败也会写一条脱敏 JSON 事件到 stderr，成功日志只进审计文件。并发追加通过文件锁串行化。

新建笔记的 UUID 保存在页面 frontmatter 中，改文件夹名后 `note://` URI 保持不变。没有 UUID 的旧笔记继续使用 `note://<slug>`；旧 URI 在重命名后需要更新为新 slug URI。MCP 直接读写本机笔记，不依赖 RetainNote 窗口、截图或 OCR。可在客户端配置 `RETAINNOTE_MCP_NOTES_ONLY=1`，只暴露四个 `notes.*` 工具和只读 resources。也可用 `RETAINNOTE_MCP_CONTROLS_ONLY=1` 仅接入只读控制树。

## `retainnote` 命令

RetainNote 的终端里直接有 `retainnote` 命令（`bin/retainnote`）。在别的终端里，在项目根目录用：

```sh
node bin/retainnote.mjs <命令> [--参数 值 …]
# 或
npm run retainnote -- <命令> [--参数 值 …]
# 已将 bin/ 加入 PATH 时
retainnote <命令> [--参数 值 …]
```

装到 PATH 上：`ln -s <配好笔记的那份代码>/bin/retainnote ~/.local/bin/retainnote`（`bin/retainnote` 认得符号链接，跑的是链接指向的那份代码）。用 `.retainnote-local.json` 指向笔记的那份代码；别的 worktree 没有这个文件，在那里跑会说找不到笔记（`NOTES_NOT_FOUND`，说明笔记文件夹是从哪来的、怎么配）。

Windows：`bin/retainnote` 是 POSIX 脚本，PowerShell 和 cmd.exe 跑不了它，用同目录的 `retainnote.cmd`（cmd.exe 和 PATH 查找都能找到）或 `retainnote.ps1`（PowerShell 优先用它；它同时把输出设成 UTF-8，避免控制台代码页 936 下中文乱码）。两个垫片找 Node 的顺序一样：`RETAINNOTE_NODE`、桌面版自带的 `node.exe`（`resources/` 下）、PATH 上的 `node`。命令的 JSON 结果在 Windows 下把非 ASCII 写成 `\uXXXX`，任何代码页解码都不会乱码，JSON 解析读到的仍是原文。

- `retainnote help`：列出全部命令；`retainnote help <命令>`：看它的参数。
- `retainnote <命令> --help` 与 `retainnote --version`：查看命令帮助和版本；`retainnote commands --json`：输出机器可读的命令清单及 JSON Schema。
- 参数写成 `--名字 值` 或 `--名字=值`。
- 长正文可以从标准输入读取（`--body -`），也可以从 UTF-8 文件读取（`--body "@body.md"`）。更新已有页面时，空白管道输入会取消写入，要清空正文请明确使用 `--body=`。
- PowerShell 会把未加引号的 `@文件名` 解析成语法。请把整个文件参数放在双引号内。修改多处时，把 `[{"old":"原文","new":"改后"}]` 存入 UTF-8 文件，用 `retainnote edit-page --slug 页面 --edits "@edits.json"` 提交。
- `create-page --idempotency-key <key>`：安全重试同一条创建请求，重复请求返回原结果；重试时必须保持其他参数相同。
- `update-page` 用同一份内容重试也是安全的：内容已与要求相同时不重复写入、不重复存历史，返回同样的 `revision`。中断后接着做时可以放心重发同一条。
- `tell-author` 默认只输出预览，不会发送消息或 QQ 通知。确认发送时显式添加 `--yes`。
- `export-conversation --id <ID> --output <文件>`：把对话导出为便携会话包；目标文件已存在时拒绝覆盖。`import-conversation --input <文件>`：在另一台 RetainNote 导入并创建新对话。两条命令只连接本机 HTTP Loopback 服务，可用 `--url` 或 `RETAINNOTE_URL` 指定地址；文件和导入请求上限为 4 MiB。
- 标签这类列表：用逗号分开（`--tags 量子化学,基组`，中文逗号也行），或者把参数写几次（`--tags 量子化学 --tags 基组`），或者写 JSON 列表（`--tags '["量子化学","基组"]'`）。空格不分开，一个标签里可以有空格。`retainnote help <命令>` 里也写着。
- 成功时结果（JSON）打在标准输出，退出码 0；出错时 `{"error":"…","code":"…","hint":"…"}` 打在标准错误。未知命令退出码 2，其他错误退出码 1。

`bin/retainnote` 可执行脚本支持软链接安装，并通过当前 `PATH` 查找 Node.js。由 GUI 或受限进程启动且找不到 Node 时，可设置 `RETAINNOTE_NODE` 指向 Node 可执行文件。

例子：

```sh
# 看页面树，只展开两层，最近改过的同级页面排在前
retainnote page-tree --sort modified --depth 2 --compact true

# 按关键词找笔记，或只看目录的前 10 条
retainnote search-pages --query "计算方法" --limit 5
retainnote list-pages --limit 10 --fields slug,title,description

# 在当前文章下面新建一页，正文来自文件
retainnote create-page --title 基组的选择 --parent "$RETAINNOTE_ARTICLE" --body "@basis.md"

# 正文从标准输入来
echo '先算一遍。' | retainnote update-page --slug note-20261021-120000 --body -

# 同一页的几处正文一起改
retainnote edit-page --slug hf-project --edits '[{"old":"基组 A","new":"基组 B"},{"old":"能量待补","new":"能量为 −76.41 Hartree"}]'

# 排在另一页后面
retainnote move-page --slug note-20261021-120000 --parent hf-project --after note-20261021-115900

# 把「计算方法」这一节拆成子页面
retainnote split-page --slug hf-project --heading 计算方法

# 检查、发布、提交（不推送）
retainnote check-page --slug hf-project
retainnote publish-page --slug hf-project
retainnote commit-page --slug ji-zu-de-xuan-ze --message "content: 基组的选择"
```

## 全部操作

MCP 工具名和命令一一对应（下划线换成连字符）。参数后面带 `?` 的可以不给。`slug` 是页面的文件夹名，也是它网址的最后一段。

| MCP 工具 | 命令 | 参数 | 做什么 |
|---|---|---|---|
| `list_pages` | `retainnote list-pages` | `parent`?、`kind`?、`draft`?、`limit`?、`fields`? | 按标题列出页面。用 `limit` 限制条数，用 `fields` 指定字段（CLI 用逗号分隔，MCP 用数组）。 |
| `page_tree` | `retainnote page-tree` | `sort`?、`references`?、`depth`?、`compact`? | 页面树。默认按侧栏排序，`modified` 和 `references` 可按修改时间或反链页面数排列同级页面。每页带 `modified`（毫秒时间戳）、`childCount` 和有上级时的 `parent`、`parentTitle`。有同名页或数据库无标题时给 `displayTitle`，原来的 `title` 和 `slug` 保留。按反链数排序或指定 `references: true` 时，`referenceCount` 表示链接到此页的不同页面数。`depth: 1` 只看顶层，`compact: true` 省略地址和空的 `children`。 |
| `read_page` | `retainnote read-page` | `slug`、`outline`?、`heading`?、`blocks`?、`lines`?、`offset`?、`limit`? | 读一个页面：完整的 Markdown（含开头的属性）、属性、属性里的问题；有附件时带 `files`（个数和前 10 个路径）。`outline` 只要目录，`heading` 只读一节。`firstLine` 是这一段的第一行在 `index.md` 里的行号；`lines: true` 时用 `numbered`（每行「行号、制表符、原文」）代替 `source`，注明出处时直接照抄行号。`blocks: true` 按块读：每块带编号、类型和 Markdown，列表、引用等再列出里面的块；这时 `offset` 从第几块算起。 |
| `search_pages` | `retainnote search-pages` | `query`、`limit`?、`under`?、`tag`?、`draft`?、`title_only`?、`modified_after`?、`modified_before`? | 后六个是筛选：某一页和它下面的、某个标签、草稿或已发布、只看标题、改动时间。 找标题或正文里有这些字的页面（空格隔开的几个词都要有），标题里有的在前，每篇带上出现的几行。查的是 RetainNote 存下的各页文字（笔记文件夹的 `.retainnote-cache/text-index.json`），只重读改过的页面。 |
| `search_passages` | `retainnote search-passages` | `query`、`limit`?、`scope`? | 按词找段落。按 BM25 给段落打分，少见的词、几个词在一起的排在前面。连续 3 到 6 个汉字的短语要求覆盖大部分相邻字对，过滤零碎匹配。每段带页面、标题、行号和开头几行，`scope` 可限定在一页及其子树。 |
| `semantic_search` | `retainnote semantic-search` | `query`、`limit`?、`kinds`? | 按意思找：默认只查笔记页面和资料库文件。只有明确传 `kinds: ["chat"]` 才查 AI 对话，也可传 `page`、`drive`、`chat` 的组合。每段带来源和正文。要在 RetainNote 的「设置 › AI › 按意思搜」里设好向量模型；索引由开着的 RetainNote 在后台建，这个命令只搜。 |
| `backlinks` | `retainnote backlinks` | `slug`、`summary`? | 列出链接到这一页的页面和每处链接的行号及上下文。带 `--summary true`（MCP 传 `summary: true`）时，返回去重后的引用页面数 `referringPages`、已发布数 `publishedPages`、草稿数 `draftPages`、链接次数 `mentionCount` 及原列表 `backlinks`。 |
| `list_templates` | `retainnote list-templates` | — | 列出个人和内置模板，返回模板 ID、名称、简介和默认标题。 |
| `create_page` | `retainnote create-page` | `title` 或 `template`，以及 `parent`?、`body`?、`tags`?、`slug`?、`order`?、`icon`?、`heroImage`?、`props`? | 新建一个草稿页面。可先用 `list_templates` 查模板 ID，再传 `template`；模板提供标题、正文和标签，显式传入的 title/body/tags 覆盖它们。可一次设置同级顺序、图标和封面路径；正文或封面引用父页的 `img/`、`assets/` 文件会复制过来。给了 parent 就放在那个页面下面并按需添加页面链接；数据库父页的新页面成为一行，`props` 是这一行的值。文件夹名自动起，也可以用 slug 指定。 |
| `update_page` | `retainnote update-page` | `slug`、`body`?、`title`?、`description`?、`tags`?、`icon`?、`heroImage`?、`props`? | 改一个页面：`heroImage` 换封面（这一页里已有的图）；body 换掉整个正文；title、description、tags、icon 改属性；`props` 改它在数据库里那一行的值（只改给出的列，`null` 去掉）（改了 title，别的文章里文字是旧标题、指向它的链接跟着改成新标题）。改之前的版本存进它的历史版本；RetainNote 里开着这篇时，作者会看到改动并逐处接受或拒绝。返回 `slug`、`address`（页面地址）、`revision`、`modified`（毫秒时间戳）和 `problems`；用同一份内容再调一次不重复写入、返回同样的 `revision`。 |
| `edit_page` | `retainnote edit-page` | `slug`，以及 `edits` 或 `old`、`new`、`all`? | 局部改正文。`edits` 最多 100 条（CLI 用 JSON 数组），每条填 `old`、`new`，可选 `all`。每条都按同一份原文匹配。找不到、匹配多处（除非指定 `all`）或范围重叠时整批取消。一次保存并保留修改前的历史，返回原文行号、匹配次数、修改前后片段和保存后的 `revision`。 |
| `edit_blocks` | `retainnote edit-blocks` | `slug`、`edits`、`child_pages`? | 按块改正文，最多 100 处，全做或全不做，其余部分一个字节都不变。写法见[按块改正文](#按块改正文)。 |
| `move_blocks` | `retainnote move-blocks` | `slug`、`to`、`heading` 或 `id`+`through`?、`before`/`after`/`section`/`at`? | 把几块或一整节移到另一页，脚注、图片和附件一起带走，两页一起改好或都不改。写法见[按块改正文](#按块改正文)。 |
| `set_cell` | `retainnote set-cell` | `slug`、`row`、`column`、`value`（或 `cells`）、`table`?、`section`? | 改 Markdown 表格的一格；`cells` 一次改同一个表格的几格（每格写 `row`、`column`、`value`），全做或全不做。`table` 写编号，或写 `#2` 表示那一节（没给 `section` 就是整页）的第 2 个表格；返回的 `table` 是改完后的新编号，可以直接接着用。行写第一格的文字或数字（1 是表头下第一行，0 是表头），列写表头的文字或数字；分不清时写 `#2`。竖线自动转义，换行写成 `<br>`。整页或那一节只有一个表格时不用给编号。 |
| `create_database` | `retainnote create-database` | `title`、`parent`?、`columns`?、`show`?、`slug`? | 新建一个数据库：它自己是一页（`type: database`），下面的页面是各行；`columns` 是列（`{"name", "type", "options"}`）。给了 parent 就在那一页末尾放一个显示它的块（`show: false` 不放）。 |
| `read_database` | `retainnote read-database` | `database`、`view`?、`where`?、`sort`?、`query`?、`offset`?、`limit`? | 读一个数据库：列、视图（id、名字、类型和各自的设置，没写的就是默认）、各行（slug、标题、`props`）。`view` 按那个视图的筛选和排序；`where` 是条件列表（`{"column", "op", "value"}`，op 用 contains、is、gt、before、any、checked、empty……或 `= != > <`；日期的值也能写 today、this-week 这样的词；要「或」写条件组 `{"match": "any", "rules": [条件…]}`），`sort` 换掉排序，`query` 在标题和值里找字；默认 50 行，带 `next`。给只显示了一个数据库的页面也行。 |
| `set_row_props` | `retainnote set-row-props` | `rows`、`props`?、`title`? | 改同一个数据库里一行或几行（最多 100）的值：按列的类型检查（数字、勾选 true/false、日期 YYYY-MM-DD、单选一个、多选列表），一个不对就都不改；`null` 清空；单选、多选的新选项加进列里。`title` 只在改一行时给。和表格里改一格一样写（存历史）。 |
| `edit_database` | `retainnote edit-database` | `database`、`ops` | 按顺序做几步：`add_column`、`rename_column`、`remove_column`、`set_type`、`add_options`、`add_view`、`update_view`、`remove_view`、`rename`（数据库的名字）、`add_row`、`remove_row`（进回收站）；一步不行就全部不改。改列名时视图的设置和各行的值跟着改。视图能设 `name`、`type`（`table`、`board`、`gallery`、`calendar`、`timeline`、`list`、`chart`）、`where` 和 `sort`（写法同 `read_database`，筛选的值也要对得上列）、`group`、`columns`（只显示这些列）或 `hidden`、`wrap`、`widths`、`calcs`、`openAs`、`cover`、`cardSize`、`calendarBy`（日历、时间线按的日期列，也是开始）、`endBy`（结束的日期列，`null` 去掉）、`timelineScale`（`week`、`month`、`quarter`、`year`）、`timelineTitles`（`false` 收起左边的标题栏）、`chart`（图表画什么：`kind`、`x`、`by`、`calc`、`y`、`series`、`grouped`、`hideEmpty`、`logX`、`logY`，写法见[数据库](writing/database.md#图表)）；改时没给的不动，最后一个视图不能删。命令行的 `--ops` 写 JSON。 |
| `move_page` | `retainnote move-page` | `slug` 或 `slugs`、`parent`?、`before`?、`after`? | 把页面放到另一个页面下面（parent），或放到最上层（parent 为空）；给了 before 或 after（同一个上级下面的页面）就排在它前面或后面。不能放到它自己或它下面的页面下面。`slugs` 一次移几页，有一页不能移就都不移。移进数据库就成了它的一行，规则和界面里[把行移到别处](writing/database.md#把行移到别处)一样：同名的列带着值，没有的列值留在页面里，返回的 `without` 写着是哪几列。 |
| `rename_page` | `retainnote rename-page` | `slug`、`to` | 改页面的文件夹名（也就是网址）；别的页面里指向它的链接跟着改。已经发布的页面改名后旧网址会失效。 |
| `duplicate_page` | `retainnote duplicate-page` | `slug`、`title`?、`parent`? | 复制一页，和界面里的「复制一份」一样：正文、属性、图片和其他文件复制到新文件夹（原文件夹名加 `-copy`），原页不变。新页是草稿，日期是今天，标题默认是原标题加「（副本）」，和原页同一个上级；给了别的 `parent` 就像 `move_page` 那样放过去。不带下面的页面，所以复制数据库只有列和视图，没有各行。返回 `slug`、`address`、`title`、`parent`、`draft`、`from`（原页）、`revision`、`modified` 和 `problems`。 |
| `split_page` | `retainnote split-page` | `slug`、`heading` | 转成子页面：把某个标题开始的一节（到下一个同级或更高级的标题为止）变成这一页下面的新页面，标题作新页面的标题，用到的图片数据一起复制，原处留一条指向它的链接。 |
| `merge_page` | `retainnote merge-page` | `slug` | 并入上级页面：把这一页的正文作为一节放回上级页面（替换上级里指向它的那条链接，没有就接在末尾），它下面的页面挂到上级下面，指向它的链接改指向上级，它自己移到回收站。 |
| `delete_page` | `retainnote delete-page` | `slug`、`children`? | 把页面移到回收站（30 天内能用 restore_page 恢复）。children 为 delete（默认）时连同它下面的页面一起；为 lift 时只删这一页，下面的页面挂到它的上级下面。 |
| `list_trash` | `retainnote list-trash` | — | 回收站里的页面。 |
| `restore_page` | `retainnote restore-page` | `trashed` | 从回收站恢复一个页面。 |
| `check_page` | `retainnote check-page` | `slug` | 发布前检查属性、图片、页面链接、公式、文献双向引用、widget 的 `@file`、上级页面和可信构建插件的静态规则。error 阻止发布，warning 提醒但可以发布。 |
| `list_apps` | `retainnote list-apps` | — | 作者的小程序：名字、文件夹、一页网页还是项目（项目代码在哪）、它给文章的块。 |
| `app_status` | `retainnote app-status` | `id` | 查看小程序页面是否已连上桥接（`pageOpen`）、最近桥接调用和页面错误，以及开发服务器状态与输出。单页应用的 `state` 为 `not-required`（要 RetainNote 开着）。 |
| `list_repos` | `retainnote list-repos` | — | 「代码仓库」里的仓库：RetainNote 自己的（`repos/`）和作者添加的本机仓库，各自的路径、说明、分支、最近提交、没提交的改动、语言。 |
| `add_repo` | `retainnote add-repo` | `path`，或 `found` | 把本机已有的 git 仓库加进「代码仓库」（只记路径）；`found: true` 先列出常见位置里还没加的。 |
| `create_repo` | `retainnote create-repo` | `name`、`description` | 在 `repos/` 里新建一个仓库（git、README、第一次提交）；代码写进仓库，不写进笔记。 |
| `remove_repo` | `retainnote remove-repo` | `id` | 把加进来的本机仓库从列表拿掉，文件夹不动。 |
| `read_conversation` | `retainnote read-conversation` | `id`、`turns`? | 读一个 AI 对话（`chats/<id>/`）最近几轮：作者说的话、AI 最后的回答、用了几个工具、对话里记下的通知。只读。 |
| `tell_author` | `retainnote tell-author`（或 `retainnote tell "标题" --body …`） | `title`、`body`?、`urgent`?、`conversation`? | 主动告诉作者一件事：放进 RetainNote 的「助手」，作者不在电脑前时发到 QQ（`urgent` 免打扰时也发）。只在作者要你告诉他、长任务做完或卡住时用。`conversation` 默认是 AI 所在的对话（RetainNote 起的 agent 环境里有 `RETAINNOTE_CONVERSATION`）。同一个对话每分钟最多一条，一天最多 20 条，多了拒绝。要 RetainNote 开着（环境里的 `RETAINNOTE_URL`，或 `.retainnote-cache/server.json`）。 |
| `block_guide` | `retainnote block-guide` | `kind`? | 查块怎么写。不给 `kind` 列出全部种类，每种一行；给名字或代码块语言（`retainnote block-guide 分子`、`xyz`、`表格`、`提示块`、`小程序`）返回格式、全部参数、能照抄的例子、常见错误、和相近的块怎么选；没有这种就给名字最接近的几个。控制树上是 `/pages/block-guide`。 |
| `preview_page` | `retainnote preview-page` | `slug`、`from`? | 逐块描述页面。自带的块说明读不读得出来：三维分子用画它的同一个解析器读（「分子（xyz），3 个原子，能画，三维」「分子（sdf）读不出来：第 4 行：……」），二维分子要浏览器里的 RDKit 才知道，写「要在页面里看」；写错、写错地方的参数逐个指出。HTML 说明编辑器里哪些显示成源码、博客上会去掉哪些标签和属性。`citations` 显示整篇文章实际采用的文献编号和对应的键，`mathWarnings` 给出该块的公式诊断和原文行号。第一页另附发布检查结果；后续切片沿用整篇文章的编号和宏。控制树上是 `/pages/preview-page`。 |
| `check_widgets` | `retainnote check-widgets` | `slug`、`widget`?、`steps`? | 把页面里的交互模块在后台浏览器（Playwright 的 Chromium；它要的那版没下载时用它缓存里最近的一版，都没有才用本机的 Chrome）里真的运行一遍：每个的报错（模块源码的第几行）、控制台的错、画出来多高（框的大小照 fence 的 `height`、`fixed-height`、`width`；固定高放不下时 `scrolls` 说多出多少像素）、显示的字、画布有几个是空的、一张截图（存在文章的 `ai/shots/`）。给 `steps`（和 `widget`）时，加载完后像作者那样一步步做（`click`、`set` 滑块和输入框、`check`/`uncheck`、`press` 按键、`wait`），每步之后给显示的字、这一步新出的错和一张截图（`widget-N-step-K.png`）；命令行写 `--steps '[{"click":"text=下一步"}]'`。给看不到页面的 AI 验自己写的模块。 |
| `publish_page` | `retainnote publish-page` | `slug` | 发布：先做发布前检查，有 error 就不发布；草稿改成已发布；文件夹名还是自动起的就按标题改成可读的网址（链接跟着改）。推送到 GitHub 之后网站才更新。 |
| `unpublish_page` | `retainnote unpublish-page` | `slug` | 撤回发布：改回草稿，下次构建后从博客上消失。 |
| `commit_page` | `retainnote commit-page` | `slug`、`message` | 把这一页的文件夹提交到 git（连同已经删掉的页面的文件夹），不推送。 |
| `git_status` | `retainnote git-status` | — | git 里还没提交的页面：changed 是有改动的页面（new 为新页面），vanished 是已经删掉的页面。 |
| `page_changes` | `retainnote page-changes` | `slug`、`since`?、`name`? | 一页改了什么：现在和以前的一版逐行比，每处给行号、去掉的行、加上的行。不给 `since`、`name` 就和最近存的一版比；`since` 和那以后最早存的一版比，自己写的约每 10 分钟存一版，所以是近似的。 |
| `list_history` | `retainnote list-history` | `slug` | 一个页面存下的历史版本（写作时每 10 分钟自动存的，每次被外部改动前、恢复前存的），新的在前。 |
| `read_history` | `retainnote read-history` | `slug`、`name` | 读一个历史版本的完整 Markdown。 |
| `restore_history` | `retainnote restore-history` | `slug`、`name` | 把正文恢复成某个历史版本；标题、上级、顺序、草稿状态、数据库里的值保持现在的。恢复前的版本先存进历史，返回的 `kept` 是它的名字，用它再恢复一次就退回来。正文一样时不写入（`restored: false`）。页面正被别处改动时拒绝，正文不动。没有这个版本时 `code` 是 `VERSION_NOT_FOUND`。 |
| `list_pending_review` | `retainnote list-pending-review` | `slug`? | 待看：AI 改过、作者还没看过的页面（改动的文件、是谁改的、时间）。给 `slug` 只看这一页还在不在待看（`pending`）。要 RetainNote 开着才准（关着时这份名单不更新）；编辑器内逐处接受/拒绝报不出来。 |
| `search_drive` | `retainnote search-drive` | `query`、`limit`? | 在资料库（作者选的本地文件夹，放论文、数据等）里按文件名和文字找文件；给出资料库的路径和每个文件在里面的路径。 |
| `add_file` | `retainnote add-file` | `slug`、`name`?、`content` 或 `url`、`replace`? | 给一页放一个附件：文字内容，或公开网址上的文件（最大 50 MB，本机和内网的网址不行）。图片进 `img/`，别的进 `assets/`。同名时编号，`replace: true` 才换掉（旧的进文件历史）。只放文件，返回 `path` 和能写进正文的 `markdown`。 |
| `list_files` | `retainnote list-files` | `slug` 或 `name`、`offset`?、`limit`? | 页面的附件（`img/`、`assets/` 里的文件）。给 `slug` 列一页的；不给时按文件名 `name` 在所有页面里找，空格隔开的几个词都要有，不分大小写、全角半角和空格，`*` 当空格。每个文件给路径、种类、大小、修改时间和 `used`（正文第几行用到它）。默认 50 个，带 `total`、`next`。 |
| `search_files` | `retainnote search-files` | `query`、`slug`?、`offset`?、`limit`? | 在附件的内容里找字（表格、Word、PPT、PDF、文本、日志、分子文件），给出页面、路径和命中的几行：`line` 是行号，可作 `read_page_file` 的 `offset`；表格给工作表名。和 ⌘K 用同一份索引，RetainNote 没开时命令自己读。文件里内嵌的图片数据（base64）不算在内。`indexing: true` 是还没读完，过会儿再搜；`unread` 是读不了的文件和原因。 |
| `read_page_file` | `retainnote read-page-file` | `slug`、`path`、`sheet`?、`range`?、`offset`?、`limit`? | 读一个附件。见[读附件](#读附件)。 |
| `clip_url` | `retainnote clip-url` | `url`、`parent`?、`link`?、`link_after`? | 剪藏网页：把网址上的文章（正文转成 Markdown，图片保留为链接，公式保留）存成一个新的草稿页面，属性里记下 `source`（来源网址）和 `site`（网站）。正文太短（要运行 JavaScript 的网页）先用后台浏览器打开再读，还读不到就说明原因。约 2.4 万字以上截断。 |
| `web_fetch` | `retainnote web-fetch` | `url`、`offset`?、`limit`? | 读一个网页：HTML 转成可读的 Markdown，别的文字照原样；一次一部分（默认 2.4 万字），带 `next`。 |
| `web_search` | `retainnote web-search` | `query`、`limit`?、`allowed_domains`?、`blocked_domains`? | 网上搜索：明确的 GitHub/开源项目查询优先搜 GitHub 仓库，其他查询用 DuckDuckGo；可配置 SearXNG 备用。返回标题、网址、摘要；可以只要或不要某些网站的结果。 |

MCP 服务里只给 AI 面板里的 AI（凭对话的令牌，只在那个对话做事时能用）、pi 直接有的工具，命令行里没有：

| 工具 | 参数 | 做什么 |
|---|---|---|
| `set_timer` | `name`、`instruction`、`schedule` | 给自己设定时：`{"kind": "once", "in_minutes": 30}` 或 `{"kind": "once", "at": "YYYY-MM-DDTHH:MM"}`（本机时间）、`{"kind": "daily", "time": "09:00"}`、`{"kind": "weekly", "days": [1, 3], "time": "09:00"}`（1 是周一）、`{"kind": "every", "minutes": 120}`（最少 60）。到点在这个对话里发「[定时提醒] …」和 instruction。是一个定时任务，作者在「对话记录 › 定时任务」里看得到、能删。 |
| `watch_page` | `page`、`subtree`?、`quiet_minutes`?、`instruction`?、`name`? | 盯着一页（默认连下面的页面）：有改动、停手 `quiet_minutes`（默认 10）分钟后在这个对话里发「[页面有改动] …」，写着哪些页面改了；这个对话自己做事时改的不算。 |
| `list_timers` | — | 这个对话设的定时和盯着的页面，带现在的时间。 |
| `cancel_timer` | `id` | 取消这个对话的一个定时或盯着的页面。 |

限制：一个对话同时最多 5 个没到点的定时、盯 5 处，所有对话加起来 40 个没到点的，一天最多设 20 个；最早 1 分钟以后、最远 90 天；只读的对话和委派出去的子 AI 不能设。

`RETAINNOTE_GITHUB_TOKEN` 可选。GitHub 搜索不填 token 也能用，填公开只读 token 可提高 API 限额。DuckDuckGo 出错或没有匹配结果时，可用 `RETAINNOTE_WEB_SEARCH_FALLBACK_URL` 指向启用了 JSON 格式的 SearXNG 搜索接口（通常是 `https://searx.example/search`）；RetainNote 会请求 `?q=...&format=json`。未配置时不请求备用服务。`RETAINNOTE_WEB_SEARCH_URL` 仍可覆盖 DuckDuckGo HTML 搜索页地址。

## 规矩

- 新建的页面都是草稿。文件夹名自动起（`note-…`），发布时按标题换成可读的网址，指向它的链接一起改好。
- 每次改页面之前，原来的版本先存进这一页的历史版本（`ai/history/`），可以在 RetainNote 里找回。
- 删除是移到回收站，30 天内能恢复。
- 发布前一定做检查，有会让博客构建失败的问题就不发布。
- 可以提交到 git，但**不会推送**；推送由作者做。
- 读网页（`clip_url`、`web_fetch`、`web_search`）不读本机和内网的地址（localhost、私有 IP、带用户名密码的网址，以及域名解析到这些地址的），读过的网页 15 分钟内不重新下载。
- 块怎么写用 `block_guide` 查，不用翻源码。作者自己的写作约定可以放在笔记文件夹的 `blog/AGENTS.md`，细节放在那里 `.agents/skills/` 的技能里；这个文件不一定有，RetainNote 不会自动创建，外部 MCP 的说明只在它存在时才提到它。

## 读附件

`read_page_file` 只读页面 `img/`、`assets/` 里的文件；`../`、绝对路径、符号链接、`ai/` 都拒绝。`path` 只写文件名也行，要在这一页里不重名。结果都带 `file`（绝对路径），要用程序处理时直接交给它。

- **表格**（xlsx、xlsm、xls、ods、csv、tsv）：`sheets` 里每个工作表有 `rowCount`、`columnCount`、`headerRow`、`header`、`from`、`rows`、`next`。`header` 是第一个有内容的行，每一页都带。`rows` 从第 `from` 行起一行一个列表：数字是文件里存的精度，公式是存下的值（没存就给 `=公式` 并在 `note` 里说），日期写成 `YYYY-MM-DD`，空单元格是 `null`（行尾的省略），空行是 `[]`；合并的单元格只有第一格有值，范围在 `merges`。CSV 的每格都是原文，`007` 不会变成 7。
- `sheet` 选工作表，`range` 选范围（`B2:D20`、`A:C`、`2:10`），`offset` 是工作表里的行号。隐藏的工作表只列在 `hiddenSheets`，写明名字才读。
- **PDF、Word、PPT** 给文字；**文本、日志、分子文件**给原文（认 UTF-8、UTF-16、GBK）。`offset`、`limit` 按行算。
- **图片**只给尺寸。读不了的给 `readable: false` 和 `reason`。
- 一次最多约 4 万字符，`next` 不是 `null` 就传给 `offset`。表格文件上限 25 MB，PDF 和 Word 100 MB，纯文本不限大小。超过 2 MB 的表格只解析到要的那几行，行数按文件自己写的算。
- 读 PDF 要本机有 `pdftotext`（poppler），或用环境变量 `PDFTOTEXT` 指明。

## 加一个新操作

在 `src/retainnote/ops/retainnote-ops.mjs` 里写好操作，再在 `src/retainnote/ops/operations.mjs` 的表里加一项（名字、说明、参数的 JSON schema、怎么调用）。命令行和 MCP 都从这张表读，不用分别改。测试在 `tests/retainnote-ops.test.ts`。

## 给块写说明（block_guide）

- **插件的块**：说明放在插件自己的文件夹（`plugins/<名字>/guide.mjs`），由 `build.mjs` 注册块时一起交出去：`ctx.blocks.register({ name, fence, remark, guide })`。后端本来就为发布检查载入 `build.mjs`，所以不碰插件的浏览器代码，也没有另外的名单；装进 `plugins/` 的别人的插件同样有效，没给说明的在目录里写着「没有提供写法说明」。字段见 `packages/kernel/blocks.d.mts` 的 `BlockGuide`：`name`、`words`（别的叫法）、`when`、`format`、`options`（`in` 说写在代码块那一行还是块里，`ok` 判断值对不对，`preview_page` 用它指出写错的参数）、`examples`、`mistakes`、`choose`。
- **预览**：块可以再给 `preview(node, article)`，返回几句话说它画成什么（例子见 `plugins/chemistry/guide.mjs`）；不给时 `preview_page` 说名字、行数和发布检查在这一块发现的问题。不开浏览器就不知道的，要写明「要在页面里看」。
- **只在编辑器里有的块**（没有 `remark`）：也要有 `build.mjs`，`fence: []` 只交说明（例子见 `plugins/run-blocks/`）。
- **Markdown、提示块、分栏、公式、文献、HTML 等**：在 `src/retainnote/server/articles/core-block-guides.mjs`。
- 测试 `src/retainnote/server/articles/block-guide.test.mjs`：每个例子都过一遍发布流程和预览，内置插件有块没说明就失败。加例子时在 `DRAWN` 里写它在博客上应该成为什么。

## 按块改正文

`edit_blocks` 的 `edits` 每条写一个 `op`：

| `op` | 写什么 | 做什么 |
|---|---|---|
| `insert` | `markdown`，加上 `before`、`after`（编号）或 `section`（标题）、`at`（`start`、`end`，默认 `end`） | 插入。只给 `at` 就是整页的开头或末尾 |
| `move` | `id`、`through`?，加上位置（写法同 `insert`，整页末尾要写明 `at: "end"`） | 在这一页里移动，内容原样搬走。`through` 是连续几块的最后一块，和 `id` 在同一层；移一整节就从标题写到这一节最后一块 |
| `replace` | `id`、`markdown` | 整块换掉，可以换成几块 |
| `replace_text` | `id`、`old`、`new` | 改这一块里的几个字，`old` 在块里恰好出现一次 |
| `delete` | `id` | 删除 |

```sh
retainnote read-page --slug hf-project --blocks true --heading 结果
retainnote edit-blocks --slug hf-project --edits '[{"op":"insert","section":"结果","markdown":"能垒 12.3 kcal/mol。"}]'
retainnote set-cell --slug hf-project --section 结果 --row HF --column 能量 --value -76.41
```

- 编号由 `read_page` 加 `blocks: true` 给出，只用来接着改，不要保存。里面的编号都按改之前算；改过的块在结果的 `ids` 里给新编号，没改的旧编号继续能用。
- 写了这一条用不上的键（例如把 `section` 写成 `heading`）会拒绝，什么都不改。所有工具都一样：不认识的参数会报错，不会忽略。数字、是否、列表写成了文字（`"20"`、`"true"`、`"[…]"`）照意思收下。
- `edit_page` 找不到原文时返回 `TEXT_NOT_FOUND`；只差引号、空格或标点时，`candidates` 给出正文里的写法
- 放在列表项旁边，或者替换列表项时，内容写成 `- 内容`；符号、编号和松紧跟着原来的列表。
- `move` 只调整外层的引用前缀、缩进和列表符号。列表项移出列表就自成一个列表，保留原来的符号和编号；移到别的列表项旁边就用那个列表的符号，整个列表移过去也拆成项。其他块不能放在列表项之间。
- `move` 移到原来的位置，正文不变，结果里写 `unchanged: true`；移到自己里面、同一块又移又改、放在同一次也要移走的块旁边，都会拒绝。放在同一次被删或被替换的块旁边，就落在它原来的位置。
- 页内移动子页面的块不影响那个页面，不用写 `child_pages`。
- 页面读过以后被改了、认不准是哪一块时，什么都不改，`candidates` 里给出可能的几块和新编号，挑对的重发。
- 移到另一页用 `move_blocks`：移一整节写 `heading`，移几块写 `id`、`through`，放的位置写法同 `insert`。脚注、链接定义、图片和附件一起带走，和那一页重名而内容不同的自动改名（结果里的 `renamedNotes`、`renamedFiles`）；子页面的块移过去，页面也挂到那一页下面（`movedPages`）。两页一起改好，中断了下次接着做。指向原页标题的链接（`#标题`）不改。
- 去掉子页面的块要写明 `child_pages`：`keep` 只去掉块，`trash` 把那些页面移到回收站。

被拒绝时返回 `code`、`hint`（下一步怎么做），有的带 `candidates`：

| `code` | 什么时候 |
|---|---|
| `PAGE_NOT_FOUND` | 没有这一页 |
| `INVALID_ARGUMENTS` | 参数不对 |
| `BLOCK_CHANGED` | 这一块变了或不在了 |
| `AMBIGUOUS_TARGET` | 有几处都像，或有重名的标题 |
| `STRUCTURE_CHANGED` | 会牵动别的块，例如内容里有没合上的代码块，或去掉了正文还在用的脚注 |
| `CHILD_PAGE_AFFECTED` | 会去掉子页面的块，没写明怎么办 |
| `PAGE_BUSY` | 别的程序正在写这一页，稍后重试 |
