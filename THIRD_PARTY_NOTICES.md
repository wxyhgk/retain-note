# 第三方代码

## ReinAgent

<https://github.com/web3claw/ReinAgent>，MIT License。下面这些文件改写自它（每个文件开头也写着出处）：

| Studio 里的文件 | ReinAgent 里的来源 |
|---|---|
| `packages/agents/goal.mjs` | `src/lib/goals/goalState.ts` |
| `packages/agents/test/goal.test.mjs` | `src/lib/goals/goalState.test.mjs` |
| `packages/agents/memory-gate.mjs` | `src/lib/memory/extraction/gating.ts` |
| `packages/agents/test/memory-gate.test.mjs` | `src/lib/memory/extraction/gating.test.mjs` |
| `src/studio/ai/automations/schedule-rules.ts` | `src/lib/automations/types.ts` |
| `src/studio/server/semantic/chunker.mjs` | `src/lib/knowledge/chunker.ts` |
| `src/studio/server/semantic/index-plan.mjs` | `src/lib/knowledge/indexingPlan.ts` |
| `src/studio/server/semantic/embedding-client.mjs` | `src/lib/knowledge/embeddingClient.ts` |
| `src/studio/server/semantic/semantic-store.mjs` | `src-tauri/src/knowledge_index.rs`（用 Node 重写） |
| `tests/semantic-chunks.test.ts` | `src/lib/knowledge/knowledge.test.mjs` |
| `src/studio/server/web/web-article.mjs` | `src-tauri/src/web_clip.rs` |
| `src/studio/server/web/web-fetch.mjs` | `src-tauri/src/web_tools.rs` |
| `src/studio/server/web/web-search.mjs` | `src-tauri/src/web_tools.rs` |
| `packages/agents/session-importers.mjs` | `src/lib/import/importers.ts`、`types.ts`、`fsApi.ts`（ReinAgent 注明移植自 PI-Desktop） |
| `packages/agents/test/session-import.test.mjs` | `src/lib/import/import.test.mjs`、`importFixtures.test.mjs` |
| `src/studio/shell/dialogs/import-groups.ts` | `src/lib/import/importGroups.ts` |
| `tests/import-groups.test.ts` | `src/lib/import/import.test.mjs` |
| `packages/agents/test/fixtures/session-home/` | `src/lib/import/fixtures/home/`：编出来的会话样本；ReinAgent 注明来自 Wake 仓库的 `crates/wake-core/tests/fixtures` |

```
MIT License

Copyright (c) 2026 ReinAgent Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## OpenMuse

<https://github.com/OpenMuseAgent/OpenMuse>，MIT License。下面这些文件改写自它（每个文件开头也写着出处）：

| Studio 里的文件 | OpenMuse 里的来源 |
|---|---|
| `src/studio/server/ai/memory-guards.mjs` | `openmuse/memory/consolidate.py`（整理记忆的检查：改写的一行不添新词、不删作者自己写的、一次最多改五分之一） |
| `packages/agents/quiet.mjs` | `openmuse/prompts.py`（`QUIET_MARKER`、`split_quiet`；告诉 AI 的话照它的 `SURFACING` 写在 `src/studio/server/ai/automation-dispatch.mjs`） |

```
MIT License

Copyright (c) 2026 OpenMuse Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## ArcMD

<https://github.com/Ciao1019/ArcMD>，MIT License。下面这些文件照它的做法和数值重写（Go 写成网页的；每个文件开头也写着出处）：

