# 给运行中的 RetainNote 更新一个模块

适用于用 [desktop-build](../desktop-build/build.mjs) 打出的 Electron 生产包。第一次要把发布公钥打进整包，之后可以单独发布下表中的模块。未配置公钥的安装包仍按原方式运行，不检查更新。

## 首次安装

1. 在受控的发布机上准备 Git 仓库外的新目录。只执行一次 `npm run hot:keys -- <新目录>`。把生成的私钥留在发布机上，保护方法见[签名与分发](SECURITY.md)。
2. 在正常的桌面打包命令后加 `--update-key <public.pem>`。需要后台下载时再加 `--update-feed <HTTPS地址>`。构建机也能用 `RETAINNOTE_UPDATE_KEY_FILE` 和 `RETAINNOTE_UPDATE_FEED` 指定这两项。没有配置外部地址时仍可在本机发布。
3. 启动新桌面包。第一次升级若仍连接不支持空闲交接的旧 AI 进程，先等所有回答、审批和写入结束，按现有桌面升级流程把 AI 也切到新版。不要让两个 AI 同时写同一份记录。

## 本机发布

以下命令都在仓库根目录执行。命令里的文件名用实际密钥位置替换。发布和接收进程默认共用本机应用数据目录 `blog.retainnote.app/module-updates`。测试进程可用 `RETAINNOTE_UPDATE_DIR` 另设目录，命令行以 `--dir` 优先。

```sh
npm run hot -- list
npm run hot -- publish page-tree ai-toolbar --key <private.pem>
npm run hot -- status --key <public.pem>
npm run hot -- rollback page-tree --key <private.pem>
npm run hot -- restore ai-toolbar --key <private.pem>
```

- `publish` 只编译指定入口，签名后暂存。一次指定多个模块时每个模块独立验证和切换，发布者需要保证过渡期间的兼容性。
- 在已跟踪文件无改动的分支上，`publish --since <上次发布提交> --key <private.pem>` 从该提交与 HEAD 的差异选择入口。文档和测试不触发更新。后端还会根据构建输入找到私有实现所属的模块。改到共享依赖、宿主接口等未登记的文件时会停下，先核对兼容性，必要时打整包。不会执行 Git 合并或推送。
- `status` 的 `active` 是已启用的发布号，`pending` 为等待启用的版本，`previous` 为前一版，`highest` 包括已拒绝的版本。0 表示没有相应的发布记录。界面需要开着正常模式的本机页面才能确认，未打开的视图在首次显示时仍有错误边界。某个窗口正在编辑时可能晚于其他窗口切换。
- `rollback` 把该机上一版内容作为新的更高版本重新签发，`restore` 签发恢复安装包内置实现的指令。二者均不修改笔记版本。检查状态时会看到新的发布号。
- 给多台机器分发时使用 `--out` 和递增的 `--version` 导出静态 JSON 文件。把文件放在构建时指定的 HTTPS 地址，详见[分发与故障恢复](SECURITY.md)。服务器不接收可执行文件上传。

## 可以单独更新的入口

| 模块 | 更新范围 |
|---|---|
| `ai-answer`、`ai-toolbar` | AI 回答正文与对话工具栏。对话流、输入框和草稿留在宿主 |
| `page-tree`、`side-tabs` | 左侧页面树和右侧栏标签 |
| `settings`、`settings-dialog` | 编辑偏好与设置弹窗。弹窗容器等已打开的表单关闭后再换 |
| `editor-toolbar` | 编辑器页头的图标和封面操作 |
| `editor`、`editor-board`、`editor-table`、`editor-calendar`、`editor-timeline`、`editor-list`、`editor-chart` | 数据库画廊、看板、表格、日历、时间线、列表和图表 |
| `compute-xtb`、`compute-crest` | 服务端任务命令、输出和完成通知。当前进程中的在途任务保留创建时版本 |
| `server-kernel` | 主服务的依赖规划、路由构建、HTTP 中间件和请求处理、WebSocket 握手分发及后续模块交接逻辑 |
| `server-runtime` | 后台任务、索引状态、事件循环等运行状态接口 |
| `server-plugin` | 自定义服务能力包，发布时加 `--entry <插件入口.mjs>`。入口导出 `capabilityPackages` 数组，可用独立 Cordis 上下文管理资源，见[示例和测试](../../src/retainnote/server/updates/backend.test.mjs) |
| `agent-host` | 独立 AI 进程。待空闲后交接，检查新进程身份和版本，启动失败时恢复前一版。切换期间连接可能短暂重连 |

## 主服务内核

首次部署需要安装支持 `server-kernel` 的桌面包。此后可以单独更新[内核](../../src/retainnote/server/core/kernel.mjs)。生产版使用下列命令。

```sh
npm run hot -- publish server-kernel --key <private.pem>
npm run hot -- status server-kernel --key <public.pem>
```

确认 `active` 与新发布号相同且 `pending` 为 0。使用 `rollback server-kernel` 返回上一版，或用 `restore server-kernel` 恢复内置版，再次核对状态。两者保留当前业务包的版本和工作区状态。

