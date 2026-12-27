# @blog/icons

RetainNote 的图标，全部自己画，和软件的 logo 一个画法：实心块上挖洞，直边，只有圆的东西才是圆的。画在 24 的格子上，没有自己的颜色，跟着旁边的文字走。MIT 许可。

| 文件 | 内容 |
|---|---|
| `actions.ts`、`objects.ts`、`blocks.ts`、`properties.ts`、`plugins.ts` | 图标本身：动作、东西和状态、编辑器、数据库、插件的块 |
| `draw.ts` | 怎么画：粗细 `WEIGHT`、线头和转角 `CORNER`、角度 `ANGLE`，各族的底形 `body`，挖出来的记号 `mark`。改这里，用到的图标都跟着变。`component()` 给 React，`markup()` 给要字符串的地方 |
| `index.ts` | 每个图标的 React 组件。Lucide 有的东西沿用它的名字（`FileText`），好找；图形不是它的，也不依赖它 |
| `svg/` | 每个图标一个 SVG 文件，由 `npm run icons:pack` 写出，不要手改 |
| `dist/` | 图标包，不进 git：`preview.html`（看全部、按名字找、点一下复制 SVG 或组件名）和 `retainnote-icons.zip`（SVG、编译好的 React 组件、预览页、许可） |

```tsx
import { FileText } from '@blog/icons/index.ts';

<FileText size={16} />
```

加一个或改一个图标：

1. 在上面的文件里画，在 `index.ts` 里加一行组件。
2. `npm run icons:pack`，打开 `dist/preview.html` 看明暗两边。
3. `node --experimental-strip-types tools/icon-copies.mjs`：样式表和插件里写死的副本跟着换。

规矩：

- 不放别人的图标，也不照着别人的路径描。AI 和各家公司的 logo 不在这里。
- 不写颜色。状态的颜色由用的地方给。
- 只引用 `react`。

测试：`node --experimental-strip-types --test packages/icons/test/*.test.ts`。
