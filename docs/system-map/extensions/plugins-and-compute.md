# 插件、计算块与能力扩展

| 能力 | 状态 | 入口与实现 | 数据与验证 |
|---|---|---|---|
| 插件注册、装载与卸载 | 已有 | 插件可分别提供 `build.mjs`、`page.ts`、`retainnote.ts`、`server.mjs`。UI 装载在 `src/retainnote/plugins.ts`，构建和服务端装配在 `packages/kernel/node.mjs`。内核支持块、面板、命令、识图器、路由、计算程序和服务端能力包注册。模块失败时隔离，卸载释放相应作用域的资源。 | 块内容通常写回文章 Markdown，插件启停由 `server/plugin-settings.mjs` 写入笔记根设置。[作用域](../../../packages/kernel/test/kernel.test.ts)、[UI 注册](../../../packages/kernel/test/ui.test.ts)、[热装卸与错误隔离](../../../tests/e2e/hot-plugins.spec.ts) |
| 本机改装 | 已有 | 「改装」通过 `src/retainnote/mods.ts` 装入，`routes/mods.mjs` 和 `server/mods/mods.mjs` 负责编译、启停、版本历史和恢复。 | 默认在代码根 `.retainnote-mods/` 下保存源码、`.state.json` 和 `.history/`。[编译与历史](../../../src/retainnote/server/mods/mods.test.mjs)、[浏览器入口](../../../tests/e2e/mods.spec.ts) |
| 计算运行与结果查看 | 已有 | 编辑器的 `job` 块和计算机器设置由 `plugins/job/retainnote.ts` 接入。`plugins/job/server.mjs` 和 `plugins/job/server/job-runs.mjs` 调用 `packages/compute/` 的程序适配器，支持本地、SSH 与 Slurm 运行和状态跟踪。结构、能量、谱图分别由已接线的插件提供。 | 机器配置写笔记根设置，进行中的运行索引在笔记根 `.retainnote-jobs.json`，每次输入、记录和已取回的输出在文章 `assets/jobs/<id>/<run>/`。服务重启后重新跟踪已登记运行。[运行与状态](../../../plugins/job/test/job-runs.test.mjs)、[机器配置](../../../plugins/job/test/compute-hosts.test.mjs)、[计算卡](../../../tests/e2e/jobs.spec.ts)、[谱图联动](../../../tests/e2e/qc-spectrum.spec.ts) |
| 能力包生命周期 | 已有 | 「设置 › 能力」接入 `server/capabilities/registry.mjs`，可校验版本、启停和替换，旧调用排空后释放注册资源。 | 持久开关在笔记根设置，调用审计在笔记根 `.retainnote-cache/capability-audit.jsonl`。[注册、替换与排空](../../../src/retainnote/server/capabilities/registry.test.mjs)、[启停设置](../../../src/retainnote/server/capabilities/package-settings.test.mjs) |
| JSON 规则包 | 已有 | 设置中的规则扩展界面经 `routes/rule-extensions.mjs` 接入 `capabilities/rule-extensions.mjs`，校验结构、运行正反例，再按内容摘要审批。现有规则接入 CSV 检查等声明式能力，规则解释器只接受受支持的声明。 | 笔记根 `.retainnote-rule-extensions/`。[规则包验证与审批](../../../src/retainnote/server/capabilities/rule-extensions.test.mjs)、[设置界面](../../../tests/e2e/csv-rule-extension.spec.ts) |

服务端插件以宿主权限运行受信任代码。计算依赖已安装的程序与对应机器配置，真实外部计算环境未验证。图谱联动范围以各已接线插件和测试为准。

[插件接口与入口约定](../../../plugins/README.md)
