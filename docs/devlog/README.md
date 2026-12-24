# 开发日志

记录每次改动的**为什么、验了什么、留了什么**。现在是什么样看 [功能](../features/README.md) 和 [系统地图](../system-map/README.md)，这里只记过程。

## 文件

| 文件 | 内容 |
|---|---|
| `YYYY-MM.csv` | 每月一个，一行一次改动或一次合并 |
| `decisions.csv` | 关键取舍，一行一个决定 |

CSV 用 UTF-8，第一行是表头。**用脚本追加，不手写引号**（字段里有逗号、引号是常态）。

## 列

`YYYY-MM.csv`：

| 列 | 写什么 |
|---|---|
| `date` | `2026-12-09` |
| `area` | 区域，如 `ai-panel/输入框`、`editor`、`repo`、`mac-app` |
| `summary` | 一句话说这次改了什么 |
| `why` | 为什么改：动机、背景、原来的问题 |
| `change` | 关键文件或组件（可写多个） |
| `commits` | 短哈希，多个用 `;` 分隔；没有提交写 `—` |
| `verify` | **实际跑过**的命令和结果；没跑就写「未跑」 |
| `status` | `done` / `partial` / `blocked` |
| `next` | 真正的遗留；没有留空 |

`decisions.csv`：

| 列 | 写什么 |
|---|---|
| `date` `id` `title` | 日期、编号（`D1`）、一句话标题 |
| `choice` | 选了什么 |
| `alternatives` | 没选的那些 |
| `why` | 为什么这样选 |

## 写法

- **一次合并一行**；同一天几件事就几行。
- `why` 写动机，不写「改了啥」——那是 `change`。
- `verify` 只写真的跑过的；`未跑` 比编一个「应该没问题」有用。
- 一条 6–10 行就够，不要写成文章；长理由放 `decisions.csv`。

## 命令

```sh
# 追加一行（按 date 写进当月文件；默认 status=done）
npm run devlog -- add --area "ai-panel/输入框" --summary "输入框上方的行收成 dock" \
  --why "层数多时占半屏" --change "ComposerDock.tsx, composer.css" --commits "e3cc79f3;2d4a476a" \
  --verify "dock 2/2；ai-oc-composer 4/4" --next "折叠规则之后再加"

# 关键决定写进 decisions.csv
npm run devlog -- add --kind decision --id D3 --title "开发记录用 CSV" \
  --choice "按月 CSV + decisions.csv" --alternatives "按天 CSV；Markdown devlog" --why "好筛选、少文件"

# 从 git 的合并记录起草候选行（只填能自动填的字段）
npm run devlog -- draft --since 2026-12-01

# 校验：表头、列数、引号
npm run devlog -- check
```

## 和别的文档怎么分工

| 文档 | 回答 |
|---|---|
| `docs/features/` | 用户现在能做什么 |
| `docs/system-map/` | 代码在哪、怎么接、哪些没验证 |
| `plans/` | 打算做什么 |
| [`docs/dev/`](../dev/README.md) | 一个问题怎么重现、怎么定位、怎么验证修复 |
| **`docs/devlog/`** | **为什么这样、验了什么、留了什么** |
| `THIRD_PARTY_NOTICES.md` | 借了谁的代码 |
