# 文档

RetainNote 是一个只在本机用的写作工具。笔记都是普通 Markdown，放在你自己的笔记文件夹里（怎么告诉 RetainNote 在哪里，见 [README](../README.md)）。

| 文档 | 讲什么 |
|---|---|
| [RetainNote 使用说明](retainnote.md) | 打开 RetainNote，写文章，整理页面树，发布和提交 |
| [给大模型用的接口](ai-tools.md) | `retainnote` 命令和 MCP 服务：让 AI 建页、拆分、移动、发布 |
| [开发和测试](development.md) | 目录结构、命令、测试怎么跑 |
| [Notion 每种块的参考](notion-blocks/README.md) | Notion 每种块怎么插入、按键、菜单和样子，每条带来源和可信度 |
| [写文章的操作表](writing/README.md) | 每种块移动、复制、贴到别处的结果，页面和数据库的边角情况，还没做好的 |
| [系统地图](system-map/README.md) | 按领域记录已实现功能、前后端入口、持久化位置、测试和当前边界，便于后续逐项对照 |
| [开发日志](devlog/README.md) | 每次改动为什么、验了什么、留了什么：按月一张 CSV，关键取舍单独一张表 |
| [超长文章：开发记录](long-articles.md) | 500 页的文章怎么做到点开就看见、滚动和打字不卡，侧边栏切换文章怎么不卡；改编辑器时要守的规矩 |
| [和 Notion 的差距](notion-gaps.md) | 每次对照 Notion 的结果：还差什么、难不难、先做哪个，哪些不做 |
| [规划](plans/README.md) | 交给别的 AI 去做的计划：要做什么、用哪些现成零件、分几期、怎么验收 |
| [代码审查](code-review.md) | 定期审查的结果：耦合、后端错误和安全问题，按轻重排，修完划掉 |
| [插件](../plugins/README.md) | 计算任务、分子、书签等块是怎么做成插件的 |

## 文章放在哪里

每篇文章是笔记文件夹里 `blog/` 下的一个文件夹：

```text
blog/
└── hf-project/          ← 文件夹名，也是网址：/blog/hf-project/
    ├── index.md         ← 正文和开头的属性（YAML）
    ├── img/             ← 图片，随文章发布
    ├── assets/          ← 计算的输入输出、数据，随文章发布
    └── ai/              ← 给 AI 的私有材料，不发布
```

页面可以挂在别的页面下面，组成一棵树：在属性里写 `parent: <上级的文件夹名>`。文件夹始终并排放在 `blog/` 下面，网址不会因为挪动而改变。
