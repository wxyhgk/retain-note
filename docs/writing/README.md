# 写文章的操作表

在 RetainNote 里写文章，每种块能不能移动、复制、贴到别处，做完文件里是什么样。按「万物皆是块」一格一格试出来的，对照着看哪里还不顺手。

| 文件 | 讲什么 |
|---|---|
| [blocks.md](blocks.md) | 21 种块 × 移动、副本、删除、剪切、撤销 |
| [keys.md](keys.md) | 每种块边上按 ↩、⌫、⌦、Tab、⌘↩，和行首打 `- `、`# ` 会怎样 |
| [places.md](places.md) | 块贴到哪里变成什么：空行、句子中间、列表、折叠块、引用、另一页 |
| [pages.md](pages.md) | 页面当作块：剪切粘贴、移到另一页、从页面树拖进正文 |
| [database.md](database.md) | 数据库里不合规矩的值和设置怎么显示 |
| [known.md](known.md) | 有意这样的，和还没做好的 |

## 记号

- ✓：做完后文件里是原来那块，位置对，别的一个字没动；撤销后文件和原来一样。
- 其他写法都在表下面说明。

## 怎么更新

表里的 ✓ 都有测试守着，不是手工勾的。

- 加一种新的块：在 `tests/e2e/writing/blocks.ts` 添一行，`tests/e2e/writing-blocks.spec.ts` 就把所有操作在它上面试一遍；过了再到表里添一行。
- 发现不顺手的操作：先写成测试，修好后改表；暂时不修的写进 [known.md](known.md)。
- 本机只跑一种块：`E2E_ISOLATED=1 npm run test:e2e -- writing-blocks.spec.ts -g "表格"`。

Notion 的每种块是什么样，看 [Notion 每种块的参考](../notion-blocks/README.md)。每个功能怎么用、代码在哪，看 [功能清单](../features/editor.md)；这里只管「做完对不对」。