- `kernelApi = 1` 的 `createKernel` 在同步事务中从当前模块、服务和回调建立路由，不得重新安装业务模块、申请端口、修改共享对象或启动异步工作。加载器检查导出、接口版本、路由顺序和签名。失败时保留原版本。启动时也会检查已选内核，逐级退回可用版本。
- 在途 HTTP 请求继续使用进入时的内核。现有连接、事件订阅和任务由原服务持有。新请求、新握手和后续模块迁移交给新内核。与切换交错的异步资源准备会丢弃候选并重试。
- `router.mjs` 还由独立 AI 进程使用。`--since` 对该文件同时选择 `server-kernel` 和 `agent-host`，后者按自己的空闲交接流程更新。单独发布 `server-kernel` 不改变 AI 进程。
- 最小引导层负责首次安装、监听器、稳定服务引用、关服、验签和版本指针。它与共享协议、原生依赖及插件运行时仍随桌面包发布。签名代码拥有主服务权限，兼容性检查无法防止业务逻辑错误，发布前应运行隔离生产测试。

## 22 个独立后端包

[清单](../../src/retainnote/updates/backend-catalog.mjs)中的每个业务模块有一个 `backend-<名称>` 发布号。桌面构建将它们分别放在 `server-parts/backend-*.mjs`。每份更新包含自己的安装函数、路由和私有实现，运行时与内置包共用宿主提供的依赖。安装和路由的服务声明必须与已装版本一致。

22 个包都能在服务运行时切换下列实现。发布名加 `backend-` 前缀。

| 模块 | 在线升级范围 | 继续使用的资源 |
|---|---|---|
| `workspace`、`settings`、`articles`、`search` | 工作区、设置、笔记、搜索接口 | 根目录、写入队列、文件监听、索引 |
| `capabilities`、`browser` | 能力治理、控制树、规则扩展接口，浏览器和页面能力 | 注册表、审核记录、已开始的调用 |
| `ai`、`apps` | 主服务 AI 接口与转发、小程序路由、静态文件和代理 | AI 进程、小程序进程、已打开的流 |
| `monitor`、`updates` | 请求跟踪、业务更新分发 | 采样器、任务、更新队列和已加载的扩展 |
| `remote`、`collaboration`、`sharing` | 远程配对页与压缩策略、协同和共享的新 WebSocket 握手 | 证书、端口、已连接的客户端、协同文档和共享房间 |
| `events`、`repositories`、`drive`、`terminal`、`tasks`、`files`、`databases`、`plugins`、`mods` | 各自的 HTTP 路由 | 现有连接、运行中的任务和服务实例 |

```sh
# 查看目标。pack 只写出待检查的未签名包，输出目录必须尚不存在。
npm run hot -- list
npm run hot -- pack backend-articles backend-files --out <新目录>

# publish 从源码重新构建并签名。本机更新沿用安装时的公钥。
npm run hot -- publish backend-repositories --key <private.pem>
npm run hot -- status backend-repositories --key <public.pem>
npm run hot -- rollback backend-repositories --key <private.pem>
npm run hot -- restore backend-repositories --key <private.pem>
```

- 服务依赖、处理函数和路由契约都要兼容。安装和资源指纹都未变时直接切换处理逻辑。新请求使用新版本，已进入中间件的请求继续使用原来的中间件和路由。浏览器和页面能力一起校验并重新注册，旧审批只对应原来的调用。
- 安装指纹有变化时，22 个模块都能交接实例。资源工厂、异步初始化或其随包携带的依赖变化时，会在原服务中准备和切换新资源。新版本若依赖宿主没有提供的接口，需要先更新整包。切勿为消除等待而跳过指纹检查或重复运行安装函数。
- 看到 `pending` 时，包仍在等待。需要等待的写入、磁盘事件和索引处理结束后，宿主会自动重试。只有不声明交接协议的旧安装器仍会延后到启动时加载。启动时先验证签名和模块身份，再按依赖顺序装配，安装与路由登记成功后一次提交本批发布号。以目标版本成为 `active` 且 `pending` 为 0 确认生效。版本号已用但未启用时检查日志中的失败原因。
- 导入、声明、安装或路由登记失败时，加载器会尝试恢复失败模块的上一版。切换后的后台任务、已写入的数据及迁移副作用不在自动回退范围内。必要时用 `restore` 发布恢复指令。同样的生效条件适用于回退和恢复。
- `backend-ai` 管理主服务一侧的接入与进程启动，独立 AI 子进程仍用 `agent-host` 发布。`backend-updates` 负责业务侧的更新服务。验签、存储、调度、公共依赖和加载器随宿主发布。旧宿主首次引入本机制时要更新桌面包。

## 实例交接

全部 22 个模块使用相同的发布、查询和恢复命令。仅安装指纹变化时，宿主等需要交接的异步调用完成，复制模块提供的状态快照，运行新版的同步安装函数，校验通过后一起切换服务、路由、中间件和事件处理函数。依赖方一直持有同一个服务入口。长连接、后台任务和写入队列可以直接保留原对象。

