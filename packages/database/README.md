# @blog/database

像 Notion 那样的数据库，**只有数据，没有界面**：一个数据库页面的列、视图、筛选、排序、汇总（它的 ```database 块里写的设置），每一行的值怎么读、怎么显示，表格复制粘贴成文字，以及一篇文章里的 ```database 块怎么找、怎么写、怎么跟着页面改名。

RetainNote 的数据库视图（`src/retainnote/editor/database/`，React）和服务器（`src/retainnote/server/articles/databases.mjs`）都用这一份，所以两边读出来的一样。

| 文件 | 内容 |
|---|---|
| `config.ts` | `readConfig` / `writeConfig`：数据库块的设置；列的种类 `COLUMN_TYPES`、值的转换 `coerceValue`、显示 `shown` / `shownDate`；视图（表格、看板、画廊、日历、时间线、列表、图表：画廊的卡片预览 `cover`、卡片大小 `cardSize`，日历和时间线按的日期列 `calendarBy`、结束的 `endBy`，时间线的刻度 `timelineScale`、标题栏 `timelineTitles`）、筛选 `filterOps`、排序、汇总 `calculate` |
| `chart-settings.ts` | 图表视图的设置 `chart`：读 `readChart`、解析到真的列 `chartOf`、新的一张 `newChart`、改列名 `renamedChart` |
| `chart.ts` | 图表：行归成组和系列、每格算什么 `chartData`，散点 `chartPoints`，坐标刻度 `scaleOf`，标签放不放得下 `fitted` |
| `calendar.ts` | 日历：一个月的整周 `monthDays`、一周从周几开始 `weekStart`、每一天有哪些行 `rowsByDay`、值是哪一天 `dayIn` |
| `filters.ts` | 筛选的结构：都要满足的 `filter`，带「或」和条件组的 `filterGroup`；改列名、改选项时跟着改（`mapFilters`）；相对日期（今天、本周……）是哪几天（`relativeDays`） |
| `timeline.ts` | 时间线：一行从哪天到哪天、哪里不对 `spanOf`，拖了以后各列写什么 `movedDays`，顶上的月、周、日 `stretches`，天和数字互换 `dayNumber` / `dayAt` |
| `clipboard.ts` | 表格选中的格子复制成文字（`copiedText`、`tableText`），粘贴的文字按列的种类变回值（`pastedValue`） |
| `blocks.mjs` | 文章里的 ```database 块：找出来（`databaseBlocks`）、引用另一个数据库（`referenceText`、`sourceOf`）、页面改名时跟着改（`relinkDatabases`） |

规矩：这里只能引用 `@blog/i18n`，不能引用 `src/retainnote`、React 或 DOM。

测试：`test/`，`npm run test:unit` 会跑。
