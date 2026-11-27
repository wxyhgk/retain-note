# RetainNote AI 能力架构与验收标准

设计基线为 `08a5728`。第一期从写稿时的操作开始。作者在同一段桌面 AI 对话里问当前外观、调大正文字号，再从消息盒撤销。期间两个窗口应同步更新，笔记草稿应保留。再用一个测试插件验证安装、升级和停用能在同一段对话里生效。第二期用 PDF 和 CSV 交付检验同一套接口是否也适合文件产物。

## 现有基础与设计取舍

- `CapabilityRegistry` 已负责注册、版本、启停、参数验证、授权、确认和近期审计。可信服务端插件已经能通过宿主注册能力，Pi 每轮重新发现能力。虚拟路径层作为现有注册表的视图，负责把路径解析到操作 ID。这样启停、权限和审计随同一份包定义变化。 [注册表](../../src/retainnote/server/capabilities/registry.mjs) · [Pi 工具](../../src/retainnote/server/ai/capability-tools.mjs) · [插件接入](../development.md#ai-能力包)
- 设置已有共享的 `AppearanceSettings`、窗口事件和消息盒撤销。路径写入复用现有设置操作，撤销继续用同一设置服务。当前撤销按字段值比较，记录随进程结束失效。第一期按字段修订号比较，保护反复改回同值的情况，沿用进程内撤销期限。 [外观设置](../../src/retainnote/server/appearance-settings.mjs) · [设置能力](../../src/retainnote/server/capabilities/settings.mjs) · [撤销入口](../../src/retainnote/server/routes/notify.mjs)
- 报告交付已有 Pi 调用、附件持久化、卡片、预览和下载。第二期新增验证聚焦对话切换、事件重连和虚拟路径对工作流的实际帮助。 [Pi 集成测试](../../src/retainnote/server/ai/pi-agent.test.mjs) · [附件浏览器测试](../../tests/e2e/chat-attachment.spec.ts)
- 借鉴 AGFS 的资源挂载和 AgentFS 的可追溯操作。设置、笔记内容和生成文件仍交给各自服务负责。POSIX 兼容、通过 MCP 向外发布和 OS 级隔离各有独立验收时点。 [AGFS](https://github.com/c4pt0r/agfs) · [AgentFS](https://github.com/tursodatabase/agentfs) · [sandbox-runtime](https://github.com/anthropics/sandbox-runtime)

## 第一期接口

| 入口 | 契约 | 示例 |
| --- | --- | --- |
| `list(path)` | 返回当前调用上下文可见的一级子项，顺序按路径排序。目录由已启用包声明的资源推导。叶子给出路径、包版本、类型和可写性 | `list("/settings/appearance")` 显示 `text-size` 和 `theme` |
| `read(path)` | 返回资源声明的 JSON 值，使用同一个受控读操作 | `read("/settings/appearance/text-size")` 返回整数 `16` |
| `write(path, value)` | 按资源声明校验 JSON 值并转换为已有操作参数，返回操作结果 | `write("/settings/appearance/text-size", 18)` 调 `settings.set_text_size`，参数为 `{"textSize":18}` |
| `invoke(id, args)` | 以稳定操作 ID 调用动作，或沿用已有操作入口，执行时通过同一注册表 | 用 `files.show` 把成品交到对话 |

1. **资源声明。** 包随版本声明虚拟路径、对应的读写操作 ID、公开字段投影和写值到参数的映射。主题复用 `system`、`light`、`dark`；此处两类值都跟随现有外观枚举，字号当前为 `14、15、16、17、18、20`。注册时验证路径唯一、目录与叶子无冲突、目标操作属于该包且访问级别匹配。验证失败时旧版本继续工作。 [外观枚举](../../src/retainnote/common/appearance-values.mjs)
2. **路径。** 使用绝对虚拟路径，根为 `/`，首期路径段只用小写 ASCII 字母、数字和连字符，首字符为字母。拒绝空路径段、尾斜线、点段、反斜线、控制字符和百分号编码。合法但未挂载的路径返回 `unavailable`，格式或值错误返回 `invalid_input`。路径解析只查询注册表。业务文件由已有服务按其规则读取，虚拟路径不会被当成宿主文件名。
3. **授权。** 限制由宿主按本轮入口生成。远程、QQ 和自动化以测试替身验证只读上下文；模型参数里的 `desktop`、`readOnly` 或会话 ID 无法扩大权限。只读上下文仍可读公开资源，`list` 标记这些资源不可写。按路径或按 ID 发起的写入使用同一权限检查和审计。设置投影采用字段白名单，模型凭证、服务地址和宿主目录留在服务端。
4. **发现与生命周期。** 每轮可发现当时已启用的包与版本，每次调用重新解析当前注册。已经进入处理函数的调用可以收尾；还在等待批准的调用遇到停用、注销或版本替换应失效。新版注册成功后，新调用切换到新版，旧处理函数保留执行所需的资源直至结束。加载或注册失败时保留旧版和原有路径。旧注册的释放函数只影响它自己的注册。当前插件加载器先释放旧实例，完整升级语义需要在实际加载器上验证。显式限时授权绑定宿主确认的包归属和操作 ID，兼容升级可沿用原到期时间。归属或授权范围变更时重新授权。敏感写入的批准由可信桌面入口结算当前请求。 [插件加载器](../../packages/kernel/index.mjs)
5. **写入、通知与撤销。** 写入通过设置服务提交并广播设置事件。成功提交后建立一份包含旧值、新值和目标字段修订号的撤销记录，再发可关联的消息盒通知。重复写当前值不新增通知、撤销或可观察变更事件。撤销原子地比较该字段修订号，其他字段的变化仍可保留。并发点击只恢复一次。保存失败时没有成功通知；消息投递失败时，已保存的写入返回成功并标明通知状态，撤销记录按原有效期保留。旧消息在重启后显示撤销不可用。

## 验收用例

每行都对应一个可定位的测试。测试名包含用例编号，按下方命令运行。设置夹具从主题 `light`、字号 `16` 起步，使用临时设置文件和虚构凭证。笔记使用浏览器夹具的副本，PDF 使用现有报告夹具，CSV 使用确定的列和值。每个并发和故障用例重新初始化状态。 [笔记夹具](../../tests/e2e/fixtures/blog/) · [报告夹具](../../tests/e2e/fixtures/office/report.pdf)

| 编号和测试层 | 初始状态与操作 | 通过条件与证据 |
| --- | --- | --- |
| VFS-01 单元 | 在空注册表加入设置包，列根目录、外观目录并读取两种值。以只读和桌面上下文各执行一次 | 断言路径、排序、版本、JSON 类型和可写性。读取值与设置服务一致。禁用后两个路径均消失 |
| VFS-02 单元 | 注册与现有路径冲突的包和无效的新版本。发出非规范路径、未知路径、主题枚举外值和字符串字号 | 非规范路径和无效值返回 `invalid_input`，未知路径返回 `unavailable`。注册失败保留旧版本。所有失败均无业务写入、设置事件、通知或撤销记录 |
| AUTH-01 单元、集成 | 构造桌面和模拟只读入口。在同一对话按桌面、模拟只读、桌面的顺序发三轮请求，分别按路径和 ID 写入，再检查对话和审计 | 只读入口可读且写入被拒，业务处理函数执行次数为零。桌面两条入口命中同一操作 ID。模拟凭证和服务地址未出现在模型请求、对话记录、通知或审计中 |
| AUTH-02 单元、集成 | 用注入时钟和测试能力验证授权到期、撤销、升级换归属、拒绝及取消单次确认。集成测试使用模拟远程入口提交对桌面敏感写入的审批 | 到期边界、撤销后和新归属调用被拒。只有可信桌面入口能结算当前请求。远程、拒绝或取消时处理函数执行次数为零。审计可用请求 ID、操作、版本和结果定位，省略参数和结果内容 |
| HOT-01 Pi 集成 | 同一对话先列不到测试插件路径；通过实际插件加载器安装 v1。在两个夹具会话中分别挂起已执行的 v1 调用和待确认的 v1 调用，再升级到 v2。回到最初的会话验证发现新版、停用和重新启用 | 无需重启服务或新建对话。已执行的 v1 完成，旧确认失效。下一轮识别 v2 并得到不同的夹具结果；停用后旧路径和 ID 都被拒；重新启用恢复 v2。另尝试加载坏版本，v2 的路径和处理函数仍可用；卸载后两种入口均不可用 |
| SET-01 桌面浏览器 | 两个窗口打开同一篇夹具笔记，A 保留明确可核对的编辑标记；用可控的保存等待点确保设置更新发生在草稿尚未落盘时。通过桌面聊天让模型从路径读取后把字号由 16 调到 18，再用同样流程切主题。点击消息盒的撤销，先核对草稿，再放行保存并刷新 | 两窗在刷新前显示相同主题和正文 CSS 字号，非正文控件字号正常。每个变更只有一条消息，标明旧值和新值；撤销后两窗恢复，编辑标记保留；刷新读到最后保存值。保留 UI 断言和对话 ID |
| SET-02 集成 | 首次写入，再重复同值。之后分别测试改另一字段、用户把同字段改成第三个值、用户把同字段改走再改回，以及两窗同时撤销 | 同值写返回 `changed: false`。修改其他字段后仍可撤销目标字段。目标字段变更过则撤销报冲突（桌面接口为 409），保留人手选择。并发撤销只执行一次，消息最终一致 |
| SET-03 集成 | 夹具注入设置保存失败、消息投递失败，最后用同一夹具重启服务 | 保存失败后状态和通知数量保持初始值。消息失败后读回新值，工具回报已保存且通知失败，原有效期内撤销可用。用一次成功投递的变更验证重启。最终值仍在，旧消息中的撤销显示不可用 |
| FILE-01 第二期，Pi 集成与浏览器 | 让真实 Pi 配合本地模型替身交付报告 PDF 和结果 CSV。在第一条附件事件后切到另一对话或断开事件流，然后返回 | 两份产物在原轮回答下各出现一次，恢复后 ID 一致。PDF 可打开，CSV 可预览及下载，下载字节与夹具一致。另一对话无产物卡片 |
| FILE-02 第二期，接口集成 | 用两个测试对话分别准备同名附件和各自资源，重开对话后按附件 ID 读取 | 当前对话能读到自己的内容，投影和下载读取到同一份字节。有可读权限的目录只列自己的成品，未登记文件和其他对话的附件不可访问 |

## 怎么运行

在独立开发 worktree 中按仓库开发文档安装依赖。Pi 集成用真实适配器与本地假模型，脚本控制工具调用顺序。并发场景用显式等待点和测试时钟。浏览器使用 `E2E_ISOLATED=1` 和独立端口；命令清除可能重定向到个人笔记的目录环境变量。 [开发与测试](../development.md)

### 现有基线命令

```sh
node --test \
  src/retainnote/server/capabilities/registry.test.mjs \
  src/retainnote/server/capabilities/settings.test.mjs \
  src/retainnote/server/capabilities/package-settings.test.mjs \
  src/retainnote/server/capabilities/files.test.mjs \
  src/retainnote/server/notify/notice-inbox.test.mjs \
  src/retainnote/server/ai/pi-agent.test.mjs

env -u RETAINNOTE_NOTES_DIR -u RETAINNOTE_BLOG_DIR -u STUDIO_NOTES_DIR -u STUDIO_BLOG_DIR \
  E2E_ISOLATED=1 E2E_WORKERS=1 E2E_PORT=4460 \
  npm run test:e2e -- tests/e2e/theme.spec.ts tests/e2e/chat-attachment.spec.ts

env -u RETAINNOTE_NOTES_DIR -u RETAINNOTE_BLOG_DIR -u STUDIO_NOTES_DIR -u STUDIO_BLOG_DIR \
  E2E_ISOLATED=1 E2E_WORKERS=1 E2E_PORT=4480 \
  npm run test:e2e -- --browser=webkit tests/e2e/theme.spec.ts tests/e2e/chat-attachment.spec.ts
```

本轮在 `08a5728` 实跑通过后端与 Pi 30 项、Chromium 4 项、WebKit 4 项。Pi 基线已验证通过旧入口设置写入、撤销、发布 PDF 与 CSV 和从已保存的会话记录取回产物。浏览器基线验证手动外观修改、双窗同步、现有附件恢复、预览与下载。

### 实现后执行的第一期命令

将纯虚拟路径用例放进新增的 `virtual-paths.test.mjs`。已有注册表、设置和 Pi 用例优先扩展来覆盖对应编号。桌面设置闭环放进新增的 `ai-capability-settings.spec.ts`，使用真实桌面聊天入口和本地模型替身。

```sh
node --test \
  src/retainnote/server/capabilities/virtual-paths.test.mjs \
  src/retainnote/server/capabilities/registry.test.mjs \
  src/retainnote/server/capabilities/settings.test.mjs \
  src/retainnote/server/capabilities/package-settings.test.mjs \
  src/retainnote/server/notify/notice-inbox.test.mjs \
  src/retainnote/server/ai/pi-agent.test.mjs

env -u RETAINNOTE_NOTES_DIR -u RETAINNOTE_BLOG_DIR -u STUDIO_NOTES_DIR -u STUDIO_BLOG_DIR \
  E2E_ISOLATED=1 E2E_WORKERS=1 E2E_PORT=4460 \
  npm run test:e2e -- tests/e2e/ai-capability-settings.spec.ts

env -u RETAINNOTE_NOTES_DIR -u RETAINNOTE_BLOG_DIR -u STUDIO_NOTES_DIR -u STUDIO_BLOG_DIR \
  E2E_ISOLATED=1 E2E_WORKERS=1 E2E_PORT=4480 \
  npm run test:e2e -- --browser=webkit tests/e2e/ai-capability-settings.spec.ts
```

第二期在现有 Pi 和附件浏览器测试中加上 FILE-01、FILE-02，再复用基线命令执行。重连使用真实 HTTP 事件流，配合本地模型替身的等待点控制发布顺序。真实 macOS 验收记录隔离版 RetainNote.app 构建提交、系统版本、两窗口的设置和撤销结果，以及实际 PDF 打开结果。使用测试笔记和独立服务。Playwright WebKit 与真机 WKWebView 各记一条证据。

## 通过条件与开发顺序

1. **第一期**先补路径注册和授权契约，再接 Pi 动态发现与真实插件加载器，最后接设置、通知和双窗撤销。VFS-01 到 SET-03 全部有自动化通过结果后，记录实施提交和执行结果。真实 macOS 冒烟单列。
2. **第二期**完成 FILE-01 和 FILE-02。用同一个报告请求对照现有操作 ID 和虚拟路径入口，记录模型调用次数、重试次数和两份产物是否可用。对照试跑使用同一可用模型版本、输入文件和初始会话，每种入口各试三次并保留逐次结果。固定工具顺序的本地模型替身用于回归测试。先要求两份产物均可用且归属正确，再比较是否减少工具调用或重试。
3. **后续独立验收**。接入 MCP 时同一请求对照 Pi 与 MCP 的发现、授权及审计结果。浏览器能力用本地夹具验证会话隔离和关闭后的资源清理。命令沙箱只在隔离子进程和临时目录验证允许读写的范围、网络策略及审计，按 macOS 和 Linux 分别记录。QQ 实际接入与投递另行验证。

每次能力包变更在评审说明中列出受影响的用例编号。新增资源沿用同一验收表，补上至少一个用户成功场景和一个被拒绝时无副作用的场景。每次验收记录提交号、用例编号、测试入口、夹具、准确命令、结果和证据路径。自动化记录通过、失败和跳过的数量；手工记录可核对的观察。跳过、尚未实现和环境受阻均标为未验证。失败时保留对应日志或 Playwright trace。

| 提交 | 用例编号 | 环境及夹具 | 命令或手工步骤 | 结果及证据 |
| --- | --- | --- | --- | --- |
| 待填写 | 待填写 | 运行时、浏览器、夹具版本 | 完整命令或步骤 | 通过、失败或未验证，附报告路径 |

## 问题

- 字段修订号建议与外观设置在同一次原子写入中持久化。SET-02 的迁移夹具覆盖只有外观全局修订号的旧数据，首次更新后仍能保留另一个字段及其撤销行为。
- 第二期从对话内已登记的产物开始测试。路径可见性由会话归属决定，是否扩展到更多文件类型由报告对照结果决定。