| Studio 里的文件 | ArcMD 里的来源 |
|---|---|
| `packages/editor-kit/blocks/touches.ts`、`packages/editor-kit/blocks/blocks.css`（待办勾上的弹一下、分隔线吸到等宽和 `50% · 50%` 小标签）、`packages/editor-kit/blocks/columns-block.ts`（分栏拖中缝吸到等宽，每栏至少 48px）、`src/studio/editor/editor-touches.ts`、`editor-touches.css`（复制按钮弹一下、拖文件进来的虚线槽和斜着的小卡片、新图片弹开）、`src/studio/editor/figure-block.ts`（`welcomeFigures`：新图片的图注接着写）、`src/studio/page/studio-page.css`、`packages/ui/global.css`（按键画成键帽、行内代码的浅底） | `internal/editor/view.go`（任务框、复制按钮、`paintKeycaps`）、`internal/editor/table.go`（`clampedResizeDelta`、`paintColumnResizePreview`）、`internal/editor/columns.go`、`internal/editor/images.go`（`paintFileDropPreview`、`FocusInsertedImage`）、`internal/app/theme.go`（颜色） |
| `src/studio/common/fuzzy-find.ts` | `internal/pinyin/pinyin.go`（`ScoreToken`）、`internal/fuzzy/fuzzy.go`（`Score`、`ScoreWithHint`）；字的读音改用 pinyin-pro |
| `tests/fuzzy-find.test.ts` | `internal/pinyin/pinyin_test.go`、`internal/fuzzy/fuzzy_test.go` |
| `src/studio/server/articles/text-index.mjs` | `internal/search/search.go`、`internal/search/cache.go` |
| `src/studio/server/articles/text-index.test.mjs` | `internal/search/search_test.go` |
| `src/studio/server/articles/passage-search.mjs` | `internal/spacefs/tools.go`（`Search`、`searchTokens`、`splitQueryTerms`、`tokenWeight`） |
| `src/studio/server/articles/passage-search.test.mjs` | `internal/spacefs/spacefs_test.go` |
| `packages/document/three-way-merge.ts`、`packages/document/text-diff.ts`、`packages/document/test/three-way-merge.test.ts` | `internal/merge/threeway.go`、`internal/merge/merge_test.go`（三方合并）；`internal/history/history.go`（逐行和逐字的差异，中文、emoji、韩文按字算） |
| `src/studio/ai/note-citations.ts`（AI 回答里的出处 `[文件夹名#L12-L18]`：找出来、说出那几行和所在的标题）、`src/studio/server/ai/studio-agents.mjs` 的 `CITE_RULE`、`packages/document/source-lines.ts` 的 `shownBlocksOf`、`src/studio/ai/panel/CitePeek.tsx`（出处的小标签、悬停卡片、点了跳到那几行） | `internal/agent/space.go`（`Prompt` 里要求每句后面注 `[path#L12-L18]`、`Citations`）、`internal/spacefs/spacefs.go`（`Locate`、`SectionAt`、`Describe`）、`internal/app/qacitations.go`（ArcMD 注明这些出处的样子移植自 [Kokonut UI](https://github.com/kokonut-labs/kokonutui) 的 ai-citations，MIT License，Copyright (c) 2025 kokonutUI） |
| `src/studio/reading/bookmarks.ts`、`src/studio/reading/bookmark-model.ts`、`src/studio/reading/bookmark-list.ts` | `internal/editor/bookmarks.go`（`bookmarkMarks`、`bookmarkSection`、`RevealBlock`、`paintFlash`、`BlockExcerpt`） |
| `src/studio/server/articles/reading-bookmarks.mjs`、`src/studio/shell/dialogs/BookmarksDialog.tsx` | `internal/space/bookmark.go`、`internal/app/bookmarks.go`（`marksOf`、`syncExcerpts`、`bookmarkResults`） |
| `src/studio/reading/focus-mode.ts` | `internal/editor/focus.go`（`paintDim`）、`internal/editor/motion.go`（dimGlow）、`internal/editor/view.go`（打字机） |
| `src/studio/reading/glide.ts` | `internal/editor/scrollmotion.go` |
| `src/studio/reading/annotations/looks.ts`、`annotation-layer.ts`、`annotation-menu.ts` | `internal/editor/annotate.go`（`annotationLooks`、`annotationBox`、`paintAnnotation`、`roughOffset`、`flattenSVG`、`revealProgress`、`annotationPanel`） |
| `src/studio/reading/annotations/remark-annotations.ts` | `internal/editor/mdstyle.go`（`spanTagAndAttrs`） |
| `packages/editor-kit/typing/smart-input.ts`、`smart-typing.ts`、`pipe-table.ts`，`src/studio/editor/mention-dates.ts` | `internal/editor/livecompile.go`（`trySmartInput`、`tryLiveInlineMarkdown`、`findInlineOpener/Closer`、`rollbackSmartInput`、`paintTabOutBadge`）、`autopair.go`、`autospace.go`、`complete.go`（`mentionDates`），`internal/document/mathinput.go`（`enterPipeTable`、`splitPipeCellRanges`、`isPipeRuleCell`）：打字时的转换和 ⌫ 撤回、括号引号配对、管道行变表格、`@` 日期 |
| `packages/editor-kit/math/inline/capsule.ts`、`inline/typing.ts`（`planDollarPair`）、`inline/keys.ts`、`display-fence.ts`、`display-math.ts`（离开公式的键） | `internal/editor/inline.go`（行内公式的胶囊：`inlineTokens`、`watchInline`、`buildEditingInlineMath`、`paintInlineMathPopover`）、`internal/editor/autopair.go`、`internal/editor/livecompile.go`（`promoteParagraphToMath`、`mathFenceRollback`、`consumeMathFenceEnter`）、`internal/editor/math.go`（`exitDisplayMath`）、`internal/document/mathinput.go`（`enterMath`、`SingleLineDisplayMath`） |
| `src/studio/page/studio-page.css`（窗口：灰色的底、页面是上面的白卡片、卡片下的状态行、专注模式只留卡片、右栏是旁边的一张卡片）、`src/studio/tokens.css`、`src/studio/design.css`（窗口底色、卡片、玻璃、地址栏的颜色和尺寸）、`src/studio/shell/Sidebar.tsx`、`ChromeButton.tsx`（左栏：磁贴、分隔线、虚线的新建页面、底部的按钮）、`src/studio/shell/TopBar.tsx`（顶栏和地址栏）、`src/studio/shell/SideTabs.tsx`、`src/studio/shell/sidebar-fold.ts`（⌘\ 收起左栏、窄窗口自动收起、指针到左边缘滑出）、`src/studio/shell/sidebar-hosts.css` | `internal/app/view.go`（`toolbar`、`address`、`iconButton`、卡片）、`internal/app/sidebar.go`、`internal/app/favorites.go`、`internal/app/focus.go`（`narrowTick`、`folded`、`focusView`）、`internal/app/qaview.go`（`qaPanel`）、`internal/app/theme.go`（`glass`、`hoverFill`、`favoriteFill`、`field`、`cardShadow`）；这些数值多半来自 [Cra](https://github.com/VictorKildahl/cra)（MIT License，Copyright (c) 2026 Victor Kildahl）量的 Arc |

```
MIT License

Copyright (c) 2026 ArcMD contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Opensource UI

<https://github.com/bidyut10/opensourceui>，MIT License。手绘标注的十二种样子（SVG 路径、位置）来自它的 AnnotatedText（经 ArcMD 的移植）：

| Studio 里的文件 | Opensource UI 里的来源 |
|---|---|
| `src/studio/reading/annotations/looks.ts` | AnnotatedText（`annotationLooks` 里的路径和位置） |

```
MIT License

Copyright (c) 2026 Bidyut Kundu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
