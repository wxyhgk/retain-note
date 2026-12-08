# 保存、历史、审阅与撤销

## 已有能力

- 编辑器自动保存并支持显式保存。
- 页面磁盘变更会被监听，未保存编辑与外部修改可进行块级合并和冲突处理。
- 页面写入可保存历史版本，删除文件进入可恢复回收站。
- AI 每轮前后为可恢复的文本文件建立快照，生成改动摘要并支持按轮次回退。
- 部分 AI 控制面设置保存修改前快照并可从消息盒撤销，按字段修订号防止覆盖后续修改。
- 规则扩展按内容摘要批准，执行前会校验摘要。
- 小程序代码写入有版本检查点。

## 模块入口

- 前端保存与合并：`src/retainnote/state/`、`packages/document/three-way-merge.ts`
- 文章历史：`src/retainnote/server/articles/article-history.mjs`
- AI 轮次快照：`packages/agents/turn-checkpoints.mjs`
- 控制设置撤销：`src/retainnote/server/capabilities/settings.mjs`
- 规则扩展：`src/retainnote/server/capabilities/rule-extensions.mjs`
- 应用快照：`src/retainnote/server/apps/app-checkpoints.mjs`

## 验证入口

- `src/retainnote/server/articles/article-history.test.mjs`
- `packages/agents/test/turn-checkpoints.test.mjs`
- `src/retainnote/server/capabilities/settings.test.mjs`
- `src/retainnote/server/capabilities/rule-extensions.test.mjs`
- `src/retainnote/server/apps/app-checkpoints.test.mjs`
- `src/retainnote/state/` 与 `tests/e2e/` 中的保存、合并和审阅测试

## 撤销范围

撤销能力必须按对象说明。文本快照不等于附件二进制可恢复；自动保存历史不等于所有应用数据都有版本；任务取消也不等于撤销任务已经造成的外部副作用。