资源指纹也发生变化时，先在版本事务外准备异步依赖，旧版继续服务。在事务内核对发布号、检查在途调用、接管当前状态并校验候选实例。提交成功后启用新版并清理旧版独占资源。准备失败、被新发布取代或登记失败会清理候选资源，原服务继续响应。恢复内置版同样从当前状态交接。

| 包 | 如何交接 |
|---|---|
| `backend-settings` | 迁移在线页面、离开记录，保留设备与草稿订阅、过期计时器、草稿写入队列和其他设置实例 |
| `backend-terminal` | 保留终端子进程、启动结果和票据确认通道，继续使用原端口 |
| `backend-remote` | 保留 HTTPS 监听器，复制配对状态、尝试次数、证书指纹和设备活跃时间，后续请求由新实例处理 |
| `backend-drive` | 交接全文刷新任务、更新时间和文件文字缓存 |
| `backend-repositories` | 重建仓库查询服务，已注入 AI 和接口的服务引用保持有效 |
| `backend-databases` | 等待写入、扫描和 AI 列任务结束，迁移自动更新记录与错误，保留订阅和旧数据库块转换结果 |
| `backend-workspace` | 保留笔记目录、资料库目录和测试环境设置，切换路径与程序环境的生成函数 |
| `backend-articles` | 迁移当前页、选区、远程标记和打开时间，保留笔记仓库、历史、监听器和备份 |
| `backend-tasks` | 保留任务队列、取消信号、输出和原订阅，任务继续执行 |
| `backend-capabilities`、`backend-browser` | 保留注册表、审核和规则实例。浏览器和页面能力一起校验并递增注册版本 |
| `backend-ai` | 复用现有 AI 进程或进程内会话，切换服务入口、转发或私有路由，不重复注册审批和页面监听 |
| `backend-monitor`、`backend-updates` | 在线替换采样器与更新管理器，保留采样历史、在途请求、扩展和发布队列 |
| `backend-search` | 等待正在执行的索引任务结束，重建索引服务和文件监听，保留进度订阅和笔记文件缓存 |
| `backend-mods`、`backend-plugins` | 替换文件监视、改装能力和插件服务绑定，保留已加载的插件和订阅 |
| `backend-apps` | 保留开发服务器、应用数据、包和订阅，切换代理、握手与检查点服务 |
| `backend-files` | 等待文件操作完成，保留预览缓存，切换文件服务和资源读取中间件 |
| `backend-collaboration`、`backend-sharing` | 交接文档、房间和连接，新版处理后续文档事件和握手 |
| `backend-events` | 已连接的事件流保留订阅和游标，通过当前版本发送后续事件 |

- 正在执行需要等待的写入或后台任务时，`pending` 会暂时保留，空闲后自动重试。状态无法转换、缺少资源、安装或校验失败时，旧实例继续服务。检查发布号和日志确认结果。
- 回退同样从当前状态开始转换。升级后产生的新状态需由新版的降级函数转换回旧格式。快照只存在于当前服务进程中，重启后仍按模块原有的持久化规则加载。数据库结构和业务数据不自动回滚。
- 宿主拥有的 HTTP 监听器、运行中的 AI 子进程和插件内核通过稳定引用交接。更换共享资源布局、宿主接口、共享库或原生程序时，需要更新宿主。首次使用交接流程也要先安装含该加载器的新版桌面包。

## 维护边界

- 新增可替换的界面先在[清单](../../src/retainnote/updates/catalog.mjs)登记，在宿主中用 `hotView` 保留控制器和共享对象。入口通过同目录的 `*.host` 获取宿主提供的依赖，React 和语言表由宿主共享。入口直接导入的 CSS 随签名一起切换。依赖新增全局样式、资源或接口时需更新宿主。
- 业务状态应放在视图外。视图自己的 React hooks 在替换时会重新建立。渲染错误能回退，事件回调的任意副作用、卡死、数据库结构变更和已执行的写操作无法靠换回代码撤销。
- 服务能力先批量校验，再切换新调用。等待中的旧权限不会授权新实现。已注册资源通过生命周期释放，进程内 ES 模块缓存可能保留到退出。高频开发仍建议使用 Vite。
- 改动 Electron、预加载桥、Milkdown 内核、共享协议、原生依赖、未登记的业务逻辑或签名公钥时走完整升级。不兼容时同步更新模块 API 与存储命名空间，或为新宿主使用新密钥。
- `?safe` 只让该页面跳过界面热更。要连后端和远程检查一起停用，使用 `RETAINNOTE_UPDATES_DISABLED=1` 重新启动桌面版。

## 回归

设置 `E2E_ISOLATED=1` 再运行 `npm run test:hot`，其中生产测试临时打包真实服务和页面、生成一次性密钥并使用测试笔记。未设置时跳过该浏览器测试。可用 `E2E_PORT` 指定 4400 以上空闲端口，默认 4786。另在仓库 Playwright 配置下跑 `hot-views.spec.ts` 检查选区、焦点、样式和延迟错误回退。
