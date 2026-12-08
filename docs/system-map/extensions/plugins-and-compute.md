# 插件、计算块与能力扩展

## 已有能力

- 插件按构建、浏览器页面、RetainNote UI 和服务端入口拆分。
- 插件可注册 Markdown 代码块、编辑器组件、服务路由、计算程序、识图器和能力包。
- 插件装载有超时与错误隔离，运行时注册资源按作用域释放。
- 计算工作流支持本地后台任务、程序适配器、结果解析和结构/能量/谱图视图。
- 声明式规则扩展可通过 Schema/规则校验和正反例测试后审批启用。
- 能力包支持版本校验、替换、排空和停用。

## 模块入口

- 插件接口说明：`plugins/README.md`
- 内核：`packages/kernel/`
- 插件装载：`src/retainnote/plugins.ts`、`src/plugins/retainnote-dev.mjs`
- 内置插件：`plugins/`
- 计算核心：`packages/compute/`、`plugins/job/`、`plugins/qc/`、`plugins/energy/`
- 扩展规则和能力包：`src/retainnote/server/capabilities/`

## 验证入口

- `packages/kernel/test/`
- `plugins/*/test/`
- `src/retainnote/server/capabilities/`
- `docs/plans/interactive-chemistry.md`

## 边界

- 通用规则包可声明权限和输入，但不能任意执行 JS。
- 服务端插件是受信任代码扩展，不是 OS 沙箱中的不可信包。
- 计算机程序和解析器的安装、路径、外部服务依赖不由代码块 UI 自动解决。
- 计划中的化学可视化阶段要以路线图状态为准，不能只凭某个渲染组件存在就写成完整联动能力。
